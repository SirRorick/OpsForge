#!/usr/bin/env node
// Check a Spatial Ops 1.7 player skin before it goes to a headset.
//
//   node tools/check-skin.mjs <skin.glb | folder> [skin.manifest.json]
//
// A skin is what the Manager makes from an FBX: a glTF binary written by
// Unity's glTFast (`skin.glb`) and a description of the humanoid rig
// (`skin.manifest.json`). A mod.io skin mod holds exactly one of each. The
// headset loads the model, builds a Unity humanoid Avatar from the manifest,
// drives it with full-body IK, scales it to the player's
// height and tints the renderers the manifest lists in the team colour.
//
// What is checked:
//   ERROR  is something a skin cannot load with: not exactly one model and one
//          manifest, a bone the manifest names that the model lacks, a bone
//          used twice, or a rig missing one of the 15 bones Unity needs to
//          build a humanoid.
//   WARN   is something that will look wrong: no finger bones (the hands may
//          twist), a limb fully straight in the rest pose (the IK may bend it
//          the wrong way), a team-colour renderer that is not there.
//   INFO   is cost. Spatial Ops publishes no limits for skins, so the numbers
//          are reported against the three skins in hand and against what
//          a Quest is comfortable drawing for eight players at once -- guidance,
//          not a rule the game enforces.
//
// Zero dependencies; reads the files and nothing else.

import { readFileSync, statSync, readdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';

// Unity's HumanTrait.RequiredBone: an Avatar is not "human" without these.
const REQUIRED = [
  'Hips', 'Spine', 'Head',
  'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot', 'RightUpperLeg', 'RightLowerLeg', 'RightFoot',
  'LeftUpperArm', 'LeftLowerArm', 'LeftHand', 'RightUpperArm', 'RightLowerArm', 'RightHand',
];
// Parent before child, for the ancestry check (BipedReferences limb hierarchy).
const CHAINS = [
  ['Hips', 'Spine', 'Chest', 'UpperChest', 'Neck', 'Head'],
  ['LeftShoulder', 'LeftUpperArm', 'LeftLowerArm', 'LeftHand'],
  ['RightShoulder', 'RightUpperArm', 'RightLowerArm', 'RightHand'],
  ['Hips', 'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot', 'LeftToes'],
  ['Hips', 'RightUpperLeg', 'RightLowerLeg', 'RightFoot', 'RightToes'],
];
const LIMBS = [
  ['left arm', 'LeftUpperArm', 'LeftLowerArm', 'LeftHand'],
  ['right arm', 'RightUpperArm', 'RightLowerArm', 'RightHand'],
  ['left leg', 'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot'],
  ['right leg', 'RightUpperLeg', 'RightLowerLeg', 'RightFoot'],
];
// Guidance for eight bodies on a Quest; see the header.
const GUIDE = { triangles: 20000, texture: 2048, megabytes: 8 };

const out = { error: [], warn: [], info: [] };
const say = (level, text) => out[level].push(text);

function resolveInputs(args) {
  let [a, b] = args;
  if (!a) {
    console.error('usage: node tools/check-skin.mjs <skin.glb | folder> [skin.manifest.json]');
    process.exit(2);
  }
  if (statSync(a).isDirectory()) {
    const files = readdirSync(a);
    const glbs = files.filter((f) => f.toLowerCase().endsWith('.glb'));
    const manifests = files.filter((f) => f.toLowerCase().endsWith('.manifest.json'));
    // The headset's own rule for a skin mod's folder.
    if (glbs.length !== 1) say('error', `A skin mod holds exactly one .glb; this folder has ${glbs.length}.`);
    if (manifests.length !== 1) say('error', `A skin mod holds exactly one .manifest.json; this folder has ${manifests.length}.`);
    if (glbs.length !== 1 || manifests.length !== 1) return null;
    return { glb: join(a, glbs[0]), manifest: join(a, manifests[0]) };
  }
  b ||= join(dirname(a), basename(a).replace(/\.glb$/i, '') + '.manifest.json');
  return { glb: a, manifest: b };
}

function readGlb(path) {
  const buf = readFileSync(path);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${path} is not a glTF binary (.glb).`);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  return { gltf, bin: buf.subarray(binStart), bytes: buf.length };
}

// -- tiny column-major 4x4 maths, enough for node world transforms ----------
const mul = (a, b) => {
  const r = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) for (let k = 0; k < 4; k++) r[c * 4 + rr] += a[k * 4 + rr] * b[c * 4 + k];
  return r;
};
function trs(n) {
  if (n.matrix) return n.matrix;
  const [tx, ty, tz] = n.translation || [0, 0, 0];
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale || [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function pngSize(bytes) {
  if (bytes.readUInt32BE(0) === 0x89504e47) return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  // JPEG: walk to the first SOF marker.
  for (let i = 2; i < bytes.length - 9;) {
    if (bytes[i] !== 0xff) return null;
    const m = bytes[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)];
    i += 2 + bytes.readUInt16BE(i + 2);
  }
  return null;
}

function check(files) {
  const { gltf, bin, bytes } = readGlb(files.glb);
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(files.manifest, 'utf8'));
  } catch (e) {
    say('error', `No readable manifest at ${files.manifest} (${e.message}). The Manager writes it beside the model.`);
    return;
  }
  if (manifest.version !== 1) say('warn', `Manifest version ${manifest.version}; 1.7 writes version 1.`);

  const nodes = gltf.nodes || [];
  const byName = new Map();
  nodes.forEach((n, i) => { if (n.name) byName.set(n.name, i); });
  const parent = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => (n.children || []).forEach((c) => { parent[c] = i; }));

  // World transforms from the scene roots.
  const world = new Array(nodes.length);
  const walk = (i, m) => { world[i] = mul(m, trs(nodes[i])); (nodes[i].children || []).forEach((c) => walk(c, world[i])); };
  for (const r of gltf.scenes?.[gltf.scene || 0]?.nodes || []) walk(r, I);
  const pos = (i) => world[i] ? [world[i][12], world[i][13], world[i][14]] : null;

  // -- the rig ---------------------------------------------------------------
  const bones = manifest.humanBones || [];
  const human = new Map();
  const seenBone = new Map();
  for (const b of bones) {
    if (human.has(b.humanName)) say('error', `${b.humanName} is mapped twice in the manifest.`);
    human.set(b.humanName, b.boneName);
    if (seenBone.has(b.boneName)) {
      say('error', `Bone "${b.boneName}" is used for both ${seenBone.get(b.boneName)} and ${b.humanName}.`);
    }
    seenBone.set(b.boneName, b.humanName);
    if (!byName.has(b.boneName)) {
      say('error', `${b.humanName} is "${b.boneName}" in the manifest, and the model has no node of that name.`);
    }
  }
  const missing = REQUIRED.filter((h) => !human.has(h));
  if (missing.length) say('error', `Missing humanoid bones Unity needs to build an Avatar: ${missing.join(', ')}.`);

  for (const s of manifest.skeleton || []) {
    if (s.name && !byName.has(s.name) && s.name !== (gltf.scenes?.[0]?.name)) {
      const root = nodes[gltf.scenes?.[gltf.scene || 0]?.nodes?.[0]]?.name;
      if (s.name !== root) say('warn', `The manifest's skeleton lists "${s.name}", which is not in the model.`);
    }
  }

  const idx = (h) => byName.get(human.get(h));
  const isAncestor = (a, b) => { for (let p = parent[b]; p >= 0; p = parent[p]) if (p === a) return true; return false; };
  for (const chain of CHAINS) {
    const present = chain.filter((h) => idx(h) !== undefined);
    for (let i = 1; i < present.length; i++) {
      if (!isAncestor(idx(present[i - 1]), idx(present[i]))) {
        say('error', `${present[i]} is not under ${present[i - 1]} in the model's hierarchy.`);
      }
    }
  }

  const fingers = bones.filter((b) => /Index|Middle|Ring|Little|Thumb/.test(b.humanName));
  if (!fingers.length) say('warn', 'No finger bones: the IK cannot tell which way the hands face and they may twist.');
  for (const side of ['Left', 'Right']) {
    const n = fingers.filter((b) => b.humanName.startsWith(side)).length;
    if (fingers.length && n < 15) say('info', `${side} hand maps ${n} of 15 finger bones.`);
  }

  for (const [what, a, b, c] of LIMBS) {
    const [p, q, r] = [a, b, c].map((h) => idx(h) !== undefined ? pos(idx(h)) : null);
    if (!p || !q || !r) continue;
    const u = q.map((v, k) => v - p[k]);
    const v = r.map((x, k) => x - q[k]);
    const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
    const bend = (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
    // Mixamo's T-pose arms are straight and usually play; the IK only warns.
    if (bend < 0.5) say('warn', `The ${what} is dead straight in the rest pose. The IK may guess which way it folds; if elbows or knees bend backwards in the headset, re-export with a slight bend.`);
  }

  // A scaled armature: what Blender's FBX export does when the scene is in
  // centimetres. The game rescales the whole body, so it may still play, but
  // it is the usual cause of skinned meshes that stretch or tear.
  const hips = idx('Hips');
  for (let p = hips === undefined ? -1 : parent[hips]; p >= 0; p = parent[p]) {
    const s = nodes[p].scale;
    if (s && Math.abs(Math.max(...s.map(Math.abs)) - 1) > 0.01) {
      say('warn', `"${nodes[p].name}", above the hips, is scaled ×${+s[0].toFixed(3)}: the FBX was exported in other units. Re-export at scale 1 with "Apply Transform" (Blender) for a clean skeleton.`);
      break;
    }
  }

  // Height: the head bone above the lowest foot, in the model's own metres.
  const head = idx('Head') !== undefined ? pos(idx('Head')) : null;
  const feet = ['LeftFoot', 'RightFoot', 'LeftToes', 'RightToes'].map(idx).filter((i) => i !== undefined).map(pos);
  if (head && feet.length) {
    const floor = Math.min(...feet.map((f) => f[1]));
    const h = head[1] - floor;
    say('info', `Head bone ${h.toFixed(2)} m above the feet (the game rescales the body to each player's height).`);
    if (h < 0.3 || h > 5) say('warn', `A head ${h.toFixed(2)} m up means the file is not in metres, or the body is lying down. Check the FBX export units and up axis.`);
  }

  // -- team colour -----------------------------------------------------------
  const meshNodeNames = new Set(nodes.filter((n) => n.mesh !== undefined).map((n) => n.name));
  const paths = new Set();
  const pathOf = (i) => { const parts = []; for (let p = i; p >= 0; p = parent[p]) parts.unshift(nodes[p].name); return parts; };
  nodes.forEach((n, i) => { if (n.mesh !== undefined) { const p = pathOf(i); for (let k = 0; k < p.length; k++) paths.add(p.slice(k).join('/')); } });
  const team = manifest.teamColoredRenderers || [];
  if (!team.length) say('warn', 'No team-coloured renderers: players on this skin will not show their team colour.');
  for (const r of team) {
    if (!meshNodeNames.has(r) && !paths.has(r)) say('warn', `Team colour names renderer "${r}", which is not a mesh in the model.`);
  }
  // The game tints by setting each listed material's base colour factor.
  const tinted = new Set();
  nodes.forEach((n) => {
    if (n.mesh === undefined || !(team.includes(n.name) || [...paths].some((p) => p.endsWith(n.name) && team.includes(p)))) return;
    for (const prim of gltf.meshes[n.mesh].primitives) if (prim.material !== undefined) tinted.add(gltf.materials[prim.material].name);
  });
  if (tinted.size) say('info', `Team colour tints the material(s): ${[...tinted].join(', ')}.`);

  // -- cost ------------------------------------------------------------------
  let tris = 0, verts = 0, uvSets = 0;
  for (const m of gltf.meshes || []) {
    for (const p of m.primitives) {
      const n = gltf.accessors[p.attributes.POSITION].count;
      verts += n;
      tris += p.indices !== undefined ? gltf.accessors[p.indices].count / 3 : n / 3;
      uvSets = Math.max(uvSets, Object.keys(p.attributes).filter((k) => k.startsWith('TEXCOORD_')).length);
    }
  }
  const joints = Math.max(0, ...(gltf.skins || []).map((s) => s.joints.length));
  say('info', `${Math.round(tris).toLocaleString('en')} triangles, ${verts.toLocaleString('en')} vertices, ${(gltf.meshes || []).length} meshes, ${(gltf.materials || []).length} materials, ${joints} joints, ${(bytes / 1e6).toFixed(1)} MB.`);
  if (tris > GUIDE.triangles) say('warn', `${Math.round(tris).toLocaleString('en')} triangles is heavy for a Quest drawing eight players; under ${GUIDE.triangles.toLocaleString('en')} is comfortable.`);
  if (verts > tris * 2.5) say('info', `${(verts / tris).toFixed(1)} vertices per triangle: the mesh is barely welded, which costs memory for nothing.`);
  if (uvSets > 2) say('info', `${uvSets} UV sets per vertex; the skin draws with one. Removing the spares in the FBX makes the file smaller.`);
  if (bytes / 1e6 > GUIDE.megabytes) say('warn', `${(bytes / 1e6).toFixed(1)} MB is a long download per player in a session; under ${GUIDE.megabytes} MB is comfortable.`);
  for (const im of gltf.images || []) {
    const view = gltf.bufferViews?.[im.bufferView];
    if (!view) continue;
    const size = pngSize(bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength));
    const label = im.name || im.uri || `image ${gltf.images.indexOf(im)}`;
    if (size) {
      say('info', `Texture ${label}: ${size[0]}×${size[1]}, ${(view.byteLength / 1e6).toFixed(1)} MB.`);
      if (Math.max(...size) > GUIDE.texture) say('warn', `Texture ${label} is ${size[0]}×${size[1]}; ${GUIDE.texture} is plenty on a headset.`);
    }
  }
  if (!(gltf.images || []).length) say('info', 'No textures: the skin is drawn in flat material colours.');
  if (gltf.animations?.length) say('info', `${gltf.animations.length} animation(s) in the file are ignored; the body is driven by IK.`);
}

const inputs = resolveInputs(process.argv.slice(2));
if (inputs) {
  try {
    check(inputs);
  } catch (e) {
    say('error', e.message);
  }
}
const name = inputs ? basename(inputs.glb) : process.argv[2];
console.log(`\n${name}`);
for (const [level, tag] of [['error', 'ERROR'], ['warn', 'WARN '], ['info', 'INFO ']]) {
  for (const line of out[level]) console.log(`  ${tag} ${line}`);
}
const verdict = out.error.length ? 'will not load' : out.warn.length ? 'loads, with things to fix' : 'looks good';
console.log(`  => ${verdict}`);
process.exitCode = out.error.length ? 1 : 0;
