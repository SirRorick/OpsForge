// ---------------------------------------------------------------------------
// scenarioui.js — the Scenario tab and the scenario editor
// ---------------------------------------------------------------------------
// A scenario (Spatial Ops 1.7) is one JSON file the Manager loads for a
// session. This is where a person writes one, beside the map it is for:
//
//   the Scenario tab   which scenario is open, the Manager's import check and
//                      the map's fit, both live; open, save, publish; the
//                      scenarios kept in this browser.
//   the editor         a wide panel over the viewport with a form for every
//                      part of a scenario, built from scenarioschema.js, and
//                      the raw JSON beside it. Both edit the same text.
//
// The text is the scenario. Forms rewrite it as plain two-space JSON; the
// JSON view edits it directly. Nothing about a scenario enters the map file.
// It is kept in this browser (localStorage) and, in LBE mode, in the project.
//
// app.js hands in what it owns (dialogs, toasts, sign-in, the map's objects);
// this module imports nothing from it. Every top-level name starts `scu`
// because the bundle is one scope.
// ---------------------------------------------------------------------------

import {
  SCN_MODES, SCN_MODE_IDS, SCN_TEAM_MODES, scnRulesFor, SCN_STATS, SCN_HOLSTER_SLOTS, SCN_EVENTS, SCN_EVENT_NAMES,
  SCN_CONDITIONS, SCN_COMPARES, SCN_ACTIONS, SCN_ACTION_NAMES, SCN_WEAPON_SETTINGS, SCN_WEAPON_NORMAL, SCN_BOT_GROUPS,
  SCN_BOT_PARAMS, SCN_COUNTER_PER, SCN_PLAY_STATES, SCN_ARENA_BOTS, SCN_STANDINGS, SCN_HOLSTER_WEAPONS,
  SCN_DURING, SCN_MANAGERS, SCN_MANAGER_LATEST,
} from './scenarioschema.js';
import { validateScenario, scenarioDeclaredTags, scenarioSummary } from './scenariocheck.js';
import { checkScenario } from './scenario.js';
import { drawWordmark } from './wordmark.js';
import { sceDescribeTrigger } from './scenarioengine.js';
import {
  modioToken, modioCachedUsername, modioSearchTagged, modioMyTagged, modioFetchModFiles, modioBlobOf,
  modioPublishScenario, modioListingProblem, modioUrlOrNull, SCENARIO_TAG, MODIO_NAME_MAX, MODIO_SUMMARY_MAX,
} from './modio.js';

const SCU_STORE = 'opsforge.scenarios';
const SCU_CURRENT = 'opsforge.scenario.current';
const SCU_MANAGER = 'opsforge.scenario.manager';
const SCU_MAX_KEPT = 40;
const SCU_MODE_NAME = Object.fromEntries(SCN_MODES.map((m) => [m.id, m.name]));
const SCU_SLOTS = Array.from({ length: 10 }, (_, i) => `player${i + 1}`);
const SCU_WEAPON_WORDS = ['Handgun', 'SMG', 'Shotgun', 'Sniper', 'Grenade', 'Healthpack', 'RiotShield', 'RPG', 'Flashbang'];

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
  { id: 'medic', name: 'A medic on each team', note: 'Team Deathmatch: the operator gives one player per team the Medic tag; medics start with a healthpack and more health.',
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

/** Set or delete a key: undefined and '' delete. */
function scuPut(obj, key, value) {
  if (value === undefined || value === '' || (typeof value === 'number' && Number.isNaN(value))) delete obj[key];
  else obj[key] = value;
}

/** Parse what a number box holds, keeping ints ints. */
const scuNum = (s, int) => {
  if (String(s).trim() === '') return undefined;
  const n = Number(s);
  if (!Number.isFinite(n)) return undefined;
  return int ? Math.trunc(n) : n;
};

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
  // Sections the studio adds (the guide, damage boxes, themes, look, play test).
  const extras = [];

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
  function setText(text, { from = '', keep = true } = {}) {
    st.text = text;
    st.result = validateScenario(text, { manager: st.manager });
    if (st.result.data) st.doc = st.result.data;
    if (keep) remember();
    renderPane();
    if (st.editorOpen) {
      renderChecks();
      if (from !== 'json' && from !== 'form') renderEditor();
      if (from === 'form') syncJsonBox();
    }
    deps.onScenarioChange?.(api());
  }

  /** The forms changed `st.doc`: write it out. */
  function commit({ rerender = false } = {}) {
    setText(scuPretty(st.doc), { from: rerender ? '' : 'form' });
  }

  function openText(text, meta = {}) {
    st.key = meta.key || scuKey();
    st.modId = meta.modId || 0;
    st.contentId = meta.contentId || '';
    st.fileName = meta.fileName || '';
    st.doc = null;
    st.mode = null;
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
        + 'Survival waves, and "when this happens, do that" triggers. The Spatial Ops Manager loads it for a session. '
        + 'Write one here, check it the way the Manager does, keep it beside this map, and publish it to mod.io for the '
        + 'Manager\'s Online Library.'));
    } else {
      const s = scenarioSummary(st.doc) || {};
      const head = scuEl('div', { className: 'scn-card' },
        scuEl('div', { className: 'scn-title' }, s.name || s.title || s.id || 'Untitled scenario'),
        scuEl('div', { className: 'hint' }, [
          s.modes?.length ? s.modes.map((m) => SCU_MODE_NAME[m]).join(', ') : 'Any mode',
          `${s.triggers || 0} trigger${s.triggers === 1 ? '' : 's'}`,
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
    if (!r.sectioned) box.append(scuEl('div', { className: 'sc-line' }, 'No mode sections: it runs in whichever mode is played.'));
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
    if (deps.startGuided) {
      body.prepend(scuEl('button', { type: 'button', className: 'scn-template accent', onclick: () => { deps.closeDialog(); deps.startGuided(); } },
        scuEl('b', {}, 'Guided, step by step'), scuEl('span', {}, 'A few questions, then a finished scenario to adjust, in the studio.')));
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

  const SECTIONS = [
    ['general', 'General'], ['modes', 'Modes & rules'], ['scopes', 'Teams, players & tags'], ['weapons', 'Weapons'],
    ['bots', 'Bots'], ['counters', 'Counters'], ['triggers', 'Triggers'], ['json', 'JSON'],
  ];
  /** The sections in order, the studio's own slotted in after the one each names. */
  function allSections() {
    const out = SECTIONS.map(([k, l]) => ({ key: k, label: l }));
    for (const x of extras) {
      if (x.studioOnly && !st.studio) continue;
      const at = x.after === null ? -1 : out.findIndex((o) => o.key === x.after);
      out.splice(at + 1, 0, x);
    }
    return out;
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
    host.replaceChildren(r?.ok
      ? scuEl('span', { className: 'ok' }, `✓ accepted${r.warnings.length ? ` · ${r.warnings.length} to watch` : ''}`)
      : scuEl('span', { className: 'bad', title: r?.errors.map((e) => `${e.path}: ${e.message}`).join('\n') }, `✗ ${r?.errors[0]?.path ? `${r.errors[0].path}: ` : ''}${r?.errors[0]?.message || ''}`));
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
    const nav = scuEl('nav', { className: 'scn-ed-nav' });
    for (const x of list) {
      nav.append(scuEl('button', { type: 'button', className: (x.key === st.section ? 'on' : '') + (x.accent ? ' accent' : ''), title: x.title || '', onclick: () => { st.section = x.key; renderEditor(); deps.onSection?.(x.key); } }, x.label));
    }
    const managerSel = scuSelect(Object.entries(SCN_MANAGERS).map(([v, m]) => [v, m.label]), String(st.manager), setManager,
      { title: 'Which Manager the file must load in. The earlier build refuses the themes, damage-box sounds, "during" and the new events and actions.' });
    managerSel.className = 'scn-manager';
    const bar = scuEl('div', { className: 'scn-ed-bar' },
      scuEl('b', {}, st.doc?.name || st.doc?.id || 'Scenario'),
      scuEl('span', { id: 'scn-ed-checks', className: 'scn-ed-checks' }),
      managerSel,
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
      try { extra.render(body, api()); } catch (err) { body.append(scuEl('p', { className: 'hint bad' }, `This section could not be drawn: ${err.message}`)); console.error(err); }
    } else {
      ({
        general: secGeneral, modes: secModes, scopes: secScopes, weapons: secWeapons, bots: secBots,
        counters: secCounters, triggers: secTriggers, json: secJson,
      }[st.section] || secJson)(body);
    }
    body.scrollTop = keepScroll;
  }

  /** The studio with nothing open: start one, open one, or pick a kept one. */
  function renderStart(ed) {
    const body = scuEl('div', { className: 'scn-ed-body scroll scn-start', id: 'scn-ed-body' });
    ed.append(scuEl('div', { className: 'scn-ed-bar' }, scuEl('b', {}, 'Scenario & theme studio')), body);
    body.append(scuEl('p', { className: 'hint' },
      'A scenario changes how a match plays on the Spatial Ops Manager: rules and their locks, health, loadouts, scoring, rounds, waves, '
      + '"when this happens, do that" triggers, and now themes, which restyle the effects and the guns. Write one here, see it on the right, '
      + 'play it on this map, then save it for the Manager or publish it to mod.io.'));
    const big = scuEl('div', { className: 'scn-templates' });
    if (deps.startGuided) big.append(scuEl('button', { type: 'button', className: 'scn-template accent', onclick: () => deps.startGuided() },
      scuEl('b', {}, 'Guided, step by step'), scuEl('span', {}, 'Answer a few questions (the goal, the modes, teams, the look, what should happen) and get a finished scenario to adjust.')));
    for (const t of SCENARIO_TEMPLATES) {
      big.append(scuEl('button', { type: 'button', className: 'scn-template', onclick: () => { openText(scuPretty(t.data)); } }, scuEl('b', {}, t.name), scuEl('span', {}, t.note)));
    }
    body.append(scuEl('h4', {}, 'Start a scenario'), big,
      scuEl('div', { className: 'scn-actions' },
        scuEl('button', { className: 'btn ghost', type: 'button', onclick: () => $('scenariopick').click() }, 'Open a file…'),
        scuEl('button', { className: 'btn ghost', type: 'button', onclick: () => openOnlineDialog() }, 'From mod.io (yours to update, or anyone\'s to copy)…')));
    const kept = scuReadKept();
    if (kept.length) {
      body.append(scuEl('h4', {}, 'Kept in this browser'));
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
  }

  // Shared form pieces.
  const field = (label, control, hint) => scuEl('label', { className: 'scn-f' }, scuEl('span', {}, label), control, hint ? scuEl('small', {}, hint) : '');
  const textBox = (obj, key, { placeholder, max, list, rerender } = {}) => {
    const i = scuEl('input', { type: 'text', value: obj[key] ?? '', placeholder, maxLength: max || 524288 });
    if (list) i.setAttribute('list', list);
    i.oninput = () => { scuPut(obj, key, i.value === '' ? undefined : i.value); commit({ rerender }); };
    return i;
  };
  // `owner` is [parent, key] for an object that should exist only while it holds something.
  const attach = (obj, owner) => {
    if (!owner) return;
    const [parent, pk] = owner;
    if (Object.keys(obj).length) parent[pk] = obj; else delete parent[pk];
  };
  const numBox = (obj, key, { int = true, min, max, step, placeholder, owner } = {}) => {
    const i = scuEl('input', { type: 'number', value: obj[key] ?? '', min, max, step: step ?? (int ? 1 : 'any'), placeholder });
    i.oninput = () => { scuPut(obj, key, scuNum(i.value, int)); attach(obj, owner); commit(); };
    return i;
  };
  const boolSel = (obj, key, { blank = '—', owner } = {}) => scuSelect([['true', 'yes'], ['false', 'no']], obj[key] === undefined ? '' : String(obj[key]),
    (v) => { scuPut(obj, key, v === '' ? undefined : v === 'true'); attach(obj, owner); commit(); }, { blank });
  const tick = (label, on, set, title) => {
    const c = scuEl('input', { type: 'checkbox', checked: !!on });
    c.onchange = () => set(c.checked);
    return scuEl('label', { className: 'flagopt', title }, c, label);
  };
  const jsonBox = (get, set, { rows = 8, hint } = {}) => {
    const t = scuEl('textarea', { className: 'scn-json', rows, spellcheck: false, value: get() === undefined ? '' : JSON.stringify(get(), null, 2) });
    const msg = scuEl('small', { className: 'hint' }, hint || '');
    t.oninput = () => {
      if (!t.value.trim()) { set(undefined); t.classList.remove('bad'); commit(); return; }
      try { set(JSON.parse(t.value)); t.classList.remove('bad'); msg.textContent = hint || ''; commit(); } catch (e) { t.classList.add('bad'); msg.textContent = `Not JSON yet: ${e.message}`; }
    };
    return scuEl('div', {}, t, msg);
  };
  const removeBtn = (onclick, title = 'Remove') => scuEl('button', { type: 'button', className: 'scn-x', title, onclick }, '×');
  const addBtn = (label, onclick) => scuEl('button', { type: 'button', className: 'btn ghost scn-add', onclick }, label);
  const datalist = (id, values) => {
    const dl = scuEl('datalist', { id });
    for (const v of values) dl.append(scuEl('option', { value: v }));
    return dl;
  };
  const sections = () => (scuIsObj(st.doc.modes) ? Object.keys(st.doc.modes).filter((m) => SCN_MODE_IDS.includes(m)) : []);
  const sectionFor = (m) => { st.doc.modes ||= {}; st.doc.modes[m] ||= {}; return st.doc.modes[m]; };

  function secGeneral(body) {
    const d = st.doc;
    body.append(scuEl('h3', {}, 'General'),
      field('Id', textBox(d, 'id', { placeholder: 'big-boss' }), 'The Manager shows the name, else this, else the file name.'),
      field('Name', textBox(d, 'name', { rerender: false }), 'What the Manager\'s library lists.'),
      field('Author', textBox(d, 'author')),
      field('Description', textBox(d, 'description'), 'For people and tools; the game shows none of it. Used as the mod.io description.'),
      field('Title', textBox(d, 'title', { max: 32 }), 'What players see in place of the mode\'s name on the score table and results. 1 to 32 characters, or empty for the mode\'s name.'),
      scuEl('p', { className: 'hint' }, 'Version is always 1, which is what 1.7 reads.'));
  }

  function secModes(body) {
    body.append(scuEl('h3', {}, 'Modes & rules'),
      scuEl('p', { className: 'hint' }, 'One section per mode the scenario is for. Every section is checked, even ones not being played. A scenario with none runs its triggers in any mode.'));
    const row = scuEl('div', { className: 'scn-modes' });
    for (const m of SCN_MODES) {
      const on = sections().includes(m.id);
      row.append(tick(m.name, on, (v) => {
        if (v) sectionFor(m.id);
        else if (st.doc.modes) { delete st.doc.modes[m.id]; if (!Object.keys(st.doc.modes).length) delete st.doc.modes; }
        st.mode = v ? m.id : null;
        commit({ rerender: true });
      }));
    }
    body.append(row);
    const list = sections();
    if (!list.length) return;
    if (!list.includes(st.mode)) st.mode = list[0];
    const tabs = scuEl('div', { className: 'seg' });
    for (const m of list) tabs.append(scuEl('button', { type: 'button', className: 'btn' + (m === st.mode ? '' : ' ghost'), onclick: () => { st.mode = m; renderEditor(); } }, SCU_MODE_NAME[m]));
    body.append(tabs);
    const sec = sectionFor(st.mode);
    const mode = st.mode;

    // Rules.
    body.append(scuEl('h4', {}, 'Rules'), scuEl('p', { className: 'hint' }, 'Tick a rule to set it; unticked keeps the lobby\'s value. Lock greys it out in the host\'s lobby.'));
    const table = scuEl('div', { className: 'scn-rules' });
    for (const r of scnRulesFor(mode)) {
      const set = scuIsObj(sec.rules) && r.id in sec.rules;
      const locked = Array.isArray(sec.locked) && sec.locked.includes(r.id);
      const setTick = scuEl('input', { type: 'checkbox', checked: set, title: 'Set this rule' });
      let control;
      const write = (v) => { sec.rules[r.id] = v; commit(); };
      if (r.type === 'int') {
        control = scuEl('input', { type: 'number', min: r.min, max: r.max, step: 1, value: set ? sec.rules[r.id] : r.def, disabled: !set });
        control.oninput = () => { const n = scuNum(control.value, true); if (n !== undefined) write(n); };
      } else if (r.type === 'bool') {
        control = scuSelect([['true', 'on'], ['false', 'off']], String(set ? sec.rules[r.id] : r.def), (v) => write(v === 'true'));
        control.disabled = !set;
      } else if (r.type === 'enum') {
        control = scuSelect(r.options, set ? sec.rules[r.id] : r.def, write);
        control.disabled = !set;
      } else {
        const cur = new Set(set && Array.isArray(sec.rules[r.id]) ? sec.rules[r.id] : r.def);
        control = scuEl('span', { className: 'scn-flags' });
        for (const o of r.options) {
          const c = scuEl('input', { type: 'checkbox', checked: cur.has(o), disabled: !set });
          c.onchange = () => { if (c.checked) cur.add(o); else cur.delete(o); write(r.options.filter((x) => cur.has(x))); };
          control.append(scuEl('label', {}, c, o));
        }
      }
      setTick.onchange = () => {
        sec.rules ||= {};
        if (setTick.checked) sec.rules[r.id] = r.type === 'flags' ? [...r.def] : r.def;
        else {
          delete sec.rules[r.id];
          if (Array.isArray(sec.locked)) { sec.locked = sec.locked.filter((x) => x !== r.id); if (!sec.locked.length) delete sec.locked; }
        }
        if (!Object.keys(sec.rules).length) delete sec.rules;
        commit({ rerender: true });
      };
      const lock = scuEl('input', { type: 'checkbox', checked: locked, disabled: !set, title: 'Lock: the host cannot change it' });
      lock.onchange = () => {
        sec.locked = (sec.locked || []).filter((x) => x !== r.id);
        if (lock.checked) sec.locked.push(r.id);
        if (!sec.locked.length) delete sec.locked;
        commit();
      };
      table.append(scuEl('label', { className: 'scn-rule' + (set ? ' set' : '') }, setTick, scuEl('span', { title: r.note || '' }, `${r.id}${r.unit ? ` (${r.unit})` : ''}`), control,
        scuEl('span', { className: 'scn-lock', title: 'Lock' }, lock, '🔒')));
    }
    body.append(table);

    // Scoring.
    body.append(scuEl('h4', {}, 'Scoring'));
    const scoringMode = !sec.scoring ? 'mode' : sec.scoring.overrideScoring ? 'own' : 'dials';
    body.append(field('Scoring', scuSelect([['mode', 'The mode\'s own'], ['dials', 'Retuned'], ['own', 'The scenario owns it (addScore / addTeamScore)']], scoringMode, (v) => {
      if (v === 'mode') delete sec.scoring;
      else if (v === 'own') sec.scoring = { overrideScoring: true };
      else sec.scoring = { kill: 100 };
      commit({ rerender: true });
    })));
    if (scoringMode === 'dials') {
      const sc = sec.scoring;
      body.append(field('Kill', scuEl('span', {}, jsonBox(() => sc.kill, (v) => scuPut(sc, 'kill', v), { rows: 2, hint: 'A whole number, or a table by bot type such as {"default": 50, "Helicopter": 400}.' }))),
        field('Death', numBox(sc, 'death', { min: -1000000, max: 1000000 }), 'Points to the dying player and their team; may be negative.'));
      if (mode === 'Survival') body.append(field('Wave cleared', numBox(sc, 'wave', { min: 0, max: 1000000 })));
    }

    // Rounds and the end.
    if (SCN_TEAM_MODES.includes(mode)) {
      body.append(scuEl('h4', {}, 'Rounds'));
      body.append(tick('Play in rounds', !!sec.rounds, (v) => { if (v) sec.rounds = { count: 3 }; else delete sec.rounds; commit({ rerender: true }); },
        'A rounds block: the Manager books each round and ranks the teams over them.'));
      if (sec.rounds) {
        body.append(field('Rounds', numBox(sec.rounds, 'count', { min: 1, max: 20 }), 'Empty when a trigger ends each round with endRound. With no endRound, the clock is split into this many equal rounds.'));
        const stand = scuEl('div', { className: 'scn-flags' });
        for (const m of SCN_STANDINGS) {
          const cur = Array.isArray(sec.rounds.standing) ? sec.rounds.standing : [];
          const c = scuEl('input', { type: 'checkbox', checked: cur.includes(m) });
          c.onchange = () => {
            const next = (Array.isArray(sec.rounds.standing) ? sec.rounds.standing : []).filter((x) => x !== m);
            if (c.checked) next.push(m);
            scuPut(sec.rounds, 'standing', next.length ? next : undefined);
            commit({ rerender: true });
          };
          stand.append(scuEl('label', {}, c, m));
        }
        body.append(field('Ranked by', stand, `In the order ticked: ${(sec.rounds.standing || ['roundsWon', 'totalScore']).join(', then ')}.`));
      }
    }
    body.append(scuEl('h4', {}, 'How the match ends'));
    body.append(tick('The scenario ends the match (overrideMatchEnd)', sec.overrideMatchEnd === true, (v) => { scuPut(sec, 'overrideMatchEnd', v ? true : undefined); commit(); },
      'Turns off the clock, the score target, wipe-outs and Survival lives as endings. Only an endMatch action ends it.'));
    if (mode !== 'FreeForAll') {
      body.append(field('Win conditions', jsonBox(() => sec.winConditions, (v) => scuPut(sec, 'winConditions', v), { rows: 4,
        hint: 'Who wins, read when the match ends: {"condition":"teamScore","team":"self","compare":">=","value":3000}, or {"all":[…]} / {"any":[…]}.' })));
      if (sec.winConditions !== undefined) body.append(tick('If nobody meets them, the mode picks the winner (fallbackToModeWinner)', sec.fallbackToModeWinner === true, (v) => { scuPut(sec, 'fallbackToModeWinner', v ? true : undefined); commit(); }));
    }
    if (mode === 'Survival') {
      body.append(scuEl('h4', {}, 'Waves'), field('Waves block', jsonBox(() => sec.waves, (v) => scuPut(sec, 'waves', v), { rows: 12,
        hint: 'base, scaler, numbered waves (§3.4 of the guide). Empty keeps the game\'s own waves. The check above says what the Manager would refuse.' })));
    }
  }

  function secScopes(body) {
    body.append(scuEl('h3', {}, 'Teams, players & tags'),
      scuEl('p', { className: 'hint' }, 'Values for a team, a player slot, or a scenario tag the Manager operator hands out. Holsters need WeaponSource to include Holsters in that mode\'s rules.'));
    const list = sections();
    if (!list.length) { body.append(scuEl('p', {}, 'Add a mode first (Modes & rules).')); return; }
    if (!list.includes(st.mode)) st.mode = list[0];
    const tabs = scuEl('div', { className: 'seg' });
    for (const m of list) tabs.append(scuEl('button', { type: 'button', className: 'btn' + (m === st.mode ? '' : ' ghost'), onclick: () => { st.mode = m; renderEditor(); } }, SCU_MODE_NAME[m]));
    body.append(tabs);
    const sec = sectionFor(st.mode);
    const mode = st.mode;
    const scopes = Array.isArray(sec.scopes) ? sec.scopes : [];
    const tidy = () => { if (!scopes.length) delete sec.scopes; else sec.scopes = scopes; };
    scopes.forEach((s, i) => {
      if (!scuIsObj(s)) return;
      const card = scuEl('div', { className: 'scn-item' });
      const title = s.scopeType === 'team' ? `Team ${s.id} (${s.id === 1 ? 'Blue' : 'Orange'})` : s.scopeType === 'player' ? `Player slot ${s.id}` : `Tag "${s.id}"`;
      card.append(scuEl('div', { className: 'scn-item-head' }, scuEl('b', {}, title), removeBtn(() => { scopes.splice(i, 1); tidy(); commit({ rerender: true }); })));
      if (s.scopeType === 'scenarioTag') {
        card.append(field('Tag id', textBox(s, 'id', { placeholder: 'medic' }), 'Letters, digits, _ and -. Triggers name it in scenarioTag.'));
      }
      if (s.scopeType !== 'team') {
        card.append(field('Label', textBox(s, 'label', { max: 32 }), 'What the Manager\'s tag button shows.'),
          tick('Required: the match cannot start until someone holds it', s.required === true, (v) => { scuPut(s, 'required', v ? true : undefined); commit(); }));
      }
      if (s.scopeType === 'scenarioTag') {
        card.append(field('Max players', numBox(s, 'maxPlayers', { min: 1 }), 'Empty for no limit; per team when the tag has a copy per team.'));
        if (SCN_TEAM_MODES.includes(mode)) card.append(field('Team', scuSelect([[1, 'Team 1 only'], [2, 'Team 2 only']], s.team, (v) => { scuPut(s, 'team', v ? Number(v) : undefined); commit(); }, { blank: 'A copy for each team' })));
      }
      if (s.scopeType !== 'scenarioTag') {
        card.append(field('Name', textBox(s, 'name', { max: 32 }), s.scopeType === 'team' ? 'Renames the team for the session.' : 'Renames whoever holds the slot.'));
        if (s.scopeType === 'player' && s.name) card.append(tick('Rename again at match start', s.applyNameAtMatchStart !== false, (v) => { scuPut(s, 'applyNameAtMatchStart', v ? undefined : false); commit(); }));
      }
      const stats = scuEl('div', { className: 'scn-grid3' });
      const so = scuIsObj(s.stats) ? s.stats : {};
      for (const [k, spec] of Object.entries(SCN_STATS)) {
        stats.append(field(k, spec.type === 'bool' ? boolSel(so, k, { owner: [s, 'stats'] })
          : numBox(so, k, { int: false, min: 0.01, step: 0.1, placeholder: String(spec.def), owner: [s, 'stats'] })));
      }
      card.append(scuEl('h5', {}, 'Stats'), stats);
      const ho = scuIsObj(s.holsters) ? s.holsters : {};
      const hol = scuEl('div', { className: 'scn-grid3' });
      for (const [slot, allowed] of Object.entries(SCN_HOLSTER_SLOTS)) {
        hol.append(field(slot, scuSelect([...allowed, 'None'], ho[slot], (v) => {
          scuPut(ho, slot, v || undefined);
          attach(ho, [s, 'holsters']);
          commit();
        }, { blank: 'default' })));
      }
      card.append(scuEl('h5', {}, 'Starting holsters'), hol);
      if (s.scopeType === 'team') {
        card.append(field('Scaler', jsonBox(() => s.scaler, (v) => scuPut(s, 'scaler', v), { rows: 3,
          hint: 'Scale health or damage by players at match start: [{"count":"opposingTeam","parameter":"healthMultiplier","operation":"additive","value":1.5}].' })));
      }
      body.append(card);
    });
    const used = new Set(scopes.filter(scuIsObj).map((s) => `${s.scopeType}:${s.id}`));
    const adds = scuEl('div', { className: 'scn-actions' });
    if (SCN_TEAM_MODES.includes(mode) || mode === 'Survival') {
      for (const t of (mode === 'Survival' ? [1] : [1, 2])) {
        if (!used.has(`team:${t}`)) adds.append(addBtn(`+ Team ${t}`, () => { scopes.push({ scopeType: 'team', id: t }); tidy(); commit({ rerender: true }); }));
      }
    }
    adds.append(addBtn('+ Player slot', () => {
      let n = 1;
      while (used.has(`player:${n}`) && n < 16) n++;
      scopes.push({ scopeType: 'player', id: n, label: `Player ${n}` });
      tidy();
      commit({ rerender: true });
    }));
    adds.append(addBtn('+ Scenario tag', () => {
      let n = 1;
      while (used.has(`scenarioTag:tag${n}`)) n++;
      scopes.push({ scopeType: 'scenarioTag', id: `tag${n}`, label: `Tag ${n}` });
      tidy();
      commit({ rerender: true });
    }));
    body.append(adds);
  }

  function blockEditor(body, key, settingsUi) {
    const blocks = Array.isArray(st.doc[key]) ? st.doc[key] : [];
    const tidy = () => { if (blocks.length) st.doc[key] = blocks; else delete st.doc[key]; };
    const secs = sections();
    blocks.forEach((b, i) => {
      if (!scuIsObj(b)) return;
      const card = scuEl('div', { className: 'scn-item' });
      card.append(scuEl('div', { className: 'scn-item-head' }, scuEl('b', {}, `Block ${i + 1}`), removeBtn(() => { blocks.splice(i, 1); tidy(); commit({ rerender: true }); })));
      const modes = scuEl('div', { className: 'scn-flags' });
      for (const m of SCN_MODE_IDS) {
        const c = scuEl('input', { type: 'checkbox', checked: Array.isArray(b.modes) && b.modes.includes(m) });
        c.onchange = () => {
          b.modes = (Array.isArray(b.modes) ? b.modes : []).filter((x) => x !== m);
          if (c.checked) { b.modes.push(m); if (!secs.includes(m)) sectionFor(m); }
          commit({ rerender: true });
        };
        modes.append(scuEl('label', {}, c, SCU_MODE_NAME[m]));
      }
      card.append(field('Modes', modes, 'Each mode may be in one block; ticking one adds its section if it has none.'));
      b.settings ||= {};
      settingsUi(card, b.settings, b);
      body.append(card);
    });
    body.append(addBtn('+ Block', () => { blocks.push({ modes: secs.length ? [secs[0]] : [], settings: {} }); tidy(); commit({ rerender: true }); }));
  }

  function secWeapons(body) {
    body.append(scuEl('h3', {}, 'Weapons'),
      scuEl('p', { className: 'hint' }, 'Values every player\'s weapons use in the modes a block lists. Empty keeps the normal value, shown faded.'));
    blockEditor(body, 'weapons', (card, settings) => {
      for (const [w, takes] of Object.entries(SCN_WEAPON_SETTINGS)) {
        const row = scuEl('div', { className: 'scn-wrow' }, scuEl('b', {}, w));
        const cur = settings[w] || {};
        for (const [k, spec] of Object.entries(takes)) {
          const holder = { ...cur };
          let ctl;
          const write = (v) => {
            const next = { ...(settings[w] || {}) };
            scuPut(next, k, v);
            if (Object.keys(next).length) settings[w] = next; else delete settings[w];
            commit();
          };
          if (spec.type === 'bool') ctl = scuSelect([['true', 'yes'], ['false', 'no']], holder[k] === undefined ? '' : String(holder[k]), (v) => write(v === '' ? undefined : v === 'true'), { blank: '—' });
          else {
            ctl = scuEl('input', { type: 'number', min: spec.min, max: spec.max, step: spec.type === 'int' ? 1 : 'any', value: holder[k] ?? '', placeholder: String(SCN_WEAPON_NORMAL[w]?.[k] ?? '') });
            ctl.oninput = () => write(scuNum(ctl.value, spec.type === 'int'));
          }
          row.append(scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, k), ctl));
        }
        card.append(row);
      }
    });
  }

  function secBots(body) {
    body.append(scuEl('h3', {}, 'Bots'),
      scuEl('p', { className: 'hint' }, 'Multipliers, 0.1 to 10, for every bot in the modes a block lists: lobby bots, spawned NPCs and Survival waves. Free For All takes only "all".'));
    blockEditor(body, 'bots', (card, settings) => {
      for (const g of SCN_BOT_GROUPS) {
        const row = scuEl('div', { className: 'scn-wrow' }, scuEl('b', {}, g));
        for (const k of SCN_BOT_PARAMS) {
          const ctl = scuEl('input', { type: 'number', min: 0.1, max: 10, step: 0.1, value: settings[g]?.[k] ?? '', placeholder: '1' });
          ctl.oninput = () => {
            const next = { ...(settings[g] || {}) };
            scuPut(next, k, scuNum(ctl.value, false));
            if (Object.keys(next).length) settings[g] = next; else delete settings[g];
            commit();
          };
          row.append(scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, k.replace('Multiplier', '')), ctl));
        }
        card.append(row);
      }
    });
  }

  // Roles a select offers for an event.
  const rolesFor = (ev) => [...(SCN_EVENTS[ev]?.roles || []), ...SCU_SLOTS];

  function conditionRow(c, ev, onRemove) {
    const spec = SCN_CONDITIONS[c.condition];
    const valid = Object.entries(SCN_CONDITIONS).filter(([, s]) => s.kind !== 'event' || !ev || s.events.includes(ev)).map(([k]) => k);
    const row = scuEl('div', { className: 'scn-cond' });
    const per = c.condition === 'counter' ? (st.doc.counters?.[c.name]?.per || 'character') : null;
    const personal = spec && spec.kind !== 'event' && per !== 'match';
    row.append(scuSelect(valid, c.condition, (v) => { c.condition = v; delete c.value; delete c.other; delete c.role; delete c.team; delete c.name; commit({ rerender: true }); }, { blank: 'condition…' }));
    if (c.condition === 'counter') {
      row.append(scuSelect(Object.keys(scuIsObj(st.doc.counters) ? st.doc.counters : {}), c.name, (v) => {
        scuPut(c, 'name', v || undefined);
        const p = st.doc.counters?.[v]?.per || 'character';
        if (p === 'match') { delete c.role; delete c.team; delete c.other; }
        if (p !== 'team') delete c.team;
        commit({ rerender: true });
      }, { blank: 'counter…' }));
    }
    if (personal) {
      row.append(scuSelect(rolesFor(ev), c.role, (v) => { scuPut(c, 'role', v || undefined); commit(); }, { blank: (SCN_EVENTS[ev]?.roles.length === 1 ? `(${SCN_EVENTS[ev].roles[0]})` : 'role'), title: 'Whose value' }));
    }
    if (spec && (spec.kind === 'team' || per === 'team')) {
      row.append(scuSelect([[1, 'team 1'], [2, 'team 2']], c.team, (v) => { scuPut(c, 'team', v ? Number(v) : undefined); commit(); }, { blank: 'their team', title: 'A fixed team instead of the person\'s' }));
    }
    const words = spec?.type === 'word' || spec?.type === 'bool';
    row.append(scuSelect(words ? ['==', '!='] : SCN_COMPARES, c.compare ?? '==', (v) => { scuPut(c, 'compare', v === '==' ? undefined : v); commit(); }));
    const useOther = c.other !== undefined;
    if (personal) {
      row.append(scuSelect([['value', 'value'], ['other', 'another person']], useOther ? 'other' : 'value', (v) => {
        if (v === 'other') { delete c.value; c.other = (SCN_EVENTS[ev]?.roles || ['player1'])[0] || 'player1'; } else delete c.other;
        commit({ rerender: true });
      }));
    }
    if (useOther) row.append(scuSelect(rolesFor(ev), c.other, (v) => { c.other = v; commit(); }));
    else if (spec) {
      let ctl;
      const write = (v) => { scuPut(c, 'value', v); commit(); };
      if (spec.type === 'bool') ctl = scuSelect([['true', 'true'], ['false', 'false']], c.value === undefined ? '' : String(c.value), (v) => write(v === '' ? undefined : v === 'true'), { blank: '…' });
      else if (c.condition === 'playState' || c.condition === 'previousPlayState') ctl = scuSelect(SCN_PLAY_STATES, c.value, (v) => write(v || undefined), { blank: '…' });
      else if (c.condition === 'weapon') ctl = scuSelect(SCU_WEAPON_WORDS, c.value, (v) => write(v || undefined), { blank: '…' });
      else if (c.condition === 'botType') ctl = scuSelect([['', '(a human)'], ...SCN_ARENA_BOTS.map((b) => [b, b])], c.value ?? '', (v) => write(v), { title: 'Empty is a human' });
      else if (c.condition === 'scenarioTag') {
        ctl = scuEl('input', { type: 'text', value: c.value ?? '', placeholder: 'tag id, or empty for none' });
        ctl.setAttribute('list', 'scn-dl-tags');
        ctl.oninput = () => { c.value = ctl.value; commit(); };
      } else if (spec.type === 'int') {
        ctl = scuEl('input', { type: 'number', step: 1, min: spec.min, max: spec.max, value: c.value ?? '' });
        ctl.oninput = () => write(scuNum(ctl.value, true));
      } else {
        ctl = scuEl('input', { type: 'text', value: c.value ?? '' });
        ctl.oninput = () => write(ctl.value);
      }
      row.append(ctl);
    }
    row.append(removeBtn(onRemove));
    return row;
  }

  function paramControl(a, k, ps) {
    const write = (v) => { scuPut(a, k, v); commit(); };
    if (ps.type === 'bool') return scuSelect([['true', 'yes'], ['false', 'no']], a[k] === undefined ? '' : String(a[k]), (v) => write(v === '' ? undefined : v === 'true'), { blank: ps.def === undefined ? '…' : `(${ps.def ? 'yes' : 'no'})` });
    if (ps.options) return scuSelect(ps.options, a[k], (v) => write(v === '' ? undefined : typeof ps.options[0] === 'number' ? Number(v) : v), { blank: ps.def === undefined ? '…' : `(${ps.def})` });
    if (k === 'label') { const i = scuEl('input', { type: 'text', value: a[k] ?? '', placeholder: 'map label' }); i.setAttribute('list', 'scn-dl-labels'); i.oninput = () => write(i.value || undefined); return i; }
    if (k === 'position') return scuSelect(['modeDefault', 'random', 'label', 'attacker', 'victim', 'player', ...SCU_SLOTS], a[k], (v) => write(v || undefined), { blank: '(modeDefault)' });
    if (k === 'viewer' || k === 'viewerTeamOf') return scuSelect([...(k === 'viewer' ? ['everyone'] : []), 'attacker', 'victim', 'player', ...SCU_SLOTS], a[k], (v) => write(v || undefined), { blank: '…' });
    if (k === 'counter' || (k === 'name' && (a.action === 'addCounter' || a.action === 'resetCounter'))) {
      return scuSelect(Object.keys(scuIsObj(st.doc.counters) ? st.doc.counters : {}), a[k], (v) => write(v || undefined), { blank: '…' });
    }
    if (ps.type === 'points') {
      const i = scuEl('input', { type: 'text', value: a[k] === undefined ? '' : typeof a[k] === 'number' ? String(a[k]) : JSON.stringify(a[k]), placeholder: '100, or {"default":50,"Helicopter":400}' });
      i.oninput = () => {
        const s = i.value.trim();
        if (!s) return write(undefined);
        if (/^-?\d+$/.test(s)) return write(Number(s));
        try { write(JSON.parse(s)); i.classList.remove('bad'); } catch { i.classList.add('bad'); }
      };
      return i;
    }
    if (ps.type === 'int' || ps.type === 'number') {
      const i = scuEl('input', { type: 'number', step: ps.type === 'int' ? 1 : 'any', min: ps.min, max: ps.max, value: a[k] ?? '', placeholder: ps.def === undefined ? '' : String(ps.def) });
      i.oninput = () => write(scuNum(i.value, ps.type === 'int'));
      return i;
    }
    const i = scuEl('input', { type: 'text', value: a[k] ?? '', maxLength: ps.maxLen || 524288, placeholder: k === 'color' ? '#RRGGBB or default' : '' });
    i.oninput = () => write(i.value === '' ? undefined : i.value);
    return i;
  }

  function actionRow(a, ev, onRemove, onMove) {
    const spec = SCN_ACTIONS[a.action];
    const card = scuEl('div', { className: 'scn-act' });
    const head = scuEl('div', { className: 'scn-act-head' },
      scuSelect(SCN_ACTION_NAMES, a.action, (v) => {
        for (const k of Object.keys(a)) delete a[k];
        a.action = v;
        for (const [pk, ps] of Object.entries(SCN_ACTIONS[v]?.params || {})) if (ps.req && ps.options) a[pk] = ps.options[0];
        commit({ rerender: true });
      }, { blank: 'action…' }),
      scuEl('span', { className: 'scn-move' },
        scuEl('button', { type: 'button', title: 'Move up', onclick: () => onMove(-1) }, '↑'),
        scuEl('button', { type: 'button', title: 'Move down', onclick: () => onMove(1) }, '↓')),
      removeBtn(onRemove));
    card.append(head);
    if (!spec) return card;
    const grid = scuEl('div', { className: 'scn-params' });
    if (spec.who !== 'none') {
      const roles = SCN_EVENTS[ev]?.roles || [];
      if (!['addTeamScore', 'endRound'].includes(a.action)) {
        grid.append(scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, 'target'),
          scuSelect(['everyone', 'npcs', ...roles, ...SCU_SLOTS], a.target, (v) => { scuPut(a, 'target', v || undefined); commit(); }, { blank: '—' })));
      }
      grid.append(scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, 'team'),
        scuSelect([1, 2], a.team, (v) => { scuPut(a, 'team', v ? Number(v) : undefined); commit(); }, { blank: '—' })));
      grid.append(scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, 'teamOf'),
        scuSelect([...roles, ...SCU_SLOTS], a.teamOf, (v) => { scuPut(a, 'teamOf', v || undefined); commit(); }, { blank: '—' })));
      if (SCN_TEAM_MODES.some((m) => sections().includes(m)) || !sections().length) {
        grid.append(scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, 'teamBy'),
          scuSelect([['alive', 'more alive']], a.teamBy, (v) => { scuPut(a, 'teamBy', v || undefined); commit(); }, { blank: '—' })));
      }
      if (!['addTeamScore', 'endRound', 'setXRay'].includes(a.action)) {
        const tag = scuEl('input', { type: 'text', value: a.scenarioTag ?? '', placeholder: 'tag id' });
        tag.setAttribute('list', 'scn-dl-tags');
        tag.oninput = () => { scuPut(a, 'scenarioTag', tag.value || undefined); commit(); };
        grid.append(scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, 'scenarioTag'), tag));
      }
    }
    for (const [k, ps] of Object.entries(spec.params)) {
      if (spec.who !== 'none' && k === 'team') continue;
      if (ps.persistentOnly && a.where !== 'persistent') continue;
      grid.append(scuEl('label', { className: 'scn-f inline' + (ps.req ? ' req' : '') }, scuEl('span', {}, k), paramControl(a, k, ps)));
    }
    card.append(grid);
    return card;
  }

  function secTriggers(body) {
    body.append(scuEl('h3', {}, 'Triggers'),
      scuEl('p', { className: 'hint' }, 'On this event, if these conditions all hold, run these actions, in order. Roles are the people the event supplies; player1, player2 … are slots and work on any event.'));
    body.append(datalist('scn-dl-labels', [...labelsOnMap().keys()].sort()), datalist('scn-dl-tags', [...scenarioDeclaredTags(st.doc)]));
    const triggers = Array.isArray(st.doc.triggers) ? st.doc.triggers : [];
    const tidy = () => { if (triggers.length) st.doc.triggers = triggers; else delete st.doc.triggers; };
    triggers.forEach((t, i) => {
      if (!scuIsObj(t)) return;
      const card = scuEl('div', { className: 'scn-item' });
      const ev = t.onEvent;
      card.append(scuEl('div', { className: 'scn-item-head' },
        scuEl('b', {}, `When`), scuSelect(SCN_EVENT_NAMES, ev, (v) => { t.onEvent = v; if (v !== 'MarkerRead') delete t.interval; else t.interval ??= 3; commit({ rerender: true }); }, { blank: 'event…' }),
        scuEl('small', { className: 'hint' }, SCN_EVENTS[ev] ? (SCN_EVENTS[ev].roles.length ? `supplies ${SCN_EVENTS[ev].roles.join(', ')}` : 'no people') : ''),
        scuEl('span', { className: 'scn-move' },
          scuEl('button', { type: 'button', title: 'Move up', onclick: () => { if (i > 0) { [triggers[i - 1], triggers[i]] = [triggers[i], triggers[i - 1]]; commit({ rerender: true }); } } }, '↑'),
          scuEl('button', { type: 'button', title: 'Move down', onclick: () => { if (i < triggers.length - 1) { [triggers[i + 1], triggers[i]] = [triggers[i], triggers[i + 1]]; commit({ rerender: true }); } } }, '↓'),
          scuEl('button', { type: 'button', title: 'Duplicate', onclick: () => { triggers.splice(i + 1, 0, JSON.parse(JSON.stringify(t))); commit({ rerender: true }); } }, '⧉')),
        removeBtn(() => { triggers.splice(i, 1); tidy(); commit({ rerender: true }); })));
      card.append(scuEl('p', { className: 'scn-says' }, sceDescribeTrigger(t)));
      if (SCN_EVENTS[ev]?.warn) card.append(scuEl('p', { className: 'hint bad' }, `${ev} ${SCN_EVENTS[ev].warn}`));
      const opts = scuEl('div', { className: 'scn-params' },
        scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, 'maxRuns'), numBox(t, 'maxRuns', { min: 0, placeholder: '0 = any' })),
        scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, 'delay (s)'), numBox(t, 'delay', { min: 0, placeholder: '0' })));
      if (st.manager >= SCN_MANAGER_LATEST && SCN_EVENTS[ev]) {
        const e = SCN_EVENTS[ev];
        const can = SCN_DURING.filter((d) => !(e.matchOnly && d !== 'match') && !(e.noMatch && d === 'match'));
        const dur = scuSelect(can.map((d) => [d, d === 'match' ? 'in the match' : d === 'lobby' ? 'in the lobby' : 'any time']), t.during,
          (v) => { scuPut(t, 'during', v || undefined); commit({ rerender: true }); },
          { blank: `(${e.during === 'match' ? 'in the match' : e.during === 'lobby' ? 'in the lobby' : 'any time'}: the event's own)`,
            title: 'When the trigger may run. Left out, the event\'s own default. Counters, run counts and delayed triggers start clean when the match starts.' });
        opts.append(scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, 'during'), dur));
      }
      if (ev === 'MarkerRead') opts.append(scuEl('label', { className: 'scn-f inline req' }, scuEl('span', {}, 'interval (s)'), numBox(t, 'interval', { min: 1 })));
      card.append(opts);
      const conds = Array.isArray(t.conditions) ? t.conditions : [];
      card.append(scuEl('h5', {}, 'If'));
      conds.forEach((c, ci) => { if (scuIsObj(c)) card.append(conditionRow(c, ev, () => { conds.splice(ci, 1); if (!conds.length) delete t.conditions; commit({ rerender: true }); })); });
      card.append(addBtn('+ Condition', () => { conds.push({ condition: 'isAlive', value: true }); t.conditions = conds; commit({ rerender: true }); }));
      const acts = Array.isArray(t.actions) ? t.actions : (t.actions = []);
      card.append(scuEl('h5', {}, 'Then'));
      acts.forEach((a, ai) => {
        if (!scuIsObj(a)) return;
        card.append(actionRow(a, ev, () => { acts.splice(ai, 1); commit({ rerender: true }); }, (dir) => {
          const j = ai + dir;
          if (j < 0 || j >= acts.length) return;
          [acts[ai], acts[j]] = [acts[j], acts[ai]];
          commit({ rerender: true });
        }));
      });
      card.append(addBtn('+ Action', () => { acts.push({ action: 'showMessage', text: 'Hello' }); commit({ rerender: true }); }));
      body.append(card);
    });
    body.append(addBtn('+ Trigger', () => {
      triggers.push({ onEvent: 'GameStart', actions: [{ action: 'showMessage', text: 'Good luck' }] });
      tidy();
      commit({ rerender: true });
    }));
  }

  function secCounters(body) {
    body.append(scuEl('h3', {}, 'Counters'),
      scuEl('p', { className: 'hint' }, 'Whole numbers the scenario names and drives: per character (the default), per team, or one for the match. Hooks add 1 on an event; triggers can add and reset too.'));
    const c = scuIsObj(st.doc.counters) ? st.doc.counters : {};
    const tidy = () => { if (Object.keys(c).length) st.doc.counters = c; else delete st.doc.counters; };
    for (const [name, def] of Object.entries(c)) {
      if (!scuIsObj(def)) continue;
      const card = scuEl('div', { className: 'scn-item' });
      const nameBox = scuEl('input', { type: 'text', value: name });
      nameBox.onchange = () => {
        const next = nameBox.value.trim();
        if (!next || next === name || c[next]) { nameBox.value = name; return; }
        const rebuilt = {};
        for (const [k, v] of Object.entries(c)) rebuilt[k === name ? next : k] = v;
        for (const k of Object.keys(c)) delete c[k];
        Object.assign(c, rebuilt);
        commit({ rerender: true });
      };
      card.append(scuEl('div', { className: 'scn-item-head' }, scuEl('b', {}, 'Counter'), nameBox,
        removeBtn(() => { delete c[name]; tidy(); commit({ rerender: true }); })));
      card.append(scuEl('div', { className: 'scn-params' },
        scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, 'per'), scuSelect(SCN_COUNTER_PER, def.per, (v) => { scuPut(def, 'per', v || undefined); commit({ rerender: true }); }, { blank: 'character' })),
        scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, 'max'), numBox(def, 'max', { min: 0, max: 1000, placeholder: '1000' })),
        scuEl('label', { className: 'scn-f inline' }, scuEl('span', {}, 'resetAfterSeconds'), numBox(def, 'resetAfterSeconds', { int: false, min: 0, placeholder: 'never' }))));
      card.append(field('add (hook)', jsonBox(() => def.add, (v) => scuPut(def, 'add', v), { rows: 3, hint: '{"onEvent":"PlayerKill","role":"attacker"} — needed on a counter per character.' })));
      card.append(field('reset (hook or list)', jsonBox(() => def.reset, (v) => scuPut(def, 'reset', v), { rows: 2, hint: '{"onEvent":"PlayerDeath"}' })));
      body.append(card);
    }
    body.append(addBtn('+ Counter', () => {
      let n = 1;
      while (c[`counter${n}`]) n++;
      c[`counter${n}`] = { per: 'match' };
      tidy();
      commit({ rerender: true });
    }));
  }

  function secJson(body) {
    const t = scuEl('textarea', { className: 'scn-json scn-json-all', id: 'scn-json-all', spellcheck: false, value: st.text });
    t.oninput = () => setText(t.value, { from: 'json' });
    body.append(scuEl('h3', {}, 'JSON'),
      scuEl('p', { className: 'hint' }, 'The file exactly as the Manager will read it. Edits here and in the forms are the same edits. The check at the top runs as you type.'),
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
      commit, setText, rerender: renderEditor, openText, labelsOnMap, mapObjects: deps.mapObjects,
      go(section) { st.section = section; renderEditor(); deps.onSection?.(section); },
      form: { field, textBox, numBox, boolSel, tick, jsonBox, removeBtn, addBtn, datalist, select: scuSelect, el: scuEl },
    };
  }

  return {
    /** The map changed: the fit is re-checked. */
    refresh() { const fit = $('scn-fit'); if (fit) fit.replaceChildren(renderFit()); if (st.studio && extras.some((x) => x.key === st.section && x.live)) renderEditor(); },
    get editorOpen() { return st.editorOpen; },
    get api() { return api(); },
    /** Add studio sections: [{ key, label, render(body, api), after, studioOnly, live }]. */
    addSections(list) { extras.push(...list); if (st.editorOpen) renderEditor(); },
    setStudio, openEditor, saveFile, openPublishDialog,
    go(section) { st.section = section; if (st.editorOpen) renderEditor(); },
    /** A finished scenario from the guide: open it in the studio. */
    openGenerated(text, section = 'general') { openText(text); st.section = section; renderEditor(); },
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
