// ---------------------------------------------------------------------------
// skinui.js — player skins: check, preview, team colour, publish
// ---------------------------------------------------------------------------
// A skin (Spatial Ops 1.7) is a character model other players see you as. The
// Manager makes one from an FBX: it is the only thing that writes the Unity
// humanoid rig a headset needs (`<name>.manifest.json`), so a skin starts life
// there or as a download. This takes the pair a skin mod holds (a .glb and its
// manifest, loose or zipped, or straight from mod.io) and:
//
//   checks it      src/skin.js, the headset's own rules plus the Manager's
//                  guidance on triangles and textures
//   shows it       the model in its rest pose, with the meshes that take the
//                  team colour tinted blue or orange
//   edits one thing  which meshes take the team colour, the manifest's
//                  `teamColoredRenderers`, the Manager's "Meshes colored by
//                  team" tick; nothing else in the manifest is touched
//   publishes it   to mod.io under the person's own account, tagged
//                  PlayerSkin, with a picture drawn from the model as the
//                  Manager draws one. A Manager adds it to its organisation
//                  from the Online Library.
//
// Top-level names start `sku`: the bundle is one scope.
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { checkSkin, setTeamRenderers, pairSkinFiles, skinNodePaths } from './skin.js';
import { zipRead, zipWrite, zipLooksLikeArchive } from './zip.js';
import { wordmarkedBlob } from './wordmark.js';
import {
  modioToken, modioCachedUsername, modioSearchTagged, modioMyTagged, modioFetchModFiles, modioPublishSkin,
  modioListingProblem, modioUrlOrNull, SKIN_TAG, MODIO_NAME_MAX, MODIO_SUMMARY_MAX,
} from './modio.js';

const SKU_TEAM = { blue: 0x3b82f6, orange: 0xf97316, none: null };
const SKU_MAX = 64 * 1048576;

function skuEl(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null) continue;
    if (k === 'style' && typeof v === 'string') el.style.cssText = v;
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

/** Files from an <input multiple> or a drop: loose, or a zip as a mod.io download is. */
async function skuReadFiles(fileList) {
  const out = [];
  for (const f of fileList) {
    if (f.size > SKU_MAX) throw new Error(`${f.name} is larger than OpsForge will open (${SKU_MAX / 1048576} MB).`);
    const buf = await f.arrayBuffer();
    if (zipLooksLikeArchive(buf)) out.push(...(await zipRead(buf)));
    else out.push({ name: f.name, bytes: new Uint8Array(buf) });
  }
  return out;
}

/**
 * A small three.js view of one skin. `setTeam(paths, colour)` tints the
 * renderers named; `snapshot()` draws a 1280 x 720 picture for the listing.
 */
function skuViewer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b2733);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(32, 4 / 3, 0.01, 1000);
  let model = null;
  let yaw = 0;
  let dist = 3;
  let centre = new THREE.Vector3(0, 0.9, 0);
  const originals = new Map();
  let paths = null; // node index -> renderer path, from the file itself
  let assoc = null;
  let dragging = null;
  canvas.addEventListener('pointerdown', (e) => { dragging = e.clientX; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (dragging !== null) { yaw -= (e.clientX - dragging) * 0.01; dragging = e.clientX; draw(); } });
  canvas.addEventListener('pointerup', () => { dragging = null; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); dist *= e.deltaY > 0 ? 1.1 : 0.9; draw(); }, { passive: false });

  function draw() {
    if (!canvas.isConnected) { dispose(); return; }
    const w = canvas.clientWidth || 480;
    const h = canvas.clientHeight || 360;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    camera.position.set(centre.x + Math.sin(yaw) * dist, centre.y + dist * 0.15, centre.z + Math.cos(yaw) * dist);
    camera.lookAt(centre);
    renderer.render(scene, camera);
  }
  function dispose() {
    renderer.dispose();
    scene.traverse((o) => { o.geometry?.dispose?.(); });
  }
  async function load(bytes) {
    if (model) { scene.remove(model); model = null; originals.clear(); }
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const gltf = await new GLTFLoader().parseAsync(copy, '');
    model = gltf.scene;
    // GLTFLoader cleans node names (a colon or a space is dropped), so the
    // manifest's names are matched through the file's own node indices.
    paths = skinNodePaths(gltf.parser.json);
    assoc = gltf.parser.associations;
    scene.add(model);
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    centre = box.getCenter(new THREE.Vector3());
    dist = Math.max(size.y, size.x, size.z) * 1.9 || 3;
    camera.near = dist / 100;
    camera.far = dist * 100;
    yaw = 0.4;
    draw();
    return { height: size.y };
  }
  /** The renderer path of a mesh: its own node's, or (one mesh split into primitives) its parent's. */
  const pathOf = (o) => {
    for (let p = o; p && p !== model; p = p.parent) {
      const i = assoc?.get(p)?.nodes;
      if (i !== undefined) return paths[i] || '';
    }
    return '';
  };
  function setTeam(names, colour) {
    if (!model) return;
    model.traverse((o) => {
      if (!o.isMesh) return;
      if (!originals.has(o)) originals.set(o, o.material);
      const path = pathOf(o);
      const leaf = path.split('/').pop();
      const hit = colour !== null && names.some((p) => p === path || p === leaf || path.endsWith(`/${p}`));
      const base = originals.get(o);
      if (!hit) { o.material = base; return; }
      const tint = (m) => { const c = m.clone(); c.color = (m.color ? m.color.clone() : new THREE.Color(1, 1, 1)).multiply(new THREE.Color(colour)); return c; };
      o.material = Array.isArray(base) ? base.map(tint) : tint(base);
    });
    draw();
  }
  async function snapshot() {
    const keep = [canvas.width, canvas.height];
    renderer.setSize(1280, 720, false);
    camera.aspect = 1280 / 720;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    // Badged like a map's thumbnail: the card's corner is OpsForge's credit.
    const blob = await wordmarkedBlob(canvas, 1280, 720);
    renderer.setSize(...keep, false);
    draw();
    return blob;
  }
  return { load, setTeam, snapshot, draw };
}

/**
 * Open the skins dialog. `deps` from app.js: openDialog, closeDialog, toast,
 * openSignInDialog, downloadBlob.
 */
export function openSkinDialog(deps, start = null) {
  const { openDialog, toast } = deps;
  const st = { glb: null, manifestText: '', baseName: 'skin', report: null, modId: 0, team: 'blue', source: '' };
  const body = skuEl('div', { className: 'skin-dlg' });
  const picker = skuEl('input', { type: 'file', multiple: true, accept: '.glb,.json,.zip', style: 'display:none' });
  const status = skuEl('p', { className: 'hint' });
  const canvas = skuEl('canvas', { className: 'skin-view' });
  const report = skuEl('div', { className: 'skin-report scroll' });
  const meshes = skuEl('div', { className: 'skin-meshes' });
  const tints = skuEl('div', { className: 'seg' });
  const viewWrap = skuEl('div', { className: 'skin-main', hidden: true },
    skuEl('div', {}, canvas, tints, skuEl('p', { className: 'hint' }, 'Drag to turn, wheel to zoom. The rest pose, as the file holds it.')),
    skuEl('div', {}, skuEl('h4', {}, 'Check'), report, skuEl('h4', {}, 'Meshes colored by team'), meshes));
  const viewer = skuViewer(canvas);
  const actions = skuEl('div', { className: 'scn-actions' },
    skuEl('button', { type: 'button', className: 'btn', onclick: () => picker.click(), title: 'A .glb with its .manifest.json, or a zip of both' }, 'Open skin files…'),
    skuEl('button', { type: 'button', className: 'btn ghost', onclick: () => browse() }, 'From mod.io…'));
  const after = skuEl('div', { className: 'scn-actions', hidden: true },
    skuEl('button', { type: 'button', className: 'btn ghost', onclick: () => download(), title: 'The .glb and the manifest with your team-colour choice, zipped as a skin mod holds them' }, 'Download files'),
    skuEl('button', { type: 'button', className: 'btn', onclick: () => publish(), title: 'Publish to mod.io, where the Manager\'s Online Library finds it' }, 'Publish…'));
  body.append(actions, status, viewWrap, after,
    skuEl('p', { className: 'hint', style: 'margin-top:10px' },
      'A skin starts in the Spatial Ops Manager: Library → folder icon → SKINS → Add skin reads an FBX with a humanoid skeleton and writes the '
      + 'model and its rig manifest, which is the part only the Manager can make. Open that pair here, or any skin on mod.io, to check it, '
      + 'see it, choose its team-coloured meshes, and publish it. A Manager adds a published skin to its organisation from Library → cloud icon → SKINS → Add.'),
    picker);

  for (const [k, label] of [['blue', 'Team Blue'], ['orange', 'Team Orange'], ['none', 'No tint']]) {
    tints.append(skuEl('button', { type: 'button', className: 'btn' + (k === st.team ? '' : ' ghost'), onclick: (e) => {
      st.team = k;
      for (const b of tints.children) b.className = 'btn' + (b === e.currentTarget ? '' : ' ghost');
      applyTint();
    } }, label));
  }

  const teamList = () => { try { const m = JSON.parse(st.manifestText); return Array.isArray(m.teamColoredRenderers) ? m.teamColoredRenderers : []; } catch { return []; } };
  const applyTint = () => viewer.setTeam(teamList(), SKU_TEAM[st.team]);

  function renderReport() {
    const r = st.report;
    report.replaceChildren();
    const verdict = r.error.length ? ['bad', '✗ A headset will not load this skin.'] : r.warn.length ? ['', '✓ Loads, with things to look at.'] : ['ok', '✓ Looks good.'];
    report.append(skuEl('div', { className: `sc-head ${verdict[0]}` }, verdict[1]));
    for (const [lvl, cls] of [['error', 'scn-err'], ['warn', 'scn-warn'], ['info', 'scn-info']]) {
      for (const t of r[lvl]) report.append(skuEl('div', { className: cls }, t));
    }
    meshes.replaceChildren();
    const team = teamList();
    for (const m of r.renderers || []) {
      const c = skuEl('input', { type: 'checkbox', checked: team.some((t) => t === m.path || t === m.name) });
      c.onchange = () => {
        const next = new Set(teamList().filter((t) => t !== m.path && t !== m.name));
        if (c.checked) next.add(m.path);
        const ordered = (r.renderers || []).map((x) => x.path).filter((p) => next.has(p));
        st.manifestText = setTeamRenderers(st.manifestText, ordered);
        st.report = checkSkin({ glb: st.glb, manifestText: st.manifestText });
        renderReport();
        applyTint();
      };
      meshes.append(skuEl('label', { className: 'flagopt', title: m.path }, c, `${m.name || m.path}`,
        skuEl('small', {}, ` ${m.materials.join(', ')} · ${m.triangles.toLocaleString('en')} tris`)));
    }
    if (!(r.renderers || []).length) meshes.append(skuEl('p', { className: 'hint' }, 'No meshes found.'));
  }

  async function show(pair, { modId = 0, source = '' } = {}) {
    st.glb = pair.glb;
    st.manifestText = pair.manifestText;
    st.baseName = pair.baseName;
    st.modId = modId;
    st.source = source;
    st.report = checkSkin({ glb: st.glb, manifestText: st.manifestText });
    viewWrap.hidden = false;
    after.hidden = !st.report.ok;
    after.querySelector('.btn:not(.ghost)').textContent = modId ? 'Update on mod.io…' : 'Publish…';
    status.textContent = `${pair.baseName}${source ? ` · ${source}` : ''}`;
    renderReport();
    try {
      await viewer.load(st.glb);
      applyTint();
    } catch (err) {
      status.textContent += ` · the preview could not draw it (${err.message})`;
    }
  }

  picker.onchange = async () => {
    const files = [...picker.files];
    picker.value = '';
    if (!files.length) return;
    try {
      await show(pairSkinFiles(await skuReadFiles(files)), { source: 'from this computer' });
    } catch (err) {
      status.textContent = err.message;
    }
  };

  function download() {
    zipWrite([
      { name: `${st.baseName}.glb`, data: st.glb },
      { name: `${st.baseName}.manifest.json`, data: new TextEncoder().encode(st.manifestText) },
    ]).then((zip) => deps.downloadBlob(zip, `${st.baseName}.zip`));
  }

  function browse() {
    const b = skuEl('div', { className: 'imgpicker' });
    const seg = skuEl('div', { className: 'seg' });
    const input = skuEl('input', { type: 'text', placeholder: 'Search skin names, or leave blank for the newest' });
    const s2 = skuEl('p', { className: 'hint' });
    const grid = skuEl('div', { className: 'imggrid scroll' });
    let tab = 'browse';
    let token = 0;
    const run = async () => {
      const mine = ++token;
      grid.replaceChildren();
      s2.textContent = 'Asking mod.io…';
      try {
        let mods;
        if (tab === 'mine') {
          if (!modioToken()) { s2.textContent = 'Sign in to mod.io (Export → Publish) to see your own skins.'; return; }
          mods = await modioMyTagged(SKIN_TAG);
        } else mods = (await modioSearchTagged(SKIN_TAG, input.value.trim())).data;
        if (mine !== token) return;
        s2.textContent = mods.length ? `${mods.length} skin${mods.length === 1 ? '' : 's'}` : 'None found.';
        for (const mod of mods) {
          grid.append(skuEl('button', { type: 'button', className: 'imgcard', title: `${mod.name} — mod.io ${mod.id}`, onclick: () => pick(mod, tab === 'mine') },
            skuEl('img', { src: modioUrlOrNull(mod.logo?.thumb_320x180) || '', alt: '', loading: 'lazy' }),
            skuEl('span', {}, mod.name || `Skin ${mod.id}`),
            skuEl('small', {}, `${mod.submitted_by?.username || ''} · ${(Number(mod.modfile?.filesize || 0) / 1e6).toFixed(1)} MB`)));
        }
      } catch (err) {
        if (mine === token) s2.textContent = `Could not reach mod.io: ${err.message}`;
      }
    };
    const pick = async (mod, mine) => {
      s2.textContent = `Downloading ${mod.name} (${(Number(mod.modfile?.filesize || 0) / 1e6).toFixed(1)} MB)…`;
      try {
        const files = await modioFetchModFiles(mod, SKU_MAX);
        const owned = mine || (modioCachedUsername() && mod.submitted_by?.username === modioCachedUsername());
        const pair = pairSkinFiles(files);
        openSkinDialog(deps, { pair, modId: owned ? mod.id : 0, source: `mod.io ${mod.id} by ${mod.submitted_by?.username || 'someone'}`, name: mod.name, summary: mod.summary });
      } catch (err) {
        s2.textContent = `Could not open it: ${err.message}`;
      }
    };
    for (const [k, label] of [['browse', 'Library'], ['mine', 'My skins']]) {
      const btn = skuEl('button', { type: 'button', className: 'btn' + (k === tab ? '' : ' ghost'), onclick: () => {
        tab = k;
        for (const x of seg.children) x.className = 'btn' + (x === btn ? '' : ' ghost');
        run();
      } }, label);
      seg.append(btn);
    }
    let debounce = null;
    input.oninput = () => { clearTimeout(debounce); debounce = setTimeout(run, 300); };
    b.append(seg, input, s2, grid);
    openDialog({ title: 'Player skins on mod.io', body: b, wide: true, actions: [{ label: 'Back', ghost: true, run: () => openSkinDialog(deps) }] });
    run();
  }

  async function publish() {
    if (!st.report?.ok) { toast('A headset would not load this skin; fix the errors first.', true); return; }
    if (!modioToken()) {
      const keep = { pair: { glb: st.glb, manifestText: st.manifestText, baseName: st.baseName }, modId: st.modId, source: st.source };
      deps.openSignInDialog(() => openSkinDialog(deps, keep), 'Publishing a skin puts it on mod.io under your own account.');
      return;
    }
    let owned = null;
    try { owned = st.modId ? (await modioMyTagged(SKIN_TAG)).find((m) => m.id === st.modId) || null : null; } catch { /* new is safe */ }
    const logo = await viewer.snapshot();
    const pic = skuEl('img', { src: URL.createObjectURL(logo), alt: '', style: 'width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:4px;display:block;margin:0 0 8px' });
    const pair = { glb: st.glb, manifestText: st.manifestText, baseName: st.baseName };
    openDialog({
      title: owned ? 'Update the skin on mod.io' : 'Publish the skin to mod.io',
      body: skuEl('div', {}, pic,
        skuEl('p', { className: 'hint' }, 'The picture is the preview as you left it, turned and tinted. '
          + (owned ? `This replaces the files of your entry "${owned.name}" (${owned.id}).`
            : 'This makes a new public entry under your mod.io account, tagged PlayerSkin. A Manager adds it to its organisation from its Online Library.'))),
      wide: true,
      fields: [
        { id: 'name', label: 'Name', value: owned?.name || start?.name || st.baseName.replace(/^Fbx_/, ''), hint: `At most ${MODIO_NAME_MAX} characters.` },
        { id: 'summary', label: 'Description', type: 'textarea', value: owned?.summary || start?.summary || '', hint: `10 to ${MODIO_SUMMARY_MAX} characters.` },
      ],
      actions: [
        { label: 'Back', ghost: true, run: () => openSkinDialog(deps, { pair, modId: st.modId, source: st.source }) },
        { label: owned ? 'Update' : 'Publish', keepOpen: true, run: async (v, ui) => {
          const problem = modioListingProblem(v.name, v.summary);
          if (problem) { ui.status(problem, true); return; }
          ui.busy(true);
          ui.enable(owned ? 'Update' : 'Publish', false);
          ui.status(`Uploading ${(st.glb.byteLength / 1e6).toFixed(1)} MB to mod.io…`);
          try {
            const mod = await modioPublishSkin({ glb: st.glb, manifestText: st.manifestText, baseName: st.baseName,
              name: v.name.trim(), summary: v.summary.trim(), logo, modId: owned?.id || 0 });
            ui.close();
            const url = modioUrlOrNull(mod.profile_url);
            openDialog({
              title: owned ? 'Skin updated' : 'Skin published',
              body: skuEl('div', {}, skuEl('p', {}, `"${mod.name}" is on mod.io as ${mod.id}.`),
                url ? skuEl('p', {}, skuEl('a', { href: url, target: '_blank', rel: 'noopener' }, url)) : '',
                skuEl('p', {}, 'In the Manager: Library → cloud icon → SKINS, select it, Add. It is then in the skin menu of every headset card.')),
              actions: [{ label: 'Done', run: () => {} }],
            });
          } catch (err) {
            ui.status(err.message, true);
            ui.enable(owned ? 'Update' : 'Publish', true);
            ui.busy(false);
          }
        } },
      ],
    });
  }

  openDialog({ title: 'Player skins', body, wide: 'x', actions: [{ label: 'Close', ghost: true, run: () => {} }] });
  if (start?.pair) show(start.pair, start);
}
