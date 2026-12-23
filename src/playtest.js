// ---------------------------------------------------------------------------
// playtest.js — play the scenario on this map, in the browser
// ---------------------------------------------------------------------------
// The first-person preview with a match round it: the scenario engine runs the
// rules, triggers, scoring, rounds and waves (scenarioengine.js), and this is
// the world it acts on. You hold a gun and shoot; pick up what the weapon
// spawners hand out; lobby bots and NPCs walk the map's bot grid, round what
// is solid in it, with a stride of OpsForge's own, and shoot back along a
// clear line; crates break and barrels blow; walking into a wall starts the game's
// penalty; capture flags and domination points score. Effects are drawn in
// whoever's theme the scenario gives them.
//
// It is a test bench, not the game. Bot behaviour (sight, turning, reaction,
// pace), bot damage and health,
// reload time, crate and barrel numbers, the capture time and the domination
// tick are OpsForge's stand-ins (PT_* below), and a mounted minigun, the
// shield and the throwables are simplified. What it does exactly is what the
// engine does: which triggers run, in what order, and what they change.
//
// Top-level names start `pt` (the bundle is one scope).
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import { createScenarioEngine } from './scenarioengine.js';
import { SCN_TEAM_MODES } from './scenarioschema.js';
import { ENEMY_MODELS, BOUNDARY_PACK, parseWeapons, WEAPONS, WEAPON_ANY } from './packs.js';
import { Vfx } from './vfx.js';
import { checkTheme } from './themecheck.js';
import { TH_KILL_STOCK, TH_EFFECTS, TH_TEAM_PREVIEW } from './themeschema.js';
import { tsDressParts, tsDrawKillConfirm, tsFacingForward } from './themestage.js';

// Stand-ins: the game's own bot numbers are not published.
const PT_BOTS = {
  Handgun: { hp: 100, gun: 'handgun', dmg: 10, every: 1.0, speed: 2.0 },
  SMG: { hp: 100, gun: 'smg', dmg: 6, every: 0.14, burst: 5, rest: 1.2, speed: 2.2 },
  Shotgun: { hp: 120, gun: 'shotgun', dmg: 4, pellets: 6, every: 1.4, speed: 2.0, reach: 14 },
  Sniper: { hp: 80, gun: 'sniper', dmg: 35, every: 2.6, speed: 1.6 },
  HandgunShield: { hp: 150, gun: 'handgun', dmg: 10, every: 1.1, speed: 1.5 },
  RPG: { hp: 120, gun: 'rpg', dmg: 60, every: 4.5, speed: 1.6, rocket: true },
  Drone: { hp: 40, gun: 'smg', dmg: 5, every: 1.0, speed: 2.6, fly: 2.4 },
  Helicopter: { hp: 600, gun: 'minigun', dmg: 6, every: 0.12, burst: 10, rest: 2, speed: 2.0, fly: 4.5 },
};
const PT_DIFFICULTY = { Easy: 0.22, Normal: 0.38, Hard: 0.55 };
const PT_ITEM = { Handgun: 'handgun', SMG: 'smg', Shotgun: 'shotgun', Sniper: 'sniper', RPG: 'rpg', MinigunMounted: 'minigun',
  Grenade: 'grenade', Flashbang: 'flashbang', Healthpack: 'healthpack', RiotShield: 'shield' };
const PT_GUNS = new Set(['Handgun', 'SMG', 'Shotgun', 'Sniper', 'RPG', 'MinigunMounted']);
const PT_AUTO = new Set(['SMG', 'MinigunMounted']);
const PT_RELOAD = 1.2;
const PT_CRATE_HP = 100;
const PT_BARREL = { hp: 30, radius: 3, damage: 100 };
const PT_DAMAGE_BOX_DPS = 25;
const PT_CAPTURE_TIME = 3;
const PT_FLAG_RETURN = 10;
const PT_RANGE = 120;
const PT_MAX_SLOTS = 10;
const PT_EYE = 1.62;
const PT_TEAM_WORD = { 1: 'blue', 2: 'orange' };
// How bots move and look, stand-ins too: turn speed (radians a second), the
// wait from seeing someone to the first shot, how far and how wide they see,
// how close they notice anyone at all, and their pace against their speed.
const PT_TURN = 6;
const PT_REACT = [0.35, 0.7];
const PT_SIGHT = 45;
const PT_FOV = Math.cos(70 * Math.PI / 180);
const PT_NOTICE = 4;
const PT_RUN = 1.5;
const PT_WALK = 0.7;
const PT_BODY_GAP = 0.6;
const PT_UP = new THREE.Vector3(0, 1, 0);
const PT_HOLSTER_ORDER = ['chestRight', 'chestLeft', 'waistRight', 'waistLeft', 'backRight', 'backLeft'];

const ptEl = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === 'style') el.style.cssText = v;
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
};
const ptRand = (a, b) => a + Math.random() * (b - a);
const ptPick = (list) => list[Math.floor(Math.random() * list.length)];
const ptFmtClock = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Which surface an impact variant suits, by the object's type name. */
function ptSurfaceOf(def) {
  const t = def?.type || '';
  if (/Crate|WildWest|Wood|Cacti/i.test(t)) return 'wood';
  if (/Barrel|Electric|Server|Console|Truck|Tank|Chopper|Container|Machine|HatchetCorp|Jumbotron|Minigun/i.test(t)) return 'metal';
  if (/MYKEA|Paintball|Graffiti|Sofa|Cushion|Ottoman/i.test(t)) return 'plastic';
  if (/Crystal|Glass|Window/i.test(t)) return 'glass';
  return 'concrete';
}

/** Ray against an upright cylinder; distance along the ray or Infinity. */
function ptRayCylinder(o, d, cx, cz, r, y0, y1) {
  const ox = o.x - cx; const oz = o.z - cz;
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-9) return Infinity;
  const b = 2 * (ox * d.x + oz * d.z);
  const c = ox * ox + oz * oz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return Infinity;
  const s = Math.sqrt(disc);
  for (const t of [(-b - s) / (2 * a), (-b + s) / (2 * a)]) {
    if (t < 0) continue;
    const y = o.y + d.y * t;
    if (y >= y0 && y <= y1) return t;
  }
  return Infinity;
}

// A body is in the way between these heights: anything lower is stepped over,
// anything higher is walked under (a doorway's lintel, a tunnel's roof).
const PT_BODY = [0.3, 1.75];
// A route search gives up after this many cells, and this many bots may start one per tick.
const PT_PATH_CELLS = 20000;
const PT_PATHS_PER_TICK = 2;

/** The part of a triangle between two heights, as a polygon (0 to 5 points). */
function ptClipBand(tri, y0, y1) {
  let poly = tri;
  for (const [y, keepAbove] of [[y0, true], [y1, false]]) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]; const b = poly[(i + 1) % poly.length];
      const ina = keepAbove ? a.y >= y : a.y <= y; const inb = keepAbove ? b.y >= y : b.y <= y;
      if (ina) out.push(a);
      if (ina !== inb) out.push(a.clone().lerp(b, (y - a.y) / (b.y - a.y)));
    }
    poly = out;
    if (poly.length < 3) return [];
  }
  return poly;
}

/**
 * The map's bot grid as a walkable lattice, or null when it has none. A cell
 * with something solid in it at body height is shut, so bots go round walls
 * and through the gaps in them; a crate that breaks opens its cells again.
 */
function ptNav(vp, solids = []) {
  const mask = vp.navMask; const g = vp.navGrid;
  if (!mask || !g) return null;
  const { N, M, spacingX, spacingZ } = g;
  const walk = [];
  for (let i = 0; i < N * M; i++) if (mask[i]) walk.push(i);
  if (!walk.length) return null;
  vp.navGroup.updateMatrixWorld(true);
  const mw = vp.navGroup.matrixWorld.clone();
  const inv = mw.clone().invert();
  const e = inv.elements;
  const step = Math.min(spacingX, spacingZ);
  const shut = new Uint16Array(N * M);
  const owned = new Map(); // solid -> the cells it shuts
  const indexAt = (x, z) => {
    const lx = e[0] * x + e[8] * z + e[12]; const lz = e[2] * x + e[10] * z + e[14];
    const c = Math.round(lx / spacingX + (N - 1) / 2); const r = Math.round(-lz / spacingZ + (M - 1) / 2);
    return r >= 0 && c >= 0 && r < M && c < N ? r * N + c : -1;
  };
  // Every triangle's part at body height, sampled every 10 cm onto the lattice.
  function cellsOf(mesh) {
    const geo = mesh.geometry; const pos = geo?.getAttribute?.('position');
    if (!pos) return new Int32Array(0);
    mesh.updateMatrixWorld(true);
    const m = mesh.matrixWorld; const idx = geo.index;
    const hit = new Set();
    const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const count = idx ? idx.count : pos.count;
    let budget = 300000;
    const sample = (a, b, c) => {
      const n = Math.min(200, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), a.distanceTo(c), b.distanceTo(c)) / 0.1)));
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= n - i; j++) {
          const u = i / n; const v = j / n;
          const k = indexAt(a.x + (b.x - a.x) * u + (c.x - a.x) * v, a.z + (b.z - a.z) * u + (c.z - a.z) * v);
          if (k >= 0) hit.add(k);
        }
      }
      budget -= (n + 1) * (n + 2) / 2;
    };
    for (let t = 0; t + 2 < count && budget > 0; t += 3) {
      for (let k = 0; k < 3; k++) tri[k].fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(m);
      if (Math.max(tri[0].y, tri[1].y, tri[2].y) < PT_BODY[0] || Math.min(tri[0].y, tri[1].y, tri[2].y) > PT_BODY[1]) continue;
      const poly = ptClipBand(tri, PT_BODY[0], PT_BODY[1]);
      for (let k = 1; k + 1 < poly.length; k++) sample(poly[0], poly[k], poly[k + 1]);
    }
    return Int32Array.from(hit);
  }
  function claim(mesh) {
    if (owned.has(mesh)) return;
    const cells = cellsOf(mesh);
    owned.set(mesh, cells);
    for (const k of cells) shut[k]++;
  }
  function release(mesh) {
    const cells = owned.get(mesh);
    if (!cells) return;
    owned.delete(mesh);
    for (const k of cells) shut[k]--;
  }
  for (const s of solids) claim(s);

  const at = (r, c) => r >= 0 && c >= 0 && r < M && c < N && mask[r * N + c] > 0 && !shut[r * N + c];
  const world = (i) => new THREE.Vector3(((i % N) - (N - 1) / 2) * spacingX, 0, -(Math.floor(i / N) - (M - 1) / 2) * spacingZ).applyMatrix4(mw).setY(0);
  const rc = (i) => [Math.floor(i / N), i % N];
  const free = (p) => { const k = indexAt(p.x, p.z); return k >= 0 && mask[k] > 0 && !shut[k]; };
  // Next to a shut cell: walkable, but a body there brushes the wall.
  const byWall = (i) => { const [r, c] = rc(i); return !at(r - 1, c) || !at(r + 1, c) || !at(r, c - 1) || !at(r, c + 1); };
  function nearest(p, maxDist = 2) {
    const k = indexAt(p.x, p.z);
    if (k >= 0 && mask[k] > 0 && !shut[k]) return k;
    const l = p.clone().setY(0).applyMatrix4(inv);
    const c = Math.round(l.x / spacingX + (N - 1) / 2); const r = Math.round(-l.z / spacingZ + (M - 1) / 2);
    const reach = Math.ceil(maxDist / step);
    let best = -1; let bd = Infinity;
    for (let dr = -reach; dr <= reach; dr++) {
      for (let dc = -reach; dc <= reach; dc++) {
        if (!at(r + dr, c + dc)) continue;
        const d = dr * dr * spacingZ * spacingZ + dc * dc * spacingX * spacingX;
        if (d < bd && d <= maxDist * maxDist) { bd = d; best = (r + dr) * N + (c + dc); }
      }
    }
    return best;
  }
  /** Can a body walk straight from p to q: every 10 cm, its middle and both shoulders on open cells. */
  function lineFree(p, q, half = 0.2) {
    const d = q.clone().sub(p).setY(0);
    const len = d.length();
    if (len < 1e-3) return free(p);
    d.divideScalar(len);
    const side = new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(half);
    const n = Math.ceil(len / 0.1);
    const x = new THREE.Vector3();
    for (let i = 0; i <= n; i++) {
      x.copy(p).addScaledVector(d, (len * i) / n).setY(0);
      if (!free(x)) return false;
      if (half > 0 && (!free(x.clone().add(side)) || !free(x.clone().sub(side)))) return false;
    }
    return true;
  }
  // A* over the 8-neighbour lattice, capped so a hopeless search cannot stall a
  // frame. The open list is a binary heap in two typed arrays, so a search
  // allocates nothing per cell; an entry already bettered is skipped when popped.
  const gs = new Float32Array(N * M); const came = new Int32Array(N * M); const stamp = new Uint32Array(N * M);
  const closed = new Uint32Array(N * M);
  let heapF = new Float32Array(4096); let heapI = new Int32Array(4096); let heapN = 0;
  let gen = 1;
  function push(f, i) {
    if (heapN === heapF.length) {
      const nf = new Float32Array(heapN * 2); nf.set(heapF); heapF = nf;
      const ni = new Int32Array(heapN * 2); ni.set(heapI); heapI = ni;
    }
    let k = heapN++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapF[p] <= f) break;
      heapF[k] = heapF[p]; heapI[k] = heapI[p]; k = p;
    }
    heapF[k] = f; heapI[k] = i;
  }
  function pop() {
    const top = heapI[0];
    const lf = heapF[--heapN]; const li = heapI[heapN];
    let k = 0;
    for (;;) {
      const l = 2 * k + 1;
      if (l >= heapN) break;
      const m = l + 1 < heapN && heapF[l + 1] < heapF[l] ? l + 1 : l;
      if (heapF[m] >= lf) break;
      heapF[k] = heapF[m]; heapI[k] = heapI[m]; k = m;
    }
    heapF[k] = lf; heapI[k] = li;
    return top;
  }
  function path(from, to) {
    const s = nearest(from, 3); const t = nearest(to, 3);
    if (s < 0 || t < 0) return null;
    gen++;
    heapN = 0;
    const tr = Math.floor(t / N); const tc = t % N;
    const h = (i) => Math.hypot((Math.floor(i / N) - tr) * spacingZ, ((i % N) - tc) * spacingX);
    stamp[s] = gen; gs[s] = 0; came[s] = -1;
    push(h(s), s);
    let expanded = 0;
    while (heapN && expanded < PT_PATH_CELLS) {
      const i = pop();
      if (closed[i] === gen) continue;
      closed[i] = gen;
      expanded++;
      if (i === t) {
        const cells = [];
        for (let k = i; k >= 0; k = came[k]) cells.push(world(k));
        cells.reverse();
        // Pull the string: from each point, straight on to the farthest one in plain reach.
        const out = [cells[0]];
        let a = 0;
        while (a < cells.length - 1) {
          let b = Math.min(cells.length - 1, a + 40);
          while (b > a + 1 && !lineFree(cells[a], cells[b])) b--;
          out.push(cells[b]);
          a = b;
        }
        return out;
      }
      const [r, c] = rc(i);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          if (!at(r + dr, c + dc)) continue;
          if (dr && dc && (!at(r + dr, c) || !at(r, c + dc))) continue; // no corner cutting
          const j = (r + dr) * N + (c + dc);
          const ng = gs[i] + Math.hypot(dr * spacingZ, dc * spacingX) * (byWall(j) ? 1.6 : 1);
          if (stamp[j] === gen && ng >= gs[j]) continue;
          stamp[j] = gen; gs[j] = ng; came[j] = i;
          push(ng + h(j), j);
        }
      }
    }
    return null;
  }
  const open = () => walk.filter((i) => !shut[i]);
  return { nearest, path, world, free, lineFree, claim, release, random: () => world(ptPick(open().length ? open() : walk)), count: walk.length };
}

/**
 * A stride for a bot's model, which comes as one posed mesh with no skeleton
 * and no animation. OpsForge's own rig, read off the mesh: the two legs are
 * the two clusters of what is below the knee, each swings from the hip and
 * bends at the knee, and the rest rides on the body. Also which way the model
 * aims: from its hips to the farthest thing at chest height, which is the gun.
 * Null when there are no two legs to find. Cached per model.
 */
const ptRigs = new WeakMap();
function ptRig(built) {
  if (ptRigs.has(built)) return ptRigs.get(built);
  let out = null;
  try { out = ptRigOf(built.geometry); } catch { out = null; }
  ptRigs.set(built, out);
  return out;
}
function ptRigOf(geometry) {
  const pos = geometry.getAttribute('position');
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  const y0 = bb.min.y; const H = bb.max.y - y0;
  if (!pos || H < 1.2 || H > 2.6) return null;
  const n = pos.count;
  const v = new THREE.Vector3();
  // Hips: the middle of what is at hip height. Aim: the farthest point at chest height.
  let hx = 0; let hz = 0; let hn = 0;
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i); const f = (v.y - y0) / H; if (f > 0.45 && f < 0.6) { hx += v.x; hz += v.z; hn++; } }
  if (!hn) return null;
  hx /= hn; hz /= hn;
  let far = 0; let ax = 0; let az = 1;
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i);
    const f = (v.y - y0) / H;
    if (f < 0.55 || f > 0.92) continue;
    const d = Math.hypot(v.x - hx, v.z - hz);
    if (d > far) { far = d; ax = v.x - hx; az = v.z - hz; }
  }
  const aimYaw = Math.atan2(ax, az);
  // Legs: two clusters of what is below 35 % of the height, by 2-means across the floor.
  const low = [];
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i); if ((v.y - y0) / H < 0.35) low.push(v.x, v.z); }
  if (low.length < 40) return { aimYaw, legs: null };
  let mx = 0; let mz = 0;
  for (let i = 0; i < low.length; i += 2) { mx += low[i]; mz += low[i + 1]; }
  mx /= low.length / 2; mz /= low.length / 2;
  let sxx = 0; let sxz = 0; let szz = 0;
  for (let i = 0; i < low.length; i += 2) { const dx = low[i] - mx; const dz = low[i + 1] - mz; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const ux = Math.cos(ang); const uz = Math.sin(ang);
  let c = [[mx - ux * 0.1, mz - uz * 0.1], [mx + ux * 0.1, mz + uz * 0.1]];
  let counts = [0, 0];
  for (let it = 0; it < 10; it++) {
    const acc = [[0, 0], [0, 0]]; counts = [0, 0];
    for (let i = 0; i < low.length; i += 2) {
      const k = Math.hypot(low[i] - c[0][0], low[i + 1] - c[0][1]) <= Math.hypot(low[i] - c[1][0], low[i + 1] - c[1][1]) ? 0 : 1;
      acc[k][0] += low[i]; acc[k][1] += low[i + 1]; counts[k]++;
    }
    c = c.map((p, k) => (counts[k] ? [acc[k][0] / counts[k], acc[k][1] / counts[k]] : p));
  }
  const apart = Math.hypot(c[0][0] - c[1][0], c[0][1] - c[1][1]);
  const total = counts[0] + counts[1];
  if (apart < 0.12 || Math.min(...counts) < total * 0.15) return { aimYaw, legs: null };
  const reach = Math.min(0.3, apart * 0.75);
  const hipY = y0 + 0.5 * H; const kneeY = y0 + 0.27 * H;
  // Weights: bones 0 base, 1 body, 2 left thigh, 3 left shin, 4 right thigh, 5 right shin.
  const g = geometry.clone();
  const idx = new Uint16Array(n * 4); const wt = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i);
    const d0 = Math.hypot(v.x - c[0][0], v.z - c[0][1]); const d1 = Math.hypot(v.x - c[1][0], v.z - c[1][1]);
    const k = d0 <= d1 ? 0 : 1;
    let leg = v.y < hipY + 0.06 && Math.min(d0, d1) < reach ? Math.min(1, (hipY + 0.06 - v.y) / 0.18) : 0;
    const thigh = 2 + k * 2; const shin = thigh + 1;
    const shinPart = Math.max(0, Math.min(1, (kneeY + 0.05 - v.y) / 0.1));
    if (leg <= 0) { idx[i * 4] = 1; wt[i * 4] = 1; continue; }
    if (shinPart >= 1) { idx[i * 4] = shin; wt[i * 4] = 1; continue; }
    if (shinPart > 0) { idx[i * 4] = shin; wt[i * 4] = shinPart; idx[i * 4 + 1] = thigh; wt[i * 4 + 1] = 1 - shinPart; continue; }
    idx[i * 4] = thigh; wt[i * 4] = leg; idx[i * 4 + 1] = 1; wt[i * 4 + 1] = 1 - leg;
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wt, 4));
  return { aimYaw, legs: { geometry: g, hipY, kneeY, at: c, legLength: hipY - y0 } };
}

/** A posed bot with legs: a skinned copy of the model and its six bones. */
function ptRiggedMesh(rig, materials) {
  const L = rig.legs;
  const base = new THREE.Bone(); const body = new THREE.Bone(); base.add(body);
  const legs = L.at.map(([x, z]) => {
    const thigh = new THREE.Bone(); thigh.position.set(x, L.hipY, z); body.add(thigh);
    const shin = new THREE.Bone(); shin.position.set(0, L.kneeY - L.hipY, 0); thigh.add(shin);
    return { thigh, shin };
  });
  const mesh = new THREE.SkinnedMesh(L.geometry, materials);
  mesh.add(base);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([base, body, legs[0].thigh, legs[0].shin, legs[1].thigh, legs[1].shin]));
  mesh.frustumCulled = false;
  return { mesh, body, legs, phase: 0, amp: 0, run: 0, legLength: L.legLength };
}

const PT_AXIS = new THREE.Vector3();
/**
 * One frame of the stride: `moved` metres this frame along `dir` (world,
 * flat), seen from the model whose world yaw is `yaw`. Walking swings the
 * legs about 25°, running about 45° with a lean; standing settles back
 * into the model's own pose.
 */
function ptStride(g, moved, dir, yaw, dt) {
  const speed = dt > 0 ? moved / dt : 0;
  const target = Math.min(1, speed / 1.1);
  g.amp += (target - g.amp) * Math.min(1, dt * 8);
  g.run += ((speed > 2.4 ? 1 : 0) - g.run) * Math.min(1, dt * 4);
  g.phase += (moved / (0.75 + 0.45 * g.run)) * Math.PI;
  if (moved > 1e-4) {
    // The way it walks, in the model's own frame, and the axis the legs swing about.
    const c = Math.cos(-yaw); const s = Math.sin(-yaw);
    const lx = dir.x * c + dir.z * s; const lz = -dir.x * s + dir.z * c;
    g.dir = [lx, lz];
  }
  const [lx, lz] = g.dir || [0, 1];
  PT_AXIS.set(lz, 0, -lx).normalize();
  const A = (0.42 + 0.36 * g.run) * g.amp; const B = (0.55 + 0.6 * g.run) * g.amp;
  const sw = Math.sin(g.phase); const kn = Math.cos(g.phase);
  // A positive turn about the axis carries a foot backwards.
  g.legs[0].thigh.quaternion.setFromAxisAngle(PT_AXIS, -A * sw);
  g.legs[1].thigh.quaternion.setFromAxisAngle(PT_AXIS, A * sw);
  g.legs[0].shin.quaternion.setFromAxisAngle(PT_AXIS, B * Math.max(0, kn));
  g.legs[1].shin.quaternion.setFromAxisAngle(PT_AXIS, B * Math.max(0, -kn));
  // The body drops as the legs open, so the standing foot stays on the floor, and leans into a run.
  g.body.position.y = -g.legLength * (1 - Math.cos(A * Math.abs(sw)));
  g.body.quaternion.setFromAxisAngle(PT_AXIS, 0.14 * g.run * g.amp);
}

/**
 * The play test. `deps`: { vp, host (the stage element), toast, onLog(entry),
 * onEnd(summary), onChange() }.
 */
export function createPlayTest(deps) {
  const { vp } = deps;
  const rc = new THREE.Raycaster();
  const PT_DOUBLE = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  let S = null; // the running test

  // ---- the map, as the play test sees it --------------------------------------
  function scanMap() {
    const m = { solids: [], spawns: { 1: [], 2: [] }, pads: [], zones: [], flags: {}, pickups: [], mounts: [], damage: [], crates: [], barrels: [], touched: [] };
    for (const mesh of vp.objects) {
      const def = mesh.userData.def;
      if (!def || def.editorOnly) continue;
      const props = mesh.userData.props || {};
      const type = def.type || '';
      m.touched.push(mesh);
      mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mesh);
      if (def.pack === BOUNDARY_PACK) { mesh.visible = false; continue; }
      mesh.visible = !vp.replacedHere?.(mesh);
      if (!mesh.visible) continue;
      if (/^PlayerSpawnZoneTeam([12])$/.test(type)) { m.spawns[Number(type.slice(-1))].push({ mesh, box }); continue; }
      if (type === 'EnemySpawnPoint') { m.pads.push({ mesh, box, at: mesh.getWorldPosition(new THREE.Vector3()).setY(0) }); continue; }
      if (/^DominationZone[ABC]$/.test(type)) {
        const s = box.getSize(new THREE.Vector3());
        m.zones.push({ mesh, letter: type.slice(-1), at: box.getCenter(new THREE.Vector3()).setY(0), r: Math.max(0.8, Math.max(s.x, s.z) / 2), owner: 0, progress: 0, by: 0, last: null, tick: 0 });
        continue;
      }
      if (/^CaptureFlagSpawnTeam([12])$/.test(type)) { const t = Number(type.slice(-1)); m.flags[t] = { team: t, home: mesh.getWorldPosition(new THREE.Vector3()).setY(0), at: null, carrier: null, droppedAt: 0, marker: null }; continue; }
      if (type === 'WeaponSpawnPoint') {
        const list = props.specificWeapon === WEAPON_ANY || !props.specificWeapon ? WEAPONS.slice() : parseWeapons(props.specificWeapon);
        m.pickups.push({ mesh, list: list.length ? list : ['Handgun'], weapon: null, readyAt: 0, at: mesh.getWorldPosition(new THREE.Vector3()).setY(0), child: vp._weapons?.get(mesh)?.child || null });
        continue;
      }
      if (type === 'Minigun') { m.mounts.push({ mesh, at: mesh.getWorldPosition(new THREE.Vector3()).setY(0) }); m.solids.push(mesh); continue; }
      if (/^DamageBox/.test(type)) {
        mesh.geometry.computeBoundingBox();
        m.damage.push({ mesh, label: typeof props.label === 'string' ? props.label : null, team: type.endsWith('Team1') ? 1 : type.endsWith('Team2') ? 2 : 0, fileSound: props.sound !== false, local: mesh.geometry.boundingBox.clone(), box });
        continue;
      }
      if (type === 'ExplosiveBarrel') { m.barrels.push({ mesh, hp: PT_BARREL.hp, broken: false }); m.solids.push(mesh); continue; }
      if (/DestructibleCrate$/.test(type)) { m.crates.push({ mesh, label: typeof props.label === 'string' ? props.label : '', hp: PT_CRATE_HP, max: PT_CRATE_HP, broken: false, backAt: 0 }); m.solids.push(mesh); continue; }
      m.solids.push(mesh);
    }
    m.boxes = new Map(m.solids.map((s) => [s, new THREE.Box3().setFromObject(s)]));
    return m;
  }

  const active = () => S.map.solids.filter((s) => !s.userData.ptBroken);

  /** The first thing a ray hits: a map object, the floor, or nothing. */
  function castWorld(o, d, far = PT_RANGE) {
    rc.set(o, d);
    rc.far = far;
    rc.near = 0;
    const hits = rc.intersectObjects(active(), false);
    let best = hits[0] ? { t: hits[0].distance, point: hits[0].point.clone(), normal: hits[0].face ? hits[0].face.normal.clone().transformDirection(hits[0].object.matrixWorld) : d.clone().negate(), mesh: hits[0].object } : null;
    if (d.y < -1e-4) {
      const t = -o.y / d.y;
      if (t > 0 && t < far && (!best || t < best.t)) best = { t, point: o.clone().addScaledVector(d, t), normal: new THREE.Vector3(0, 1, 0), mesh: null };
    }
    return best;
  }
  function clearLine(a, b) {
    const d = b.clone().sub(a);
    const len = d.length();
    if (len < 0.01) return true;
    d.divideScalar(len);
    rc.set(a, d);
    rc.far = len - 0.15;
    return !rc.intersectObjects(active(), false).length;
  }
  /** Is a point inside a solid? Its box first, then the parity of two rays against both faces of the mesh. */
  function insideSolid(p) {
    for (const s of active()) {
      const box = S.map.boxes.get(s);
      if (!box || !box.containsPoint(p)) continue;
      let odd = 0;
      for (const dir of [new THREE.Vector3(0.57, 0.62, 0.54).normalize(), new THREE.Vector3(-0.61, 0.55, -0.57).normalize()]) {
        rc.set(p, dir); rc.far = 50; rc.near = 0;
        const keep = s.material;
        s.material = PT_DOUBLE;
        const hits = [];
        try { s.raycast(rc, hits); } finally { s.material = keep; }
        if (hits.length % 2 === 1) odd++;
      }
      if (odd === 2) return s;
    }
    return null;
  }

  // ---- effects, in each character's theme --------------------------------------
  function fxFor(actor) {
    const ref = actor ? S.engine.themeFor(actor.c).ref : (typeof S.scenario.theme === 'string' ? S.scenario.theme : null);
    const key = typeof ref === 'string' ? ref : '';
    if (!S.fx.has(key)) {
      const v = new Vfx(vp.scene);
      const local = S.scenario.themes && typeof S.scenario.themes === 'object' ? S.scenario.themes[key] : null;
      if (local) v.setTheme(checkTheme(local));
      else if (key && !S.foreignNoted.has(key)) {
        S.foreignNoted.add(key);
        S.engine.logLine('warn', `"${key}" is another scenario's theme: the play test draws the game's own look in its place.`);
      }
      S.fx.set(key, v);
    }
    return S.fx.get(key);
  }
  const teamWord = (actor) => (S.engine.teamMode ? PT_TEAM_WORD[actor?.team] || 'neutral' : actor === S.me ? 'blue' : 'orange');
  function checkedFor(actor) {
    const ref = S.engine.themeFor(actor.c).ref;
    const t = typeof ref === 'string' ? S.scenario.themes?.[ref] : null;
    return t ? checkTheme(t) : null;
  }

  // ---- characters --------------------------------------------------------------
  function figureFor(type, team) {
    const root = new THREE.Group();
    const stats = PT_BOTS[type.replace(/^Corrupted/, '')] || PT_BOTS.Handgun;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: team === 1 ? TH_TEAM_PREVIEW.blue : team === 2 ? TH_TEAM_PREVIEW.orange : TH_TEAM_PREVIEW.neutral, transparent: true, opacity: 0.85, depthWrite: false }));
    ring.position.y = 0.01;
    root.add(ring);
    const stand = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.0, 4, 10), new THREE.MeshStandardMaterial({ color: team === 2 ? 0xc06a3a : 0x3a6ac0, roughness: 0.6 }));
    stand.position.y = (stats.fly || 0) + 0.85;
    root.add(stand);
    const glow = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.05, 4, 10), new THREE.MeshBasicMaterial({ color: 0xff3366, transparent: true, opacity: 0.35, depthTest: false }));
    glow.position.copy(stand.position);
    glow.renderOrder = 20;
    glow.visible = false;
    root.add(glow);
    const model = ENEMY_MODELS[type];
    if (model && vp._loadFigure) {
      vp._loadFigure(model).then((built) => {
        if (!built || !root.parent) return;
        // Ground bots get legs; whatever flies, or has no two legs to find, stays as posed.
        const rig = stats.fly ? null : ptRig(built);
        const gait = rig?.legs ? ptRiggedMesh(rig, built.materials) : null;
        const m = gait ? gait.mesh : new THREE.Mesh(built.geometry, built.materials);
        // Turned so the gun in its pose points where the bot faces.
        m.rotation.y = rig ? -rig.aimYaw : Math.PI;
        root.userData.gait = gait;
        root.userData.modelYaw = m.rotation.y;
        if (stats.fly && built.geometry.boundingBox?.min.y < 0.5) m.position.y = stats.fly;
        root.add(m);
        stand.visible = false;
      });
    }
    root.userData.glow = glow;
    vp.scene.add(root);
    return root;
  }

  function addActor({ name, team, botType = '', npc = false, slot = 0, at = null, hpMul = 1, scoring = false, label = null }) {
    const id = `a${++S.seq}`;
    const c = { id, name, slot, team, botType, npc, scoring };
    const base = botType ? (PT_BOTS[botType.replace(/^Corrupted/, '')] || PT_BOTS.Handgun) : null;
    const corrupt = /^Corrupted/.test(botType);
    const actor = {
      id, c, name, team, npc, human: !botType, botType, stats: base, alive: true, hp: 100, max: 100,
      pos: at ? at.clone() : new THREE.Vector3(), yaw: 0, path: null, pathAt: 0, target: null, seenAt: 0, fireAt: ptRand(0.5, 1.5),
      burst: 0, invulnerableUntil: 0, respawnAt: null, removeAt: 0, root: null, fly: base?.fly || 0, corrupt, hpMul, label,
    };
    if (botType) {
      actor.root = figureFor(botType, team);
      actor.root.position.copy(actor.pos);
    }
    S.actors.set(id, actor);
    S.engine.addCharacter(c);
    resetHealth(actor);
    return actor;
  }
  function resetHealth(a) {
    if (a.human) a.max = 100 * (S.engine.scopeFor(a.c).stats.healthMultiplier || 1);
    else {
      const b = a.stats.hp * (a.corrupt ? 1.4 : 1);
      a.max = Math.max(1, b * a.hpMul * (S.engine.botParam(a.team, 'healthMultiplier') || 1));
    }
    a.hp = a.max;
  }
  function removeActor(a) {
    a.root?.removeFromParent();
    S.actors.delete(a.id);
    S.engine.removeCharacter(a.id);
  }
  const actorOf = (c) => (c ? S.actors.get(c.id) : null);
  const living = () => [...S.actors.values()].filter((a) => a.alive && !a.c.spectating);
  const enemies = (a) => living().filter((b) => b !== a && (!S.engine.teamMode || b.team !== a.team));
  const chest = (a) => a.pos.clone().setY((a.fly || 0) + (a === S.me ? PT_EYE - 0.4 : 1.25));
  const head = (a) => (a === S.me ? vp.camera.position.clone() : a.pos.clone().setY((a.fly || 0) + 1.6));

  function spawnPointFor(a) {
    const zones = S.engine.teamMode ? S.map.spawns[a.team] || [] : [...S.map.spawns[1], ...S.map.spawns[2]];
    if (zones.length) {
      const z = ptPick(zones);
      const c = z.box.getCenter(new THREE.Vector3()); const s = z.box.getSize(new THREE.Vector3());
      const p = new THREE.Vector3(c.x + ptRand(-0.35, 0.35) * s.x, 0, c.z + ptRand(-0.35, 0.35) * s.z);
      if (a !== S.me && S.nav && !S.nav.free(p)) { const i = S.nav.nearest(p, 2); if (i >= 0) return S.nav.world(i); }
      return p;
    }
    if (S.nav) return S.nav.random();
    return new THREE.Vector3(ptRand(-3, 3), 0, ptRand(-3, 3));
  }
  function placeAt(a, p) {
    a.pos.copy(p).setY(0);
    a.path = null;
    a.target = null; a.lastSeen = null; a.hurtBy = null;
    if (a === S.me && vp.preview) { vp.preview.at.set(p.x, 0, p.z); vp.preview.velocity?.set(0, 0, 0); }
    if (a.root) a.root.position.set(p.x, 0, p.z);
  }
  function respawn(a, { event = true } = {}) {
    a.alive = true;
    a.respawnAt = null;
    resetHealth(a);
    a.invulnerableUntil = S.now + (Number(S.engine.rule('RespawnInvulnerabilityTime')) || 0);
    placeAt(a, spawnPointFor(a));
    if (a.root) a.root.visible = true;
    if (a === S.me) { setHeld(S.inv.length ? S.held : -1); S.dead = false; }
    if (event) S.engine.respawned(a.c); else a.c.alive = true;
  }

  // ---- damage and death -----------------------------------------------------------
  function hurt(a, amount, by = null, cause = '', at = null) {
    if (!a?.alive || S.engine.playState !== 'LEVEL' || S.engine.state.ending) return;
    if (S.now < a.invulnerableUntil) return;
    if (by && by !== a && S.engine.teamMode && by.team === a.team && !S.engine.rule('FriendlyFire')) return;
    if (a === S.me && S.shield > 0 && by) {
      const to = by.pos.clone().sub(S.me.pos).setY(0).normalize();
      const face = new THREE.Vector3(-Math.sin(vp.preview?.yaw || 0), 0, -Math.cos(vp.preview?.yaw || 0));
      if (to.dot(face) > 0.5 && S.inv[S.held]?.weapon === 'RiotShield') {
        S.shield -= amount;
        if (S.shield <= 0) { dropHeld(); note('Your shield broke.'); }
        return;
      }
    }
    a.hp -= amount;
    if (a === S.me) { S.hurtFlash = 1; if (at) S.hurtFrom = at.clone(); }
    else if (!a.human && by && by !== a) {
      // Shot: it turns to whoever did it, or goes to look where it came from.
      a.hurtBy = by; a.hurtAt = S.now; a.seenAt = 0;
      if (a.target !== by) { a.lastSeen = by.pos.clone(); a.lastSeenAt = S.now; }
    }
    if (a.hp <= 0) die(a, by, cause);
  }
  function die(a, by = null, cause = '') {
    if (!a.alive) return;
    a.alive = false;
    a.hp = 0;
    dropFlag(a);
    if (a.penalty) a.penalty = null;
    const variant = a.botType ? 'bot' : null;
    const anchors = { chest: chest(a), floor: a.pos.clone().setY(0) };
    fxFor(a).play('player_death', variant, anchors, { team: teamWord(a), shot: by ? a.pos.clone().sub(by.pos).setY(0).normalize() : undefined });
    if (a.root) a.root.visible = false;
    if (by === S.me && a !== S.me) killConfirm();
    S.engine.reportDeath(a.c, by?.c || null, cause);
    if (a.npc) a.removeAt = S.now + 0.6;
    else a.respawnAt = S.engine.canRespawn(a.c) ? S.now + (Number(S.engine.rule('PlayerRespawnTime')) || 3) : null;
    if (a === S.me) { S.dead = true; S.firing = false; setHeld(-2); }
  }
  function killConfirm() {
    const chk = checkedFor(S.me);
    S.kill = { t: 0, colors: chk?.surfaces?.kill_confirm?.colors || [TH_KILL_STOCK] };
  }

  // ---- the gun in hand ----------------------------------------------------------
  const view = new THREE.Group();
  view.renderOrder = 5;
  let viewToken = 0;
  async function setHeld(i) {
    const token = ++viewToken;
    view.clear();
    if (!S) return;
    if (i === -2) return; // dead
    S.held = i;
    const slot = S.inv[i];
    S.reloadUntil = 0;
    S.shield = slot?.weapon === 'RiotShield' ? (Number(S.engine.weaponSetting('RiotShield', 'shieldHealth')) || 200) : 0;
    if (!slot) return;
    const item = PT_ITEM[slot.weapon];
    const model = { handgun: 'Handgun', smg: 'SMG', shotgun: 'Shotgun', sniper: 'Sniper', rpg: 'RPG', minigun: 'Minigun', grenade: 'Grenade', flashbang: 'Flashbang', healthpack: 'Healthpack', shield: 'RiotShield' }[item];
    let parts = [];
    try { parts = await vp.weaponParts(model); } catch { parts = []; }
    if (token !== viewToken || !S) return;
    const g = tsDressParts(parts, item, checkedFor(S.me), { patternCache: S.patternCache });
    // Point the gun the way you look: its prefab's muzzle forward.
    const box = g.userData.box || new THREE.Box3().setFromObject(g);
    const size = box.getSize(new THREE.Vector3());
    g.rotation.y = tsFacingForward(g);
    const want = item === 'shield' ? 0.55 : item === 'minigun' ? 0.75 : 0.42;
    const len = Math.max(size.x, size.z, 0.05);
    g.scale.setScalar(Math.min(1, want / len));
    const hold = new THREE.Group();
    hold.add(g);
    hold.position.set(item === 'shield' ? -0.12 : 0.17, item === 'shield' ? -0.25 : -0.2, item === 'shield' ? -0.5 : -0.42);
    view.add(hold);
    g.updateMatrix();
    hold.updateMatrix();
    S.muzzleLocal = g.userData.muzzle
      ? g.userData.muzzle.clone().applyMatrix4(g.matrix).applyMatrix4(hold.matrix)
      : new THREE.Vector3(hold.position.x, hold.position.y + 0.04, hold.position.z - Math.min(len, want) / 2 - 0.02);
  }
  function stepView(dt) {
    const cam = vp.camera;
    view.position.copy(cam.position);
    view.quaternion.copy(cam.quaternion);
    S.kick = Math.max(0, (S.kick || 0) - dt * 6);
    if (view.children[0]) view.children[0].position.z = (S.inv[S.held]?.weapon === 'RiotShield' ? -0.5 : -0.42) + S.kick * 0.05;
    view.visible = !S.dead && !S.me?.c.spectating;
  }
  const muzzleWorld = () => (S.muzzleLocal ? S.muzzleLocal.clone().applyMatrix4(view.matrixWorld) : vp.camera.position.clone());

  function give(weapon, { from = null } = {}) {
    const ammo = PT_GUNS.has(weapon) ? Number(S.engine.weaponSetting(weapon, 'roundsPerReload')) || 1 : 1;
    const found = S.inv.findIndex((x) => x.weapon === weapon);
    if (found >= 0) { S.inv[found].ammo = ammo; setHeld(found); return; }
    S.inv.push({ weapon, ammo, from });
    setHeld(S.inv.length - 1);
  }
  function dropHeld() {
    if (S.held < 0 || !S.inv[S.held]) return;
    S.inv.splice(S.held, 1);
    setHeld(S.inv.length ? Math.min(S.held, S.inv.length - 1) : -1);
  }
  function startLoadout() {
    S.inv = [];
    const src = S.engine.rule('WeaponSource');
    const list = Array.isArray(src) ? src : typeof src === 'string' ? src.split(',').map((x) => x.trim()) : ['Spawners'];
    if (list.includes('Holsters')) {
      const h = S.engine.scopeFor(S.me.c).holsters || {};
      const given = PT_HOLSTER_ORDER.map((k) => h[k]).filter((w) => typeof w === 'string' && w && w !== 'None');
      for (const w of (given.length ? given : ['Handgun', 'SMG'])) if (!S.inv.some((x) => x.weapon === w)) S.inv.push({ weapon: w, ammo: Number(S.engine.weaponSetting(w, 'roundsPerReload')) || 1, holster: true });
    }
    if (!S.inv.length && !S.map.pickups.length) {
      S.inv.push({ weapon: 'Handgun', ammo: 6, standIn: true });
      if (!S.gaveHandgun) { S.gaveHandgun = true; note('The map has no weapon spawners and the rules no holsters: the play test hands you a handgun to test with.'); }
    }
    setHeld(S.inv.length ? 0 : -1);
  }

  // ---- shooting ---------------------------------------------------------------------
  function shotDamage(a, weapon) {
    const base = a.human ? Number(S.engine.weaponSetting(weapon, 'damagePerHit')) || 10 : a.stats.dmg * (a.corrupt ? 1.25 : 1);
    const mul = a.human ? (S.engine.scopeFor(a.c).stats.damageMultiplier || 1) : (S.engine.botParam(a.team, 'damageMultiplier') || 1);
    return base * mul * ((Number(S.engine.rule('DamageModifier')) || 100) / 100);
  }
  /** One bullet from `a`: hit test, damage, and the shot's effects in a's theme. */
  function bullet(a, from, dir, weapon, variant, { muzzle = from, dmg }) {
    const hitW = castWorld(from, dir);
    let bestT = hitW ? hitW.t : PT_RANGE; let victim = null;
    for (const b of living()) {
      if (b === a) continue;
      const y0 = b.fly ? b.fly + 0.2 : 0; const y1 = (b.fly || 0) + (b === S.me ? PT_EYE + 0.1 : 1.85);
      const t = ptRayCylinder(from, dir, b.pos.x, b.pos.z, b.fly ? 0.45 : 0.32, y0, y1);
      if (t < bestT) { bestT = t; victim = b; }
    }
    const end = from.clone().addScaledVector(dir, bestT);
    const fx = fxFor(a);
    fx.play('bullet_tracer', variant, { muzzle, hit: end }, { shot: dir, team: teamWord(a) });
    if (victim) {
      const headHit = end.y > (victim.fly || 0) + (victim === S.me ? PT_EYE - 0.15 : 1.55);
      fx.play('body_hit', headHit ? 'head' : null, { hit: end }, { shot: dir, normal: dir.clone().negate(), team: teamWord(victim) });
      hurt(victim, dmg, a, weapon, from);
      if (a === S.me) S.hitMark = 0.15;
    } else if (hitW) {
      fx.play('bullet_impact', ptSurfaceOf(hitW.mesh?.userData.def), { hit: end }, { shot: dir, normal: hitW.normal, team: teamWord(a) });
      if (hitW.mesh) damageObject(hitW.mesh, dmg, a);
    }
  }
  function fireMine() {
    const slot = S.inv[S.held];
    if (!slot || S.dead || S.me.c.spectating) return;
    if (S.me.penalty) { note('Inside a game object: you cannot shoot until you are out and the penalty is over.'); return; }
    if (S.engine.playState !== 'LEVEL' && S.engine.playState !== 'LOBBY') return;
    const w = slot.weapon;
    if (S.now < S.nextShot || S.now < S.reloadUntil) return;
    const cam = vp.camera;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
    const from = cam.position.clone();
    if (PT_GUNS.has(w)) {
      const infinite = S.engine.weaponSetting(w, 'infiniteAmmo') || S.engine.scopeFor(S.me.c).stats.infiniteAmmo;
      if (slot.ammo <= 0 && !infinite) { reload(); return; }
      if (!infinite) slot.ammo--;
      S.nextShot = S.now + Math.max(0.12, Number(S.engine.weaponSetting(w, 'secondsBetweenShots')) || 0);
      S.kick = 1;
      const item = PT_ITEM[w];
      const muzzle = muzzleWorld();
      fxFor(S.me).play('muzzle_flash', item, { muzzle }, { shot: dir, team: teamWord(S.me) });
      if (w === 'RPG') { launchRocket(S.me, muzzle, dir); }
      else {
        const pellets = w === 'Shotgun' ? 8 : 1;
        for (let i = 0; i < pellets; i++) {
          const d = pellets > 1 ? dir.clone().add(new THREE.Vector3(ptRand(-0.05, 0.05), ptRand(-0.05, 0.05), ptRand(-0.05, 0.05))).normalize() : dir;
          bullet(S.me, from, d, w, item === 'minigun' ? 'minigun' : item, { muzzle, dmg: shotDamage(S.me, w) });
        }
      }
      if (slot.ammo <= 0 && !infinite) setTimeout(() => S && reload(), 250);
      return;
    }
    if (w === 'Grenade' || w === 'Flashbang') {
      throwGear(S.me, w, from, dir);
      dropHeld();
      S.nextShot = S.now + 0.5;
      return;
    }
    if (w === 'Healthpack') {
      const r = Number(S.engine.weaponSetting('Healthpack', 'healRadius')) || 4;
      const per = Number(S.engine.weaponSetting('Healthpack', 'healPerSecond')) || 25;
      S.heals.push({ at: S.me.pos.clone(), r, per, until: S.now + 6, team: S.me.team, mesh: healMarker(S.me.pos, r) });
      note(`Health pack down: ${per} health a second within ${r} m for 6 s (the duration is a stand-in).`);
      dropHeld();
      S.nextShot = S.now + 0.5;
    }
  }
  function reload() {
    const slot = S.inv[S.held];
    if (!slot || !PT_GUNS.has(slot.weapon) || S.now < S.reloadUntil) return;
    const full = Number(S.engine.weaponSetting(slot.weapon, 'roundsPerReload')) || 1;
    if (slot.ammo >= full) return;
    S.reloadUntil = S.now + PT_RELOAD;
    S.reloading = slot;
  }

  // ---- rockets, grenades, health packs -----------------------------------------------
  const rocketGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.5, 10).rotateX(Math.PI / 2);
  const rocketMat = new THREE.MeshStandardMaterial({ color: 0x5a6a50, metalness: 0.3, roughness: 0.6 });
  function launchRocket(a, from, dir) {
    const mesh = new THREE.Mesh(rocketGeo, rocketMat);
    mesh.position.copy(from);
    mesh.lookAt(from.clone().add(dir));
    vp.scene.add(mesh);
    const speed = TH_EFFECTS.rocket_trail.referenceSpeed || 8;
    const fx = fxFor(a);
    const trail = fx.play('rocket_trail', null, { rocket: from.clone() }, { follow: mesh, shot: dir.clone().negate() });
    S.rockets.push({ a, mesh, dir: dir.clone(), speed, t: 0, trail, ignited: false, fx });
  }
  function stepRockets(dt) {
    for (const r of S.rockets.slice()) {
      r.t += dt;
      if (!r.ignited && r.t >= (TH_EFFECTS.rocket_ignition.delayAfterLaunch ?? 0.7)) { r.ignited = true; r.fx.play('rocket_ignition', null, { rocket: r.mesh.position.clone() }, { follow: r.mesh, shot: r.dir.clone().negate() }); }
      const step = r.speed * dt;
      const hit = castWorld(r.mesh.position, r.dir, step + 0.1);
      let boom = hit ? hit.point : null;
      for (const b of living()) {
        if (b === r.a) continue;
        if (b.pos.clone().setY(r.mesh.position.y).distanceTo(r.mesh.position) < 0.5 && r.mesh.position.y < (b.fly || 0) + 2) boom = r.mesh.position.clone();
      }
      if (!boom && r.t > 30) boom = r.mesh.position.clone();
      if (boom) {
        r.trail?.stop();
        r.mesh.removeFromParent();
        S.rockets.splice(S.rockets.indexOf(r), 1);
        explode(r.a, boom, 3, r.a.human ? shotDamage(r.a, 'RPG') : r.a.stats.dmg, 'rocket');
      } else r.mesh.position.addScaledVector(r.dir, step);
    }
  }
  const gearGeo = new THREE.SphereGeometry(0.06, 10, 8);
  function throwGear(a, w, from, dir) {
    const mesh = new THREE.Mesh(gearGeo, new THREE.MeshStandardMaterial({ color: w === 'Grenade' ? 0xa8bc3a : 0x4a84d0 }));
    mesh.position.copy(from);
    vp.scene.add(mesh);
    S.thrown.push({ a, w, mesh, v: dir.clone().multiplyScalar(9).add(new THREE.Vector3(0, 2.5, 0)), t: 0 });
  }
  function stepThrown(dt) {
    for (const g of S.thrown.slice()) {
      g.t += dt;
      g.v.y -= 9.81 * dt;
      const next = g.mesh.position.clone().addScaledVector(g.v, dt);
      if (next.y < 0.06) { next.y = 0.06; g.v.y *= -0.35; g.v.x *= 0.6; g.v.z *= 0.6; }
      const d = next.clone().sub(g.mesh.position);
      const len = d.length();
      if (len > 1e-4) {
        const hit = castWorld(g.mesh.position, d.clone().divideScalar(len), len);
        if (hit && hit.mesh) { g.v.reflect(hit.normal).multiplyScalar(0.4); next.copy(hit.point).addScaledVector(hit.normal, 0.07); }
      }
      g.mesh.position.copy(next);
      if (g.t >= 2.5) {
        g.mesh.removeFromParent();
        S.thrown.splice(S.thrown.indexOf(g), 1);
        if (g.w === 'Grenade') explode(g.a, g.mesh.position.clone(), Number(S.engine.weaponSetting('Grenade', 'blastRadius')) || 3, Number(S.engine.weaponSetting('Grenade', 'blastDamage')) || 100, 'grenade');
        else flash(g.a, g.mesh.position.clone(), Number(S.engine.weaponSetting('Flashbang', 'blastRadius')) || 10);
      }
    }
  }
  function explode(a, at, radius, damage, variant) {
    fxFor(a).play('explosion', variant, { center: at.clone(), floor: at.clone().setY(0) }, { radius, team: 'neutral' });
    const mods = (Number(S.engine.rule('DamageModifier')) || 100) / 100;
    for (const b of living()) {
      const d = chest(b).distanceTo(at);
      if (d > radius) continue;
      hurt(b, damage * (1 - d / radius) * (variant === 'barrel' ? 1 : mods), a, variant, at);
    }
    for (const c of S.map.crates) if (!c.broken && c.mesh.getWorldPosition(new THREE.Vector3()).distanceTo(at) < radius) damageObject(c.mesh, damage, a);
    for (const b of S.map.barrels) if (!b.broken && b.mesh.getWorldPosition(new THREE.Vector3()).distanceTo(at) < radius * 0.8) damageObject(b.mesh, PT_BARREL.hp, a);
  }
  function flash(a, at, radius) {
    fxFor(a).play('explosion', 'flashbang', { center: at.clone(), floor: at.clone().setY(0) }, { radius: Math.min(radius, 6), team: 'neutral' });
    if (S.me.alive && vp.camera.position.distanceTo(at) < radius && clearLine(vp.camera.position, at)) S.flashed = 1;
    for (const b of living()) if (b !== S.me && b.pos.distanceTo(at) < radius) b.fireAt = S.now + 3;
  }
  function healMarker(at, r) {
    const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.05, r, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5fbf7a, transparent: true, opacity: 0.5, depthWrite: false }));
    m.position.set(at.x, 0.015, at.z);
    vp.scene.add(m);
    return m;
  }

  // ---- crates and barrels ----------------------------------------------------------
  function damageObject(mesh, dmg, by) {
    const crate = S.map.crates.find((c) => c.mesh === mesh);
    if (crate && !crate.broken) {
      crate.hp -= dmg;
      if (crate.hp <= 0) breakCrate(crate, by);
      return;
    }
    const barrel = S.map.barrels.find((b) => b.mesh === mesh);
    if (barrel && !barrel.broken) {
      barrel.hp -= dmg;
      if (barrel.hp <= 0) {
        barrel.broken = true;
        mesh.visible = false;
        mesh.userData.ptBroken = true;
        S.nav?.release(mesh);
        explode(by, mesh.getWorldPosition(new THREE.Vector3()).setY(0.5), PT_BARREL.radius, PT_BARREL.damage, 'barrel');
        barrel.backAt = S.now + 10;
      }
    }
  }
  function breakCrate(crate, by) {
    crate.broken = true;
    crate.mesh.visible = false;
    crate.mesh.userData.ptBroken = true;
    S.nav?.release(crate.mesh);
    fxFor(by).play('bullet_impact', 'wood', { hit: crate.mesh.getWorldPosition(new THREE.Vector3()).setY(0.5) }, { shot: new THREE.Vector3(0, 1, 0), normal: new THREE.Vector3(0, 1, 0), team: teamWord(by) });
    if (S.engine.playState === 'LEVEL' && !S.engine.state.ending) S.engine.raise('ObjectDestroyed', by ? { player: by.c } : {}, { objectType: 'crate', label: crate.label || '' });
    else crate.backAt = S.now + 5;
  }
  function mendObjects({ all = false } = {}) {
    for (const c of S.map.crates) {
      if (c.broken && (all || (c.backAt && S.now >= c.backAt))) { c.broken = false; c.mesh.visible = true; delete c.mesh.userData.ptBroken; S.nav?.claim(c.mesh); c.hp = c.max = PT_CRATE_HP; c.backAt = 0; }
      else if (all) { c.hp = c.max = PT_CRATE_HP; }
    }
    for (const b of S.map.barrels) {
      if (b.broken && (all || (b.backAt && S.now >= b.backAt))) { b.broken = false; b.mesh.visible = true; delete b.mesh.userData.ptBroken; S.nav?.claim(b.mesh); b.hp = PT_BARREL.hp; }
    }
  }

  // ---- pickups ------------------------------------------------------------------------
  function respawnTime(w) {
    if (S.engine.rule('EnableWeaponRespawnTimePerWeaponType')) {
      const key = w === 'RiotShield' ? 'WeaponRespawnTimeRiotshield' : `WeaponRespawnTime${w}`;
      return Number(S.engine.rule(key)) || 5;
    }
    return Number(S.engine.rule('WeaponRespawnTime')) || 5;
  }
  function stepPickups() {
    for (const p of S.map.pickups) {
      if (!p.weapon && S.now >= p.readyAt) {
        p.weapon = ptPick(p.list);
        if (p.child) p.child.visible = true;
      }
    }
  }
  function nearestPickup() {
    let best = null; let bd = 1.3;
    for (const p of S.map.pickups) {
      if (!p.weapon) continue;
      const d = p.at.distanceTo(S.me.pos);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  function grab() {
    if (S.dead || S.me.c.spectating) return;
    if (S.me.penalty) { note('Inside a game object: you cannot grab until the penalty is over.'); return; }
    const m = S.map.mounts.find((x) => x.at.distanceTo(S.me.pos) < 1.4);
    if (m && !S.inv.some((x) => x.weapon === 'MinigunMounted')) { give('MinigunMounted', { from: m }); raiseGrab('MinigunMounted'); return; }
    const p = nearestPickup();
    if (!p) { note('Nothing to grab here. Walk up to a weapon spawner.'); return; }
    const w = p.weapon;
    p.weapon = null;
    p.readyAt = S.now + respawnTime(w);
    if (p.child) p.child.visible = false;
    give(w);
    raiseGrab(w);
  }
  function raiseGrab(w) {
    if (S.engine.playState === 'LEVEL') S.engine.raise('WeaponGrabbed', { player: S.me.c }, { weapon: w === 'MinigunMounted' ? 'Minigun' : w });
  }

  // ---- damage boxes, penalties, health packs -------------------------------------------
  function stepZonesOfHarm(dt) {
    const me = S.me;
    const level = S.engine.playState === 'LEVEL' && !S.engine.state.ending;
    // Damage boxes: the person inside them, and whether the warning sound plays.
    S.soundNear = null;
    for (const d of S.map.damage) {
      const local = d.mesh.worldToLocal(me.pos.clone().setY(0.9));
      const sound = S.engine.soundFor(d.label, d.fileSound);
      if (d.box.distanceToPoint(me.pos) < 2.5 && sound) S.soundNear = d.label || 'a damage box';
      if (!d.local.containsPoint(local)) continue;
      if (d.team && d.team === me.team && S.engine.teamMode) continue;
      if (level && me.alive) hurt(me, PT_DAMAGE_BOX_DPS * ((Number(S.engine.rule('DamageBoxDamageModifier')) || 100) / 100) * dt, null, 'damageBox');
    }
    // The penalty: head or chest inside a solid.
    if (S.penaltyCheck > 0) S.penaltyCheck -= dt;
    else if (me.alive && !me.c.spectating && !vp.preview?.fly) {
      S.penaltyCheck = 0.1;
      const headP = vp.camera.position.clone();
      const inside = insideSolid(headP) || insideSolid(headP.clone().setY(headP.y - 0.45));
      const timeout = Number(S.engine.rule('BarrierPenaltyTime')) || 0;
      if (inside) {
        if (!me.penalty) {
          me.penalty = { since: S.now, out: 0, raised: level };
          dropFlag(me);
          if (level) S.engine.raise('PenaltyStarted', { player: me.c }, { penalty: 'insideObject', penaltyTime: timeout });
        }
        me.penalty.out = 0;
      } else if (me.penalty) {
        me.penalty.out ||= S.now;
        if (S.now - me.penalty.out >= timeout) {
          if (me.penalty.raised && level) S.engine.raise('PenaltyEnded', { player: me.c }, { penalty: 'insideObject', penaltyTime: timeout });
          me.penalty = null;
        }
      }
    }
    // Health packs on the floor.
    for (const h of S.heals.slice()) {
      if (S.now > h.until) { h.mesh.removeFromParent(); S.heals.splice(S.heals.indexOf(h), 1); continue; }
      for (const a of living()) if ((!S.engine.teamMode || a.team === h.team) && a.pos.distanceTo(h.at) <= h.r) a.hp = Math.min(a.max, a.hp + h.per * dt);
    }
  }

  // ---- objectives --------------------------------------------------------------------------
  function dropFlag(a) {
    for (const f of Object.values(S.map.flags)) {
      if (f.carrier !== a) continue;
      f.carrier = null;
      f.at = a.pos.clone().setY(0);
      f.droppedAt = S.now;
    }
  }
  function stepObjectives(dt) {
    const mode = S.engine.mode;
    const level = S.engine.playState === 'LEVEL' && !S.engine.state.ending;
    if (mode === 'CaptureTheFlag') {
      for (const f of Object.values(S.map.flags)) {
        if (!f.marker) {
          f.marker = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 4), new THREE.MeshBasicMaterial({ color: f.team === 1 ? TH_TEAM_PREVIEW.blue : TH_TEAM_PREVIEW.orange }));
          vp.scene.add(f.marker);
        }
        const where = f.carrier ? f.carrier.pos.clone().setY((f.carrier.fly || 0) + 2.1) : (f.at || f.home).clone().setY(1.4 + Math.sin(S.now * 2) * 0.05);
        f.marker.position.copy(where);
        f.marker.rotation.y += dt;
        f.marker.visible = !f.gone;
        if (!level) { f.carrier = null; f.at = null; continue; }
        // Flags that do not come back (FlagRespawn off): a captured one is gone for the match.
        if (f.gone) continue;
        if (f.at && S.now - f.droppedAt > PT_FLAG_RETURN) f.at = null;
        if (f.carrier) {
          const home = S.map.flags[f.carrier.team];
          const ownHome = home && !home.carrier && !home.at;
          if (home && ownHome && f.carrier.pos.distanceTo(home.home) < 1.2) {
            const c = f.carrier;
            f.carrier = null; f.at = null;
            if (S.engine.rule('FlagRespawn') === false) f.gone = true;
            S.engine.raise('ObjectiveTaken', { player: c.c });
            S.engine.objective(c.c, c.team, 1, 'flag');
            if (c === S.me) note(f.gone ? 'Flag captured. It does not come back this match.' : 'Flag captured.');
            if (f.gone && Object.values(S.map.flags).every((x) => x.gone)) S.engine.allFlagsCaptured();
          }
          continue;
        }
        const spot = f.at || f.home;
        for (const a of living()) {
          if (a.npc || a.pos.distanceTo(spot) > 1.0 || a.penalty) continue;
          if (a.team === f.team) { if (f.at) { f.at = null; } continue; }
          f.carrier = a;
          S.engine.raise('FlagGrabbed', { player: a.c });
          if (a === S.me) note('You have the flag: take it to your own flag\'s base.');
          break;
        }
      }
    }
    if (mode === 'Domination') {
      for (const z of S.map.zones) {
        if (!level) { z.owner = 0; z.progress = 0; continue; }
        const inside = living().filter((a) => !a.npc && a.pos.distanceTo(z.at) <= z.r);
        const teams = new Set(inside.map((a) => a.team));
        if (teams.size === 1) {
          const t = [...teams][0];
          if (t !== z.owner) {
            if (z.by !== t) { z.by = t; z.progress = 0; }
            z.progress += dt;
            if (z.progress >= PT_CAPTURE_TIME) {
              z.owner = t; z.progress = 0; z.last = inside[0];
              S.engine.raise('ObjectiveTaken', { player: inside[0].c });
              S.engine.logLine('state', `Point ${z.letter} taken by team ${t}.`);
            }
          }
        } else if (!teams.size) { z.progress = Math.max(0, z.progress - dt); }
        if (z.owner) {
          z.tick += dt;
          if (z.tick >= 1) {
            z.tick -= 1;
            const last = z.last && z.last.team === z.owner ? z.last : null;
            S.engine.raise('ObjectiveHeld', last ? { player: last.c } : {});
            S.engine.objective(last?.c || null, z.owner, 1, 'zone');
          }
        }
      }
    }
  }

  // ---- bots ---------------------------------------------------------------------------------
  function botAccuracy(a) {
    const base = PT_DIFFICULTY[S.engine.rule('BotDifficulty')] ?? PT_DIFFICULTY.Normal;
    return base * (S.engine.botParam(a.team, 'accuracyMultiplier') || 1);
  }
  // How a bot turns and looks: it sees ahead of it, anyone close, and whoever
  // just shot it; it turns to face someone before it fires, and fires only
  // along a clear line. It runs to get somewhere and walks while it fights.
  function turnTo(a, want, dt) {
    let d = want - a.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const stepBy = Math.max(-PT_TURN * dt, Math.min(PT_TURN * dt, d));
    a.yaw += stepBy;
    return Math.abs(d - stepBy);
  }
  function stepBot(a, dt) {
    if (!a.alive) return;
    const was = a.pos.clone();
    const level = S.engine.playState === 'LEVEL' && !S.engine.state.ending;
    if (level) {
      if (S.now >= a.seenAt) {
        a.seenAt = S.now + 0.25;
        const fwd = new THREE.Vector3(Math.sin(a.yaw), 0, Math.cos(a.yaw));
        let best = null; let bd = PT_SIGHT;
        for (const b of enemies(a)) {
          const to = b.pos.clone().sub(a.pos).setY(0);
          const d = to.length();
          if (d >= bd) continue;
          const noticed = b === a.target || d < PT_NOTICE || (b === a.hurtBy && S.now - a.hurtAt < 3) || to.divideScalar(d || 1).dot(fwd) > PT_FOV;
          if (noticed && clearLine(head(a), chest(b))) { bd = d; best = b; }
        }
        if (best && best !== a.target) a.fireAt = Math.max(a.fireAt, S.now + ptRand(PT_REACT[0], PT_REACT[1]));
        if (!best && a.target?.alive) { a.lastSeen = a.target.pos.clone(); a.lastSeenAt = S.now; }
        a.target = best;
        if (!best) a.goal = a.lastSeen && S.now - a.lastSeenAt < 6 && a.lastSeen.distanceTo(a.pos) > 1 ? a.lastSeen : goalFor(a);
      }
      const t = a.target && a.target.alive ? a.target : null;
      if (t) {
        const to = t.pos.clone().sub(a.pos);
        const off = turnTo(a, Math.atan2(to.x, to.z), dt);
        if (off < 0.2 && S.now >= a.fireAt) botFire(a, t);
        // Close the distance at a walk when it is out of reach.
        if ((S.nav || a.fly) && to.length() > (a.stats.reach || 18)) moveAlong(a, t.pos, dt, PT_WALK);
      } else if (a.goal) moveAlong(a, a.goal, dt, a.goal.distanceTo(a.pos) > 5 ? PT_RUN : PT_WALK);
      keepApart(a);
    }
    if (a.root) {
      a.root.position.set(a.pos.x, 0, a.pos.z);
      a.root.rotation.y = a.yaw;
      a.root.userData.glow.visible = glowing(a);
      const gait = a.root.userData.gait;
      if (gait) {
        const step = a.pos.clone().sub(was).setY(0);
        let moved = step.length();
        if (moved > 1) moved = 0; // put somewhere, not walked there
        ptStride(gait, moved, moved > 1e-5 ? step.divideScalar(moved) : step, a.yaw + (a.root.userData.modelYaw || 0), dt);
      }
    }
  }
  /** Bots do not stand inside each other or inside you. */
  function keepApart(a) {
    for (const b of S.actors.values()) {
      if (b === a || !b.alive || !!b.fly !== !!a.fly) continue;
      const dx = a.pos.x - b.pos.x; const dz = a.pos.z - b.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 1e-4 || d >= PT_BODY_GAP) continue;
      const np = a.pos.clone().add(new THREE.Vector3(dx / d, 0, dz / d).multiplyScalar((PT_BODY_GAP - d) / 2));
      if (a.fly || !S.nav || S.nav.free(np)) a.pos.copy(np);
    }
  }
  function goalFor(a) {
    if (S.engine.mode === 'CaptureTheFlag' && !a.npc) {
      const theirs = S.map.flags[a.team === 1 ? 2 : 1];
      const mine = S.map.flags[a.team];
      for (const f of Object.values(S.map.flags)) if (f.carrier === a && mine) return mine.home;
      if (theirs && !theirs.gone) return theirs.carrier ? theirs.carrier.pos : theirs.at || theirs.home;
    }
    if (S.engine.mode === 'Domination' && !a.npc && S.map.zones.length) {
      const open = S.map.zones.filter((z) => z.owner !== a.team);
      return ptPick(open.length ? open : S.map.zones).at;
    }
    const foes = enemies(a);
    if (foes.length) return foes.sort((p, q) => p.pos.distanceTo(a.pos) - q.pos.distanceTo(a.pos))[0].pos.clone();
    return null;
  }
  function moveAlong(a, goal, dt, pace = 1) {
    const speed = a.stats.speed * pace;
    if (a.fly) {
      // Straight at it, round anything in the way at its height.
      const d = goal.clone().sub(a.pos).setY(0);
      if (d.length() <= 2) return;
      d.normalize();
      const y = a.fly + 0.3;
      for (const turn of [0, 0.6, -0.6, 1.3, -1.3]) {
        const dir = d.clone().applyAxisAngle(PT_UP, turn);
        const p0 = a.pos.clone().setY(y);
        if (!clearLine(p0, p0.clone().addScaledVector(dir, 0.9))) continue;
        a.pos.addScaledVector(dir, speed * dt);
        if (!a.target) turnTo(a, Math.atan2(dir.x, dir.z), dt);
        return;
      }
      return;
    }
    if (!S.nav) return; // no bot grid: it stands where it is
    // A route is asked for again every 2 s, when the goal has moved, or when it
    // ran out -- but no sooner than a moment after the last ask, and only a few
    // bots ask in any one tick. An empty answer (nowhere to go, or already
    // there) used to be asked again on the very next frame, and a search that
    // finds nothing is the most expensive kind.
    const since = S.now - a.pathAt;
    const due = !a.path
      || (!a.path.length ? since > 1 : since > 2 || (since > 0.3 && a.pathGoal && a.pathGoal.distanceTo(goal) > 1.5));
    if (due && S.pathBudget > 0) {
      S.pathBudget--;
      a.path = S.nav.path(a.pos, goal) || [];
      // Spread out, so bots that started together do not all ask together.
      a.pathAt = S.now + ptRand(-0.2, 0.2);
      a.pathGoal = goal.clone();
      while (a.path.length > 1 && S.nav.lineFree(a.pos, a.path[1], 0.15)) a.path.shift();
    }
    if (!a.path) return;
    const next = a.path[0];
    if (!next) return;
    const d = next.clone().sub(a.pos).setY(0);
    const len = d.length();
    if (len < 0.2) { a.path.shift(); return; }
    d.divideScalar(len);
    const np = a.pos.clone().addScaledVector(d, Math.min(len, speed * dt));
    // Never into a wall; one already in a wall (dropped there) may walk out.
    if (!S.nav.free(np) && S.nav.free(a.pos)) { a.path = null; return; }
    a.pos.copy(np);
    if (!a.target) turnTo(a, Math.atan2(d.x, d.z), dt);
  }
  function botFire(a, t) {
    const st = a.stats;
    const eye = head(a);
    if (!clearLine(eye, chest(t))) { a.target = null; a.seenAt = S.now; return; }
    const fr = S.engine.botParam(a.team, 'fireRateMultiplier') || 1;
    if (st.burst) {
      a.burst = (a.burst || 0) + 1;
      a.fireAt = S.now + (a.burst >= st.burst ? (a.burst = 0, st.rest) : st.every) / fr;
    } else a.fireAt = S.now + st.every / fr;
    // The gun is a little ahead of the eye; the shot is tested from the eye, so
    // a gun poking through a wall never shoots from the far side of it.
    let from = eye.clone().add(new THREE.Vector3(Math.sin(a.yaw), -0.25, Math.cos(a.yaw)).multiplyScalar(0.4));
    if (!clearLine(eye, from)) from = eye.clone();
    const aim = chest(t);
    const d = aim.clone().sub(eye);
    const dist = d.length();
    const p = Math.max(0.05, botAccuracy(a) * Math.min(1, Math.max(0.25, 1.4 - dist / 25)));
    fxFor(a).play('muzzle_flash', st.gun, { muzzle: from }, { shot: d.clone().normalize(), team: teamWord(a) });
    if (st.rocket) { launchRocket(a, from, d.clone().add(new THREE.Vector3(ptRand(-1, 1), ptRand(-0.5, 0.5), ptRand(-1, 1)).multiplyScalar(1 - p)).normalize()); return; }
    const pellets = st.pellets || 1;
    for (let i = 0; i < pellets; i++) {
      const miss = Math.random() > p;
      const spread = miss ? 0.06 + Math.random() * 0.08 : 0.005;
      const dir = d.clone().normalize().add(new THREE.Vector3(ptRand(-1, 1), ptRand(-1, 1), ptRand(-1, 1)).multiplyScalar(spread)).normalize();
      bullet(a, eye, dir, st.gun, st.gun === 'minigun' ? 'minigun' : st.gun, { muzzle: from, dmg: shotDamage(a) });
    }
  }
  function glowing(a) {
    for (const r of S.engine.xray) {
      const v = r.viewer;
      const sees = v.viewer === 'everyone' || (v.viewer && v.viewer.id === S.me.id) || (v.team !== undefined && v.team === S.me.team);
      if (!sees) continue;
      const g = r.glow || {};
      if (g.all || (g.list && g.list.some((c) => c.id === a.id)) || (g.team !== undefined && g.team === a.team)) return true;
    }
    return false;
  }
  function spawnNpc({ team, type, at, hpMul = 1, scoring = false }) {
    const fly = (PT_BOTS[type.replace(/^Corrupted/, '')] || PT_BOTS.Handgun).fly;
    let p = at.clone().setY(0);
    if (!fly) {
      if (!S.nav) return null;
      const i = S.nav.nearest(p, 2);
      if (i < 0) return null;
      p = S.nav.world(i);
    }
    S.npcSeq = (S.npcSeq || 0) + 1;
    const a = addActor({ name: `${type} ${S.npcSeq}`, team, botType: type, npc: true, at: p, hpMul, scoring });
    a.yaw = Math.random() * Math.PI * 2;
    return a;
  }
  function ring(centre, radius, minRadius) {
    const r = minRadius + Math.random() * Math.max(0, radius - minRadius);
    const t = Math.random() * Math.PI * 2;
    return centre.clone().add(new THREE.Vector3(Math.cos(t) * r, 0, Math.sin(t) * r));
  }

  // ---- what the engine asks of the world --------------------------------------------------
  function world() {
    return {
      requestStart: () => countdown(),
      addBot: (team) => {
        const slots = [...S.actors.values()].filter((a) => !a.npc).length;
        if (slots >= PT_MAX_SLOTS) return { ok: false, why: 'all 10 slots are taken' };
        addLobbyBot(team || 1);
        return true;
      },
      removeBot: (team) => {
        const b = [...S.actors.values()].find((a) => !a.npc && a.botType && (!team || a.team === team));
        if (!b) return { ok: false, why: 'no lobby bot on that team' };
        removeActor(b);
        return true;
      },
      spawnBot: ({ team, type, count, healthMultiplier, scoring, position, label, radius, minRadius, at }) => {
        let centres;
        if (position === 'label') centres = vp.objects.filter((m) => m.userData.props?.label === label).map((m) => m.getWorldPosition(new THREE.Vector3()));
        else if (position === 'random') centres = null;
        else if (at) { const a = actorOf(at); centres = a ? [a.pos.clone()] : []; }
        else centres = S.engine.mode === 'Survival' && S.map.pads.length ? S.map.pads.map((p) => p.at) : (S.map.spawns[team] || []).map((z) => z.box.getCenter(new THREE.Vector3()));
        let n = 0;
        for (let i = 0; i < count; i++) {
          let placed = null;
          for (let tries = 0; tries < 8 && !placed; tries++) {
            const c = centres === null ? (S.nav ? S.nav.random() : null) : centres.length ? ptPick(centres) : null;
            if (!c) break;
            placed = spawnNpc({ team, type, at: centres === null ? c : ring(c, radius, minRadius), hpMul: healthMultiplier, scoring });
          }
          if (placed) n++;
        }
        if (!n && !S.nav) S.engine.logLine('warn', 'The map has no bot grid, so the game finds no floor for a ground bot. Paint one in the Map tab.');
        return n;
      },
      spawnWaveBot: ({ type, plan }) => {
        const pad = S.map.pads.length ? ptPick(S.map.pads) : null;
        const at = pad ? pad.at : (S.nav ? S.nav.random() : null);
        if (!at) return false;
        let a = spawnNpc({ team: 2, type, at, hpMul: plan?.healthMultiplier || 1 });
        if (!a && !S.nav) {
          // No bot grid: the wave still comes, standing on its pads, so the rest of the scenario can be tried.
          if (!S.padNote) { S.padNote = true; S.engine.logLine('warn', 'No bot grid: wave bots stand on their pads instead of walking.'); }
          a = addActor({ name: type, team: 2, botType: type, npc: true, at, hpMul: plan?.healthMultiplier || 1 });
        }
        return !!a;
      },
      spawnerCount: () => Math.max(1, S.map.pads.length),
      removeNpc: (c) => { const a = actorOf(c); if (a) { a.root?.removeFromParent(); S.actors.delete(a.id); } },
      botsChanged: () => {},
      resetLives: () => {},
      setMapObject: ({ label, health, sound }) => {
        let n = 0;
        if (health !== undefined) {
          for (const c of S.map.crates) {
            if (label !== undefined && c.label !== label) continue;
            n++;
            if (c.broken) continue;
            const share = c.hp / c.max;
            c.max = health; c.hp = Math.max(1, share * health);
          }
        }
        if (sound !== undefined) n += S.map.damage.filter((d) => label === undefined || d.label === label).length;
        return n ? true : { ok: false, why: label !== undefined ? `no object labelled "${label}" has the setting` : 'no object on the map has the setting' };
      },
      setMapVisible: (list, visible) => {
        if (list && !list.some((c) => c.id === S.me.id)) return true;
        S.mapHidden = !visible;
        for (const m of S.map.solids) if (!m.userData.ptBroken) m.visible = visible;
        return true;
      },
      setSpectating: (list, on) => {
        if (list.some((c) => c.id === S.me.id)) { vp.setPreviewFly?.(on); note(on ? 'You are spectating.' : 'Back in the match.'); }
        return true;
      },
      setXRay: () => true,
      setColor: (list, color) => { if (list.some((c) => c.id === S.me.id)) S.myColor = color === 'default' ? null : color; return true; },
      setName: () => true,
      heal: (c, a) => { const x = actorOf(c); if (x?.alive) x.hp = Math.min(x.max, x.hp + x.max * (a.percent ?? 100) / 100); return true; },
      damage: (c, a) => { const x = actorOf(c); if (x?.alive && S.now >= x.invulnerableUntil) { x.hp -= x.max * (a.percent ?? 100) / 100; if (x.hp <= 0) die(x, null, a.cause || ''); } return true; },
      setHealth: (c, a) => { const x = actorOf(c); if (x?.alive) x.hp = Math.max(1, x.max * (a.percent ?? 100) / 100); return true; },
      kill: (c, a) => {
        const x = actorOf(c);
        if (!x?.alive) return { ok: false, why: 'already dead' };
        if (S.now < x.invulnerableUntil) return { note: 'swallowed by respawn invulnerability' };
        die(x, null, a.cause || '');
        return true;
      },
      revive: (c, a) => {
        const x = actorOf(c);
        if (!x || x.npc) return { ok: false, why: 'not a player-slot character' };
        x.respawnAt = S.now + Math.max(0, a.delay || 0);
        x.forced = true;
        return true;
      },
      setRespawn: (list, allowed) => {
        for (const c of list) { const x = actorOf(c); if (x && allowed && !x.alive && x.respawnAt == null) x.respawnAt = S.now + (Number(S.engine.rule('PlayerRespawnTime')) || 3); }
        return true;
      },
      message: (m) => {
        if (m.to && !m.to.some((c) => c.id === S.me.id)) return true;
        if (m.kind === 'banner') S.banner = { text: m.text, title: m.title || '', until: S.now + 6.5 };
        else if (m.kind === 'panel') {
          S.panels[m.priority] = { heading: m.heading || '', text: m.text, until: S.now + (m.duration || 3) };
        } else S.gameLog.push({ text: String(m.text).toUpperCase(), until: S.now + 3 });
        return true;
      },
      countdown: () => { S.banner = { text: '3 · 2 · 1', title: '', until: S.now + 3 }; return true; },
      playState: (next) => { if (next === 'LOBBY') backInLobby(); },
      matchStarted: () => matchStarted(),
      matchEnded: (result) => { S.result = result; S.banner = { text: result.text, title: result.outcome === 'team' ? (result.team === S.me.team ? 'victory' : 'defeat') : result.outcome === 'player' ? (result.player?.id === S.me.id ? 'victory' : 'defeat') : result.outcome, until: S.now + 6 }; deps.onEnd?.(summary()); },
      roundBooked: (n, winner) => { S.banner = { text: winner ? `Round ${n}: ${S.engine.teamName(winner)}` : `Round ${n}: no winner`, title: '', until: S.now + 3 }; },
      waveChanged: (n) => { S.banner = { text: `Wave ${n}`, title: '', until: S.now + 3 }; },
    };
  }

  // ---- the match's shape ------------------------------------------------------------------
  function addLobbyBot(team) {
    const n = [...S.actors.values()].filter((a) => !a.npc).length + 1;
    const a = addActor({ name: `Bot ${n}`, team, botType: S.opts.lobbyBot || 'SMG', slot: n, at: null });
    placeAt(a, spawnPointFor(a));
    return a;
  }
  function countdown() {
    if (S.engine.playState !== 'LOBBY' || S.countFrom) return;
    S.countFrom = S.now;
    S.countStart = true;
  }
  function matchStarted() {
    S.result = null;
    mendObjects({ all: true });
    for (const p of S.map.pickups) { p.weapon = null; p.readyAt = 0; }
    for (const a of [...S.actors.values()]) {
      if (a.npc) continue;
      a.alive = true;
      a.c.alive = true;
      a.respawnAt = null;
      resetHealth(a);
      placeAt(a, spawnPointFor(a));
      if (a.root) a.root.visible = true;
    }
    S.dead = false;
    startLoadout();
  }
  function backInLobby() {
    S.countFrom = 0;
    S.countStart = false;
    for (const f of Object.values(S.map.flags)) { f.carrier = null; f.at = null; f.gone = false; }
    for (const z of S.map.zones) { z.owner = 0; z.progress = 0; }
    for (const a of [...S.actors.values()]) if (!a.npc && !a.alive) respawn(a, { event: false });
    if (S.mapHidden) { S.mapHidden = false; for (const m of S.map.solids) if (!m.userData.ptBroken) m.visible = true; }
    vp.setPreviewFly?.(false);
    S.myColor = null;
    S.panels = {};
  }

  // ---- the frame ----------------------------------------------------------------------------
  // A slow frame is played as several short steps, so a match on a slow
  // machine keeps time instead of running in slow motion.
  function step(dt) {
    let left = Math.min(dt, 0.1);
    while (S && vp.preview && left > 1e-6) {
      const d = Math.min(left, 0.05);
      left -= d;
      tick(d);
    }
  }
  function tick(dt) {
    if (!S || !vp.preview) return;
    S.now += dt;
    S.pathBudget = PT_PATHS_PER_TICK;
    S.me.pos.set(vp.preview.at.x, 0, vp.preview.at.z);
    if (S.dead && vp.preview) { vp.camera.position.y = 0.4; vp.preview.held.clear(); }
    // The countdown before the match: part of the lobby.
    if (S.countStart && S.now - S.countFrom >= 3) { S.countStart = false; S.countFrom = 0; S.engine.startMatch(); }
    if (S.firing && PT_AUTO.has(S.inv[S.held]?.weapon)) fireMine();
    if (S.reloading && S.now >= S.reloadUntil) { S.reloading.ammo = Number(S.engine.weaponSetting(S.reloading.weapon, 'roundsPerReload')) || 1; S.reloading = null; }
    // A mounted minigun stays on its mount.
    const mg = S.inv.find((x) => x.weapon === 'MinigunMounted');
    if (mg?.from && mg.from.at.distanceTo(S.me.pos) > 1.8) { S.inv.splice(S.inv.indexOf(mg), 1); setHeld(S.inv.length ? 0 : -1); }
    for (const a of [...S.actors.values()]) {
      if (a === S.me) continue;
      if (a.removeAt && S.now >= a.removeAt) { removeActor(a); continue; }
      stepBot(a, dt);
    }
    // Respawns.
    for (const a of [...S.actors.values()]) {
      if (a.alive || a.npc) continue;
      if (a.respawnAt == null && S.engine.playState === 'LEVEL' && S.engine.canRespawn(a.c) && !a.c.hold) a.respawnAt = S.now + (Number(S.engine.rule('PlayerRespawnTime')) || 3);
      if (a.respawnAt != null && S.now >= a.respawnAt && (a.forced || S.engine.canRespawn(a.c) || S.engine.playState !== 'LEVEL')) { a.forced = false; respawn(a, { event: S.engine.playState === 'LEVEL' }); }
    }
    stepPickups();
    stepZonesOfHarm(dt);
    stepObjectives(dt);
    stepRockets(dt);
    stepThrown(dt);
    mendObjects();
    S.engine.tick(dt);
    for (const v of S.fx.values()) v.update(dt);
    stepView(dt);
    S.hurtFlash = Math.max(0, (S.hurtFlash || 0) - dt * 2);
    S.flashed = Math.max(0, (S.flashed || 0) - dt * 0.5);
    S.hitMark = Math.max(0, (S.hitMark || 0) - dt);
    if (S.kill) { S.kill.t += dt; if (S.kill.t > 0.6) S.kill = null; }
    S.hudAt -= dt;
    if (S.hudAt <= 0) { S.hudAt = 0.1; renderHud(); }
    drawOverlay();
  }

  function key(e, down, k) {
    if (!S) return false;
    if (k === 'Enter') { if (down && !e.repeat) { if (S.engine.playState === 'LOBBY') countdown(); } e.preventDefault(); return true; }
    if (k === 'r') { if (down && !e.repeat) reload(); e.preventDefault(); return true; }
    if (k === 'e') { if (down && !e.repeat) grab(); e.preventDefault(); return true; }
    if (k === 'q') { if (down && !e.repeat) dropHeld(); e.preventDefault(); return true; }
    if (k === 'l') { if (down && !e.repeat) { S.showLog = !S.showLog; renderHud(); } e.preventDefault(); return true; }
    if (k === 'Tab') { S.scores = down; renderHud(); e.preventDefault(); return true; }
    if (/^[1-9]$/.test(k)) { if (down && !e.repeat && S.inv[Number(k) - 1]) setHeld(Number(k) - 1); e.preventDefault(); return true; }
    if (k === 'g' || k === 'p' || k === 'h') return false;
    return false;
  }
  function mouse(e, down) {
    if (!S || e.button !== 0) return;
    S.firing = down;
    if (down) fireMine();
  }
  function note(text) { S.notes.push({ text, until: S.now + 4 }); }

  // ---- the HUD -----------------------------------------------------------------------------
  let hud = null; let overlay = null;
  function buildHud() {
    hud = ptEl('div', { className: 'pt-hud' });
    overlay = ptEl('canvas', { className: 'pt-overlay' });
    hud.append(overlay);
    deps.host.append(hud);
  }
  function renderHud() {
    if (!hud || !S) return;
    const e = S.engine;
    const me = S.me;
    const kids = [overlay];
    const ps = e.playState;
    // Top: clock and scores.
    const k = e.clock;
    const scores = e.teamMode
      ? [ptEl('span', { className: 'pt-t1' }, `${e.teamName(1)} ${e.teamScore(1)}`), e.mode !== 'Survival' ? ptEl('span', { className: 'pt-t2' }, `${e.teamScore(2)} ${e.teamName(2)}`) : null]
      : [ptEl('span', {}, `You ${me.c.score || 0}`)];
    kids.push(ptEl('div', { className: 'pt-top' },
      scores[0], ptEl('b', {}, ps === 'LEVEL' ? ptFmtClock(k.remaining) : ps === 'TRANSITION' ? 'MATCH OVER' : 'LOBBY'), scores[1] || '',
      e.wave ? ptEl('small', {}, `wave ${e.wave.n}`) : '', e.rounds.length ? ptEl('small', {}, `round ${e.rounds.length + 1}`) : ''));
    // Health and weapon.
    const slot = S.inv[S.held];
    const ammo = slot && PT_GUNS.has(slot.weapon) ? `${slot.ammo}/${Number(e.weaponSetting(slot.weapon, 'roundsPerReload')) || 1}` : '';
    kids.push(ptEl('div', { className: 'pt-me' },
      ptEl('div', { className: 'pt-hp' }, ptEl('i', { style: `--w:${Math.max(0, (me.hp / me.max) * 100)}%` }), ptEl('span', {}, `${Math.max(0, Math.ceil(me.hp))}`)),
      ptEl('div', {}, slot ? `${slot.weapon === 'MinigunMounted' ? 'Minigun' : slot.weapon} ${ammo}${S.reloading ? ' · reloading' : ''}` : 'Empty hands', S.shield > 0 ? ` · shield ${Math.ceil(S.shield)}` : ''),
      ptEl('div', { className: 'pt-inv' }, S.inv.map((x, i) => ptEl('span', { className: i === S.held ? 'on' : '' }, `${i + 1} ${x.weapon === 'MinigunMounted' ? 'Minigun' : x.weapon}`))),
      e.mode === 'Survival' && ps === 'LEVEL' ? ptEl('div', { className: 'pt-dim' }, `lives ${e.livesLeft(me.c)}`) : '',
      S.myColor ? ptEl('div', { className: 'pt-dim' }, 'colour ', ptEl('i', { className: 'pt-chip', style: `background:${S.myColor}` })) : '',
      me.c.tag ? ptEl('div', { className: 'pt-dim' }, `tag ${me.c.tag}`) : ''));
    // Banner, panel, centre states.
    if (S.banner && S.now < S.banner.until) kids.push(ptEl('div', { className: `pt-banner ${S.banner.title}` }, S.banner.title ? ptEl('b', {}, S.banner.title) : '', ptEl('span', {}, S.banner.text)));
    const panel = [1, 2, 3].map((p) => S.panels[p]).find((x) => x && S.now < x.until);
    const penalty = me.penalty ? { heading: '', text: `Inside a game object${me.penalty.out ? ` · ${Math.max(0, (Number(e.rule('BarrierPenaltyTime')) || 0) - (S.now - me.penalty.out)).toFixed(1)} s` : ''}` } : null;
    const showPanel = S.panels[1] && S.now < S.panels[1].until ? S.panels[1] : (panel && (!penalty || (S.panels[2] && S.now < S.panels[2].until)) ? panel : penalty);
    if (showPanel) kids.push(ptEl('div', { className: 'pt-panel' }, showPanel.heading ? ptEl('b', {}, showPanel.heading) : '', ptEl('span', {}, showPanel.text)));
    if (ps === 'LOBBY') {
      kids.push(ptEl('div', { className: 'pt-centre' }, S.countFrom ? ptEl('b', { className: 'pt-count' }, String(Math.max(1, 3 - Math.floor(S.now - S.countFrom))))
        : ptEl('span', {}, 'Lobby · ', ptEl('kbd', {}, 'Enter'), ' starts the match')));
    }
    if (S.dead && ps === 'LEVEL') {
      kids.push(ptEl('div', { className: 'pt-centre dead' }, me.respawnAt != null ? `Respawn in ${Math.max(0, me.respawnAt - S.now).toFixed(1)} s`
        : me.c.permadead ? 'Permadeath: you are out until the match ends.' : me.c.hold ? 'You cannot respawn yet.' : 'Out of lives.'));
    }
    // The game log and OpsForge's notes.
    S.gameLog = S.gameLog.filter((x) => S.now < x.until).slice(-5);
    S.notes = S.notes.filter((x) => S.now < x.until).slice(-3);
    kids.push(ptEl('div', { className: 'pt-log' }, S.gameLog.map((x) => ptEl('div', {}, x.text)), S.notes.map((x) => ptEl('div', { className: 'pt-note' }, x.text))));
    if (S.soundNear) kids.push(ptEl('div', { className: 'pt-sound' }, `⚠ warning sound: ${S.soundNear}`));
    const pick = !S.dead && nearestPickup();
    const mount = !S.dead && S.map.mounts.find((x) => x.at.distanceTo(me.pos) < 1.4);
    if (pick || mount) kids.push(ptEl('div', { className: 'pt-prompt' }, ptEl('kbd', {}, 'E'), ` grab ${pick ? pick.weapon : 'the minigun'}`));
    // The trigger log, live.
    if (S.showLog) {
      const lines = e.log.filter((x) => !x.quiet).slice(-14);
      kids.push(ptEl('div', { className: 'pt-trig' }, ptEl('b', {}, 'Scenario log · L hides'), lines.map((x) => ptEl('div', { className: `k-${x.kind}` }, x.clock != null ? ptEl('i', {}, ptFmtClock(x.clock)) : '', ' ', x.text))));
    }
    if (S.scores) {
      const rows = [...S.actors.values()].filter((a) => !a.npc).sort((p, q) => (q.c.score || 0) - (p.c.score || 0));
      kids.push(ptEl('div', { className: 'pt-scores' }, rows.map((a) => ptEl('div', { className: `pt-t${a.team}` }, ptEl('span', {}, a === me ? 'You' : a.name), ptEl('b', {}, String(a.c.score || 0))))));
    }
    kids.push(ptEl('div', { className: 'pt-keys' }, 'click shoot · R reload · E grab · Q drop · 1–9 switch · Tab scores · L log · Enter start · Esc leave'));
    hud.replaceChildren(...kids);
  }
  function drawOverlay() {
    if (!overlay) return;
    const w = overlay.clientWidth; const h = overlay.clientHeight;
    if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
    const g = overlay.getContext('2d');
    g.clearRect(0, 0, w, h);
    const cx = w / 2; const cy = h / 2;
    if (!S.dead) {
      g.strokeStyle = S.hitMark > 0 ? '#ff5050' : 'rgba(255,255,255,.85)';
      g.lineWidth = 2;
      g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(cx + dx * 5, cy + dy * 5); g.lineTo(cx + dx * 12, cy + dy * 12); }
      g.stroke();
    }
    if (S.kill) tsDrawKillConfirm(g, S.kill.t, S.kill.colors, cx, cy, Math.min(w, h) * 0.12);
    if (S.hurtFlash > 0) { g.fillStyle = `rgba(200,20,20,${0.35 * S.hurtFlash})`; g.fillRect(0, 0, w, h); }
    if (S.flashed > 0) { g.fillStyle = `rgba(255,255,255,${Math.min(1, S.flashed * 1.2)})`; g.fillRect(0, 0, w, h); }
  }

  function summary() {
    const e = S.engine;
    return { result: e.result, log: e.log.slice(), teamScores: { 1: e.teamScore(1), 2: e.teamScore(2) }, rounds: e.rounds.slice(), counters: e.counters(), mode: e.mode };
  }

  // ---- start and stop -----------------------------------------------------------------------
  function start(opts) {
    if (S) stop();
    const scenario = opts.scenario && typeof opts.scenario === 'object' ? opts.scenario : {};
    const mapLabels = [...new Set(vp.objects.map((m) => m.userData.props?.label).filter((l) => typeof l === 'string' && l))];
    S = {
      opts, scenario, now: 0, seq: 0, actors: new Map(), fx: new Map(), foreignNoted: new Set(), patternCache: new Map(),
      inv: [], held: -1, nextShot: 0, reloadUntil: 0, reloading: null, rockets: [], thrown: [], heals: [], panels: {}, gameLog: [], notes: [],
      banner: null, hudAt: 0, showLog: true, penaltyCheck: 0, countFrom: 0, countStart: false, dead: false, result: null,
    };
    S.map = scanMap();
    S.nav = ptNav(vp, S.map.solids);
    S.engine = createScenarioEngine({ scenario, mode: opts.mode, world: world(), mapLabels, onLog: (e) => deps.onLog?.(e) });
    const teamMode = SCN_TEAM_MODES.includes(opts.mode);
    S.me = addActor({ name: 'You', team: teamMode ? (opts.mode === 'Survival' ? 1 : opts.team || 1) : 1, slot: 1 });
    S.me.human = true;
    const bots = opts.bots || {};
    if (opts.mode !== 'Survival') {
      for (const t of teamMode ? [1, 2] : [1]) for (let i = 0; i < Math.min(9, bots[t] || 0); i++) {
        if ([...S.actors.values()].filter((a) => !a.npc).length >= PT_MAX_SLOTS) break;
        addLobbyBot(teamMode ? t : 2 + i);
      }
    }
    buildHud();
    vp.scene.add(view);
    vp.previewHook = { step, key, mouse, exit: () => stop({ fromPreview: true }) };
    vp.enterPreview();
    placeAt(S.me, spawnPointFor(S.me));
    startLoadout();
    if (!S.nav) S.engine.logLine('warn', 'This map has no bot grid: lobby bots stand still, and the game would not spawn ground NPCs. Paint one in the Map tab to watch bots move.');
    S.engine.logLine('state', `Play test: ${opts.mode}, you in ${teamMode && opts.mode !== 'Survival' ? S.engine.teamName(S.me.team) : 'slot 1'}${S.actors.size > 1 ? `, ${S.actors.size - 1} lobby bot(s)` : ''}.`);
    if (opts.autoStart) countdown();
    deps.onChange?.();
  }
  function stop({ fromPreview = false } = {}) {
    if (!S) return;
    const done = S;
    const sum = summary();
    S = null;
    vp.previewHook = null;
    if (!fromPreview && vp.preview) vp.exitPreview();
    for (const a of done.actors.values()) a.root?.removeFromParent();
    for (const r of done.rockets) r.mesh.removeFromParent();
    for (const g of done.thrown) g.mesh.removeFromParent();
    for (const h of done.heals) h.mesh.removeFromParent();
    for (const f of Object.values(done.map.flags)) f.marker?.removeFromParent();
    for (const v of done.fx.values()) v.dispose?.();
    for (const m of done.map.touched) { delete m.userData.ptBroken; vp.applyVisibility(m); }
    for (const p of done.map.pickups) if (p.child) p.child.visible = true;
    view.removeFromParent();
    view.clear();
    hud?.remove();
    hud = null; overlay = null;
    deps.onEnd?.(sum, { stopped: true });
    deps.onChange?.();
  }

  return {
    start, stop,
    get running() { return !!S; },
    get engine() { return S?.engine || null; },
  };
}
