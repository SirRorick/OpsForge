// ---------------------------------------------------------------------------
// themeui.js — writing a theme, inside a scenario
// ---------------------------------------------------------------------------
// The studio's Themes and Look sections. A theme lives in the scenario's
// `themes` block under its name; this edits it with forms built from
// themeschema.js — palette, effects and their layers (a template with your
// own values laid over it, the template's values shown in grey), the shape
// designer with its live 128 px mask and coverage, patterns with a live tile,
// and the guns' and gear's surfaces — and says, as you go, what the Manager
// would refuse and what it would quietly change. The preview column shows the
// effect or the gun being edited.
//
// Look is who wears which theme: the scenario's, each team's, each tag's, and
// per skin, with the order the game applies them shown.
//
// Top-level names start `tu` (the bundle is one scope).
// ---------------------------------------------------------------------------

import {
  TH_EFFECTS, TH_EFFECT_ORDER, TH_LAYER_KEYS, TH_SPRITE_KEYS, TH_BUILTIN_SHAPES, TH_TEMPLATES,
  TH_PRIMITIVES, TH_SHAPE_OPS, TH_PART_DEFAULTS, TH_PART_RANGES, TH_PAINT_BLOCKS, TH_RELIEF_BLOCKS, TH_BLOCK_AS,
  TH_BLOCK_ANGLES, TH_GUNS, TH_GEAR, TH_GUN_PARTS, TH_GEAR_PARTS, TH_FINISHES, TH_GUN_PART_NOTES, TH_EFFECT_TIPS,
  TH_MAX_BYTES, TH_PATTERN_TILE, TH_LIMITS, TH_NAME_RE, thDirections, thSpawnShapes, TH_ORIENTS, TH_BLENDS,
} from './themeschema.js';
import { checkTheme, thByteLength } from './themecheck.js';
import { thSpriteMask, thShapeCoverage } from './themesdf.js';
import { tsPatternCanvas } from './themestage.js';
import { SCN_MODE_IDS, SCN_MANAGER_LATEST } from './scenarioschema.js';
import { SW_MODE_NAME, SW_TEAM_NAME } from './scenariowords.js';
import { TW_GROUPS, TW_KEY, TW_SPRITE_KEY, TW_SHAPE_WORDS, TW_CURVES, TW_CURVE_NONE, twCurvePreset, twIdle, twSpriteIdle, twVariant, twLayerSays, TW_SHAPE_OPS, TW_PRIMITIVE, TW_PART_KEY } from './themewords.js';
import { THEME_STARTERS, tuFreeName } from './themestarters.js';

const tuIsObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const tuEl = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null) continue;
    if (k === 'style' && typeof v === 'string') el.style.cssText = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
};
const tuSelect = (options, value, onchange, { blank, title } = {}) => {
  const s = tuEl('select', { title });
  if (blank !== undefined) s.append(tuEl('option', { value: '' }, blank));
  for (const o of options) { const [v, l] = Array.isArray(o) ? o : [o, o]; s.append(tuEl('option', { value: String(v) }, l)); }
  s.value = value === undefined || value === null ? '' : String(value);
  s.onchange = () => onchange(s.value);
  return s;
};
const tuPut = (o, k, v) => { if (v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v))) delete o[k]; else o[k] = v; };
const tuNum = (s, int) => { if (String(s).trim() === '') return undefined; const n = Number(s); if (!Number.isFinite(n)) return undefined; return int ? Math.round(n) : n; };
const tuNameHint = (input) => { input.title = 'Lower-case letters, digits and _, starting with a letter; not a built-in shape or "team".'; input.classList.add('bad'); setTimeout(() => input.classList.remove('bad'), 1500); };
const tuFmt = (v) => (v === undefined ? '' : Array.isArray(v) || tuIsObj(v) ? JSON.stringify(v) : String(v));

const TU_TEMPLATE_FITS = {
  any: () => true,
  floor: (e) => e === 'player_death' || e === 'explosion',
  stream: (e) => !TH_EFFECTS[e].everyShot,
  tracer: (e) => e === 'bullet_tracer',
  muzzle: (e) => e === 'muzzle_flash',
  hit: (e) => e === 'bullet_impact' || e === 'body_hit',
  blast: (e) => e === 'explosion',
};
// The templates made for an effect come first, so a new layer starts from one of them.
const TU_TEMPLATE_RANK = { any: 2, stream: 1 };
export const tuTemplatesFor = (effect) => Object.entries(TH_TEMPLATES).filter(([, t]) => TU_TEMPLATE_FITS[t.group]?.(effect))
  .sort(([, a], [, b]) => (TU_TEMPLATE_RANK[a.group] || 0) - (TU_TEMPLATE_RANK[b.group] || 0)).map(([k]) => k);

function tuMaskCanvas(sprite, shapes, size = 64) {
  const c = tuEl('canvas', { width: size, height: size, className: 'tu-mask' });
  try {
    const m = thSpriteMask(sprite, shapes || {}, size);
    const g = c.getContext('2d');
    const img = g.createImageData(size, size);
    for (let i = 0; i < size * size; i++) { img.data[i * 4] = 230; img.data[i * 4 + 1] = 240; img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = m[i]; }
    g.putImageData(img, 0, 0);
  } catch { /* an unreadable shape draws nothing */ }
  return c;
}
function tuCurveCanvas(curve, min, max) {
  const c = tuEl('canvas', { width: 90, height: 28, className: 'tu-curve' });
  const g = c.getContext('2d');
  g.strokeStyle = '#4EC9E0';
  g.lineWidth = 1.5;
  const pts = Array.isArray(curve) ? curve : typeof curve === 'number' ? [[0, curve], [1, curve]] : null;
  if (!pts) return c;
  g.beginPath();
  for (const [t, v] of pts) {
    const x = 2 + t * 86, y = 26 - ((v - min) / Math.max(1e-6, max - min)) * 24;
    g.lineTo(x, y);
  }
  g.stroke();
  return c;
}

/** Who wears each of this file's themes, in words: theme name → ['everyone', 'the blue team in Team Deathmatch', …]. */
export function tuWornBy(d) {
  const out = new Map();
  const add = (n, who) => { if (typeof n !== 'string' || !n) return; if (!out.has(n)) out.set(n, []); if (!out.get(n).includes(who)) out.get(n).push(who); };
  add(d?.theme, 'everyone');
  for (const [m, sec] of Object.entries(tuIsObj(d?.modes) ? d.modes : {})) {
    for (const s of Array.isArray(sec?.scopes) ? sec.scopes : []) {
      if (!tuIsObj(s) || typeof s.theme !== 'string') continue;
      const mode = SW_MODE_NAME[m] || m;
      const who = s.scopeType === 'team' ? (m === 'Survival' ? 'every player' : `the ${(SW_TEAM_NAME[s.id] || `team ${s.id}`).toLowerCase()}`)
        : s.scopeType === 'player' ? `player ${s.id}` : `the role "${s.label || s.id}"`;
      add(s.theme, `${who} in ${mode}`);
    }
  }
  for (const e of Array.isArray(d?.skinThemes) ? d.skinThemes : []) if (tuIsObj(e)) add(e.theme, `skin ${e.skin}`);
  return out;
}

/**
 * The Themes section. `api` from the scenario editor: { doc, commit, rerender };
 * `ctx` from the studio: { sel, preview(kind, a, b), toast }.
 */
export function renderThemesSection(body, api, ctx) {
  const d = api.doc;
  const sel = ctx.sel;
  const themes = tuIsObj(d.themes) ? d.themes : {};
  const names = Object.keys(themes);
  if (!names.includes(sel.theme)) sel.theme = names[0] || null;
  const tidy = () => { if (Object.keys(themes).length) d.themes = themes; else delete d.themes; };

  body.append(tuEl('h3', {}, 'Themes'),
    tuEl('p', { className: 'hint' }, 'A theme restyles the effects (deaths, tracers, muzzle flashes, impacts, hits, explosions, rockets) and how the guns and gear look. Make one here; the Look step says who wears it.'));
  if (api.manager < SCN_MANAGER_LATEST) {
    body.append(tuEl('p', { className: 'hint bad' }, 'This scenario is for the earlier Manager (About → More settings), which refuses any file with a theme in it.'));
  }

  // Who wears each theme: a theme nobody wears changes nothing in a match, whichever is listed first.
  const worn = tuWornBy(d);
  const bar = tuEl('div', { className: 'tu-themes' });
  if (names.length) bar.append(tuEl('span', { className: 'tu-lab' }, 'Your themes:'));
  for (const n of names) {
    const r = checkTheme(themes[n]);
    const who = worn.get(n) || [];
    const short = !who.length ? 'not worn' : who.length === 1 ? who[0] : `worn in ${who.length} places`;
    bar.append(tuEl('button', { type: 'button', className: 'chip' + (n === sel.theme ? ' on' : ''),
      title: `${n === sel.theme ? 'Being changed below.' : 'Click to change this one.'} ${who.length ? `Worn by ${who.join(', ')}.` : 'Nobody wears it yet.'}${r.ok ? '' : ` ${r.errors[0]?.message}`}`,
      onclick: () => { sel.theme = n; api.rerender(); ctx.preview('theme', n); } }, `${n}${r.ok ? '' : ' ✗'}`, tuEl('span', { className: 'n' }, ` · ${short}`)));
  }
  const starter = tuSelect(THEME_STARTERS.map((s) => [s.id, s.id === 'blank' ? 'Blank: build it from nothing' : `${s.name}: a ready-made one to change`]), '', (v) => {
    const s = THEME_STARTERS.find((x) => x.id === v);
    if (!s) return;
    const n = tuFreeName(themes, s.id === 'blank' ? 'My theme' : s.name);
    themes[n] = JSON.parse(JSON.stringify(s.theme));
    tidy();
    sel.theme = n;
    api.commit({ rerender: true });
    ctx.preview('theme', n);
  }, { blank: names.length ? '+ Add another theme…' : '+ Add a theme…', title: 'Start a theme from nothing, or from one of OpsForge\'s ready-made ones' });
  bar.append(starter);
  body.append(bar);
  if (!sel.theme) {
    body.append(tuEl('p', { className: 'hint' }, 'No themes yet. Add one above: Ember, Neon grid and Frost are complete themes of OpsForge\'s own to take apart; Blank is empty. Adding one changes nothing in a match until the Look step says who wears it.'));
    return;
  }
  const name = sel.theme;
  {
    const who = worn.get(name) || [];
    body.append(tuEl('div', { className: 'tu-editing' },
      tuEl('span', {}, tuEl('b', {}, `Changing "${name}". `), who.length ? `Worn by ${who.join(', ')}.` : 'Nobody wears it yet, so a match still looks as the game does.'),
      d.theme !== name ? tuEl('button', { type: 'button', className: 'btn ghost', title: 'Make it the scenario\'s theme: everyone is drawn in it unless the Look step gives them another',
        onclick: () => { d.theme = name; api.commit({ rerender: true }); } }, 'Everyone wears it') : '',
      api.go ? tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => api.go('look') }, 'Who wears what…') : ''));
  }
  const theme = themes[name];
  if (!tuIsObj(theme)) { body.append(tuEl('p', { className: 'hint bad' }, 'This theme is not an object: fix it in the JSON tab.')); return; }
  const checked = checkTheme(theme);
  const bytes = thByteLength(theme);

  // Name, size, actions.
  const nameBox = tuEl('input', { type: 'text', value: name, title: 'The theme\'s name in this file: exact case, no "/".' });
  nameBox.onchange = () => {
    const next = nameBox.value.trim();
    if (!next || next === name || themes[next] || next.includes('/')) { nameBox.value = name; return; }
    const rebuilt = {};
    for (const [k, v] of Object.entries(themes)) rebuilt[k === name ? next : k] = v;
    for (const k of Object.keys(themes)) delete themes[k];
    Object.assign(themes, rebuilt);
    // Follow the rename wherever the file names it.
    const swap = (o, k) => { if (o && o[k] === name) o[k] = next; };
    swap(d, 'theme');
    for (const sec of Object.values(tuIsObj(d.modes) ? d.modes : {})) for (const s of Array.isArray(sec?.scopes) ? sec.scopes : []) swap(s, 'theme');
    for (const s of Array.isArray(d.skinThemes) ? d.skinThemes : []) swap(s, 'theme');
    sel.theme = next;
    api.commit({ rerender: true });
  };
  const meter = tuEl('div', { className: 'tu-meter' + (bytes > TH_MAX_BYTES ? ' over' : ''), title: 'The theme written compactly, of the 64 KB the Manager accepts' },
    tuEl('i', { style: `--w:${Math.min(100, (bytes / TH_MAX_BYTES) * 100)}%` }), tuEl('span', {}, `${(bytes / 1024).toFixed(1)} KB of 64`));
  body.append(tuEl('div', { className: 'tu-head' }, tuEl('label', { className: 'scn-f' }, tuEl('span', {}, 'Name'), nameBox), meter,
    tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { const n = tuFreeName(themes, name); themes[n] = JSON.parse(JSON.stringify(theme)); sel.theme = n; api.commit({ rerender: true }); } }, 'Duplicate'),
    tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { delete themes[name]; tidy(); sel.theme = null; api.commit({ rerender: true }); } }, 'Delete')));

  // The check, in two tiers.
  const verdict = tuEl('div', { className: 'scn-result' });
  verdict.append(tuEl('div', { className: 'sc-head ' + (checked.ok ? 'ok' : 'bad') }, checked.ok ? '✓ The Manager would accept this theme.' : `✗ The Manager would refuse it (${checked.errors.length}):`));
  for (const e of checked.errors.slice(0, 8)) verdict.append(tuEl('div', { className: 'scn-err' }, tuEl('code', {}, e.path), ' ', e.message));
  if (checked.warnings.length) {
    const w = tuEl('details', {}, tuEl('summary', {}, `${checked.warnings.length} thing${checked.warnings.length === 1 ? '' : 's'} the Manager would quietly change or warn about`));
    for (const x of checked.warnings) w.append(tuEl('div', { className: 'scn-warn' }, tuEl('code', {}, x.path), ' ', x.message));
    verdict.append(w);
  }
  body.append(verdict);

  const tabs = [['effects', 'Effects'], ['palette', 'Palette'], ['shapes', 'Shapes'], ['patterns', 'Patterns'], ['surfaces', 'Surfaces'], ['json', 'JSON']];
  if (!tabs.some(([k]) => k === sel.tab)) sel.tab = 'effects';
  body.append(tuEl('div', { className: 'seg tu-tabs' }, tabs.map(([k, l]) => tuEl('button', { type: 'button', className: 'btn' + (k === sel.tab ? '' : ' ghost'), onclick: () => { sel.tab = k; api.rerender(); } }, l))));
  const pane = tuEl('div', { className: 'tu-pane' });
  body.append(pane);
  const commit = (rerender = false) => { api.commit({ rerender }); };
  ({ effects: tuEffects, palette: tuPalette, shapes: tuShapes, patterns: tuPatterns, surfaces: tuSurfaces, json: tuJson }[sel.tab])(pane, theme, checked, sel, commit, ctx);
}

function tuPalette(pane, theme, checked, sel, commit) {
  pane.append(tuEl('p', { className: 'hint' }, `Up to ${TH_LIMITS.colors} named colours. A layer or a surface can then say "ember" instead of "#FF7A1A". "team" is always the team's colour.`));
  const colors = tuIsObj(theme.colors) ? theme.colors : {};
  const tidy = () => { if (Object.keys(colors).length) theme.colors = colors; else delete theme.colors; };
  for (const [n, v] of Object.entries(colors)) {
    const nb = tuEl('input', { type: 'text', value: n, style: 'width:140px' });
    nb.onchange = () => {
      const next = nb.value.trim();
      if (!next || next === n || colors[next] || !TH_NAME_RE.test(next) || next === 'team') { nb.value = n; tuNameHint(nb); return; }
      const re = {};
      for (const [k, x] of Object.entries(colors)) re[k === n ? next : k] = x;
      for (const k of Object.keys(colors)) delete colors[k];
      Object.assign(colors, re);
      commit(true);
    };
    const cb = tuEl('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(v) ? v : '#000000' });
    cb.oninput = () => { colors[n] = cb.value.toUpperCase(); commit(); };
    pane.append(tuEl('div', { className: 'tu-row' }, nb, cb, tuEl('code', {}, v), tuEl('button', { type: 'button', className: 'scn-x', onclick: () => { delete colors[n]; tidy(); commit(true); } }, '×')));
  }
  pane.append(tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => {
    let i = 1; while (colors[`colour${i}`]) i++;
    colors[`colour${i}`] = '#FFFFFF'; theme.colors = colors; commit(true);
  } }, '+ Colour'));
}

// ---- effects ---------------------------------------------------------------------

function tuEffects(pane, theme, checked, sel, commit, ctx) {
  const effects = tuIsObj(theme.effects) ? theme.effects : {};
  const tidy = () => { if (Object.keys(effects).length) theme.effects = effects; else delete theme.effects; };
  const grid = tuEl('div', { className: 'tu-fxgrid' });
  for (const e of TH_EFFECT_ORDER) {
    for (const v of [null, ...TH_EFFECTS[e].variants]) {
      const k = v ? `${e}.${v}` : e;
      const has = tuIsObj(effects[k]);
      if (v && !has && sel.effect !== k) continue;
      const b = checked.effects[k]?.budget;
      grid.append(tuEl('button', { type: 'button', className: 'tu-fx' + (sel.effect === k ? ' on' : '') + (has ? ' set' : ''),
        title: TH_EFFECTS[e].plays,
        onclick: () => { sel.effect = k; sel.layer = 0; commit(true); ctx.preview('effect', e, v); } },
      tuEl('b', {}, v ? `${TH_EFFECTS[e].label} · ${twVariant(e, v)}` : TH_EFFECTS[e].label),
      tuEl('small', {}, has ? `${effects[k].layers?.length || 0} layer${effects[k].layers?.length === 1 ? '' : 's'}${b?.thinned ? ' · over budget' : ''}` : 'the game\'s own')));
    }
  }
  pane.append(grid);
  if (!sel.effect) { ctx.focus?.(null); pane.append(tuEl('p', { className: 'hint' }, 'Pick an effect to theme it. One the theme leaves out keeps the game\'s own look.')); return; }
  const [base, variant] = sel.effect.split('.');
  const def = TH_EFFECTS[base];
  if (!def) return;
  ctx.focus?.(sel.effect, sel.layer >= 0 ? sel.layer : null);
  pane.append(tuEl('h4', {}, `${def.label}${variant ? ` · ${twVariant(base, variant)}` : ''}`), tuEl('p', { className: 'hint' }, `${def.plays} ${def.job} "team" is the colour of ${def.team}.`),
    tuEl('p', { className: 'hint' }, `Tip: ${TH_EFFECT_TIPS[base]}`));
  if (def.variants.length && !variant) {
    pane.append(tuEl('div', { className: 'scn-actions' }, tuEl('span', { className: 'hint' }, 'A look of its own for: '),
      ...def.variants.map((v) => tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => {
        const k = `${base}.${v}`;
        effects[k] ||= { layers: JSON.parse(JSON.stringify(effects[base]?.layers || [])) };
        theme.effects = effects; sel.effect = k; commit(true); ctx.preview('effect', base, v);
      } }, twVariant(base, v)))));
  }
  if (variant) pane.append(tuEl('p', { className: 'hint' }, `Only for ${twVariant(base, variant)}; everything else keeps the ${def.label.toLowerCase()} above.`));
  const fx = effects[sel.effect];
  if (!tuIsObj(fx)) {
    pane.append(tuEl('button', { type: 'button', className: 'btn', onclick: () => {
      const t = tuTemplatesFor(base)[0];
      effects[sel.effect] = { layers: [{ template: t }] };
      theme.effects = effects; sel.layer = 0; commit(true);
    } }, 'Theme this effect'));
    return;
  }
  const res = checked.effects[sel.effect];
  if (res?.budget) {
    const b = res.budget;
    pane.append(tuEl('div', { className: 'ts-bar' + (b.particles > b.of ? ' over' : ''), title: 'Particles each time it plays, of the most the game draws' }, tuEl('span', {}, 'Particles'), tuEl('i', { style: `--w:${Math.min(100, (b.particles / b.of) * 100)}%` }), tuEl('b', {}, `${Math.round(b.particles)} of ${b.of}`)),
      tuEl('div', { className: 'ts-bar' + (b.area > b.areaOf ? ' over' : ''), title: 'All its particles\' sizes added up, in square metres, of the most the game draws' }, tuEl('span', {}, 'Size, all told'), tuEl('i', { style: `--w:${Math.min(100, (b.area / b.areaOf) * 100)}%` }), tuEl('b', {}, `${b.area.toFixed(1)} of ${b.areaOf} m²`)),
      tuEl('p', { className: 'hint' + (b.particles > b.of || b.area > b.areaOf ? ' bad' : '') }, b.particles > b.of || b.area > b.areaOf
        ? 'Over the most the game draws for this effect: it thins every layer out to fit, so it will look sparser than here.'
        : 'How much this effect draws each time, against the most the game allows it.'));
  }
  pane.append(tuEl('p', { className: 'hint' }, 'An effect is layers drawn together, each a batch of particles. Open a layer to change it: the bench plays it again after every change, and "Only layer n" over the picture plays that layer alone.'));
  const layers = Array.isArray(fx.layers) ? fx.layers : (fx.layers = []);
  // The check drops an entry that is not a layer, so count the layers to find each one's result.
  let slot = -1;
  layers.forEach((L, i) => {
    if (!tuIsObj(L)) return;
    slot++;
    const open = sel.layer === i;
    const resolved = res?.layers?.[slot];
    const head = tuEl('div', { className: 'tu-layer-head' },
      tuEl('button', { type: 'button', className: 'tu-tw', onclick: () => { sel.layer = open ? -1 : i; commit(true); } }, open ? '▾' : '▸'),
      resolved ? tuMaskCanvas(resolved.sprite, checked.shapes, 28) : '',
      tuEl('b', { onclick: () => { sel.layer = open ? -1 : i; commit(true); }, style: 'cursor:pointer' }, `${i + 1}. ${L.name || (L.template ? tuTemplateWords(L.template) : 'layer')}`),
      tuEl('small', {}, resolved ? twLayerSays(resolved) : ''),
      tuEl('label', { className: 'sw', title: 'Off switches the layer off without deleting it' }, tuEl('input', { type: 'checkbox', checked: L.enabled !== false, onchange: (e) => { tuPut(L, 'enabled', e.target.checked ? undefined : false); commit(true); } }), 'on'),
      tuEl('span', { className: 'scn-move' },
        tuEl('button', { type: 'button', title: 'Draw earlier (underneath)', onclick: () => { if (i > 0) { [layers[i - 1], layers[i]] = [layers[i], layers[i - 1]]; sel.layer = i - 1; commit(true); } } }, '↑'),
        tuEl('button', { type: 'button', title: 'Draw later (on top)', onclick: () => { if (i < layers.length - 1) { [layers[i + 1], layers[i]] = [layers[i], layers[i + 1]]; sel.layer = i + 1; commit(true); } } }, '↓'),
        tuEl('button', { type: 'button', title: 'Duplicate', onclick: () => { layers.splice(i + 1, 0, JSON.parse(JSON.stringify(L))); commit(true); } }, '⧉')),
      tuEl('button', { type: 'button', className: 'scn-x', title: 'Remove this layer', onclick: () => { layers.splice(i, 1); if (sel.layer >= layers.length) sel.layer = layers.length - 1; commit(true); } }, '×'));
    const card = tuEl('div', { className: 'tu-layer' + (open ? ' open' : '') }, head);
    if (open) card.append(tuLayerForm(L, base, resolved, theme, checked, commit));
    pane.append(card);
  });
  if (layers.length < TH_LIMITS.layers) {
    pane.append(tuEl('div', { className: 'scn-actions' },
      tuSelect(tuTemplatesFor(base).map((t) => [t, `+ ${tuTemplateWords(t)}: ${TH_TEMPLATES[t].about}`]), '', (t) => { layers.push(t ? { template: t } : {}); sel.layer = layers.length - 1; commit(true); }, { blank: '+ Add a layer…' }),
      tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { layers.push({ count: 10 }); sel.layer = layers.length - 1; commit(true); } }, '+ Empty layer')));
  } else pane.append(tuEl('p', { className: 'hint' }, `${TH_LIMITS.layers} layers is the most an effect plays.`));
  if (fx.dissolve !== undefined) {
    pane.append(tuEl('p', { className: 'hint' }, 'This effect also carries a dissolve block, which the theme guide does not describe. OpsForge keeps it exactly as written and neither checks nor previews it; edit it in the JSON tab.'));
  }
  void tidy;
}

const tuTemplateWords = (t) => String(t).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/**
 * A colour: a swatch and a box for team, #RRGGBB or a palette name. `unset`
 * ({ from, value }) is what applies while the box is empty, and where it comes
 * from ("From the template", "Same as All guns"); the box shows it in grey.
 */
function tuColourInput(value, set, { allowTeam = false, unset = null, palette = null } = {}) {
  const wrap = tuEl('span', { className: 'tu-col' });
  const shown = unset && unset.value !== undefined && unset.value !== null ? unset : null;
  const t = tuEl('input', { type: 'text', value: value ?? '', placeholder: shown ? `${shown.from}: ${shown.value}` : allowTeam ? 'team, #RRGGBB or a palette name' : '#RRGGBB or a palette name', style: 'width:180px' });
  const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : palette && /^#[0-9a-f]{6}$/i.test(palette[v] || '') ? palette[v] : null);
  const c = tuEl('input', { type: 'color', value: hex(value) || hex(shown?.value) || '#ffffff' });
  t.oninput = () => set(t.value.trim() || undefined);
  c.oninput = () => { t.value = c.value.toUpperCase(); set(t.value); };
  wrap.append(c, t);
  return wrap;
}

/**
 * One layer, in words. Every key the layer takes for this effect, grouped; the
 * template's (or the game's) value shown where nothing is written; and the keys
 * that would show nothing with the layer as it is, filed apart with the reason.
 */
function tuLayerForm(L, effect, R, theme, checked, commit) {
  const form = tuEl('div', { className: 'tu-lform' });
  const tmpl = typeof L.template === 'string' ? TH_TEMPLATES[L.template]?.layer || {} : {};
  const def = TH_EFFECTS[effect];
  form.append(tuEl('div', { className: 'tu-f' }, tuEl('span', {}, 'Starts from'),
    tuSelect([...tuTemplatesFor(effect), ...(typeof L.template === 'string' && !tuTemplatesFor(effect).includes(L.template) ? [L.template] : [])]
      .map((t) => [t, TH_TEMPLATES[t] ? `${tuTemplateWords(t)}: ${TH_TEMPLATES[t].about}` : `${t} (not a template)`]), L.template, (v) => { tuPut(L, 'template', v || undefined); commit(true); }, { blank: 'Nothing: every setting below is yours' }),
    tuEl('small', {}, L.template ? 'Values in grey come from this template until you set your own. ↺ puts the template\'s value back.' : 'Values in grey are the game\'s defaults until you set your own. ↺ puts the default back.')));
  const shown = (k) => {
    const spec = TH_LAYER_KEYS[k];
    if (!spec || ['template', 'enabled', 'sprite', 'name', 'note'].includes(k)) return false;
    if (spec.only && spec.only !== effect) return false;
    if (def.everyShot && (k === 'rate' || k === 'emit_for' || k === 'bursts')) return false;
    if (k === 'anchor' && def.anchors.length < 2) return false;
    return true;
  };
  const idle = [];
  for (const [g, title] of TW_GROUPS) {
    const box = tuEl('div', { className: 'tu-group' }, tuEl('h5', {}, title));
    let n = 0;
    for (const k of Object.keys(TW_KEY)) {
      if (TW_KEY[k].group !== g || !shown(k)) continue;
      const why = twIdle(effect, R, k);
      const row = tuKeyRow(L, k, effect, tmpl, theme, commit, why);
      if (why) idle.push(row); else { box.append(row); n++; }
    }
    if (n) form.append(box);
  }
  form.append(tuSpriteBox(L, R, tmpl, checked, commit, idle));
  if (idle.length) {
    const d = tuEl('details', { className: 'tu-idle' }, tuEl('summary', {}, `Doing nothing with these values (${idle.length})`),
      tuEl('p', { className: 'hint' }, 'Each of these would make no difference, in the game or here, until something else changes. The reason is under each one.'));
    for (const r of idle) d.append(r);
    form.append(d);
  }
  const about = tuEl('details', { className: 'tu-idle tu-about' }, tuEl('summary', {}, 'Name and note'));
  for (const k of ['name', 'note']) {
    const i = tuEl('input', { type: 'text', value: L[k] ?? '' });
    i.oninput = () => { tuPut(L, k, i.value || undefined); commit(); };
    about.append(tuEl('label', { className: 'tu-f' }, tuEl('span', {}, TW_KEY[k].label), i, tuEl('small', {}, TW_KEY[k].help)));
  }
  form.append(about);
  return form;
}

/**
 * Whether the template's value for a key applies. A template's place to start
 * that this effect does not have is dropped, as the check drops it, and the
 * effect's own first place applies.
 */
const tuTemplateHas = (k, tmpl, effect) => tmpl[k] !== undefined && !(k === 'anchor' && !TH_EFFECTS[effect]?.anchors.includes(tmpl[k]));
/** What applies while a key is unset: the template's value, else the game's default. */
function tuFallback(k, tmpl, effect) {
  if (tuTemplateHas(k, tmpl, effect)) return tmpl[k];
  return TH_LAYER_KEYS[k]?.def;
}
/** Where that value comes from, in words. */
const tuFrom = (k, tmpl, effect) => (tuTemplateHas(k, tmpl, effect) ? 'From the template' : 'Game default');

function tuKeyRow(L, k, effect, tmpl, theme, commit, why) {
  const spec = TH_LAYER_KEYS[k];
  const words = TW_KEY[k];
  const set = L[k] !== undefined;
  const from = tuFrom(k, tmpl, effect);
  const reset = set ? tuEl('button', { type: 'button', className: 'tu-reset', title: from === 'Game default' ? 'Clear your value: back to the game default' : 'Clear your value: back to the template\'s', onclick: () => { delete L[k]; commit(true); } }, '↺') : '';
  const label = tuEl('span', {}, words.label, reset);
  const row = tuEl('div', { className: 'tu-f' + (set ? ' set' : '') + (why ? ' idle' : '') }, label, tuKeyControl(L, k, spec, effect, tuFallback(k, tmpl, effect), theme, commit, from),
    tuEl('small', {}, why || words.help));
  return row;
}

function tuKeyControl(L, k, spec, effect, fallback, theme, commit, from = 'Game default') {
  // `live` writes without drawing the form again (typing, dragging); `done` redraws.
  const live = (v) => { tuPut(L, k, v); commit(false); };
  const done = (v) => { tuPut(L, k, v); commit(true); };
  const unit = spec.unit ? ` ${spec.unit}` : '';
  switch (spec.kind) {
    case 'number': case 'int': return tuSlider(L[k], spec, fallback, live, spec.kind === 'int', () => commit(true));
    case 'range': return tuRangeInput(L[k], spec, fallback, live, () => commit(true), unit);
    case 'bool': {
      const cur = L[k] === undefined ? '' : String(L[k]);
      return tuSeg([['', `${from} (${fallback ? 'yes' : 'no'})`], ['true', 'Yes'], ['false', 'No']], cur, (v) => done(v === '' ? undefined : v === 'true'));
    }
    case 'word': {
      const list = k === 'anchor' ? TH_EFFECTS[effect].anchors : k === 'direction' ? thDirections(effect) : k === 'orient' ? TH_ORIENTS : k === 'blend' ? TH_BLENDS : thSpawnShapes(effect);
      const w = TW_KEY[k].words || {};
      const fb = fallback ?? (k === 'anchor' ? TH_EFFECTS[effect].anchors[0] : undefined);
      return tuSelect(list.map((x) => [x, w[x] || x]), L[k], (v) => done(v || undefined), { blank: `${from}: ${w[fb] || fb || 'none'}` });
    }
    case 'colour': return tuColourInput(L[k], (v) => live(v), { allowTeam: true, unset: { from, value: fallback }, palette: tuIsObj(theme.colors) ? theme.colors : null });
    case 'colours': case 'colourPick': return tuSwatches(L, k, spec, fallback, theme, commit, from);
    case 'curve': case 'numOrCurve': return tuCurveInput(L, k, spec, fallback, commit, unit);
    case 'bursts': return tuBurstsInput(L, k, commit);
    case 'text': { const i = tuEl('input', { type: 'text', value: L[k] ?? '' }); i.oninput = () => live(i.value || undefined); return i; }
    default: return tuEl('span', {}, tuFmt(L[k]));
  }
}

function tuSeg(options, value, onpick) {
  return tuEl('span', { className: 'tu-seg' }, options.map(([v, label]) => tuEl('button', { type: 'button', className: String(v) === String(value) ? 'on' : '', onclick: () => onpick(v) }, label)));
}

function tuSlider(value, spec, placeholder, set, int, done) {
  const wrap = tuEl('span', { className: 'tu-slider' });
  const r = tuEl('input', { type: 'range', min: spec.min, max: spec.max, step: spec.step ?? (int ? 1 : 0.01), value: value ?? placeholder ?? spec.min });
  const n = tuEl('input', { type: 'number', min: spec.min, max: spec.max, step: spec.step ?? (int ? 1 : 'any'), value: value ?? '', placeholder: placeholder ?? '' });
  r.oninput = () => { n.value = r.value; set(tuNum(r.value, int)); };
  n.oninput = () => { const v = tuNum(n.value, int); if (v !== undefined) r.value = v; set(v); };
  if (done) { r.onchange = done; n.onchange = done; wrap.append(r, n, spec.unit ? tuEl('i', {}, spec.unit) : ''); return wrap; }
  // Without a row of its own to carry ↺ (patterns, surfaces), the slider clears itself.
  const clear = tuEl('button', { type: 'button', className: 'scn-x', title: 'Back to the template or default', onclick: () => { n.value = ''; set(undefined); } }, '⟲');
  wrap.append(r, n, clear);
  return wrap;
}

/** A [low, high] range as two boxes; equal (or one empty) writes one number. */
function tuRangeInput(value, spec, fallback, set, done, unit) {
  const [lo, hi] = Array.isArray(value) ? value : value === undefined ? [undefined, undefined] : [value, value];
  const [flo, fhi] = Array.isArray(fallback) ? fallback : [fallback, fallback];
  const box = (v, ph) => tuEl('input', { type: 'number', min: spec.min, max: spec.max, step: spec.step ?? 'any', value: v ?? '', placeholder: ph ?? '', style: 'width:72px' });
  const a = box(lo, flo);
  const b = box(hi === lo && !Array.isArray(value) ? '' : hi, value !== undefined && !Array.isArray(value) ? lo : fhi);
  const write = () => {
    const x = tuNum(a.value, false);
    const y = tuNum(b.value, false);
    if (x === undefined && y === undefined) { set(undefined); return; }
    if (x === undefined || y === undefined || x === y) { set(x ?? y); return; }
    set([Math.min(x, y), Math.max(x, y)]);
  };
  a.oninput = write; b.oninput = write; a.onchange = done; b.onchange = done;
  return tuEl('span', { className: 'tu-range', title: 'One number, or a range: each particle gets its own value between the two' }, a, tuEl('i', {}, 'to'), b, unit ? tuEl('i', {}, unit.trim()) : '');
}

/**
 * An over-life curve: a ready-made shape, or your own points. The blank choice
 * says what applies unset: the template's curve, or the game's default.
 */
function tuCurveInput(L, k, spec, fallback, commit, unit) {
  const presets = TW_CURVES[k] || [];
  const cur = L[k];
  const hasFallback = fallback !== undefined && fallback !== null;
  const nameOf = (v) => { const id = twCurvePreset(k, v); return presets.find(([p]) => p === id)?.[1]; };
  const unsetWords = hasFallback ? `From the template: ${(nameOf(fallback) || 'its own curve').toLowerCase()}` : `Game default: ${(presets[0]?.[1] || 'none').toLowerCase()}`;
  const which = cur === undefined ? '' : twCurvePreset(k, cur);
  const options = presets.filter(([, , v]) => v !== null || hasFallback).map(([id, label]) => [id, label]);
  const wrap = tuEl('span', { className: 'tu-json' });
  const pick = tuSelect([...options, ['custom', 'My own…']], which, (v) => {
    if (v === 'custom') { L[k] = JSON.parse(JSON.stringify(cur ?? fallback ?? TW_CURVE_NONE[k] ?? [[0, 1], [1, 1]])); commit(true); return; }
    const p = presets.find(([id]) => id === v);
    const value = !p ? undefined : p[2] !== null ? p[2] : TW_CURVE_NONE[k];
    tuPut(L, k, value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
    commit(true);
  }, { blank: unsetWords });
  wrap.append(pick);
  if (which === 'custom') {
    const i = tuEl('input', { type: 'text', value: tuFmt(cur), placeholder: tuFmt(fallback), title: spec.kind === 'numOrCurve' ? 'A number, or [[time 0–1, value], …]' : '[[time 0–1, value], …]', style: 'width:150px' });
    i.oninput = () => {
      const s = i.value.trim();
      if (!s) { i.classList.remove('bad'); tuPut(L, k, undefined); commit(false); return; }
      try { const v = JSON.parse(s); i.classList.remove('bad'); tuPut(L, k, v); commit(false); } catch { i.classList.add('bad'); }
    };
    i.onchange = () => commit(true);
    wrap.append(i);
  }
  const shown = cur ?? fallback;
  if (shown !== undefined && shown !== null) wrap.append(tuCurveCanvas(shown, spec.min ?? 0, spec.max ?? 1));
  if (unit && spec.kind === 'numOrCurve') wrap.append(tuEl('i', {}, unit.trim()));
  return wrap;
}

/** Colours as swatches: team, a palette colour, or one of your own. */
function tuSwatches(L, k, spec, fallback, theme, commit, from = 'Game default') {
  const max = spec.kind === 'colourPick' ? TH_LIMITS.colorPick : TH_LIMITS.colorStops;
  const palette = tuIsObj(theme.colors) ? theme.colors : {};
  const raw = L[k];
  const wrap = tuEl('span', { className: 'tu-swatches' });
  // Timed stops ([[t, colour], …]) are kept as written, in their own box.
  if (Array.isArray(raw) && raw.some((x) => Array.isArray(x))) {
    const i = tuEl('input', { type: 'text', value: tuFmt(raw), style: 'width:220px', title: '[[time 0–1, colour], …]' });
    i.oninput = () => { try { L[k] = JSON.parse(i.value); i.classList.remove('bad'); commit(false); } catch { i.classList.add('bad'); } };
    wrap.append(i, tuEl('button', { type: 'button', className: 'btn ghost', title: 'Back to plain colours', onclick: () => { delete L[k]; commit(true); } }, 'Plain colours'));
    return wrap;
  }
  const list = raw === undefined ? [] : Array.isArray(raw) ? [...raw] : [raw];
  const write = (next, re = true) => {
    const clean = next.filter((x) => x !== undefined && x !== '');
    tuPut(L, k, !clean.length ? undefined : clean.length === 1 && spec.kind === 'colours' ? clean[0] : clean);
    commit(re);
  };
  const hexOf = (c) => (c === 'team' ? '#2F8BFF' : palette[c] || (/^#[0-9a-f]{6}$/i.test(c) ? c : '#FFFFFF'));
  list.forEach((c, i) => {
    const kinds = [['team', 'Team'], ['own', 'Colour'], ...Object.keys(palette).map((n) => [n, n])];
    const kind = c === 'team' ? 'team' : palette[c] ? c : 'own';
    const picker = tuEl('input', { type: 'color', value: hexOf(c), disabled: kind !== 'own', title: kind === 'own' ? 'Pick the colour' : kind === 'team' ? 'The team\'s colour, whatever it is' : `The palette's ${c}` });
    picker.oninput = () => { const n = [...list]; n[i] = picker.value.toUpperCase(); list[i] = n[i]; write(n, false); };
    picker.onchange = () => commit(true);
    const s = tuSelect(kinds, kind, (v) => { const n = [...list]; n[i] = v === 'own' ? hexOf(c) : v; write(n); });
    wrap.append(tuEl('span', { className: 'tu-swatch' }, picker, s,
      tuEl('button', { type: 'button', className: 'scn-x', title: 'Remove this colour', onclick: () => { const n = [...list]; n.splice(i, 1); write(n); } }, '×')));
  });
  if (list.length < max) {
    wrap.append(tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => write([...list, list.length ? '#FFFFFF' : 'team']) }, list.length ? '+ Colour' : '+ Choose colours'));
  }
  if (!list.length) wrap.append(tuEl('i', {}, fallback === undefined || fallback === null ? ' None yet.' : ` ${from}: ${Array.isArray(fallback) ? fallback.join(', ') : fallback}`));
  else if (spec.kind === 'colours' && list.length > 1) wrap.append(tuEl('i', {}, ' first to last over its life'));
  return wrap;
}

/** Extra bursts: [seconds, count] rows. */
function tuBurstsInput(L, k, commit) {
  const list = Array.isArray(L[k]) ? L[k] : [];
  const wrap = tuEl('span', { className: 'tu-stack' });
  const write = (re) => { tuPut(L, k, list.length ? list : undefined); commit(re); };
  list.forEach((b, i) => {
    const t = tuEl('input', { type: 'number', min: 0, max: 2, step: 0.05, value: b[0], style: 'width:64px' });
    const n = tuEl('input', { type: 'number', min: 0, max: 150, step: 1, value: b[1], style: 'width:64px' });
    t.oninput = () => { b[0] = tuNum(t.value, false) ?? 0; write(false); };
    n.oninput = () => { b[1] = tuNum(n.value, true) ?? 0; write(false); };
    wrap.append(tuEl('span', { className: 'tu-range' }, 'at', t, tuEl('i', {}, 's,'), n, tuEl('i', {}, 'more'),
      tuEl('button', { type: 'button', className: 'scn-x', onclick: () => { list.splice(i, 1); write(true); } }, '×')));
  });
  if (list.length < TH_LIMITS.bursts) wrap.append(tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { list.push([0.2, 5]); write(true); } }, '+ Burst'));
  return wrap;
}

/** The sprite: its shape, drawn, and the shape keys that reach it. */
function tuSpriteBox(L, R, tmpl, checked, commit, idle) {
  const sp = tuIsObj(L.sprite) ? L.sprite : {};
  const tsp = tuIsObj(tmpl.sprite) ? tmpl.sprite : {};
  const box = tuEl('div', { className: 'tu-group' }, tuEl('h5', {}, 'Shape'));
  const own = Object.keys(tuIsObj(checked.shapes) ? checked.shapes : {});
  const merged = R?.sprite || { shape: 'circle', points: 5, roundness: 0.5, softness: 0.2, inner_radius: 0, edge_noise: 0, ...tsp, ...sp };
  const custom = own.includes(merged.shape) && !TH_BUILTIN_SHAPES.includes(merged.shape);
  box.append(tuMaskCanvas(merged, checked.shapes, 72));
  const write = (k, v, re) => { tuPut(sp, k, v); if (Object.keys(sp).length) L.sprite = sp; else delete L.sprite; commit(re); };
  for (const [k, spec] of Object.entries(TH_SPRITE_KEYS)) {
    const w = TW_SPRITE_KEY[k];
    let ctl;
    if (spec.kind === 'shape') {
      ctl = tuSelect([...TH_BUILTIN_SHAPES.map((s) => [s, TW_SHAPE_WORDS[s] || s]), ...own.map((s) => [s, `${s} (yours)`])], sp.shape, (v) => write('shape', v || undefined, true), { blank: `${tsp.shape ? 'From the template' : 'Game default'}: ${TW_SHAPE_WORDS[tsp.shape || 'circle'] || tsp.shape}` });
    } else ctl = tuSlider(sp[k], spec, tsp[k] ?? spec.def, (v) => write(k, v, false), spec.kind === 'int', () => commit(true));
    const why = k === 'shape' ? null : twSpriteIdle(merged, k, custom);
    const reset = sp[k] !== undefined ? tuEl('button', { type: 'button', className: 'tu-reset', title: tsp[k] !== undefined ? 'Clear your value: back to the template\'s' : 'Clear your value: back to the game default', onclick: () => write(k, undefined, true) }, '↺') : '';
    const row = tuEl('div', { className: 'tu-f' + (sp[k] !== undefined ? ' set' : '') + (why ? ' idle' : '') }, tuEl('span', {}, w.label, reset), ctl, tuEl('small', {}, why || w.help));
    if (why) idle.push(row); else box.append(row);
  }
  return box;
}

// ---- shapes ----------------------------------------------------------------------

function tuShapes(pane, theme, checked, sel, commit) {
  pane.append(tuEl('p', { className: 'hint' }, `Draw your own particle shapes from simple parts, one after another: each part adds to the shape, cuts out of it, or keeps only where they overlap. Up to ${TH_LIMITS.shapes} shapes. Use one in a layer's Shape, or in a pattern; one nobody uses is left out by the game.`));
  const shapes = tuIsObj(theme.shapes) ? theme.shapes : {};
  const tidy = () => { if (Object.keys(shapes).length) theme.shapes = shapes; else delete theme.shapes; };
  const names = Object.keys(shapes);
  if (!names.includes(sel.shape)) sel.shape = names[0] || null;
  pane.append(tuEl('div', { className: 'tu-themes' }, names.map((n) => tuEl('button', { type: 'button', className: 'chip' + (n === sel.shape ? ' on' : ''), onclick: () => { sel.shape = n; commit(true); } }, n)),
    tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => {
      let i = 1; while (shapes[`shape${i}`] || TH_BUILTIN_SHAPES.includes(`shape${i}`)) i++;
      shapes[`shape${i}`] = { parts: [{ add: 'circle', size: 0.7 }] }; theme.shapes = shapes; sel.shape = `shape${i}`; commit(true);
    } }, '+ Shape')));
  if (!sel.shape) return;
  const s = shapes[sel.shape];
  if (!tuIsObj(s)) return;
  const parts = Array.isArray(s.parts) ? s.parts : (s.parts = []);
  let cov = null;
  try { cov = thShapeCoverage(s); } catch { /* unreadable */ }
  const nb = tuEl('input', { type: 'text', value: sel.shape });
  nb.onchange = () => {
    const next = nb.value.trim();
    if (!next || next === sel.shape || shapes[next] || !TH_NAME_RE.test(next) || TH_BUILTIN_SHAPES.includes(next) || next.length > TH_LIMITS.shapeName) { nb.value = sel.shape; tuNameHint(nb); return; }
    const re = {};
    for (const [k, v] of Object.entries(shapes)) re[k === sel.shape ? next : k] = v;
    for (const k of Object.keys(shapes)) delete shapes[k];
    Object.assign(shapes, re);
    // Follow it in every sprite and print block.
    const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (tuIsObj(o)) for (const [k, v] of Object.entries(o)) { if (k === 'shape' && v === sel.shape) o[k] = next; else walk(v); } };
    walk(theme.effects); walk(theme.patterns);
    sel.shape = next;
    commit(true);
  };
  const big = tuMaskCanvas({ shape: sel.shape, softness: 0.05 }, { [sel.shape]: s }, 160);
  const small = tuMaskCanvas({ shape: sel.shape, softness: 0.2 }, { [sel.shape]: s }, 16);
  small.style.width = '16px';
  pane.append(tuEl('div', { className: 'tu-shape' },
    tuEl('div', {}, big, tuEl('div', { className: 'hint' }, small, ' from 15 m away'),
      cov ? tuEl('div', { className: 'hint' + (cov.fraction < 0.02 || cov.fraction > 0.9 || cov.edge ? ' bad' : '') }, `Fills ${Math.round(cov.fraction * 100)}% of the particle${cov.edge ? ', and runs into its edge, so it will look cut off' : ''}.${cov.fraction < 0.02 ? ' Too little to see from any distance.' : cov.fraction > 0.9 ? ' Nearly a plain square.' : ''}`) : ''),
    tuEl('div', { className: 'tu-parts' },
      tuEl('label', { className: 'scn-f' }, tuEl('span', {}, 'Name'), nb),
      ...parts.map((p, i) => tuPartRow(p, i, parts, commit)),
      parts.length < TH_LIMITS.parts ? tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { parts.push({ add: 'circle', size: 0.3, at: [0, 0] }); commit(true); } }, '+ Part') : '',
      tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { delete shapes[sel.shape]; tidy(); sel.shape = null; commit(true); } }, 'Delete shape'))));
}

function tuPartRow(p, i, parts, commit) {
  const op = TH_SHAPE_OPS.find((o) => p[o] !== undefined) || 'add';
  const prim = p[op];
  const def = TH_PRIMITIVES[prim] || TH_PRIMITIVES.circle;
  const row = tuEl('div', { className: 'tu-part' });
  row.append(tuSelect(TH_SHAPE_OPS.map((o) => [o, i === 0 && o !== 'add' ? `${TW_SHAPE_OPS[o]} (as the first part, leaves nothing)` : TW_SHAPE_OPS[o]]), op, (v) => { const pr = p[op]; delete p[op]; p[v] = pr; commit(true); }),
    tuSelect(Object.keys(TH_PRIMITIVES).map((k) => [k, TW_PRIMITIVE[k] || k]), prim, (v) => {
      const keep = { [op]: v };
      const nd = TH_PRIMITIVES[v];
      if (nd.needs.includes('size')) keep.size = p.size ?? 0.4;
      if (nd.needs.includes('from')) { keep.from = [-0.4, 0]; keep.to = [0.4, 0]; keep.width = 0.15; }
      if (nd.needs.includes('vertices')) keep.vertices = [[-0.5, -0.4], [0.5, -0.4], [0, 0.5]];
      if (!nd.free && p.at) keep.at = p.at;
      for (const k of Object.keys(p)) delete p[k];
      Object.assign(p, keep);
      commit(true);
    }));
  const num = (k, range, int) => {
    const i = tuEl('input', { type: 'number', step: int ? 1 : 0.02, min: range?.[0], max: range?.[1], value: p[k] ?? '', placeholder: TH_PART_DEFAULTS[k] ?? '', style: 'width:64px' });
    i.oninput = () => { tuPut(p, k, tuNum(i.value, int)); commit(); };
    return tuEl('label', { className: 'scn-f inline', title: TW_PART_KEY[k]?.[1] || '' }, tuEl('span', {}, TW_PART_KEY[k]?.[0] || k), i);
  };
  const pair = (k) => {
    const i = tuEl('input', { type: 'text', value: tuFmt(p[k]), placeholder: k === 'size' ? '0.4 or [w, h]' : '[x, y]', style: 'width:90px' });
    i.oninput = () => { const s = i.value.trim(); if (!s) { tuPut(p, k, undefined); commit(); return; } try { p[k] = JSON.parse(s); i.classList.remove('bad'); commit(); } catch { i.classList.add('bad'); } };
    return tuEl('label', { className: 'scn-f inline', title: TW_PART_KEY[k]?.[1] || '' }, tuEl('span', {}, TW_PART_KEY[k]?.[0] || k), i);
  };
  // A round part looks the same turned any way, and the first part has nothing before it to
  // blend into: those boxes are left out unless they already hold a value.
  const round = (prim === 'circle' || prim === 'ring') && !(Array.isArray(p.size) && Number(p.size[0]) !== Number(p.size[1]));
  if (!def.free) row.append(pair('size'), pair('at'), ...(round && p.rotate === undefined ? [] : [num('rotate', [-360, 360])]));
  for (const k of def.needs) if (k === 'from' || k === 'to' || k === 'vertices') row.append(pair(k));
  for (const k of def.own) row.append(num(k, TH_PART_RANGES[k], k === 'sides' || k === 'points'));
  row.append(i > 0 || p.smooth !== undefined ? num('smooth', TH_PART_RANGES.smooth) : '',
    tuEl('label', { className: 'sw', title: 'A copy of this part flipped across the middle, left to right' }, tuEl('input', { type: 'checkbox', checked: p.mirror === true, onchange: (e) => { tuPut(p, 'mirror', e.target.checked ? true : undefined); commit(); } }), 'Mirror'),
    tuEl('span', { className: 'scn-move' },
      tuEl('button', { type: 'button', title: 'Earlier', onclick: () => { if (i > 0) { [parts[i - 1], parts[i]] = [parts[i], parts[i - 1]]; commit(true); } } }, '↑'),
      tuEl('button', { type: 'button', title: 'Later', onclick: () => { if (i < parts.length - 1) { [parts[i + 1], parts[i]] = [parts[i], parts[i + 1]]; commit(true); } } }, '↓')),
    tuEl('button', { type: 'button', className: 'scn-x', title: 'Remove this part', onclick: () => { parts.splice(i, 1); commit(true); } }, '×'));
  return row;
}

// ---- patterns ----------------------------------------------------------------------

const TU_ITEM_WORDS = { handgun: 'Handgun', smg: 'SMG', shotgun: 'Shotgun', sniper: 'Sniper', rpg: 'RPG', minigun: 'Minigun', grenade: 'Grenade', flashbang: 'Flashbang', healthpack: 'Health pack', shield: 'Riot shield' };
const TU_BLOCK_KEY_WORDS = {
  size: ['Size', 'm', 'A stripe\'s width, a dot\'s or a print\'s size, in metres on the gun.'],
  amount: ['Strength', '', '0 to 1: how strongly it shows.'],
  spacing: ['Spacing', 'm', 'From one to the next.'],
  angle: ['Angle', '°', ''],
  density: ['How much', '', 'How much of the tile it covers, 0 to 1.'],
  count: ['Copies', '', 'Prints on each tile.'],
  shape: ['Shape', '', ''],
  upright: ['Upright', '', 'Off turns each copy at random.'],
  wobble: ['Wobble', '', 'How wavy the bands are.'],
  color: ['Colour', '', ''],
  colors: ['Colours in turn', '', 'Up to 4, used one after another. Replaces Colour.'],
  as: ['Sits as', '', ''],
};
const TU_BLOCK_AS_WORDS = { paint: 'glossy paint', metal: 'polished metal set in', engrave: 'cut in: a groove, no colour', glow: 'glowing, bright in any light' };

function tuPatterns(pane, theme, checked, sel, commit, ctx) {
  pane.append(tuEl('p', { className: 'hint' }, `A pattern is a square tile repeated over a part of a gun or a piece of gear, built from blocks drawn in order (later ones on top). Sizes are metres on the real gun, so a pattern is the same size on every one. Paint blocks lay colour over the part's finish; relief blocks shape the surface itself. Up to ${TH_LIMITS.patterns} patterns, ${TH_LIMITS.blocks} blocks each. Put one on a part in Surfaces.`));
  const patterns = tuIsObj(theme.patterns) ? theme.patterns : {};
  const tidy = () => { if (Object.keys(patterns).length) theme.patterns = patterns; else delete theme.patterns; };
  const names = Object.keys(patterns);
  if (!names.includes(sel.pattern)) sel.pattern = names[0] || null;
  pane.append(tuEl('div', { className: 'tu-themes' }, names.map((n) => tuEl('button', { type: 'button', className: 'chip' + (n === sel.pattern ? ' on' : ''), onclick: () => { sel.pattern = n; commit(true); } }, n)),
    tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => {
      let i = 1; while (patterns[`pattern${i}`]) i++;
      patterns[`pattern${i}`] = { tile: 0.1, blocks: [{ add: 'stripes', color: '#000000', spacing: 0.02 }] }; theme.patterns = patterns; sel.pattern = `pattern${i}`; commit(true);
    } }, '+ Pattern')));
  if (!sel.pattern) return;
  const pat = patterns[sel.pattern];
  if (!tuIsObj(pat)) return;
  let tile = null;
  try { tile = tsPatternCanvas(pat, checked.shapes || {}, 160).canvas; tile.className = 'tu-tile'; } catch { /* unreadable */ }
  const blocks = Array.isArray(pat.blocks) ? pat.blocks : (pat.blocks = []);
  const tileIn = tuEl('input', { type: 'number', min: TH_PATTERN_TILE.min, max: TH_PATTERN_TILE.max, step: 0.01, value: pat.tile ?? '', placeholder: String(TH_PATTERN_TILE.def), style: 'width:80px' });
  tileIn.oninput = () => { tuPut(pat, 'tile', tuNum(tileIn.value, false)); commit(); };
  tileIn.onchange = () => commit(true);
  const used = tuPatternUsers(theme, sel.pattern);
  const wrap = tuEl('div', { className: 'tu-shape' }, tuEl('div', {}, tile || '', tuEl('div', { className: 'hint' }, 'One tile')),
    tuEl('div', { className: 'tu-parts' }, tuEl('label', { className: 'scn-f' }, tuEl('span', {}, 'Repeats every'), tileIn, tuEl('small', {}, `m (${TH_PATTERN_TILE.min} to ${TH_PATTERN_TILE.max})`)),
      tuEl('p', { className: 'hint' + (used.length ? '' : ' bad') }, used.length ? `On: ${used.join(', ')}.` : 'No part wears this pattern yet, so the game leaves it out. Choose it for a part in Surfaces.')));
  const list = wrap.lastChild;
  const shapeNames = [...TH_BUILTIN_SHAPES.map((s) => [s, TW_SHAPE_WORDS[s] || s]), ...Object.keys(checked.shapes || {}).map((s) => [s, `${s} (yours)`])];
  blocks.forEach((b, i) => {
    if (!tuIsObj(b)) return;
    const paint = TH_PAINT_BLOCKS[b.add];
    const def = paint || TH_RELIEF_BLOCKS[b.add];
    const row = tuEl('div', { className: 'tu-part' });
    row.append(tuEl('b', { style: 'min-width:18px' }, `${i + 1}.`), tuSelect([...Object.entries(TH_PAINT_BLOCKS).map(([k, v]) => [k, `Paint: ${v.label.toLowerCase()}`]), ...Object.entries(TH_RELIEF_BLOCKS).map(([k, v]) => [k, `Relief: ${v.label.toLowerCase()}`])], b.add, (v) => {
      const keep = { add: v };
      if (TH_PAINT_BLOCKS[v]) keep.color = b.color || '#000000';
      if (v === 'print') keep.shape = 'star';
      for (const k of Object.keys(b)) delete b[k];
      Object.assign(b, keep);
      commit(true);
    }));
    // Size only where the block has one; anything already written is kept and shown.
    const keys = [...(def?.size !== undefined || b.size !== undefined ? ['size'] : []), 'amount', ...(def?.keys || []), ...(paint ? ['as', 'color', 'colors'] : [])];
    for (const k of keys) {
      const [label, unit, help] = TU_BLOCK_KEY_WORDS[k] || [k, '', ''];
      let ctl;
      let idle = null;
      if (k === 'color') {
        if (b.as === 'engrave') idle = 'An engraving has no colour.';
        else if (Array.isArray(b.colors) && b.colors.length) idle = 'Colours in turn are used instead.';
        ctl = tuColourInput(b.color, (v) => { tuPut(b, 'color', v); commit(); });
      } else if (k === 'as') ctl = tuSelect(TH_BLOCK_AS.map((a) => [a, TU_BLOCK_AS_WORDS[a] || a]), b.as, (v) => { tuPut(b, 'as', v || undefined); commit(true); }, { blank: 'Game default: glossy paint' });
      else if (k === 'angle') ctl = tuSelect(TH_BLOCK_ANGLES.map((a) => [a, `${a}°`]), b.angle, (v) => { tuPut(b, 'angle', v === '' ? undefined : Number(v)); commit(); }, { blank: 'Game default: 0°' });
      else if (k === 'shape') ctl = tuSelect(shapeNames, b.shape, (v) => { tuPut(b, 'shape', v || undefined); commit(true); }, { blank: b.add === 'speckle' ? 'Game default: circle' : '— choose one —' });
      else if (k === 'upright') ctl = tuSeg([['', 'Game default (no)'], ['true', 'Yes'], ['false', 'No']], b.upright === undefined ? '' : String(b.upright), (v) => { tuPut(b, 'upright', v === '' ? undefined : v === 'true'); commit(true); });
      else if (k === 'colors') {
        if (b.as === 'engrave') idle = 'An engraving has no colour.';
        ctl = tuEl('span', { className: 'tu-swatches' });
        const cols = Array.isArray(b.colors) ? [...b.colors] : [];
        cols.forEach((c, j) => ctl.append(tuEl('span', { className: 'tu-swatch' }, tuColourInput(c, (v) => { cols[j] = v; tuPut(b, 'colors', cols.filter(Boolean).length ? cols.filter(Boolean) : undefined); commit(); }),
          tuEl('button', { type: 'button', className: 'scn-x', onclick: () => { cols.splice(j, 1); tuPut(b, 'colors', cols.length ? cols : undefined); commit(true); } }, '×'))));
        if (cols.length < 4) ctl.append(tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { cols.push(b.color || '#FFFFFF'); b.colors = cols; commit(true); } }, '+ Colour'));
      } else {
        ctl = tuEl('input', { type: 'number', step: k === 'count' ? 1 : k === 'amount' || k === 'density' || k === 'wobble' ? 0.05 : 0.001, value: b[k] ?? '', placeholder: k === 'size' ? String(def?.size ?? '') : k === 'amount' ? '1' : k === 'count' ? '6' : k === 'wobble' ? '0.5' : '', style: 'width:80px' });
        ctl.oninput = () => { tuPut(b, k, tuNum(ctl.value, k === 'count')); commit(); };
        ctl.onchange = () => commit(true);
      }
      row.append(tuEl('label', { className: 'scn-f inline' + (idle ? ' idle' : ''), title: idle || help }, tuEl('span', {}, label + (unit && unit !== '°' ? ` (${unit})` : '')), ctl));
    }
    row.append(tuEl('span', { className: 'scn-move' },
      tuEl('button', { type: 'button', title: 'Draw earlier (underneath)', onclick: () => { if (i > 0) { [blocks[i - 1], blocks[i]] = [blocks[i], blocks[i - 1]]; commit(true); } } }, '↑'),
      tuEl('button', { type: 'button', title: 'Draw later (on top)', onclick: () => { if (i < blocks.length - 1) { [blocks[i + 1], blocks[i]] = [blocks[i], blocks[i + 1]]; commit(true); } } }, '↓')),
    tuEl('button', { type: 'button', className: 'scn-x', title: 'Remove this block', onclick: () => { blocks.splice(i, 1); commit(true); } }, '×'));
    if (def) row.append(tuEl('small', { className: 'hint', style: 'flex-basis:100%' }, `${def.label}.${b.as === 'engrave' ? ' Engraved: leave the colour out.' : ''}`));
    list.append(row);
  });
  if (blocks.length < TH_LIMITS.blocks) list.append(tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { blocks.push({ add: 'dots', color: '#000000' }); commit(true); } }, '+ Block'));
  list.append(tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { delete patterns[sel.pattern]; tidy(); sel.pattern = null; commit(true); } }, 'Delete pattern'));
  pane.append(wrap);
  void ctx;
}

/** Which surfaces' parts wear a pattern, in words. */
function tuPatternUsers(theme, name) {
  const out = [];
  const surfaces = tuIsObj(theme.surfaces) ? theme.surfaces : {};
  for (const [k, blk] of Object.entries(surfaces)) {
    if (!tuIsObj(blk?.parts)) continue;
    for (const [pn, p] of Object.entries(blk.parts)) if (tuIsObj(p) && p.pattern === name) out.push(`${tuSurfaceWords(k)} ${pn}`);
  }
  return out;
}
const tuSurfaceWords = (k) => (k === 'gun' ? 'all guns\'' : k === 'gear' ? 'all gear\'s' : `the ${TU_ITEM_WORDS[k.split('.')[1]] || k}'s`);

// ---- surfaces ------------------------------------------------------------------------

const TU_FINISH_WORDS = {
  metal: 'Metal: polished, your colour in its reflections',
  lacquer: 'Lacquer: glossy paint in your colour',
  natural: 'Natural: its own texture (wood stays wood)',
  stock: 'Stock: the game\'s own look, untouched',
};

function tuSurfaces(pane, theme, checked, sel, commit, ctx) {
  pane.append(tuEl('p', { className: 'hint' }, 'How the guns and gear look. "All guns" and "All gear" set every one; a single gun or piece of gear goes over that, setting by setting. A gun looks the same whoever holds it, so "team" means nothing here. The turntable on the right shows the item you pick. A value in grey is what applies until you set your own: the game\'s default, or for a single gun what All guns says.'));
  const surfaces = tuIsObj(theme.surfaces) ? theme.surfaces : {};
  const tidy = () => { if (Object.keys(surfaces).length) theme.surfaces = surfaces; else delete theme.surfaces; };
  const keys = [['gun', 'All guns'], ...TH_GUNS.map((g) => [`gun.${g}`, TU_ITEM_WORDS[g] || g]), ['gear', 'All gear'], ...TH_GEAR.map((g) => [`gear.${g}`, TU_ITEM_WORDS[g] || g]), ['gun_hologram', 'Gun pickup hologram'], ['map_hologram', 'Map pickup hologram'], ['kill_confirm', 'Kill confirm']];
  if (!keys.some(([k]) => k === sel.surface)) sel.surface = 'gun';
  pane.append(tuEl('div', { className: 'tu-themes' }, keys.map(([k, l]) => tuEl('button', { type: 'button', className: 'chip' + (k === sel.surface ? ' on' : '') + (surfaces[k] ? ' set' : ''), onclick: () => {
    sel.surface = k;
    commit(true);
    const item = k.includes('.') ? k.split('.')[1] : k === 'gear' ? 'grenade' : 'handgun';
    ctx.preview('item', item, k.endsWith('hologram') ? k : null);
  } }, l))));
  const k = sel.surface;
  const blk = tuIsObj(surfaces[k]) ? surfaces[k] : {};
  const save = (re = false) => { if (Object.keys(blk).length) surfaces[k] = blk; else delete surfaces[k]; tidy(); commit(re); };
  const row = (label, ctl, help, idle) => tuEl('div', { className: 'tu-f' + (idle ? ' idle' : '') }, tuEl('span', {}, label), ctl, tuEl('small', {}, idle || help || ''));
  if (k === 'kill_confirm' || k.endsWith('hologram')) {
    const max = k === 'kill_confirm' ? 2 : 3;
    const names = k === 'kill_confirm' ? ['Ring', 'Crosshair'] : ['Body colour', 'Second body colour', 'Grid lines'];
    const helps = k === 'kill_confirm' ? ['The big ring that bursts out. One colour is usually best.', 'Left out, a lighter tint of the ring.']
      : ['It shimmers between the first two.', 'Left out, the first again.', 'Drawn at double strength. Left out, the colours repeat in order.'];
    const cols = Array.isArray(blk.colors) ? blk.colors : [];
    for (let i = 0; i < max; i++) {
      pane.append(row(names[i], tuColourInput(cols[i], (v) => {
        const next = [...cols]; next[i] = v; const clean = next.filter(Boolean);
        tuPut(blk, 'colors', clean.length ? clean : undefined); save();
      }), helps[i], i > 0 && !cols[0] ? 'Set the first colour first: the game reads them in order.' : null));
    }
    if (k !== 'kill_confirm') {
      pane.append(row('Grid cells across', tuSlider(blk.grid, { min: 12, max: 48, step: 1 }, 33, (v) => { tuPut(blk, 'grid', v); save(); }, true), '12 to 48; the game\'s is 33.'));
      pane.append(row('Solidity', tuSlider(blk.opacity, { min: 0.5, max: 1, step: 0.05 }, 0.8, (v) => { tuPut(blk, 'opacity', v); save(); }), '0.5 is see-through, 1 solid.'));
      pane.append(tuEl('p', { className: 'hint' }, 'The hologram over a pickup: it should read as "something to pick up" from across the room.'));
    } else pane.append(tuEl('p', { className: 'hint' }, 'Only the killer sees it, for under half a second: a crosshair pops in and a ring bursts out round it. Its shapes and timing are always the game\'s; the theme gives the colour. A vivid colour with one channel near FF reads best.'));
    return;
  }
  const gear = k.startsWith('gear');
  const partNames = gear ? TH_GEAR_PARTS : TH_GUN_PARTS;
  const parts = tuIsObj(blk.parts) ? blk.parts : {};
  // A single item goes over "All guns" / "All gear" key by key.
  const baseBlk = k.includes('.') ? surfaces[gear ? 'gear' : 'gun'] : null;
  const baseParts = tuIsObj(baseBlk?.parts) ? baseBlk.parts : {};
  const item = k.includes('.') ? k.split('.')[1] : null;
  const sameAs = `Same as ${gear ? 'All gear' : 'All guns'}`;
  const notes = !gear && item ? TH_GUN_PART_NOTES[item] : null;
  const patternNames = Object.keys(tuIsObj(theme.patterns) ? theme.patterns : {});
  const GEAR_NOTES = { grenade: { body: 'the lime shell', fittings: 'lever, pin and ring, fuse' }, flashbang: { body: 'the blue canister and its rings', fittings: 'lever, ring, the dark caps' },
    healthpack: { body: 'almost nothing: style the fittings', fittings: 'the whole casing' }, shield: { body: 'ignored: the face shows the holder\'s team', fittings: 'rim, back, handles, the window frame' } };
  const PART_WORDS = { frame: 'Frame', grip: 'Grip', magazine: 'Magazine', fittings: 'Fittings', sights: 'Sights', ammo: 'Ammo', body: 'Body' };
  const PART_HELP = { frame: 'The main body and barrel.', grip: 'Whatever is wood or coloured on the normal gun.', magazine: 'What holds the ammo.', fittings: 'Small moving pieces: trigger, hammer, fins.', sights: 'The laser, the sights, the ammo counter\'s box.', ammo: 'Visible rounds, the RPG\'s rocket.', body: 'The item\'s shell.' };
  for (const pn of partNames) {
    const p = tuIsObj(parts[pn]) ? parts[pn] : {};
    const base = tuIsObj(baseParts[pn]) ? baseParts[pn] : {};
    const eff = { ...base, ...p };
    const finish = eff.finish ?? (eff.color ? 'metal' : null);
    const finished = finish === 'metal' || finish === 'lacquer';
    const write = (re = false) => { if (Object.keys(p).length) parts[pn] = p; else delete parts[pn]; if (Object.keys(parts).length) blk.parts = parts; else delete blk.parts; save(re); };
    const what = gear ? GEAR_NOTES[item]?.[pn] : notes?.[pn];
    const card = tuEl('div', { className: 'tu-group' }, tuEl('h5', {}, PART_WORDS[pn] || pn, tuEl('small', { className: 'hint', style: 'font-weight:400;margin-left:8px' },
      what !== undefined ? (what || 'none on this gun') : PART_HELP[pn] || '')));
    const unsetFinish = base.finish ? `${sameAs}: ${TU_FINISH_WORDS[base.finish]?.split(':')[0].toLowerCase() || base.finish}` : eff.color ? 'Game default: metal, as it has a colour' : 'Game default: the game\'s own look';
    card.append(row('Finish', tuSelect(TH_FINISHES.map((f) => [f, TU_FINISH_WORDS[f] || f]), p.finish, (v) => { tuPut(p, 'finish', v || undefined); write(true); }, { blank: unsetFinish }), ''));
    const colourIdle = finish === 'natural' || finish === 'stock' ? `A ${finish} part keeps its own colours.` : null;
    const palette = tuIsObj(theme.colors) ? theme.colors : {};
    const colourOpts = { unset: { from: sameAs, value: base.color }, palette };
    const colourCtl = gear ? tuEl('span', { className: 'tu-col' }, tuColourInput(p.color, (v) => { tuPut(p, 'color', v); write(); }, colourOpts), tuEl('button', { type: 'button', className: 'btn ghost', title: 'The item\'s own colour in the game (steel on fittings)', onclick: () => { p.color = 'own'; write(true); } }, 'Its own'))
      : tuColourInput(p.color, (v) => { tuPut(p, 'color', v); write(); }, colourOpts);
    card.append(row('Colour', colourCtl, finish === 'metal' ? 'The colour of its reflections: gold, chrome (white), copper.' : finish === 'lacquer' ? 'The paint.' : 'Metal and lacquer need one.', colourIdle));
    card.append(row('Shine', tuSlider(p.shine, { min: 0, max: 1, step: 0.05 }, base.shine ?? 0.5, (v) => { tuPut(p, 'shine', v); write(); }), '0 is satin, 1 a mirror.',
      finished ? null : finish ? `Only metal and lacquer shine; a ${finish} part keeps its own.` : 'Give it a colour or a finish first.'));
    card.append(row('Pattern', tuSelect([['none', 'None (takes one away)'], ...patternNames.map((n) => [n, n])], p.pattern, (v) => { tuPut(p, 'pattern', v || undefined); write(true); },
      { blank: base.pattern ? `${sameAs}: ${base.pattern}` : 'Game default: none' }),
    patternNames.length ? 'Over the finish.' : 'Make one in Patterns first.', finish === 'stock' ? 'A stock part is the game\'s look, untouched.' : null));
    if (eff.pattern && eff.pattern !== 'none') card.append(row('Pattern size', tuSlider(p.pattern_scale, { min: 0.5, max: 2, step: 0.05 }, base.pattern_scale ?? 1, (v) => { tuPut(p, 'pattern_scale', v); write(); }), '2 is twice as big on this part, 0.5 half.'));
    pane.append(card);
  }
  const anyFinished = partNames.some((pn) => { const e = { ...(tuIsObj(baseParts[pn]) ? baseParts[pn] : {}), ...(tuIsObj(parts[pn]) ? parts[pn] : {}) }; const f = e.finish ?? (e.color ? 'metal' : null); return f === 'metal' || f === 'lacquer'; });
  const more = tuEl('div', { className: 'tu-group' }, tuEl('h5', {}, gear ? 'The whole item' : 'The whole gun'));
  const pal = tuIsObj(theme.colors) ? theme.colors : {};
  more.append(row('Outline glow', tuColourInput(blk.edge, (v) => { tuPut(blk, 'edge', v); save(); }, { unset: { from: sameAs, value: baseBlk?.edge }, palette: pal }), 'A sharp glow along the outline of finished parts.', anyFinished ? null : 'Only finished (metal or lacquer) parts get the outline.'));
  more.append(row('Outline strength', tuSlider(blk.edge_amount, { min: 0, max: 0.8, step: 0.05 }, 0.4, (v) => { tuPut(blk, 'edge_amount', v); save(); }), 'The player\'s own gun is in view all match: keep it low.', blk.edge || baseBlk?.edge ? null : 'Only with an outline glow colour.'));
  if (!gear) {
    more.append(row('Colour grade', tuColourInput(blk.tint, (v) => { tuPut(blk, 'tint', v); save(); }, { unset: { from: sameAs, value: baseBlk?.tint }, palette: pal }), 'Multiplied over the whole gun, last: a grade, not a finish.'));
    more.append(row('Grade strength', tuSlider(blk.tint_amount, { min: 0, max: 0.8, step: 0.05 }, 0.5, (v) => { tuPut(blk, 'tint_amount', v); save(); }), 'How strongly the grade shows.', blk.tint || baseBlk?.tint ? null : 'Only with a colour grade.'));
    const ctr = tuIsObj(blk.counter) ? blk.counter : {};
    const w = () => { if (Object.keys(ctr).length) blk.counter = ctr; else delete blk.counter; save(); };
    more.append(row('Ammo counter numbers', tuColourInput(ctr.digits, (v) => { tuPut(ctr, 'digits', v); w(); }, { unset: { from: sameAs, value: baseBlk?.counter?.digits }, palette: pal }), 'Lightened by the game when too dark to read. The empty counter\'s red is always the game\'s.'),
      row('Ammo counter lights', tuColourInput(ctr.screen, (v) => { tuPut(ctr, 'screen', v); w(); }, { unset: { from: sameAs, value: baseBlk?.counter?.screen }, palette: pal }), 'Its glowing lights.'));
  }
  pane.append(more);
}

function tuJson(pane, theme, checked, sel, commit) {
  const t = tuEl('textarea', { className: 'scn-json', rows: 24, spellcheck: false, value: JSON.stringify(theme, null, 2) });
  const msg = tuEl('small', { className: 'hint' });
  t.oninput = () => {
    try {
      const v = JSON.parse(t.value);
      for (const k of Object.keys(theme)) delete theme[k];
      Object.assign(theme, v);
      t.classList.remove('bad');
      msg.textContent = '';
      commit();
    } catch (e) { t.classList.add('bad'); msg.textContent = `Not JSON yet: ${e.message}`; }
  };
  pane.append(tuEl('p', { className: 'hint' }, 'This one theme, as it sits in the scenario file.'), t, msg);
}

// ---- Look: who wears which theme ---------------------------------------------------

export function renderLookSection(body, api, ctx) {
  const d = api.doc;
  const names = Object.keys(tuIsObj(d.themes) ? d.themes : {});
  const pick = (value, set, blank) => {
    const wrap = tuEl('span', { className: 'tu-col' });
    const s = tuSelect([...names, ['__other', 'another scenario\'s…']], names.includes(value) ? value : value ? '__other' : '', (v) => {
      if (v === '__other') { other.hidden = false; other.focus(); return; }
      other.hidden = true; set(v || undefined);
    }, { blank });
    const other = tuEl('input', { type: 'text', value: value && !names.includes(value) ? value : '', placeholder: 'scenario id/theme name', hidden: !(value && !names.includes(value)), style: 'width:180px' });
    other.oninput = () => set(other.value.trim() || undefined);
    wrap.append(s, other);
    return wrap;
  };
  body.append(tuEl('h3', {}, 'Look'),
    tuEl('p', { className: 'hint' }, 'Who is drawn in which theme. Each player gets the first that applies: their skin\'s, then their role\'s or player slot\'s, then their team\'s, then the scenario\'s. A gun is always drawn in its holder\'s theme.'));
  if (api.manager < SCN_MANAGER_LATEST) body.append(tuEl('p', { className: 'hint bad' }, 'This scenario is for the earlier Manager (About → More settings), which refuses any file that gives out a theme.'));
  const anySet = d.theme !== undefined || (Array.isArray(d.skinThemes) && d.skinThemes.length)
    || Object.values(tuIsObj(d.modes) ? d.modes : {}).some((sec) => Array.isArray(sec?.scopes) && sec.scopes.some((x) => x?.theme !== undefined));
  let host = body;
  if (!names.length && !anySet) {
    body.append(tuEl('p', { className: 'hint' }, 'No themes in this scenario yet: make one in Themes, then come back to say who wears it.'),
      tuEl('button', { type: 'button', className: 'btn', onclick: () => api.go?.('themes') }, 'Go to Themes'));
    host = tuEl('details', { className: 'sb-more' }, tuEl('summary', {}, 'Or use a theme from another scenario'));
    body.append(host);
  }
  host.append(tuEl('p', { className: 'hint' }, 'A theme from another scenario is written "scenario id/theme name". The Manager finds it only when that scenario is in its library when the session starts, and holds the match otherwise.'));
  const themeWord = (v) => (v ? `"${v}"` : 'the game\'s own look');
  host.append(tuEl('label', { className: 'scn-f' }, tuEl('span', {}, 'Everyone'), pick(d.theme, (v) => { tuPut(d, 'theme', v); api.commit({ rerender: true }); }, 'Game default: the game\'s own look'),
    tuEl('small', {}, 'The scenario\'s theme, unless something below says otherwise.')));
  const modes = tuIsObj(d.modes) ? Object.keys(d.modes).filter((m) => SCN_MODE_IDS.includes(m)) : [];
  for (const m of modes) {
    const sec = d.modes[m];
    const scopes = Array.isArray(sec.scopes) ? sec.scopes : [];
    const people = scopes.filter((x) => tuIsObj(x) && x.scopeType !== 'team');
    if (m === 'FreeForAll' && !people.length) continue;
    host.append(tuEl('h4', {}, SW_MODE_NAME[m] || m));
    const ensure = (type, id) => {
      let s = scopes.find((x) => x?.scopeType === type && x?.id === id);
      if (!s) { s = { scopeType: type, id }; scopes.push(s); sec.scopes = scopes; }
      return s;
    };
    const teamTheme = {};
    if (m !== 'FreeForAll') {
      for (const t of (m === 'Survival' ? [1] : [1, 2])) {
        const s = scopes.find((x) => x?.scopeType === 'team' && x?.id === t);
        teamTheme[t] = s?.theme;
        host.append(tuEl('label', { className: 'scn-f' }, tuEl('span', {}, m === 'Survival' ? 'Every player' : SW_TEAM_NAME[t]),
          pick(s?.theme, (v) => { const sc = ensure('team', t); tuPut(sc, 'theme', v); if (Object.keys(sc).length === 2 && !v) { scopes.splice(scopes.indexOf(sc), 1); if (!scopes.length) delete sec.scopes; } api.commit({ rerender: true }); }, `Same as everyone: ${themeWord(d.theme)}`)));
      }
    }
    for (const s of people) {
      const label = s.scopeType === 'player' ? `Player ${s.id}` : `Role "${s.label || s.id}"`;
      const team = m === 'FreeForAll' ? null : s.team ? teamTheme[s.team] : null;
      const unset = m === 'FreeForAll' ? `Same as everyone: ${themeWord(d.theme)}` : m === 'Survival' ? `Same as every player: ${themeWord(teamTheme[1] ?? d.theme)}` : s.team ? `Same as the ${SW_TEAM_NAME[s.team].toLowerCase()}: ${themeWord(team ?? d.theme)}` : 'Same as their team';
      host.append(tuEl('label', { className: 'scn-f' }, tuEl('span', {}, label), pick(s.theme, (v) => { tuPut(s, 'theme', v); api.commit({ rerender: true }); }, unset)));
    }
    if (!people.length && m !== 'Survival') host.append(tuEl('small', { className: 'hint' }, 'A role or a player slot (Teams and players) can wear a theme of its own too.'));
  }
  host.append(tuEl('h4', {}, 'By skin'), tuEl('p', { className: 'hint' }, 'Anyone wearing this skin (give its mod.io id) is drawn in this theme, whatever else applies.'));
  const list = Array.isArray(d.skinThemes) ? d.skinThemes : [];
  list.forEach((e, i) => {
    if (!tuIsObj(e)) return;
    const id = tuEl('input', { type: 'text', value: e.skin ?? '', placeholder: 'mod.io id', style: 'width:110px' });
    id.oninput = () => { const v = id.value.trim(); tuPut(e, 'skin', /^\d+$/.test(v) ? Number(v) : v || undefined); api.commit(); };
    host.append(tuEl('div', { className: 'tu-row' }, id, pick(e.theme, (v) => { tuPut(e, 'theme', v); api.commit(); }, 'Choose a theme…'),
      tuEl('button', { type: 'button', className: 'scn-x', title: 'Remove', onclick: () => { list.splice(i, 1); if (!list.length) delete d.skinThemes; api.commit({ rerender: true }); } }, '×')));
  });
  host.append(tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { list.push({ skin: '', theme: names[0] || '' }); d.skinThemes = list; api.commit({ rerender: true }); } }, '+ A skin'));
  void ctx;
}
