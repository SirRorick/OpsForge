// ---------------------------------------------------------------------------
// mod.io — the Spatial Ops map library
// ---------------------------------------------------------------------------
// Everything that talks to mod.io lives here. Reads use a read-only api_key,
// shipped in the source because mod.io api_keys cannot create, edit or delete
// anything — that is what makes browsing token-free. Writes use the author's
// own user OAuth token — not a personal access token from mod.io/me/access,
// which is bound to the account it was issued for and refuses a game it isn't
// on the team of. The OAuth token represents the person instead, the same way
// the game itself gets one when someone signs into mod.io in-headset: mod.io
// emails a 5-digit code, and exchanging it hands back the token. Kept only in
// this tab's sessionStorage — or this browser's localStorage when the author
// ticks "keep me signed in" — and sent as `Authorization: Bearer` straight to
// `g-11054.modapi.io`. Nothing passes through anyone else's hands.
//
// The token is stored and sent, never logged and never written into a map
// file — `format.js` guarantees a byte-identical round trip for untouched
// objects, so nothing about mod.io may enter the serialised output. That is
// why the guid -> mod-id map lives in localStorage too, beside the token.
//
// Every failure path here degrades the way `tryLoadDiskPacks` does: the
// library is a bonus, and losing it must never stop a file opening from disk.
// ---------------------------------------------------------------------------

import { zipRead, zipLooksLikeArchive, zipWrite } from './zip.js';
import { readCapped } from './format.js';

const MODIO_GAME_ID = 11054;
const MODIO_HOST = 'https://g-11054.modapi.io/v1';
const MODIO_API_KEY = 'cab6c931ec40e3940a326c6d89217bc6'; // read-only, public by design
const MODIO_TOKEN_KEY = 'spatialops.modio.token'; // the author's own write token
const MODIO_USER_KEY = 'spatialops.modio.username'; // cached, so Export need not re-validate to redraw
const MODIO_MINE_KEY = 'spatialops.modio.mine'; // map guid -> mod id, for updates

/** localStorage, or null where there is none — same guard as `checkpointStore`. */
function modioStore(kind = 'localStorage') {
  try {
    const s = globalThis[kind];
    if (!s) return null;
    const probe = '__spatialops_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

// The write token lives in this tab's sessionStorage unless the author asked to
// stay signed in, and only then in localStorage. A token that outlives the tab
// is a token any later script on the page could read, and most sign-ins are
// for one publish. A token already in localStorage from before this choice
// existed is honoured as a "remember me" — nobody is signed out by an update.
const sessionStore = () => modioStore('sessionStorage');

function readBoth(key) {
  try {
    return sessionStore()?.getItem(key) || modioStore()?.getItem(key) || null;
  } catch {
    return null;
  }
}

export function modioToken() {
  return readBoth(MODIO_TOKEN_KEY);
}

export function modioCachedUsername() {
  return readBoth(MODIO_USER_KEY);
}

/** Whether the token on hand is one kept past the end of the tab. */
export function modioRememberSignIn() {
  try { return !!modioStore()?.getItem(MODIO_TOKEN_KEY); } catch { return false; }
}

/** `username` is whatever `GET /me` returned when the token was validated — kept
 *  alongside it so Export can show who is signed in without a request on every open. */
export function modioSaveToken(token, username, remember = false) {
  modioForgetToken();
  try {
    const store = remember ? modioStore() : sessionStore();
    store?.setItem(MODIO_TOKEN_KEY, token);
    if (username) store?.setItem(MODIO_USER_KEY, username);
  } catch { /* fine */ }
}

export function modioForgetToken() {
  for (const store of [modioStore(), sessionStore()]) {
    try {
      store?.removeItem(MODIO_TOKEN_KEY);
      store?.removeItem(MODIO_USER_KEY);
    } catch { /* fine */ }
  }
}

/**
 * A URL the mod.io API handed back, if it points at mod.io, or null.
 *
 * Thumbnails, profile pages and downloads all arrive as strings in API
 * responses, and a string is not a promise about where it leads. Only https
 * on mod.io's own domains is followed.
 */
export function modioUrlOrNull(value) {
  try {
    const u = new URL(String(value || ''));
    if (u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    const ok = ['mod.io', 'modcdn.io', 'modapi.io'].some((d) => host === d || host.endsWith(`.${d}`));
    return ok ? u.href : null;
  } catch {
    return null;
  }
}

/** A map download larger than this is not a map. The biggest in the library is tens of KB. */
const MODIO_MAX_DOWNLOAD = 32 * 1048576;

export function modioMineMap() {
  try {
    const raw = modioStore()?.getItem(MODIO_MINE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function modioRecordMine(guid, modId) {
  try {
    const map = modioMineMap();
    map[guid] = modId;
    modioStore()?.setItem(MODIO_MINE_KEY, JSON.stringify(map));
  } catch { /* fine */ }
}

async function modioError(res) {
  let message = `mod.io request failed (${res.status})`;
  let errors = null;
  try {
    const body = await res.json();
    if (body?.error?.message) message = body.error.message;
    errors = body?.error?.errors || null;
  } catch { /* body wasn't JSON */ }
  const err = new Error(message);
  err.status = res.status;
  err.errors = errors;
  return err;
}

/**
 * Every call: `api_key` when there is no token, `Bearer` when there is. A
 * `URLSearchParams` body needs its `Content-Type` set by hand — left to
 * `fetch`, it appends `;charset=UTF-8`, and mod.io's tag endpoints reject
 * that suffix with the same strict `application/x-www-form-urlencoded` check
 * `modioFormRequest` already works around for the oauth endpoints.
 */
async function modioRequest(path, { method = 'GET', token, params, body } = {}) {
  const url = new URL(MODIO_HOST + path);
  if (!token) url.searchParams.set('api_key', MODIO_API_KEY);
  for (const [k, v] of Object.entries(params || {})) {
    if (v != null) url.searchParams.set(k, v);
  }
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body instanceof URLSearchParams) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  const res = await fetch(url, { method, headers, body });
  if (!res.ok) throw await modioError(res);
  return res.status === 204 ? null : res.json();
}

/**
 * The tags that mark a mod as something other than a map. They are the
 * game's own tag options on mod.io (`GET /games/11054/tags`, read 2026-11-28):
 * maps carry only their mode tags, and every other kind of content carries one
 * of these. A map library hides all of them.
 */
export const MODIO_NON_MAP_TAGS = ['ImageObject', 'WeaponVideoTooltip', 'PlayerSkin', 'Scenario', 'VFX Themes'];

/** Whether a mod is a map, by the absence of every non-map tag. */
export function modioIsMap(mod) {
  return !mod?.tags?.some((t) => MODIO_NON_MAP_TAGS.includes(t?.name));
}

export async function modioSearch(query, offset = 0) {
  return modioRequest(`/games/${MODIO_GAME_ID}/mods`, {
    params: { _q: query || undefined, _sort: '-popular', _limit: 20, _offset: offset, 'tags-not-in': MODIO_NON_MAP_TAGS.join(',') },
  });
}

/**
 * One mod by its id.
 *
 * For a link that names a map: `?map=1234` in the editor's own address is a
 * mod id and nothing else, so opening it is a single read of the one mod rather
 * than a search that might not find it. Token-free like every other read here,
 * so a shared link works for somebody who has never signed in.
 */
export async function modioFetchMod(id) {
  return modioRequest(`/games/${MODIO_GAME_ID}/mods/${encodeURIComponent(id)}`);
}

/**
 * Every mod in the library whose map carries this guid.
 *
 * A map's guid is its identity to the *game*, not to mod.io: the file a headset
 * writes is named for the map's name and its guid, so two library entries
 * carrying one guid are two entries the headset cannot keep apart — download
 * both and the second lands on top of the first. mod.io has no idea any of that
 * is happening, and will happily host as many as are submitted.
 *
 * The guid is in `metadata_blob`, which is a string as far as mod.io is
 * concerned, so this asks the only question a string can be asked: does it
 * contain this. A guid is 32 hex characters and nothing else in the blob looks
 * remotely like one, so the match is exact in practice — checked against the
 * live library, where a real guid returns its own entries and an unused one
 * returns nothing.
 *
 * Token-free, like every other read here, because the question matters whether
 * or not anybody is signed in: a map downloaded from the library and published
 * back under a new name collides exactly as badly as a map published twice by
 * its own author, and the person doing it may never have signed in at all.
 *
 * Blob-less mods cannot answer and are not found — about a third of the library,
 * mostly maps published by tools that never wrote one. So a hit is proof of a
 * clash and a miss is not proof of no clash, which is why nothing downstream
 * treats this as permission rather than as a warning.
 */
export async function modioFindByGuid(guid) {
  if (!/^[0-9a-f]{32}$/i.test(guid || '')) return [];
  const body = await modioRequest(`/games/${MODIO_GAME_ID}/mods`, {
    params: { 'metadata_blob-lk': `*${guid}*`, _limit: 20 },
  });
  return body.data || [];
}

/** A downloaded mod's file, unzipped if it is one — `{name, text}`. A mod
 *  uploaded as a bare map file still opens, since the PK magic is checked
 *  before unzipping rather than assumed. */
export async function modioFetchMapText(mod) {
  const url = modioUrlOrNull(mod?.modfile?.download?.binary_url);
  if (!url) throw new Error('This map has no file to download.');
  if (Number(mod.modfile.filesize) > MODIO_MAX_DOWNLOAD) throw new Error('That file is far too large to be a map.');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const buf = (await readCapped(res.body, MODIO_MAX_DOWNLOAD, 'download')).buffer;
  if (zipLooksLikeArchive(buf)) {
    const [entry] = await zipRead(buf);
    if (!entry) throw new Error('The archive has nothing in it.');
    return { name: entry.name, text: new TextDecoder().decode(entry.bytes) };
  }
  return { name: mod.name, text: new TextDecoder().decode(buf) };
}

/** `GET /me` is the cheapest way to prove a token is real, and hands back the username. */
export async function modioValidateToken(token) {
  if (!token) throw new Error('No token given.');
  return modioRequest('/me', { token });
}

/**
 * A personal access token (mod.io/me/access) is bound to the resource it was
 * issued for — a *user's own account*, not a game — so `POST
 * /games/11054/mods` answers "does not grant access to this resource" no
 * matter which of the three scope switches are ticked, and a game-scoped
 * token isn't offered at all unless the account is on the Spatial Ops team.
 * That instrument is the wrong one for a third-party tool.
 *
 * A user OAuth token is the right one: it represents the person rather than
 * one resource, so it can submit to any game that accepts community
 * submissions — the same token the game itself gets when someone signs into
 * mod.io in-headset. mod.io hands it out over email: request a code, the
 * author reads it out of their inbox, exchange it for the token.
 */
/**
 * The two oauth endpoints reject query-string parameters outright — a plain
 * `415 Missing Content-Type header` — where every other endpoint here accepts
 * them. They want a real `application/x-www-form-urlencoded` body instead.
 */
async function modioFormRequest(path, fields) {
  const body = new URLSearchParams({ api_key: MODIO_API_KEY, ...fields });
  const res = await fetch(MODIO_HOST + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) throw await modioError(res);
  return res.status === 204 ? null : res.json();
}

export async function modioRequestEmailCode(email) {
  await modioFormRequest('/oauth/emailrequest', { email });
}

/** The 5-digit code from the email, exchanged for the user's own access token. */
export async function modioExchangeEmailCode(code) {
  const body = await modioFormRequest('/oauth/emailexchange', { security_code: code });
  return body.access_token;
}

export async function modioMyMods() {
  const token = modioToken();
  if (!token) return [];
  const body = await modioRequest('/me/mods', { token, params: { game_id: MODIO_GAME_ID } });
  return body.data;
}

/**
 * `metadataBlob` is the small JSON header the game itself submits beside every
 * map — guid, edited time, and the bounds in metres. The library carries one
 * on every map the game uploaded and on nothing else, so a map published
 * without it is marked as not-from-the-game whatever its file says.
 */
export async function modioAddMod({ name, summary, logo, logoName = 'logo.jpg', visible = true, tags, metadataBlob } = {}) {
  const token = modioToken();
  if (!token) throw new Error('Sign in to mod.io before publishing.');
  const form = new FormData();
  form.set('name', name);
  if (summary) form.set('summary', summary);
  form.set('logo', logo, logoName);
  form.set('visible', visible ? '1' : '0');
  if (metadataBlob) form.set('metadata_blob', metadataBlob);
  for (const tag of tags || []) form.append('tags[]', tag);
  return modioRequest(`/games/${MODIO_GAME_ID}/mods`, { method: 'POST', token, body: form });
}

export async function modioEditMod(id, { name, summary, logo, metadataBlob } = {}) {
  const token = modioToken();
  if (!token) throw new Error('Sign in to mod.io before editing.');
  const form = new FormData();
  if (name != null) form.set('name', name);
  if (summary != null) form.set('summary', summary);
  if (logo) form.set('logo', logo, 'logo.jpg');
  if (metadataBlob) form.set('metadata_blob', metadataBlob);
  return modioRequest(`/games/${MODIO_GAME_ID}/mods/${id}`, { method: 'POST', token, body: form });
}

/**
 * Tags live on their own endpoints — Edit Mod ignores a `tags[]` field, so
 * changing them on an update means adding and removing them by hand. Adding
 * one the mod already carries is harmless, which leaves only the stale ones
 * needing a delete. Both endpoints want a form body rather than query
 * parameters, the delete included.
 */
async function modioTagRequest(id, method, tags) {
  const token = modioToken();
  if (!token) throw new Error('Sign in to mod.io before editing.');
  if (!tags?.length) return;
  const body = new URLSearchParams();
  for (const tag of tags) body.append('tags[]', tag);
  await modioRequest(`/games/${MODIO_GAME_ID}/mods/${id}/tags`, { method, token, body });
}

export const modioAddTags = (id, tags) => modioTagRequest(id, 'POST', tags);
export const modioDeleteTags = (id, tags) => modioTagRequest(id, 'DELETE', tags);

export async function modioAddModfile(id, { zip, version, changelog, active = true } = {}) {
  const token = modioToken();
  if (!token) throw new Error('Sign in to mod.io before publishing.');
  const form = new FormData();
  // `upload.zip` is what the game names its own submissions, and mod.io keeps
  // the name it was given — `upload-xxxx.zip` beside `map-xxxx.zip` is the one
  // difference a person browsing the library would notice.
  form.set('filedata', zip, 'upload.zip');
  if (version) form.set('version', version);
  if (changelog) form.set('changelog', changelog);
  form.set('active', active ? '1' : '0');
  return modioRequest(`/games/${MODIO_GAME_ID}/mods/${id}/files`, { method: 'POST', token, body: form });
}

// ---------------------------------------------------------------------------
// Images for the Custom Image object
// ---------------------------------------------------------------------------
// A custom image is not inside the map that shows it. It is a mod of its own,
// tagged `ImageObject` ("Map Objects - Images"), and the map's CustomImage
// object carries only its id. Read off all 354 the game had uploaded by
// 2026-10-08, every one is the same shape, and an upload from here copies it:
//
//   summary   "Image for map object."
//   logo      the image itself, at its own size
//   modfile   a zip holding the one image under its own file name
//   tags      ImageObject, and nothing else
//   visible   1, no metadata blob
//
// The logo has mod.io's own limits, so the image does too: PNG or JPEG, at
// most 8 MB, at least 512 x 288. The Manager also refuses anything over
// 2048 x 2048, so this does too. The headset reads the picture out of the
// modfile, which holds the one image and nothing else, as the zip below does.
//
// **What a headset will show** (Spatial Ops 1.7): only an image in the playing
// organisation's Custom Images, which the Manager keeps (up to 30) and adds an
// image to when it uploads one. A headset outside an organisation shows none.
// So an upload from here is a real mod.io image that no headset will draw: the
// working route is to upload in the Manager and pick the image here, under My
// images.

export const IMAGE_OBJECT_TAG = 'ImageObject';
export const IMAGE_SUMMARY = 'Image for map object.';
export const IMAGE_MAX_BYTES = 8 * 1048576;
export const IMAGE_MIN_SIZE = { width: 512, height: 288 };
export const IMAGE_MAX_SIZE = { width: 2048, height: 2048 };
export const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg' };

/** Whether a mod is an image rather than a map. */
export function modioIsImage(mod) {
  return !!mod?.tags?.some((t) => t?.name === IMAGE_OBJECT_TAG);
}

/** Public images, newest first, optionally searched by name. Token-free. */
export async function modioSearchImages(query, offset = 0) {
  return modioRequest(`/games/${MODIO_GAME_ID}/mods`, {
    params: { _q: query || undefined, _sort: '-date_added', _limit: 30, _offset: offset, tags: IMAGE_OBJECT_TAG },
  });
}

/** The signed-in person's own images, newest first. */
export async function modioMyImages() {
  return (await modioMyMods()).filter(modioIsImage)
    .sort((a, b) => (b.date_added || 0) - (a.date_added || 0));
}

/**
 * One image by its mod id, as the scene draws it: `{ id, name, url }`, where
 * `url` is the full-size picture. `url` is null for a mod that exists and is
 * not an image, and the whole thing throws for one that does not exist.
 *
 * The logo rather than the modfile: it is the same picture for every upload
 * the game has made, it is served with an open CORS header so WebGL can use
 * it, and it needs no unzipping. The thumbnails are crops to 16:9 and would
 * draw the wrong shape.
 */
export async function modioImageInfo(id) {
  const mod = await modioFetchMod(id);
  return {
    id: mod.id,
    name: String(mod.name || ''),
    url: modioIsImage(mod) ? modioUrlOrNull(mod.logo?.original) : null,
    thumb: modioUrlOrNull(mod.logo?.thumb_320x180),
    by: String(mod.submitted_by?.username || ''),
  };
}

/**
 * Publish one image the way the game does, under the signed-in person's own
 * account, and hand back the new mod. Two requests: the mod with the image as
 * its logo, then the zip as its file. A failure between the two leaves an
 * image with no file, which is said so the person can delete it on mod.io.
 */
export async function modioUploadImage({ file, name }) {
  const ext = IMAGE_TYPES[file?.type];
  if (!ext) throw new Error('Only PNG and JPEG images can be uploaded.');
  if (file.size > IMAGE_MAX_BYTES) throw new Error('That image is over the 8 MB mod.io allows.');
  const mod = await modioAddMod({
    name, summary: IMAGE_SUMMARY, logo: file, logoName: `logo.${ext}`, visible: true, tags: [IMAGE_OBJECT_TAG],
  });
  try {
    const zip = await zipWrite([{ name: file.name || `image.${ext}`, data: new Uint8Array(await file.arrayBuffer()) }]);
    await modioAddModfile(mod.id, { zip });
  } catch (err) {
    err.message = `The image entry ${mod.id} was created on mod.io but its file did not upload (${err.message}). `
      + 'Delete it on mod.io and try again.';
    throw err;
  }
  return mod;
}

// ---------------------------------------------------------------------------
// Scenarios and player skins (Spatial Ops 1.7)
// ---------------------------------------------------------------------------
// Both are mods of their own, published by the Manager and listed in its
// Online Library, which is where an organisation picks them up: the Manager
// downloads a scenario into its library, and adds a skin to the organisation.
// Read off every one on mod.io on 2026-11-28, an upload from here copies the
// Manager's shape:
//
//   scenario  tag `Scenario`; modfile a zip holding the one .json under its
//             own name; metadata_blob {"contentId": 32 hex, "formatVersion": 1,
//             "ruleSets": [the file's section keys], "contentHash": SHA-256
//             hex of the file's bytes}. The Manager keys its library on
//             contentId and compares the hash to see a change, so an update
//             keeps the contentId it was first given.
//   skin      tag `PlayerSkin`; modfile a zip holding `<name>.glb` and
//             `<name>.manifest.json`; no metadata blob.
//
// The Manager's limits on its own publish window, kept here too: a name of at
// most 50 characters, a description of 10 to 250, a PNG or JPEG picture from
// 512 x 288 to 2048 x 2048. Only the mod.io account that published one can
// update it, which is mod.io's own rule.

export const SCENARIO_TAG = 'Scenario';
/** The game's mod.io tag for themes. The Manager does not read it; a scenario
 * carrying themes is tagged with it as well so people can find it. */
export const THEMES_TAG = 'VFX Themes';
export const SKIN_TAG = 'PlayerSkin';
export const MODIO_NAME_MAX = 50;
export const MODIO_SUMMARY_MIN = 10;
export const MODIO_SUMMARY_MAX = 250;

const modioHasTag = (mod, tag) => !!mod?.tags?.some((t) => t?.name === tag);
export const modioIsScenario = (mod) => modioHasTag(mod, SCENARIO_TAG);
export const modioIsSkin = (mod) => modioHasTag(mod, SKIN_TAG);

/** Public mods carrying one tag, newest first, optionally searched by name. Token-free. */
export async function modioSearchTagged(tag, query, offset = 0) {
  return modioRequest(`/games/${MODIO_GAME_ID}/mods`, {
    params: { _q: query || undefined, _sort: '-date_added', _limit: 30, _offset: offset, tags: tag },
  });
}

/** The signed-in person's own mods carrying one tag, newest first. */
export async function modioMyTagged(tag) {
  return (await modioMyMods()).filter((m) => modioHasTag(m, tag))
    .sort((a, b) => (b.date_added || 0) - (a.date_added || 0));
}

/** A mod's metadata blob as an object, or null. */
export function modioBlobOf(mod) {
  try {
    const v = JSON.parse(mod?.metadata_blob || 'null');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** Every file in a mod's modfile: `[{ name, bytes }]`. A bare file comes back as one entry. */
export async function modioFetchModFiles(mod, cap = MODIO_MAX_DOWNLOAD) {
  const url = modioUrlOrNull(mod?.modfile?.download?.binary_url);
  if (!url) throw new Error('This entry has no file to download.');
  if (Number(mod.modfile.filesize) > cap) throw new Error('That file is larger than OpsForge will download.');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const bytes = (await readCapped(res.body, cap, 'download'));
  if (zipLooksLikeArchive(bytes.buffer)) return zipRead(bytes.buffer);
  return [{ name: mod.modfile.filename || mod.name || 'file', bytes }];
}

/** SHA-256 of some bytes as lowercase hex: the Manager's `contentHash`. */
export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A fresh content id, as the Manager mints one: 32 lowercase hex digits. */
export const newContentId = () => crypto.randomUUID().replace(/-/g, '');

/** The scenario mod's metadata blob, in the Manager's key order. */
export async function scenarioMetadataBlob({ bytes, contentId, ruleSets }) {
  return JSON.stringify({ contentId, formatVersion: 1, ruleSets, contentHash: await sha256Hex(bytes) });
}

/**
 * Check a publish window's text the way the Manager's does. Returns a reason,
 * or '' when it is fine. The Manager cuts a longer description at 250; this
 * asks for it to be cut instead, so what is published is what was read.
 */
export function modioListingProblem(name, summary) {
  if (!String(name || '').trim()) return 'Give it a name.';
  if (String(name).length > MODIO_NAME_MAX) return `The name is ${String(name).length} characters; mod.io listings from the Manager take at most ${MODIO_NAME_MAX}.`;
  const s = String(summary || '').trim();
  if (s.length < MODIO_SUMMARY_MIN) return `The description needs at least ${MODIO_SUMMARY_MIN} characters.`;
  if (s.length > MODIO_SUMMARY_MAX) return `The description is ${s.length} characters; at most ${MODIO_SUMMARY_MAX}.`;
  return '';
}

/**
 * Publish a new entry, or a new version of one the signed-in account owns.
 * `files` is `[{ name, data: Uint8Array }]`, zipped as the modfile. With
 * `modId`, the listing is edited and the file replaced; without, a new mod is
 * created with `tags`. A failure after the mod was created says so, since the
 * entry then exists without a file.
 */
async function modioPublishFiles({ modId, name, summary, logo, logoName, tags, metadataBlob, files, changelog }) {
  const zip = await zipWrite(files);
  if (modId) {
    await modioEditMod(modId, { name, summary, logo, metadataBlob });
    await modioAddModfile(modId, { zip, changelog });
    return modioFetchMod(modId);
  }
  const mod = await modioAddMod({ name, summary, logo, logoName, visible: true, tags, metadataBlob });
  try {
    await modioAddModfile(mod.id, { zip, changelog });
  } catch (err) {
    err.message = `The entry ${mod.id} was created on mod.io but its file did not upload (${err.message}). `
      + 'Publish again to finish it, or delete it on mod.io.';
    err.modId = mod.id;
    throw err;
  }
  return mod;
}

/**
 * Publish a scenario file. `text` is the file exactly as it will be read,
 * `fileName` its name inside the zip, `ruleSets` its section keys. With
 * `modId` the entry is updated and keeps `contentId`.
 */
export async function modioPublishScenario({ text, fileName, name, summary, logo, ruleSets, modId, contentId, themes = false }) {
  const bytes = new TextEncoder().encode(text);
  const id = contentId && /^[0-9a-f]{32}$/.test(contentId) ? contentId : newContentId();
  const metadataBlob = await scenarioMetadataBlob({ bytes, contentId: id, ruleSets });
  const tags = themes ? [SCENARIO_TAG, THEMES_TAG] : [SCENARIO_TAG];
  let mod = await modioPublishFiles({
    modId, name, summary, logo, logoName: logo?.type === 'image/png' ? 'logo.png' : 'logo.jpg',
    tags, metadataBlob, files: [{ name: fileName, data: bytes }],
  });
  // An update keeps the entry's tags; one that gained themes gains the tag
  // too. A failure here leaves the scenario published, only harder to find.
  if (modId && themes && !modioHasTag(mod, THEMES_TAG)) {
    try { await modioAddTags(modId, [THEMES_TAG]); mod = await modioFetchMod(modId); } catch { /* the upload stands */ }
  }
  return { mod, contentId: id };
}

/** Publish a player skin: the model and its manifest, under one base name. */
export async function modioPublishSkin({ glb, manifestText, baseName, name, summary, logo, modId }) {
  const files = [
    { name: `${baseName}.glb`, data: glb },
    { name: `${baseName}.manifest.json`, data: new TextEncoder().encode(manifestText) },
  ];
  return modioPublishFiles({ modId, name, summary, logo, logoName: 'logo.png', tags: [SKIN_TAG], files });
}
