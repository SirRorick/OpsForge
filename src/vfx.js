// ---------------------------------------------------------------------------
// vfx.js — a theme's effects, drawn
// ---------------------------------------------------------------------------
// Plays the layers checkTheme resolved (themecheck.js) as world-space particle
// systems, following the behaviour the theme guide describes: each layer a
// burst of `count` plus its bursts and stream, born at an anchor from a spawn
// shape, flying along a direction frame, moved by gravity, drag, turbulence,
// orbit and pull, coloured over life, and drawn as a sprite (a 128 px mask
// from themesdf.js) that faces the camera, lies on the floor, or stretches
// along its flight. Glow adds light, solid paints over.
//
// It is a preview, not the game's renderer: the shapes and the motion follow
// the documented numbers, the shading of the core, dissolve and wobble is an
// approximation. Where no theme is loaded, or a theme leaves an effect out, a
// plain stock look of OpsForge's own stands in (VFX_STOCK below).
//
// Used by the theme stage, the guns turntable and the play test.
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import { thSpriteMask } from './themesdf.js';
import { TH_TEAM_PREVIEW, TH_BULLET_SPEED, TH_EFFECTS } from './themeschema.js';
import { checkTheme } from './themecheck.js';

const VFX_BATCH = 2048;
const VFX_UP = new THREE.Vector3(0, 1, 0);

// A plain look for every effect, OpsForge's own, so an unthemed game still has
// flashes and tracers in the play test. Written in the theme format and
// resolved by the same check, so it is drawn by the same code.
export const VFX_STOCK_THEME = {
  version: 1, name: 'OpsForge stock',
  effects: {
    muzzle_flash: { layers: [
      { count: 1, speed: 0, spread: 0, spawn_radius: 0, lifetime: 0.06, size: [0.18, 0.24], color: '#FFD27A', core: 0.7, sprite: { shape: 'flare', points: 6, softness: 0.4 } },
      { count: 6, speed: [2, 4], spread: 30, lifetime: [0.05, 0.1], size: [0.02, 0.03], orient: 'velocity', stretch: 2, color: '#FFE2A0' }] },
    bullet_tracer: { layers: [
      { count: 1, travel: true, orient: 'velocity', stretch: 4, size: 0.02, color: '#FFE9B0', core: 0.6, sprite: { shape: 'circle', softness: 0.6 } }] },
    bullet_impact: { layers: [
      { count: 1, speed: 0, spread: 0, lifetime: 0.08, size: 0.12, color: '#FFF0C8', core: 0.5, sprite: { shape: 'circle', softness: 0.8 } },
      { count: 8, direction: 'normal', spread: 70, speed: [1, 3], gravity: 0.6, lifetime: [0.25, 0.5], size: [0.015, 0.03], color: '#9A9488', blend: 'solid', sprite: { shape: 'shard', softness: 0.1 } },
      { count: 2, direction: 'normal', spread: 40, speed: [0.2, 0.5], drag: 0.3, lifetime: [0.5, 0.8], size: [0.1, 0.18], color: '#8C877E', blend: 'solid', alpha_over_life: [[0, 0.5], [1, 0]], sprite: { shape: 'circle', softness: 1 } }] },
    body_hit: { layers: [
      { count: 10, direction: 'normal', spread: 60, speed: [1, 2.5], gravity: 0.8, lifetime: [0.2, 0.4], size: [0.02, 0.05], color: 'team', core: 0.3, sprite: { shape: 'circle', softness: 0.3 } }] },
    player_death: { layers: [
      { count: 1, speed: 0, spread: 0, spawn_radius: 0, lifetime: 0.35, size: 1.2, size_over_life: [[0, 0.5], [0.2, 1], [1, 0.2]], color: 'team', core: 0.6, sprite: { shape: 'ring', roundness: 0.3, softness: 0.8 } },
      { count: 40, direction: 'all', spawn_shape: 'sphere', spawn_radius: 0.3, speed: [1.5, 3.5], drag: 0.3, gravity: 0.2, lifetime: [0.6, 1.1], size: [0.04, 0.09], color: 'team', core: 0.3, sprite: { shape: 'square', roundness: 0.3, softness: 0.1 } }] },
    explosion: { layers: [
      { count: 1, speed: 0, spread: 0, spawn_radius: 0, lifetime: 0.35, size: 3.2, size_over_life: [[0, 0.4], [0.2, 1], [1, 0.7]], color: ['#FFF3C0', '#FF9A30', '#A03A10'], core: 0.6, sprite: { shape: 'circle', softness: 1 } },
      { count: 30, direction: 'all', speed: [4, 9], gravity: 1, drag: 0.2, bounce: true, lifetime: [0.4, 0.9], size: [0.03, 0.06], orient: 'velocity', stretch: 2, color: '#FFC870', core: 0.5 },
      { count: 10, direction: 'up', spread: 140, spawn_radius: 0.6, speed: [0.5, 1.5], gravity: -0.15, drag: 0.4, turbulence: 0.4, lifetime: [1.4, 2.2], size: [0.8, 1.4], size_over_life: [[0, 0.6], [1, 1.3]], color: '#4E4A46', blend: 'solid', alpha_over_life: [[0, 0], [0.15, 0.75], [1, 0]], sprite: { shape: 'circle', softness: 1 } }] },
    rocket_trail: { layers: [
      { count: 0, rate: 40, rate_per_metre: 6, speed: [0.1, 0.4], direction: 'back', spread: 40, drag: 0.5, gravity: -0.05, turbulence: 0.2, lifetime: [0.7, 1.1], size: [0.12, 0.22], size_over_life: [[0, 0.6], [1, 1.6]], color: '#BDB7AE', blend: 'solid', alpha_over_life: [[0, 0.7], [1, 0]], sprite: { shape: 'circle', softness: 1 } }] },
    rocket_ignition: { layers: [
      { count: 14, direction: 'back', spread: 30, speed: [3, 6], lifetime: [0.1, 0.25], size: [0.05, 0.12], color: ['#FFF3C0', '#FF8A20'], core: 0.5, sprite: { shape: 'flame', softness: 0.4 } }] },
  },
};
let vfxStockCache = null;
export function vfxStock() {
  if (!vfxStockCache) vfxStockCache = checkTheme(VFX_STOCK_THEME);
  return vfxStockCache;
}

const vfxCurve = (c, t, d = 1) => {
  if (!c || !c.length) return d;
  if (t <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    if (t <= c[i][0]) { const [t0, v0] = c[i - 1]; const [t1, v1] = c[i]; return v0 + (v1 - v0) * ((t - t0) / Math.max(1e-6, t1 - t0)); }
  }
  return c[c.length - 1][1];
};
const vfxRand = (r) => (Array.isArray(r) ? r[0] + Math.random() * (r[1] - r[0]) : r);
const vfxHex = (h) => {
  const n = parseInt(String(h).slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};

const VFX_VERT = `
attribute vec3 iPos; attribute vec3 iAxis; attribute vec2 iSize; attribute float iRot;
attribute vec4 iColor; attribute vec4 iShade; attribute vec3 iEdge; attribute float iOrient; attribute float iSeed;
varying vec2 vUv; varying vec4 vColor; varying vec4 vShade; varying vec3 vEdge; varying float vSeed;
void main() {
  vUv = uv; vColor = iColor; vShade = iShade; vEdge = iEdge; vSeed = iSeed;
  vec2 p = position.xy;
  vec3 world;
  float c = cos(iRot), s = sin(iRot);
  if (iOrient < 0.5) {
    p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) * iSize.x;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    world = iPos + right * p.x + up * p.y;
  } else if (iOrient < 1.5) {
    p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) * iSize.x;
    world = iPos + vec3(p.x, 0.0, -p.y);
  } else {
    vec3 dir = length(iAxis) > 1e-5 ? normalize(iAxis) : vec3(0.0, 1.0, 0.0);
    vec3 toCam = normalize(cameraPosition - iPos);
    vec3 side = cross(dir, toCam);
    side = length(side) > 1e-5 ? normalize(side) : vec3(1.0, 0.0, 0.0);
    world = iPos + side * p.x * iSize.x + dir * p.y * iSize.y;
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;
const VFX_FRAG = `
uniform sampler2D map; uniform float uTime;
varying vec2 vUv; varying vec4 vColor; varying vec4 vShade; varying vec3 vEdge; varying float vSeed;
float vfxHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vfxNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(vfxHash(i), vfxHash(i + vec2(1.0, 0.0)), u.x), mix(vfxHash(i + vec2(0.0, 1.0)), vfxHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 uv = vUv;
  if (vShade.w > 0.0) uv += vShade.w * 0.06 * vec2(sin(uv.y * 18.0 + uTime * 9.0 + vSeed * 6.28), cos(uv.x * 16.0 + uTime * 7.0 + vSeed * 6.28));
  float a = texture2D(map, uv).a;
  vec3 col = vColor.rgb;
  float r = length(vUv - 0.5) * 2.0;
  col = mix(col, vec3(1.0), clamp(vShade.z * (1.0 - r) * 1.4, 0.0, 1.0));
  if (vShade.x > 0.0) {
    float n = vfxNoise(vUv * 6.0 + vSeed * 17.0) * 0.7 + vfxNoise(vUv * 14.0 + vSeed * 5.0) * 0.3;
    if (n < vShade.x) discard;
    if (n < vShade.x + vShade.y) col = vEdge;
  }
  float alpha = a * vColor.a;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}`;

class VfxBatch {
  constructor(texture, blend, order) {
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('uv', quad.getAttribute('uv'));
    const mk = (n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(VFX_BATCH * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.attr = { iPos: mk(3), iAxis: mk(3), iSize: mk(2), iRot: mk(1), iColor: mk(4), iShade: mk(4), iEdge: mk(3), iOrient: mk(1), iSeed: mk(1) };
    for (const [k, a] of Object.entries(this.attr)) g.setAttribute(k, a);
    g.instanceCount = 0;
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: texture }, uTime: { value: 0 } },
      vertexShader: VFX_VERT, fragmentShader: VFX_FRAG,
      transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      blending: blend === 'solid' ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10 + order;
    this.mesh.userData.vfx = true;
    this.n = 0;
  }
  dispose() { this.geometry.dispose(); this.material.dispose(); }
}

/**
 * One themed (or stock) effect system on a three.js scene.
 */
export class Vfx {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'vfx';
    scene.add(this.root);
    this.batches = new Map();
    this.textures = new Map();
    this.emitters = [];
    this.time = 0;
    this.timeScale = 1;
    this.team = { ...TH_TEAM_PREVIEW };
    this.floorY = 0;
    this.checked = null;
    this.useStock = true;
    this.colliders = null; // optional (pos) => floor height under a point
    // Walls a bouncing particle meets: { point, normal, within(pos) }, beside the floor.
    this.walls = [];
  }

  /** A checked theme (checkTheme's result), or null for stock only. */
  setTheme(checked) { this.checked = checked && checked.effects ? checked : null; }

  /** The resolved effect the game would play: the variant, the base, or the stock look. */
  effectFor(base, variant = null) {
    const fx = this.checked?.effects || {};
    if (variant && fx[`${base}.${variant}`]?.layers.some((L) => L.enabled)) return { e: fx[`${base}.${variant}`], shapes: this.checked.shapes, themed: true };
    if (fx[base]?.layers.some((L) => L.enabled)) return { e: fx[base], shapes: this.checked.shapes, themed: true };
    if (!this.useStock) return null;
    const s = vfxStock().effects[base];
    return s ? { e: s, shapes: {}, themed: false } : null;
  }

  _texture(sprite, shapes) {
    const key = JSON.stringify([sprite, sprite?.shape && shapes?.[sprite.shape] ? shapes[sprite.shape] : null]);
    let t = this.textures.get(key);
    if (t) return { t, key };
    const size = 128;
    const mask = thSpriteMask(sprite, shapes || {}, size);
    const rgba = new Uint8Array(size * size * 4);
    for (let j = 0; j < size; j++) {
      const src = (size - 1 - j) * size; // DataTexture row 0 is the bottom
      for (let i = 0; i < size; i++) {
        const o = (j * size + i) * 4;
        rgba[o] = 255; rgba[o + 1] = 255; rgba[o + 2] = 255; rgba[o + 3] = mask[src + i];
      }
    }
    t = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    this.textures.set(key, t);
    return { t, key };
  }
  _batch(sprite, shapes, blend, order) {
    const { t, key } = this._texture(sprite, shapes);
    const bk = `${key}|${blend}|${order}`;
    let b = this.batches.get(bk);
    if (!b) {
      b = new VfxBatch(t, blend, order);
      this.batches.set(bk, b);
      this.root.add(b.mesh);
    }
    return b;
  }

  /**
   * Play an effect. `anchors` holds THREE.Vector3s by anchor word (muzzle, hit,
   * chest, floor, center, rocket); `opts.shot` is the shot direction, `opts.normal`
   * the hit's normal, `opts.team` a colour or blue/orange/neutral, `opts.radius`
   * the blast radius, `opts.follow` an Object3D the layers ride (the rocket),
   * `opts.only` the one layer to play (the bench's "only this layer").
   * Returns a handle whose stop() ends the stream (a rocket that has burst).
   */
  play(base, variant, anchors = {}, opts = {}) {
    const found = this.effectFor(base, variant);
    if (!found) return null;
    const def = TH_EFFECTS[base];
    const team = this._team(opts.team, def);
    const shot = (opts.shot || new THREE.Vector3(0, 0, -1)).clone().normalize();
    const normal = (opts.normal || shot.clone().negate()).clone().normalize();
    const scale = base === 'explosion' ? Math.min(2, Math.max(0.5, (opts.radius ?? 3) / 3)) : 1;
    const handle = { emitters: [], stopped: false, stop() { this.stopped = true; } };
    found.e.layers.forEach((L, i) => {
      if (!L.enabled) return;
      if (opts.only !== undefined && opts.only !== null && found.themed && opts.only !== i) return;
      const em = this._emitter(base, L, i, found.shapes, anchors, { shot, normal, team, scale, follow: opts.follow, handle });
      if (em) { this.emitters.push(em); handle.emitters.push(em); }
    });
    handle.themed = found.themed;
    return handle;
  }

  _team(t, def) {
    if (typeof t === 'string' && t.startsWith('#')) return t;
    if (t === 'blue' || t === 'orange' || t === 'neutral') return this.team[t];
    if (def && /neutral/.test(def.team)) return this.team.neutral;
    return this.team.blue;
  }

  _emitter(base, L, order, shapes, anchors, ctx) {
    const anchorWord = L.anchor;
    const at = anchors[anchorWord] || anchors[TH_EFFECTS[base].anchors[0]] || anchors.chest || anchors.hit || anchors.muzzle || new THREE.Vector3();
    const s = ctx.scale;
    let axis;
    switch (L.direction) {
      case 'back': axis = ctx.shot.clone().negate(); break;
      case 'up': case 'all': axis = VFX_UP.clone(); break;
      case 'down': axis = VFX_UP.clone().negate(); break;
      case 'normal': axis = ctx.normal.clone(); break;
      case 'reflect': axis = ctx.shot.clone().sub(ctx.normal.clone().multiplyScalar(2 * ctx.shot.dot(ctx.normal))).normalize(); break;
      default: axis = ctx.shot.clone();
    }
    if (L.spawn_shape === 'ring' || L.spawn_shape === 'disc') axis = VFX_UP.clone();
    const origin = at.clone().addScaledVector(VFX_UP, L.lift * s).addScaledVector(axis, L.ahead * s);
    if (anchorWord === 'floor') origin.y += 0.01;
    const colours = (L.color || []).map(([t, c]) => [t, vfxHex(c === 'team' ? ctx.team : c)]);
    const picks = L.color_pick ? L.color_pick.map((c) => vfxHex(c === 'team' ? ctx.team : c)) : null;
    const edge = vfxHex(L.edge_color === 'team' ? ctx.team : L.edge_color || '#FFFFFF');
    const batch = this._batch(L.sprite, shapes, L.blend, order);
    return {
      base, L, order, batch, origin, axis, s, colours, picks, edge, ctx,
      anchorOffset: origin.clone().sub(at), follow: ctx.follow || null,
      lastFollow: ctx.follow ? ctx.follow.getWorldPosition(new THREE.Vector3()) : null,
      t: -L.delay, started: false, burstsDone: 0, rateAcc: 0, metreAcc: 0,
      // A stream runs for emit_for (the rocket trail: its whole flight unless
      // emit_for says otherwise); with emit_for 0 the game streams nothing.
      rateFor: base === 'rocket_trail' ? (L.emitForSet ? L.emit_for : 30) : (L.emit_for || 0),
      runFor: base === 'rocket_trail' ? (L.emitForSet ? L.emit_for : 30) : Math.max(0.05, L.emit_for || 0, ...(L.bursts || []).map((b) => b[0] + 0.05)),
      particles: [],
      hit: anchors.hit || null, muzzle: anchors.muzzle || null,
    };
  }

  _spawn(em, n) {
    const { L, s } = em;
    for (let k = 0; k < n; k++) {
      if (em.batch.n + em.particles.length > VFX_BATCH * 4) return;
      const p = { age: 0, seed: Math.random() };
      const r = Math.max(0.0001, L.spawn_radius * s);
      const pos = em.origin.clone();
      let dir;
      const basis = vfxBasis(em.axis);
      const half = THREE.MathUtils.degToRad(L.spread / 2);
      const coneDir = () => {
        if (L.direction === 'all') return vfxSphere();
        const ct = 1 - Math.random() * (1 - Math.cos(half));
        const st2 = Math.sqrt(Math.max(0, 1 - ct * ct));
        const ph = Math.random() * Math.PI * 2;
        return em.axis.clone().multiplyScalar(ct).addScaledVector(basis.u, st2 * Math.cos(ph)).addScaledVector(basis.v, st2 * Math.sin(ph)).normalize();
      };
      switch (L.spawn_shape) {
        case 'sphere': { const d0 = vfxSphere(); pos.addScaledVector(d0, r * Math.cbrt(Math.random())); dir = L.direction === 'all' ? d0 : coneDir(); break; }
        case 'shell': { const d0 = vfxSphere(); pos.addScaledVector(d0, r); dir = L.direction === 'all' ? d0 : coneDir(); break; }
        case 'ring': { const a = Math.random() * Math.PI * 2; const d0 = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)); pos.addScaledVector(d0, r); dir = d0.clone().multiplyScalar(Math.cos(half)).addScaledVector(VFX_UP, Math.sin(half) * Math.random()).normalize(); break; }
        case 'disc': { const a = Math.random() * Math.PI * 2; const rr = r * Math.sqrt(Math.random()); const d0 = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)); pos.addScaledVector(d0, rr); dir = coneDir(); break; }
        case 'line': {
          if (em.muzzle && em.hit) pos.copy(em.muzzle).lerp(em.hit, Math.random());
          dir = coneDir();
          break;
        }
        default: {
          const a = Math.random() * Math.PI * 2; const rr = r * Math.sqrt(Math.random());
          pos.addScaledVector(basis.u, rr * Math.cos(a)).addScaledVector(basis.v, rr * Math.sin(a));
          dir = coneDir();
        }
      }
      p.pos = pos;
      if (L.travel && em.muzzle && em.hit) {
        const d = em.hit.clone().sub(em.muzzle);
        const dist = d.length();
        p.pos = em.muzzle.clone();
        p.vel = d.normalize().multiplyScalar(TH_BULLET_SPEED);
        p.life = Math.max(0.02, dist / TH_BULLET_SPEED);
        p.travel = { from: em.muzzle.clone(), dir: p.vel.clone().normalize(), dist };
      } else {
        p.vel = dir.multiplyScalar(vfxRand(L.speed) * s);
        p.life = Math.max(0.02, vfxRand(L.lifetime));
      }
      p.size = vfxRand(L.size) * s * (em.ctx.sizeScale || 1);
      p.rot = L.random_rotation ? Math.random() * Math.PI * 2 : 0;
      p.spin = THREE.MathUtils.degToRad(vfxRand(L.spin_speed));
      const v = L.color_variation;
      const kk = Math.random();
      p.tint = v > 0 ? [1 - 0.55 * v * kk, 1 - 0.6 * v * kk, 1 - 0.5 * v * kk] : [1, 1, 1];
      p.pick = em.picks ? em.picks[Math.floor(Math.random() * em.picks.length)] : null;
      em.particles.push(p);
    }
  }

  /** Advance every emitter and particle by dt, and fill the batches. */
  update(dt) {
    const step = dt * this.timeScale;
    this.time += step;
    for (const b of this.batches.values()) { b.n = 0; b.material.uniforms.uTime.value = this.time; }
    const tmp = new THREE.Vector3();
    const keep = [];
    for (const em of this.emitters) {
      const { L } = em;
      if (em.follow) {
        const now = em.follow.getWorldPosition(tmp.set(0, 0, 0)).clone();
        if (em.lastFollow) em.metreAcc += now.distanceTo(em.lastFollow) * (L.rate_per_metre || 0);
        em.lastFollow = now;
        em.origin.copy(now).add(em.anchorOffset);
        const q = em.follow.getWorldQuaternion(new THREE.Quaternion());
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
        em.axis = L.direction === 'back' ? fwd.clone().negate() : L.direction === 'up' || L.direction === 'all' ? VFX_UP.clone() : L.direction === 'down' ? VFX_UP.clone().negate() : fwd;
      }
      const t0 = em.t;
      em.t += step;
      const emitting = !em.ctx.handle.stopped && em.t >= 0 && em.t <= em.runFor;
      if (em.t >= 0 && !em.started) { em.started = true; if (L.count > 0) this._spawn(em, L.count); }
      if (em.started) {
        for (let i = em.burstsDone; i < L.bursts.length; i++) {
          if (em.t >= L.bursts[i][0]) { this._spawn(em, L.bursts[i][1]); em.burstsDone = i + 1; } else break;
        }
        if (emitting && L.rate > 0 && em.t <= em.rateFor) {
          em.rateAcc += L.rate * Math.min(step, em.t - Math.max(0, t0));
          const n = Math.floor(em.rateAcc);
          if (n > 0) { this._spawn(em, n); em.rateAcc -= n; }
        }
        if (emitting && em.metreAcc >= 1) { const n = Math.floor(em.metreAcc); this._spawn(em, n); em.metreAcc -= n; }
        else if (!emitting) em.metreAcc = 0;
      }
      // Move.
      const live = [];
      for (const p of em.particles) {
        p.age += step;
        const u = p.age / p.life;
        if (u >= 1) continue;
        if (p.travel) {
          p.pos.addScaledVector(p.vel, step);
        } else {
          p.vel.y -= 9.81 * L.gravity * em.s * step;
          if (L.drag > 0) p.vel.multiplyScalar(Math.max(0, 1 - 6 * L.drag * step));
          const sol = vfxCurve(L.speed_over_life, u, 1);
          p.pos.addScaledVector(p.vel, step * sol);
          if (L.turbulence > 0) {
            const f = L.turbulence_scale / em.s;
            const tt = this.time * 0.4;
            const x = p.pos.x * f, y = p.pos.y * f, z = p.pos.z * f;
            tmp.set(Math.sin(y * 1.7 + tt + p.seed * 3) + Math.sin(z * 2.3 - tt * 1.3),
              Math.sin(z * 1.9 + tt * 0.7) + Math.sin(x * 2.1 + tt),
              Math.sin(x * 1.3 - tt * 1.1) + Math.sin(y * 2.7 + tt * 0.9 + p.seed));
            p.pos.addScaledVector(tmp, L.turbulence * em.s * 0.5 * step * sol);
          }
          if (L.orbit) {
            const w = THREE.MathUtils.degToRad(vfxCurve(L.orbit, u, 0)) * step * sol;
            if (w) { tmp.copy(p.pos).sub(em.origin).applyAxisAngle(em.axis, w); p.pos.copy(em.origin).add(tmp); }
          }
          if (L.pull) {
            const pl = vfxCurve(L.pull, u, 0) * em.s * step * sol;
            if (pl) { tmp.copy(em.origin).sub(p.pos); const d = tmp.length(); if (d > 1e-4) p.pos.addScaledVector(tmp, Math.min(1, pl / d)); }
          }
          if (L.bounce) {
            const fy = this.colliders ? this.colliders(p.pos) : this.floorY;
            if (p.pos.y < fy && p.vel.y < 0) { p.pos.y = fy; p.vel.y = -p.vel.y * 0.45; p.vel.x *= 0.75; p.vel.z *= 0.75; p.vel.y *= 0.75; }
            for (const w of this.walls) {
              const d = tmp.copy(p.pos).sub(w.point).dot(w.normal);
              const into = p.vel.dot(w.normal);
              if (d < 0 && into < 0 && (!w.within || w.within(p.pos))) {
                p.pos.addScaledVector(w.normal, -d);
                p.vel.addScaledVector(w.normal, -2 * into).multiplyScalar(0.6);
              }
            }
          }
        }
        p.rot += p.spin * step;
        live.push(p);
        this._write(em, p, u);
      }
      em.particles = live;
      const done = em.started && (em.ctx.handle.stopped || em.t > em.runFor) && em.burstsDone >= L.bursts.length && !live.length;
      if (!done) keep.push(em);
    }
    this.emitters = keep;
    for (const b of this.batches.values()) {
      b.geometry.instanceCount = b.n;
      for (const a of Object.values(b.attr)) a.needsUpdate = true;
    }
  }

  _write(em, p, u) {
    const b = em.batch;
    if (b.n >= VFX_BATCH) return;
    const i = b.n++;
    const { L } = em;
    const size = p.size * vfxCurve(L.size_over_life, u, 1);
    let col;
    if (p.pick) col = p.pick;
    else {
      const c = em.colours;
      if (!c.length) col = [1, 1, 1];
      else if (u <= c[0][0]) col = c[0][1];
      else {
        col = c[c.length - 1][1];
        for (let k = 1; k < c.length; k++) {
          if (u <= c[k][0]) {
            const f = (u - c[k - 1][0]) / Math.max(1e-6, c[k][0] - c[k - 1][0]);
            const a = c[k - 1][1], d = c[k][1];
            col = [a[0] + (d[0] - a[0]) * f, a[1] + (d[1] - a[1]) * f, a[2] + (d[2] - a[2]) * f];
            break;
          }
        }
      }
    }
    const alpha = L.alpha_over_life ? vfxCurve(L.alpha_over_life, u, 1) : (u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3);
    const A = b.attr;
    let px = p.pos.x, py = p.pos.y, pz = p.pos.z;
    const orient = L.orient === 'floor' ? 1 : L.orient === 'velocity' ? 2 : 0;
    let len = size;
    if (orient === 2) {
      const speed = p.vel.length() * (p.travel ? 1 : vfxCurve(L.speed_over_life, u, 1));
      len = size * (1 + L.stretch) + speed * 0.04 * L.stretch;
      if (p.travel) {
        // Held at the muzzle until the streak has grown to its length.
        const flown = p.age * TH_BULLET_SPEED;
        const shown = Math.min(len, flown);
        const head = Math.min(flown, p.travel.dist);
        px = p.travel.from.x + p.travel.dir.x * (head - shown / 2);
        py = p.travel.from.y + p.travel.dir.y * (head - shown / 2);
        pz = p.travel.from.z + p.travel.dir.z * (head - shown / 2);
        len = Math.max(size, shown);
      }
    }
    A.iPos.array.set([px, py, pz], i * 3);
    A.iAxis.array.set([p.vel.x, p.vel.y, p.vel.z], i * 3);
    A.iSize.array.set([size, len], i * 2);
    A.iRot.array[i] = p.rot;
    A.iColor.array.set([col[0] * p.tint[0], col[1] * p.tint[1], col[2] * p.tint[2], alpha], i * 4);
    A.iShade.array.set([L.dissolve ? vfxCurve(L.dissolve, u, 0) : 0, L.dissolve_edge, L.core, L.wobble], i * 4);
    A.iEdge.array.set(em.edge, i * 3);
    A.iOrient.array[i] = orient;
    A.iSeed.array[i] = p.seed;
  }

  get particleCount() { return this.emitters.reduce((s, e) => s + e.particles.length, 0); }
  get busy() { return this.emitters.length > 0; }

  clear() {
    this.emitters = [];
    for (const b of this.batches.values()) b.geometry.instanceCount = 0;
  }
  dispose() {
    this.clear();
    for (const b of this.batches.values()) { b.dispose(); this.root.remove(b.mesh); }
    this.batches.clear();
    for (const t of this.textures.values()) t.dispose();
    this.textures.clear();
    this.scene.remove(this.root);
  }
}

function vfxSphere() {
  const z = Math.random() * 2 - 1; const a = Math.random() * Math.PI * 2; const r = Math.sqrt(1 - z * z);
  return new THREE.Vector3(r * Math.cos(a), z, r * Math.sin(a));
}
function vfxBasis(axis) {
  const ref = Math.abs(axis.y) < 0.9 ? VFX_UP : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(axis, ref).normalize();
  const v = new THREE.Vector3().crossVectors(axis, u).normalize();
  return { u, v };
}
