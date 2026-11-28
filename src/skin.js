// ---------------------------------------------------------------------------
// skin.js — is this a Spatial Ops 1.7 player skin a headset will load?
// ---------------------------------------------------------------------------
// A skin is what the Manager makes from an FBX: a glTF binary written by
// Unity's glTFast (`<name>.glb`) and a description of the humanoid rig
// (`<name>.manifest.json`). A mod.io skin mod (tag `PlayerSkin`) holds exactly
// one of each. The headset loads the model, builds a Unity humanoid Avatar
// from the manifest, drives it with full-body IK, scales it to the player's
// height and tints the renderers the manifest lists in the team colour.
//
//   error  something a skin cannot load with: not one model and one manifest,
//          a bone the manifest names that the model lacks, a bone used twice,
//          or a rig missing one of the 15 bones Unity needs for a humanoid.
//   warn   something that will look wrong: no fingers, a dead-straight limb,
//          a scaled armature, a missing team-colour renderer, or past the
//          Manager's own targets (about 6,000 triangles and no more than
//          10,000; textures within about 16 MB of memory; never 4096 px).
//   info   cost.
//
// Shared by the editor's skin dialog and tools/check-skin.mjs. No DOM, no
// three.js, no Node: bytes in, a report out.
// ---------------------------------------------------------------------------

// Unity's HumanTrait.RequiredBone: an Avatar is not "human" without these.
export const SKIN_REQUIRED_BONES = [
  'Hips', 'Spine', 'Head',
  'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot', 'RightUpperLeg', 'RightLowerLeg', 'RightFoot',
  'LeftUpperArm', 'LeftLowerArm', 'LeftHand', 'RightUpperArm', 'RightLowerArm', 'RightHand',
];
const SKIN_CHAINS = [
  ['Hips', 'Spine', 'Chest', 'UpperChest', 'Neck', 'Head'],
  ['LeftShoulder', 'LeftUpperArm', 'LeftLowerArm', 'LeftHand'],
  ['RightShoulder', 'RightUpperArm', 'RightLowerArm', 'RightHand'],
  ['Hips', 'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot', 'LeftToes'],
  ['Hips', 'RightUpperLeg', 'RightLowerLeg', 'RightFoot', 'RightToes'],
];
const SKIN_LIMBS = [
  ['left arm', 'LeftUpperArm', 'LeftLowerArm', 'LeftHand'],
  ['right arm', 'RightUpperArm', 'RightLowerArm', 'RightHand'],
  ['left leg', 'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot'],
  ['right leg', 'RightUpperLeg', 'RightLowerLeg', 'RightFoot'],
];
// The Manager's skin guidance (help, Player Skins, 1.7): about 6,000
// triangles and no more than 10,000; textures within about 16 MB (four at
// 1024 or one at 2048); never 4096. Plus a download that stays reasonable.
export const SKIN_GUIDE = { trianglesTarget: 6000, trianglesMax: 10000, textureBytes: 16 * 1048576, textureNever: 4096, megabytes: 12 };

/** Split a .glb into its JSON and binary chunk. Throws on anything else. */
export function parseGlb(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('That is not a glTF binary (.glb).');
  const jsonLen = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== 0x4e4f534a || 20 + jsonLen > u8.byteLength) throw new Error('The .glb has no JSON chunk.');
  const gltf = JSON.parse(new TextDecoder().decode(u8.subarray(20, 20 + jsonLen)));
  const binAt = 20 + jsonLen;
  const bin = binAt + 8 <= u8.byteLength ? u8.subarray(binAt + 8, binAt + 8 + dv.getUint32(binAt, true)) : new Uint8Array(0);
  return { gltf, bin, bytes: u8.byteLength };
}

const skMul = (a, b) => {
  const r = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) for (let k = 0; k < 4; k++) r[c * 4 + rr] += a[k * 4 + rr] * b[c * 4 + k];
  return r;
};
function skTrs(n) {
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
const SK_I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function skImageSize(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 24 && dv.getUint32(0) === 0x89504e47) return [dv.getUint32(16), dv.getUint32(20)];
  for (let i = 2; i < b.length - 9;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [dv.getUint16(i + 7), dv.getUint16(i + 5)];
    i += 2 + dv.getUint16(i + 2);
  }
  return null;
}

/** The tree of a glTF: parents, the root's name, and each mesh node's renderer path as the manifest names it. */
function skTree(gltf) {
  const nodes = gltf.nodes || [];
  const parent = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => (n.children || []).forEach((c) => { parent[c] = i; }));
  const roots = gltf.scenes?.[gltf.scene || 0]?.nodes || [];
  const root = roots.length === 1 ? roots[0] : -1;
  const pathOf = (i) => {
    const parts = [];
    for (let p = i; p >= 0 && p !== root; p = parent[p]) parts.unshift(nodes[p].name || '');
    return parts.join('/');
  };
  return { nodes, parent, roots, root, pathOf };
}

/** Every node's renderer path, by node index: what the manifest would call it. */
export function skinNodePaths(gltf) {
  const { nodes, pathOf } = skTree(gltf);
  return nodes.map((_, i) => pathOf(i));
}

/**
 * The renderers of a skin, as the manifest's `teamColoredRenderers` names
 * them: the path under the model's root. `[{ path, name, materials, triangles }]`.
 */
export function skinRenderers(gltf) {
  const { nodes, pathOf } = skTree(gltf);
  const out = [];
  nodes.forEach((n, i) => {
    if (n.mesh === undefined) return;
    const prims = gltf.meshes?.[n.mesh]?.primitives || [];
    let tris = 0;
    for (const p of prims) {
      const count = p.indices !== undefined ? gltf.accessors[p.indices].count : gltf.accessors[p.attributes.POSITION].count;
      tris += count / 3;
    }
    out.push({
      path: pathOf(i), name: n.name || '',
      materials: [...new Set(prims.map((p) => gltf.materials?.[p.material]?.name).filter(Boolean))],
      triangles: Math.round(tris),
    });
  });
  return out;
}

/** Does `name` (a path, or a bare node name) name renderer `r`? The headset finds either. */
const skNames = (name, r) => name === r.path || name === r.name || r.path.endsWith(`/${name}`);

/**
 * Check a skin. `glb` is the model's bytes, `manifestText` the manifest's
 * text. Returns `{ error: [], warn: [], info: [], renderers, stats, ok }`.
 */
export function checkSkin({ glb, manifestText }) {
  const out = { error: [], warn: [], info: [], renderers: [], stats: null, ok: false };
  const say = (level, text) => out[level].push(text);
  let parsed;
  try {
    parsed = parseGlb(glb);
  } catch (e) {
    say('error', e.message);
    return out;
  }
  let manifest;
  try {
    manifest = JSON.parse(manifestText);
  } catch (e) {
    say('error', `The manifest is not readable JSON (${e.message}). The Manager writes it beside the model.`);
    return out;
  }
  const { gltf, bin, bytes } = parsed;
  if (manifest?.version !== 1) say('warn', `Manifest version ${JSON.stringify(manifest?.version)}; 1.7 writes version 1.`);
  const { nodes, parent, roots } = skTree(gltf);
  const byName = new Map();
  nodes.forEach((n, i) => { if (n.name) byName.set(n.name, i); });
  const world = new Array(nodes.length);
  const walk = (i, m) => { world[i] = skMul(m, skTrs(nodes[i])); (nodes[i].children || []).forEach((c) => walk(c, world[i])); };
  for (const r of roots) walk(r, SK_I);
  const pos = (i) => (world[i] ? [world[i][12], world[i][13], world[i][14]] : null);

  // The rig.
  const bones = Array.isArray(manifest.humanBones) ? manifest.humanBones : [];
  const human = new Map();
  const seenBone = new Map();
  for (const b of bones) {
    if (human.has(b.humanName)) say('error', `${b.humanName} is mapped twice in the manifest.`);
    human.set(b.humanName, b.boneName);
    if (seenBone.has(b.boneName)) say('error', `Bone "${b.boneName}" is used for both ${seenBone.get(b.boneName)} and ${b.humanName}.`);
    seenBone.set(b.boneName, b.humanName);
    if (!byName.has(b.boneName)) say('error', `${b.humanName} is "${b.boneName}" in the manifest, and the model has no node of that name.`);
  }
  const missing = SKIN_REQUIRED_BONES.filter((h) => !human.has(h));
  if (missing.length) say('error', `Missing humanoid bones Unity needs to build an Avatar: ${missing.join(', ')}.`);
  const rootName = nodes[roots[0]]?.name;
  for (const s of Array.isArray(manifest.skeleton) ? manifest.skeleton : []) {
    if (s.name && !byName.has(s.name) && s.name !== rootName) say('warn', `The manifest's skeleton lists "${s.name}", which is not in the model.`);
  }
  const idx = (h) => byName.get(human.get(h));
  const isAncestor = (a, b) => { for (let p = parent[b]; p >= 0; p = parent[p]) if (p === a) return true; return false; };
  for (const chain of SKIN_CHAINS) {
    const present = chain.filter((h) => idx(h) !== undefined);
    for (let i = 1; i < present.length; i++) {
      if (!isAncestor(idx(present[i - 1]), idx(present[i]))) say('error', `${present[i]} is not under ${present[i - 1]} in the model's hierarchy.`);
    }
  }
  const fingers = bones.filter((b) => /Index|Middle|Ring|Little|Thumb/.test(b.humanName || ''));
  if (!fingers.length) say('warn', 'No finger bones: the IK cannot tell which way the hands face and they may twist.');
  for (const side of ['Left', 'Right']) {
    const n = fingers.filter((b) => b.humanName.startsWith(side)).length;
    if (fingers.length && n < 15) say('info', `${side} hand maps ${n} of 15 finger bones.`);
  }
  for (const [what, a, b, c] of SKIN_LIMBS) {
    const [p, q, r] = [a, b, c].map((h) => (idx(h) !== undefined ? pos(idx(h)) : null));
    if (!p || !q || !r) continue;
    const u = q.map((v, k) => v - p[k]);
    const v = r.map((x, k) => x - q[k]);
    const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
    if ((Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI < 0.5) {
      say('warn', `The ${what} is dead straight in the rest pose. The IK may guess which way it folds; if elbows or knees bend backwards in the headset, re-export with a slight bend.`);
    }
  }
  const hips = idx('Hips');
  for (let p = hips === undefined ? -1 : parent[hips]; p >= 0; p = parent[p]) {
    const s = nodes[p].scale;
    if (s && Math.abs(Math.max(...s.map(Math.abs)) - 1) > 0.01) {
      say('warn', `"${nodes[p].name}", above the hips, is scaled ×${+s[0].toFixed(3)}: the FBX was exported in other units. Re-export at scale 1 for a clean skeleton.`);
      break;
    }
  }
  const head = idx('Head') !== undefined ? pos(idx('Head')) : null;
  const feet = ['LeftFoot', 'RightFoot', 'LeftToes', 'RightToes'].map(idx).filter((i) => i !== undefined).map(pos);
  let height = null;
  if (head && feet.length) {
    height = head[1] - Math.min(...feet.map((f) => f[1]));
    say('info', `Head bone ${height.toFixed(2)} m above the feet (the game rescales the body to each player's height).`);
    if (height < 0.3 || height > 5) say('warn', `A head ${height.toFixed(2)} m up means the file is not in metres, or the body is lying down. Check the FBX export units and up axis.`);
  }

  // Team colour.
  out.renderers = skinRenderers(gltf);
  const team = Array.isArray(manifest.teamColoredRenderers) ? manifest.teamColoredRenderers : [];
  if (!team.length) say('warn', 'No team-coloured renderers: players on this skin will not show their team colour.');
  const tinted = new Set();
  for (const t of team) {
    const hit = out.renderers.filter((r) => skNames(t, r));
    if (!hit.length) say('warn', `Team colour names renderer "${t}", which is not a mesh in the model.`);
    for (const r of hit) r.materials.forEach((m) => tinted.add(m));
  }
  for (const r of out.renderers) r.team = team.some((t) => skNames(t, r));
  if (tinted.size) say('info', `Team colour tints the material(s): ${[...tinted].join(', ')}. The colour mixes with the material's own, so white or pale grey shows it best.`);

  // Cost.
  let tris = 0;
  let verts = 0;
  let uvSets = 0;
  for (const m of gltf.meshes || []) {
    for (const p of m.primitives || []) {
      const n = gltf.accessors[p.attributes.POSITION].count;
      verts += n;
      tris += p.indices !== undefined ? gltf.accessors[p.indices].count / 3 : n / 3;
      uvSets = Math.max(uvSets, Object.keys(p.attributes).filter((k) => k.startsWith('TEXCOORD_')).length);
    }
  }
  tris = Math.round(tris);
  const joints = Math.max(0, ...(gltf.skins || []).map((s) => s.joints.length));
  const mb = bytes / 1e6;
  say('info', `${tris.toLocaleString('en')} triangles, ${verts.toLocaleString('en')} vertices, ${(gltf.meshes || []).length} meshes, ${(gltf.materials || []).length} materials, ${joints} joints, ${mb.toFixed(1)} MB.`);
  if (tris > SKIN_GUIDE.trianglesMax) say('warn', `${tris.toLocaleString('en')} triangles. The Manager's guidance is about ${SKIN_GUIDE.trianglesTarget.toLocaleString('en')} and no more than ${SKIN_GUIDE.trianglesMax.toLocaleString('en')}: every player's body is drawn on every headset.`);
  else if (tris > SKIN_GUIDE.trianglesTarget) say('info', `${tris.toLocaleString('en')} triangles is over the Manager's target of about ${SKIN_GUIDE.trianglesTarget.toLocaleString('en')}, under its limit of ${SKIN_GUIDE.trianglesMax.toLocaleString('en')}.`);
  if (verts > tris * 2.5 && tris) say('info', `${(verts / tris).toFixed(1)} vertices per triangle: the mesh is barely welded, which costs memory for nothing.`);
  if (uvSets > 2) say('info', `${uvSets} UV sets per vertex; the skin draws with one.`);
  if (mb > SKIN_GUIDE.megabytes) say('warn', `${mb.toFixed(1)} MB is a long download per player; keep it smaller.`);
  let texMemory = 0;
  for (const [ii, im] of (gltf.images || []).entries()) {
    const view = gltf.bufferViews?.[im.bufferView];
    if (!view) continue;
    const size = skImageSize(bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength));
    const label = im.name || im.uri || `image ${ii}`;
    if (!size) continue;
    texMemory += size[0] * size[1] * 4;
    say('info', `Texture ${label}: ${size[0]}×${size[1]}, ${(view.byteLength / 1e6).toFixed(1)} MB in the file.`);
    if (Math.max(...size) >= SKIN_GUIDE.textureNever) say('warn', `Texture ${label} is ${size[0]}×${size[1]}; the Manager's guidance is never 4096. Use 2048 or less.`);
  }
  if (texMemory > SKIN_GUIDE.textureBytes) say('warn', `The textures take about ${Math.round(texMemory / 1048576)} MB on the headset; the Manager's guidance is about 16 MB (four at 1024×1024, or one at 2048×2048).`);
  if (!(gltf.images || []).length) say('info', 'No textures: the skin is drawn in flat material colours.');
  if (gltf.animations?.length) say('info', `${gltf.animations.length} animation(s) in the file are ignored; the body is driven by IK.`);
  out.stats = { triangles: tris, vertices: verts, megabytes: mb, textureMegabytes: texMemory / 1048576, joints, height };
  out.ok = !out.error.length;
  return out;
}

/**
 * The manifest with its team-colour list replaced, and nothing else changed:
 * only the array's text is rewritten, so the rest stays byte for byte as the
 * Manager wrote it. Adds the key before the closing brace if it is missing.
 */
export function setTeamRenderers(manifestText, list) {
  const arr = `[${list.length ? `\n${list.map((s) => `        ${JSON.stringify(s)}`).join(',\n')}\n    ` : ''}]`;
  const re = /("teamColoredRenderers"\s*:\s*)\[[\s\S]*?\]/;
  if (re.test(manifestText)) return manifestText.replace(re, (_, head) => head + arr);
  const at = manifestText.lastIndexOf('}');
  if (at < 0) throw new Error('The manifest is not an object.');
  const before = manifestText.slice(0, at).replace(/\s*$/, '');
  return `${before},\n    "teamColoredRenderers": ${arr}\n${manifestText.slice(at)}`;
}

/**
 * Pair the files of a skin mod or a folder: exactly one .glb and one
 * .manifest.json. `files` is `[{ name, bytes }]`. Returns
 * `{ glb, manifestText, baseName }` or throws with the headset's own reason.
 */
export function pairSkinFiles(files) {
  const glbs = files.filter((f) => /\.glb$/i.test(f.name));
  const mans = files.filter((f) => /\.manifest\.json$/i.test(f.name));
  if (glbs.length !== 1) throw new Error(`A skin holds exactly one .glb; this has ${glbs.length}.`);
  if (mans.length !== 1) throw new Error(`A skin holds exactly one .manifest.json beside the model; this has ${mans.length}.`);
  const base = glbs[0].name.replace(/^.*[\\/]/, '').replace(/\.glb$/i, '');
  return { glb: glbs[0].bytes, manifestText: new TextDecoder().decode(mans[0].bytes), baseName: base };
}
