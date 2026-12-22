// ---------------------------------------------------------------------------
// scenarioui.js — the Scenario tab and the scenario editor
// ---------------------------------------------------------------------------
// A scenario (Spatial Ops 1.7) is one JSON file the Manager loads for a
// session. This is where a person writes one, beside the map it is for:
//
//   the Scenario tab   which scenario is open, the Manager's import check and
//                      the map's fit, both live; open, save, publish; the
//                      scenarios kept in this browser.
//   the editor         the studio's left column: the steps the studio and the
//                      builder (scenariobuilder.js) register, in their order,
//                      with Back and Next, and the file itself last. Every
//                      step and the file edit the same text.
//
// The text is the scenario. Steps rewrite it as plain two-space JSON; the
// file view edits it directly. Nothing about a scenario enters the map file.
// It is kept in this browser (localStorage) and, in LBE mode, in the project.
//
// app.js hands in what it owns (dialogs, toasts, sign-in, the map's objects);
// this module imports nothing from it. Every top-level name starts `scu`
// because the bundle is one scope.
// ---------------------------------------------------------------------------

import { SCN_MODES, SCN_MANAGERS, SCN_MANAGER_LATEST } from './scenarioschema.js';
import { validateScenario, scenarioSummary } from './scenariocheck.js';
import { checkScenario } from './scenario.js';
import { drawWordmark } from './wordmark.js';
import {
  modioToken, modioCachedUsername, modioSearchTagged, modioMyTagged, modioFetchModFiles, modioBlobOf,
  modioPublishScenario, modioListingProblem, modioUrlOrNull, SCENARIO_TAG, MODIO_NAME_MAX, MODIO_SUMMARY_MAX,
} from './modio.js';

const SCU_STORE = 'opsforge.scenarios';
const SCU_CURRENT = 'opsforge.scenario.current';
const SCU_MANAGER = 'opsforge.scenario.manager';
const SCU_MAX_KEPT = 40;
const SCU_MODE_NAME = Object.fromEntries(SCN_MODES.map((m) => [m.id, m.name]));

// -- templates ----------------------------------------------------------------
// The first four are the Manager's scenario authoring guide's own examples
// (§7.1); the rest are short patterns the guide describes, written out.
export const SCENARIO_TEMPLATES = [
  { id: 'blank', name: 'Blank', note: 'Version 1 and nothing else: runs in any mode and changes nothing.',
    data: { version: 1, id: 'my-scenario', name: 'My scenario', author: '', description: '' } },
  { id: 'clock-rounds', name: 'Three rounds on the clock', note: 'Team Deathmatch, 15 minutes split into three rounds; the team that scores more in a round wins it. From the guide.',
    data: { version: 1, id: 'tdm-three-rounds', name: 'Three rounds', title: 'Three Rounds',
      modes: { TeamDeathMatch: { rules: { GameDuration: 900 }, rounds: { count: 3 } } } } },
  { id: 'wipe-rounds', name: 'Five rounds, wipe-out', note: 'Team Deathmatch: a round ends when one team is wiped out, the dead stay out until the next. From the guide.',
    data: { version: 1, id: 'tdm-rounds', name: 'TDM rounds', title: 'Five Rounds',
      modes: { TeamDeathMatch: { rules: { GameDuration: 43200 }, scoring: { kill: 100 }, rounds: { count: 5 }, overrideMatchEnd: true } },
      counters: { roundsPlayed: { per: 'match' }, roundOver: { per: 'match' } },
      triggers: [
        { onEvent: 'GameStart', actions: [{ action: 'setRespawn', target: 'everyone', allowed: false, message: 'Out until the next round' }] },
        { onEvent: 'PlayerDeath', delay: 7, conditions: [{ condition: 'teamAlive', value: 0 }, { condition: 'counter', name: 'roundOver', value: 0 }],
          actions: [{ action: 'showCountdown' }, { action: 'revive', target: 'everyone', delay: 3 }, { action: 'resetCounter', name: 'roundOver' }] },
        { onEvent: 'PlayerDeath', conditions: [{ condition: 'teamAlive', value: 0 }, { condition: 'counter', name: 'roundOver', value: 0 }],
          actions: [{ action: 'endRound', teamBy: 'alive' }, { action: 'showMessage', teamBy: 'alive', title: 'victory', text: 'Round won' },
            { action: 'showMessage', teamOf: 'victim', title: 'defeat', text: 'Round lost' }, { action: 'addCounter', name: 'roundOver' },
            { action: 'addCounter', name: 'roundsPlayed' }] },
        { onEvent: 'PlayerDeath', conditions: [{ condition: 'counter', name: 'roundOver', value: 1 }, { condition: 'counter', name: 'roundsPlayed', compare: '>=', value: 5 }],
          actions: [{ action: 'endMatch' }] },
      ] } },
  { id: 'first-to-three', name: 'First to three rounds', note: 'Team Deathmatch: wipe-out rounds, and the first team to win three wins the match. From the guide.',
    data: { version: 1, id: 'tdm-permadeath-rounds', name: 'First to three', title: 'First To Three',
      modes: { TeamDeathMatch: { rules: { GameDuration: 43200 }, rounds: { standing: ['roundsWon'] }, overrideMatchEnd: true } },
      counters: { roundOver: { per: 'match' }, wins: { per: 'team' } },
      triggers: [
        { onEvent: 'GameStart', actions: [{ action: 'setRespawn', target: 'everyone', allowed: false, message: 'Out until the next round' }] },
        { onEvent: 'PlayerDeath', delay: 7, conditions: [{ condition: 'teamAlive', value: 0 }, { condition: 'counter', name: 'roundOver', value: 0 }],
          actions: [{ action: 'showCountdown' }, { action: 'revive', target: 'everyone', delay: 3 }, { action: 'resetCounter', name: 'roundOver' }] },
        { onEvent: 'PlayerDeath', conditions: [{ condition: 'teamAlive', value: 0 }, { condition: 'counter', name: 'roundOver', value: 0 }],
          actions: [{ action: 'endRound', teamBy: 'alive' }, { action: 'showMessage', teamBy: 'alive', title: 'victory', text: 'Round won' },
            { action: 'showMessage', teamOf: 'victim', title: 'defeat', text: 'Round lost' }, { action: 'addCounter', name: 'wins', teamBy: 'alive' },
            { action: 'addCounter', name: 'roundOver' }] },
        { onEvent: 'PlayerDeath', conditions: [{ condition: 'counter', name: 'roundOver', value: 1 }, { condition: 'counter', name: 'wins', team: 1, compare: '>=', value: 3 }],
          actions: [{ action: 'endMatch' }] },
        { onEvent: 'PlayerDeath', conditions: [{ condition: 'counter', name: 'roundOver', value: 1 }, { condition: 'counter', name: 'wins', team: 2, compare: '>=', value: 3 }],
          actions: [{ action: 'endMatch' }] },
      ] } },
  { id: 'loadout', name: 'Starting loadout', note: 'Team Deathmatch with holsters: each team starts with a handgun, a grenade and a shotgun.',
    data: { version: 1, id: 'loadout', name: 'Starting loadout',
      modes: { TeamDeathMatch: { rules: { WeaponSource: ['Spawners', 'Holsters'] },
        scopes: [
          { scopeType: 'team', id: 1, holsters: { waistLeft: 'Handgun', chestLeft: 'Grenade', backRight: 'Shotgun' } },
          { scopeType: 'team', id: 2, holsters: { waistLeft: 'Handgun', chestLeft: 'Grenade', backRight: 'Shotgun' } },
        ] } } } },
  { id: 'medic', name: 'A medic on each team', note: 'Team Deathmatch: whoever runs the match gives one player on each team the Medic role; medics start with health kits and more health.',
    data: { version: 1, id: 'medics', name: 'Medics',
      modes: { TeamDeathMatch: { rules: { WeaponSource: ['Spawners', 'Holsters'] },
        scopes: [{ scopeType: 'scenarioTag', id: 'medic', label: 'Medic', required: true, maxPlayers: 1,
          stats: { healthMultiplier: 1.5 }, holsters: { chestLeft: 'Healthpack', chestRight: 'Healthpack' } }] } } } },
  { id: 'waves', name: 'Survival waves', note: 'Co-op Survival: waves on a spawn budget that grows each wave and with each player.',
    data: { version: 1, id: 'growing-waves', name: 'Growing waves',
      modes: { Survival: { waves: {
        base: { waveType: 'distributed', spawnBudget: 6, distribution: { Handgun: 3, SMG: 2, Shotgun: 1 } },
        scaler: [
          { count: 'waves', parameter: 'spawnBudget', operation: 'additive', value: 3 },
          { count: 'allPlayers', parameter: 'spawnBudget', operation: 'additive', value: 2 },
        ],
        waves: { 5: { waveType: 'botGroups', botGroups: [{ botTypes: { SMG: 6 } }, { botTypes: { Helicopter: 1 }, startAfter: 'cleared' }] } },
      } } } } },
  { id: 'label-spawn', name: 'Bots around a label', note: 'Team Deathmatch: two enemy bots appear around every object labelled "north" when the match starts. Label an object north in the inspector.',
    data: { version: 1, id: 'north-ambush', name: 'North ambush',
      modes: { TeamDeathMatch: {} },
      triggers: [{ onEvent: 'GameStart', actions: [{ action: 'spawnBot', team: 2, type: 'SMG', count: 2, position: 'label', label: 'north', radius: 2, minRadius: 0.5 }] }] } },
];

const scuIsObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const scuPretty = (d) => `${JSON.stringify(d, null, 2)}\n`;
const scuKey = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const scuFileName = (d) => `${String(d?.id || d?.name || 'scenario').trim().replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'scenario'}.json`;

function scuStore() {
  try {
    const s = globalThis.localStorage;
    s.setItem('__scu__', '1');
    s.removeItem('__scu__');
    return s;
  } catch {
    return null;
  }
}
function scuReadKept() {
  try {
    const v = JSON.parse(scuStore()?.getItem(SCU_STORE) || '[]');
    return Array.isArray(v) ? v.filter((e) => e && typeof e.text === 'string' && typeof e.key === 'string') : [];
  } catch {
    return [];
  }
}
function scuWriteKept(list) {
  try {
    scuStore()?.setItem(SCU_STORE, JSON.stringify(list.slice(0, SCU_MAX_KEPT)));
    return true;
  } catch {
    return false;
  }
}

/** A tiny element builder: `scuEl('div', { className: 'x', onclick }, child, 'text')`. */
function scuEl(tag, props = {}, ...kids) {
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
}

/** A select over `options` (`[value, label]` or plain values), with an optional blank first. */
function scuSelect(options, value, onchange, { blank, title } = {}) {
  const s = scuEl('select', { title });
  if (blank !== undefined) s.append(scuEl('option', { value: '' }, blank));
  for (const o of options) {
    const [v, label] = Array.isArray(o) ? o : [o, o];
    s.append(scuEl('option', { value: String(v) }, label));
  }
  s.value = value === undefined || value === null ? '' : String(value);
  s.onchange = () => onchange(s.value);
  return s;
}

/** Draw the default picture for a scenario: 1280 x 720, its name and modes, badged. */
export async function scenarioCardImage(data) {
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 720;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 1280, 720);
  grad.addColorStop(0, '#0e1a24');
  grad.addColorStop(1, '#1d3a4a');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1280, 720);
  g.strokeStyle = 'rgba(94, 234, 212, 0.18)';
  g.lineWidth = 2;
  for (let x = 0; x <= 1280; x += 80) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 720); g.stroke(); }
  for (let y = 0; y <= 720; y += 80) { g.beginPath(); g.moveTo(0, y); g.lineTo(1280, y); g.stroke(); }
  g.fillStyle = '#5eead4';
  g.font = '600 34px system-ui, sans-serif';
  g.fillText('SCENARIO', 80, 150);
  g.fillStyle = '#ffffff';
  g.font = '700 84px system-ui, sans-serif';
  const title = String(data?.title || data?.name || data?.id || 'Scenario').slice(0, 40);
  const words = title.split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (g.measureText(t).width > 1120 && line) { lines.push(line); line = w; } else line = t;
  }
  lines.push(line);
  lines.slice(0, 3).forEach((l, i) => g.fillText(l, 80, 260 + i * 96));
  const modes = scuIsObj(data?.modes) ? Object.keys(data.modes).filter((m) => SCU_MODE_NAME[m]) : [];
  g.font = '500 32px system-ui, sans-serif';
  let x = 80;
  for (const m of modes.length ? modes : ['Any mode']) {
    const label = SCU_MODE_NAME[m] || m;
    const w = g.measureText(label).width + 40;
    g.fillStyle = 'rgba(94, 234, 212, 0.16)';
    g.fillRect(x, 600, w, 56);
    g.fillStyle = '#d1fae5';
    g.fillText(label, x + 20, 640);
    x += w + 16;
  }
  drawWordmark(g, 1280, 720);
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}

/**
 * Build the workspace. `deps` from app.js:
 *   $, openDialog, closeDialog, toast, openSignInDialog, downloadBlob,
 *   mapObjects() -> [{ type, props }], captureMapImage() -> Blob,
 *   chooseImage(done(blob)), onProjectChange()
 */
export function createScenarioWorkspace(deps) {
  const { $, openDialog, toast } = deps;
  const st = {
    key: null, text: '', doc: null, result: null, modId: 0, contentId: '', fileName: '',
    section: 'general', mode: null, editorOpen: false, studio: false,
    manager: (() => { try { const v = Number(scuStore()?.getItem(SCU_MANAGER)); return SCN_MANAGERS[v] ? v : SCN_MANAGER_LATEST; } catch { return SCN_MANAGER_LATEST; } })(),
  };
  // The steps the studio adds (the builder's, themes, look, try it), each with an `order`.
  const extras = [];
  // Called when a different scenario opens.
  const openHooks = [];

  // -- state ------------------------------------------------------------------

  function remember() {
    if (!st.key) return;
    const kept = scuReadKept().filter((e) => e.key !== st.key);
    kept.unshift({ key: st.key, text: st.text, modId: st.modId || 0, contentId: st.contentId || '', fileName: st.fileName || '', updated: Date.now() });
    if (!scuWriteKept(kept)) toast('This browser would not keep the scenario (storage full or blocked). Save it to a file.', true);
    try { scuStore()?.setItem(SCU_CURRENT, st.key); } catch { /* fine */ }
    deps.onProjectChange?.();
  }

  /** Make `text` the scenario. `from` is 'json' when the JSON box typed it, so that box is not rewritten under the cursor. */
  function setText(text, { from = '', keep = true, keepDoc = false } = {}) {
    st.text = text;
    st.result = validateScenario(text, { manager: st.manager });
    if (st.result.data && !(keepDoc && st.doc)) st.doc = st.result.data;
    if (keep) remember();
    renderPane();
    if (st.editorOpen) {
      renderChecks();
      if (from !== 'json' && from !== 'form') renderEditor();
      if (from === 'form') syncJsonBox();
    }
    deps.onScenarioChange?.(api());
  }

  /** The forms changed `st.doc`: write it out. The object stays the one the forms hold. */
  function commit({ rerender = false } = {}) {
    setText(scuPretty(st.doc), { from: rerender ? '' : 'form', keepDoc: true });
  }

  function openText(text, meta = {}) {
    st.key = meta.key || scuKey();
    st.modId = meta.modId || 0;
    st.contentId = meta.contentId || '';
    st.fileName = meta.fileName || '';
    st.doc = null;
    st.mode = null;
    for (const fn of openHooks) fn();
    setText(text);
  }

  function closeScenario() {
    st.key = null;
    st.text = '';
    st.doc = null;
    st.result = null;
    try { scuStore()?.removeItem(SCU_CURRENT); } catch { /* fine */ }
    if (st.studio) renderEditor(); else closeEditor();
    renderPane();
    deps.onScenarioChange?.(api());
  }

  const labelsOnMap = () => {
    const out = new Map();
    for (const o of deps.mapObjects()) {
      const l = o.props?.label;
      if (typeof l === 'string' && l) out.set(l, (out.get(l) || 0) + 1);
    }
    return out;
  };

  // -- the side pane ------------------------------------------------------------

  function renderPane() {
    const host = $('scn-pane');
    if (!host) return;
    host.replaceChildren();
    const top = scuEl('div', { className: 'scn-actions' },
      scuEl('button', { className: 'btn', type: 'button', onclick: openNewDialog, title: 'Start a scenario from a blank file or from one of the templates' }, 'New…'),
      scuEl('button', { className: 'btn ghost', type: 'button', onclick: () => $('scenariopick').click(), title: 'Open a scenario .json from this computer' }, 'Open file…'),
      scuEl('button', { className: 'btn ghost', type: 'button', onclick: () => openOnlineDialog(), title: 'Open a scenario someone published on mod.io, or one of your own' }, 'From mod.io…'));
    host.append(top);

    if (!st.key) {
      host.append(scuEl('p', { className: 'hint' },
        'A scenario changes how a match plays: rules and their locks, team and player health, loadouts, scoring, rounds, '
        + 'Survival waves, and "when this happens, do that" events. The Spatial Ops Manager loads it for a session. '
        + 'Write one here, check it the way the Manager does, keep it beside this map, and publish it to mod.io for the '
        + 'Manager\'s Online Library.'));
    } else {
      const s = scenarioSummary(st.doc) || {};
      const head = scuEl('div', { className: 'scn-card' },
        scuEl('div', { className: 'scn-title' }, s.name || s.title || s.id || 'Untitled scenario'),
        scuEl('div', { className: 'hint' }, [
          s.modes?.length ? s.modes.map((m) => SCU_MODE_NAME[m]).join(', ') : 'Any mode',
          `${s.triggers || 0} event${s.triggers === 1 ? '' : 's'}`,
          s.counters ? `${s.counters} counter${s.counters === 1 ? '' : 's'}` : '',
          s.tags?.length ? `tags ${s.tags.join(', ')}` : '',
          st.modId ? `mod.io ${st.modId}` : '',
        ].filter(Boolean).join(' · ')));
      host.append(head);
      host.append(scuEl('div', { className: 'scn-actions' },
        scuEl('button', { className: 'btn', type: 'button', onclick: openEditor, title: 'Open it in the scenario & theme studio: every part of it, its themes, and a play test on this map' }, 'Edit in the studio'),
        scuEl('button', { className: 'btn ghost', type: 'button', onclick: saveFile, title: 'Download the scenario as a .json file for the Manager\'s Library → Scenarios → Add scenario' }, 'Save file'),
        scuEl('button', { className: 'btn ghost', type: 'button', onclick: openPublishDialog, title: 'Publish to mod.io, where the Manager\'s Online Library finds it' }, st.modId ? 'Update on mod.io' : 'Publish…'),
        scuEl('button', { className: 'btn ghost', type: 'button', onclick: closeScenario, title: 'Close it here. It stays in the list below.' }, 'Close')));
      host.append(renderResult());
      host.append(scuEl('div', { id: 'scn-fit' }, renderFit()));
    }

    const kept = scuReadKept();
    if (kept.length) {
      host.append(scuEl('h4', { className: 'scn-sub' }, 'Kept in this browser'));
      const list = scuEl('div', { className: 'scn-kept' });
      for (const e of kept) {
        const r = keptCheck(e.text);
        const sm = scenarioSummary(r.data) || {};
        const row = scuEl('div', { className: 'scn-kept-row' + (e.key === st.key ? ' on' : '') },
          scuEl('button', { type: 'button', className: 'scn-kept-open', title: 'Open this scenario',
            onclick: () => openText(e.text, e) },
          scuEl('span', {}, sm.name || sm.title || sm.id || 'Untitled'),
          scuEl('small', { className: r.ok ? 'ok' : 'bad' }, r.ok ? '✓' : '✗'),
          scuEl('small', {}, (sm.modes || []).map((m) => SCN_MODES.find((x) => x.id === m)?.short).join(' '))),
          scuEl('button', { type: 'button', className: 'scn-kept-del', title: 'Forget it in this browser (a saved file or a mod.io entry is not touched)',
            onclick: () => {
              scuWriteKept(scuReadKept().filter((x) => x.key !== e.key));
              if (e.key === st.key) closeScenario(); else renderPane();
              deps.onProjectChange?.();
            } }, '×'));
        list.append(row);
      }
      host.append(list);
    }
  }

  const checked = new Map();
  function keptCheck(text) {
    if (!checked.has(text)) {
      if (checked.size > 200) checked.clear();
      checked.set(text, validateScenario(text, { manager: st.manager }));
    }
    return checked.get(text);
  }

  function renderResult() {
    const box = scuEl('div', { className: 'scn-result' });
    const r = st.result;
    if (!r) return box;
    if (r.ok) box.append(scuEl('div', { className: 'sc-head ok' }, '✓ The Manager would accept this file.'));
    else {
      box.append(scuEl('div', { className: 'sc-head bad' }, '✗ The Manager would refuse it, with:'));
      const first = r.errors[0];
      box.append(scuEl('div', { className: 'scn-err' }, first.path ? scuEl('code', {}, first.path) : '', ' ', first.message));
      if (r.errors.length > 1) {
        const more = scuEl('details', {}, scuEl('summary', {}, `${r.errors.length - 1} more after that`));
        for (const e of r.errors.slice(1)) more.append(scuEl('div', { className: 'scn-err' }, e.path ? scuEl('code', {}, e.path) : '', ' ', e.message));
        box.append(more);
      }
    }
    if (r.warnings.length) {
      const w = scuEl('details', { open: r.warnings.length <= 3 }, scuEl('summary', {}, `${r.warnings.length} thing${r.warnings.length === 1 ? '' : 's'} to watch`));
      for (const x of r.warnings) w.append(scuEl('div', { className: 'scn-warn' }, x.path ? scuEl('code', {}, x.path) : '', ' ', x.message));
      box.append(w);
    }
    box.append(scuEl('p', { className: 'hint', style: 'margin:6px 0 0' },
      'The Manager\'s own import checks, from its scenario authoring guide, in its order. The Manager is the last word.'));
    return box;
  }

  function renderFit() {
    const box = scuEl('div', { className: 'scn-result' });
    if (!st.doc) return box;
    let r;
    try {
      r = checkScenario(st.doc, deps.mapObjects());
    } catch {
      return box;
    }
    box.append(scuEl('div', { className: 'sc-head ' + (r.fits ? 'ok' : 'bad') }, r.fits
      ? '✓ It fits this map.'
      : '✗ It does not fit this map yet: the Manager would not offer it here.'));
    for (const m of r.modes) {
      if (!r.sectioned && !m.playable) continue;
      const name = SCU_MODE_NAME[m.mode] || m.mode;
      box.append(scuEl('div', { className: 'sc-mode ' + (m.fits ? 'ok' : 'bad') }, `${m.fits ? '✓' : '✗'} ${name}`));
      if (!m.playable) box.append(scuEl('div', { className: 'sc-line' }, `The map cannot play it: it needs ${m.missing.join(', ')}.`));
      for (const l of m.labels) {
        if (l.count) box.append(scuEl('div', { className: 'sc-line' }, `"${l.label}" on ${l.count} object${l.count === 1 ? '' : 's'}`));
        else if (l.dropped) box.append(scuEl('div', { className: 'sc-line bad' }, `"${l.label}" is only on objects ${name} drops when it loads the map`));
        else box.append(scuEl('div', { className: 'sc-line bad' }, `"${l.label}" is on no object. Label one in the inspector; labels match exactly, capitals included.`));
      }
    }
    if (!r.sectioned) box.append(scuEl('div', { className: 'sc-line' }, 'No modes chosen: it runs in whichever mode is played.'));
    return box;
  }

  // -- file actions ---------------------------------------------------------------

  function saveFile() {
    const name = st.fileName || scuFileName(st.doc);
    deps.downloadBlob(new Blob([st.text], { type: 'application/json' }), name);
    toast(st.result?.ok ? `Saved ${name}. In the Manager: Library → Scenarios → Add scenario.`
      : `Saved ${name}, but the Manager would refuse it as it is: ${st.result?.errors[0]?.message || ''}`, !st.result?.ok);
  }

  async function openFile(file) {
    if (!file) return;
    if (file.size > 1048576) { toast(`${file.name} is over 1 MB; the Manager refuses it.`, true); return; }
    const text = await file.text();
    openText(text, { fileName: file.name });
    const r = st.result;
    toast(r.ok ? `${file.name}: the Manager would accept it.` : `${file.name}: ${r.errors[0].message}`, !r.ok);
  }

  function openNewDialog() {
    const body = scuEl('div', { className: 'scn-templates' });
    for (const t of SCENARIO_TEMPLATES) {
      body.append(scuEl('button', { type: 'button', className: 'scn-template', onclick: () => {
        deps.closeDialog();
        openText(scuPretty(t.data));
        openEditor();
      } }, scuEl('b', {}, t.name), scuEl('span', {}, t.note)));
    }
    openDialog({ title: 'New scenario', body, wide: true, actions: [{ label: 'Cancel', ghost: true, run: () => {} }] });
  }

  function openOnlineDialog() {
    const body = scuEl('div', { className: 'imgpicker' });
    const seg = scuEl('div', { className: 'seg' });
    const status = scuEl('p', { className: 'hint' });
    const input = scuEl('input', { type: 'text', placeholder: 'Search scenario names, or leave blank for the newest' });
    const list = scuEl('div', { className: 'scn-online scroll' });
    let tab = 'browse';
    let token = 0;
    const row = (mod, mine) => scuEl('button', { type: 'button', className: 'scn-online-row', onclick: () => pick(mod, mine) },
      scuEl('img', { src: modioUrlOrNull(mod.logo?.thumb_320x180) || '', alt: '', loading: 'lazy' }),
      scuEl('span', {}, scuEl('b', {}, mod.name || `Scenario ${mod.id}`),
        scuEl('small', {}, `${mod.submitted_by?.username || ''} · ${(modioBlobOf(mod)?.ruleSets || []).map((m) => SCU_MODE_NAME[m] || m).join(', ') || 'any mode'} · ${mod.id}`),
        scuEl('small', {}, mod.summary || '')));
    const run = async () => {
      const mine = ++token;
      list.replaceChildren();
      status.textContent = 'Asking mod.io…';
      try {
        let mods;
        if (tab === 'mine') {
          if (!modioToken()) { status.textContent = 'Sign in to mod.io (Export → Publish) to see your own scenarios.'; return; }
          mods = await modioMyTagged(SCENARIO_TAG);
          if (input.value.trim()) mods = mods.filter((m) => m.name?.toLowerCase().includes(input.value.trim().toLowerCase()));
        } else {
          mods = (await modioSearchTagged(SCENARIO_TAG, input.value.trim())).data;
        }
        if (mine !== token) return;
        status.textContent = mods.length ? `${mods.length} scenario${mods.length === 1 ? '' : 's'}` : 'None found.';
        for (const m of mods) list.append(row(m, tab === 'mine'));
      } catch (err) {
        if (mine === token) status.textContent = `Could not reach mod.io: ${err.message}`;
      }
    };
    const pick = async (mod, mine) => {
      status.textContent = `Downloading ${mod.name}…`;
      try {
        const files = await modioFetchModFiles(mod, 1048576 * 2);
        const json = files.find((f) => /\.json$/i.test(f.name));
        if (!json) throw new Error('the entry holds no .json file');
        const blob = modioBlobOf(mod);
        const owned = mine || (modioCachedUsername() && mod.submitted_by?.username === modioCachedUsername());
        deps.closeDialog();
        openText(new TextDecoder().decode(json.bytes), {
          fileName: json.name.replace(/^.*[\\/]/, ''),
          modId: owned ? mod.id : 0, contentId: owned ? blob?.contentId || '' : '',
        });
        toast(owned ? `Opened your scenario "${mod.name}". Publishing updates the same entry.`
          : `Opened "${mod.name}" by ${mod.submitted_by?.username || 'someone'}. Publishing makes a new entry of your own.`);
      } catch (err) {
        status.textContent = `Could not open it: ${err.message}`;
      }
    };
    for (const [k, label] of [['browse', 'Library'], ['mine', 'My scenarios']]) {
      const b = scuEl('button', { type: 'button', className: 'btn' + (k === tab ? '' : ' ghost'), onclick: () => {
        tab = k;
        for (const x of seg.children) x.className = 'btn' + (x === b ? '' : ' ghost');
        run();
      } }, label);
      seg.append(b);
    }
    let debounce = null;
    input.oninput = () => { clearTimeout(debounce); debounce = setTimeout(run, 300); };
    body.append(seg, input, status, list,
      scuEl('p', { className: 'hint', style: 'margin:10px 0 0' }, 'Scenarios published from the Manager or from OpsForge. In the Manager they are under Library → cloud icon → SCENARIOS.'));
    openDialog({ title: 'Scenarios on mod.io', body, wide: true, actions: [{ label: 'Close', ghost: true, run: () => {} }] });
    run();
  }

  async function openPublishDialog() {
    if (!st.result?.ok) {
      toast(`Fix it first: the Manager would refuse this file (${st.result?.errors[0]?.message || 'not valid'}).`, true);
      return;
    }
    if (!modioToken()) {
      deps.openSignInDialog(() => openPublishDialog(), 'Publishing a scenario puts it on mod.io under your own account.');
      return;
    }
    const d = st.doc;
    let owned = null;
    try {
      const mine = await modioMyTagged(SCENARIO_TAG);
      owned = mine.find((m) => m.id === st.modId)
        || (st.contentId && mine.find((m) => modioBlobOf(m)?.contentId === st.contentId)) || null;
    } catch { /* a new entry is always safe */ }
    let logo = null;
    const shot = scuEl('img', { alt: '', style: 'width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:4px;background:var(--panel2);display:block;margin:0 0 8px' });
    const setLogo = (b) => { logo = b; if (b) shot.src = URL.createObjectURL(b); };
    if (owned?.logo?.thumb_640x360) shot.src = modioUrlOrNull(owned.logo.thumb_640x360) || '';
    else setLogo(await scenarioCardImage(d));
    const pics = scuEl('div', { className: 'scn-actions' },
      scuEl('button', { type: 'button', className: 'btn ghost', onclick: async () => setLogo(await scenarioCardImage(st.doc)) }, 'Title card'),
      scuEl('button', { type: 'button', className: 'btn ghost', onclick: async () => setLogo(await deps.captureMapImage()) }, 'This map\'s view'),
      scuEl('button', { type: 'button', className: 'btn ghost', onclick: () => deps.chooseImage((b) => setLogo(b)) }, 'Choose picture…'));
    const body = scuEl('div', {}, shot, pics,
      scuEl('p', { className: 'hint' }, owned
        ? `Updates your entry "${owned.name}" (${owned.id}). A Manager that downloaded it sees UPDATE in its Online Library.`
        : 'Makes a new public entry under your mod.io account, tagged Scenario. Any Manager finds it under Library → cloud icon → SCENARIOS and downloads it into its own library.'),
      scuEl('p', { className: 'hint' }, `Shared with: ${(scenarioSummary(d).modes || []).map((m) => SCU_MODE_NAME[m]).join(', ') || 'every mode'}. Anyone can see it.`));
    openDialog({
      title: owned ? 'Update the scenario on mod.io' : 'Publish the scenario to mod.io',
      body,
      wide: true,
      fields: [
        { id: 'name', label: 'Name', value: owned?.name || d.name || d.title || d.id || '', hint: `At most ${MODIO_NAME_MAX} characters.` },
        { id: 'summary', label: 'Description', type: 'textarea', value: owned?.summary || d.description || '', hint: `10 to ${MODIO_SUMMARY_MAX} characters, shown in the Online Library.` },
      ],
      actions: [
        { label: 'Cancel', ghost: true, run: () => {} },
        { label: owned ? 'Update' : 'Publish', keepOpen: true, run: async (v, ui) => {
          const problem = modioListingProblem(v.name, v.summary);
          if (problem) { ui.status(problem, true); return; }
          ui.busy(true);
          ui.enable(owned ? 'Update' : 'Publish', false);
          ui.status('Uploading to mod.io…');
          try {
            const ruleSets = (scenarioSummary(st.doc).modes || []);
            const { mod, contentId } = await modioPublishScenario({
              text: st.text, fileName: st.fileName || scuFileName(st.doc), name: v.name.trim(), summary: v.summary.trim(),
              logo: logo || (owned ? null : await scenarioCardImage(st.doc)), ruleSets,
              modId: owned?.id || 0, contentId: owned ? modioBlobOf(owned)?.contentId || st.contentId : '',
              themes: scuIsObj(st.doc?.themes) && Object.keys(st.doc.themes).length > 0,
            });
            st.modId = mod.id;
            st.contentId = contentId;
            remember();
            renderPane();
            ui.close();
            const url = modioUrlOrNull(mod.profile_url);
            openDialog({
              title: owned ? 'Scenario updated' : 'Scenario published',
              body: scuEl('div', {},
                scuEl('p', {}, `"${mod.name}" is on mod.io as ${mod.id}.`),
                url ? scuEl('p', {}, scuEl('a', { href: url, target: '_blank', rel: 'noopener' }, url)) : '',
                scuEl('p', {}, 'In the Manager: Library → cloud icon → SCENARIOS, select it, DOWNLOAD. It is then in the local library and in the session view\'s Scenario list on any map it fits.')),
              actions: [{ label: 'Done', run: () => {} }],
            });
          } catch (err) {
            if (err.modId) { st.modId = err.modId; remember(); }
            ui.status(err.message, true);
            ui.enable(owned ? 'Update' : 'Publish', true);
            ui.busy(false);
          }
        } },
      ],
    });
  }

  // -- the editor -------------------------------------------------------------------

  const SECTIONS = [{ key: 'json', label: 'The file', order: 900, title: 'The file exactly as the Manager reads it' }];
  /** The steps in their order: the builder's, the studio's, and the file last. */
  function allSections() {
    return [...SECTIONS, ...extras.filter((x) => !(x.studioOnly && !st.studio))].sort((a, b) => (a.order ?? 500) - (b.order ?? 500));
  }

  function openEditor() {
    if (!st.key && !st.studio) return;
    if (!st.studio) { deps.enterStudio?.(); if (deps.enterStudio) return; }
    st.editorOpen = true;
    $('scn-editor').hidden = false;
    renderEditor();
  }
  function closeEditor() {
    st.editorOpen = false;
    const ed = $('scn-editor');
    if (ed) ed.hidden = true;
  }
  /** The studio takes the editor as its left column; leaving puts it back over the viewport, closed. */
  function setStudio(on) {
    st.studio = !!on;
    if (on) { st.editorOpen = true; $('scn-editor').hidden = false; renderEditor(); } else closeEditor();
  }
  function setManager(v) {
    st.manager = SCN_MANAGERS[v] ? Number(v) : SCN_MANAGER_LATEST;
    try { scuStore()?.setItem(SCU_MANAGER, String(st.manager)); } catch { /* fine */ }
    checked.clear();
    if (st.key) setText(st.text, { keep: false }); else renderPane();
  }

  function renderChecks() {
    const host = $('scn-ed-checks');
    if (!host) return;
    const r = st.result;
    const n = r?.errors?.length || 0;
    host.title = r?.ok ? (r.warnings.length ? r.warnings.map((e) => e.message).join('\n') : 'The Manager would accept the file as it is.')
      : r?.errors.map((e) => `${e.path}: ${e.message}`).join('\n') || '';
    host.replaceChildren(r?.ok
      ? scuEl('span', { className: 'ok' }, `✓ Ready for the Manager${r.warnings.length ? ` · ${r.warnings.length} worth a look` : ''}`)
      : scuEl('span', { className: 'bad' }, `✗ ${n} problem${n === 1 ? '' : 's'} to fix · see Review`));
  }

  function renderEditor() {
    const ed = $('scn-editor');
    if (!ed || !st.editorOpen) return;
    const keepScroll = st.lastSection === st.section ? ($('scn-ed-body')?.scrollTop || 0) : 0;
    st.lastSection = st.section;
    ed.replaceChildren();
    if (!st.key) { renderStart(ed); return; }
    const list = allSections();
    if (!list.some((x) => x.key === st.section)) st.section = list[0].key;
    const at = list.findIndex((x) => x.key === st.section);
    const go = (k) => { st.section = k; renderEditor(); deps.onSection?.(k); };
    const nav = scuEl('nav', { className: 'scn-ed-nav' });
    let n = 0;
    for (const x of list) {
      const file = x.key === 'json';
      nav.append(scuEl('button', { type: 'button', className: (x.key === st.section ? 'on' : '') + (x.accent ? ' accent' : '') + (file ? ' file' : ''), title: x.title || '', onclick: () => go(x.key) },
        file ? '' : scuEl('i', {}, String(++n)), x.label));
    }
    const review = list.some((x) => x.key === 'review') ? 'review' : 'json';
    const bar = scuEl('div', { className: 'scn-ed-bar' },
      scuEl('b', {}, st.doc?.name || st.doc?.id || 'Untitled scenario'),
      scuEl('button', { type: 'button', id: 'scn-ed-checks', className: 'scn-ed-checks', onclick: () => go(review) }),
      st.studio ? scuEl('span', { className: 'scn-ed-files' },
        scuEl('button', { type: 'button', className: 'btn ghost', onclick: saveFile, title: 'Download the .json for the Manager\'s Library → Scenarios → Add scenario' }, 'Save file'),
        scuEl('button', { type: 'button', className: 'btn ghost', onclick: openPublishDialog, title: 'Publish to mod.io, or update the entry it came from' }, st.modId ? 'Update on mod.io' : 'Publish…'),
        scuEl('button', { type: 'button', className: 'btn ghost', onclick: closeScenario, title: 'Close it. It stays kept in this browser.' }, 'Close'))
        : scuEl('button', { type: 'button', className: 'btn ghost', onclick: closeEditor, title: 'Back to the map. The scenario stays open in the Scenario tab.' }, 'Done'));
    const body = scuEl('div', { className: 'scn-ed-body scroll', id: 'scn-ed-body' });
    ed.append(bar, scuEl('div', { className: 'scn-ed-main' }, nav, body));
    renderChecks();
    if (!st.doc || !scuIsObj(st.doc)) {
      body.append(scuEl('p', { className: 'hint' }, 'The text does not read as a scenario, so only the JSON view can edit it.'));
      st.section = 'json';
    }
    const extra = extras.find((x) => x.key === st.section);
    if (extra) {
      try { extra.render(body, api()); } catch (err) { body.append(scuEl('p', { className: 'hint bad' }, `This step could not be drawn: ${err.message}`)); console.error(err); }
    } else secJson(body);
    const prev = st.section === 'json' ? null : list[at - 1];
    const next = list[at + 1]?.key === 'json' ? null : list[at + 1];
    if (prev || next) {
      body.append(scuEl('div', { className: 'scn-ed-foot' },
        prev ? scuEl('button', { type: 'button', className: 'btn ghost', onclick: () => go(prev.key) }, `← ${prev.label}`) : scuEl('span', {}),
        next ? scuEl('button', { type: 'button', className: 'btn', onclick: () => go(next.key) }, `${next.label} →`) : scuEl('span', {})));
    }
    body.scrollTop = keepScroll;
  }

  /** The studio with nothing open: start one, open one, or pick a kept one. */
  function renderStart(ed) {
    const body = scuEl('div', { className: 'scn-ed-body scroll scn-start', id: 'scn-ed-body' });
    ed.append(scuEl('div', { className: 'scn-ed-bar' }, scuEl('b', {}, 'Scenario & theme studio')), body);
    body.append(scuEl('h3', { className: 'sb-title' }, 'Make a scenario'),
      scuEl('p', { className: 'sb-lead' }, 'A scenario changes how a match plays on the Spatial Ops Manager: the rules, the teams, scoring, '
        + 'waves of bots, things that happen during the match, and how the effects and guns look. Build it here step by step, '
        + 'try it on this map, then save it for the Manager or publish it.'));
    const start = (data, section) => { openText(scuPretty(data)); st.section = section; renderEditor(); deps.onSection?.(section); };
    const cards = scuEl('div', { className: 'sb-cards start' },
      scuEl('button', { type: 'button', className: 'sb-card lead', onclick: () => start({ version: 1, id: 'my-scenario', name: 'My scenario' }, 'about') },
        scuEl('b', {}, 'Start a new scenario'),
        scuEl('span', {}, 'Step by step: name it, pick its modes, then the match, weapons, teams, bots, scoring and events. Skip any step; Review shows it all at the end.')));
    if (deps.startRestyle) {
      cards.append(scuEl('button', { type: 'button', className: 'sb-card', onclick: () => deps.startRestyle() },
        scuEl('b', {}, 'Restyle the effects and guns'),
        scuEl('span', {}, 'A scenario that only changes how things look, in any mode. Start from a ready-made theme and change its colours.')));
    }
    body.append(cards, scuEl('div', { className: 'sb-add' },
      scuEl('button', { className: 'btn ghost', type: 'button', onclick: () => $('scenariopick').click() }, 'Open a file…'),
      scuEl('button', { className: 'btn ghost', type: 'button', onclick: () => openOnlineDialog() }, 'From mod.io (yours to update, or anyone\'s to copy)…')));
    const kept = scuReadKept();
    if (kept.length) {
      body.append(scuEl('h4', {}, 'Carry on with one kept in this browser'));
      const list = scuEl('div', { className: 'scn-kept' });
      for (const e of kept) {
        const r = keptCheck(e.text);
        const sm = scenarioSummary(r.data) || {};
        list.append(scuEl('div', { className: 'scn-kept-row' },
          scuEl('button', { type: 'button', className: 'scn-kept-open', onclick: () => openText(e.text, e) },
            scuEl('span', {}, sm.name || sm.title || sm.id || 'Untitled'),
            scuEl('small', { className: r.ok ? 'ok' : 'bad' }, r.ok ? '✓' : '✗'),
            scuEl('small', {}, [(sm.modes || []).map((m) => SCN_MODES.find((x) => x.id === m)?.short).join(' '), sm.themes?.length ? `${sm.themes.length} theme${sm.themes.length === 1 ? '' : 's'}` : '', e.modId ? 'on mod.io' : ''].filter(Boolean).join(' · ')))));
      }
      body.append(list);
    }
    const ex = scuEl('details', { className: 'sb-more' }, scuEl('summary', {}, `Or start from an example (${SCENARIO_TEMPLATES.length - 1})`));
    const grid = scuEl('div', { className: 'scn-templates' });
    for (const t of SCENARIO_TEMPLATES.filter((x) => x.id !== 'blank')) {
      grid.append(scuEl('button', { type: 'button', className: 'scn-template', onclick: () => start(t.data, 'review') }, scuEl('b', {}, t.name), scuEl('span', {}, t.note)));
    }
    ex.append(scuEl('p', { className: 'sb-note small' }, 'Finished scenarios, most of them the Manager\'s guide\'s own examples. Each opens on its Review, so you can read what it does before changing it.'), grid);
    body.append(ex);
  }

  // What the studio's own pages (damage boxes, the play test) build with.
  const removeBtn = (onclick, title = 'Remove') => scuEl('button', { type: 'button', className: 'scn-x', title, onclick }, '×');
  const addBtn = (label, onclick) => scuEl('button', { type: 'button', className: 'btn ghost scn-add', onclick }, label);
  const datalist = (id, values) => {
    const dl = scuEl('datalist', { id });
    for (const v of values) dl.append(scuEl('option', { value: v }));
    return dl;
  };

  function secJson(body) {
    const t = scuEl('textarea', { className: 'scn-json scn-json-all', id: 'scn-json-all', spellcheck: false, value: st.text });
    t.oninput = () => setText(t.value, { from: 'json' });
    body.append(scuEl('h3', { className: 'sb-title' }, 'The file'),
      scuEl('p', { className: 'sb-lead' }, 'The scenario exactly as the Manager reads it. Typing here and changing the steps are the same edits, and the check at the top runs as you type.'),
      t);
  }
  function syncJsonBox() {
    const t = $('scn-json-all');
    if (t && document.activeElement !== t) t.value = st.text;
  }

  // -- wiring ----------------------------------------------------------------------

  $('scenariopick').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    try { await openFile(f); } catch (err) { toast(`${f?.name || 'That file'}: ${err.message}`, true); }
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && st.editorOpen && !st.studio && !$('veil')?.classList.contains('show')) { closeEditor(); e.stopPropagation(); }
  }, true);

  // Reopen what was open last time.
  try {
    const cur = scuStore()?.getItem(SCU_CURRENT);
    const e = cur && scuReadKept().find((x) => x.key === cur);
    if (e) { st.key = e.key; st.modId = e.modId || 0; st.contentId = e.contentId || ''; st.fileName = e.fileName || ''; setText(e.text, { keep: false }); }
  } catch { /* nothing to restore */ }
  renderPane();

  /** What a studio section is handed. */
  function api() {
    return {
      get doc() { return st.doc; }, get text() { return st.text; }, get result() { return st.result; },
      get key() { return st.key; }, get manager() { return st.manager; }, get section() { return st.section; },
      get modId() { return st.modId; },
      commit, setText, rerender: renderEditor, openText, labelsOnMap, mapObjects: deps.mapObjects, setManager, saveFile, openPublishDialog,
      go(section) { st.section = section; renderEditor(); deps.onSection?.(section); },
      form: { removeBtn, addBtn, datalist, select: scuSelect, el: scuEl },
    };
  }

  return {
    /** The map changed: the fit is re-checked. */
    refresh() { const fit = $('scn-fit'); if (fit) fit.replaceChildren(renderFit()); if (st.studio && extras.some((x) => x.key === st.section && x.live)) renderEditor(); },
    get editorOpen() { return st.editorOpen; },
    get api() { return api(); },
    /** Add steps: [{ key, label, order, render(body, api), studioOnly, live, accent }]. */
    addSections(list) { extras.push(...list); if (st.editorOpen) renderEditor(); },
    /** `fn()` runs whenever a different scenario opens. */
    onOpen(fn) { openHooks.push(fn); },
    setStudio, openEditor, saveFile, openPublishDialog,
    go(section) { st.section = section; if (st.editorOpen) renderEditor(); },
    /** A scenario made elsewhere (a restyle): open it at `section`. */
    openGenerated(text, section = 'about') { openText(text); st.section = section; renderEditor(); deps.onSection?.(section); },
    /** What a project carries: every scenario kept in this browser. */
    projectScenarios() {
      return scuReadKept().map((e) => ({ fileName: e.fileName || scuFileName(validateScenario(e.text).data), text: e.text, modId: e.modId || 0, contentId: e.contentId || '' }));
    },
    /** A project opened: add its scenarios to this browser's list, newest last. */
    loadProjectScenarios(list) {
      if (!Array.isArray(list) || !list.length) return;
      const kept = scuReadKept();
      for (const s of list) {
        if (typeof s?.text !== 'string') continue;
        if (kept.some((k) => k.text === s.text)) continue;
        kept.push({ key: scuKey(), text: s.text, modId: s.modId || 0, contentId: s.contentId || '', fileName: s.fileName || '', updated: Date.now() });
      }
      scuWriteKept(kept);
      renderPane();
    },
  };
}
