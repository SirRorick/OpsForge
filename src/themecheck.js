// Check a theme the way the Spatial Ops Manager does when a scenario file comes
// in: what it refuses (errors: the whole file is refused), and what it loads
// changed (warnings: a number clamped, extra entries dropped, an effect over
// its budget thinned). The Manager lists a theme's errors all at once; the
// warnings it keeps to itself, which is why showing them here is worth doing.
//
// The check also hands back every effect's layers as the game will play them
// (templates merged, numbers clamped, budget thinning applied), which is what
// the effects preview draws.
//
// The wording is OpsForge's own. Headless: no three.js.

import {
  TH_VERSION, TH_MAX_BYTES, TH_LIMITS, TH_SECTIONS, TH_NAME_RE, TH_EFFECTS, TH_LAYER_KEYS, TH_SPRITE_KEYS,
  TH_BUILTIN_SHAPES, TH_PRIMITIVES, TH_SHAPE_OPS, TH_PART_RANGES, TH_SURFACE_KEYS,
  TH_GUN_PARTS, TH_GEAR_PARTS, TH_PART_KEYS, TH_GUN_KEYS, TH_GEAR_KEYS, TH_HOLOGRAM_KEYS, TH_GEAR_OWN,
  TH_KILL_MIN, TH_DIGITS_MIN, TH_ALIKE_MIN, TH_PATTERN_TILE, TH_PAINT_BLOCKS, TH_RELIEF_BLOCKS, TH_BLOCK_AS,
  TH_BLOCK_ANGLES, TH_TEMPLATES, TH_TEMPLATE_NAMES, TH_ORIENTS, TH_BLENDS, TH_FLOOR_WEIGHT, TH_BULLET_SPEED,
  TH_SIGNATURE_SIZE, thDirections, thSpawnShapes, thSplitEffect,
} from './themeschema.js';
import { thShapeCoverage, TH_COVER_EMPTY, TH_COVER_FULL } from './themesdf.js';

const tcIsObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const tcIsNum = (v) => typeof v === 'number' && Number.isFinite(v);
const tcHex = /^#[0-9A-Fa-f]{6}$/;
const tcFmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000));
const tcHas = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const tcList = (a) => a.join(', ');

// ---- strict JSON with duplicate keys and positions -------------------------

export function thParseJson(text) {
  const s = String(text ?? '');
  let i = 0, line = 1, col = 1;
  const duplicates = [];
  const fail = (msg) => { const e = new Error(msg); e.line = line; e.column = col; throw e; };
  const adv = () => { const c = s[i++]; if (c === '\n') { line++; col = 1; } else col++; return c; };
  const ws = () => { while (i < s.length && ' \t\r\n'.includes(s[i])) adv(); };
  const str = () => {
    adv();
    let out = '';
    for (;;) {
      if (i >= s.length) fail('a text value is not closed');
      const c = adv();
      if (c === '"') return out;
      if (c === '\\') {
        const e = adv();
        if (e === 'u') { const h = s.slice(i, i + 4); if (!/^[0-9a-fA-F]{4}$/.test(h)) fail('a broken \\u escape'); out += String.fromCharCode(parseInt(h, 16)); for (let k = 0; k < 4; k++) adv(); }
        else if ('"\\/bfnrt'.includes(e)) out += { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }[e];
        else fail('a broken escape in a text value');
      } else if (c < ' ') fail('a line break inside a text value');
      else out += c;
    }
  };
  const val = (path) => {
    ws();
    const c = s[i];
    if (c === '{') {
      adv(); const o = {}; ws();
      if (s[i] === '}') { adv(); return o; }
      for (;;) {
        ws(); if (s[i] !== '"') fail('expected a "key"');
        const k = str();
        const p = path ? `${path}.${k}` : k;
        if (tcHas(o, k)) duplicates.push(p);
        ws(); if (s[i] !== ':') fail('expected : after a key'); adv();
        o[k] = val(p); ws();
        if (s[i] === ',') { adv(); continue; }
        if (s[i] === '}') { adv(); return o; }
        fail('expected , or } in an object (a trailing comma, or a bracket left open?)');
      }
    }
    if (c === '[') {
      adv(); const a = []; ws();
      if (s[i] === ']') { adv(); return a; }
      for (;;) {
        a.push(val(`${path}[${a.length}]`)); ws();
        if (s[i] === ',') { adv(); continue; }
        if (s[i] === ']') { adv(); return a; }
        fail('expected , or ] in a list');
      }
    }
    if (c === '"') return str();
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(s.slice(i, i + 40));
    if (m) { for (let k = 0; k < m[0].length; k++) adv(); return Number(m[0]); }
    for (const [w, v] of [['true', true], ['false', false], ['null', null]]) {
      if (s.startsWith(w, i)) { for (let k = 0; k < w.length; k++) adv(); return v; }
    }
    if (c === '/') fail('comments are not allowed');
    fail(i >= s.length ? 'the text ends early' : `unexpected "${c}"`);
  };
  try {
    const value = val('');
    ws();
    if (i < s.length) fail('there is more text after the end');
    return { value, error: null, duplicates };
  } catch (e) {
    return { value: undefined, error: { message: e.message, line: e.line, column: e.column }, duplicates };
  }
}

// ---- colours ----------------------------------------------------------------

function tcRgb(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
}
export function thBrightness(hex) { return Math.max(...tcRgb(hex)); }
function tcOkLab(hex) {
  const lin = tcRgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const [r, g, b] = lin;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function thColourDistance(a, b) {
  const p = tcOkLab(a), q = tcOkLab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

// ---- the check --------------------------------------------------------------

function tcCtx(theme) {
  return { theme, errors: [], warnings: [], colors: {}, shapes: {}, patterns: {}, usedShapes: new Set(), usedPatterns: new Set() };
}
const tcErr = (c, path, message) => c.errors.push({ path, message });
const tcWarn = (c, path, message) => c.warnings.push({ path, message });

// A colour reference: "team", "#RRGGBB" or a name from colors. Returns the hex
// (or "team"), or null after an error.
function tcColour(c, path, v, { surface = false, own = false } = {}) {
  if (typeof v !== 'string') { tcErr(c, path, 'should be a colour: "team", "#RRGGBB" or a name from colors.'); return null; }
  if (v === 'team') {
    if (surface) { tcWarn(c, path, '"team" has no meaning on a surface (a gun looks the same whoever holds it): the game\'s colour stays.'); return undefined; }
    return 'team';
  }
  if (v === 'own') {
    if (surface && own) return 'own';
    if (surface) { tcWarn(c, path, '"own" is only for gear parts: the game\'s colour stays.'); return undefined; }
  }
  if (tcHex.test(v)) return v.toUpperCase();
  if (tcHas(c.colors, v)) return c.colors[v];
  tcErr(c, path, `"${v}" is not a colour: use "team", "#RRGGBB" (six hex digits) or a name defined in colors.`);
  return null;
}

function tcNumber(c, path, v, spec, { max } = {}) {
  if (!tcIsNum(v)) { tcErr(c, path, 'should be a number.'); return undefined; }
  const lo = spec.min ?? -Infinity, hi = max ?? spec.max ?? Infinity;
  let out = v;
  if (spec.kind === 'int' && !Number.isInteger(v)) {
    out = Math.round(v);
    tcWarn(c, path, `${tcFmt(v)} is not a whole number: the game uses ${out}.`);
  }
  if (out < lo || out > hi) {
    const cl = Math.min(hi, Math.max(lo, out));
    tcWarn(c, path, `${tcFmt(v)} is outside ${tcFmt(lo)} to ${tcFmt(hi)}: the game uses ${tcFmt(cl)}.`);
    out = cl;
  }
  return out;
}

function tcRange(c, path, v, spec, opt) {
  if (tcIsNum(v)) { const n = tcNumber(c, path, v, spec, opt); return n === undefined ? undefined : [n, n]; }
  if (Array.isArray(v) && v.length === 2 && v.every(tcIsNum)) {
    const a = tcNumber(c, `${path}[0]`, v[0], spec, opt), b = tcNumber(c, `${path}[1]`, v[1], spec, opt);
    return [Math.min(a, b), Math.max(a, b)];
  }
  tcErr(c, path, 'should be one number, or [min, max].');
  return undefined;
}

function tcCurve(c, path, v, spec, allowNumber) {
  if (tcIsNum(v)) {
    if (!allowNumber) { tcErr(c, path, 'should be a curve: a list of [time, value] pairs.'); return undefined; }
    const n = tcNumber(c, path, v, spec);
    return [[0, n], [1, n]];
  }
  if (!Array.isArray(v) || !v.length || !v.every((p) => Array.isArray(p) && p.length === 2 && p.every(tcIsNum))) {
    tcErr(c, path, allowNumber ? 'should be one number, or a list of [time, value] pairs.' : 'should be a list of [time, value] pairs.');
    return undefined;
  }
  let pts = v;
  if (pts.length > TH_LIMITS.curveKeys) {
    tcWarn(c, path, `has ${pts.length} points: the game keeps the first ${TH_LIMITS.curveKeys}.`);
    pts = pts.slice(0, TH_LIMITS.curveKeys);
  }
  return pts.map((p, i) => [Math.min(1, Math.max(0, p[0])), tcNumber(c, `${path}[${i}][1]`, p[1], spec)])
    .sort((a, b) => a[0] - b[0]);
}

// Colours over life -> [[t, colour], ...]
function tcColours(c, path, v) {
  if (typeof v === 'string') { const x = tcColour(c, path, v); return x ? [[0, x], [1, x]] : undefined; }
  if (!Array.isArray(v) || !v.length) { tcErr(c, path, 'should be a colour, a list of up to 4 colours, or up to 4 [time, colour] pairs.'); return undefined; }
  let list = v;
  if (list.length > TH_LIMITS.colorStops) {
    tcWarn(c, path, `has ${list.length} colours: the game keeps the first ${TH_LIMITS.colorStops}.`);
    list = list.slice(0, TH_LIMITS.colorStops);
  }
  if (list.every((x) => typeof x === 'string')) {
    const out = list.map((x, i) => tcColour(c, `${path}[${i}]`, x));
    if (out.some((x) => !x)) return undefined;
    if (out.length === 1) return [[0, out[0]], [1, out[0]]];
    return out.map((x, i) => [i / (out.length - 1), x]);
  }
  if (list.every((x) => Array.isArray(x) && x.length === 2 && tcIsNum(x[0]) && typeof x[1] === 'string')) {
    const out = list.map((x, i) => [Math.min(1, Math.max(0, x[0])), tcColour(c, `${path}[${i}][1]`, x[1])]);
    if (out.some((x) => !x[1])) return undefined;
    return out.sort((a, b) => a[0] - b[0]);
  }
  tcErr(c, path, 'mixes forms: write colours, or [time, colour] pairs, not both.');
  return undefined;
}

function tcBool(c, path, v) {
  if (typeof v !== 'boolean') { tcErr(c, path, 'should be true or false.'); return undefined; }
  return v;
}
function tcWord(c, path, v, words) {
  if (typeof v !== 'string' || !words.includes(v)) {
    tcErr(c, path, `${JSON.stringify(v)} is not one of: ${tcList(words)}.`);
    return undefined;
  }
  return v;
}
function tcText(c, path, v) {
  if (typeof v !== 'string') { tcErr(c, path, 'should be text.'); return undefined; }
  return v;
}

const TH_STREAM_KEYS = ['rate', 'emit_for'];

function tcDeep(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }

// The layer with its template laid under it.
export function thMergeTemplate(effect, layer) {
  if (!tcIsObj(layer) || typeof layer.template !== 'string' || !tcHas(TH_TEMPLATES, layer.template)) return layer;
  const t = tcDeep(TH_TEMPLATES[layer.template].layer);
  if (t.anchor && !TH_EFFECTS[effect].anchors.includes(t.anchor)) delete t.anchor;
  if (layer.color_pick !== undefined && layer.color_variation === undefined) delete t.color_variation;
  const out = { ...t, ...layer };
  if (tcIsObj(t.sprite) && tcIsObj(layer.sprite)) out.sprite = { ...t.sprite, ...layer.sprite };
  return out;
}

function tcLayer(c, effect, raw, path) {
  const def = TH_EFFECTS[effect];
  if (!tcIsObj(raw)) { tcErr(c, path, 'should be a layer (an object).'); return null; }
  if (tcHas(raw, 'template') && (typeof raw.template !== 'string' || !tcHas(TH_TEMPLATES, raw.template))) {
    tcErr(c, `${path}.template`, `${JSON.stringify(raw.template)} is not a template: use one of ${tcList(TH_TEMPLATE_NAMES)}.`);
  }
  const L = thMergeTemplate(effect, raw);
  const out = {
    name: '', enabled: true, anchor: def.anchors[0], lift: 0, ahead: 0, direction: 'shot', spread: 60,
    spawn_shape: 'cone', spawn_radius: 0.05, delay: 0, count: 10, rate: 0, emit_for: 0, emitForSet: false,
    bursts: [], rate_per_metre: 0, lifetime: [0.5, 0.8], speed: [1, 3], gravity: 0, drag: 0, turbulence: 0,
    turbulence_scale: 1, bounce: false, orbit: null, pull: null, speed_over_life: null, travel: false,
    size: [0.05, 0.1], size_over_life: null, color: [[0, 'team'], [1, 'team']], color_pick: null,
    color_variation: 0, alpha_over_life: null, blend: 'glow', orient: 'camera', stretch: 0, random_rotation: true,
    spin_speed: [0, 0], core: 0, dissolve: null, edge_color: null, dissolve_edge: 0.12, wobble: 0,
    sprite: { shape: 'circle', points: 5, roundness: 0.5, softness: 0.2, inner_radius: 0, edge_noise: 0 },
    template: typeof raw.template === 'string' ? raw.template : null,
  };
  for (const [k, v] of Object.entries(L)) {
    const p = `${path}.${k}`;
    const spec = TH_LAYER_KEYS[k];
    if (!spec) {
      const hint = tcHas(TH_SPRITE_KEYS, k) ? ` It belongs inside "sprite".` : '';
      tcErr(c, p, `is not a layer key.${hint}`);
      continue;
    }
    let r;
    switch (spec.kind) {
      case 'text': r = tcText(c, p, v); break;
      case 'template': r = undefined; break;
      case 'bool': r = tcBool(c, p, v); break;
      case 'word': {
        const words = k === 'anchor' ? def.anchors : k === 'direction' ? thDirections(effect)
          : k === 'orient' ? TH_ORIENTS : k === 'blend' ? TH_BLENDS : thSpawnShapes(effect);
        r = tcWord(c, p, v, words);
        break;
      }
      case 'number': case 'int': r = tcNumber(c, p, v, spec); break;
      case 'range': r = tcRange(c, p, v, spec, k === 'size' ? { max: def.sizeMax } : undefined); break;
      case 'curve': r = tcCurve(c, p, v, spec, false); break;
      case 'numOrCurve': r = tcCurve(c, p, v, spec, true); break;
      case 'colours': r = tcColours(c, p, v); break;
      case 'colour': r = tcColour(c, p, v) ?? undefined; break;
      case 'colourPick': {
        const list = typeof v === 'string' ? [v] : v;
        if (!Array.isArray(list) || !list.length) { tcErr(c, p, 'should be a list of 1 to 8 colours.'); break; }
        let l2 = list;
        if (l2.length > TH_LIMITS.colorPick) { tcWarn(c, p, `has ${l2.length} colours: the game keeps the first ${TH_LIMITS.colorPick}.`); l2 = l2.slice(0, TH_LIMITS.colorPick); }
        const cols = l2.map((x, i) => tcColour(c, `${p}[${i}]`, x));
        if (cols.every(Boolean)) r = cols;
        break;
      }
      case 'bursts': {
        if (!Array.isArray(v) || !v.every((b) => Array.isArray(b) && b.length === 2 && b.every(tcIsNum))) {
          tcErr(c, p, 'should be a list of [seconds, count] pairs.'); break;
        }
        let list = v;
        if (list.length > TH_LIMITS.bursts) { tcWarn(c, p, `has ${list.length} bursts: the game keeps the first ${TH_LIMITS.bursts}.`); list = list.slice(0, TH_LIMITS.bursts); }
        r = list.map((b, i) => [tcNumber(c, `${p}[${i}][0]`, b[0], { min: 0, max: 2 }), tcNumber(c, `${p}[${i}][1]`, b[1], { kind: 'int', min: 0, max: 150 })]);
        break;
      }
      case 'sprite': r = tcSprite(c, p, v); break;
      default: r = v;
    }
    if (r !== undefined) out[k] = r;
    if (k === 'emit_for' && r !== undefined) out.emitForSet = true;
  }
  if (out.color_pick) out.color_variation = tcHas(L, 'color_variation') ? out.color_variation : 0;

  if (out.travel && effect !== 'bullet_tracer') tcErr(c, `${path}.travel`, 'only a tracer layer can travel.');
  if (out.travel && out.spawn_shape === 'line') tcErr(c, path, 'travel and spawn_shape "line" do not go together: one flies from the muzzle, the other is born along the whole shot.');
  if (effect !== 'rocket_trail' && out.rate_per_metre > 0) {
    tcWarn(c, `${path}.rate_per_metre`, 'only the rocket trail emits per metre: the game ignores it here.');
    out.rate_per_metre = 0;
  }
  if (def.everyShot) {
    if (out.rate > 0 || out.emit_for > 0) {
      tcWarn(c, path, `${effect} plays each layer once per shot, so rate and emit_for do nothing: use count.`);
      out.rate = 0; out.emit_for = 0;
    }
    if (tcHas(L, 'bursts') && out.bursts.length) {
      tcWarn(c, path, `${effect} plays each layer once per shot, so bursts do nothing: use count, or another layer with a delay.`);
      out.bursts = [];
    }
  } else if (effect !== 'rocket_trail' && out.rate > 0 && !(out.emit_for > 0)) {
    tcWarn(c, path, 'rate streams nothing without emit_for (how many seconds to keep streaming).');
  }
  if (out.enabled) {
    const total = effect === 'rocket_trail' ? thLayerParticles(effect, out) : out.count + out.bursts.reduce((a, b) => a + b[1], 0) + out.rate * out.emit_for;
    if (total < 1) tcWarn(c, path, effect === 'rocket_trail'
      ? 'emits no particles: give it a count, a rate or a rate_per_metre.'
      : 'emits no particles: give it a count, or a rate and emit_for.');
  }
  if (out.sprite?.shape && !TH_BUILTIN_SHAPES.includes(out.sprite.shape)) c.usedShapes.add(out.sprite.shape);
  return out;
}

function tcSprite(c, path, v) {
  if (!tcIsObj(v)) { tcErr(c, path, 'should be an object of sprite keys.'); return undefined; }
  const out = { shape: 'circle', points: 5, roundness: 0.5, softness: 0.2, inner_radius: 0, edge_noise: 0 };
  for (const [k, x] of Object.entries(v)) {
    const p = `${path}.${k}`;
    const spec = TH_SPRITE_KEYS[k];
    if (!spec) { tcErr(c, p, tcHas(TH_LAYER_KEYS, k) ? 'is a layer key: it goes on the layer, not in "sprite".' : 'is not a sprite key.'); continue; }
    if (spec.kind === 'shape') {
      if (typeof x !== 'string' || !(TH_BUILTIN_SHAPES.includes(x) || tcHas(c.shapes, x))) {
        const own = Object.keys(c.shapes);
        tcErr(c, p, `${JSON.stringify(x)} is not a shape: use a built-in (${tcList(TH_BUILTIN_SHAPES)})${own.length ? ` or one of yours (${tcList(own)})` : ', or draw one in shapes'}.`);
        continue;
      }
      out.shape = x;
    } else {
      const n = tcNumber(c, p, x, spec);
      if (n !== undefined) out[k] = n;
    }
  }
  return out;
}

// Particles of one layer, as the budget counts them.
export function thLayerParticles(effect, L) {
  const bursts = (L.bursts || []).reduce((a, b) => a + b[1], 0);
  if (effect === 'rocket_trail') {
    const longest = L.lifetime[1];
    const T = L.emitForSet ? Math.min(L.emit_for, longest) : longest;
    return L.count + bursts + (L.rate + L.rate_per_metre * 8) * T;
  }
  return L.count + bursts + L.rate * L.emit_for;
}
const tcCurveMax = (c) => (c ? Math.max(...c.map((p) => p[1])) : 1);

export function thMeasure(effect, layers) {
  let particles = 0, area = 0;
  for (const L of layers) {
    if (!L || !L.enabled) continue;
    const p = thLayerParticles(effect, L);
    const s = L.size[1] * tcCurveMax(L.size_over_life);
    const floor = L.anchor === 'floor' || L.orient === 'floor' ? TH_FLOOR_WEIGHT : 1;
    let a = p * s * s * (1 + L.stretch) * floor;
    if (L.travel && L.orient === 'velocity') a += p * s * TH_BULLET_SPEED * 0.04 * L.stretch;
    particles += p; area += a;
  }
  return { particles, area };
}

// Thin an effect over its budget the way the game does.
function tcBudget(c, key, effect, layers) {
  const def = TH_EFFECTS[effect];
  const B = def.budget;
  const m0 = thMeasure(effect, layers);
  const out = { particles: m0.particles, area: m0.area, of: B.particles, areaOf: B.area, scale: 1, sizeScale: 1, thinned: null };
  const f = Math.min(1, m0.particles > 0 ? B.particles / m0.particles : 1, m0.area > 0 ? B.area / m0.area : 1);
  if (f >= 1) return out;
  for (const L of layers) {
    if (!L || !L.enabled) continue;
    if (L.count > 0) L.count = Math.max(1, Math.round(L.count * f));
    L.rate *= f; L.rate_per_metre *= f;
    L.bursts = L.bursts.map(([t, n]) => [t, Math.max(1, Math.round(n * f))]);
  }
  let m = thMeasure(effect, layers), sizeScale = 1;
  for (let k = 0; k < 4 && m.area > B.area * 1.001; k++) {
    const g = Math.sqrt(B.area / m.area);
    sizeScale *= g;
    for (const L of layers) if (L && L.enabled) L.size = L.size.map((s) => Math.max(0.005, s * g));
    m = thMeasure(effect, layers);
  }
  const pct = Math.round(f * 100);
  tcWarn(c, `effects.${key}`, `is over its budget each time it plays (${tcFmt(m0.particles)} particles of ${B.particles}, ${tcFmt(m0.area)} m² of ${B.area} m² of particle area): the game scales every count and rate to ${pct}% (${tcFmt(m.particles)} particles, ${tcFmt(m.area)} m²)${sizeScale < 0.999 ? ` and every size to ${Math.round(sizeScale * 100)}%` : ''}. Fewer or smaller particles keep the look you wrote.`);
  Object.assign(out, { scale: f, sizeScale, thinned: { particles: m.particles, area: m.area } });
  return out;
}

function tcEffects(c, effects) {
  const out = {};
  if (effects === undefined) return out;
  if (!tcIsObj(effects)) { tcErr(c, 'effects', 'should be an object of effects.'); return out; }
  for (const [key, entry] of Object.entries(effects)) {
    const path = `effects.${key}`;
    const [base, variant] = thSplitEffect(key);
    const def = TH_EFFECTS[base];
    if (!def) { tcErr(c, path, `"${base}" is not an effect: use one of ${tcList(Object.keys(TH_EFFECTS))}.`); continue; }
    if (variant !== null && !def.variants.includes(variant)) {
      tcErr(c, path, def.variants.length ? `"${variant}" is not a variant of ${base}: use one of ${tcList(def.variants)}.` : `${base} has no variants.`);
      continue;
    }
    if (!tcIsObj(entry)) { tcErr(c, path, 'should be an object with a "layers" list.'); continue; }
    for (const k of Object.keys(entry)) {
      if (k === 'layers') continue;
      // A dissolve block on an effect is not in the theme guide. It is kept
      // exactly as written and not read: OpsForge checks the guide's format.
      if (k === 'dissolve') continue;
      tcErr(c, `${path}.${k}`, 'is not an effect key: an effect holds "layers".');
    }
    if (!Array.isArray(entry.layers)) { tcErr(c, `${path}.layers`, entry.layers === undefined ? 'is missing: every effect needs a layers list.' : 'should be a list of layers.'); continue; }
    let raw = entry.layers;
    if (raw.length > TH_LIMITS.layers) {
      tcWarn(c, path, `has ${raw.length} layers: the game plays the first ${TH_LIMITS.layers}.`);
      raw = raw.slice(0, TH_LIMITS.layers);
    }
    const layers = raw.map((L, i) => tcLayer(c, base, L, `${path}.layers[${i}]`));
    if (!layers.some((L) => L && L.enabled)) {
      tcWarn(c, path, 'has no layer that plays, so the game\'s own effect plays instead.');
    }
    const budget = tcBudget(c, key, base, layers);
    out[key] = { base, variant, layers: layers.filter(Boolean), budget };
  }
  return out;
}

// ---- shapes -----------------------------------------------------------------

function tcShapes(c, shapes) {
  if (shapes === undefined) return;
  if (!tcIsObj(shapes)) { tcErr(c, 'shapes', 'should be an object of named shapes.'); return; }
  const names = Object.keys(shapes);
  if (names.length > TH_LIMITS.shapes) tcErr(c, 'shapes', `has ${names.length} shapes: at most ${TH_LIMITS.shapes}.`);
  for (const name of names) {
    const path = `shapes.${name}`;
    const s = shapes[name];
    if (TH_BUILTIN_SHAPES.includes(name)) { tcErr(c, path, `"${name}" is a built-in shape: pick another name.`); continue; }
    if (!TH_NAME_RE.test(name) || name.length > TH_LIMITS.shapeName) { tcErr(c, path, `a shape's name is lower case letters, digits and _, starts with a letter, and is at most ${TH_LIMITS.shapeName} characters.`); continue; }
    if (!tcIsObj(s)) { tcErr(c, path, 'should be an object with "parts".'); continue; }
    let ok = true;
    for (const k of Object.keys(s)) if (k !== 'parts' && k !== 'description') { tcErr(c, `${path}.${k}`, 'is not a shape key: a shape has "parts" and an optional "description".'); ok = false; }
    if (tcHas(s, 'description') && typeof s.description !== 'string') tcErr(c, `${path}.description`, 'should be text.');
    if (!Array.isArray(s.parts) || !s.parts.length) { tcErr(c, `${path}.parts`, 'should be a list of 1 to 32 parts.'); continue; }
    if (s.parts.length > TH_LIMITS.parts) { tcErr(c, `${path}.parts`, `has ${s.parts.length} parts: at most ${TH_LIMITS.parts}.`); ok = false; }
    s.parts.forEach((part, i) => { if (!tcPart(c, `${path}.parts[${i}]`, part)) ok = false; });
    c.shapes[name] = s;
    if (ok) {
      const cov = thShapeCoverage(s);
      if (cov.fraction < TH_COVER_EMPTY) tcWarn(c, path, 'draws almost nothing: check its cuts do not remove everything and its parts are not tiny.');
      else if (cov.fraction > TH_COVER_FULL) tcWarn(c, path, 'fills almost the whole sprite, so it will read as a square.');
      if (cov.edge) tcWarn(c, path, 'reaches past ±0.92, where the sprite\'s edge cuts it off: shrink it or move it in.');
    }
  }
}

function tcPart(c, path, part) {
  if (!tcIsObj(part)) { tcErr(c, path, 'should be a part (an object).'); return false; }
  const ops = TH_SHAPE_OPS.filter((o) => tcHas(part, o));
  if (ops.length !== 1) { tcErr(c, path, 'needs exactly one of "add", "cut" or "keep".'); return false; }
  const prim = part[ops[0]];
  const def = TH_PRIMITIVES[prim];
  if (!def) { tcErr(c, `${path}.${ops[0]}`, `${JSON.stringify(prim)} is not a primitive: use one of ${tcList(Object.keys(TH_PRIMITIVES))}.`); return false; }
  let ok = true;
  const allowed = new Set([ops[0], 'mirror', 'smooth', 'note', ...def.needs, ...def.own, ...(def.free ? [] : ['at', 'rotate', 'size'])]);
  for (const [k, v] of Object.entries(part)) {
    const p = `${path}.${k}`;
    if (!allowed.has(k)) { tcErr(c, p, `is not a key ${prim} takes.`); ok = false; continue; }
    if (k === ops[0] || k === 'note') continue;
    if (k === 'mirror') { if (tcBool(c, p, v) === undefined) ok = false; continue; }
    if (k === 'size') {
      const pr = TH_PART_RANGES.size;
      if (tcIsNum(v)) tcNumber(c, p, v, { min: pr[0], max: pr[1] });
      else if (Array.isArray(v) && v.length === 2 && v.every(tcIsNum)) v.forEach((x, i) => tcNumber(c, `${p}[${i}]`, x, { min: pr[0], max: pr[1] }));
      else { tcErr(c, p, 'should be a number or [width, height].'); ok = false; }
      continue;
    }
    if (k === 'at' || k === 'from' || k === 'to') {
      if (!(Array.isArray(v) && v.length === 2 && v.every(tcIsNum))) { tcErr(c, p, 'should be [x, y].'); ok = false; continue; }
      v.forEach((x, i) => tcNumber(c, `${p}[${i}]`, x, { min: -1, max: 1 }));
      continue;
    }
    if (k === 'vertices') {
      if (!Array.isArray(v) || !v.every((q) => Array.isArray(q) && q.length === 2 && q.every(tcIsNum))) { tcErr(c, p, 'should be a list of [x, y] points.'); ok = false; continue; }
      if (v.length < 3 || v.length > 16) { tcErr(c, p, `has ${v.length} points: an outline takes 3 to 16.`); ok = false; }
      continue;
    }
    if (k === 'rotate') { if (!tcIsNum(v)) { tcErr(c, p, 'should be a number of degrees.'); ok = false; } continue; }
    const r = TH_PART_RANGES[k];
    tcNumber(c, p, v, { kind: k === 'sides' || k === 'points' ? 'int' : 'number', min: r?.[0], max: r?.[1] });
  }
  for (const need of def.needs) if (!tcHas(part, need)) { tcErr(c, path, `${prim} needs "${need}".`); ok = false; }
  return ok;
}

// ---- patterns ---------------------------------------------------------------

function tcPatterns(c, patterns) {
  if (patterns === undefined) return;
  if (!tcIsObj(patterns)) { tcErr(c, 'patterns', 'should be an object of named patterns.'); return; }
  const names = Object.keys(patterns);
  if (names.length > TH_LIMITS.patterns) tcErr(c, 'patterns', `has ${names.length} patterns: at most ${TH_LIMITS.patterns}.`);
  for (const name of names) {
    const path = `patterns.${name}`;
    const pat = patterns[name];
    if (!TH_NAME_RE.test(name) || name === 'none') { tcErr(c, path, 'a pattern\'s name is lower case letters, digits and _, starts with a letter, and is not "none".'); continue; }
    if (!tcIsObj(pat)) { tcErr(c, path, 'should be an object with "blocks".'); continue; }
    c.patterns[name] = pat;
    for (const k of Object.keys(pat)) if (!['description', 'tile', 'blocks'].includes(k)) tcErr(c, `${path}.${k}`, 'is not a pattern key: a pattern has "tile", "blocks" and "description".');
    const tile = tcHas(pat, 'tile') ? tcNumber(c, `${path}.tile`, pat.tile, TH_PATTERN_TILE) ?? TH_PATTERN_TILE.def : TH_PATTERN_TILE.def;
    if (!Array.isArray(pat.blocks) || !pat.blocks.length) { tcErr(c, `${path}.blocks`, 'should be a list of 1 to 8 blocks.'); continue; }
    if (pat.blocks.length > TH_LIMITS.blocks) tcErr(c, `${path}.blocks`, `has ${pat.blocks.length} blocks: at most ${TH_LIMITS.blocks}.`);
    pat.blocks.forEach((b, i) => tcBlock(c, `${path}.blocks[${i}]`, b, tile));
  }
}

function tcBlock(c, path, b, tile) {
  if (!tcIsObj(b)) { tcErr(c, path, 'should be a block (an object).'); return; }
  const kind = b.add;
  const paint = TH_PAINT_BLOCKS[kind], relief = TH_RELIEF_BLOCKS[kind];
  if (!paint && !relief) { tcErr(c, `${path}.add`, `${JSON.stringify(kind)} is not a block: use one of ${tcList([...Object.keys(TH_PAINT_BLOCKS), ...Object.keys(TH_RELIEF_BLOCKS)])}.`); return; }
  const def = paint || relief;
  const allowed = new Set(['add', 'amount', 'size', 'note', ...def.keys, ...(paint ? ['color', 'colors', 'as'] : [])]);
  const size = tcIsNum(b.size) ? b.size : def.size ?? 0.004;
  for (const [k, v] of Object.entries(b)) {
    const p = `${path}.${k}`;
    if (!allowed.has(k)) { tcErr(c, path, `${kind} does not take "${k}".`); continue; }
    if (k === 'add' || k === 'note') continue;
    if (k === 'amount') tcNumber(c, p, v, { min: 0, max: 1 });
    else if (k === 'size') tcNumber(c, p, v, { min: 0.0005, max: Math.min(0.1, tile / 2) });
    else if (k === 'spacing') tcNumber(c, p, v, { min: 1.2 * size, max: tile });
    else if (k === 'density' || k === 'wobble') tcNumber(c, p, v, { min: 0, max: 1 });
    else if (k === 'count') tcNumber(c, p, v, { kind: 'int', min: 1, max: 24 });
    else if (k === 'upright') tcBool(c, p, v);
    else if (k === 'as') tcWord(c, p, v, TH_BLOCK_AS);
    else if (k === 'angle') {
      if (!tcIsNum(v)) tcErr(c, p, 'should be 0, 45, 90 or 135.');
      else if (!TH_BLOCK_ANGLES.includes(v)) {
        const n = TH_BLOCK_ANGLES.reduce((a, x) => (Math.abs((((v % 180) + 180) % 180) - x) < Math.abs((((v % 180) + 180) % 180) - a) ? x : a), 0);
        tcWarn(c, p, `${tcFmt(v)} snaps to ${n}.`);
      }
    } else if (k === 'shape') {
      if (typeof v !== 'string' || !(TH_BUILTIN_SHAPES.includes(v) || tcHas(c.shapes, v))) tcErr(c, p, `${JSON.stringify(v)} is not a shape: use a built-in sprite shape or one from shapes.`);
      else if (!TH_BUILTIN_SHAPES.includes(v)) c.usedShapes.add(v);
    } else if (k === 'color') tcColour(c, p, v, { surface: true });
    else if (k === 'colors') {
      const list = Array.isArray(v) ? v : [v];
      if (list.length > TH_LIMITS.patternColors) tcWarn(c, p, `has ${list.length} colours: the game uses the first ${TH_LIMITS.patternColors}.`);
      list.slice(0, TH_LIMITS.patternColors).forEach((x, i) => tcColour(c, `${p}[${i}]`, x, { surface: true }));
    }
  }
  for (const need of def.needs || []) if (!tcHas(b, need)) tcErr(c, path, `${kind} needs "${need}".`);
}

// ---- surfaces ---------------------------------------------------------------

function tcSurfaceBlock(c, path, v, keys, partNames, isGear) {
  const out = { parts: {} };
  if (!tcIsObj(v)) { tcErr(c, path, 'should be an object.'); return out; }
  for (const [k, x] of Object.entries(v)) {
    const p = `${path}.${k}`;
    const spec = keys[k];
    if (!spec) { tcErr(c, p, `is not a key here: use ${tcList(Object.keys(keys))}.`); continue; }
    if (spec.kind === 'parts') {
      if (!tcIsObj(x)) { tcErr(c, p, 'should be an object of parts.'); continue; }
      for (const [pn, part] of Object.entries(x)) {
        if (!partNames.includes(pn)) { tcErr(c, `${p}.${pn}`, `is not a part: use ${tcList(partNames)}.`); continue; }
        out.parts[pn] = tcSurfacePart(c, `${p}.${pn}`, part, isGear);
      }
    } else if (spec.kind === 'counter') {
      if (!tcIsObj(x)) { tcErr(c, p, 'should be { "digits": colour, "screen": colour }.'); continue; }
      out.counter = {};
      for (const [ck, cv] of Object.entries(x)) {
        if (ck !== 'digits' && ck !== 'screen') { tcErr(c, `${p}.${ck}`, 'is not a counter key: use digits and screen.'); continue; }
        const col = tcColour(c, `${p}.${ck}`, cv, { surface: true });
        if (col) {
          out.counter[ck] = col;
          if (ck === 'digits' && thBrightness(col) < TH_DIGITS_MIN) tcWarn(c, `${p}.${ck}`, `${col} is too dark to read on the counter: the game lightens it.`);
        }
      }
    } else if (spec.kind === 'colour') { const col = tcColour(c, p, x, { surface: true }); if (col) out[k] = col; }
    else { const n = tcNumber(c, p, x, spec); if (n !== undefined) out[k] = n; }
  }
  return out;
}

function tcSurfacePart(c, path, v, isGear) {
  const out = {};
  if (!tcIsObj(v)) { tcErr(c, path, 'should be an object (finish, color, shine, pattern, pattern_scale).'); return out; }
  for (const [k, x] of Object.entries(v)) {
    const p = `${path}.${k}`;
    const spec = TH_PART_KEYS[k];
    if (!spec) { tcErr(c, p, 'is not a part key: use finish, color, shine, pattern or pattern_scale.'); continue; }
    if (spec.kind === 'word') { const w = tcWord(c, p, x, spec.words); if (w) out[k] = w; }
    else if (spec.kind === 'colour') { const col = tcColour(c, p, x, { surface: true, own: isGear }); if (col) out[k] = col; }
    else if (spec.kind === 'pattern') {
      if (x === 'none') out.pattern = 'none';
      else if (typeof x !== 'string' || !tcHas(c.theme?.patterns || {}, x)) tcErr(c, p, `${JSON.stringify(x)} is not a pattern: use a name from patterns, or "none".`);
      else { out.pattern = x; c.usedPatterns.add(x); }
    } else { const n = tcNumber(c, p, x, spec); if (n !== undefined) out[k] = n; }
  }
  const finish = out.finish ?? (out.color ? 'metal' : undefined);
  if ((finish === 'metal' || finish === 'lacquer') && !out.color && (v.finish !== undefined || v.color !== undefined)) {
    tcWarn(c, path, `${finish} needs a color, so the part keeps the game's look.`);
  }
  return out;
}

function tcSurfaces(c, surfaces) {
  const out = {};
  if (surfaces === undefined) return out;
  if (!tcIsObj(surfaces)) { tcErr(c, 'surfaces', 'should be an object.'); return out; }
  for (const [key, v] of Object.entries(surfaces)) {
    const path = `surfaces.${key}`;
    if (!TH_SURFACE_KEYS.includes(key)) { tcErr(c, path, `is not a surface: use one of ${tcList(TH_SURFACE_KEYS)}.`); continue; }
    if (key === 'gun' || key.startsWith('gun.')) out[key] = tcSurfaceBlock(c, path, v, TH_GUN_KEYS, TH_GUN_PARTS, false);
    else if (key === 'gear' || key.startsWith('gear.')) out[key] = tcSurfaceBlock(c, path, v, TH_GEAR_KEYS, TH_GEAR_PARTS, true);
    else if (key === 'kill_confirm') {
      if (!tcIsObj(v)) { tcErr(c, path, 'should be { "colors": [...] }.'); continue; }
      out[key] = {};
      for (const [k, x] of Object.entries(v)) {
        if (k !== 'colors') { tcErr(c, `${path}.${k}`, 'is not a kill confirm key: it takes "colors".'); continue; }
        let list = Array.isArray(x) ? x : [x];
        if (list.length > TH_LIMITS.killColors) { tcWarn(c, `${path}.colors`, `has ${list.length} colours: the game uses the first ${TH_LIMITS.killColors}.`); list = list.slice(0, TH_LIMITS.killColors); }
        out[key].colors = list.map((col, i) => {
          const r = tcColour(c, `${path}.colors[${i}]`, col, { surface: true });
          if (r && thBrightness(r) < TH_KILL_MIN) tcWarn(c, `${path}.colors[${i}]`, `${r} is too dull to stand out over a death: the game brightens it, which washes it out. Pick a vivid colour with one channel near FF, or white.`);
          return r;
        }).filter(Boolean);
      }
    } else {
      if (!tcIsObj(v)) { tcErr(c, path, 'should be an object.'); continue; }
      out[key] = {};
      for (const [k, x] of Object.entries(v)) {
        const spec = TH_HOLOGRAM_KEYS[k];
        const p = `${path}.${k}`;
        if (!spec) { tcErr(c, p, 'is not a hologram key: use colors, grid or opacity.'); continue; }
        if (spec.kind === 'colourList') {
          let list = Array.isArray(x) ? x : [x];
          if (list.length > spec.max) { tcWarn(c, p, `has ${list.length} colours: the game uses the first ${spec.max}.`); list = list.slice(0, spec.max); }
          out[key].colors = list.map((col, i) => tcColour(c, `${p}[${i}]`, col, { surface: true })).filter(Boolean);
        } else { const n = tcNumber(c, p, x, spec); if (n !== undefined) out[key][k] = n; }
      }
    }
  }
  // The grenade and the flashbang must stay apart.
  if (out.gear || out['gear.grenade'] || out['gear.flashbang']) {
    const body = (item) => {
      const part = { ...(out.gear?.parts?.body || {}), ...(out[`gear.${item}`]?.parts?.body || {}) };
      if (part.finish === 'natural' || part.finish === 'stock' || !part.color || part.color === 'own') return TH_GEAR_OWN[item];
      return part.color;
    };
    const g = body('grenade'), f = body('flashbang');
    if (thColourDistance(g, f) < TH_ALIKE_MIN) {
      tcWarn(c, 'surfaces.gear', `the grenade's body (${g}) and the flashbang's (${f}) are too alike: players tell them apart by colour, so the game shows the flashbang in its own blue. Make one dark and one light, or pick far-apart hues.`);
    }
  }
  return out;
}

// ---- the whole theme --------------------------------------------------------

export function thByteLength(theme) {
  const s = JSON.stringify(theme);
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c >= 0xd800 && c < 0xdc00 ? (i++, 4) : 3;
  }
  return n;
}

export function checkTheme(theme, { duplicates = [] } = {}) {
  const c = tcCtx(theme);
  const result = () => ({
    ok: !c.errors.length, errors: c.errors, warnings: c.warnings, effects: c.effectsOut || {},
    surfaces: c.surfacesOut || {}, bytes: c.bytes || 0, shapes: c.shapes, patterns: c.patterns, colors: c.colors,
  });
  if (!tcIsObj(theme)) { tcErr(c, '', 'a theme should be an object.'); return result(); }
  c.bytes = thByteLength(theme);
  if (c.bytes > TH_MAX_BYTES) {
    tcErr(c, '', `the theme is ${Math.ceil(c.bytes / 1024)} KB written compactly; a theme can be at most 64 KB. Fewer layers, shapes or patterns make it smaller.`);
    return result();
  }
  for (const d of duplicates) tcErr(c, d, 'is written twice: keep one.');
  if (theme.version !== TH_VERSION) tcErr(c, 'version', 'must be 1.');
  for (const k of Object.keys(theme)) if (!TH_SECTIONS.includes(k)) tcErr(c, k, `is not part of a theme (a theme has ${tcList(TH_SECTIONS)}).`);
  if (tcHas(theme, 'name') && typeof theme.name !== 'string') tcErr(c, 'name', 'should be text.');
  if (tcHas(theme, 'description') && typeof theme.description !== 'string') tcErr(c, 'description', 'should be text.');

  if (theme.colors !== undefined) {
    if (!tcIsObj(theme.colors)) tcErr(c, 'colors', 'should be an object of named colours.');
    else {
      const names = Object.keys(theme.colors);
      if (names.length > TH_LIMITS.colors) tcErr(c, 'colors', `has ${names.length} colours: at most ${TH_LIMITS.colors}.`);
      for (const n of names) {
        const v = theme.colors[n];
        if (!TH_NAME_RE.test(n) || n === 'team') tcErr(c, `colors.${n}`, 'a colour\'s name is lower case letters, digits and _, starts with a letter, and is not "team".');
        else if (typeof v !== 'string' || !tcHex.test(v)) tcErr(c, `colors.${n}`, `${JSON.stringify(v)} should be "#RRGGBB" (six hex digits).`);
        else c.colors[n] = v.toUpperCase();
      }
    }
  }
  tcShapes(c, theme.shapes);
  c.effectsOut = tcEffects(c, theme.effects);
  tcPatterns(c, theme.patterns);
  for (const n of Object.keys(c.shapes)) if (!c.usedShapes.has(n)) tcWarn(c, `shapes.${n}`, `is not used by any layer or pattern, so the game leaves it out.`);
  c.surfacesOut = tcSurfaces(c, theme.surfaces);
  for (const n of Object.keys(c.patterns)) if (!c.usedPatterns.has(n)) tcWarn(c, `patterns.${n}`, 'is not used by any part, so the game leaves it out.');
  const nEffects = tcIsObj(theme.effects) ? Object.keys(theme.effects).length : 0;
  const nSurfaces = tcIsObj(theme.surfaces) ? Object.keys(theme.surfaces).length : 0;
  if (!nEffects && !nSurfaces) tcWarn(c, '', 'the theme changes nothing: give it effects, surfaces or both.');

  // A kill should not look like a hit.
  const deathBig = new Set(), others = new Set();
  for (const e of Object.values(c.effectsOut)) {
    for (const L of e.layers) {
      if (!L.enabled) continue;
      if (e.base === 'player_death') { if (L.size[1] >= TH_SIGNATURE_SIZE) deathBig.add(L.sprite.shape); }
      else others.add(L.sprite.shape);
    }
  }
  if (deathBig.size && [...deathBig].every((s) => others.has(s))) {
    tcWarn(c, 'effects.player_death', `has no signature: every shape it draws ${TH_SIGNATURE_SIZE} m or larger also shows in another effect, so a kill can look like a hit. Give the death a shape of its own.`);
  }
  return result();
}

export function checkThemeText(text) {
  const parsed = thParseJson(text);
  if (parsed.error) {
    return { ok: false, errors: [{ path: '', message: `not valid JSON: ${parsed.error.message} (line ${parsed.error.line}, column ${parsed.error.column}).` }], warnings: [], effects: {}, surfaces: {}, bytes: 0, value: undefined };
  }
  return { ...checkTheme(parsed.value, { duplicates: parsed.duplicates }), value: parsed.value };
}

// Duplicate-key paths that fall inside one theme of a scenario.
export function thDuplicatesUnder(duplicates, prefix) {
  return duplicates.filter((d) => d.startsWith(`${prefix}.`)).map((d) => d.slice(prefix.length + 1));
}
