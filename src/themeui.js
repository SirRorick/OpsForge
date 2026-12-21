// ---------------------------------------------------------------------------
// themeui.js — writing a theme, inside a scenario
// ---------------------------------------------------------------------------
// The studio's Themes and Look sections. A theme lives in the scenario's
// `themes` block under its name; this edits it with forms built from
// themeschema.js — palette, effects and their layers (a template with your
// own values laid over it, the template's values shown faded), the shape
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
  TH_EFFECTS, TH_EFFECT_ORDER, TH_LAYER_KEYS, TH_SPRITE_KEYS, TH_BUILTIN_SHAPES, TH_TEMPLATES, TH_TEMPLATE_GROUPS,
  TH_PRIMITIVES, TH_SHAPE_OPS, TH_PART_DEFAULTS, TH_PART_RANGES, TH_PAINT_BLOCKS, TH_RELIEF_BLOCKS, TH_BLOCK_AS,
  TH_BLOCK_ANGLES, TH_GUNS, TH_GEAR, TH_GUN_PARTS, TH_GEAR_PARTS, TH_FINISHES, TH_GUN_PART_NOTES, TH_EFFECT_TIPS,
  TH_MAX_BYTES, TH_PATTERN_TILE, TH_LIMITS, TH_NAME_RE, thDirections, thSpawnShapes, TH_ORIENTS, TH_BLENDS,
} from './themeschema.js';
import { checkTheme, thByteLength } from './themecheck.js';
import { thSpriteMask, thShapeCoverage } from './themesdf.js';
import { tsPatternCanvas } from './themestage.js';
import { SCN_MODE_IDS } from './scenarioschema.js';
import { SW_MODE_NAME } from './scenariowords.js';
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
export const tuTemplatesFor = (effect) => Object.entries(TH_TEMPLATES).filter(([, t]) => TU_TEMPLATE_FITS[t.group]?.(effect)).map(([k]) => k);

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
    tuEl('p', { className: 'hint' }, 'A theme restyles the match\'s effects (deaths, tracers, muzzle flashes, impacts, hits, explosions, rockets) and the guns\' and gear\'s surfaces. It lives in this scenario under its name; Look says who wears it. Each theme is at most 64 KB. Themes came with Manager 1.7.22015: an older Manager refuses the file.'));

  const bar = tuEl('div', { className: 'tu-themes' });
  for (const n of names) {
    const r = checkTheme(themes[n]);
    bar.append(tuEl('button', { type: 'button', className: 'chip' + (n === sel.theme ? ' on' : ''), title: r.ok ? `${r.warnings.length} to watch` : r.errors[0]?.message,
      onclick: () => { sel.theme = n; api.rerender(); ctx.preview('theme', n); } }, `${n} ${r.ok ? '' : '✗'}`));
  }
  const starter = tuSelect(THEME_STARTERS.map((s) => [s.id, `+ ${s.name}`]), '', (v) => {
    const s = THEME_STARTERS.find((x) => x.id === v);
    if (!s) return;
    const n = tuFreeName(themes, s.id === 'blank' ? 'theme' : s.name);
    themes[n] = JSON.parse(JSON.stringify(s.theme));
    tidy();
    sel.theme = n;
    api.commit({ rerender: true });
    ctx.preview('theme', n);
  }, { blank: '+ New theme…', title: 'Start a theme blank or from one of OpsForge\'s starters' });
  bar.append(starter);
  body.append(bar);
  if (!sel.theme) {
    body.append(tuEl('p', { className: 'hint' }, 'No themes yet. Pick a starter above: Ember, Neon grid and Frost are complete themes of OpsForge\'s own to take apart; Blank is empty.'));
    return;
  }
  const name = sel.theme;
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
      tuEl('b', {}, v ? `${TH_EFFECTS[e].label} · ${v}` : TH_EFFECTS[e].label),
      tuEl('small', {}, has ? `${effects[k].layers?.length || 0} layer(s)${b?.thinned ? ' · over budget' : ''}` : 'the game\'s own')));
    }
  }
  pane.append(grid);
  if (!sel.effect) { pane.append(tuEl('p', { className: 'hint' }, 'Pick an effect to theme it. One the theme leaves out keeps the game\'s own look.')); return; }
  const [base, variant] = sel.effect.split('.');
  const def = TH_EFFECTS[base];
  if (!def) return;
  pane.append(tuEl('h4', {}, `${def.label}${variant ? ` · ${variant}` : ''}`), tuEl('p', { className: 'hint' }, `${def.job} Team colour: ${def.team}.`),
    tuEl('p', { className: 'hint' }, `Tip: ${TH_EFFECT_TIPS[base]}`));
  if (def.variants.length && !variant) {
    pane.append(tuEl('div', { className: 'scn-actions' }, tuEl('span', { className: 'hint' }, 'A variant for one case: '),
      ...def.variants.map((v) => tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => {
        const k = `${base}.${v}`;
        effects[k] ||= { layers: JSON.parse(JSON.stringify(effects[base]?.layers || [])) };
        theme.effects = effects; sel.effect = k; commit(true); ctx.preview('effect', base, v);
      } }, v))));
  }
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
    pane.append(tuEl('div', { className: 'ts-bar' + (b.particles > b.of ? ' over' : '') }, tuEl('span', {}, 'Particles'), tuEl('i', { style: `--w:${Math.min(100, (b.particles / b.of) * 100)}%` }), tuEl('b', {}, `${Math.round(b.particles)} / ${b.of}`)),
      tuEl('div', { className: 'ts-bar' + (b.area > b.areaOf ? ' over' : '') }, tuEl('span', {}, 'Area m²'), tuEl('i', { style: `--w:${Math.min(100, (b.area / b.areaOf) * 100)}%` }), tuEl('b', {}, `${b.area.toFixed(2)} / ${b.areaOf}`)));
  }
  const layers = Array.isArray(fx.layers) ? fx.layers : (fx.layers = []);
  layers.forEach((L, i) => {
    if (!tuIsObj(L)) return;
    const open = sel.layer === i;
    const resolved = res?.layers?.[i];
    const head = tuEl('div', { className: 'tu-layer-head' },
      tuEl('button', { type: 'button', className: 'tu-tw', onclick: () => { sel.layer = open ? -1 : i; commit(true); } }, open ? '▾' : '▸'),
      resolved ? tuMaskCanvas(resolved.sprite, checked.shapes, 28) : '',
      tuEl('b', {}, `${i + 1}. ${L.name || L.template || 'layer'}`),
      tuEl('small', {}, resolved ? `${resolved.count}${resolved.rate ? ` + ${resolved.rate}/s` : ''} · ${resolved.sprite.shape} · ${resolved.blend}` : ''),
      tuEl('label', { className: 'sw', title: 'Off switches the layer off without deleting it' }, tuEl('input', { type: 'checkbox', checked: L.enabled !== false, onchange: (e) => { tuPut(L, 'enabled', e.target.checked ? undefined : false); commit(true); } }), 'on'),
      tuEl('span', { className: 'scn-move' },
        tuEl('button', { type: 'button', title: 'Draw earlier (underneath)', onclick: () => { if (i > 0) { [layers[i - 1], layers[i]] = [layers[i], layers[i - 1]]; sel.layer = i - 1; commit(true); } } }, '↑'),
        tuEl('button', { type: 'button', title: 'Draw later (on top)', onclick: () => { if (i < layers.length - 1) { [layers[i + 1], layers[i]] = [layers[i], layers[i + 1]]; sel.layer = i + 1; commit(true); } } }, '↓'),
        tuEl('button', { type: 'button', title: 'Duplicate', onclick: () => { layers.splice(i + 1, 0, JSON.parse(JSON.stringify(L))); commit(true); } }, '⧉')),
      tuEl('button', { type: 'button', className: 'scn-x', onclick: () => { layers.splice(i, 1); commit(true); } }, '×'));
    const card = tuEl('div', { className: 'tu-layer' + (open ? ' open' : '') }, head);
    if (open) card.append(tuLayerForm(L, base, checked, commit));
    pane.append(card);
  });
  if (layers.length < TH_LIMITS.layers) {
    pane.append(tuEl('div', { className: 'scn-actions' },
      tuSelect(tuTemplatesFor(base).map((t) => [t, `+ ${t} — ${TH_TEMPLATES[t].about}`]), '', (t) => { layers.push(t ? { template: t } : {}); sel.layer = layers.length - 1; commit(true); }, { blank: '+ Layer from a template…' }),
      tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { layers.push({ count: 10 }); sel.layer = layers.length - 1; commit(true); } }, '+ Empty layer')));
  } else pane.append(tuEl('p', { className: 'hint' }, `${TH_LIMITS.layers} layers is the most an effect plays.`));
  if (fx.dissolve !== undefined) {
    pane.append(tuEl('p', { className: 'hint' }, 'This effect also carries a dissolve block, which the theme guide does not describe. OpsForge keeps it exactly as written and neither checks nor previews it; edit it in the JSON tab.'));
  }
}

function tuColourInput(value, set, { allowTeam = false } = {}) {
  const wrap = tuEl('span', { className: 'tu-col' });
  const t = tuEl('input', { type: 'text', value: value ?? '', placeholder: allowTeam ? 'team, #RRGGBB or a palette name' : '#RRGGBB or a palette name', style: 'width:130px' });
  const c = tuEl('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#ffffff' });
  t.oninput = () => set(t.value.trim() || undefined);
  c.oninput = () => { t.value = c.value.toUpperCase(); set(t.value); };
  wrap.append(c, t);
  return wrap;
}

/** The form for one layer: every key the layer takes, the template's values shown faded. */
function tuLayerForm(L, effect, checked, commit) {
  const form = tuEl('div', { className: 'tu-lform' });
  const tmpl = typeof L.template === 'string' ? TH_TEMPLATES[L.template]?.layer || {} : {};
  form.append(tuEl('label', { className: 'scn-f' }, tuEl('span', {}, 'Template'),
    tuSelect(tuTemplatesFor(effect).map((t) => [t, `${t} (${TH_TEMPLATE_GROUPS[TH_TEMPLATES[t].group]})`]), L.template, (v) => { tuPut(L, 'template', v || undefined); commit(true); }, { blank: '(none: every key written out)' }),
    L.template ? tuEl('small', {}, TH_TEMPLATES[L.template]?.about) : ''));
  const groups = { where: 'Where and how many', motion: 'Motion', look: 'Look' };
  for (const [g, title] of Object.entries(groups)) {
    const box = tuEl('div', { className: 'tu-group' }, tuEl('h5', {}, title));
    for (const [k, spec] of Object.entries(TH_LAYER_KEYS)) {
      if (spec.group !== g || ['template', 'enabled', 'sprite', 'name', 'note'].includes(k)) continue;
      if (spec.only && spec.only !== effect) continue;
      if ((k === 'rate' || k === 'emit_for' || k === 'bursts') && TH_EFFECTS[effect].everyShot) continue;
      const placeholder = tmpl[k] !== undefined ? tuFmt(tmpl[k]) : spec.def !== undefined ? tuFmt(spec.def) : '';
      box.append(tuEl('label', { className: 'tu-f' + (L[k] !== undefined ? ' set' : ''), title: spec.help },
        tuEl('span', {}, k.replace(/_/g, ' ')), tuKeyControl(L, k, spec, effect, placeholder, commit), tuEl('small', {}, spec.help)));
    }
    form.append(box);
  }
  // Sprite.
  const sp = tuIsObj(L.sprite) ? L.sprite : {};
  const tsp = tuIsObj(tmpl.sprite) ? tmpl.sprite : {};
  const sbox = tuEl('div', { className: 'tu-group' }, tuEl('h5', {}, 'Sprite'));
  const shapes = [...TH_BUILTIN_SHAPES, ...Object.keys(tuIsObj(checked.shapes) ? checked.shapes : {})];
  const merged = { shape: 'circle', points: 5, roundness: 0.5, softness: 0.2, inner_radius: 0, edge_noise: 0, ...tsp, ...sp };
  sbox.append(tuMaskCanvas(merged, checked.shapes, 72));
  for (const [k, spec] of Object.entries(TH_SPRITE_KEYS)) {
    let ctl;
    const write = (v) => { tuPut(sp, k, v); if (Object.keys(sp).length) L.sprite = sp; else delete L.sprite; commit(true); };
    if (spec.kind === 'shape') ctl = tuSelect(shapes, sp.shape, (v) => write(v || undefined), { blank: `(${tsp.shape || 'circle'})` });
    else ctl = tuSlider(sp[k], spec, tsp[k] ?? spec.def, (v) => write(v), spec.kind === 'int');
    sbox.append(tuEl('label', { className: 'tu-f' + (sp[k] !== undefined ? ' set' : ''), title: spec.help }, tuEl('span', {}, k.replace(/_/g, ' ')), ctl, tuEl('small', {}, spec.help)));
  }
  form.append(sbox);
  for (const k of ['name', 'note']) form.append(tuEl('label', { className: 'tu-f' }, tuEl('span', {}, k), (() => { const i = tuEl('input', { type: 'text', value: L[k] ?? '' }); i.oninput = () => { tuPut(L, k, i.value || undefined); commit(); }; return i; })(), tuEl('small', {}, 'For you; the game ignores it.')));
  return form;
}

function tuSlider(value, spec, placeholder, set, int) {
  const wrap = tuEl('span', { className: 'tu-slider' });
  const r = tuEl('input', { type: 'range', min: spec.min, max: spec.max, step: spec.step ?? (int ? 1 : 0.01), value: value ?? placeholder ?? spec.min });
  const n = tuEl('input', { type: 'number', min: spec.min, max: spec.max, step: spec.step ?? (int ? 1 : 'any'), value: value ?? '', placeholder: placeholder ?? '' });
  r.oninput = () => { n.value = r.value; set(tuNum(r.value, int)); };
  n.oninput = () => { const v = tuNum(n.value, int); if (v !== undefined) r.value = v; set(v); };
  const clear = tuEl('button', { type: 'button', className: 'scn-x', title: 'Back to the template or default', onclick: () => { n.value = ''; set(undefined); } }, '⟲');
  wrap.append(r, n, clear);
  return wrap;
}

function tuKeyControl(L, k, spec, effect, placeholder, commit) {
  const set = (v, re = false) => { tuPut(L, k, v); commit(re); };
  switch (spec.kind) {
    case 'number': case 'int': return tuSlider(L[k], spec, placeholder === '' ? undefined : Number(placeholder), (v) => set(v), spec.kind === 'int');
    case 'bool': return tuSelect([['true', 'yes'], ['false', 'no']], L[k] === undefined ? '' : String(L[k]), (v) => set(v === '' ? undefined : v === 'true'), { blank: placeholder ? `(${placeholder === 'true' ? 'yes' : 'no'})` : '—' });
    case 'word': {
      const words = k === 'anchor' ? TH_EFFECTS[effect].anchors : k === 'direction' ? thDirections(effect) : k === 'orient' ? TH_ORIENTS : k === 'blend' ? TH_BLENDS : thSpawnShapes(effect);
      return tuSelect(words, L[k], (v) => set(v || undefined), { blank: placeholder ? `(${placeholder})` : '—' });
    }
    case 'colour': return tuColourInput(L[k], (v) => set(v), { allowTeam: true });
    case 'text': { const i = tuEl('input', { type: 'text', value: L[k] ?? '' }); i.oninput = () => set(i.value || undefined); return i; }
    default: {
      // range, curve, numOrCurve, colours, colourPick, bursts: written as text.
      const wrap = tuEl('span', { className: 'tu-json' });
      const i = tuEl('input', { type: 'text', value: tuFmt(L[k]), placeholder });
      const hint = spec.kind === 'range' ? 'a number, or [low, high]' : spec.kind === 'colours' ? 'team, #RRGGBB, a palette name, a list of up to 4, or [[t, colour], …]'
        : spec.kind === 'colourPick' ? 'a list of up to 8 colours' : spec.kind === 'bursts' ? '[[seconds, count], …]' : spec.kind === 'numOrCurve' ? 'a number, or [[t, value], …]' : '[[t, value], …]';
      i.title = hint;
      i.oninput = () => {
        const s = i.value.trim();
        if (!s) { i.classList.remove('bad'); set(undefined); return; }
        let v;
        try { v = JSON.parse(s); } catch {
          if (spec.kind === 'colours' || spec.kind === 'colourPick') v = s.includes(',') ? s.split(',').map((x) => x.trim()) : s;
          else { i.classList.add('bad'); return; }
        }
        i.classList.remove('bad');
        set(v);
      };
      wrap.append(i);
      if (spec.kind === 'curve' || spec.kind === 'numOrCurve') wrap.append(tuCurveCanvas(L[k] ?? (placeholder ? (() => { try { return JSON.parse(placeholder); } catch { return null; } })() : null), spec.min ?? 0, spec.max ?? 1));
      if (spec.kind === 'colours' || spec.kind === 'colourPick') {
        const c = tuEl('input', { type: 'color', title: 'Add a colour' });
        c.onchange = () => {
          const cur = L[k] === undefined ? [] : Array.isArray(L[k]) ? L[k] : [L[k]];
          const next = [...cur, c.value.toUpperCase()].slice(0, spec.kind === 'colourPick' ? 8 : 4);
          set(next.length === 1 && spec.kind === 'colours' ? next[0] : next, true);
        };
        wrap.append(c);
      }
      return wrap;
    }
  }
}

// ---- shapes ----------------------------------------------------------------------

function tuShapes(pane, theme, checked, sel, commit) {
  pane.append(tuEl('p', { className: 'hint' }, `Draw your own sprite shapes on a −1…1 canvas from parts, in order: add joins, cut removes, keep leaves only the overlap; mirror copies across the middle; smooth rounds the joins. Up to ${TH_LIMITS.shapes} shapes; a shape no layer or pattern uses is left out by the game.`));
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
    tuEl('div', {}, big, tuEl('div', { className: 'hint' }, small, ' at 15 m'),
      cov ? tuEl('div', { className: 'hint' + (cov.fraction < 0.02 || cov.fraction > 0.9 || cov.edge ? ' bad' : '') }, `Covers ${Math.round(cov.fraction * 100)}% of the sprite${cov.edge ? ', and reaches past ±0.92' : ''}.`) : ''),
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
  row.append(tuSelect(TH_SHAPE_OPS, op, (v) => { const pr = p[op]; delete p[op]; p[v] = pr; commit(true); }),
    tuSelect(Object.keys(TH_PRIMITIVES), prim, (v) => {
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
    return tuEl('label', { className: 'scn-f inline' }, tuEl('span', {}, k), i);
  };
  const pair = (k) => {
    const i = tuEl('input', { type: 'text', value: tuFmt(p[k]), placeholder: k === 'size' ? '0.4 or [w, h]' : '[x, y]', style: 'width:90px' });
    i.oninput = () => { const s = i.value.trim(); if (!s) { tuPut(p, k, undefined); commit(); return; } try { p[k] = JSON.parse(s); i.classList.remove('bad'); commit(); } catch { i.classList.add('bad'); } };
    return tuEl('label', { className: 'scn-f inline' }, tuEl('span', {}, k), i);
  };
  if (!def.free) row.append(pair('size'), pair('at'), num('rotate', [-360, 360]));
  for (const k of def.needs) if (k === 'from' || k === 'to' || k === 'vertices') row.append(pair(k));
  for (const k of def.own) row.append(num(k, TH_PART_RANGES[k], k === 'sides' || k === 'points'));
  row.append(num('smooth', TH_PART_RANGES.smooth),
    tuEl('label', { className: 'sw' }, tuEl('input', { type: 'checkbox', checked: p.mirror === true, onchange: (e) => { tuPut(p, 'mirror', e.target.checked ? true : undefined); commit(); } }), 'mirror'),
    tuEl('span', { className: 'scn-move' },
      tuEl('button', { type: 'button', onclick: () => { if (i > 0) { [parts[i - 1], parts[i]] = [parts[i], parts[i - 1]]; commit(true); } } }, '↑'),
      tuEl('button', { type: 'button', onclick: () => { if (i < parts.length - 1) { [parts[i + 1], parts[i]] = [parts[i], parts[i + 1]]; commit(true); } } }, '↓')),
    tuEl('button', { type: 'button', className: 'scn-x', onclick: () => { parts.splice(i, 1); commit(true); } }, '×'));
  return row;
}

// ---- patterns ----------------------------------------------------------------------

function tuPatterns(pane, theme, checked, sel, commit, ctx) {
  pane.append(tuEl('p', { className: 'hint' }, `Patterns are drawn on a part of a gun or a piece of gear. Blocks are laid down in order on a tile ${TH_PATTERN_TILE.min} to ${TH_PATTERN_TILE.max} m across; sizes are metres on the object. Up to ${TH_LIMITS.patterns} patterns, ${TH_LIMITS.blocks} blocks each.`));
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
  const wrap = tuEl('div', { className: 'tu-shape' }, tuEl('div', {}, tile || '', tuEl('div', { className: 'hint' }, 'One tile')),
    tuEl('div', { className: 'tu-parts' }, tuEl('label', { className: 'scn-f' }, tuEl('span', {}, 'Tile (m)'), tileIn)));
  const list = wrap.lastChild;
  blocks.forEach((b, i) => {
    if (!tuIsObj(b)) return;
    const def = TH_PAINT_BLOCKS[b.add] || TH_RELIEF_BLOCKS[b.add];
    const row = tuEl('div', { className: 'tu-part' });
    row.append(tuSelect([...Object.entries(TH_PAINT_BLOCKS).map(([k, v]) => [k, `${k} — ${v.label}`]), ...Object.entries(TH_RELIEF_BLOCKS).map(([k, v]) => [k, `${k} — ${v.label} (relief)`])], b.add, (v) => {
      const keep = { add: v };
      if (TH_PAINT_BLOCKS[v]) keep.color = b.color || '#000000';
      if (v === 'print') keep.shape = 'star';
      for (const k of Object.keys(b)) delete b[k];
      Object.assign(b, keep);
      commit(true);
    }));
    const keys = ['size', 'amount', ...(def?.keys || []), ...(TH_PAINT_BLOCKS[b.add] ? ['color', 'colors', 'as'] : [])];
    for (const k of keys) {
      let ctl;
      if (k === 'color') ctl = tuColourInput(b.color, (v) => { tuPut(b, 'color', v); commit(); });
      else if (k === 'as') ctl = tuSelect(TH_BLOCK_AS, b.as, (v) => { tuPut(b, 'as', v || undefined); commit(); }, { blank: '(paint)' });
      else if (k === 'angle') ctl = tuSelect(TH_BLOCK_ANGLES, b.angle, (v) => { tuPut(b, 'angle', v === '' ? undefined : Number(v)); commit(); }, { blank: '(0)' });
      else if (k === 'shape') ctl = tuSelect([...TH_BUILTIN_SHAPES, ...Object.keys(checked.shapes || {})], b.shape, (v) => { tuPut(b, 'shape', v || undefined); commit(); }, { blank: '—' });
      else if (k === 'upright') ctl = tuSelect([['true', 'yes'], ['false', 'no']], b.upright === undefined ? '' : String(b.upright), (v) => { tuPut(b, 'upright', v === '' ? undefined : v === 'true'); commit(); }, { blank: '—' });
      else if (k === 'colors') {
        ctl = tuEl('input', { type: 'text', value: tuFmt(b.colors), placeholder: '["#…", "#…"]', style: 'width:120px' });
        ctl.oninput = () => { const s = ctl.value.trim(); if (!s) { tuPut(b, 'colors', undefined); commit(); return; } try { b.colors = JSON.parse(s); commit(); } catch { /* typing */ } };
      } else {
        ctl = tuEl('input', { type: 'number', step: k === 'count' ? 1 : 0.001, value: b[k] ?? '', placeholder: k === 'size' ? String(def?.size ?? '') : '', style: 'width:70px' });
        ctl.oninput = () => { tuPut(b, k, tuNum(ctl.value, k === 'count')); commit(); };
      }
      row.append(tuEl('label', { className: 'scn-f inline' }, tuEl('span', {}, k), ctl));
    }
    row.append(tuEl('button', { type: 'button', className: 'scn-x', onclick: () => { blocks.splice(i, 1); commit(true); } }, '×'));
    list.append(row);
  });
  if (blocks.length < TH_LIMITS.blocks) list.append(tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { blocks.push({ add: 'dots', color: '#000000' }); commit(true); } }, '+ Block'));
  list.append(tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { delete patterns[sel.pattern]; tidy(); sel.pattern = null; commit(true); } }, 'Delete pattern'));
  pane.append(wrap);
  void ctx;
}

// ---- surfaces ------------------------------------------------------------------------

function tuSurfaces(pane, theme, checked, sel, commit, ctx) {
  pane.append(tuEl('p', { className: 'hint' }, 'How the guns and gear look. "All guns" and "All gear" set every one; a single gun or piece of gear goes over that, part by part. A gun looks the same whoever holds it, so "team" means nothing here.'));
  const surfaces = tuIsObj(theme.surfaces) ? theme.surfaces : {};
  const tidy = () => { if (Object.keys(surfaces).length) theme.surfaces = surfaces; else delete theme.surfaces; };
  const keys = [['gun', 'All guns'], ...TH_GUNS.map((g) => [`gun.${g}`, g]), ['gear', 'All gear'], ...TH_GEAR.map((g) => [`gear.${g}`, g]), ['gun_hologram', 'Gun hologram'], ['map_hologram', 'Map hologram'], ['kill_confirm', 'Kill confirm']];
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
  if (k === 'kill_confirm' || k.endsWith('hologram')) {
    const max = k === 'kill_confirm' ? 2 : 3;
    const cols = Array.isArray(blk.colors) ? blk.colors : [];
    const row = tuEl('div', { className: 'scn-params' });
    for (let i = 0; i < max; i++) {
      row.append(tuEl('label', { className: 'scn-f inline' }, tuEl('span', {}, `colour ${i + 1}`), tuColourInput(cols[i], (v) => {
        const next = [...cols]; next[i] = v; const clean = next.filter(Boolean);
        tuPut(blk, 'colors', clean.length ? clean : undefined); save();
      })));
    }
    pane.append(row);
    if (k !== 'kill_confirm') {
      for (const [kk, spec] of [['grid', { min: 12, max: 48, def: 33, step: 1 }], ['opacity', { min: 0.5, max: 1, def: 0.8, step: 0.05 }]]) {
        pane.append(tuEl('label', { className: 'tu-f' }, tuEl('span', {}, kk), tuSlider(blk[kk], spec, spec.def, (v) => { tuPut(blk, kk, v); save(); }, kk === 'grid')));
      }
      pane.append(tuEl('p', { className: 'hint' }, 'Two body colours shimmer, the grid is drawn in the third at double strength. Grid is cells across the object.'));
    } else pane.append(tuEl('p', { className: 'hint' }, 'The sign a player gets for a kill: a ring and a crosshair, under half a second. Pick a vivid colour with one channel near FF; one colour gives a lighter crosshair.'));
    return;
  }
  const gear = k.startsWith('gear');
  const partNames = gear ? TH_GEAR_PARTS : TH_GUN_PARTS;
  const parts = tuIsObj(blk.parts) ? blk.parts : {};
  const notes = !gear && k.includes('.') ? TH_GUN_PART_NOTES[k.split('.')[1]] : null;
  for (const pn of partNames) {
    const p = tuIsObj(parts[pn]) ? parts[pn] : {};
    const write = () => { if (Object.keys(p).length) parts[pn] = p; else delete parts[pn]; if (Object.keys(parts).length) blk.parts = parts; else delete blk.parts; save(); };
    const row = tuEl('div', { className: 'tu-part' }, tuEl('b', { style: 'min-width:70px' }, pn), notes?.[pn] !== undefined ? tuEl('small', { className: 'hint', style: 'min-width:120px' }, notes[pn] || '(none on this gun)') : '');
    row.append(tuSelect(TH_FINISHES, p.finish, (v) => { tuPut(p, 'finish', v || undefined); write(); }, { blank: p.color ? '(metal)' : '(stock)' }),
      gear ? tuEl('span', {}, tuColourInput(p.color, (v) => { tuPut(p, 'color', v); write(); }), tuEl('button', { type: 'button', className: 'btn ghost', title: 'The game\'s own colour for this item', onclick: () => { p.color = 'own'; write(); commit(true); } }, 'own'))
        : tuColourInput(p.color, (v) => { tuPut(p, 'color', v); write(); }),
      tuEl('label', { className: 'scn-f inline' }, tuEl('span', {}, 'shine'), tuSlider(p.shine, { min: 0, max: 1, step: 0.05 }, 0.5, (v) => { tuPut(p, 'shine', v); write(); })),
      tuEl('label', { className: 'scn-f inline' }, tuEl('span', {}, 'pattern'), tuSelect(['none', ...Object.keys(tuIsObj(theme.patterns) ? theme.patterns : {})], p.pattern, (v) => { tuPut(p, 'pattern', v || undefined); write(); }, { blank: '—' })),
      p.pattern && p.pattern !== 'none' ? tuEl('label', { className: 'scn-f inline' }, tuEl('span', {}, 'scale'), tuSlider(p.pattern_scale, { min: 0.5, max: 2, step: 0.05 }, 1, (v) => { tuPut(p, 'pattern_scale', v); write(); })) : '');
    pane.append(row);
  }
  const extras = gear ? [['edge', 'colour'], ['edge_amount', { min: 0, max: 0.8, step: 0.05, def: 0.4 }]]
    : [['edge', 'colour'], ['edge_amount', { min: 0, max: 0.8, step: 0.05, def: 0.4 }], ['tint', 'colour'], ['tint_amount', { min: 0, max: 0.8, step: 0.05, def: 0.5 }]];
  for (const [kk, spec] of extras) {
    pane.append(tuEl('label', { className: 'tu-f' }, tuEl('span', {}, kk.replace('_', ' ')),
      spec === 'colour' ? tuColourInput(blk[kk], (v) => { tuPut(blk, kk, v); save(); }) : tuSlider(blk[kk], spec, spec.def, (v) => { tuPut(blk, kk, v); save(); })));
  }
  if (!gear) {
    const ctr = tuIsObj(blk.counter) ? blk.counter : {};
    const w = () => { if (Object.keys(ctr).length) blk.counter = ctr; else delete blk.counter; save(); };
    pane.append(tuEl('label', { className: 'tu-f' }, tuEl('span', {}, 'counter digits'), tuColourInput(ctr.digits, (v) => { tuPut(ctr, 'digits', v); w(); })),
      tuEl('label', { className: 'tu-f' }, tuEl('span', {}, 'counter screen'), tuColourInput(ctr.screen, (v) => { tuPut(ctr, 'screen', v); w(); })));
  }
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
    tuEl('p', { className: 'hint' }, 'Who is drawn in which theme. A player\'s effects follow the first that applies: their skin\'s theme, then their tag\'s or slot\'s, then their team\'s, then the scenario\'s. Nobody\'s theme reaches the gun another player holds: a gun is drawn in its holder\'s theme.'),
    tuEl('p', { className: 'hint' }, 'A theme from another scenario is named "scenario id/theme name"; the Manager finds it only when that scenario is in its library at session start, and blocks the match otherwise.'));
  body.append(tuEl('label', { className: 'scn-f' }, tuEl('span', {}, 'Scenario theme'), pick(d.theme, (v) => { tuPut(d, 'theme', v); api.commit(); }, '(the game\'s own look)'),
    tuEl('small', {}, 'Everyone, unless something below says otherwise.')));
  const modes = tuIsObj(d.modes) ? Object.keys(d.modes).filter((m) => SCN_MODE_IDS.includes(m)) : [];
  for (const m of modes) {
    const sec = d.modes[m];
    const scopes = Array.isArray(sec.scopes) ? sec.scopes : [];
    body.append(tuEl('h4', {}, SW_MODE_NAME[m] || m));
    const ensure = (type, id) => {
      let s = scopes.find((x) => x?.scopeType === type && x?.id === id);
      if (!s) { s = { scopeType: type, id }; scopes.push(s); sec.scopes = scopes; }
      return s;
    };
    if (m !== 'FreeForAll') {
      for (const t of (m === 'Survival' ? [1] : [1, 2])) {
        const s = scopes.find((x) => x?.scopeType === 'team' && x?.id === t);
        body.append(tuEl('label', { className: 'scn-f' }, tuEl('span', {}, `Team ${t}${m === 'Survival' ? '' : t === 1 ? ' (Blue)' : ' (Orange)'}`),
          pick(s?.theme, (v) => { const sc = ensure('team', t); tuPut(sc, 'theme', v); if (Object.keys(sc).length === 2 && !v) { scopes.splice(scopes.indexOf(sc), 1); if (!scopes.length) delete sec.scopes; } api.commit(); }, '(the scenario\'s)')));
      }
    }
    for (const s of scopes) {
      if (!tuIsObj(s) || s.scopeType === 'team') continue;
      body.append(tuEl('label', { className: 'scn-f' }, tuEl('span', {}, s.scopeType === 'player' ? `Player slot ${s.id}` : `Tag "${s.id}"`),
        pick(s.theme, (v) => { tuPut(s, 'theme', v); api.commit(); }, '(their team\'s)')));
    }
    body.append(tuEl('small', { className: 'hint' }, 'Tags come from the roles in Teams and players.'));
  }
  body.append(tuEl('h4', {}, 'By skin'), tuEl('p', { className: 'hint' }, 'A player wearing this skin (its mod.io id) is drawn in this theme, whatever else applies.'));
  const list = Array.isArray(d.skinThemes) ? d.skinThemes : [];
  list.forEach((e, i) => {
    if (!tuIsObj(e)) return;
    const id = tuEl('input', { type: 'text', value: e.skin ?? '', placeholder: 'mod.io id', style: 'width:110px' });
    id.oninput = () => { const v = id.value.trim(); tuPut(e, 'skin', /^\d+$/.test(v) ? Number(v) : v || undefined); api.commit(); };
    body.append(tuEl('div', { className: 'tu-row' }, id, pick(e.theme, (v) => { tuPut(e, 'theme', v); api.commit(); }, 'theme…'),
      tuEl('button', { type: 'button', className: 'scn-x', onclick: () => { list.splice(i, 1); if (!list.length) delete d.skinThemes; api.commit({ rerender: true }); } }, '×')));
  });
  body.append(tuEl('button', { type: 'button', className: 'btn ghost', onclick: () => { list.push({ skin: '', theme: names[0] || '' }); d.skinThemes = list; api.commit({ rerender: true }); } }, '+ Skin'));
  void ctx;
}
