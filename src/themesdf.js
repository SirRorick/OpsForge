// Sprite shapes as distance fields: the twelve built-in sprites, a theme's own
// drawn shapes, the 128 x 128 alpha mask a particle is drawn with, and the
// coverage measure behind the "fills the square / draws nothing / reaches the
// edge" checks.
//
// Every field here is "positive inside": d > 0 is in the shape, and |d| is
// roughly the distance to its edge in canvas units. The canvas runs from -1 to
// 1 on both axes with +y up, as the theme guide's §6 draws it.
//
// The built-in sprites are OpsForge's own analytic versions of the shapes the
// guide names; they read the same at particle size. A drawn shape follows the
// guide's rules: parts applied in order, add joins, cut removes what came
// before, keep keeps only what lies inside, mirror doubles left to right and
// smooth melts a part in.
//
// No three.js: the theme check imports this headless.

const thClamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const thLen = (x, y) => Math.sqrt(x * x + y * y);

// Positive-inside distance to a simple polygon, [[x, y], ...] in order.
function thPolygon(v, px, py) {
  let d = Infinity, s = 1;
  for (let i = 0, j = v.length - 1; i < v.length; j = i, i++) {
    const ex = v[j][0] - v[i][0], ey = v[j][1] - v[i][1];
    const wx = px - v[i][0], wy = py - v[i][1];
    const t = thClamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-9), 0, 1);
    const bx = wx - ex * t, by = wy - ey * t;
    d = Math.min(d, bx * bx + by * by);
    const c1 = py >= v[i][1], c2 = py < v[j][1], c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}

function thRoundBox(px, py, hx, hy, r) {
  const qx = Math.abs(px) - hx + r, qy = Math.abs(py) - hy + r;
  const out = thLen(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  return -out;
}

// Uneven capsule from a (radius ra) to b (radius rb), positive inside.
function thCapsule(px, py, ax, ay, bx, by, ra, rb) {
  const dx = bx - ax, dy = by - ay;
  const h = thClamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1e-9), 0, 1);
  const r = ra + (rb - ra) * h;
  return r - thLen(px - ax - dx * h, py - ay - dy * h);
}

function thEllipse(px, py, rx, ry) {
  rx = Math.max(rx, 1e-4); ry = Math.max(ry, 1e-4);
  const k = thLen(px / rx, py / ry);
  return (1 - k) * Math.min(rx, ry);
}

// IQ's heart, fitted to a w x h box centred on the origin.
function thHeart(px, py, w, h) {
  const sx = w / 1.25, sy = h / 1.1;
  let x = Math.abs(px / sx), y = py / sy + 0.55;
  let d;
  if (y + x > 1) d = thLen(x - 0.25, y - 0.75) - Math.SQRT2 / 4;
  else {
    const m = 0.5 * Math.max(x + y, 0);
    d = Math.sqrt(Math.min((x) ** 2 + (y - 1) ** 2, (x - m) ** 2 + (y - m) ** 2)) * Math.sign(x - y);
  }
  return -d * Math.min(sx, sy);
}

// IQ's n-pointed star; m from 2 (sharp) to n (a polygon). Point up.
function thStarField(px, py, r, n, m) {
  const an = Math.PI / n, en = Math.PI / m;
  const acx = Math.cos(an), acy = Math.sin(an), ecx = Math.cos(en), ecy = Math.sin(en);
  let bn = ((Math.atan2(px, py) % (2 * an)) + 2 * an) % (2 * an) - an;
  const l = thLen(px, py);
  let x = l * Math.cos(bn) - r * acx, y = l * Math.abs(Math.sin(bn)) - r * acy;
  const t = thClamp(-(x * ecx + y * ecy), 0, (r * acy) / ecy);
  x += ecx * t; y += ecy * t;
  return -thLen(x, y) * Math.sign(x);
}

function thStarVertices(n, outer, inner) {
  const v = [];
  for (let i = 0; i < n * 2; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / n;
    const r = i % 2 ? outer * inner : outer;
    v.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return v;
}
function thRegularVertices(n, rx, ry) {
  const v = [];
  for (let i = 0; i < n; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / n;
    v.push([Math.cos(a) * rx, Math.sin(a) * ry]);
  }
  return v;
}

// ---- built-in sprites -------------------------------------------------------

const TH_SHARD = [[-0.22, 0.88], [0.5, 0.18], [0.16, -0.88], [-0.48, -0.3]];

function thBuiltin(shape, s) {
  const pts = Math.round(thClamp(s.points ?? 5, 3, 12));
  const rnd = thClamp(s.roundness ?? 0.5, 0, 1);
  switch (shape) {
    case 'ring': {
      const t = 0.06 + 0.5 * rnd;
      return (x, y) => t / 2 - Math.abs(thLen(x, y) - (0.9 - t / 2));
    }
    case 'square': {
      const h = 0.86 - 0.12 * rnd, r = rnd * 0.5 * h;
      return (x, y) => thRoundBox(x, y, h, h, r);
    }
    case 'star':
      return (x, y) => thStarField(x, y, 0.9, pts, 2 + rnd * (pts - 2) * 0.85);
    case 'petal': {
      const k = 0.4 + 3 * (1 - rnd);
      return (x, y) => {
        const a = Math.atan2(x, y);
        const r = 0.9 * (0.28 + 0.72 * Math.pow(Math.abs(Math.cos((pts * a) / 2)), k));
        return (r - thLen(x, y)) * 0.6;
      };
    }
    case 'leaf': {
      const b = 0.9, hw = 0.14 + 0.36 * rnd;
      const r = (hw + (b * b) / hw) / 2, d = ((b * b) / hw - hw) / 2;
      return (x, y) => {
        const ax = Math.abs(x), ay = Math.abs(y);
        const v = (ay - b) * d > ax * b ? thLen(ax, ay - b) : thLen(ax + d, ay) - r;
        return -v;
      };
    }
    case 'heart':
      return (x, y) => thHeart(x, y, 1.8, 1.7);
    case 'shard':
      return (x, y) => -thPolygon(TH_SHARD, x, y);
    case 'spark': {
      const w = 0.03 + 0.12 * rnd;
      return (x, y) => {
        const ax = Math.abs(x), ay = Math.abs(y);
        const r1 = w * (1 - ax / 0.95) - ay, r2 = w * (1 - ay / 0.95) - ax;
        return Math.max(ax < 0.95 ? r1 : -1, ay < 0.95 ? r2 : -1, 0.12 - thLen(x, y));
      };
    }
    case 'flare': {
      const w = 0.04 + 0.22 * rnd;
      return (x, y) => {
        const r = thLen(x, y);
        let a = Math.atan2(x, y);
        const step = (2 * Math.PI) / pts;
        a = ((a % step) + step + step / 2) % step - step / 2;
        const ray = r < 0.95 ? w * (1 - r / 0.95) - r * Math.abs(Math.sin(a)) : -1;
        return Math.max(ray, 0.26 - r);
      };
    }
    case 'flame': {
      const r1 = 0.22 + 0.3 * rnd;
      return (x, y) => thCapsule(x, y, 0, -0.88 + r1, 0, 0.88, r1, 0.02);
    }
    case 'streak':
      return (x, y) => Math.max(
        thCapsule(x, y, -0.88, -0.2, 0.88, 0.2, 0.045, 0.045),
        thCapsule(x, y, -0.5, -0.36, 0.55, -0.12, 0.025, 0.025));
    case 'circle':
    default:
      return (x, y) => 0.9 - thLen(x, y);
  }
}

// ---- a theme's own drawn shapes --------------------------------------------

function thPair(v, fallback) {
  if (Array.isArray(v)) return [Number(v[0]) || 0, Number(v[1] ?? v[0]) || 0];
  if (typeof v === 'number') return [v, v];
  return fallback;
}
const thSize = (v) => thPair(v, [0.5, 0.5]).map((n) => thClamp(n, 0.02, 2));

// One part's field in its own frame (already moved by `at` and `rotate`).
function thPrimitive(part) {
  const prim = part.add ?? part.cut ?? part.keep;
  const [w, h] = thSize(part.size);
  switch (prim) {
    case 'circle': return (x, y) => thEllipse(x, y, w / 2, h / 2);
    case 'box': {
      const r = thClamp(Number(part.corner) || 0, 0, 1) * Math.min(w, h) / 2;
      return (x, y) => thRoundBox(x, y, w / 2, h / 2, r);
    }
    case 'triangle': {
      const v = [[-w / 2, -h / 2], [w / 2, -h / 2], [0, h / 2]];
      return (x, y) => -thPolygon(v, x, y);
    }
    case 'diamond': {
      const v = [[0, h / 2], [w / 2, 0], [0, -h / 2], [-w / 2, 0]];
      return (x, y) => -thPolygon(v, x, y);
    }
    case 'polygon': {
      const v = thRegularVertices(Math.round(thClamp(part.sides ?? 6, 3, 12)), w / 2, h / 2);
      return (x, y) => -thPolygon(v, x, y);
    }
    case 'star': {
      const n = Math.round(thClamp(part.points ?? 5, 3, 12));
      const v = thStarVertices(n, 1, thClamp(part.inner ?? 0.4, 0.1, 0.9)).map(([a, b]) => [a * w / 2, b * h / 2]);
      return (x, y) => -thPolygon(v, x, y);
    }
    case 'ring': {
      const t = thClamp(part.thickness ?? 0.2, 0.01, 1);
      const sy = h / w;
      return (x, y) => {
        const r = thLen(x, y / (sy || 1));
        return t / 2 - Math.abs(r - (w / 2 - t / 2));
      };
    }
    case 'heart': return (x, y) => thHeart(x, y, w, h);
    case 'line': {
      const [ax, ay] = thPair(part.from, [0, 0]), [bx, by] = thPair(part.to, [0, 0]);
      const wa = thClamp(part.width ?? 0.15, 0.01, 1), wb = thClamp(part.width_end ?? wa, 0.01, 1);
      return (x, y) => thCapsule(x, y, ax, ay, bx, by, wa / 2, wb / 2);
    }
    case 'outline': {
      const v = (Array.isArray(part.vertices) ? part.vertices : []).filter(Array.isArray).slice(0, 16)
        .map((p) => [Number(p[0]) || 0, Number(p[1]) || 0]);
      if (v.length < 3) return () => -10;
      return (x, y) => -thPolygon(v, x, y);
    }
    default: return () => -10;
  }
}

function thSmax(a, b, k) {
  if (!(k > 0)) return Math.max(a, b);
  const h = thClamp(0.5 + (0.5 * (a - b)) / k, 0, 1);
  return b + (a - b) * h + k * h * (1 - h);
}
const thSmin = (a, b, k) => -thSmax(-a, -b, k);

export function thShapeField(shape) {
  const parts = (Array.isArray(shape?.parts) ? shape.parts : []).filter((p) => p && typeof p === 'object').slice(0, 32);
  const fns = parts.map((p) => {
    const prim = p.add ?? p.cut ?? p.keep;
    const op = p.add != null ? 'add' : p.cut != null ? 'cut' : 'keep';
    const free = prim === 'line' || prim === 'outline';
    const [ax, ay] = free ? [0, 0] : thPair(p.at, [0, 0]);
    const rot = free ? 0 : ((Number(p.rotate) || 0) * Math.PI) / 180;
    const c = Math.cos(-rot), s = Math.sin(-rot);
    const f = thPrimitive(p);
    const local = (x, y) => {
      const dx = x - ax, dy = y - ay;
      return f(dx * c - dy * s, dx * s + dy * c);
    };
    const field = p.mirror === true ? (x, y) => Math.max(local(x, y), local(-x, y)) : local;
    return { op, field, k: thClamp(Number(p.smooth) || 0, 0, 0.5) };
  });
  return (x, y) => {
    let s = -10;
    for (const { op, field, k } of fns) {
      const d = field(x, y);
      if (op === 'add') s = thSmax(s, d, k);
      else if (op === 'cut') s = thSmin(s, -d, k);
      else s = thSmin(s, d, k);
    }
    return s;
  };
}

// How much of the canvas a drawn shape fills, sampled on a 32 x 32 grid, and
// whether any of it lies beyond +-0.92 (the sprite's edge cuts it off there).
export function thShapeCoverage(shape) {
  const f = thShapeField(shape);
  let inside = 0, edge = false;
  for (let j = 0; j < 32; j++) {
    const y = ((j + 0.5) / 32) * 2 - 1;
    for (let i = 0; i < 32; i++) {
      const x = ((i + 0.5) / 32) * 2 - 1;
      if (f(x, y) > 0) {
        inside++;
        if (Math.max(Math.abs(x), Math.abs(y)) > 0.92) edge = true;
      }
    }
  }
  return { fraction: inside / 1024, edge };
}
export const TH_COVER_EMPTY = 0.02;
export const TH_COVER_FULL = 0.9;

// The field a sprite is drawn from: its shape, then edge_noise and inner_radius.
export function thSpriteField(sprite = {}, shapes = {}) {
  const name = sprite.shape ?? 'circle';
  const base = shapes && Object.prototype.hasOwnProperty.call(shapes, name) && !thIsBuiltin(name)
    ? thShapeField(shapes[name]) : thBuiltin(name, sprite);
  const noise = thClamp(Number(sprite.edge_noise) || 0, 0, 1);
  const inner = name === 'ring' ? 0 : thClamp(Number(sprite.inner_radius) || 0, 0, 0.8);
  return (x, y) => {
    let px = x, py = y;
    if (noise > 0) {
      const a = Math.atan2(y, x);
      const k = 1 + 0.25 * noise * (0.5 * Math.sin(3 * a + 1.3) + 0.3 * Math.sin(7 * a + 2.1) + 0.2 * Math.sin(13 * a + 0.7));
      px *= k; py *= k;
    }
    let d = base(px, py);
    if (inner > 0) d = Math.min(d, thLen(x, y) - inner);
    return d;
  };
}

const TH_BUILTIN_SET = new Set(['circle', 'ring', 'star', 'petal', 'leaf', 'heart', 'shard', 'spark', 'square', 'flare', 'flame', 'streak']);
function thIsBuiltin(name) { return TH_BUILTIN_SET.has(name); }

// The sprite's alpha mask, row 0 at the top. Softness blurs the edge over
// 0.02 + 0.48 x softness canvas units.
export function thSpriteMask(sprite = {}, shapes = {}, size = 128) {
  const f = thSpriteField(sprite, shapes);
  const w = 0.02 + 0.48 * thClamp(sprite.softness ?? 0.2, 0, 1);
  const out = new Uint8Array(size * size);
  for (let j = 0; j < size; j++) {
    const y = 1 - ((j + 0.5) / size) * 2;
    for (let i = 0; i < size; i++) {
      const x = ((i + 0.5) / size) * 2 - 1;
      const t = thClamp((f(x, y) + w / 2) / w, 0, 1);
      out[j * size + i] = Math.round(t * t * (3 - 2 * t) * 255);
    }
  }
  return out;
}
