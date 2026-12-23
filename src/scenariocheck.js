// ---------------------------------------------------------------------------
// scenariocheck.js — would the Manager accept this scenario file?
// ---------------------------------------------------------------------------
// The Manager's import checks, from §10 of its scenario authoring guide, run
// against a scenario's text in the guide's own order, plus the guide's §12
// pitfalls as warnings. The Manager stops at its first error; this collects
// every one it can find and numbers each with the §10 step it belongs to, so
// `errors[0]` is the one the Manager would show. Sorting is stable, so within
// a step the file's own order holds.
//
// A file that passes here can still be refused: the guide is the reference,
// not this module, and the Manager knows WeaponType names this does not. A
// file refused here and accepted by the Manager is a bug in this module.
//
// Everything it knows comes from scenarioschema.js. No three.js, no DOM.
// ---------------------------------------------------------------------------

import {
  SCN_VERSION, SCN_MAX_BYTES, SCN_MODE_IDS, SCN_TEAM_MODES, SCN_SEPARATORS, SCN_RULE_BY_ID, scnRuleFor,
  SCN_SCOPE_TYPES, SCN_STATS, SCN_HOLSTER_SLOTS, SCN_HOLSTER_WEAPONS, SCN_SCOPE_COUNTS, SCN_SCOPE_PARAMS,
  SCN_OPERATIONS, SCN_TAG_ID, SCN_ARENA_BOTS, SCN_SPAWNBOT_TYPES, SCN_BOT_COST, SCN_WAVE_TYPES, SCN_BEHAVIOURS,
  SCN_POSITIONS, SCN_START_AFTER, SCN_WAVE_COUNTS, SCN_WAVE_PARAMS, SCN_WAVE_KEYS, SCN_WAVE_TYPE_KEYS,
  SCN_GROUP_KEYS, SCN_STANDINGS, SCN_SECTION_KEYS, SCN_WIN_CONDITIONS, SCN_WEAPON_SETTINGS, SCN_BOT_GROUPS,
  SCN_BOT_PARAMS, SCN_EVENTS, SCN_CONDITIONS, SCN_COMPARES, SCN_CONDITION_KEYS, SCN_ACTIONS, SCN_TARGET_KEYS,
  SCN_TEAM_RULES, SCN_COUNTER_PER, SCN_COUNTER_KEYS, SCN_HOOK_KEYS, SCN_TRIGGER_KEYS, SCN_TOP_KEYS,
  SCN_DURING, SCN_MAP_OBJECT_KEYS, SCN_SKIN_THEME_KEYS, SCN_MANAGER_LATEST, SCN_NEW_TOP_KEYS, SCN_NEW_TRIGGER_KEYS,
  scnIsRole, scnIsSlot,
} from './scenarioschema.js';
import { checkTheme, thParseJson, thDuplicatesUnder, thByteLength } from './themecheck.js';
import { TH_MAX_BYTES } from './themeschema.js';

const SCV_INT32 = 2147483647;
const scvIsObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const scvIsInt = (v) => typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= SCV_INT32;
const scvIsNum = (v) => typeof v === 'number' && Number.isFinite(v);
const scvQ = (v) => JSON.stringify(v);
const scvList = (a) => a.join(', ');
const scvJoin = (path, key) => (typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key);
const SCV_ORDERING = ['>=', '<=', '>', '<'];
const SCV_SCOPE_KEYS = ['scopeType', 'id', 'label', 'required', 'maxPlayers', 'team', 'name', 'applyNameAtMatchStart',
  'stats', 'scaler', 'holsters', 'rules', 'theme'];
const SCV_SCALER_KEYS = ['count', 'parameter', 'operation', 'value', 'range', 'min', 'max'];
const SCV_WAVES_BLOCK_KEYS = ['overrideWaves', 'botTypeCost', 'base', 'scaler', 'waves'];
const SCV_SCORING_KEYS = ['overrideScoring', 'kill', 'wave', 'death'];
const SCV_ROUNDS_KEYS = ['count', 'standing'];
const SCV_WIN_KEYS = ['condition', 'team', 'name', 'compare', 'value'];
const SCV_BLOCK_KEYS = ['modes', 'settings'];
const SCV_PERSON_EVENTS = (ev) => SCN_EVENTS[ev]?.roles || [];

/**
 * Strip what the Manager's reader forgives and JSON.parse does not: `//` and
 * `/* *\/` comments and trailing commas, outside strings. Single quotes and
 * unquoted keys are not undone; those stay a parse error here.
 */
function scvRelax(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
    } else out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

/**
 * Check a scenario's text as the Manager's importer would.
 *   { ok, data, errors: [{ step, path, message }], warnings: [{ path, message }], themes }
 * `ok` means no error. `data` is the parsed object, or null when it would not
 * parse. `themes` holds each theme's own check (themecheck.js), by name.
 * `manager` is the build the file is meant for: 22015 (the default, which
 * is also 1.7.22058 and the 2026-12-17 guide: the two check alike) or 21842,
 * which refuses every key 22015 added.
 * Never throws.
 */
export function validateScenario(text, { manager = SCN_MANAGER_LATEST } = {}) {
  const errors = [];
  const warnings = [];
  const themes = {};
  const err = (step, path, message) => errors.push({ step, path: path || '', message });
  const warn = (path, message) => warnings.push({ path: path || '', message });
  const done = (data) => {
    errors.sort((a, b) => a.step - b.step);
    return { ok: !errors.length, data, errors, warnings, themes };
  };

  if (typeof text !== 'string' || !text.trim()) {
    err(1, '', 'The file is empty. The Manager refuses an empty file.');
    return done(null);
  }
  const bytes = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(text).length : text.length;
  if (bytes > SCN_MAX_BYTES) {
    err(1, '', 'The file is over 1 MB. The Manager refuses it.');
    return done(null);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    try {
      data = JSON.parse(scvRelax(text));
      warn('', 'The file has comments or trailing commas. The Manager reads it anyway, but other tools may not: write strict JSON.');
    } catch {
      err(1, '', `This is not valid JSON: ${e.message}`);
      return done(null);
    }
  }
  if (!scvIsObj(data)) {
    err(1, '', 'A scenario file is one JSON object, { … }.');
    return done(null);
  }

  const strict = thParseJson(text);
  const duplicates = strict.error ? [] : strict.duplicates;
  for (const d of duplicates) warn(d, 'is written twice. The Manager reads the last one; keep one.');
  const cx = { err, warn, data, manager, themes, duplicates };
  scvCheckFile(cx);
  const counters = scvCheckCounters(cx);
  scvCheckBlocks(cx, 'weapons');
  scvCheckBlocks(cx, 'bots');
  scvCheckMapObjects(cx);
  scvCheckTriggers(cx, counters);
  scvCheckModes(cx, counters);
  scvCheckThemes(cx, errors.length === 0);
  scvPitfalls(cx, counters);
  return done(data);
}

// -- §2.2 theme names (step 2) and §10.6 the themes themselves ---------------

/** "id/name" -> { id, name }; a plain name -> { name }; malformed -> null. */
export function scenarioThemeRef(v) {
  if (typeof v !== 'string') return null;
  const i = v.indexOf('/');
  if (i < 0) return v.trim() ? { name: v } : null;
  const id = v.slice(0, i), name = v.slice(i + 1);
  if (!id.trim() || !name.trim() || name.includes('/')) return null;
  return { id, name };
}

function scvThemeName(cx, v, path, names) {
  if (typeof v !== 'string') { cx.err(2, path, `${scvQ(v)}: a theme is named, "theme name" or "scenario id/theme name", never written here.`); return; }
  const ref = scenarioThemeRef(v);
  if (!ref) { cx.err(2, path, `${scvQ(v)} is not a theme's name, nor "scenario id/theme name" for another scenario's theme.`); return; }
  if (ref.id === undefined && !names.includes(v)) {
    const near = names.find((n) => n.toLowerCase() === v.toLowerCase());
    cx.err(2, path, `${scvQ(v)} is not one of this file's themes (${names.length ? names.map(scvQ).join(', ') : 'it has none'})${near ? `; names are matched exactly, did you mean ${scvQ(near)}?` : ''}.`);
  }
}

function scvCheckThemeNames(cx) {
  const { data } = cx;
  const names = [];
  if (data.themes !== undefined) {
    if (!scvIsObj(data.themes)) cx.err(1, 'themes', "'themes' is an object of themes, each under its name.");
    else for (const [n, t] of Object.entries(data.themes)) {
      if (!n.trim()) cx.err(2, 'themes', 'A theme needs a name that is not blank.');
      else if (n.includes('/')) cx.err(2, `themes.${n}`, `${scvQ(n)}: a theme's name must not contain "/", which separates a scenario id from a theme name.`);
      else if (!scvIsObj(t)) cx.err(2, `themes.${n}`, `${scvQ(n)} must be a theme (a JSON object), not ${t === null ? 'null' : typeof t === 'string' ? 'text' : scvQ(t)}.`);
      else names.push(n);
    }
  }
  if (data.theme !== undefined) scvThemeName(cx, data.theme, 'theme', names);
  if (scvIsObj(data.modes)) {
    for (const [m, sec] of Object.entries(data.modes)) {
      (Array.isArray(sec?.scopes) ? sec.scopes : []).forEach((sc, i) => {
        if (scvIsObj(sc) && sc.theme !== undefined) scvThemeName(cx, sc.theme, `modes.${m}.scopes[${i}].theme`, names);
      });
    }
  }
  if (data.skinThemes !== undefined) {
    if (!Array.isArray(data.skinThemes)) { cx.err(1, 'skinThemes', "'skinThemes' is a list of { skin, theme }."); return; }
    const seen = new Map();
    data.skinThemes.forEach((e, i) => {
      const p = `skinThemes[${i}]`;
      if (!scvIsObj(e)) { cx.err(2, p, 'An entry is { "skin": <mod id or name>, "theme": "<theme>" }.'); return; }
      scvKeys(cx, e, SCN_SKIN_THEME_KEYS, p, 'a skinThemes entry');
      const skin = e.skin;
      if (skin === undefined || skin === null || (typeof skin === 'string' && !skin.trim()) || (typeof skin !== 'string' && typeof skin !== 'number')) {
        cx.err(2, `${p}.skin`, "give the skin's mod.io id, or its name as the lobby's skin list shows it.");
      } else {
        const key = typeof skin === 'number' || /^\d+$/.test(skin.trim()) ? `#${Number(skin)}` : skin.trim().toLowerCase();
        if (seen.has(key)) cx.err(2, `${p}.skin`, `${scvQ(String(skin))} is listed twice (also skinThemes[${seen.get(key)}]); keep one entry per skin.`);
        else seen.set(key, i);
      }
      if (e.theme === undefined) cx.err(2, `${p}.theme`, 'needs a theme for this skin.');
      else scvThemeName(cx, e.theme, `${p}.theme`, names);
    });
  }
}

/** §10.6: every theme in themes, after every other check. */
function scvCheckThemes(cx) {
  const { data } = cx;
  if (!scvIsObj(data.themes)) return;
  for (const [name, theme] of Object.entries(data.themes)) {
    if (!scvIsObj(theme) || !name.trim() || name.includes('/')) continue;
    const dups = thDuplicatesUnder(cx.duplicates || [], `themes.${name}`);
    const r = checkTheme(theme);
    cx.themes[name] = r;
    const base = `themes.${name}`;
    for (const e of r.errors) cx.err(37, e.path ? `${base}.${e.path}` : base, `theme "${name}": ${e.path ? `${e.path} ` : ''}${e.message}`);
    for (const w of r.warnings) cx.warn(w.path ? `${base}.${w.path}` : base, `theme "${name}": ${w.path ? `${w.path} ` : ''}${w.message}`);
    void dups;
  }
}

// -- §3.11 mapObjects, checked after bots -----------------------------------

function scvCheckMapObjects(cx) {
  const list = cx.data.mapObjects;
  if (list === undefined) return;
  if (!Array.isArray(list)) { cx.err(1, 'mapObjects', "'mapObjects' is a list of { label, sound }."); return; }
  let unlabelled = -1;
  const labels = new Map();
  list.forEach((e, i) => {
    const p = `mapObjects[${i}]`;
    if (e === null || !scvIsObj(e)) { cx.err(12.5, p, `${p} is empty.`); return; }
    scvKeys(cx, e, SCN_MAP_OBJECT_KEYS, p, 'a mapObjects entry');
    if (e.sound === undefined || e.sound === null) cx.err(12.5, p, "needs 'sound', true or false.");
    else scvTypedBool(cx, e.sound, `${p}.sound`);
    if (e.label === undefined) {
      if (unlabelled >= 0) cx.err(12.5, p, `has no 'label' and mapObjects[${unlabelled}] has none either: only one entry can set every damage box.`);
      else unlabelled = i;
    } else if (typeof e.label !== 'string' || !e.label.trim()) {
      cx.err(12.5, `${p}.label`, 'the label is empty: leave it out to set every damage box.');
    } else if (labels.has(e.label)) {
      cx.err(12.5, `${p}.label`, `'${e.label}' is already in mapObjects[${labels.get(e.label)}]; a label can be in only one entry.`);
    } else labels.set(e.label, i);
  });
}

// -- shared helpers ---------------------------------------------------------

/** Unknown keys, which Json.NET refuses at any depth (§2, §10.1 item 1). */
function scvKeys(cx, obj, allowed, path, what) {
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) {
      cx.err(1, scvJoin(path, k), `'${k}' is not a key ${what} can have. The Manager refuses any key it does not know.`);
    }
  }
}

/**
 * A key the reader types (§2 "JSON details"): a numeric string is converted
 * with a warning, a float where an int belongs is refused. Returns the value
 * as the Manager would read it, or undefined.
 */
function scvTypedInt(cx, v, path) {
  if (v === undefined) return undefined;
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) {
    cx.warn(path, `${scvQ(v)} is text; the Manager reads it as ${Number(v)}. Write it as a number.`);
    return Number(v);
  }
  if (!scvIsInt(v)) {
    cx.err(1, path, `expects a whole number, not ${scvQ(v)}.`);
    return undefined;
  }
  return v;
}
function scvTypedBool(cx, v, path) {
  if (v === undefined) return undefined;
  if (v === 'true' || v === 'false') {
    cx.warn(path, `${scvQ(v)} is text; the Manager reads it as ${v}. Write true or false without quotes.`);
    return v === 'true';
  }
  if (typeof v !== 'boolean') {
    cx.err(1, path, `expects true or false, not ${scvQ(v)}.`);
    return undefined;
  }
  return v;
}
function scvTypedNum(cx, v, path) {
  if (v === undefined) return undefined;
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) {
    cx.warn(path, `${scvQ(v)} is text; the Manager reads it as ${Number(v)}. Write it as a number.`);
    return Number(v);
  }
  if (!scvIsNum(v)) {
    cx.err(1, path, `expects a number, not ${scvQ(v)}.`);
    return undefined;
  }
  return v;
}

/** Every rule set id a section of the file is for. */
const scvSections = (data) => (scvIsObj(data.modes) ? Object.keys(data.modes) : []);

/** Scenario tag ids the file declares: scenarioTag entries, and `playerN` for each player entry (§3.3, §7). */
export function scenarioDeclaredTags(data) {
  const out = new Set();
  if (!scvIsObj(data?.modes)) return out;
  for (const sec of Object.values(data.modes)) {
    for (const s of Array.isArray(sec?.scopes) ? sec.scopes : []) {
      if (!scvIsObj(s)) continue;
      if (s.scopeType === 'scenarioTag' && typeof s.id === 'string') out.add(s.id);
      if (s.scopeType === 'player' && (scvIsInt(s.id) || /^\d+$/.test(String(s.id)))) out.add(`player${Number(s.id)}`);
    }
  }
  return out;
}

/** Is this role available on this event? Slots always are (§4). */
function scvRoleOn(ev, role) {
  if (scnIsSlot(role)) return true;
  return SCV_PERSON_EVENTS(ev).includes(String(role).toLowerCase());
}

/** Every action in every trigger, with its path. */
function* scvActions(data) {
  const triggers = Array.isArray(data.triggers) ? data.triggers : [];
  for (let t = 0; t < triggers.length; t++) {
    const acts = Array.isArray(triggers[t]?.actions) ? triggers[t].actions : [];
    for (let a = 0; a < acts.length; a++) yield { trigger: triggers[t], ti: t, action: acts[a], path: `triggers[${t}].actions[${a}]` };
  }
}

// -- §10.1 the file ---------------------------------------------------------

function scvCheckFile(cx) {
  const { data } = cx;
  scvKeys(cx, data, SCN_TOP_KEYS, '', 'a scenario file');
  if (cx.manager < SCN_MANAGER_LATEST) {
    for (const k of SCN_NEW_TOP_KEYS) if (data[k] !== undefined) cx.err(1, k, `Manager 1.7.${cx.manager} does not know '${k}' and refuses the file. Leave it out of a file that must load there.`);
    if (scvIsObj(data.modes)) for (const [m, sec] of Object.entries(data.modes)) {
      (Array.isArray(sec?.scopes) ? sec.scopes : []).forEach((sc, i) => {
        if (scvIsObj(sc) && sc.theme !== undefined) cx.err(1, `modes.${m}.scopes[${i}].theme`, `Manager 1.7.${cx.manager} does not know a scope's 'theme' and refuses the file.`);
      });
    }
    (Array.isArray(data.triggers) ? data.triggers : []).forEach((t, i) => {
      for (const k of SCN_NEW_TRIGGER_KEYS) if (scvIsObj(t) && t[k] !== undefined) cx.err(1, `triggers[${i}].${k}`, `Manager 1.7.${cx.manager} does not know '${k}' and refuses the file.`);
    });
  } else scvCheckThemeNames(cx);
  for (const k of ['id', 'name', 'author', 'description']) {
    if (data[k] !== undefined && typeof data[k] !== 'string' && typeof data[k] !== 'number') {
      cx.err(1, k, `'${k}' is free text, not ${scvQ(data[k])}.`);
    }
  }
  for (const [k, want] of [['modes', 'object'], ['weapons', 'array'], ['bots', 'array'], ['counters', 'object'], ['triggers', 'array']]) {
    const v = data[k];
    if (v === undefined) continue;
    if (k === 'modes' && v === null) {
      cx.err(1, k, '"modes": null passes the Manager\'s import and then fails when the scenario is applied. Leave the key out instead.');
      continue;
    }
    if (want === 'object' ? !scvIsObj(v) : !Array.isArray(v)) {
      cx.err(1, k, `'${k}' must be ${want === 'object' ? 'an object, { … }' : 'a list, [ … ]'}.`);
    }
  }
  const version = data.version === undefined ? undefined : scvTypedInt(cx, data.version, 'version');
  if (data.version === undefined || version === 0) cx.err(2, 'version', 'needs version 1: put "version": 1 at the top.');
  else if (version > SCN_VERSION) cx.err(2, 'version', `version ${version} is newer than this build supports; 1.7 reads version 1.`);
  else if (version !== undefined && version < 0) cx.err(2, 'version', 'needs version 1.');
  if (data.title !== undefined) {
    const t = data.title;
    if (typeof t !== 'string' || !t.trim() || t.length > 32) {
      cx.err(4, 'title', `title: ${scvQ(t)} is not a title, it needs 1 to 32 characters; leave it out to show the mode's name.`);
    }
  }
}

// -- §10.2 counters ----------------------------------------------------------

function scvCheckCounters(cx) {
  const out = new Map(); // name -> 'character' | 'match' | 'team'
  const c = cx.data.counters;
  if (!scvIsObj(c)) return out;
  for (const [name, def] of Object.entries(c)) {
    const p = `counters.${name}`;
    if (!name.trim()) { cx.err(5, p, 'A counter needs a name.'); continue; }
    if (def === null || !scvIsObj(def)) { cx.err(5, p, 'This counter is empty.'); continue; }
    scvKeys(cx, def, SCN_COUNTER_KEYS, p, 'a counter');
    let per = 'character';
    if (def.per !== undefined) {
      if (!SCN_COUNTER_PER.includes(def.per)) cx.err(5, `${p}.per`, `${scvQ(def.per)}: 'per' can be "match" or "team"; leave it out for a counter per character.`);
      else per = def.per;
    }
    out.set(name, per);
    if (per === 'character' && def.add === undefined) cx.err(5, p, "needs 'add', the event that counts.");
    const rs = def.resetAfterSeconds === undefined ? undefined : scvTypedNum(cx, def.resetAfterSeconds, `${p}.resetAfterSeconds`);
    if (rs !== undefined && rs < 0) cx.err(6, `${p}.resetAfterSeconds`, 'cannot be negative.');
    const max = def.max === undefined ? undefined : scvTypedInt(cx, def.max, `${p}.max`);
    if (max !== undefined && (max < 0 || max > 1000)) cx.err(6, `${p}.max`, `${max}: 'max' runs from 0 to 1000 (0 means 1000).`);
  }
  // Hooks resolve after every counter is known, since their conditions may read counters.
  for (const [name, def] of Object.entries(c)) {
    if (!scvIsObj(def) || !out.has(name)) continue;
    const per = out.get(name);
    const p = `counters.${name}`;
    if (def.add !== undefined) scvHook(cx, def.add, `${p}.add`, per, out, 'addCounter');
    if (def.reset !== undefined) {
      if (Array.isArray(def.reset)) def.reset.forEach((h, i) => scvHook(cx, h, `${p}.reset[${i}]`, per, out, 'resetCounter'));
      else if (scvIsObj(def.reset)) scvHook(cx, def.reset, `${p}.reset`, per, out, 'resetCounter');
      else cx.err(7, `${p}.reset`, "'reset' is one hook { … } or a list of them.");
    }
  }
  return out;
}

function scvHook(cx, hook, path, per, counters, actionName) {
  if (!scvIsObj(hook)) { cx.err(7, path, 'A hook is an object: { "onEvent": …, "role": …, "conditions": [ … ] }.'); return; }
  scvKeys(cx, hook, SCN_HOOK_KEYS, path, 'a counter hook');
  const ev = hook.onEvent;
  const roles = SCV_PERSON_EVENTS(ev);
  const role = hook.role;
  if (per === 'match') {
    if (role !== undefined) cx.err(7, `${path}.role`, 'is a counter per match, so its hook takes no \'role\'.');
  } else if (role === undefined) {
    if (roles.length !== 1) {
      cx.err(7, path, per === 'team' ? "needs 'role', the person whose team's counter changes."
        : "needs 'role', the person whose counter changes.");
    }
  } else if (typeof role !== 'string') {
    cx.err(7, `${path}.role`, 'must be a role word.');
  } else {
    const lower = role.toLowerCase();
    if (per === 'team' && (lower === 'everyone' || lower === 'npcs')) cx.err(7, `${path}.role`, `is counted per team, so 'role' names one person, not ${scvQ(role)}.`);
    else if (!scnIsRole(role) && !(per === 'character' && (lower === 'everyone' || lower === 'npcs'))) {
      cx.err(7, `${path}.role`, `${scvQ(role)} is not a role (attacker, victim, player, player1 …).`);
    } else if (scnIsRole(role) && !scvRoleOn(ev, role)) {
      cx.err(7, `${path}.role`, `event '${ev}' has no ${role}${roles.length ? `; it has ${scvList(roles)}` : ''}.`);
    }
  }
  if (ev === 'MarkerRead') {
    cx.err(7, `${path}.onEvent`, 'A hook cannot listen to MarkerRead, which needs an interval. Count marker reads with addCounter in a MarkerRead trigger.');
  }
  scvEventName(cx, ev, `${path}.onEvent`, 7);
  if (hook.conditions !== undefined) {
    if (!Array.isArray(hook.conditions)) cx.err(1, `${path}.conditions`, "'conditions' must be a list.");
    else hook.conditions.forEach((cond, i) => scvCondition(cx, cond, `${path}.conditions[${i}]`, ev, counters, { hook: true, step: 7 }));
  }
  void actionName;
}

function scvEventCount(cx) {
  return Object.values(SCN_EVENTS).filter((e) => !e.since || cx.manager >= e.since).length;
}
function scvEventName(cx, ev, path, step) {
  if (ev === undefined) { cx.err(step, path.replace(/\.onEvent$/, ''), `needs 'onEvent', one of the ${scvEventCount(cx)} events.`); return false; }
  if (typeof ev !== 'string') { cx.err(step, path, `${scvQ(ev)}: an event is a name, not a number.`); return false; }
  if (!SCN_EVENTS[ev] || (SCN_EVENTS[ev].since && cx.manager < SCN_EVENTS[ev].since)) {
    if (SCN_EVENTS[ev]) { cx.err(step, path, `'${ev}' is not an event Manager 1.7.${cx.manager} knows; it came with 1.7.${SCN_EVENTS[ev].since}.`); return false; }
    const near = Object.keys(SCN_EVENTS).find((e) => e.toLowerCase() === ev.toLowerCase());
    cx.err(step, path, `'${ev}' is not an event${near ? ` (did you mean '${near}'? Events are case-sensitive)` : ''}.`);
    return false;
  }
  return true;
}

// -- §10.3 / §10.5 weapons and bots ---------------------------------------

function scvCheckBlocks(cx, key) {
  const list = cx.data[key];
  if (!Array.isArray(list)) return;
  const sections = scvSections(cx.data);
  const seen = new Map();
  const step = key === 'weapons' ? 9 : 11;
  list.forEach((b, i) => {
    const p = `${key}[${i}]`;
    if (!scvIsObj(b)) { cx.err(step, p, `${p} is empty.`); return; }
    scvKeys(cx, b, SCV_BLOCK_KEYS, p, `a ${key} block`);
    const modes = Array.isArray(b.modes) ? b.modes : null;
    if (!modes || !modes.length) cx.err(step, `${p}.modes`, "needs 'modes', the rule sets this block is for.");
    const inBlock = new Set();
    for (const [mi, m] of (modes || []).entries()) {
      if (typeof m !== 'string' || !m) { cx.err(step, `${p}.modes[${mi}]`, 'is an empty mode.'); continue; }
      if (inBlock.has(m)) cx.err(step, `${p}.modes`, `'${m}' is listed twice in this block.`);
      inBlock.add(m);
    }
    if (!scvIsObj(b.settings) || !Object.keys(b.settings).length) {
      cx.err(step, `${p}.settings`, `needs 'settings', at least one ${key === 'weapons' ? 'weapon' : 'bot group'}.`);
    } else if (key === 'weapons') {
      for (const [w, s] of Object.entries(b.settings)) {
        const wp = `${p}.settings.${w}`;
        const takes = SCN_WEAPON_SETTINGS[w];
        if (w === 'None') { cx.err(9, wp, "'None' is not a weapon."); continue; }
        if (!takes) {
          cx.err(SCN_HOLSTER_WEAPONS.includes(w) || /^[A-Z]/.test(w) ? 27 : 9, wp,
            `players have no ${w}. A block can set ${scvList(Object.keys(SCN_WEAPON_SETTINGS))}.`);
          continue;
        }
        if (s === null) { cx.err(9, wp, `${w} cannot be null; leave it out.`); continue; }
        if (!scvIsObj(s) || !Object.keys(s).length) { cx.err(9, wp, `sets nothing, ${w} takes ${scvList(Object.keys(takes))}.`); continue; }
        for (const [k, v] of Object.entries(s)) {
          const spec = takes[k];
          const owner = Object.entries(SCN_WEAPON_SETTINGS).find(([, t]) => t[k])?.[0];
          if (!spec) {
            cx.err(owner ? 9 : 1, `${wp}.${k}`, owner ? `'${k}' does not apply to ${w}, it takes ${scvList(Object.keys(takes))}.`
              : `'${k}' is not a weapon setting.`);
            continue;
          }
          scvValue(cx, v, spec, `${wp}.${k}`, 9);
        }
      }
    } else {
      for (const [g, s] of Object.entries(b.settings)) {
        const gp = `${p}.settings.${g}`;
        if (!SCN_BOT_GROUPS.includes(g)) { cx.err(11, gp, `'${g}' is not a bot group: all, team1 or team2.`); continue; }
        if (!scvIsObj(s) || !Object.keys(s).length) { cx.err(11, gp, 'sets nothing.'); continue; }
        for (const [k, v] of Object.entries(s)) {
          if (!SCN_BOT_PARAMS.includes(k)) { cx.err(11, `${gp}.${k}`, `'${k}' is not a bot parameter: ${scvList(SCN_BOT_PARAMS)}.`); continue; }
          if (!scvIsNum(v) || v < 0.1 || v > 10) cx.err(11, `${gp}.${k}`, 'must be between 0.1 and 10.');
        }
        if ((g === 'team1' || g === 'team2') && (modes || []).includes('FreeForAll')) {
          cx.err(28, gp, "FreeForAll has no teams, use 'all' or put FreeForAll in its own block.");
        }
      }
    }
    for (const m of inBlock) {
      if (seen.has(m)) cx.err(step + 1, `${p}.modes`, `'${m}' is already in ${key}[${seen.get(m)}]; a mode can be in only one.`);
      else seen.set(m, i);
      if (!SCN_MODE_IDS.includes(m)) cx.err(key === 'weapons' ? 27 : 28, `${p}.modes`, `'${m}' is not a rule set id (${scvList(SCN_MODE_IDS)}).`);
      else if (!sections.includes(m)) {
        cx.err(step + 1, `${p}.modes`, `'${m}' has no entry in 'modes'. Add "${m}": {} to 'modes', or remove it from this block.`);
      }
    }
  });
}

/** A typed value against a schema spec { type, min, max, options, maxLen }. Strict (§2). */
function scvValue(cx, v, spec, path, step, { rangeIsError = true } = {}) {
  const bad = (m) => cx.err(step, path, m);
  switch (spec.type) {
    case 'bool': if (typeof v !== 'boolean') return bad(`expects true or false, not ${scvQ(v)}.`); break;
    case 'int':
      if (!scvIsInt(v)) return bad(typeof v === 'number' && Number.isInteger(v) ? 'must be a whole number in the 32-bit range.' : `expects a whole number, not ${scvQ(v)}.`);
      break;
    case 'number': if (!scvIsNum(v)) return bad(`expects a number, not ${scvQ(v)}.`); break;
    case 'word': case 'text': if (typeof v !== 'string') return bad(`expects text in quotes, not ${scvQ(v)}.`); break;
    case 'points':
      if (scvIsInt(v)) break;
      if (!scvIsObj(v) || !Object.keys(v).length) return bad('expects a whole number, or a table of whole numbers by bot type.');
      for (const [k, n] of Object.entries(v)) {
        if (k !== 'default' && !SCN_ARENA_BOTS.includes(k)) cx.err(16, `${path}.${k}`, `'${k}' is not an arena bot type or 'default'.`);
        if (!scvIsInt(n)) cx.err(16, `${path}.${k}`, 'expects a whole number.');
      }
      return true;
    default: break;
  }
  const out = (m) => (rangeIsError ? bad(m) : cx.warn(path, m));
  if (spec.options && !spec.options.includes(v)) return out(`${scvQ(v)} is not one of ${scvList(spec.options.map(String))}.`);
  if (spec.min !== undefined && spec.max !== undefined && (v < spec.min || v > spec.max)) return out(`must be between ${spec.min} and ${spec.max}.`);
  if (spec.min !== undefined && v < spec.min) return out(`must be at least ${spec.min}.`);
  if (spec.max !== undefined && v > spec.max) return out(`must be at most ${spec.max}.`);
  if (spec.maxLen !== undefined && v.length > spec.maxLen) return out(`is ${v.length} characters; at most ${spec.maxLen}.`);
  return true;
}

// -- §10.4 triggers ---------------------------------------------------------

function scvCheckTriggers(cx, counters) {
  const { data } = cx;
  const triggers = Array.isArray(data.triggers) ? data.triggers : [];
  const sections = scvSections(data);
  const tags = scenarioDeclaredTags(data);
  const tagList = () => (tags.size ? `declared scenario tags are ${scvList([...tags])}` : 'the file declares no scenario tags');
  let hasEndRound = false;
  let hasAddScore = false;

  // 13-17: references.
  triggers.forEach((t, ti) => {
    for (const [ci, cond] of (Array.isArray(t?.conditions) ? t.conditions : []).entries()) {
      if (!scvIsObj(cond)) continue;
      const p = `triggers[${ti}].conditions[${ci}]`;
      if (cond.condition === 'counter') {
        if (cond.name === undefined) cx.err(13, p, "a counter condition needs 'name'.");
        else if (!counters.has(cond.name)) cx.err(13, `${p}.name`, `'${cond.name}' is not a declared counter (${counters.size ? scvList([...counters.keys()]) : 'none declared'}).`);
      }
      if (cond.condition === 'scenarioTag' && typeof cond.value === 'string' && cond.value !== '' && !tags.has(cond.value)) {
        cx.err(13, `${p}.value`, `'${cond.value}' is not a scenario tag, ${tagList()}.`);
      }
    }
  });
  for (const { action: a, path } of scvActions(data)) {
    if (!scvIsObj(a) || typeof a.action !== 'string') { cx.err(14, path, "Each action is an object with a string 'action'."); continue; }
    if (a.scenarioTag !== undefined) {
      if (a.scenarioTag === '') cx.err(13, `${path}.scenarioTag`, 'needs the id of a scenario tag.');
      else if (typeof a.scenarioTag === 'string' && !tags.has(a.scenarioTag)) cx.err(13, `${path}.scenarioTag`, `'${a.scenarioTag}' is not a scenario tag, ${tagList()}.`);
    }
    if (a.action === 'endRound') hasEndRound = true;
    if (a.action === 'addScore') hasAddScore = true;
    if ((a.action === 'addScore' || a.action === 'addTeamScore') && a.counter !== undefined && !counters.has(a.counter)) {
      cx.err(16, `${path}.counter`, `'${a.counter}' is not a declared counter.`);
    }
    if (a.action === 'addCounter' || a.action === 'resetCounter') {
      if (a.name === undefined) continue; // rule 22 reports it
      if (!counters.has(a.name)) { cx.err(17, `${path}.name`, `'${a.name}' is not a declared counter (${counters.size ? scvList([...counters.keys()]) : 'none declared'}).`); continue; }
      const per = counters.get(a.name);
      const given = ['target', 'team', 'teamOf', 'teamBy'].filter((k) => a[k] !== undefined);
      if (per === 'match' && given.length) cx.err(17, path, `'${a.name}' is a counter per match, so ${a.action} names no one.`);
      if (per === 'character' && !given.length && a.scenarioTag === undefined) cx.err(17, path, `'${a.name}' is counted per person, so ${a.action} needs target, team, teamOf, teamBy or scenarioTag.`);
      if (per === 'team') {
        const t = typeof a.target === 'string' ? a.target.toLowerCase() : null;
        const teamKeys = ['team', 'teamOf', 'teamBy'].filter((k) => a[k] !== undefined);
        const ok = (teamKeys.length === 1 && a.target === undefined) || (teamKeys.length === 0 && t && scnIsRole(t));
        if (!ok) cx.err(17, path, `'${a.name}' is counted per team, so ${a.action} needs one team: team, teamOf, teamBy, or a role in target.`);
      }
    }
  }
  if (hasEndRound && (!sections.length || sections.some((m) => !scvIsObj(data.modes[m]) || data.modes[m].rounds === undefined))) {
    cx.err(15, 'modes', "endRound needs a 'rounds' block in every mode, which ranks the teams over the rounds.");
  }
  if (hasAddScore && (!sections.length || sections.some((m) => data.modes[m]?.scoring?.overrideScoring !== true))) {
    cx.err(16, 'modes', 'addScore needs "scoring": { "overrideScoring": true } in every section of \'modes\'.');
  }
  // 18: rounds that never end.
  for (const m of sections) {
    const r = data.modes[m]?.rounds;
    if (scvIsObj(r) && r.count === undefined && !hasEndRound) {
      cx.err(18, `modes.${m}.rounds`, `${m}.rounds: no round would ever end, as the block gives no 'count' and no trigger of the scenario runs endRound. Add 'count' to split the match clock into that many equal rounds, or a trigger that runs endRound.`);
    }
  }
  // 19-26: each trigger.
  triggers.forEach((t, ti) => scvTrigger(cx, t, `triggers[${ti}]`, counters));
}

function scvTrigger(cx, t, p, counters) {
  if (!scvIsObj(t)) { cx.err(19, p, 'A trigger is an object.'); return; }
  scvKeys(cx, t, SCN_TRIGGER_KEYS, p, 'a trigger');
  const ev = t.onEvent;
  const evOk = scvEventName(cx, ev, `${p}.onEvent`, 19);
  if (!Array.isArray(t.actions) || !t.actions.length) cx.err(20, p, "needs at least one entry in 'actions'.");
  else t.actions.forEach((a, i) => scvAction(cx, a, `${p}.actions[${i}]`, evOk ? ev : null, counters));
  if (t.conditions !== undefined) {
    if (!Array.isArray(t.conditions)) cx.err(1, `${p}.conditions`, "'conditions' must be a list.");
    else t.conditions.forEach((c, i) => scvCondition(cx, c, `${p}.conditions[${i}]`, evOk ? ev : null, counters, { step: 24 }));
  }
  const maxRuns = scvTypedInt(cx, t.maxRuns, `${p}.maxRuns`);
  if (maxRuns < 0) cx.err(25, `${p}.maxRuns`, 'cannot be negative.');
  const delay = scvTypedInt(cx, t.delay, `${p}.delay`);
  if (delay < 0) cx.err(25, `${p}.delay`, 'cannot be negative.');
  const interval = scvTypedInt(cx, t.interval, `${p}.interval`);
  if (ev === 'MarkerRead' && (interval === undefined || interval < 1)) cx.err(25, p, "MarkerRead needs 'interval', at least 1 second (3 is a good start).");
  if (ev !== 'MarkerRead' && t.interval !== undefined) cx.err(25, `${p}.interval`, "'interval' only works on MarkerRead.");
  if (t.during !== undefined && cx.manager >= SCN_MANAGER_LATEST) {
    const d = t.during;
    if (typeof d !== 'string' || !SCN_DURING.includes(d)) {
      const lower = typeof d === 'string' ? d.toLowerCase() : null;
      cx.err(25, `${p}.during`, lower && SCN_DURING.includes(lower)
        ? `'during' is ${scvQ(d)}: write it ${scvQ(lower)}, in lower case.`
        : `'during' is ${scvQ(d)}, which is not one of "match", "lobby" or "always".`);
    } else if (evOk && SCN_EVENTS[ev].matchOnly && d !== 'match') {
      cx.err(25, `${p}.during`, `'during' is "${d}", but ${ev} only happens during the match: write "match", or leave it out.`);
    } else if (evOk && SCN_EVENTS[ev].noMatch && d === 'match') {
      cx.err(25, `${p}.during`, `'during' is "match", but ${ev} arrives after the match, in the lobby: write "lobby" or "always", or leave it out.`);
    }
  }
}

/** When a trigger runs (§4): its during, or its event's default. */
export function scenarioTriggerDuring(t) {
  if (typeof t?.during === 'string' && SCN_DURING.includes(t.during)) return t.during;
  return SCN_EVENTS[t?.onEvent]?.during || 'match';
}

function scvAction(cx, a, p, ev, counters) {
  if (!scvIsObj(a)) return; // 14 reported it
  if (a.action === undefined) { cx.err(21, p, "needs a name in 'action'."); return; }
  if (typeof a.action !== 'string') return;
  const spec = SCN_ACTIONS[a.action] && !(SCN_ACTIONS[a.action].since > cx.manager) ? SCN_ACTIONS[a.action] : null;
  if (!spec) {
    if (SCN_ACTIONS[a.action]) { cx.err(21, `${p}.action`, `'${a.action}' is not an action Manager 1.7.${cx.manager} knows; it came with 1.7.${SCN_ACTIONS[a.action].since}.`); return; }
    const near = Object.keys(SCN_ACTIONS).find((n) => n.toLowerCase() === a.action.toLowerCase());
    cx.err(21, `${p}.action`, `'${a.action}' is not an action${near ? ` (did you mean '${near}'? Actions are case-sensitive)` : ''}.`);
    return;
  }
  const name = a.action;
  const err = (m, key) => cx.err(21, key ? `${p}.${key}` : p, m);
  const roles = ev ? SCV_PERSON_EVENTS(ev) : null;
  const roleOk = (r) => !ev || scvRoleOn(ev, r);
  const takesTargets = spec.who !== 'none';
  if (takesTargets) {
    if (a.target !== undefined && typeof a.target !== 'string') err("'target' must be a word.", 'target');
    if (a.team !== undefined && !scvIsInt(a.team)) err("'team' must be a whole number.", 'team');
    if (a.teamOf !== undefined && typeof a.teamOf !== 'string') err("'teamOf' must be a role word.", 'teamOf');
    if (a.teamBy !== undefined && typeof a.teamBy !== 'string') err("'teamBy' must be a word.", 'teamBy');
    if (a.scenarioTag !== undefined && typeof a.scenarioTag !== 'string') err("'scenarioTag' must be a tag id.", 'scenarioTag');
    const has = (k) => a[k] !== undefined;
    if (has('scenarioTag')) {
      if (name === 'addTeamScore' || name === 'endRound') err(`'${name}' acts on a team, 'scenarioTag' names players.`, 'scenarioTag');
      else if (name === 'setXRay') err("setXRay cannot take 'scenarioTag'; a tag can name several players. Use target: \"player1\" for a one-person tag.", 'scenarioTag');
      if (has('target') || has('teamBy')) err("'scenarioTag' picks the players by itself; leave out target and teamBy.", 'scenarioTag');
      if (has('team') && has('teamOf')) err("'team' and 'teamOf' cannot both be given.");
    }
    if (has('teamBy')) {
      if (has('target') || has('team') || has('teamOf')) err("'teamBy' picks the team by itself; leave out target, team and teamOf.", 'teamBy');
      if (typeof a.teamBy === 'string' && !SCN_TEAM_RULES.includes(a.teamBy)) err(`'${a.teamBy}' is not a team rule; the one rule is "alive".`, 'teamBy');
    }
    if (has('team') && has('teamOf') && !has('scenarioTag')) err("'team' and 'teamOf' cannot both be given.");
    if (typeof a.teamOf === 'string') {
      if (!scnIsRole(a.teamOf)) err(`'${a.teamOf}' is not a role word (attacker, victim, player, player1 …).`, 'teamOf');
      else if (!roleOk(a.teamOf)) err(`event '${ev}' has no ${a.teamOf}${roles.length ? `; it has ${scvList(roles)}` : ''}.`, 'teamOf');
    }
    if (name === 'addTeamScore') {
      if (has('target')) err("addTeamScore acts on a team: use team, teamOf or teamBy, not target.", 'target');
      else if (!has('team') && !has('teamOf') && !has('teamBy')) err('addTeamScore needs team, teamOf or teamBy.');
    }
    if (name === 'endRound' && has('target')) err("endRound names the round's winning team with team, teamOf or teamBy, not target.", 'target');
    const exempt = ['setMapVisible', 'showMessage', 'showGameMessage', 'addCounter', 'resetCounter'];
    if ((spec.who === 'chars' || spec.who === 'xray') && !exempt.includes(name) && !SCN_TARGET_KEYS.some(has)) {
      err(`'${name}' needs someone to act on: target, team, teamOf, teamBy or scenarioTag.`);
    }
    if ((has('team') || has('teamOf')) && has('target') && String(a.target).toLowerCase() !== 'npcs') {
      err("'team' and 'teamOf' combine only with target \"npcs\".");
    }
    if (typeof a.target === 'string') {
      const t = a.target.toLowerCase();
      if (!scnIsRole(t) && t !== 'everyone' && t !== 'npcs') err(`'${a.target}' is not a target: a role, "everyone" or "npcs".`, 'target');
      else if (scnIsRole(t) && !roleOk(t)) err(`event '${ev}' has no ${a.target}${roles.length ? `; it has ${scvList(roles)}` : ', it has no people (player1 and friends are always accepted)'}.`, 'target');
    }
  }
  // 22: declared parameters.
  for (const [k, ps] of Object.entries(spec.params)) {
    const v = a[k];
    if (v === undefined) {
      if (ps.req) cx.err(22, p, `'${name}' is missing '${k}'.`);
      continue;
    }
    // Import checks only what §10 lists; other bounds fail when the action runs.
    const importRange = (name === 'setName') || name === 'showMessage' || name === 'showGameMessage'
      || (name === 'setRespawn' && k === 'message') || (name === 'spawnBot' && (k === 'radius' || k === 'minRadius'));
    if (name === 'spawnBot' && (k === 'team' || k === 'type')) {
      if (!scvValue(cx, v, { type: ps.type }, `${p}.${k}`, 22)) continue;
      if (ps.options && !ps.options.includes(v)) {
        cx.warn(`${p}.${k}`, k === 'type'
          ? `${scvQ(v)} is not one of the 12 PVP bot types (${scvList(SCN_SPAWNBOT_TYPES)}); the import accepts it and spawnBot fails when it runs.`
          : `team ${scvQ(v)}: spawnBot fails when it runs; use 1 or 2.`);
      }
      continue;
    }
    scvValue(cx, v, ps, `${p}.${k}`, 22, { rangeIsError: importRange });
  }
  // 23: anything else on the entry.
  const allowed = new Set(['action', ...Object.keys(spec.params)]);
  if (takesTargets) for (const k of SCN_TARGET_KEYS) allowed.add(k);
  for (const k of Object.keys(a)) if (!allowed.has(k)) cx.err(23, `${p}.${k}`, `'${name}' has no parameter '${k}'.`);
  scvActionOwn(cx, a, p, ev);
  void counters;
}

/** The per-action import checks at the end of §10.4 item 23. */
function scvActionOwn(cx, a, p, ev) {
  const err = (m, key) => cx.err(23, key ? `${p}.${key}` : p, m);
  const roles = ev ? SCV_PERSON_EVENTS(ev) : null;
  const roleOk = (r) => !ev || scvRoleOn(ev, r);
  switch (a.action) {
    case 'spawnBot': {
      const pos = a.position === undefined || a.position === '' ? 'modeDefault' : a.position;
      if (typeof pos === 'string' && !SCN_POSITIONS.includes(pos)) {
        if (!scnIsRole(pos)) err(`${scvQ(pos)} is not a position: modeDefault, random, label, or a role.`, 'position');
        else if (!roleOk(pos)) err(`event '${ev}' has no ${pos}${roles.length ? `; it has ${scvList(roles)}` : ''}.`, 'position');
      }
      if (pos === 'random' && (a.radius !== undefined || a.minRadius !== undefined)) err("'radius' and 'minRadius' do not work with position \"random\".");
      if (pos === 'label' && !(typeof a.label === 'string' && a.label)) err('position "label" needs a \'label\'.', 'label');
      if (pos !== 'label' && a.label !== undefined) err('\'label\' works only with position "label".', 'label');
      if (scvIsNum(a.radius) && scvIsNum(a.minRadius) && a.minRadius > a.radius) err("'minRadius' is larger than 'radius'.", 'minRadius');
      break;
    }
    case 'setName':
      if (a.scopeType === 'team' && scvIsInt(a.id) && (a.id < 1 || a.id > 2)) err('a team id is 1 or 2.', 'id');
      if (a.scopeType === 'player' && scvIsInt(a.id) && (a.id < 1 || a.id > 16)) err('a player slot runs from 1 to 16.', 'id');
      if (typeof a.name === 'string' && !a.name.trim()) err('the name cannot be blank.', 'name');
      break;
    case 'setXRay': {
      const viewers = ['viewer', 'viewerTeam', 'viewerTeamOf'].filter((k) => a[k] !== undefined);
      if (viewers.length !== 1) err('setXRay needs exactly one of viewer, viewerTeam or viewerTeamOf, whose headset sees.');
      if (a.viewerTeam !== undefined && a.viewerTeam !== 1 && a.viewerTeam !== 2) err('viewerTeam is 1 or 2.', 'viewerTeam');
      if (typeof a.viewer === 'string') {
        const v = a.viewer.toLowerCase();
        if (v === 'npcs') err('npcs have no headset to see with.', 'viewer');
        else if (v !== 'everyone' && !scnIsRole(v)) err(`'${a.viewer}' is not a role word or "everyone".`, 'viewer');
        else if (scnIsRole(v) && !roleOk(v)) err(`event '${ev}' has no ${a.viewer}.`, 'viewer');
      }
      if (typeof a.viewerTeamOf === 'string') {
        if (!scnIsRole(a.viewerTeamOf)) err(`'${a.viewerTeamOf}' is not a role word.`, 'viewerTeamOf');
        else if (!roleOk(a.viewerTeamOf)) err(`event '${ev}' has no ${a.viewerTeamOf}.`, 'viewerTeamOf');
      }
      break;
    }
    case 'setColor':
      if (typeof a.color === 'string' && a.color !== 'default' && !/^#[0-9A-Fa-f]{6}$/.test(a.color)) {
        err(`'${a.color}' is not a color, write "#RRGGBB" or "default".`, 'color');
      }
      break;
    case 'setRespawn':
      if (a.allowed === true && a.message !== undefined) err("'message' shows on the death screen of a held player, so it goes only with allowed: false.", 'message');
      break;
    case 'showMessage':
      if (typeof a.text === 'string' && !a.text.trim()) err('the text cannot be blank.', 'text');
      break;
    case 'showGameMessage':
      if (typeof a.text === 'string' && !a.text.trim()) err('the text cannot be blank.', 'text');
      if (a.where !== 'persistent') for (const k of ['heading', 'duration', 'priority']) if (a[k] !== undefined) err(`'${k}' works only with where: "persistent".`, k);
      break;
    case 'setMatchTime':
      if (scvIsInt(a.seconds) && a.seconds < 0) err('seconds cannot be negative.', 'seconds');
      break;
    case 'addMatchTime':
      if (a.seconds === 0) err('adding 0 seconds does nothing; the Manager refuses it.', 'seconds');
      break;
    case 'setMapObject':
      if (a.health === undefined && a.sound === undefined) err('setMapObject needs at least one setting: health or sound.');
      if (a.label !== undefined && typeof a.label === 'string' && !a.label.trim()) err('the label is empty: leave it out to set every map object.', 'label');
      break;
    default: break;
  }
}

/** One condition, on a trigger (step 24/26) or a hook (step 7). */
function scvCondition(cx, c, p, ev, counters, { step = 24 } = {}) {
  if (!scvIsObj(c)) { cx.err(step, p, 'A condition is an object.'); return; }
  scvKeys(cx, c, SCN_CONDITION_KEYS, p, 'a condition');
  const s26 = step === 24 ? 26 : step;
  if (c.condition === undefined) { cx.err(step, p, "needs a name in 'condition'."); return; }
  const spec = SCN_CONDITIONS[c.condition];
  if (!spec) {
    const isWin = c.condition === 'outOfLives';
    cx.err(step, `${p}.condition`, isWin ? "'outOfLives' is only for winConditions, not for triggers." : `'${c.condition}' is not a condition.`);
    return;
  }
  for (const k of ['role', 'other']) {
    if (c[k] !== undefined && !scnIsRole(c[k])) cx.err(step, `${p}.${k}`, `${scvQ(c[k])} is not a role word (attacker, victim, player, playerN).`);
  }
  if (c.compare !== undefined && !SCN_COMPARES.includes(c.compare)) cx.err(step, `${p}.compare`, `${scvQ(c.compare)}: compare is one of ${SCN_COMPARES.join(' ')}.`);
  if (scvIsObj(c.value) || Array.isArray(c.value)) cx.err(step, `${p}.value`, "to compare against another person use 'other'.");
  else if (c.value !== undefined) {
    const want = spec.type;
    if (want === 'int' && !scvIsInt(c.value)) cx.err(step, `${p}.value`, 'expects a whole number.');
    if (want === 'bool' && typeof c.value !== 'boolean') cx.err(step, `${p}.value`, 'expects true or false.');
    if (want === 'word' && typeof c.value !== 'string') cx.err(step, `${p}.value`, 'expects a word in quotes.');
  }
  if (c.team !== undefined) scvTypedInt(cx, c.team, `${p}.team`);
  // 26: against the event.
  const per = c.condition === 'counter' ? counters.get(c.name) : null;
  if (spec.kind === 'event') {
    if (ev && !spec.events.includes(ev)) cx.err(s26, `${p}.condition`, `'${c.condition}' is not on event '${ev}'; it is on ${scvList(spec.events)}.`);
    if (c.role !== undefined || c.other !== undefined) cx.err(s26, p, `'${c.condition}' belongs to the event, not to a person: leave out role and other.`);
  }
  const teamAllowed = spec.kind === 'team' || (c.condition === 'counter' && per === 'team');
  if (c.team !== undefined && !teamAllowed) cx.err(s26, `${p}.team`, "'team' works only on teamScore, teamAlive and a counter per team.");
  if (c.team !== undefined && c.role !== undefined) cx.err(s26, p, "'team' and 'role' cannot both be given.");
  if (c.condition === 'counter' && per === 'match' && (c.role !== undefined || c.other !== undefined)) {
    cx.err(s26, p, `'${c.name}' belongs to the match, not to a person: leave out role and other.`);
  }
  const personal = spec.kind === 'person' || (spec.kind === 'team' && c.team === undefined)
    || (c.condition === 'counter' && (per === 'character' || (per === 'team' && c.team === undefined)));
  if (ev && personal && c.role === undefined) {
    const roles = SCV_PERSON_EVENTS(ev);
    if (roles.length === 0) cx.err(s26, p, `'${c.condition}' needs a person, and event '${ev}' has none${spec.kind === 'team' || per === 'team' ? "; give 'team'" : '; name a slot such as player1'}.`);
    else if (roles.length > 1) cx.err(s26, p, `needs 'role' on '${ev}', which has ${scvList(roles)}.`);
  }
  for (const k of ['role', 'other']) {
    if (ev && typeof c[k] === 'string' && scnIsRole(c[k]) && !scvRoleOn(ev, c[k])) {
      const roles = SCV_PERSON_EVENTS(ev);
      cx.err(s26, `${p}.${k}`, `event '${ev}' has no ${c[k]}${roles.length ? `; it has ${scvList(roles)}` : ''}.`);
    }
  }
  if (c.condition === 'counter' && c.name === undefined && step !== 24) cx.err(s26, p, "a counter condition needs 'name'.");
  if (c.condition !== 'counter' && c.name !== undefined) cx.err(s26, `${p}.name`, "'name' is only for the counter condition.");
  if (c.condition === 'counter' && step !== 24 && c.name !== undefined && !counters.has(c.name)) {
    cx.warn(`${p}.name`, `'${c.name}' is not a declared counter. The Manager does not check names in hooks, so this reads 0 every time.`);
  }
  const hasV = c.value !== undefined;
  const hasO = c.other !== undefined;
  if (hasV === hasO) cx.err(s26, p, hasV ? "give 'value' or 'other', not both." : "needs 'value', or 'other' to compare against another person.");
  if (c.condition === 'marker' && scvIsInt(c.value) && (c.value < 0 || c.value > 49)) cx.err(s26, `${p}.value`, 'marker ids run from 0 to 49.');
  if (spec.options && typeof c.value === 'string' && !spec.options.includes(c.value)) {
    cx.warn(`${p}.value`, `${scvQ(c.value)} never matches: today the only ${c.condition} is ${spec.options.map(scvQ).join(', ')}.`);
  }
  if (spec.since && cx.manager < spec.since) cx.err(step, `${p}.condition`, `'${c.condition}' is not a condition Manager 1.7.${cx.manager} knows.`);
  if (c.condition === 'marker' && c.compare !== undefined && c.compare !== '==') cx.err(s26, `${p}.compare`, 'a marker is matched exactly; compare must be ==.');
  if ((spec.type === 'word' || spec.type === 'bool') && SCV_ORDERING.includes(c.compare)) {
    cx.err(s26, `${p}.compare`, `'${c.condition}' is a ${spec.type === 'bool' ? 'yes/no' : 'word'}; compare with == or != only.`);
  }
}

// -- §10.5 modes ------------------------------------------------------------

function scvCheckModes(cx, counters) {
  const { data } = cx;
  if (!scvIsObj(data.modes)) return;
  for (const [mode, sec] of Object.entries(data.modes)) {
    const p = `modes.${mode}`;
    if (!SCN_MODE_IDS.includes(mode)) {
      const near = SCN_MODE_IDS.find((m) => m.toLowerCase() === mode.toLowerCase());
      cx.err(29, p, `'${mode}' is not a rule set id${near ? ` (did you mean '${near}'?)` : ` (${scvList(SCN_MODE_IDS)})`}.`);
      continue;
    }
    if (sec === null) { cx.err(29, p, 'A section cannot be null; write {} for "made for this mode, changes nothing".'); continue; }
    if (!scvIsObj(sec)) { cx.err(1, p, 'A section is an object, { … }.'); continue; }
    scvKeys(cx, sec, SCN_SECTION_KEYS, p, 'a mode section');
    scvRules(cx, mode, sec, p);
    scvLocked(cx, mode, sec, p);
    scvScopes(cx, mode, sec, p);
    scvWaves(cx, mode, sec, p);
    scvScoring(cx, mode, sec, p);
    scvRounds(cx, mode, sec, p);
    scvWin(cx, mode, sec, p, counters);
    if (sec.overrideMatchEnd !== undefined) scvTypedBool(cx, sec.overrideMatchEnd, `${p}.overrideMatchEnd`);
  }
}

function scvRules(cx, mode, sec, p) {
  if (sec.rules === undefined) return;
  if (!scvIsObj(sec.rules)) { cx.err(1, `${p}.rules`, "'rules' is an object of rule ids."); return; }
  for (const [id, v] of Object.entries(sec.rules)) {
    const rp = `${p}.rules.${id}`;
    if (SCN_SEPARATORS.includes(id)) { cx.err(30, rp, `'${id}' is a heading in the settings list, not a value that can be set.`); continue; }
    const r = scnRuleFor(mode, id);
    if (!r) {
      const other = SCN_RULE_BY_ID.get(id);
      cx.err(30, rp, other ? `'${id}' is not a rule of ${mode}; it belongs to ${scvList(other.modes)}.` : `'${id}' is not a rule.`);
      continue;
    }
    if (v === null) { cx.err(30, rp, 'a value cannot be null, leave the key out to not override it.'); continue; }
    if (r.type === 'int') {
      if (!scvIsInt(v)) cx.err(30, rp, `expects a whole number, not ${scvQ(v)}.`);
      else if (v < r.min || v > r.max) cx.err(30, rp, `${v} is outside ${r.min} … ${r.max} for ${mode}.`);
    } else if (r.type === 'bool') {
      if (typeof v !== 'boolean') cx.err(30, rp, `expects true or false, not ${scvQ(v)}.`);
    } else if (r.type === 'enum') {
      if (typeof v !== 'string' || !r.options.includes(v)) cx.err(30, rp, `${scvQ(v)} is not one of ${scvList(r.options)}.`);
    } else if (r.type === 'flags') {
      if (!Array.isArray(v)) cx.err(30, rp, `expects a list such as ${scvQ(r.def)}.`);
      else for (const x of v) {
        if (typeof x !== 'string') cx.err(30, rp, `${scvQ(x)} is not a word.`);
        else if (!r.options.includes(x)) cx.err(30, rp, `'${x}' is not one of ${scvList(r.options)}.`);
      }
    }
  }
}

function scvLocked(cx, mode, sec, p) {
  if (sec.locked === undefined) return;
  if (!Array.isArray(sec.locked)) { cx.err(1, `${p}.locked`, "'locked' is always a list, even for one id."); return; }
  sec.locked.forEach((id, i) => {
    const lp = `${p}.locked[${i}]`;
    if (typeof id !== 'string' || !id) cx.err(31, lp, 'is an empty id.');
    else if (!scnRuleFor(mode, id)) cx.err(31, lp, `'${id}' is not a rule of ${mode}.`);
    else if (!scvIsObj(sec.rules) || !(id in sec.rules)) cx.err(31, lp, `'${id}' is not set in this section's rules, so it cannot be locked.`);
  });
}

/** A scaler list, team scopes (§3.3) or waves (§3.4). */
function scvScaler(cx, list, p, { counts, params, mode, base, step }) {
  if (!Array.isArray(list)) { cx.err(1, p, "'scaler' is a list of rules."); return; }
  const pairs = new Set();
  list.forEach((r, i) => {
    const rp = `${p}[${i}]`;
    if (!scvIsObj(r)) { cx.err(step, rp, 'A scaler rule cannot be null.'); return; }
    scvKeys(cx, r, SCV_SCALER_KEYS, rp, 'a scaler rule');
    if (r.count === undefined) cx.err(step, rp, "needs 'count'.");
    else if (!counts.includes(r.count)) cx.err(step, `${rp}.count`, `'${r.count}' is not a count here: ${scvList(counts)}.`);
    if (mode === 'Survival' && r.count === 'opposingTeam') cx.err(step, `${rp}.count`, 'opposingTeam is refused in Survival: the enemies there are not players.');
    if (!params.includes(r.parameter)) cx.err(step, `${rp}.parameter`, `${scvQ(r.parameter)} is not a parameter: ${scvList(params)}.`);
    const pair = `${r.count}/${r.parameter}`;
    if (pairs.has(pair)) cx.err(step, rp, `a second rule for ${r.count} and ${r.parameter}; one rule per pair.`);
    pairs.add(pair);
    if (!SCN_OPERATIONS.includes(r.operation)) cx.err(step, `${rp}.operation`, `${scvQ(r.operation)}: operation is additive or multiplicative${r.operation === 'functional' ? ' (functional is reserved)' : ''}.`);
    const hasV = r.value !== undefined;
    const hasR = r.range !== undefined;
    if (hasV === hasR) cx.err(step, rp, "needs exactly one of 'value' or 'range'.");
    if (hasR && !(Array.isArray(r.range) && r.range.length === 2 && r.range.every(scvIsNum) && r.range[0] <= r.range[1])) {
      cx.err(step, `${rp}.range`, 'a range is two numbers, low to high: [2, 4].');
    }
    if (hasV && !scvIsNum(r.value)) cx.err(step, `${rp}.value`, 'expects a number.');
    const steps = hasV ? [r.value] : Array.isArray(r.range) ? r.range : [];
    if (r.operation === 'multiplicative' && steps.some((s) => scvIsNum(s) && s <= 0)) cx.err(step, rp, 'a multiplicative step must be above 0.');
    if (r.operation === 'additive' && steps.some((s) => scvIsNum(s) && s < 0) && r.min === undefined) cx.err(step, rp, "a negative additive step needs 'min'.");
    if (scvIsNum(r.min) && scvIsNum(r.max) && r.min > r.max) cx.err(step, rp, "'min' is above 'max'.");
    if (base !== undefined && params.includes(r.parameter)) {
      const set = base && base[r.parameter] !== undefined
        && !(r.parameter === 'enemies' && base.waveType !== 'headCount') && !(r.parameter === 'spawnBudget' && base.waveType !== 'distributed');
      const lenient = base?.__override && (r.parameter === 'healthMultiplier' || r.parameter === 'bossHealthMultiplier');
      if (!set && !lenient && base !== null) cx.err(step, rp, `'base' does not set ${r.parameter}, so there is nothing to scale.`);
    }
  });
}

function scvScopes(cx, mode, sec, p) {
  if (sec.scopes === undefined) return;
  if (!Array.isArray(sec.scopes)) { cx.err(1, `${p}.scopes`, "'scopes' is a list."); return; }
  const seen = new Set();
  const twoTeams = SCN_TEAM_MODES.includes(mode);
  sec.scopes.forEach((s, i) => {
    const sp = `${p}.scopes[${i}]`;
    const e = (m, k) => cx.err(32, k ? `${sp}.${k}` : sp, m);
    if (s === null || !scvIsObj(s)) { e('This entry is empty.'); return; }
    scvKeys(cx, s, SCV_SCOPE_KEYS, sp, 'a scope entry');
    const type = s.scopeType;
    if (type === undefined) { e("needs 'scopeType'."); return; }
    if (!SCN_SCOPE_TYPES.includes(type)) { e(`${scvQ(type)}: scopeType is "team", "player" or "scenarioTag".`, 'scopeType'); return; }
    if (s.id === undefined) { e(type === 'scenarioTag' ? 'needs a name as its id.' : "needs 'id'."); return; }
    let id = s.id;
    if (type !== 'scenarioTag') {
      id = typeof id === 'string' && /^\d+$/.test(id.trim()) ? Number(id) : id;
      if (!scvIsInt(id)) { e('expects a whole number.', 'id'); return; }
      if (type === 'team' && id !== 1 && id !== 2) e('a team id is 1 (Blue) or 2 (Orange).', 'id');
      if (type === 'player' && (id < 1 || id > 16)) e('a player slot runs from 1 to 16.', 'id');
    } else if (typeof id !== 'string' || !SCN_TAG_ID.test(id) || scnIsSlot(id)) {
      e(`${scvQ(id)} is not a tag id: letters, digits, _ and -, and not a slot word such as player3.`, 'id');
    }
    if (s.rules !== undefined && !(scvIsObj(s.rules) && !Object.keys(s.rules).length)) e('per-scope rule overrides are not supported yet.', 'rules');
    if (s.stats !== undefined) {
      if (!scvIsObj(s.stats)) e("'stats' is an object.", 'stats');
      else for (const [k, v] of Object.entries(s.stats)) {
        if (!SCN_STATS[k]) e(`'${k}' is not a stat: ${scvList(Object.keys(SCN_STATS))}.`, `stats.${k}`);
        else if (v === null) e('a value cannot be null, leave the key out to not override it.', `stats.${k}`);
        else if (SCN_STATS[k].type === 'bool' && typeof v !== 'boolean') e('expects true or false.', `stats.${k}`);
        else if (SCN_STATS[k].type === 'number' && (!scvIsNum(v) || v <= 0)) e(scvIsNum(v) ? 'must be above 0.' : 'expects a number.', `stats.${k}`);
      }
    }
    if (s.holsters !== undefined) {
      if (!scvIsObj(s.holsters)) e("'holsters' is an object of slots.", 'holsters');
      else for (const [slot, w] of Object.entries(s.holsters)) {
        const key = Object.keys(SCN_HOLSTER_SLOTS).find((k) => k.toLowerCase() === slot.toLowerCase());
        if (!key) { e(`'${slot}' is not a holster slot: ${scvList(Object.keys(SCN_HOLSTER_SLOTS))}.`, `holsters.${slot}`); continue; }
        if (w === null || w === '') { e('a weapon cannot be empty, leave the key out to not override it.', `holsters.${slot}`); continue; }
        if (!SCN_HOLSTER_WEAPONS.includes(String(w))) { e(`${scvQ(w)} is not a weapon (${scvList(SCN_HOLSTER_WEAPONS)}).`, `holsters.${slot}`); continue; }
        if (w !== 'None' && !SCN_HOLSTER_SLOTS[key].includes(w)) {
          cx.warn(`${sp}.holsters.${slot}`, `${w} is not normally allowed on ${key}; at match time it is replaced by the slot's first allowed weapon.`);
        }
      }
    }
    if (s.name !== undefined) {
      if (type === 'scenarioTag') e("'name' renames a team or one player slot, a scenarioTag shows its 'label' on the Manager instead.", 'name');
      else if (typeof s.name !== 'string' || !s.name.trim() || s.name.length > 32) e(`${scvQ(s.name)} is not a valid name, it needs 1 to 32 characters.`, 'name');
    }
    if (s.applyNameAtMatchStart !== undefined) {
      scvTypedBool(cx, s.applyNameAtMatchStart, `${sp}.applyNameAtMatchStart`);
      if (type !== 'player' || s.name === undefined) e("'applyNameAtMatchStart' works only on a player entry with a 'name'.", 'applyNameAtMatchStart');
    }
    if (type === 'team') for (const k of ['label', 'required', 'maxPlayers', 'team']) if (s[k] !== undefined) e(`'${k}' is for player and scenarioTag entries, not a team.`, k);
    if (type === 'player' && s.maxPlayers !== undefined) e('a player entry is always one player; maxPlayers is for scenarioTag entries.', 'maxPlayers');
    if (s.maxPlayers !== undefined && type === 'scenarioTag') {
      const n = scvTypedInt(cx, s.maxPlayers, `${sp}.maxPlayers`);
      if (n !== undefined && n < 1) e('maxPlayers is at least 1.', 'maxPlayers');
    }
    if (s.required !== undefined) scvTypedBool(cx, s.required, `${sp}.required`);
    if (s.label !== undefined && type !== 'team' && (typeof s.label !== 'string' || !s.label.trim() || s.label.length > 32)) {
      e(`'${s.label}' is not a valid name, it needs 1 to 32 characters.`, 'label');
    }
    if (s.team !== undefined && type !== 'team') {
      const t = scvTypedInt(cx, s.team, `${sp}.team`);
      if (!twoTeams) e(`'team' is refused in ${mode}, which has no two teams.`, 'team');
      else if (t !== undefined && t !== 1 && t !== 2) e("'team' is 1 or 2.", 'team');
    }
    if (s.scaler !== undefined) {
      if (type !== 'team') e("'scaler' is for team entries only.", 'scaler');
      else scvScaler(cx, s.scaler, `${sp}.scaler`, { counts: SCN_SCOPE_COUNTS, params: SCN_SCOPE_PARAMS, mode, step: 32 });
    }
    const key = `${type}:${id}`;
    if (seen.has(key)) e(`a second entry for ${type} ${id}; put everything for it in one entry.`);
    seen.add(key);
  });
}

function scvBotTable(cx, t, p, step) {
  if (!scvIsObj(t) || !Object.keys(t).length) { cx.err(step, p, 'the table is empty; leave the key out instead.'); return; }
  for (const [k, v] of Object.entries(t)) {
    if (!SCN_ARENA_BOTS.includes(k)) cx.err(step, `${p}.${k}`, `'${k}' is not an arena bot type (${scvList(SCN_ARENA_BOTS)}). Bot types are case-sensitive.`);
    if (!scvIsInt(v) || v < 1) cx.err(step, `${p}.${k}`, 'must be a whole number, at least 1.');
  }
}

function scvPlacement(cx, e, p, step, { inheritedRandom = false } = {}) {
  const pos = e.position;
  if (pos !== undefined && !SCN_POSITIONS.includes(pos)) {
    cx.err(step, `${p}.position`, `${scvQ(pos)} is not a position for waves: modeDefault, random or label${scnIsRole(pos) ? ' (waves have no event, so no roles)' : ''}.`);
  }
  if (pos === 'label' && !(typeof e.label === 'string' && e.label)) cx.err(step, p, 'position "label" needs a \'label\' on the same entry.');
  if (pos !== 'label' && e.label !== undefined) cx.err(step, `${p}.label`, '\'label\' needs position "label" on the same entry.');
  if (pos === 'random' && (e.radius !== undefined || e.minRadius !== undefined)) cx.err(step, p, "'radius' and 'minRadius' do not work with position \"random\".");
  for (const k of ['radius', 'minRadius']) if (e[k] !== undefined && (!scvIsNum(e[k]) || e[k] < 0)) cx.err(step, `${p}.${k}`, 'must be a number, 0 or more.');
  if (scvIsNum(e.radius) && scvIsNum(e.minRadius) && e.minRadius > e.radius) cx.err(step, p, "'minRadius' is above 'radius'.");
  if (e.behaviour !== undefined && !SCN_BEHAVIOURS.includes(e.behaviour)) {
    cx.err(step, `${p}.behaviour`, `${scvQ(e.behaviour)} is not a behaviour: ${scvList(SCN_BEHAVIOURS)} (Aggresive with one s, as the game spells it).`);
  }
  void inheritedRandom;
}

function scvWaveEntry(cx, e, p, { isBase, over, baseType }) {
  const step = 33;
  if (e === null || !scvIsObj(e)) { cx.err(step, p, 'This wave entry is empty.'); return; }
  scvKeys(cx, e, ['waveType', ...SCN_WAVE_KEYS], p, 'a wave entry');
  const wt = e.waveType;
  if (wt === undefined) { cx.err(step, p, "needs 'waveType' (headCount, distributed or botGroups); it is never inherited."); return; }
  if (!SCN_WAVE_TYPES.includes(wt)) { cx.err(step, `${p}.waveType`, `${scvQ(wt)} is not a waveType: ${scvList(SCN_WAVE_TYPES)}.`); return; }
  if (wt === 'headCount' && Object.keys(e).length === 1) cx.err(step, p, 'a headCount entry must set something besides waveType.');
  const foreign = Object.keys(e).filter((k) => ['enemies', 'spawnBudget', 'distribution', 'botGroups', 'boss'].includes(k)
    && !SCN_WAVE_TYPE_KEYS[wt].includes(k) && k !== 'boss');
  if (foreign.length) cx.warn(p, `a ${wt} wave ignores ${scvList(foreign)}; the Manager logs a warning and drops them.`);
  const cnt = (k, lo, hi, allowToken) => {
    const v = e[k];
    if (v === undefined) return;
    if (allowToken && v === 'spawnerCount') return;
    if (!scvIsInt(v) || v < lo || v > hi) cx.err(step, `${p}.${k}`, `must be a whole number from ${lo} to ${hi}${allowToken ? ', or "spawnerCount"' : ''}.`);
  };
  cnt('enemies', 1, 200, true);
  cnt('maxAlive', 1, 200, true);
  cnt('spawnBudget', 1, 10000, false);
  cnt('spawnsPerSpawner', 0, 50, false);
  for (const k of ['spawnInterval', 'break']) if (e[k] !== undefined && (!scvIsNum(e[k]) || e[k] < 0)) cx.err(step, `${p}.${k}`, 'must be a number, 0 or more.');
  for (const k of ['healthMultiplier', 'bossHealthMultiplier']) if (e[k] !== undefined && (!scvIsNum(e[k]) || e[k] <= 0)) cx.err(step, `${p}.${k}`, 'must be a number above 0.');
  if (e.boss !== undefined && typeof e.boss !== 'boolean') cx.err(step, `${p}.boss`, 'expects true or false.');
  if (e.boss === true && wt !== 'headCount') cx.err(step, `${p}.boss`, 'boss: true is only for headCount waves; put Helicopter in the distribution or botTypes instead.');
  if (e.boss === true && e.distribution !== undefined) cx.err(step, p, 'boss: true cannot go with a distribution on the same entry.');
  if (e.distribution !== undefined) scvBotTable(cx, e.distribution, `${p}.distribution`, step);
  if (e.applyPlayerScaling !== undefined) {
    if (isBase) cx.err(step, `${p}.applyPlayerScaling`, "'applyPlayerScaling' is for numbered waves, not base.");
    else if (typeof e.applyPlayerScaling !== 'boolean') cx.err(step, `${p}.applyPlayerScaling`, 'expects true or false.');
  }
  scvPlacement(cx, e, p, step);
  if (wt === 'distributed') {
    if (scvIsInt(e.spawnBudget) && scvIsObj(e.distribution)) {
      const cheapest = Math.min(...Object.keys(e.distribution).filter((k) => SCN_BOT_COST[k]).map((k) => SCN_BOT_COST[k]));
      if (Number.isFinite(cheapest) && e.spawnBudget < cheapest) cx.err(step, `${p}.spawnBudget`, `a budget of ${e.spawnBudget} affords no type in its distribution (cheapest costs ${cheapest}).`);
    }
    if (!isBase && e.spawnBudget === undefined && baseType !== 'distributed') cx.err(step, p, "a distributed wave without 'spawnBudget' needs a distributed base to inherit from.");
    if (over && e.distribution === undefined && (isBase || baseType !== 'distributed')) cx.err(step, p, "with overrideWaves, a distributed wave needs 'distribution' (here or on a distributed base).");
  }
  if (wt === 'headCount' && !isBase && over && e.enemies === undefined && baseType !== 'headCount') {
    cx.err(step, p, "with overrideWaves, a headCount wave needs 'enemies' when base is not headCount.");
  }
  if (wt === 'botGroups') {
    if (!Array.isArray(e.botGroups) || !e.botGroups.length) cx.err(step, `${p}.botGroups`, "a botGroups wave needs a non-empty 'botGroups' list.");
    else e.botGroups.forEach((g, gi) => {
      const gp = `${p}.botGroups[${gi}]`;
      if (!scvIsObj(g)) { cx.err(step, gp, 'A bot group is an object.'); return; }
      scvKeys(cx, g, SCN_GROUP_KEYS, gp, 'a bot group');
      if (g.botTypes === undefined) cx.err(step, gp, "a group needs 'botTypes'.");
      else {
        scvBotTable(cx, g.botTypes, `${gp}.botTypes`, step);
        const n = scvIsObj(g.botTypes) ? Object.values(g.botTypes).reduce((s, v) => s + (scvIsInt(v) ? v : 0), 0) : 0;
        if (n > 200) cx.err(step, `${gp}.botTypes`, `${n} bots; a group holds at most 200.`);
      }
      if (g.startAfter !== undefined && !SCN_START_AFTER.includes(g.startAfter)) cx.err(step, `${gp}.startAfter`, `${scvQ(g.startAfter)}: startAfter is spawned or cleared.`);
      if (g.startDelay !== undefined && (!scvIsNum(g.startDelay) || g.startDelay < 0)) cx.err(step, `${gp}.startDelay`, 'must be a number, 0 or more.');
      scvPlacement(cx, g, gp, step);
    });
  }
  if (e.spawnsPerSpawner !== undefined && (e.position === 'random' || e.position === 'label')) {
    cx.warn(`${p}.spawnsPerSpawner`, 'is ignored for bots placed away from the spawners.');
  }
  if (e.spawnsPerSpawner > 0 && scvIsInt(e.maxAlive) && scvIsInt(e.enemies) && e.maxAlive < e.enemies) {
    cx.warn(p, 'spawnsPerSpawner with maxAlive below enemies: the wave may end before every bot spawns.');
  }
}

function scvWaves(cx, mode, sec, p) {
  const w = sec.waves;
  if (w === undefined) return;
  const wp = `${p}.waves`;
  if (mode !== 'Survival') { cx.err(33, wp, "'waves' are for Survival only."); return; }
  if (!scvIsObj(w)) { cx.err(1, wp, "'waves' is an object."); return; }
  scvKeys(cx, w, SCV_WAVES_BLOCK_KEYS, wp, 'the waves block');
  const over = w.overrideWaves === true;
  if (w.overrideWaves !== undefined && typeof w.overrideWaves !== 'boolean') cx.err(33, `${wp}.overrideWaves`, 'expects true or false.');
  const numbered = scvIsObj(w.waves) ? Object.entries(w.waves) : [];
  if (w.base === undefined && !numbered.length) cx.err(33, wp, "needs 'base' or at least one numbered wave.");
  if (over) {
    if (w.base === undefined) cx.err(33, wp, "overrideWaves: true needs 'base'.");
    else if (scvIsObj(w.base)) {
      const need = ['maxAlive', 'spawnInterval', 'break', ...(SCN_WAVE_TYPE_KEYS[w.base.waveType] || []).filter((k) => k !== 'boss' && k !== 'distribution')];
      const missing = need.filter((k) => w.base[k] === undefined);
      if (missing.length) cx.err(33, `${wp}.base`, `with overrideWaves, base must set ${scvList(missing)}.`);
    }
  }
  if (w.botTypeCost !== undefined) scvBotTable(cx, w.botTypeCost, `${wp}.botTypeCost`, 33);
  const baseType = scvIsObj(w.base) ? w.base.waveType : undefined;
  if (w.base !== undefined) scvWaveEntry(cx, w.base, `${wp}.base`, { isBase: true, over, baseType });
  if (w.waves !== undefined && !scvIsObj(w.waves)) cx.err(1, `${wp}.waves`, "the numbered waves are an object: { \"1\": { … } }.");
  for (const [n, e] of numbered) {
    const np = `${wp}.waves.${n}`;
    if (!/^[1-9]\d*$/.test(n) || Number(n) > 1000) { cx.err(33, np, `"${n}" is not a wave number: write a plain whole number from 1 to 1000, such as "5".`); continue; }
    scvWaveEntry(cx, e, np, { isBase: false, over, baseType });
  }
  if (w.scaler !== undefined) {
    const base = scvIsObj(w.base) ? { ...w.base, __override: over } : null;
    scvScaler(cx, w.scaler, `${wp}.scaler`, { counts: SCN_WAVE_COUNTS, params: SCN_WAVE_PARAMS, mode, base, step: 33 });
  }
}

function scvScoring(cx, mode, sec, p) {
  const s = sec.scoring;
  if (s === undefined) return;
  const sp = `${p}.scoring`;
  if (!scvIsObj(s)) { cx.err(1, sp, "'scoring' is an object."); return; }
  scvKeys(cx, s, SCV_SCORING_KEYS, sp, 'scoring');
  if (s.wave !== undefined && mode !== 'Survival') cx.err(34, `${sp}.wave`, "'wave' points are for Survival only.");
  const dials = ['kill', 'wave', 'death'].filter((k) => s[k] !== undefined);
  const setsSomething = s.overrideScoring === true || dials.some((k) => s[k] !== null);
  if (!setsSomething) cx.err(34, sp, 'this block sets nothing; leave it out.');
  if (s.overrideScoring === true && dials.length) cx.err(34, sp, `overrideScoring: true cannot go with ${scvList(dials)}; the scenario's triggers then award every point.`);
  if (s.overrideScoring !== undefined && typeof s.overrideScoring !== 'boolean') cx.err(1, `${sp}.overrideScoring`, 'expects true or false.');
  const pts = (v, k, lo, hi) => {
    if (!scvIsInt(v)) { cx.err(34, `${sp}.${k}`, 'expects a whole number.'); return; }
    if (v < lo || v > hi) cx.err(34, `${sp}.${k}`, `must be between ${lo} and ${hi}.`);
  };
  if (s.kill !== undefined && s.kill !== null) {
    if (scvIsObj(s.kill)) {
      if (!Object.keys(s.kill).length) cx.err(34, `${sp}.kill`, 'the table is empty.');
      for (const [k, v] of Object.entries(s.kill)) {
        if (k !== 'default' && !SCN_ARENA_BOTS.includes(k)) cx.err(34, `${sp}.kill.${k}`, `'${k}' is not an arena bot type or 'default'.`);
        pts(v, `kill.${k}`, 0, 1000000);
      }
    } else if (typeof s.kill === 'number') pts(s.kill, 'kill', 0, 1000000);
    else cx.err(34, `${sp}.kill`, 'is a whole number, or a table by bot type.');
  }
  if (s.wave !== undefined && s.wave !== null && mode === 'Survival') pts(s.wave, 'wave', 0, 1000000);
  if (s.death !== undefined && s.death !== null) pts(s.death, 'death', -1000000, 1000000);
}

function scvRounds(cx, mode, sec, p) {
  const r = sec.rounds;
  if (r === undefined) return;
  const rp = `${p}.rounds`;
  if (!SCN_TEAM_MODES.includes(mode)) { cx.err(35, rp, 'rounds need two teams that score, Team Deathmatch, Capture the Flag or Domination.'); return; }
  if (!scvIsObj(r)) { cx.err(1, rp, "'rounds' is an object."); return; }
  scvKeys(cx, r, SCV_ROUNDS_KEYS, rp, 'rounds');
  if (r.count !== undefined && (!scvIsInt(r.count) || r.count < 1 || r.count > 20)) cx.err(35, `${rp}.count`, `${scvQ(r.count)} is not a number of rounds (1 to 20).`);
  if (r.standing !== undefined) {
    if (!Array.isArray(r.standing)) { cx.err(1, `${rp}.standing`, "'standing' is a list."); return; }
    if (r.standing.length > 3) cx.err(35, `${rp}.standing`, 'at most 3 measures.');
    const seen = new Set();
    for (const m of r.standing) {
      if (!SCN_STANDINGS.includes(m)) cx.err(35, `${rp}.standing`, `${scvQ(m)} is not a measure: ${scvList(SCN_STANDINGS)}.`);
      else if (seen.has(m)) cx.err(35, `${rp}.standing`, `'${m}' is already in the list.`);
      seen.add(m);
    }
  }
}

function scvWin(cx, mode, sec, p, counters) {
  if (sec.fallbackToModeWinner !== undefined) {
    scvTypedBool(cx, sec.fallbackToModeWinner, `${p}.fallbackToModeWinner`);
    if (sec.winConditions === undefined) cx.err(36, `${p}.fallbackToModeWinner`, "'fallbackToModeWinner' needs 'winConditions'.");
  }
  const w = sec.winConditions;
  if (w === undefined) return;
  const wp = `${p}.winConditions`;
  if (mode === 'FreeForAll') { cx.err(36, wp, "'winConditions' are refused in Free For All; the winner there is personal score."); return; }
  const walk = (e, ep) => {
    if (!scvIsObj(e)) { cx.err(36, ep, 'Each entry is an object.'); return; }
    if (e.all !== undefined || e.any !== undefined) {
      const k = e.all !== undefined ? 'all' : 'any';
      if (Object.keys(e).length !== 1) cx.err(36, ep, `a group takes nothing next to '${k}'.`);
      if (!Array.isArray(e[k]) || !e[k].length) cx.err(36, `${ep}.${k}`, 'the list cannot be empty.');
      else e[k].forEach((x, i) => walk(x, `${ep}.${k}[${i}]`));
      return;
    }
    if (e.condition === undefined) { cx.err(36, ep, "needs 'condition', 'all' or 'any'."); return; }
    for (const k of Object.keys(e)) if (!SCV_WIN_KEYS.includes(k)) cx.err(36, `${ep}.${k}`, `'${k}' is not a key of a win condition.`);
    const spec = SCN_WIN_CONDITIONS[e.condition];
    if (!spec) { cx.err(36, `${ep}.condition`, `'${e.condition}' cannot decide a winner (teamScore, teamAlive, counter, outOfLives).`); return; }
    if (e.team !== undefined && e.team !== 'self' && e.team !== 'opponent') cx.err(36, `${ep}.team`, `${scvQ(e.team)}: team is "self" or "opponent"; team numbers are only for triggers.`);
    if (spec.needs === 'team' && e.team === undefined) cx.err(36, ep, `'${e.condition}' needs team: "self" or "opponent".`);
    if (e.condition === 'counter' && e.name === undefined) cx.err(36, ep, "a counter needs 'name'.");
    if (e.condition !== 'counter' && e.name !== undefined) cx.err(36, `${ep}.name`, "'name' is only for counter.");
    if (e.compare !== undefined && !SCN_COMPARES.includes(e.compare)) cx.err(36, `${ep}.compare`, `compare is one of ${SCN_COMPARES.join(' ')}.`);
    if (e.condition === 'outOfLives' && SCV_ORDERING.includes(e.compare)) cx.err(36, `${ep}.compare`, 'outOfLives is yes/no; compare with == or !=.');
    if (e.value === undefined) cx.err(36, ep, "needs 'value'.");
    else if (spec.type === 'int' && !scvIsInt(e.value)) cx.err(36, `${ep}.value`, 'expects a whole number.');
    else if (spec.type === 'bool' && typeof e.value !== 'boolean') cx.err(36, `${ep}.value`, 'expects true or false.');
    if (spec.survivalOnly && mode !== 'Survival') cx.err(36, ep, 'outOfLives is for Survival only.');
    if (e.condition === 'counter' && e.name !== undefined) {
      const per = counters.get(e.name);
      if (!per) cx.err(36, `${ep}.name`, `'${e.name}' is not a declared counter.`);
      else if (per === 'character') cx.err(36, `${ep}.name`, `'${e.name}' is a counter per character; a win condition reads one per team or per match.`);
      else if (per === 'team' && e.team === undefined) cx.err(36, ep, `'${e.name}' is a counter per team, so give team: "self" or "opponent".`);
      else if (per === 'match' && e.team !== undefined) cx.err(36, `${ep}.team`, `'${e.name}' is a counter per match; leave out team.`);
    }
  };
  walk(w, wp);
}

// -- §12 pitfalls, as warnings ----------------------------------------------

function scvPitfalls(cx, counters) {
  const { data } = cx;
  const sections = scvSections(data);
  const actions = [...scvActions(data)].filter((x) => scvIsObj(x.action));
  const names = new Set(actions.map((x) => x.action.action));
  const changesClock = names.has('setMatchTime') || names.has('addMatchTime');
  for (const m of sections) {
    const sec = data.modes[m];
    if (!scvIsObj(sec)) continue;
    const ws = sec.rules?.WeaponSource;
    const holsters = (Array.isArray(sec.scopes) ? sec.scopes : []).some((s) => scvIsObj(s?.holsters) && Object.keys(s.holsters).length);
    if (holsters && !(Array.isArray(ws) && ws.includes('Holsters'))) {
      cx.warn(`modes.${m}.rules`, `${m} hands out holsters, but WeaponSource does not include "Holsters", so the loadout never appears. Add "WeaponSource": ["Spawners", "Holsters"].`);
    }
    if (sec.overrideMatchEnd === true && !names.has('endMatch')) {
      cx.warn(`modes.${m}.overrideMatchEnd`, 'With overrideMatchEnd only endMatch ends the match, and no trigger runs it: the match runs until the operator ends it.');
    }
    if (sec.rules?.ScoreObjective === 0) cx.warn(`modes.${m}.rules.ScoreObjective`, 'ScoreObjective 0 ends the match on the first tick. To switch the score limit off, use 300000.');
    if (sec.rounds !== undefined && ['Permadeath', 'TeamPermadeath'].some((k) => sec.rules?.[k] && sec.rules[k] !== 'Off')) {
      cx.warn(`modes.${m}.rules`, 'For rounds, hold respawns with setRespawn, not with Permadeath or TeamPermadeath: those end the match at the first wipe-out.');
    }
    if (names.has('addScore') && SCN_TEAM_MODES.includes(m) && !names.has('addTeamScore') && sec.winConditions === undefined) {
      cx.warn(`modes.${m}`, 'addScore fills personal scores only, and the winner is read from team scores: without addTeamScore or winConditions every match is a draw.');
    }
    const w = sec.waves;
    if (scvIsObj(w)) {
      for (const e of [w.base, ...Object.values(scvIsObj(w.waves) ? w.waves : {})]) {
        if (scvIsObj(e) && e.waveType === 'headCount' && scvIsObj(e.distribution) && Object.keys(e.distribution).every((k) => k === 'Helicopter')) {
          cx.warn(`modes.${m}.waves`, 'A headCount wave with only Helicopter in its distribution never spawns it on a map with spawners, and loops. Use a distributed or botGroups wave.');
        }
      }
    }
  }
  if (sections.length && sections.every((m) => m === 'FreeForAll') && names.has('addTeamScore')) {
    cx.warn('triggers', 'addTeamScore always fails in Free For All, which has no team ledger.');
  }
  const triggers = Array.isArray(data.triggers) ? data.triggers : [];
  triggers.forEach((t, ti) => {
    if (!scvIsObj(t)) return;
    const p = `triggers[${ti}]`;
    const conds = Array.isArray(t.conditions) ? t.conditions.filter(scvIsObj) : [];
    const acts = Array.isArray(t.actions) ? t.actions.filter(scvIsObj).map((a) => a.action) : [];
    const limited = scvIsInt(t.maxRuns) && t.maxRuns > 0;
    if (t.onEvent === 'GameEnd' && acts.some((a) => ['endMatch', 'setMatchTime', 'addMatchTime', 'setMapObject', 'setRespawn', 'showMessage', 'showGameMessage', 'showCountdown', 'setBotParameters'].includes(a))) {
      cx.warn(p, 'GameEnd arrives in the lobby, about 4 s after the match, and these actions only act in the match. Use PlayStateChanged with previousPlayState LEVEL, or act before the match ends.');
    }
    if (t.onEvent === 'MatchTimeChanged' && !limited
      && conds.some((c) => (c.condition === 'timeElapsed' && ['>=', '>'].includes(c.compare)) || (c.condition === 'timeRemaining' && ['<=', '<'].includes(c.compare)))
      && !conds.some((c) => c.condition === 'counter')) {
      cx.warn(p, 'MatchTimeChanged fires every second: this crossing trigger runs on every second past the mark. Add "maxRuns": 1.');
    }
    if (changesClock && conds.some((c) => (c.condition === 'timeElapsed' || c.condition === 'timeRemaining') && (c.compare === undefined || c.compare === '=='))) {
      cx.warn(p, 'The file moves the clock, which can skip a second: use >= or <= on the clock, not ==.');
    }
    if (t.onEvent === 'PlayerRespawned' && acts.includes('revive')) cx.warn(p, 'Never revive on PlayerRespawned: every revive raises PlayerRespawned again, and the trigger never stops.');
    const loops = (t.onEvent === 'PlayerSpawned' && (acts.includes('spawnBot') || acts.includes('addBot')))
      || ((t.onEvent === 'PlayerDeath' || t.onEvent === 'NpcDeath') && acts.includes('kill'))
      || (t.onEvent === 'MatchTimeChanged' && (acts.includes('setMatchTime') || acts.includes('addMatchTime')));
    if (loops && !limited && !conds.length) cx.warn(p, 'This trigger causes its own event, so it repeats until something stops it. Give it maxRuns or a condition.');
    if (t.onEvent === 'MarkerRead' && !conds.some((c) => c.condition === 'marker')) {
      cx.warn(p, "MarkerRead also reads the map's own markers. Add a marker condition with an id the map does not use.");
    }
    if (t.onEvent === 'PlayStateChanged' && acts.includes('startMatch') && limited) {
      cx.warn(p, 'startMatch on PlayStateChanged with maxRuns restarts forever: run counts reset when the match leaves LEVEL.');
    }
    for (const a of (Array.isArray(t.actions) ? t.actions : []).filter(scvIsObj)) {
      if ((a.action === 'addScore' || a.action === 'addTeamScore') && scvIsInt(a.perCount) && a.perCount !== 0 && a.counter === undefined) {
        cx.warn(p, `${a.action} has perCount without counter: it passes import and fails on every run.`);
      }
      if (a.action === 'kill' && scvIsInt(a.team) && a.target === undefined) {
        cx.warn(p, 'kill on a team does not kill that team\'s NPCs; add a second kill with target "npcs" and the team.');
      }
    }
  });
  void counters;
}

/** A short plain summary for a list: modes, triggers, counters, tags. */
export function scenarioSummary(data) {
  if (!scvIsObj(data)) return null;
  return {
    id: typeof data.id === 'string' ? data.id : '',
    name: typeof data.name === 'string' ? data.name : '',
    title: typeof data.title === 'string' ? data.title : '',
    author: typeof data.author === 'string' ? data.author : '',
    description: typeof data.description === 'string' ? data.description : '',
    modes: scvSections(data).filter((m) => SCN_MODE_IDS.includes(m)),
    triggers: Array.isArray(data.triggers) ? data.triggers.length : 0,
    counters: scvIsObj(data.counters) ? Object.keys(data.counters).length : 0,
    tags: [...scenarioDeclaredTags(data)],
    themes: scvIsObj(data.themes) ? Object.keys(data.themes) : [],
    theme: typeof data.theme === 'string' ? data.theme : '',
  };
}
