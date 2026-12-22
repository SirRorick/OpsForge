// ---------------------------------------------------------------------------
// themestage.js — what a theme will look like, before it goes anywhere
// ---------------------------------------------------------------------------
// The studio's preview column, in two views over one canvas of its own:
//
//   Effects       the eight effects played where the game plays them: a death
//                 and a body hit on the game's own handgun bot (shots cast at
//                 its model, so a headshot lands on its head), impacts on a wall whose
//                 material follows the variant, tracers and muzzle flashes from
//                 a gun eight metres off at a fire rate you set, an explosion
//                 of the radius you set, and a rocket flying at 8 m/s with its
//                 booster lighting 0.7 s after launch. Team colours switch
//                 between blue, orange and neutral; play, loop and slow motion;
//                 the effect's budget and what the Manager would thin.
//   Guns & gear   the six guns and four pieces of gear on a turntable that
//                 turns all the way round, wearing the theme's surfaces part by
//                 part: finish, colour, shine, patterns, edge and tint, the ammo
//                 counter, the two holograms, and the kill confirm.
//
// The models are the game's own prefabs, loaded through the viewport; the
// finishes, patterns and holograms are OpsForge's approximations of what the
// theme guide describes. A preview, not the headset.
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Vfx } from './vfx.js';
import { thSpriteMask } from './themesdf.js';
import {
  TH_EFFECTS, TH_EFFECT_ORDER, TH_TEAM_PREVIEW, TH_GEAR_OWN, TH_HOLOGRAM_STOCK, TH_KILL_STOCK, TH_PATTERN_TILE,
  TH_PAINT_BLOCKS, TH_RELIEF_BLOCKS,
} from './themeschema.js';
import { twLayerSays, twVariant } from './themewords.js';

export const TS_ITEMS = [
  ['handgun', 'Handgun', 'Handgun'], ['smg', 'SMG', 'SMG'], ['shotgun', 'Shotgun', 'Shotgun'], ['sniper', 'Sniper', 'Sniper'],
  ['rpg', 'RPG', 'RPG'], ['minigun', 'Minigun', 'Minigun'], ['grenade', 'Grenade', 'Grenade'], ['flashbang', 'Flashbang', 'Flashbang'],
  ['healthpack', 'Health pack', 'Healthpack'], ['shield', 'Riot shield', 'RiotShield'],
];
const TS_PART_WORDS = { frame: 'Frame', grip: 'Grip', magazine: 'Magazine', fittings: 'Fittings', sights: 'Sights', ammo: 'Ammo', body: 'Body' };
const TS_FINISH_WORDS = { metal: 'polished metal', lacquer: 'glossy paint', natural: 'its own texture', stock: 'the game\'s own look' };
const TS_GEAR = new Set(['grenade', 'flashbang', 'healthpack', 'shield']);
// Which theme part each of a prefab's nodes is, by the node's path. The first
// rule that matches wins; `frame` on a gun splits into frame and grip by how
// coloured the original texel is, since the two share one mesh and one texture.
const TS_PART_RULES = {
  handgun: [['counter', /AmmoCounter/i], ['magazine', /MagazineModel/i], ['fittings', /Hammer|Hinge|Trigger/i], ['sights', /Laser/i], ['ammo', /Bullet_/i], ['frame', /./]],
  smg: [['counter', /AmmoCounter/i], ['magazine', /Magazine/i], ['fittings', /Trigger|ChamberCap/i], ['ammo', /Bullet|Shell/i], ['frame', /./]],
  shotgun: [['counter', /AmmoCounter/i], ['grip', /Fore_?arm/i], ['fittings', /BarrelCover|LoadingPort|Trigger|Clip/i], ['sights', /Sight|Laser/i], ['frame', /./]],
  sniper: [['counter', /AmmoCounter/i], ['lens', /ScopeLens/i], ['magazine', /Magazine/i], ['fittings', /Trigger|ChamberCap/i], ['ammo', /Shell|Bullet/i], ['frame', /./]],
  rpg: [['counter', /AmmoCounter/i], ['fittings', /Hammer|Trigger|Propeller|Fin/i], ['ammo', /Rocket/i], ['sights', /Laser/i], ['frame', /./]],
  minigun: [['fittings', /Ejector|Injector|Cable|Trigger|Tube/i], ['ammo', /Pouch|BulletString/i], ['frame', /./]],
  grenade: [['fittings', /Handle|Pin/i], ['body', /./]],
  flashbang: [['body', /./]],
  healthpack: [['keep', /Crystal|Glass|Liquid/i], ['body', /./]],
  shield: [['body', /./]],
};
const TS_GRIP_IN_FRAME = new Set(['handgun', 'smg', 'sniper', 'rpg', 'minigun']);
const TS_VARIANT_WALL = { concrete: 0x8a8781, metal: 0x6f7880, wood: 0x8a6440, glass: 0x9fc9d8, plastic: 0x3a6fa0 };
const TS_FIRE_RATE = { handgun: 3, smg: 12, shotgun: 2, sniper: 1, minigun: 15, rpg: 1 };
// Where the camera starts for each effect: small, quick ones close up.
const TS_DEFAULT_VIEW = { muzzle_flash: 'close', body_hit: 'close', bullet_impact: '1', bullet_tracer: 'side', player_death: '5', explosion: '15', rocket_trail: 'side', rocket_ignition: 'side' };
// The handgun bot stands with its pistol raised 54° off its own forward axis
// (+Z): measured off the model, the gun and the head both lie that way from
// the hips. Turned by that much, it looks and aims down the range at the shooter.
const TS_NPC_YAW = 54 * Math.PI / 180;

const tsEl = (tag, props = {}, ...kids) => {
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

/** A surface block for one item: `gun`/`gear` laid under `gun.<item>`, part by part. */
export function tsSurfaceFor(surfaces, item) {
  const gear = TS_GEAR.has(item);
  const base = surfaces?.[gear ? 'gear' : 'gun'] || {};
  const own = surfaces?.[`${gear ? 'gear' : 'gun'}.${item}`] || {};
  const parts = {};
  for (const k of new Set([...Object.keys(base.parts || {}), ...Object.keys(own.parts || {})])) {
    parts[k] = { ...(base.parts?.[k] || {}), ...(own.parts?.[k] || {}) };
  }
  return { ...base, ...own, parts, counter: { ...(base.counter || {}), ...(own.counter || {}) } };
}

/**
 * A pattern drawn into a tiling canvas, `tile` metres a side. Paint blocks
 * colour it, relief blocks shade it; both follow the theme guide's block list
 * loosely, which is all a preview needs.
 */
export function tsPatternCanvas(pattern, shapes = {}, px = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d');
  const tile = Math.min(TH_PATTERN_TILE.max, Math.max(TH_PATTERN_TILE.min, Number(pattern?.tile) || TH_PATTERN_TILE.def));
  const m = px / tile; // pixels per metre
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const b of Array.isArray(pattern?.blocks) ? pattern.blocks : []) {
    const def = TH_PAINT_BLOCKS[b.add] || TH_RELIEF_BLOCKS[b.add];
    if (!def) continue;
    const relief = !!TH_RELIEF_BLOCKS[b.add];
    const size = Math.max(1, (Number(b.size) || def.size || 0.004) * m);
    const spacing = Math.max(size * 1.2, (Number(b.spacing) || (def.size || 0.004) * 3) * m);
    const cols = (Array.isArray(b.colors) ? b.colors : b.color ? [b.color] : []).filter((x) => /^#[0-9a-f]{6}$/i.test(x));
    const colour = (i = 0) => (relief ? (i % 2 ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)') : cols.length ? cols[i % cols.length] : 'rgba(0,0,0,0.6)');
    g.save();
    g.globalAlpha = b.amount !== undefined ? Math.max(0, Math.min(1, b.amount)) : 1;
    if (b.as === 'engrave') g.globalCompositeOperation = 'multiply';
    if (b.as === 'glow') g.globalCompositeOperation = 'lighter';
    const angle = THREE.MathUtils.degToRad(Number(b.angle) || 0);
    const rotated = (fn) => { g.save(); g.translate(px / 2, px / 2); g.rotate(angle); g.translate(-px, -px); fn(px * 2); g.restore(); };
    switch (b.add) {
      case 'stripes': case 'lines': case 'grooves':
        rotated((w) => { g.fillStyle = colour(); for (let x = 0; x < w; x += spacing) g.fillRect(x, 0, size, w); });
        break;
      case 'grid':
        rotated((w) => { g.fillStyle = colour(); for (let x = 0; x < w; x += spacing) { g.fillRect(x, 0, size, w); g.fillRect(0, x, w, size); } });
        break;
      case 'checks':
        rotated((w) => { for (let y = 0, r = 0; y < w; y += size, r++) for (let x = 0, k = 0; x < w; x += size, k++) { if ((r + k) % 2) { g.fillStyle = colour(r + k); g.fillRect(x, y, size, size); } } });
        break;
      case 'dots':
        g.fillStyle = colour();
        for (let y = spacing / 2; y < px; y += spacing) for (let x = spacing / 2; x < px; x += spacing) { g.beginPath(); g.arc(x, y, size / 2, 0, Math.PI * 2); g.fill(); }
        break;
      case 'speckle': case 'sandblast': case 'scratches': {
        const n = Math.round((b.density ?? 0.5) * (b.add === 'sandblast' ? 6000 : 1500));
        for (let i = 0; i < n; i++) {
          g.fillStyle = colour(i);
          const x = rnd() * px, y = rnd() * px;
          if (b.add === 'scratches') { g.fillRect(x, y, size * 6 + rnd() * 20, 1); } else g.fillRect(x, y, size, size);
        }
        break;
      }
      case 'camo':
        for (let i = 0; i < 18 * (b.density ?? 0.5) + 4; i++) {
          g.fillStyle = colour(i);
          g.beginPath();
          const x = rnd() * px, y = rnd() * px, r = size * (0.6 + rnd());
          for (let a = 0; a <= 12; a++) { const t = (a / 12) * Math.PI * 2; const rr = r * (0.7 + 0.3 * Math.sin(t * 3 + i)); g.lineTo(x + Math.cos(t) * rr, y + Math.sin(t) * rr); }
          g.fill();
          for (const [dx, dy] of [[px, 0], [-px, 0], [0, px], [0, -px]]) { g.save(); g.translate(dx, dy); g.fill(); g.restore(); }
        }
        break;
      case 'waves':
        rotated((w) => {
          g.strokeStyle = colour(); g.lineWidth = size;
          for (let y = 0; y < w; y += spacing || size * 4) { g.beginPath(); for (let x = 0; x <= w; x += 4) g.lineTo(x, y + Math.sin(x / (size * 6)) * size * 3 * (0.5 + (b.wobble ?? 0.5))); g.stroke(); }
        });
        break;
      case 'print': {
        const mask = thSpriteMask({ shape: b.shape || 'star', softness: 0.1 }, shapes, 64);
        const sc = document.createElement('canvas'); sc.width = sc.height = 64;
        const sg = sc.getContext('2d'); const img = sg.createImageData(64, 64);
        const rgb = new THREE.Color(cols[0] || '#000000');
        for (let i = 0; i < 64 * 64; i++) { img.data[i * 4] = rgb.r * 255; img.data[i * 4 + 1] = rgb.g * 255; img.data[i * 4 + 2] = rgb.b * 255; img.data[i * 4 + 3] = mask[i]; }
        sg.putImageData(img, 0, 0);
        const n = Math.max(1, Math.min(24, b.count || 6));
        for (let i = 0; i < n; i++) {
          g.save(); g.translate(rnd() * px, rnd() * px); if (!b.upright) g.rotate(rnd() * Math.PI * 2);
          g.drawImage(sc, -size / 2, -size / 2, size, size); g.restore();
        }
        break;
      }
      case 'circuit':
        g.strokeStyle = colour(); g.lineWidth = Math.max(1, size);
        for (let i = 0; i < 30 * (b.density ?? 0.5) + 6; i++) {
          let x = Math.round(rnd() * 16) * px / 16, y = Math.round(rnd() * 16) * px / 16;
          g.beginPath(); g.moveTo(x, y);
          for (let k = 0; k < 4; k++) { if (rnd() < 0.5) x += (rnd() < 0.5 ? -1 : 1) * px / 8; else y += (rnd() < 0.5 ? -1 : 1) * px / 8; g.lineTo(x, y); }
          g.stroke(); g.fillStyle = colour(); g.fillRect(x - 2, y - 2, 4, 4);
        }
        break;
      case 'brushed':
        rotated((w) => { for (let y = 0; y < w; y += 1) { g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'; g.fillRect(0, y, w, 1); } });
        break;
      case 'hammered':
        for (let i = 0; i < 120; i++) {
          const x = rnd() * px, y = rnd() * px; const r = size * (0.5 + rnd());
          const gr = g.createRadialGradient(x - r / 3, y - r / 3, 0, x, y, r);
          gr.addColorStop(0, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0.2)');
          g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        }
        break;
      case 'knurl':
        g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
        for (let d = -px; d < px * 2; d += size * 2) { g.beginPath(); g.moveTo(d, 0); g.lineTo(d + px, px); g.stroke(); g.beginPath(); g.moveTo(d, px); g.lineTo(d + px, 0); g.stroke(); }
        break;
      case 'weave':
        for (let y = 0, r = 0; y < px; y += size, r++) for (let x = 0, k = 0; x < px; x += size, k++) {
          g.fillStyle = (r + k) % 2 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.2)'; g.fillRect(x, y, size, size);
        }
        break;
      default: break;
    }
    g.restore();
  }
  return { canvas: c, tile };
}

/** The kill confirm: a ring bursting out and a crosshair popping in, under half a second. */
export function tsDrawKillConfirm(g, t, colors, cx, cy, size) {
  if (t < 0 || t > 0.5) return;
  const list = colors?.length ? colors : [TH_KILL_STOCK];
  const a = list[0];
  const b = list[1] || new THREE.Color(a).lerp(new THREE.Color('#ffffff'), 0.5).getStyle();
  const u = t / 0.5;
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = 1 - u;
  g.strokeStyle = a;
  g.lineWidth = size * 0.08 * (1 - u) + 1;
  g.beginPath(); g.arc(cx, cy, size * (0.3 + 0.9 * Math.sqrt(u)), 0, Math.PI * 2); g.stroke();
  const pop = Math.min(1, u * 4);
  g.strokeStyle = b;
  g.lineWidth = Math.max(2, size * 0.06);
  const r1 = size * 0.12 * pop, r2 = size * 0.42 * pop;
  for (let k = 0; k < 4; k++) {
    const ang = Math.PI / 4 + (k * Math.PI) / 2;
    g.beginPath(); g.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1); g.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2); g.stroke();
  }
  g.restore();
}

/** A material that draws a part as one of the theme's holograms. */
export function tsHologramMaterial(spec, size = 1) {
  const cols = (spec?.colors?.length ? spec.colors : [TH_HOLOGRAM_STOCK]).map((c) => new THREE.Color(c));
  const c1 = cols[0], c2 = cols[1] || cols[0].clone().multiplyScalar(0.6), c3 = cols[2] || cols[0].clone().lerp(new THREE.Color('#ffffff'), 0.5);
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uA: { value: c1 }, uB: { value: c2 }, uC: { value: c3 },
      uGrid: { value: (spec?.grid ?? 33) / Math.max(0.05, size) }, uOpacity: { value: spec?.opacity ?? 0.8 } },
    vertexShader: 'varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vP = position; vN = normalize(normalMatrix*normal); vV = normalize(-(viewMatrix*w).xyz); gl_Position = projectionMatrix*viewMatrix*w; }',
    fragmentShader: `uniform float uTime; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform float uGrid; uniform float uOpacity;
      varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main(){
        float sh = 0.5 + 0.5*sin(uTime*3.0 + vP.y*24.0);
        vec3 col = mix(uA, uB, sh);
        vec3 g = abs(fract(vP*uGrid) - 0.5);
        float line = 1.0 - smoothstep(0.0, 0.06, min(min(g.x, g.y), g.z));
        col = mix(col, uC*2.0, line);
        float rim = pow(1.0 - abs(dot(vN, vV)), 2.0);
        gl_FragColor = vec4(col, uOpacity*(0.35 + 0.65*rim + line*0.5));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

/**
 * Put a theme's surface on a part's material. Returns a new material (the
 * original is never changed). `ctx.grip` is the grip's part when the grip shares
 * this mesh: the two are told apart by how coloured the original texel is.
 */
export function tsSurfaceMaterial(orig, part, partName, surface, item, ctx) {
  const gear = TS_GEAR.has(item);
  const src = Array.isArray(orig) ? orig[0] : orig;
  const colourOf = (pp, name) => {
    if (!pp) return null;
    let c = pp.color;
    if (gear && c === 'own') c = name === 'fittings' ? TH_GEAR_OWN.steel : TH_GEAR_OWN[item] || TH_GEAR_OWN.steel;
    const fin = pp.finish ?? (c ? 'metal' : undefined);
    return (fin === 'metal' || fin === 'lacquer') && c ? { c, fin, shine: pp.shine ?? 0.5 } : null;
  };
  const own = colourOf(part, partName);
  const grip = ctx.grip ? colourOf(ctx.grip, 'grip') : null;
  const split = !!ctx.grip;
  // The theme guide: a stock part is the game's look untouched; the outline
  // glow runs along finished (metal or lacquer) parts; the grade is multiplied
  // over the whole gun, last.
  const stock = part?.finish === 'stock' && (!split || ctx.grip?.finish === 'stock');
  const grade = surface.tint && !gear && !stock ? new THREE.Color(1, 1, 1).lerp(new THREE.Color(surface.tint), surface.tint_amount ?? 0.5) : null;
  let m;
  if (own) {
    m = own.fin === 'metal'
      ? new THREE.MeshStandardMaterial({ color: split ? 0xffffff : own.c, metalness: 1, roughness: 1 - 0.9 * own.shine })
      : new THREE.MeshPhysicalMaterial({ color: split ? 0xffffff : own.c, metalness: 0.05, roughness: 0.5, clearcoat: 1, clearcoatRoughness: 1 - own.shine });
    if (split && src?.map) m.map = src.map;
    if (ctx.envMap) m.envMap = ctx.envMap;
  } else {
    m = src?.clone ? src.clone() : new THREE.MeshStandardMaterial({ color: 0x888888 });
  }
  if (grade && m.color) m.color.multiply(grade);
  if (stock) return m;
  const tex = part?.pattern && part.pattern !== 'none' ? ctx.patternTexture(part.pattern) : null;
  const edge = surface.edge && (own || grip) ? new THREE.Color(surface.edge) : null;
  if ((tex || (split && (own || grip)) || edge) && m.isMeshStandardMaterial) {
    const scale = part?.pattern_scale ?? 1;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uPat = { value: tex?.texture || null };
      sh.uniforms.uTile = { value: (tex?.tile || 0.1) * scale };
      sh.uniforms.uEdge = { value: edge || new THREE.Color(0) };
      sh.uniforms.uEdgeAmt = { value: edge ? surface.edge_amount ?? 0.4 : 0 };
      sh.uniforms.uFrame = { value: new THREE.Color(own?.c || '#000000') };
      sh.uniforms.uFrameOn = { value: split && own ? 1 : 0 };
      sh.uniforms.uGrip = { value: new THREE.Color(grip?.c || '#000000') };
      sh.uniforms.uGripOn = { value: split && grip ? 1 : 0 };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObjP; varying vec3 vObjN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjP = position; vObjN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vObjP; varying vec3 vObjN; uniform sampler2D uPat; uniform float uTile; uniform vec3 uEdge; uniform float uEdgeAmt;
        uniform vec3 uFrame; uniform float uFrameOn; uniform vec3 uGrip; uniform float uGripOn;`)
        .replace('#include <map_fragment>', `#include <map_fragment>
        ${split ? `{ vec3 tx = diffuseColor.rgb; float mx = max(tx.r, max(tx.g, tx.b)); float mn = min(tx.r, min(tx.g, tx.b));
          float sat = mx > 0.001 ? (mx - mn) / mx : 0.0; float w = smoothstep(0.18, 0.38, sat);
          float lum = dot(tx, vec3(0.299, 0.587, 0.114));
          vec3 fc = uFrameOn > 0.5 ? uFrame * (0.35 + 0.9 * lum) : tx;
          vec3 gc = uGripOn > 0.5 ? uGrip * (0.35 + 0.9 * lum) : tx;
          diffuseColor.rgb = mix(fc, gc, w); }` : ''}
        ${tex ? `{ vec3 an = abs(normalize(vObjN)); an /= (an.x + an.y + an.z);
          vec4 px = texture2D(uPat, vObjP.yz / uTile); vec4 py = texture2D(uPat, vObjP.xz / uTile); vec4 pz = texture2D(uPat, vObjP.xy / uTile);
          vec4 pp = px * an.x + py * an.y + pz * an.z; diffuseColor.rgb = mix(diffuseColor.rgb, pp.rgb, pp.a); }` : ''}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float fr = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 4.0); totalEmissiveRadiance += uEdge * fr * uEdgeAmt * 1.2; }`);
    };
    m.customProgramCacheKey = () => `ts|${!!tex}|${split}|${!!edge}`;
  }
  return m;
}

/** A pattern's tiling texture, kept in `cache` by the pattern and the shapes it prints. */
export function tsPatternTexture(checked, name, cache) {
  const pat = checked?.patterns?.[name];
  if (!pat) return null;
  const keyp = JSON.stringify([pat, checked?.shapes]);
  if (!cache.has(keyp)) {
    const { canvas: pc, tile } = tsPatternCanvas(pat, checked?.shapes || {});
    const t = new THREE.CanvasTexture(pc);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    cache.set(keyp, { texture: t, tile });
  }
  return cache.get(keyp);
}

/**
 * An item's parts (from the viewport's weaponParts) as one group, dressed in a
 * checked theme's surfaces, centred on its own bounding box. Used by the stage's
 * turntable and by the play test's gun in hand.
 */
export function tsDressParts(parts, item, checked, { envMap = null, hologram = null, patternCache = new Map() } = {}) {
  const g = new THREE.Group();
  if (!parts?.length) {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.3), new THREE.MeshStandardMaterial({ color: 0x777777 })));
    g.userData.stand = true;
    return g;
  }
  const surface = tsSurfaceFor(checked?.surfaces, item);
  const rules = TS_PART_RULES[item] || [['frame', /./]];
  const box = new THREE.Box3();
  for (const p of parts) {
    p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox);
  }
  const size = box.getSize(new THREE.Vector3()).length();
  const patternTexture = (name) => tsPatternTexture(checked, name, patternCache);
  for (const p of parts) {
    const name = (rules.find(([, re]) => re.test(p.path)) || ['frame'])[0];
    let mat;
    if (hologram) mat = tsHologramMaterial(hologram, size);
    else if (name === 'counter') mat = tsCounterMaterial(surface.counter);
    else if (name === 'keep' || name === 'lens') mat = p.material;
    else {
      const gripInside = name === 'frame' && TS_GRIP_IN_FRAME.has(item) ? (surface.parts.grip || null) : null;
      mat = tsSurfaceMaterial(p.material, surface.parts[name], name, surface, item, { envMap, patterns: checked?.patterns, patternTexture, grip: gripInside });
    }
    const mesh = new THREE.Mesh(p.geometry, mat);
    mesh.userData.part = name;
    g.add(mesh);
  }
  const centre = box.getCenter(new THREE.Vector3());
  g.children.forEach((m) => m.position.sub(centre));
  g.userData.size = size;
  g.userData.box = box;
  // The prefab's own muzzle, and the front it gives: every gun points along +Z.
  if (parts.muzzle) {
    g.userData.muzzle = parts.muzzle.clone().sub(centre);
    const m = g.userData.muzzle;
    g.userData.forward = Math.abs(m.x) > Math.abs(m.z) ? new THREE.Vector3(Math.sign(m.x), 0, 0) : new THREE.Vector3(0, 0, Math.sign(m.z) || 1);
  } else g.userData.forward = new THREE.Vector3(0, 0, 1);
  return g;
}

/** The turn about Y that points a dressed item's front down -Z (the way a player looks). */
export function tsFacingForward(g) {
  const f = g.userData.forward || new THREE.Vector3(0, 0, 1);
  return Math.PI - Math.atan2(f.x, f.z);
}

/** A dressed item's muzzle in world space, or null when its prefab marks none. */
export function tsMuzzleWorld(g) {
  if (!g.userData.muzzle) return null;
  g.updateWorldMatrix(true, false);
  return g.userData.muzzle.clone().applyMatrix4(g.matrixWorld);
}

/**
 * Build the stage in `host`. `deps.vp` is the viewport (for the game's models).
 * Returns { setTheme, setView, setEffect, show, hide, dispose }.
 */
export function createThemeStage(host, deps) {
  const canvas = tsEl('canvas', { className: 'ts-canvas' });
  const overlay = tsEl('canvas', { className: 'ts-overlay' });
  const ui = tsEl('div', { className: 'ts-ui' });
  const side = tsEl('div', { className: 'ts-side scroll' });
  host.append(canvas, overlay, ui, side);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1218);
  scene.fog = new THREE.Fog(0x0b1218, 25, 60);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.03, 200);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  scene.add(new THREE.HemisphereLight(0x9fc4e0, 0x1a2028, 1.6));
  const key = new THREE.DirectionalLight(0xfff2df, 2.2);
  key.position.set(6, 12, 5);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x7fa8c9, 0.6);
  fill.position.set(-6, 4, -4);
  scene.add(fill);
  // A small room to reflect, so a metal finish has something in it.
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x30404c);
  const lamp = (c, x, y, z, s) => { const b = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), new THREE.MeshBasicMaterial({ color: c })); b.position.set(x, y, z); envScene.add(b); };
  lamp(0xffffff, 0, 6, 0, 3); lamp(0xffe6c0, 5, 2, 3, 2); lamp(0x6fa8ff, -5, 1, -3, 2); lamp(0x101418, 0, -5, 0, 8);
  const envMap = pm.fromScene(envScene, 0.04).texture;

  const grid = new THREE.GridHelper(40, 40, 0x2a3a46, 0x18232c);
  scene.add(grid);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x121b22, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.002;
  scene.add(floor);

  // -- the effects set ---------------------------------------------------------
  const fxSet = new THREE.Group();
  scene.add(fxSet);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x8a8781, roughness: 0.85 });
  const wall = new THREE.Mesh(new THREE.BoxGeometry(7, 3.2, 0.25), wallMat);
  wall.position.set(0, 1.6, -3);
  fxSet.add(wall);
  // The game's handgun bot, without its spawner's hologram base; a plain
  // figure stands in until it loads, or if the game's models are not here.
  const mannequin = new THREE.Group();
  const standIn = tsMannequin();
  mannequin.add(standIn);
  fxSet.add(mannequin);
  let npc = null;
  let headAt = null;
  deps.vp._loadFigure?.('HandgunBotSpawner').then((built) => {
    if (!built) return;
    npc = new THREE.Mesh(built.geometry, built.materials);
    npc.rotation.y = TS_NPC_YAW;
    // The middle of the head, in the model's own space: the mean of its top 20 cm.
    const p = built.geometry.attributes.position;
    const top = built.geometry.boundingBox?.max.y ?? 1.8;
    const sum = new THREE.Vector3();
    let n = 0;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > top - 0.2) { sum.x += p.getX(i); sum.y += p.getY(i); sum.z += p.getZ(i); n++; }
    headAt = n ? sum.divideScalar(n) : null;
    mannequin.remove(standIn);
    mannequin.add(npc);
    if (st.view === 'effects' && st.effect === 'body_hit' && st.variant === 'head') frameEffect();
  }).catch(() => {});
  const target = () => npc || standIn;
  /** The head's middle in the world, or null before the bot has loaded. */
  const headWorld = () => { if (!npc || !headAt) return null; mannequin.updateMatrixWorld(true); return npc.localToWorld(headAt.clone()); };
  const shooter = new THREE.Group();
  shooter.position.set(0.25, 1.35, 8);
  fxSet.add(shooter);
  const gunHolder = new THREE.Group();
  shooter.add(gunHolder);
  const rocket = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.5, 10).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5a6a50, metalness: 0.3, roughness: 0.6 }));
  rocket.visible = false;
  fxSet.add(rocket);

  // -- the turntable -------------------------------------------------------------
  const turn = new THREE.Group();
  turn.visible = false;
  scene.add(turn);
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 0.06, 48), new THREE.MeshStandardMaterial({ color: 0x1c2832, roughness: 0.6, metalness: 0.2 }));
  plinth.position.y = 0.97;
  turn.add(plinth);
  const spin = new THREE.Group();
  spin.position.y = 1.25;
  turn.add(spin);

  const vfx = new Vfx(scene);
  // Bullets bounce off the wall the impacts land on, as well as the floor.
  const wallFace = { point: new THREE.Vector3(0, 0, -2.875), normal: new THREE.Vector3(0, 0, 1), within: (q) => Math.abs(q.x) < 3.5 && q.y < 3.2 };
  const st = {
    view: 'effects', effect: 'player_death', variant: null, team: 'blue', loop: true, slow: 1, radius: 3, rate: 3,
    checked: null, item: 'handgun', autoSpin: true, hologram: null, showCounter: true, next: 0, clock: 0,
    shotAt: 0, rocketFlight: null, killT: -1, deadUntil: 0, visible: false, distance: null,
    focus: null, solo: false,
  };
  const patternCache = new Map();

  // -- gun models ------------------------------------------------------------------
  const partsCache = new Map();
  async function partsOf(item) {
    const model = TS_ITEMS.find((x) => x[0] === item)?.[2];
    if (!model) return [];
    if (!partsCache.has(item)) partsCache.set(item, deps.vp.weaponParts(model).catch(() => []));
    return partsCache.get(item);
  }
  /** A group holding an item's parts, dressed in the theme's surfaces. */
  async function dressed(item, { hologram = null } = {}) {
    return tsDressParts(await partsOf(item), item, st.checked, { envMap, hologram, patternCache });
  }

  // The muzzle the prefab marks; failing that, the front end of the gun along
  // its length.
  function muzzleOf(group) {
    const marked = tsMuzzleWorld(group);
    if (marked) return marked;
    const b = new THREE.Box3().setFromObject(group);
    const s = b.getSize(new THREE.Vector3());
    const c = b.getCenter(new THREE.Vector3());
    return s.z >= s.x ? new THREE.Vector3(c.x, c.y + s.y * 0.15, b.min.z) : new THREE.Vector3(b.min.x, c.y + s.y * 0.15, c.z);
  }

  let gunToken = 0;
  async function placeShooterGun() {
    const token = ++gunToken;
    const g = TS_FIRE_RATE[st.variant] !== undefined ? st.variant : 'handgun';
    const built = await dressed(g === 'minigun' ? 'minigun' : g);
    if (token !== gunToken) return;
    gunHolder.clear();
    // Point the muzzle down the range (-Z).
    built.rotation.y = tsFacingForward(built);
    gunHolder.add(built);
  }

  let turnToken = 0;
  async function placeTurntable() {
    const token = ++turnToken;
    const built = await dressed(st.item, { hologram: st.hologram ? (st.checked?.surfaces?.[st.hologram] || {}) : null });
    if (token !== turnToken) return;
    spin.clear();
    const sz = built.userData.size || 0.5;
    built.scale.setScalar(Math.min(4, 0.9 / Math.max(0.1, sz)));
    spin.add(built);
    frameTurntable();
  }
  function frameTurntable() {
    controls.target.set(0, 1.25, 0);
    camera.position.set(0.9, 1.55, 1.25);
    controls.update();
  }

  // -- views -------------------------------------------------------------------------
  const distanceFor = () => st.distance || TS_DEFAULT_VIEW[st.effect] || '5';
  function frameEffect() {
    const at = effectPoint();
    const dist = distanceFor();
    if (dist === 'shooter') { camera.position.set(1.1, 1.75, 10.5); controls.target.copy(at); }
    else if (dist === 'side') { camera.position.set(at.x + 7, 1.8, at.z + 1); controls.target.copy(at); }
    else if (dist === 'close') {
      // Side-on and near, so a 0.2 m flash or a hit fills the picture.
      const off = st.effect === 'muzzle_flash' ? [1.1, 0.12, -0.35] : st.effect === 'body_hit' ? [1.2, 0.25, 2.1] : [1.8, 0.12, 0.9];
      camera.position.copy(at).add(new THREE.Vector3(...off));
      controls.target.copy(at);
    }
    else {
      const d = Number(dist);
      const dir = new THREE.Vector3(0.35, 0.18, 1).normalize();
      camera.position.copy(at).addScaledVector(dir, d);
      controls.target.copy(at);
    }
    controls.update();
  }
  function effectPoint() {
    switch (st.effect) {
      case 'bullet_impact': case 'bullet_tracer': return new THREE.Vector3(0, 1.3, -2.87);
      case 'muzzle_flash': { const g = gunHolder.children[0]; return g ? muzzleOf(g) : shooter.position.clone(); }
      case 'explosion': return new THREE.Vector3(0, 0.6, 0);
      case 'rocket_trail': case 'rocket_ignition': return new THREE.Vector3(0, 1.3, 3);
      case 'body_hit': return st.variant === 'head' ? (headWorld() || new THREE.Vector3(0, 1.6, 0)) : new THREE.Vector3(0, 1.2, 0.1);
      default: return new THREE.Vector3(0, 1.2, 0);
    }
  }

  function arrange() {
    const fx = st.view === 'effects';
    fxSet.visible = fx;
    turn.visible = !fx;
    grid.visible = fx;
    mannequin.visible = fx && ['player_death', 'body_hit', 'explosion'].includes(st.effect);
    gunHolder.visible = fx && ['bullet_tracer', 'muzzle_flash', 'bullet_impact', 'body_hit'].includes(st.effect);
    // The wall is what bullets land on; for anything else it is only in the way.
    wall.visible = ['bullet_impact', 'bullet_tracer'].includes(st.effect);
    wallMat.color.setHex(TS_VARIANT_WALL[st.effect === 'bullet_impact' ? (st.variant || 'concrete') : 'concrete']);
    vfx.walls = wall.visible ? [wallFace] : [];
    if (fx) { placeShooterGun().then(() => frameEffect()); frameEffect(); } else placeTurntable();
    vfx.clear();
    st.next = 0;
    renderSide();
  }

  // -- playing ---------------------------------------------------------------------------
  const anchorsFor = () => {
    const muzzle = gunHolder.children[0] ? muzzleOf(gunHolder.children[0]) : shooter.position.clone();
    return { muzzle, chest: new THREE.Vector3(0, 1.3, 0), floor: new THREE.Vector3(0, 0, 0), center: new THREE.Vector3(0, 0.6, 0) };
  };
  // The layer being edited, when "Only this layer" is ticked: for the effect on the bench only.
  const onlyFor = (base, variant) => {
    if (!st.solo || !st.focus || st.focus.layer === null || st.focus.layer === undefined) return null;
    const [fb, fv] = String(st.focus.effect || '').split('.');
    return fb === base && (fv || null) === (variant || null) ? st.focus.slot ?? null : null;
  };
  const play = (base, variant, anchors, opts) => vfx.play(base, variant, anchors, { ...opts, only: onlyFor(base, variant) });
  /**
   * Where a shot from `from` at `aim` meets the bot, and the surface's normal
   * there. With `near`, the first surface within that many metres of the aim
   * point, so a head shot lands on the head and not on the pistol held up in
   * front of it.
   */
  function castAtTarget(from, aim, near = 0) {
    const ray = new THREE.Raycaster(from, aim.clone().sub(from).normalize(), 0, 30);
    mannequin.updateMatrixWorld(true);
    const all = ray.intersectObject(target(), true);
    const hit = (near ? all.find((h) => h.point.distanceTo(aim) < near) : null) || all[0];
    if (!hit) return { hit: aim, normal: new THREE.Vector3(0, 0, 1) };
    const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 0, 1);
    if (n.dot(ray.ray.direction) > 0) n.negate();
    return { hit: hit.point, normal: n };
  }
  function fire() {
    shooter.updateMatrixWorld(true);
    const A = anchorsFor();
    const e = st.effect;
    const v = st.variant;
    const team = st.team;
    if (e === 'player_death') {
      play('player_death', v, A, { team, shot: new THREE.Vector3(0, 0, -1) });
      mannequin.visible = false;
      st.deadUntil = st.clock + 1.6;
      return 2.4;
    }
    if (e === 'body_hit') {
      // Aim at the head or the chest of the model and take the point the shot meets.
      const top = new THREE.Box3().setFromObject(target()).max.y || 1.8;
      const head = headWorld() || new THREE.Vector3(0, top - 0.11, 0);
      const aim = v === 'head'
        ? head.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.05, 0))
        : new THREE.Vector3((Math.random() - 0.5) * 0.22, top * 0.68 + (Math.random() - 0.5) * 0.2, 0);
      const { hit, normal } = castAtTarget(A.muzzle, aim, v === 'head' ? 0.2 : 0);
      const shot = hit.clone().sub(A.muzzle).normalize();
      play('bullet_tracer', 'handgun', { muzzle: A.muzzle, hit }, { team, shot });
      play('body_hit', v, { hit }, { team, shot, normal });
      return 0.9;
    }
    if (e === 'bullet_impact') {
      const hit = new THREE.Vector3((Math.random() - 0.5) * 2, 0.6 + Math.random() * 1.6, -2.87);
      const shot = hit.clone().sub(A.muzzle).normalize();
      play('bullet_impact', v, { hit }, { team, shot, normal: new THREE.Vector3(0, 0, 1) });
      return 0.7;
    }
    if (e === 'bullet_tracer' || e === 'muzzle_flash') {
      const gun = v && TS_FIRE_RATE[v] !== undefined ? v : 'handgun';
      const pellets = gun === 'shotgun' ? 10 : 1;
      for (let i = 0; i < pellets; i++) {
        const hit = new THREE.Vector3((Math.random() - 0.5) * (gun === 'shotgun' ? 1.2 : 0.3), 1.3 + (Math.random() - 0.5) * (gun === 'shotgun' ? 0.9 : 0.2), -2.87);
        const shot = hit.clone().sub(A.muzzle).normalize();
        play('bullet_tracer', gun, { muzzle: A.muzzle, hit }, { team, shot });
        if (i === 0) play('muzzle_flash', gun, { muzzle: A.muzzle }, { team, shot });
        // The impacts are the wall's business, not the muzzle flash's: left out while a muzzle flash is looked at close.
        if (!(e === 'muzzle_flash' && distanceFor() === 'close')) play('bullet_impact', 'concrete', { hit }, { team, shot, normal: new THREE.Vector3(0, 0, 1) });
      }
      return 1 / Math.max(0.2, st.rate);
    }
    if (e === 'explosion') {
      const r = st.radius;
      play('explosion', v, { center: new THREE.Vector3(0, 0.5, 0), floor: new THREE.Vector3(0, 0, 0) }, { team: 'neutral', radius: r });
      mannequin.visible = false;
      st.deadUntil = st.clock + 2;
      return 2.8;
    }
    // Rockets.
    rocket.position.set(0.25, 1.35, 8);
    rocket.lookAt(0, 1.3, -3);
    rocket.visible = true;
    const handle = play('rocket_trail', null, { rocket: rocket.position.clone() }, { team: 'neutral', follow: rocket });
    st.rocketFlight = { t: 0, handle, ignited: false };
    play('muzzle_flash', 'rpg', { muzzle: rocket.position.clone() }, { team, shot: new THREE.Vector3(0, 0, -1) });
    return 999;
  }
  function stepRocket(dt) {
    const f = st.rocketFlight;
    if (!f) return;
    f.t += dt;
    if (!f.ignited && f.t >= 0.7) {
      f.ignited = true;
      play('rocket_ignition', null, { rocket: rocket.position.clone() }, { team: 'neutral', follow: rocket, shot: new THREE.Vector3(0, 0, -1) });
    }
    rocket.position.z -= 8 * dt;
    if (rocket.position.z <= -2.85 || f.t > 5) {
      f.handle?.stop();
      rocket.visible = false;
      play('explosion', 'rocket', { center: rocket.position.clone(), floor: new THREE.Vector3(rocket.position.x, 0, rocket.position.z) }, { team: 'neutral', radius: 3 });
      st.rocketFlight = null;
      st.next = st.clock + 2.5;
    }
  }

  // -- the panel beside the picture ------------------------------------------------------------
  function renderUi() {
    ui.replaceChildren();
    const seg = (items, cur, set) => tsEl('span', { className: 'ts-seg' }, items.map(([k, label]) => tsEl('button', { type: 'button', className: k === cur ? 'on' : '', onclick: () => set(k) }, label)));
    if (st.view === 'effects') {
      const fxSel = tsEl('select', { title: 'Which effect, and which variant' });
      for (const e of TH_EFFECT_ORDER) {
        fxSel.append(tsEl('option', { value: `${e}|` }, TH_EFFECTS[e].label));
        for (const v of TH_EFFECTS[e].variants) fxSel.append(tsEl('option', { value: `${e}|${v}` }, `  ${TH_EFFECTS[e].label} · ${v}`));
      }
      fxSel.value = `${st.effect}|${st.variant || ''}`;
      fxSel.onchange = () => { const [e, v] = fxSel.value.split('|'); setEffect(e, v || null); };
      ui.append(fxSel,
        seg([['blue', 'Blue'], ['orange', 'Orange'], ['neutral', 'Neutral']], st.team, (t) => { st.team = t; renderUi(); }),
        tsEl('button', { type: 'button', className: 'btn', onclick: () => { st.next = 0; }, title: 'Play it now' }, 'Play'),
        tsEl('label', { className: 'sw', title: 'Play it again and again' }, tsEl('input', { type: 'checkbox', checked: st.loop, onchange: (e) => { st.loop = e.target.checked; } }), 'Loop'),
        seg([['1', 'Speed 1×'], ['0.25', '¼'], ['0.1', '⅒']], String(st.slow), (x) => { st.slow = Number(x); vfx.timeScale = st.slow; renderUi(); }),
        seg([['close', 'Close'], ['shooter', 'Shooter'], ['side', 'Side'], ['1', '1 m'], ['5', '5 m'], ['15', '15 m']], distanceFor(), (d) => { st.distance = d; frameEffect(); renderUi(); }));
      if (st.focus && st.focus.layer !== null && st.focus.layer !== undefined && String(st.focus.effect || '').split('.')[0] === st.effect) {
        ui.append(tsEl('label', { className: 'sw', title: 'Play only the layer you are editing, so you can see what each setting does to it' },
          tsEl('input', { type: 'checkbox', checked: st.solo, onchange: (e) => { st.solo = e.target.checked; st.next = st.clock; } }), `Only layer ${st.focus.layer + 1}`));
      }
      if (st.effect === 'bullet_tracer' || st.effect === 'muzzle_flash') {
        const r = tsEl('input', { type: 'range', min: 0.5, max: 15, step: 0.5, value: st.rate });
        const out = tsEl('b', {}, `${st.rate}/s`);
        r.oninput = () => { st.rate = Number(r.value); out.textContent = `${st.rate}/s`; };
        ui.append(tsEl('label', { className: 'ts-slider', title: 'Shots a second. Ten a second shows the piling-up a long-lived tracer causes.' }, 'Fire rate', r, out));
      }
      if (st.effect === 'explosion') {
        const r = tsEl('input', { type: 'range', min: 0.5, max: 12, step: 0.5, value: st.radius });
        const out = tsEl('b', {}, `${st.radius} m`);
        r.oninput = () => { st.radius = Number(r.value); out.textContent = `${st.radius} m`; };
        ui.append(tsEl('label', { className: 'ts-slider', title: 'The blast radius. The game scales an explosion written for 3 m by radius ÷ 3, held between half and double.' }, 'Radius', r, out));
      }
    } else {
      const sel = tsEl('select', { title: 'Which gun or piece of gear' });
      for (const [k, label] of TS_ITEMS) sel.append(tsEl('option', { value: k }, label));
      sel.value = st.item;
      sel.onchange = () => { st.item = sel.value; placeTurntable(); renderSide(); };
      ui.append(sel,
        tsEl('label', { className: 'sw', title: 'Turn it round, all 360°. Drag to turn it yourself.' }, tsEl('input', { type: 'checkbox', checked: st.autoSpin, onchange: (e) => { st.autoSpin = e.target.checked; } }), 'Turn'),
        seg([['', 'Model'], ['gun_hologram', 'Gun hologram'], ['map_hologram', 'Map hologram']], st.hologram || '', (h) => { st.hologram = h || null; placeTurntable(); renderUi(); }),
        tsEl('button', { type: 'button', className: 'btn ghost', title: 'Fire it: the muzzle flash and tracer this gun plays', onclick: () => fireTurntable() }, 'Fire'),
        tsEl('button', { type: 'button', className: 'btn ghost', title: 'Play the kill confirm, the sign a player gets for a kill', onclick: () => { st.killT = 0; } }, 'Kill confirm'));
    }
  }
  function fireTurntable() {
    const g = spin.children[0];
    if (!g || TS_GEAR.has(st.item)) return;
    turn.updateMatrixWorld(true);
    const muzzle = muzzleOf(g);
    const dir = muzzle.clone().sub(new THREE.Vector3(0, 1.25, 0)).setY(0).normalize();
    const hit = muzzle.clone().addScaledVector(dir, 6);
    vfx.play('muzzle_flash', st.item, { muzzle }, { team: st.team, shot: dir });
    vfx.play('bullet_tracer', st.item, { muzzle, hit }, { team: st.team, shot: dir });
  }

  function renderSide() {
    side.replaceChildren();
    const c = st.checked;
    // Say whose look this is, so the bench is never taken for a theme in force.
    side.append(tsEl('p', { className: 'ts-showing' }, c && st.name ? `Showing the theme "${st.name}", the one being changed.` : 'Showing no theme: the game\'s own look, as OpsForge\'s stand-in.'));
    if (st.view === 'effects') {
      const keyFx = st.variant ? `${st.effect}.${st.variant}` : st.effect;
      const fx = c?.effects?.[keyFx] || c?.effects?.[st.effect];
      const def = TH_EFFECTS[st.effect];
      side.append(tsEl('h4', {}, def.label + (st.variant ? `: ${twVariant(st.effect, st.variant)}` : '')), tsEl('p', { className: 'hint' }, def.plays), tsEl('p', { className: 'hint' }, `Its job: ${def.job}`));
      if (!c) side.append(tsEl('p', { className: 'hint' }, 'No theme is selected: this is OpsForge\'s plain stand-in for the game\'s own effect.'));
      else if (!fx) side.append(tsEl('p', { className: 'hint' }, 'This theme leaves it out, so the game plays its own effect here (shown as OpsForge\'s stand-in).'));
      else {
        if (!c?.effects?.[keyFx] && st.variant) side.append(tsEl('p', { className: 'hint' }, `This theme has no look of its own for ${twVariant(st.effect, st.variant)}, so the ${def.label.toLowerCase()} above plays.`));
        const b = fx.budget;
        const bar = (label, val, of, thinned) => tsEl('div', { className: 'ts-bar' + (val > of ? ' over' : '') },
          tsEl('span', {}, label), tsEl('i', { style: `--w:${Math.min(100, (val / of) * 100)}%` }), tsEl('b', {}, `${Math.round(val * 10) / 10} / ${of}${thinned != null ? ` → ${Math.round(thinned * 10) / 10}` : ''}`));
        side.append(tsEl('h5', {}, 'Each time it plays, against the most the game allows'),
          bar('Particles', b.particles, b.of, b.thinned?.particles),
          bar('Size, all told (m²)', b.area, b.areaOf, b.thinned?.area));
        if (b.thinned) side.append(tsEl('p', { className: 'hint bad' }, `Over budget: the game plays it at ${Math.round(b.scale * 100)}% of the particles${b.sizeScale < 0.999 ? ` and ${Math.round(b.sizeScale * 100)}% of the size` : ''}. The preview shows it thinned.`));
        side.append(tsEl('h5', {}, `${fx.layers.length} layer${fx.layers.length === 1 ? '' : 's'}`));
        fx.layers.forEach((L, i) => side.append(tsEl('div', { className: 'ts-layer' + (L.enabled ? '' : ' off') },
          tsEl('b', {}, `${i + 1}. ${L.name || (L.template ? L.template.replace(/_/g, ' ').replace(/^./, (ch) => ch.toUpperCase()) : L.sprite.shape)}`),
          tsEl('small', {}, twLayerSays(L)))));
        const warns = (c.warnings || []).filter((w) => w.path.startsWith(`effects.${keyFx}`));
        for (const w of warns) side.append(tsEl('div', { className: 'scn-warn' }, tsEl('code', {}, w.path), ' ', w.message));
      }
      side.append(tsEl('p', { className: 'hint' }, `Team colours here are OpsForge's picks (blue ${TH_TEAM_PREVIEW.blue}, orange ${TH_TEAM_PREVIEW.orange}, neutral ${TH_TEAM_PREVIEW.neutral}): the game's exact effect colours are not published.`));
    } else {
      const s = tsSurfaceFor(c?.surfaces, st.item);
      side.append(tsEl('h4', {}, TS_ITEMS.find((x) => x[0] === st.item)[1]));
      const parts = Object.entries(s.parts || {});
      if (!parts.length && !s.tint && !s.edge) side.append(tsEl('p', { className: 'hint' }, c ? 'This theme leaves its surfaces alone: the game\'s own look.' : 'No theme selected: the game\'s own look.'));
      for (const [k, p] of parts) side.append(tsEl('div', { className: 'ts-layer' }, tsEl('b', {}, TS_PART_WORDS[k] || k), tsEl('small', {}, [TS_FINISH_WORDS[p.finish || (p.color ? 'metal' : 'stock')] || p.finish, p.color, p.pattern ? `pattern "${p.pattern}"` : '', p.shine !== undefined ? `shine ${p.shine}` : ''].filter(Boolean).join(' · '))));
      if (s.tint) side.append(tsEl('p', { className: 'hint' }, `Colour grade ${s.tint}, strength ${s.tint_amount ?? 0.5}`));
      if (s.edge) side.append(tsEl('p', { className: 'hint' }, `Outline glow ${s.edge}, strength ${s.edge_amount ?? 0.4}`));
      if (s.counter?.digits || s.counter?.screen) side.append(tsEl('p', { className: 'hint' }, `Ammo counter: numbers ${s.counter.digits || 'the game\'s own'}, lights ${s.counter.screen || 'the game\'s own'}`));
      const warns = (c?.warnings || []).filter((w) => w.path.startsWith('surfaces'));
      for (const w of warns) side.append(tsEl('div', { className: 'scn-warn' }, tsEl('code', {}, w.path), ' ', w.message));
      side.append(tsEl('p', { className: 'hint' }, 'Finishes, patterns and holograms are approximations of the game\'s shaders: close in colour and layout, not a headset capture.'));
    }
  }

  // -- the loop -------------------------------------------------------------------------------
  let last = 0;
  let raf = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!st.visible) return;
    const t = now / 1000;
    const dt = Math.min(0.1, last ? t - last : 0);
    last = t;
    const sdt = dt * st.slow;
    st.clock += sdt;
    controls.update();
    if (st.view === 'effects') {
      if (st.deadUntil && st.clock >= st.deadUntil) { st.deadUntil = 0; mannequin.visible = ['player_death', 'body_hit', 'explosion'].includes(st.effect); }
      stepRocket(sdt);
      if (st.next !== null && st.clock >= st.next && !st.rocketFlight) {
        const wait = fire();
        st.next = st.loop ? st.clock + wait : null;
      }
    } else if (st.autoSpin) spin.rotation.y += dt * 0.6;
    spin.traverse((o) => { if (o.material?.uniforms?.uTime) o.material.uniforms.uTime.value = t; });
    vfx.update(dt);
    renderer.render(scene, camera);
    const g = overlay.getContext('2d');
    g.clearRect(0, 0, overlay.width, overlay.height);
    if (st.killT >= 0) {
      st.killT += sdt;
      tsDrawKillConfirm(g, st.killT, st.checked?.surfaces?.kill_confirm?.colors, overlay.width / 2, overlay.height / 2, Math.min(overlay.width, overlay.height) * 0.12);
      if (st.killT > 0.5) st.killT = -1;
    }
  }
  function resize() {
    const r = host.getBoundingClientRect();
    const w = Math.max(10, r.width), h = Math.max(10, r.height);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    overlay.width = w * Math.min(2, window.devicePixelRatio || 1);
    overlay.height = h * Math.min(2, window.devicePixelRatio || 1);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  raf = requestAnimationFrame(frame);

  function setEffect(e, v = null) {
    if (st.effect !== e) st.distance = null;
    st.effect = e;
    st.variant = v;
    if (st.effect === 'bullet_tracer' || st.effect === 'muzzle_flash') st.rate = TS_FIRE_RATE[v] ?? 3;
    st.rocketFlight = null;
    rocket.visible = false;
    arrange();
    renderUi();
  }

  renderUi();
  arrange();
  return {
    vfx,
    setTheme(checked, name = null) {
      st.checked = checked || null;
      st.name = checked ? name : null;
      vfx.setTheme(st.checked);
      patternCache.clear();
      if (st.view === 'guns') placeTurntable(); else placeShooterGun();
      // Play it again a moment after the last change, so every edit is seen at once.
      if (st.view === 'effects' && !st.rocketFlight) st.next = st.clock + 0.12 * st.slow;
      renderSide();
    },
    /** The effect key ("muzzle_flash", "body_hit.head") and layer index being edited, or null. */
    setFocus(focus) {
      const was = JSON.stringify(st.focus);
      const ok = focus && focus.effect && Number.isInteger(focus.layer) && focus.layer >= 0;
      st.focus = focus && focus.effect ? { effect: focus.effect, layer: ok ? focus.layer : null, slot: ok && Number.isInteger(focus.slot) ? focus.slot : null } : null;
      if (JSON.stringify(st.focus) !== was) renderUi();
    },
    setView(v) { st.view = v; renderUi(); arrange(); },
    setEffect,
    /** Show one gun or piece of gear on the turntable, as a model or a hologram ('gun_hologram', 'map_hologram'). */
    setItem(item, hologram = null) {
      if (TS_ITEMS.some((x) => x[0] === item)) st.item = item;
      st.hologram = hologram || null;
      st.view = 'guns';
      renderUi(); arrange();
    },
    show() { st.visible = true; host.hidden = false; resize(); last = 0; },
    hide() { st.visible = false; host.hidden = true; vfx.clear(); },
    get view() { return st.view; },
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); vfx.dispose(); renderer.dispose(); host.replaceChildren(); },
  };
}

/** A plain figure of a person, 1.8 m, built of capsules. */
function tsMannequin() {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0x9aa4ac, roughness: 0.7 });
  const vest = new THREE.MeshStandardMaterial({ color: 0x3d4a55, roughness: 0.8 });
  const cap = (r, l, x, y, z, m = skin, rz = 0) => {
    const c = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 6, 12), m);
    c.position.set(x, y, z);
    c.rotation.z = rz;
    g.add(c);
    return c;
  };
  cap(0.075, 0.72, -0.1, 0.43, 0); cap(0.075, 0.72, 0.1, 0.43, 0);
  cap(0.19, 0.42, 0, 1.18, 0, vest);
  cap(0.055, 0.55, -0.27, 1.12, 0, skin, 0.12); cap(0.055, 0.55, 0.27, 1.12, 0, skin, -0.12);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 14), skin);
  head.position.set(0, 1.66, 0);
  g.add(head);
  return g;
}

function tsCounterMaterial(counter = {}) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = counter.screen || '#0b1a22';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = counter.digits || '#7fe0ff';
  g.font = 'bold 44px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('12', 64, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: t, color: 0xffffff });
}
