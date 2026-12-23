// ---------------------------------------------------------------------------
// scenariobuilder.js — the scenario, step by step
// ---------------------------------------------------------------------------
// The studio's left column: a scenario built one step at a time, in plain
// words, with every setting the Manager's scenario guide documents reachable
// from some step. Each step shows what most scenarios change first and keeps
// the rest under "More settings"; Review lists everything again on one page,
// to read through and fine-tune. Nothing here holds a copy of the file: every
// control reads from and writes to the scenario the workspace holds, and the
// workspace's check runs after each change.
//
// The steps are registered with the workspace (scenarioui.js) as sections.
// The studio adds its own (Themes, Look, Try it) between Events and Review.
//
// Top-level names start `sb` / `SB_` (the bundle is one scope).
// ---------------------------------------------------------------------------

import {
  SCN_MODES, SCN_TEAM_MODES, scnRuleFor, SCN_HOLSTER_SLOTS, SCN_WEAPON_SETTINGS, SCN_WEAPON_NORMAL,
  SCN_ARENA_BOTS, SCN_SPAWNBOT_TYPES, SCN_BOT_COST, SCN_EVENTS, SCN_CONDITIONS, SCN_ACTIONS,
  SCN_MANAGERS, SCN_MANAGER_LATEST, SCN_PLAY_STATES, SCN_HOLSTER_WEAPONS,
} from './scenarioschema.js';
import { scenarioDeclaredTags } from './scenariocheck.js';
import { missingRequirements, modeAdvice } from './rules.js';
import {
  SW_MODE_TEXT, SW_MODE_NAME, SW_TEAM_NAME, swWeapon, SW_BOT, SW_HOLSTER, SW_STAT, SW_WEAPON_SETTING, SW_WEAPON_NOTE,
  SW_BOT_GROUP, SW_BOT_PARAM, swRule, swRulesFor, swRuleFamily, swClock, SW_WAVE_TYPE, SW_WAVE_KEY, SW_GROUP_KEY,
  SW_SCALER_COUNT, SW_SCALER_PARAM, SW_TEAM_SCALER_PARAM, SW_OPERATION, SW_STANDING, SW_EVENT_GROUPS,
  SW_EVENT, swRole, SW_COMPARE, SW_CONDITION, SW_ACTION_GROUPS, SW_ACTION, swParam, swSayTrigger, swSayCounter, swSayWin,
  SW_RECIPES, swModes, swRecipeFits, swAddRecipe, swCopyMode, swSlug, swRenameCounter, swRenameTag, swRemoveMode,
  swSayScope, swPathStep, swRuleHelp, swRuleIdle, swWeaponIdle, SW_RULE_WEAPON, SW_HOLSTER_RULE,
} from './scenariowords.js';

const sbIsObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sbArr = (v) => (Array.isArray(v) ? v : []);
const SB_SLOTS = Array.from({ length: 8 }, (_, i) => i + 1);

function sbEl(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null) continue;
    if (k === 'style' && typeof v === 'string') el.style.cssText = v;
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false && c !== '') el.append(c instanceof Node ? c : String(c));
  return el;
}

// -- controls --------------------------------------------------------------------------------

/** Buttons side by side, one of them on. `pick` returning false keeps the old one on. */
function sbSeg(options, value, pick, { small } = {}) {
  const box = sbEl('div', { className: 'sb-seg' + (small ? ' small' : '') });
  for (const [v, label, title] of options) {
    const b = sbEl('button', { type: 'button', className: String(v) === String(value) ? 'on' : '', title: title || '' }, label);
    b.onclick = () => {
      if (pick(v) === false) return;
      for (const x of box.children) x.classList.toggle('on', x === b);
    };
    box.append(b);
  }
  return box;
}
const sbYesNo = (value, pick, { no = 'Off', yes = 'On' } = {}) => sbSeg([[false, no], [true, yes]], value === true, (v) => pick(v === true || v === 'true'));

/** Several on at once. `set(list)` returning false refuses the change. */
function sbChips(options, selected, set) {
  const cur = new Set(sbArr(selected));
  const box = sbEl('div', { className: 'sb-chips' });
  for (const [v, label] of options) {
    const b = sbEl('button', { type: 'button', className: cur.has(v) ? 'on' : '' }, label);
    b.onclick = () => {
      const next = new Set(cur);
      if (next.has(v)) next.delete(v); else next.add(v);
      const list = options.map(([o]) => o).filter((o) => next.has(o));
      if (set(list) === false) return;
      cur.clear();
      for (const x of list) cur.add(x);
      b.classList.toggle('on', cur.has(v));
    };
    box.append(b);
  }
  return box;
}

/** A select; `options` are [value, label] pairs, plain values, or { group, items }. */
function sbSelect(options, value, set, { blank, title } = {}) {
  const s = sbEl('select', { title: title || '' });
  if (blank !== undefined) s.append(sbEl('option', { value: '' }, blank));
  // A third item, when there is one, is why the option cannot be picked yet: shown, and greyed out.
  const add = (host, o) => {
    const [v, l, off] = Array.isArray(o) ? o : [o, o];
    host.append(sbEl('option', { value: String(v), disabled: !!off }, off ? `${l} (${off})` : l));
  };
  for (const o of options) {
    if (o && o.group !== undefined) {
      if (!o.items.length) continue;
      const g = sbEl('optgroup', { label: o.group });
      for (const it of o.items) add(g, it);
      s.append(g);
    } else add(s, o);
  }
  const want = value === undefined || value === null ? '' : String(value);
  if (want && ![...s.options].some((x) => x.value === want)) s.append(sbEl('option', { value: want }, want));
  s.value = want;
  s.onchange = () => set(s.value);
  return s;
}

/**
 * A number box. `spec` is { min, max, int, unit, placeholder }. Out of range or
 * not whole when it must be: outlined, and not written.
 */
function sbNum(value, spec, set) {
  const { min, max, int = true, unit, placeholder, width } = spec || {};
  const i = sbEl('input', { type: 'number', value: value ?? '', min, max, step: int ? 1 : 'any', placeholder: placeholder ?? '' });
  if (width) i.style.width = width;
  if (min !== undefined || max !== undefined) i.title = `${min ?? '…'} to ${max ?? 'no limit'}`;
  i.oninput = () => {
    const s = i.value.trim();
    if (s === '') { i.classList.remove('bad'); set(undefined); return; }
    const n = Number(s);
    const ok = Number.isFinite(n) && (!int || Number.isInteger(n)) && (min === undefined || n >= min) && (max === undefined || n <= max);
    i.classList.toggle('bad', !ok);
    if (ok) set(n);
  };
  return unit ? sbEl('span', { className: 'sb-num' }, i, sbEl('i', {}, unit)) : i;
}
const sbRuleNum = (value, r, set, extra = {}) => sbNum(value, { min: r.min, max: r.max, int: r.type !== 'number', unit: r.unit === 's' ? 's' : r.unit === '%' ? '%' : '', ...extra }, set);

/** Minutes and seconds, written as seconds. */
function sbClock(value, r, set) {
  const v = Number(value) || 0;
  const m = sbEl('input', { type: 'number', min: 0, step: 1, value: Math.floor(v / 60), style: 'width:72px' });
  const s = sbEl('input', { type: 'number', min: 0, max: 59, step: 1, value: v % 60, style: 'width:56px' });
  const write = () => {
    const total = (Number(m.value) || 0) * 60 + (Number(s.value) || 0);
    const ok = Number.isInteger(total) && total >= r.min && total <= r.max && (Number(s.value) || 0) < 60;
    m.classList.toggle('bad', !ok);
    s.classList.toggle('bad', !ok);
    if (ok) set(total);
  };
  m.oninput = write;
  s.oninput = write;
  return sbEl('span', { className: 'sb-num', title: `${swClock(r.min)} to ${swClock(r.max)}` }, m, sbEl('i', {}, 'min'), s, sbEl('i', {}, 's'));
}

function sbText(value, { max, placeholder, area, width } = {}, set) {
  const i = sbEl(area ? 'textarea' : 'input', { type: area ? undefined : 'text', value: value ?? '', maxLength: max || 524288, placeholder: placeholder || '', rows: area ? 3 : undefined });
  if (width) i.style.width = width;
  i.oninput = () => set(i.value);
  return i;
}

/** A labelled row: the words on the left with what state it is in under them, the control on the right. */
function sbRow(label, control, { help, lobby, state, className = '', idle = '' } = {}) {
  if (idle) { help = idle; className += ' idle'; }
  return sbEl('div', { className: `sb-row ${className}` },
    sbEl('div', { className: 'sb-lab' }, sbEl('b', {}, label), lobby ? sbEl('small', { className: 'sb-lobby' }, `In the lobby: ${lobby}`) : '', help ? sbEl('small', {}, help) : '',
      state || ''),
    sbEl('div', { className: 'sb-ctl' }, control));
}

const sbBtn = (label, onclick, { kind = 'ghost', title } = {}) => sbEl('button', { type: 'button', className: `btn ${kind}`, title: title || '', onclick }, label);
const sbX = (onclick, title = 'Remove') => sbEl('button', { type: 'button', className: 'sb-x', title, onclick }, '×');

/** Put or delete: undefined, '' and NaN delete. */
function sbPut(obj, key, v) {
  if (v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v))) delete obj[key];
  else obj[key] = v;
}

// -- the builder ---------------------------------------------------------------------------------

/**
 * `deps`: { scn (the scenario workspace), toast, mapObjects() }.
 * Returns { steps } and registers them with the workspace.
 */
export function createScenarioBuilder(deps) {
  const { scn, toast } = deps;
  const bst = { mode: null, open: new WeakSet(), more: new Set(), dials: new Set(), all: false, confirm: null, scrollTo: null };

  // ---- shared pieces -------------------------------------------------------------------
  const labels = () => {
    const out = new Map();
    for (const o of deps.mapObjects()) {
      const l = o.props?.label;
      if (typeof l === 'string' && l) out.set(l, (out.get(l) || 0) + 1);
    }
    return [...out.keys()].sort();
  };
  const present = () => new Set(deps.mapObjects().map((o) => o.type));
  const modesOf = (api) => swModes(api.doc);
  function curMode(api) {
    const l = modesOf(api);
    if (!l.includes(bst.mode)) bst.mode = l[0] || null;
    return bst.mode;
  }
  const secOf = (api, mode) => { const d = api.doc; d.modes = sbIsObj(d.modes) ? d.modes : {}; d.modes[mode] = sbIsObj(d.modes[mode]) ? d.modes[mode] : {}; return d.modes[mode]; };
  const counters = (api) => (sbIsObj(api.doc.counters) ? api.doc.counters : {});
  const tags = (api) => [...scenarioDeclaredTags(api.doc)].filter((t) => !/^player\d+$/.test(t));

  function head(body, title, lead) {
    body.append(sbEl('h3', { className: 'sb-title' }, title));
    if (lead) body.append(sbEl('p', { className: 'sb-lead' }, lead));
  }
  function more(key, label, fill, { open } = {}) {
    const d = sbEl('details', { className: 'sb-more' });
    d.open = open ?? bst.more.has(key);
    d.ontoggle = () => { if (d.open) bst.more.add(key); else bst.more.delete(key); };
    d.append(sbEl('summary', {}, label));
    fill(d);
    return d;
  }
  const note = (text, kind = '') => sbEl('p', { className: `sb-note ${kind}` }, text);

  /** The modes a per-mode step is set up for, with a way to switch and to copy. */
  function modeBar(body, api) {
    const list = modesOf(api);
    if (!list.length) {
      body.append(note('This scenario is for any mode, so there is nothing to set here: a scenario with no modes only adds its events and its look. Choose the modes it is for to set them.'),
        sbBtn('Choose the modes', () => api.go('modes'), { kind: '' }));
      return null;
    }
    const mode = curMode(api);
    if (list.length === 1) {
      body.append(sbEl('div', { className: 'sb-modebar' }, sbEl('span', {}, 'For'), sbEl('b', {}, SW_MODE_NAME[mode])));
      return mode;
    }
    const bar = sbEl('div', { className: 'sb-modebar' }, sbEl('span', {}, 'Setting up'),
      sbSeg(list.map((m) => [m, SW_MODE_NAME[m]]), mode, (m) => { bst.mode = m; api.rerender(); return false; }));
    const others = list.filter((m) => m !== mode);
    if (bst.confirm?.kind === 'copy' && others.includes(bst.confirm.to)) {
      const to = bst.confirm.to;
      bar.append(sbEl('span', { className: 'sb-confirm' }, `Replace everything ${SW_MODE_NAME[to]} has with ${SW_MODE_NAME[mode]}'s settings?`,
        sbBtn('Copy', () => { swCopyMode(api.doc, mode, to); bst.confirm = null; api.commit({ rerender: true }); toast(`${SW_MODE_NAME[to]} now has ${SW_MODE_NAME[mode]}'s settings, where it takes them.`); }, { kind: '' }),
        sbBtn('Cancel', () => { bst.confirm = null; api.rerender(); })));
    } else {
      bar.append(sbSelect(others.map((m) => [m, `Copy all of these settings to ${SW_MODE_NAME[m]}…`]), '', (v) => { if (v) { bst.confirm = { kind: 'copy', to: v }; api.rerender(); } }, { blank: 'Copy to another mode…' }));
    }
    body.append(bar);
    return mode;
  }

  // ---- a rule -----------------------------------------------------------------------------
  function tidyLocks(s) {
    if (!Array.isArray(s.locked)) return;
    s.locked = s.locked.filter((k) => sbIsObj(s.rules) && k in s.rules);
    if (!s.locked.length) delete s.locked;
  }

  /** Rules whose value decides whether others do anything: a change redraws the step. */
  const SB_DRIVERS = new Set(['WeaponSource', 'Permadeath', 'TeamPermadeath', 'LifeMode', 'EnableAllowedWeapons', 'AllowedWeapons', ...Object.values(SW_HOLSTER_RULE)]);

  /** One rule (or a rule and the ones it carries), with its default, reset and host lock. */
  function ruleRow(api, mode, id, { compact = false, idle = '' } = {}) {
    const w = swRule(id);
    const r = scnRuleFor(mode, id);
    if (!r) return '';
    const fam = swRuleFamily(id).filter((k) => scnRuleFor(mode, k));
    const S = () => (sbIsObj(api.doc.modes?.[mode]) ? api.doc.modes[mode] : {});
    const rules = () => (sbIsObj(S().rules) ? S().rules : {});
    const isSet = () => fam.some((k) => k in rules());
    const get = (k) => (k in rules() ? rules()[k] : scnRuleFor(mode, k).def);
    const put = (k, v) => {
      const s = secOf(api, mode);
      if (v === undefined) { if (sbIsObj(s.rules)) delete s.rules[k]; } else { s.rules = sbIsObj(s.rules) ? s.rules : {}; s.rules[k] = v; }
      if (sbIsObj(s.rules) && !Object.keys(s.rules).length) delete s.rules;
      tidyLocks(s);
    };
    const state = sbEl('div', { className: 'sb-state' });
    let row = null;
    const drives = fam.some((k) => SB_DRIVERS.has(k));
    const redraw = () => { if (drives) { api.commit({ rerender: true }); return; } api.commit(); const n = ruleRow(api, mode, id, { compact, idle }); row.replaceWith(n); };
    const typed = () => { if (drives) { api.commit({ rerender: true }); return; } api.commit(); paint(); };
    // Typing a number never redraws: the box would lose the keystroke after.
    const quiet = () => { api.commit(); paint(); };
    function paint() {
      row.classList.toggle('set', isSet());
      state.replaceChildren();
      if (!isSet()) { state.append(sbEl('span', { className: 'sb-def' }, 'Game default')); return; }
      const locked = fam.some((k) => sbArr(S().locked).includes(k));
      state.append(
        sbEl('button', { type: 'button', className: 'sb-lock' + (locked ? ' on' : ''),
          title: locked ? 'Fixed: the person running the match cannot change it in the lobby. Click to let them.'
            : 'The person running the match can still change it in the lobby. Click to fix it.',
          onclick: () => {
            const s = secOf(api, mode);
            let l = sbArr(s.locked).filter((k) => !fam.includes(k));
            if (!locked) l = [...l, ...fam.filter((k) => sbIsObj(s.rules) && k in s.rules)];
            if (l.length) s.locked = l; else delete s.locked;
            api.commit();
            paint();
          } }, locked ? 'Fixed' : 'Host can change'),
        sbEl('button', { type: 'button', className: 'sb-reset', title: 'Back to the game\'s default', onclick: () => { for (const k of fam) put(k, undefined); redraw(); } }, '↺'));
    }
    let help = compact ? '' : swRuleHelp(id, mode, S());
    if (!compact && ['ScoreObjective', 'FlagObjective', 'DominationObjective'].includes(id) && S().rounds && !(id in rules())) {
      help = 'Rounds are on, so this is raised to its highest unless you set it here. Reaching it still ends the match.';
    }
    row = sbRow(w.label, ruleControl(api, mode, id, { get, put, typed, redraw, quiet }), { help, idle, lobby: compact ? '' : w.lobby !== w.label ? w.lobby : '', state, className: compact ? 'compact' : '' });
    paint();
    return row;
  }

  function ruleControl(api, mode, id, { get, put, typed, redraw, quiet }) {
    const r = scnRuleFor(mode, id);
    const w = swRule(id);
    if (w.clock) return sbClock(get(id), r, (v) => { put(id, v); typed(); });
    if (id === 'LifeMode') {
      const v = get('LifeMode');
      const box = sbEl('div', { className: 'sb-stack' }, sbSeg(Object.entries(w.options), v, (x) => { put('LifeMode', x); redraw(); }));
      const n = v === 'IndividualLives' ? 'PlayerMaxLives' : v === 'TeamLives' ? 'TeamMaxLives' : null;
      if (n) box.append(sbEl('label', { className: 'sb-inline' }, swRule(n).label, sbRuleNum(get(n), scnRuleFor(mode, n), (x) => { put(n, x); quiet(); })));
      return box;
    }
    if (id === 'EnableAllowedWeapons') {
      const on = get('EnableAllowedWeapons') === true;
      const box = sbEl('div', { className: 'sb-stack' }, sbSeg([[false, 'Every weapon'], [true, 'Only these']], on, (x) => {
        put('EnableAllowedWeapons', x === true || x === 'true');
        if (x === true || x === 'true') put('AllowedWeapons', get('AllowedWeapons'));
        redraw();
      }));
      if (on) {
        const ar = scnRuleFor(mode, 'AllowedWeapons');
        box.append(sbChips(ar.options.map((o) => [o, swWeapon(o)]), get('AllowedWeapons'), (list) => { put('AllowedWeapons', list); typed(); }));
      }
      return box;
    }
    if (id === 'EnableWeaponRespawnTimePerWeaponType') {
      const each = get('EnableWeaponRespawnTimePerWeaponType') === true;
      const box = sbEl('div', { className: 'sb-stack' }, sbSeg([[false, 'The same for every weapon'], [true, 'A time for each weapon']], each, (x) => {
        put('EnableWeaponRespawnTimePerWeaponType', x === true || x === 'true');
        redraw();
      }));
      if (!each) box.append(sbRuleNum(get('WeaponRespawnTime'), scnRuleFor(mode, 'WeaponRespawnTime'), (x) => { put('WeaponRespawnTime', x); typed(); }));
      else {
        const grid = sbEl('div', { className: 'sb-grid' });
        for (const k of swRuleFamily(id).filter((x) => /^WeaponRespawnTime[A-Z]/.test(x))) {
          grid.append(sbEl('label', { className: 'sb-inline' }, swRule(k).label, sbRuleNum(get(k), scnRuleFor(mode, k), (x) => { put(k, x); typed(); })));
        }
        box.append(grid);
      }
      return box;
    }
    if (r.type === 'bool') return sbYesNo(get(id), (x) => { put(id, x); typed(); });
    if (r.type === 'enum') return sbSeg(r.options.map((o) => [o, w.options?.[o] || o]), get(id), (x) => { put(id, x); typed(); });
    if (r.type === 'flags') {
      return sbChips(r.options.map((o) => [o, w.options?.[o] || swWeapon(o)]), get(id), (list) => {
        if (id === 'WeaponSource' && !list.length) { toast('Weapons have to come from somewhere: keep spawners, holsters or both.', true); return false; }
        put(id, list);
        typed();
        return true;
      });
    }
    return sbRuleNum(get(id), r, (x) => { put(id, x); typed(); });
  }

  /** The rules a step shows, split into the first ones and "More settings". */
  function ruleList(body, api, mode, step, { lead } = {}) {
    const ids = swRulesFor(step, mode);
    const sec = api.doc.modes?.[mode];
    const why = new Map(ids.map((id) => [id, swRuleIdle(mode, id, sec)]));
    const main = ids.filter((id) => !swRule(id).more && !why.get(id));
    const rest = ids.filter((id) => swRule(id).more && !why.get(id));
    const idle = ids.filter((id) => why.get(id));
    if (lead) body.append(note(lead));
    for (const id of main) body.append(ruleRow(api, mode, id));
    if (rest.length) body.append(more(`${step}-rules`, `More settings (${rest.length})`, (d) => { for (const id of rest) d.append(ruleRow(api, mode, id)); }));
    if (idle.length) {
      const rules = sbIsObj(sec?.rules) ? sec.rules : {};
      const set = idle.filter((id) => swRuleFamily(id).some((k) => k in rules)).length;
      body.append(more(`${step}-idle`, `Doing nothing right now (${idle.length}${set ? `, ${set} you set` : ''})`, (d) => {
        d.append(note('These would make no difference with the other settings as they are. The reason is under each one.', 'small'));
        for (const id of idle) d.append(ruleRow(api, mode, id, { idle: why.get(id) }));
      }, { open: set > 0 || bst.more.has(`${step}-idle`) }));
    }
  }
  const LOCK_NOTE = 'A setting you change is how the match starts. Its button then says "Host can change": whoever runs the match can still change it in the lobby. Click it to make it "Fixed".';

  // ---- step: about ------------------------------------------------------------------------
  function stepAbout(body, api) {
    const d = api.doc;
    head(body, 'About this scenario', 'The name is what the Manager\'s library lists. Everything here can be changed later.');
    body.append(sbRow('Name', sbText(d.name, { max: 200, placeholder: 'My scenario' }, (v) => {
      const auto = !d.id || d.id === swSlug(d.name);
      sbPut(d, 'name', v.trim() ? v : undefined);
      if (auto) sbPut(d, 'id', swSlug(v));
      api.commit();
    })));
    body.append(sbRow('Description', sbText(d.description, { area: true, placeholder: 'What happens in it, for whoever picks it' }, (v) => { sbPut(d, 'description', v || undefined); api.commit(); }),
      { help: 'The game shows none of it; mod.io shows it under the scenario.' }));
    body.append(sbRow('Your name', sbText(d.author, { max: 200 }, (v) => { sbPut(d, 'author', v || undefined); api.commit(); })));
    body.append(sbRow('Title on the score table', sbText(d.title, { max: 32, placeholder: 'the mode\'s own name' }, (v) => { sbPut(d, 'title', v || undefined); api.commit(); }),
      { help: 'What players see in place of the mode\'s name on the score table and the results. Up to 32 characters.' }));
    body.append(more('about', 'More settings', (m) => {
      m.append(sbRow('File id', sbText(d.id, { max: 64, placeholder: swSlug(d.name) }, (v) => { sbPut(d, 'id', v.trim() || undefined); api.commit(); }),
        { help: 'How the Manager tells scenarios apart. Made from the name until you change it here.' }));
      m.append(sbRow('Which Manager it is for', sbSelect(Object.entries(SCN_MANAGERS).map(([v, x]) => [v, x.label]), String(api.manager), (v) => api.setManager(v)),
        { help: 'The earlier Manager refuses themes, damage box sounds, "can happen in the lobby" and the newer events.' }));
    }));
  }

  // ---- step: modes ------------------------------------------------------------------------
  function stepModes(body, api) {
    const d = api.doc;
    head(body, 'Game modes', 'Which modes is it for? Each one gets its own settings in the next steps. Leave them all off for a scenario that only adds events and a look, in any mode.');
    const have = present();
    const list = sbEl('div', { className: 'sb-cards' });
    for (const m of SCN_MODES) {
      const on = modesOf(api).includes(m.id);
      const missing = missingRequirements(m.id, have);
      const advice = modeAdvice(m.id, have);
      const fit = missing.length ? sbEl('small', { className: 'bad' }, `This map needs ${missing.join(' and ')}.`)
        : advice.length ? sbEl('small', { className: 'warn' }, advice[0]) : sbEl('small', { className: 'ok' }, 'This map has what it needs.');
      const card = sbEl('button', { type: 'button', className: 'sb-card' + (on ? ' on' : '') },
        sbEl('span', { className: 'sb-tick' }, on ? '✓' : ''), sbEl('b', {}, m.name), sbEl('span', {}, SW_MODE_TEXT[m.id]), fit);
      card.onclick = () => {
        if (!on) { secOf(api, m.id); bst.mode = m.id; api.commit({ rerender: true }); return; }
        const sec = d.modes?.[m.id];
        const busy = sbIsObj(sec) && Object.keys(sec).length;
        if (busy && !(bst.confirm?.kind === 'mode' && bst.confirm.mode === m.id)) { bst.confirm = { kind: 'mode', mode: m.id }; api.rerender(); return; }
        bst.confirm = null;
        swRemoveMode(d, m.id);
        api.commit({ rerender: true });
      };
      list.append(card);
    }
    body.append(list);
    if (bst.confirm?.kind === 'mode') {
      const m = bst.confirm.mode;
      body.append(sbEl('div', { className: 'sb-confirm' }, `${SW_MODE_NAME[m]} has settings of its own. Take it out and lose them?`,
        sbBtn('Take it out', () => { bst.confirm = null; swRemoveMode(d, m); api.commit({ rerender: true }); }, { kind: '' }),
        sbBtn('Keep it', () => { bst.confirm = null; api.rerender(); })));
    }
    if (modesOf(api).length > 1) body.append(note('With several modes, the next steps set each one up in turn; a button at the top of each step copies one mode\'s settings to another.'));
  }

  // ---- step: the match --------------------------------------------------------------------
  function stepMatch(body, api) {
    head(body, 'The match', 'How long it lasts, what it takes to win, and what happens when someone dies.');
    const mode = modeBar(body, api);
    if (!mode) return;
    body.append(note(LOCK_NOTE, 'small'));
    ruleList(body, api, mode, 'match');
  }

  // ---- step: weapons ------------------------------------------------------------------------
  function blockOf(api, key, mode) {
    return sbArr(api.doc[key]).find((b) => sbIsObj(b) && sbArr(b.modes).includes(mode)) || null;
  }
  function ensureBlock(api, key, mode) {
    let b = blockOf(api, key, mode);
    if (!b) {
      api.doc[key] = sbArr(api.doc[key]);
      b = { modes: [mode], settings: {} };
      api.doc[key].push(b);
    }
    b.settings = sbIsObj(b.settings) ? b.settings : {};
    return b;
  }
  function tidyBlocks(api, key) {
    const list = sbArr(api.doc[key]).filter((b) => sbIsObj(b) && sbArr(b.modes).length && sbIsObj(b.settings) && Object.keys(b.settings).length);
    if (list.length) api.doc[key] = list; else delete api.doc[key];
  }
  /** A block shared with other modes: say so, and offer to give this mode its own copy. */
  function sharedNote(body, api, key, mode) {
    const b = blockOf(api, key, mode);
    if (!b || b.modes.length < 2) return;
    body.append(sbEl('div', { className: 'sb-note' }, `These apply to ${b.modes.map((m) => SW_MODE_NAME[m]).join(' and ')} together. `,
      sbBtn(`Give ${SW_MODE_NAME[mode]} its own`, () => {
        b.modes = b.modes.filter((m) => m !== mode);
        api.doc[key].push({ modes: [mode], settings: JSON.parse(JSON.stringify(b.settings || {})) });
        api.commit({ rerender: true });
      })));
  }

  function stepWeapons(body, api) {
    head(body, 'Weapons', 'Where weapons come from, which ones there are, and how each one works.');
    const mode = modeBar(body, api);
    if (!mode) return;
    ruleList(body, api, mode, 'weapons');
    body.append(sbEl('h4', {}, 'How each weapon works'),
      note('These change the weapons players carry in this mode; bots keep their own. A box left empty keeps the normal value, shown in grey. "Weapon damage" (The match) and a team\'s Damage still multiply the damage.'));
    sharedNote(body, api, 'weapons', mode);
    const sec = api.doc.modes?.[mode];
    const unreachable = [];
    for (const [wp, takes] of Object.entries(SCN_WEAPON_SETTINGS)) {
      const cur = () => blockOf(api, 'weapons', mode)?.settings?.[wp] || {};
      const count = Object.keys(cur()).length;
      const gone = swWeaponIdle(mode, wp, sec);
      const block = more(`weapon-${wp}`, `${swWeapon(wp)}${count ? ` · ${count} changed` : ''}`, (d) => {
        if (gone) d.append(note(gone, 'warn'));
        for (const [k, spec] of Object.entries(takes)) {
          const words = SW_WEAPON_SETTING[k] || { label: k };
          const normal = SCN_WEAPON_NORMAL[wp]?.[k];
          const write = (v) => {
            const b = ensureBlock(api, 'weapons', mode);
            const next = { ...(b.settings[wp] || {}) };
            sbPut(next, k, v);
            if (Object.keys(next).length) b.settings[wp] = next; else delete b.settings[wp];
            tidyBlocks(api, 'weapons');
            api.commit();
          };
          const ctl = spec.type === 'bool' ? sbYesNo(cur()[k], (v) => write(v ? true : undefined), { no: 'No', yes: 'Yes' })
            : sbNum(cur()[k], { min: spec.min, max: spec.max, int: spec.type === 'int', unit: words.unit, placeholder: normal === undefined ? '' : String(normal) }, write);
          const n = SW_WEAPON_NOTE[`${wp}.${k}`];
          d.append(sbRow(words.label, ctl, { help: [n || words.help, normal !== undefined && spec.type !== 'bool' ? `Normally ${normal}${words.unit ? ` ${words.unit}` : ''}.` : ''].filter(Boolean).join(' ') }));
        }
      });
      if (gone) unreachable.push([wp, block, count]); else body.append(block);
    }
    if (unreachable.length) {
      const set = unreachable.filter(([, , c]) => c).length;
      body.append(more(`weapons-idle-${mode}`, `Weapons nobody can get in this mode (${unreachable.length}${set ? `, ${set} changed` : ''})`, (d) => {
        d.append(note('The rules above keep these out of players\' hands, so their settings would do nothing.', 'small'));
        for (const [, block] of unreachable) d.append(block);
      }, { open: set > 0 || bst.more.has(`weapons-idle-${mode}`) }));
    }
  }

  // ---- step: teams and players --------------------------------------------------------------
  const scopesOf = (api, mode) => sbArr(api.doc.modes?.[mode]?.scopes);
  const findScope = (api, mode, type, id) => scopesOf(api, mode).find((s) => sbIsObj(s) && s.scopeType === type && s.id === id) || null;
  function ensureScope(api, mode, type, id) {
    const sec = secOf(api, mode);
    sec.scopes = sbArr(sec.scopes);
    let s = sec.scopes.find((x) => sbIsObj(x) && x.scopeType === type && x.id === id);
    if (!s) { s = { scopeType: type, id }; sec.scopes.push(s); }
    return s;
  }
  function tidyScopes(api, mode) {
    const sec = api.doc.modes?.[mode];
    if (!sbIsObj(sec) || !Array.isArray(sec.scopes)) return;
    for (const s of sec.scopes) {
      if (!sbIsObj(s)) continue;
      if (sbIsObj(s.stats) && !Object.keys(s.stats).length) delete s.stats;
      if (sbIsObj(s.holsters) && !Object.keys(s.holsters).length) delete s.holsters;
      if (Array.isArray(s.scaler) && !s.scaler.length) delete s.scaler;
    }
    sec.scopes = sec.scopes.filter((s) => !(sbIsObj(s) && s.scopeType === 'team' && Object.keys(s).length <= 2));
    if (!sec.scopes.length) delete sec.scopes;
  }

  /** Health, damage, ammo and starting weapons for a scope. `S(create)` finds (or makes) it. */
  function scopeStats(box, api, mode, S) {
    const stats = () => S(false)?.stats || {};
    const write = (k, v) => { const s = S(true); s.stats = sbIsObj(s.stats) ? s.stats : {}; sbPut(s.stats, k, v); tidyScopes(api, mode); api.commit(); };
    box.append(sbRow(SW_STAT.healthMultiplier.label, sbNum(stats().healthMultiplier, { min: 0.01, int: false, unit: '×', placeholder: '1' }, (v) => write('healthMultiplier', v)), { help: SW_STAT.healthMultiplier.help }));
    box.append(sbRow(SW_STAT.damageMultiplier.label, sbNum(stats().damageMultiplier, { min: 0.01, int: false, unit: '×', placeholder: '1' }, (v) => write('damageMultiplier', v)), { help: SW_STAT.damageMultiplier.help }));
    box.append(sbRow(SW_STAT.infiniteAmmo.label, sbYesNo(stats().infiniteAmmo, (v) => write('infiniteAmmo', v ? true : undefined), { no: 'No', yes: 'Yes' })));
    const hol = () => S(false)?.holsters || {};
    const sec = api.doc.modes?.[mode];
    const ruleVal = (k) => (sbIsObj(sec?.rules) && k in sec.rules ? sec.rules[k] : scnRuleFor(mode, k)?.def);
    const holstersOn = sbArr(ruleVal('WeaponSource')).includes('Holsters');
    const chosen = Object.keys(hol()).length;
    if (!holstersOn && !chosen) return;
    const grid = sbEl('div', { className: 'sb-holsters' });
    const refused = [];
    for (const slot of ['backLeft', 'backRight', 'chestLeft', 'chestRight', 'waistLeft', 'waistRight']) {
      const allows = sbArr(ruleVal(SW_HOLSTER_RULE[slot]));
      const ok = (w) => w === 'None' || allows.includes(SW_RULE_WEAPON[w] || w);
      if (hol()[slot] && !ok(hol()[slot])) refused.push(`${swWeapon(hol()[slot]).toLowerCase()} on the ${SW_HOLSTER[slot].toLowerCase()}`);
      grid.append(sbEl('label', { className: 'sb-inline' }, SW_HOLSTER[slot], sbSelect([...SCN_HOLSTER_SLOTS[slot], 'None'].map((w) => [w, ok(w) ? swWeapon(w) : `${swWeapon(w)} (this holster does not allow it)`]), hol()[slot], (v) => {
        const s = S(true);
        s.holsters = sbIsObj(s.holsters) ? s.holsters : {};
        sbPut(s.holsters, slot, v || undefined);
        tidyScopes(api, mode);
        api.commit({ rerender: true });
      }, { blank: 'As the lobby has it' })));
    }
    box.append(sbRow('Starting weapons', grid, {
      help: refused.length ? `The holster rules (Weapons → More settings) do not allow the ${refused.join(' or the ')}, so the game swaps ${refused.length === 1 ? 'it' : 'them'} for the first weapon the holster allows.` : 'What they carry in each holster when the match starts.',
      idle: holstersOn ? '' : 'Not used: weapons come only from spawners in this mode (the Weapons step).',
    }));
  }

  /** "Grows with the number of players": a team's scaler. */
  /** The values a scaler rule may pick: one rule per counted thing and value, and `can` filters what exists to scale. */
  const scalerParams = (list, i, params, can = () => true) => Object.entries(params)
    .filter(([k]) => k === list[i]?.parameter || (can(k) && !list.some((r, j) => j !== i && r?.count === list[i]?.count && r?.parameter === k)));
  const repair = (list, i, params, can = () => true) => {
    const r = list[i];
    if (!list.some((x, j) => j !== i && x?.count === r.count && x?.parameter === r.parameter)) return;
    const k = Object.keys(params).find((p) => can(p) && !list.some((x, j) => j !== i && x?.count === r.count && x?.parameter === p));
    if (k) r.parameter = k;
  };
  const freeScaler = (list, counts, params, can = () => true) => {
    for (const c of counts) for (const k of Object.keys(params)) if (can(k) && !list.some((r) => r?.count === c && r?.parameter === k)) return [c, k];
    return null;
  };

  function scalerEditor(box, api, mode, S, { counts, params }) {
    const list = () => sbArr(S(false)?.scaler);
    const write = (fn) => { const s = S(true); s.scaler = sbArr(s.scaler); fn(s.scaler); tidyScopes(api, mode); api.commit({ rerender: true }); };
    list().forEach((rule, i) => {
      if (!sbIsObj(rule)) return;
      const set = (k, v) => { const s = S(true); sbPut(s.scaler[i], k, v); tidyScopes(api, mode); api.commit(); };
      const random = Array.isArray(rule.range);
      box.append(sbEl('div', { className: 'sb-sentence' },
        'For each', sbSelect(counts.map((c) => [c, SW_SCALER_COUNT[c]]), rule.count, (v) => { const s0 = S(true); s0.scaler[i].count = v; repair(s0.scaler, i, params); tidyScopes(api, mode); api.commit({ rerender: true }); }),
        sbSelect(scalerParams(list(), i, params), rule.parameter, (v) => { set('parameter', v); api.rerender(); }),
        sbSelect(Object.entries(SW_OPERATION), rule.operation, (v) => set('operation', v)),
        sbSeg([['value', 'exactly'], ['range', 'a random']], random ? 'range' : 'value', (v) => {
          write((l) => { if (v === 'range') { l[i].range = [l[i].value ?? 1, l[i].value ?? 1]; delete l[i].value; } else { l[i].value = Array.isArray(l[i].range) ? l[i].range[0] : 1; delete l[i].range; } });
        }, { small: true }),
        random ? sbEl('span', {}, sbNum(rule.range[0], { int: false, width: '64px' }, (v) => { if (v !== undefined) { const s = S(true); s.scaler[i].range[0] = v; api.commit(); } }), ' to ',
          sbNum(rule.range[1], { int: false, width: '64px' }, (v) => { if (v !== undefined) { const s = S(true); s.scaler[i].range[1] = v; api.commit(); } }))
          : sbNum(rule.value, { int: false, width: '72px' }, (v) => set('value', v)),
        ', never below', sbNum(rule.min, { int: false, width: '64px', placeholder: '—' }, (v) => set('min', v)),
        'or above', sbNum(rule.max, { int: false, width: '64px', placeholder: '—' }, (v) => set('max', v)),
        sbX(() => write((l) => l.splice(i, 1)))));
    });
    const next = freeScaler(list(), counts, params);
    if (next) box.append(sbBtn('+ Grow with the number of players', () => write((l) => l.push({ count: next[0], parameter: next[1], operation: 'additive', value: 0.5 }))));
  }

  function stepPlayers(body, api) {
    head(body, 'Teams and players', 'How tough each team is and what it starts with, and the roles the person running the match can hand out.');
    const mode = modeBar(body, api);
    if (!mode) return;
    const teamMode = SCN_TEAM_MODES.includes(mode);
    // Holsters set but not turned on.
    const usesHolsters = scopesOf(api, mode).some((s) => sbIsObj(s?.holsters) && Object.keys(s.holsters).length);
    const src = api.doc.modes?.[mode]?.rules?.WeaponSource;
    const holstersOn = (Array.isArray(src) ? src : scnRuleFor(mode, 'WeaponSource').def).includes('Holsters');
    const turnOn = (label) => sbBtn(label, () => { const s = secOf(api, mode); s.rules = sbIsObj(s.rules) ? s.rules : {}; s.rules.WeaponSource = ['Spawners', 'Holsters']; api.commit({ rerender: true }); }, { kind: '' });
    if (usesHolsters && !holstersOn) {
      body.append(sbEl('div', { className: 'sb-note warn' }, 'Starting weapons are set, but weapons come only from spawners, so nobody gets them. ', turnOn('Turn holsters on')));
    } else if (!holstersOn) {
      body.append(sbEl('div', { className: 'sb-note' }, 'Weapons come only from spawners in this mode, so there are no starting weapons to choose. ', turnOn('Give players starting weapons')));
    }

    // Teams.
    body.append(sbEl('h4', {}, mode === 'Survival' ? 'The players' : 'Teams'));
    if (mode === 'FreeForAll') body.append(note('In Free For All everyone plays for themselves, so there are no teams to set: use roles or player slots below.'));
    else {
      for (const t of (mode === 'Survival' ? [1] : [1, 2])) {
        const S = (create) => (create ? ensureScope(api, mode, 'team', t) : findScope(api, mode, 'team', t));
        const card = sbEl('div', { className: 'sb-item' }, sbEl('div', { className: 'sb-item-head' }, sbEl('b', { className: `team${t}` }, mode === 'Survival' ? 'Every player' : SW_TEAM_NAME[t])));
        card.append(sbRow('Team name', sbText(S(false)?.name, { max: 32, placeholder: mode === 'Survival' ? 'the game\'s own' : (t === 1 ? 'Blue' : 'Orange') }, (v) => { const s = S(true); sbPut(s, 'name', v || undefined); tidyScopes(api, mode); api.commit(); }),
          { help: 'Shown in the lobby headers and the Manager\'s lists. Up to 32 characters.' }));
        scopeStats(card, api, mode, S);
        card.append(more(`scaler-${mode}-${t}`, `Grow with the number of players${sbArr(S(false)?.scaler).length ? ` · ${S(false).scaler.length}` : ''}`, (d) => {
          d.append(note('Counted once, at the start of the match. One step for each counted player after the first.'));
          scalerEditor(d, api, mode, S, { counts: mode === 'Survival' ? ['allPlayers', 'sameTeam'] : ['allPlayers', 'sameTeam', 'opposingTeam'], params: SW_TEAM_SCALER_PARAM });
        }));
        body.append(card);
      }
    }

    // Roles.
    body.append(sbEl('h4', {}, 'Roles'),
      note('A role, such as Medic or VIP, is handed out by whoever runs the match, on each headset\'s card in the Manager. Your events can then treat its holders differently.'));
    const roles = scopesOf(api, mode).filter((s) => s?.scopeType === 'scenarioTag');
    for (const s of roles) {
      const S = () => s;
      const card = sbEl('div', { className: 'sb-item' }, sbEl('div', { className: 'sb-item-head' }, sbEl('b', {}, s.label || s.id),
        sbX(() => { const sec = secOf(api, mode); sec.scopes = sec.scopes.filter((x) => x !== s); tidyScopes(api, mode); api.commit({ rerender: true }); }, 'Remove this role')));
      card.append(sbRow('Name on the button', sbText(s.label, { max: 32 }, (v) => { sbPut(s, 'label', v || undefined); api.commit(); }),
        { help: 'What the role\'s button reads on each headset\'s card in the Manager.' }));
      card.append(sbRow('How many can hold it', sbNum(s.maxPlayers, { min: 1, placeholder: 'no limit', unit: teamMode && !s.team ? 'a team' : '' }, (v) => { sbPut(s, 'maxPlayers', v); api.commit(); })));
      if (teamMode) {
        card.append(sbRow('Which team', sbSeg([['', 'Each team has its own'], [1, 'Blue only'], [2, 'Orange only']], s.team ?? '', (v) => { sbPut(s, 'team', v === '' ? undefined : Number(v)); api.commit(); })));
      }
      card.append(sbRow('The match can\'t start without one', sbYesNo(s.required, (v) => { sbPut(s, 'required', v ? true : undefined); api.commit(); }, { no: 'No', yes: 'Yes' })));
      scopeStats(card, api, mode, S);
      card.append(more(`role-${mode}-${s.id}`, 'More settings', (d) => {
        d.append(sbRow('Role id', sbText(s.id, { max: 48 }, (v) => {
          const nv = v.trim();
          if (!/^[A-Za-z0-9_-]+$/.test(nv) || /^player\d+$/i.test(nv)) return;
          swRenameTag(api.doc, s.id, nv);
          api.commit();
        }), { help: 'How events name it. Letters, digits, - and _. Changing it changes the events that use it.' }));
      }));
      body.append(card);
    }
    const nameBox = sbEl('input', { type: 'text', placeholder: 'Medic, VIP, King…', maxLength: 32, style: 'width:200px' });
    const add = () => {
      const label = nameBox.value.trim();
      if (!label) { nameBox.focus(); return; }
      const taken = new Set(scopesOf(api, mode).filter((x) => x?.scopeType === 'scenarioTag').map((x) => x.id));
      let id = swSlug(label, 'role');
      if (/^player\d+$/.test(id)) id = `role-${id}`;
      let n = 2;
      const base = id;
      while (taken.has(id)) id = `${base}-${n++}`;
      ensureScope(api, mode, 'scenarioTag', id).label = label;
      api.commit({ rerender: true });
    };
    nameBox.onkeydown = (e) => { if (e.key === 'Enter') add(); };
    body.append(sbEl('div', { className: 'sb-add' }, nameBox, sbBtn('+ Add the role', add)));

    // Player slots.
    body.append(more(`slots-${mode}`, `Players by slot${scopesOf(api, mode).some((s) => s?.scopeType === 'player') ? ` · ${scopesOf(api, mode).filter((s) => s?.scopeType === 'player').length}` : ''}`, (d) => {
      d.append(note('A slot is a place in the session, filled lowest first as people join: player 1 is whoever holds the first. Rename them, or give one its own health and weapons. The Manager can hand a slot\'s settings to anyone, like a role.'));
      const slots = scopesOf(api, mode).filter((s) => s?.scopeType === 'player');
      for (const s of slots) {
        const S = () => s;
        const card = sbEl('div', { className: 'sb-item' }, sbEl('div', { className: 'sb-item-head' }, sbEl('b', {}, `Player ${s.id}`),
          sbX(() => { const sec = secOf(api, mode); sec.scopes = sec.scopes.filter((x) => x !== s); tidyScopes(api, mode); api.commit({ rerender: true }); })));
        card.append(sbRow('Name on the button', sbText(s.label, { max: 32, placeholder: `player${s.id}` }, (v) => { sbPut(s, 'label', v || undefined); api.commit(); }),
          { help: 'What the button reads on a headset\'s card in the Manager when it holds this slot\'s settings.' }));
        card.append(sbRow('Rename the player', sbText(s.name, { max: 32, placeholder: 'keep their own name' }, (v) => { sbPut(s, 'name', v || undefined); if (!v) delete s.applyNameAtMatchStart; api.commit(); })));
        if (s.name) card.append(sbRow('Rename again when the match starts', sbYesNo(s.applyNameAtMatchStart !== false, (v) => { sbPut(s, 'applyNameAtMatchStart', v ? undefined : false); api.commit(); }, { no: 'No, keep lobby renames', yes: 'Yes' })));
        card.append(sbRow('The match can\'t start without them', sbYesNo(s.required, (v) => { sbPut(s, 'required', v ? true : undefined); api.commit(); }, { no: 'No', yes: 'Yes' })));
        scopeStats(card, api, mode, S);
        d.append(card);
      }
      const used = new Set(slots.map((s) => s.id));
      const free = Array.from({ length: 16 }, (_, i) => i + 1).filter((n) => !used.has(n));
      if (free.length) d.append(sbBtn(`+ Player ${free[0]}`, () => { ensureScope(api, mode, 'player', free[0]); api.commit({ rerender: true }); }));
    }));
  }

  // ---- step: bots ------------------------------------------------------------------------------
  function stepBots(body, api) {
    head(body, 'Bots', 'How hard the bots are' + (curMode(api) === 'Survival' ? ', and the waves they come in.' : '.'));
    const mode = modeBar(body, api);
    if (!mode) return;
    ruleList(body, api, mode, 'bots');
    body.append(sbEl('h4', {}, 'How strong they are'),
      note(`On top of the difficulty: 1 is normal, from 0.1 to 10. For every bot: lobby bots, spawned bots${mode === 'Survival' ? ' and the waves' : ''} alike.`));
    sharedNote(body, api, 'bots', mode);
    const groups = mode === 'FreeForAll' ? ['all'] : ['all', 'team1', 'team2'];
    const cur = (g) => blockOf(api, 'bots', mode)?.settings?.[g] || {};
    const table = sbEl('div', { className: 'sb-table', style: `grid-template-columns:150px repeat(${groups.length}, minmax(80px, 1fr))` });
    table.append(sbEl('span', {}), ...groups.map((g) => sbEl('b', {}, mode === 'Survival' ? { all: 'Every bot', team1: 'On the players\' side', team2: 'The enemy' }[g] : SW_BOT_GROUP[g])));
    // A team's empty box follows "Every bot", key by key, so it shows that value as it changes.
    for (const [k, w] of Object.entries(SW_BOT_PARAM)) {
      table.append(sbEl('span', { title: w.help }, w.label));
      const followers = [];
      for (const g of groups) {
        const cell = sbNum(cur(g)[k], { min: 0.1, max: 10, int: false, placeholder: g === 'all' ? '1' : String(cur('all')[k] ?? 1), unit: '×' }, (v) => {
          const b = ensureBlock(api, 'bots', mode);
          const next = { ...(b.settings[g] || {}) };
          sbPut(next, k, v);
          if (Object.keys(next).length) b.settings[g] = next; else delete b.settings[g];
          tidyBlocks(api, 'bots');
          api.commit();
          if (g === 'all') for (const f of followers) f.placeholder = String(v ?? 1);
        });
        if (g !== 'all') followers.push(cell.querySelector('input') || cell);
        table.append(cell);
      }
    }
    body.append(table);
    if (groups.length > 1) body.append(note('A box left empty on a side follows "Every bot".'));
    if (mode === 'Survival') wavesEditor(body, api, mode);
  }

  // Survival's waves.
  function wavesEditor(body, api, mode) {
    const W = () => api.doc.modes?.[mode]?.waves;
    const kind = !sbIsObj(W()) ? 'game' : W().overrideWaves === true ? 'own' : 'tune';
    body.append(sbEl('h4', {}, 'Waves'));
    body.append(sbSeg([['game', 'The game\'s own waves'], ['tune', 'Change some of the game\'s numbers'], ['own', 'Design every wave']], kind, (v) => {
      const sec = secOf(api, mode);
      if (v === 'game') delete sec.waves;
      else {
        sec.waves = sbIsObj(sec.waves) ? sec.waves : {};
        if (v === 'own') {
          sec.waves.overrideWaves = true;
          sec.waves.base = sbIsObj(sec.waves.base) ? sec.waves.base : { waveType: 'headCount', enemies: 5 };
          for (const [k, x] of [['maxAlive', 4], ['spawnInterval', 2], ['break', 10]]) if (sec.waves.base[k] === undefined) sec.waves.base[k] = x;
        } else {
          delete sec.waves.overrideWaves;
          if (!sbIsObj(sec.waves.base) && !sbIsObj(sec.waves.waves)) sec.waves.base = { waveType: 'headCount', enemies: 5 };
        }
      }
      api.commit({ rerender: true });
    }));
    if (kind === 'game') { body.append(note('The game\'s own waves come out of the map\'s enemy spawners and grow as they go.')); return; }
    body.append(note(kind === 'own' ? 'Every number comes from here. The first wave below is also every wave you do not write on its own.'
      : 'Anything left empty keeps the game\'s own number for that wave.'));
    const ensureW = () => { const sec = secOf(api, mode); sec.waves = sbIsObj(sec.waves) ? sec.waves : {}; return sec.waves; };
    body.append(sbEl('h5', {}, 'Every wave'));
    waveEntry(body, api, () => W()?.base, () => { const w = ensureW(); w.base = sbIsObj(w.base) ? w.base : { waveType: 'headCount' }; return w.base; }, { base: true, own: kind === 'own' });
    // Growth.
    body.append(sbEl('h5', {}, 'How they grow'));
    const SC = (create) => (create ? ensureW() : W());
    const list = sbArr(W()?.scaler);
    // A rule scales a number the first wave sets (the guide): a wave's own kind decides which.
    const baseW = W()?.base;
    const canScale = (k) => {
      if (!sbIsObj(baseW)) return true;
      const bt = baseW.waveType || 'headCount';
      if (k === 'enemies') return bt === 'headCount' && baseW.enemies !== undefined;
      if (k === 'spawnBudget') return bt === 'distributed' && baseW.spawnBudget !== undefined;
      return baseW[k] !== undefined || (kind === 'own' && (k === 'healthMultiplier' || k === 'bossHealthMultiplier'));
    };
    list.forEach((rule, i) => {
      if (!sbIsObj(rule)) return;
      const set = (k, v) => { sbPut(ensureW().scaler[i], k, v); api.commit(); };
      const random = Array.isArray(rule.range);
      body.append(sbEl('div', { className: 'sb-sentence' }, 'For each', sbSelect([['waves', SW_SCALER_COUNT.waves], ['allPlayers', SW_SCALER_COUNT.allPlayers]], rule.count, (v) => { const l = ensureW().scaler; l[i].count = v; repair(l, i, SW_SCALER_PARAM, canScale); api.commit({ rerender: true }); }),
        sbSelect(scalerParams(list, i, SW_SCALER_PARAM, canScale), rule.parameter, (v) => { set('parameter', v); api.rerender(); }),
        sbSelect(Object.entries(SW_OPERATION), rule.operation, (v) => set('operation', v)),
        sbSeg([['value', 'exactly'], ['range', 'a random']], random ? 'range' : 'value', (v) => {
          const r = ensureW().scaler[i];
          if (v === 'range') { r.range = [r.value ?? 1, r.value ?? 1]; delete r.value; } else { r.value = Array.isArray(r.range) ? r.range[0] : 1; delete r.range; }
          api.commit({ rerender: true });
        }, { small: true }),
        random ? sbEl('span', {}, sbNum(rule.range[0], { int: false, width: '64px' }, (v) => { if (v !== undefined) { ensureW().scaler[i].range[0] = v; api.commit(); } }), ' to ',
          sbNum(rule.range[1], { int: false, width: '64px' }, (v) => { if (v !== undefined) { ensureW().scaler[i].range[1] = v; api.commit(); } }))
          : sbNum(rule.value, { int: false, width: '72px' }, (v) => set('value', v)),
        ', never below', sbNum(rule.min, { int: false, width: '64px', placeholder: '—' }, (v) => set('min', v)),
        'or above', sbNum(rule.max, { int: false, width: '64px', placeholder: '—' }, (v) => set('max', v)),
        sbX(() => { const w = ensureW(); w.scaler.splice(i, 1); if (!w.scaler.length) delete w.scaler; api.commit({ rerender: true }); })));
    });
    const nextRule = freeScaler(list, ['waves', 'allPlayers'], SW_SCALER_PARAM, canScale);
    if (nextRule) body.append(sbBtn('+ Grow with each wave or player', () => { const w = SC(true); w.scaler = sbArr(w.scaler); w.scaler.push({ count: nextRule[0], parameter: nextRule[1], operation: 'additive', value: 1 }); api.commit({ rerender: true }); }));
    else if (!list.length) body.append(note('Give "Every wave" a number first: growth changes a number the first wave sets.', 'small'));
    // Numbered waves.
    body.append(sbEl('h5', {}, 'Waves of their own'), note('A wave written here replaces the numbers above for that wave only; the waves after it carry on from the growth.'));
    const numbered = sbIsObj(W()?.waves) ? W().waves : {};
    for (const n of Object.keys(numbered).sort((a, b) => Number(a) - Number(b))) {
      body.append(more(`wave-${n}`, `Wave ${n}`, (d) => {
        d.append(sbEl('div', { className: 'sb-item-head' }, sbBtn('Remove this wave', () => { const w = ensureW(); delete w.waves[n]; if (!Object.keys(w.waves).length) delete w.waves; api.commit({ rerender: true }); })));
        waveEntry(d, api, () => W()?.waves?.[n], () => { const w = ensureW(); w.waves = sbIsObj(w.waves) ? w.waves : {}; w.waves[n] = sbIsObj(w.waves[n]) ? w.waves[n] : { waveType: 'headCount' }; return w.waves[n]; }, { own: kind === 'own', id: `w${n}`, from: () => W()?.base });
      }, { open: bst.more.has(`wave-${n}`) }));
    }
    const nBox = sbEl('input', { type: 'number', min: 1, max: 1000, step: 1, placeholder: 'wave', style: 'width:80px' });
    body.append(sbEl('div', { className: 'sb-add' }, nBox, sbBtn('+ Write this wave', () => {
      const n = Number(nBox.value);
      if (!Number.isInteger(n) || n < 1 || n > 1000) { nBox.focus(); return; }
      const w = ensureW();
      w.waves = sbIsObj(w.waves) ? w.waves : {};
      if (!w.waves[String(n)]) w.waves[String(n)] = { waveType: 'botGroups', botGroups: [{ botTypes: { SMG: 4 } }] };
      bst.more.add(`wave-${n}`);
      api.commit({ rerender: true });
    })));
    const budgets = [W()?.base, ...Object.values(sbIsObj(W()?.waves) ? W().waves : {})].some((x) => x?.waveType === 'distributed');
    if (budgets || sbIsObj(W()?.botTypeCost)) body.append(more('bot-prices', 'Bot prices (for budgets)', (d) => {
      if (!budgets) d.append(note('No wave spends a budget now, so these prices are not used.', 'warn'));
      d.append(note('What one bot costs out of a wave\'s budget. Empty means the game\'s price, shown in grey.'));
      const grid = sbEl('div', { className: 'sb-grid' });
      for (const b of SCN_ARENA_BOTS) {
        grid.append(sbEl('label', { className: 'sb-inline' }, SW_BOT[b], sbNum(W()?.botTypeCost?.[b], { min: 1, placeholder: String(SCN_BOT_COST[b]) }, (v) => {
          const w = ensureW();
          w.botTypeCost = sbIsObj(w.botTypeCost) ? w.botTypeCost : {};
          sbPut(w.botTypeCost, b, v);
          if (!Object.keys(w.botTypeCost).length) delete w.botTypeCost;
          api.commit();
        })));
      }
      d.append(grid);
    }));
  }

  /** One wave's numbers. `get()` reads it (or undefined), `make()` makes and returns it. */
  function waveEntry(box, api, get, make, { base = false, own = false, id = base ? 'base' : 'n', from = () => null } = {}) {
    const e = () => get() || {};
    const set = (k, v) => { sbPut(make(), k, v); api.commit(); };
    const type = e().waveType || 'headCount';
    box.append(sbRow('What the wave is', sbSeg(Object.entries(SW_WAVE_TYPE).map(([k, w]) => [k, w.label, w.help]), type, (v) => {
      const x = make();
      x.waveType = v;
      for (const k of ['enemies', 'spawnBudget', 'botGroups', 'boss']) delete x[k];
      if (v === 'headCount') x.enemies = 5;
      if (v === 'distributed') { x.spawnBudget = 10; x.distribution = sbIsObj(x.distribution) ? x.distribution : { SMG: 2, Shotgun: 1 }; }
      if (v === 'botGroups') { delete x.distribution; x.botGroups = [{ botTypes: { SMG: 4 } }]; }
      api.commit({ rerender: true });
    }), { help: SW_WAVE_TYPE[type].help }));
    const ph = own ? '' : 'the game\'s';
    if (type === 'headCount') {
      const per = e().enemies === 'spawnerCount';
      box.append(sbRow(SW_WAVE_KEY.enemies.label, sbEl('div', { className: 'sb-stack' },
        sbSeg([['n', 'A number'], ['s', 'One for each spawner']], per ? 's' : 'n', (v) => { set('enemies', v === 's' ? 'spawnerCount' : 5); api.rerender(); }, { small: true }),
        per ? '' : sbNum(e().enemies, { min: 1, max: 200, placeholder: ph }, (v) => set('enemies', v)))));
      box.append(sbRow(SW_WAVE_KEY.boss.label, sbYesNo(e().boss, (v) => { const x = make(); sbPut(x, 'boss', v ? true : undefined); if (v) delete x.distribution; api.commit({ rerender: true }); }, { no: 'No', yes: 'Yes' }), { help: SW_WAVE_KEY.boss.help }));
      if (!e().boss) box.append(sbRow(`${SW_WAVE_KEY.distribution.label} (optional)`, mixEditor(api, () => e().distribution, (v) => set('distribution', v)), { help: 'Without one, each spawner sends the kinds it is set to.' }));
    }
    if (type === 'distributed') {
      box.append(sbRow(SW_WAVE_KEY.spawnBudget.label, sbNum(e().spawnBudget, { min: 1, max: 10000, placeholder: base ? '' : 'as every wave' }, (v) => set('spawnBudget', v)), { help: SW_WAVE_KEY.spawnBudget.help }));
      box.append(sbRow(SW_WAVE_KEY.distribution.label, mixEditor(api, () => e().distribution, (v) => set('distribution', v)), { help: SW_WAVE_KEY.distribution.help }));
    }
    if (type === 'botGroups') groupsEditor(box, api, get, make);
    box.append(sbRow(SW_WAVE_KEY.maxAlive.label, sbEl('div', { className: 'sb-stack' },
      sbSeg([['n', 'A number'], ['s', 'One for each spawner']], e().maxAlive === 'spawnerCount' ? 's' : 'n', (v) => { set('maxAlive', v === 's' ? 'spawnerCount' : 4); api.rerender(); }, { small: true }),
      e().maxAlive === 'spawnerCount' ? '' : sbNum(e().maxAlive, { min: 1, max: 200, placeholder: ph }, (v) => set('maxAlive', v))), { help: SW_WAVE_KEY.maxAlive.help }));
    box.append(sbRow(SW_WAVE_KEY.spawnInterval.label, sbNum(e().spawnInterval, { min: 0, int: false, unit: 's', placeholder: ph }, (v) => set('spawnInterval', v)), { help: SW_WAVE_KEY.spawnInterval.help }));
    box.append(sbRow(SW_WAVE_KEY.break.label, sbNum(e().break, { min: 0, int: false, unit: 's', placeholder: ph }, (v) => set('break', v)), { help: SW_WAVE_KEY.break.help }));
    box.append(more(`wave-more-${id}`, 'More settings for this wave', (d) => {
      d.append(sbRow(SW_WAVE_KEY.healthMultiplier.label, sbNum(e().healthMultiplier, { min: 0.01, int: false, unit: '×', placeholder: '1' }, (v) => set('healthMultiplier', v))));
      d.append(sbRow(SW_WAVE_KEY.bossHealthMultiplier.label, sbNum(e().bossHealthMultiplier, { min: 0.01, int: false, unit: '×', placeholder: '1' }, (v) => set('bossHealthMultiplier', v))));
      d.append(sbRow(SW_WAVE_KEY.behaviour.label, sbSelect(Object.entries(SW_WAVE_KEY.behaviour.options), e().behaviour, (v) => set('behaviour', v || undefined), { blank: base ? 'Each spawner\'s own' : 'As every wave' })));
      d.append(sbRow(SW_WAVE_KEY.position.label, positionEditor(api, e, make, { allowRoles: false }), { help: 'Away from the spawners, any kind the wave draws may come.' }));
      // Position and label come as a pair from whichever of the wave or the first wave writes one.
      const at = e().position ?? from()?.position;
      const away = at === 'random' || at === 'label';
      if (!away || e().spawnsPerSpawner !== undefined) {
        d.append(sbRow(SW_WAVE_KEY.spawnsPerSpawner.label, sbNum(e().spawnsPerSpawner, { min: 0, max: 50, placeholder: own ? '0' : ph }, (v) => set('spawnsPerSpawner', v)),
          { help: SW_WAVE_KEY.spawnsPerSpawner.help, idle: away ? 'Not used: these bots appear away from the spawners.' : '' }));
      }
      if (!base) d.append(sbRow(SW_WAVE_KEY.applyPlayerScaling.label, sbYesNo(e().applyPlayerScaling, (v) => set('applyPlayerScaling', v ? true : undefined), { no: 'No', yes: 'Yes' }), { help: SW_WAVE_KEY.applyPlayerScaling.help }));
    }));
  }

  /** A mix of bot kinds and their weights (or counts). */
  function mixEditor(api, get, set, { counts = false } = {}) {
    const box = sbEl('div', { className: 'sb-grid' });
    const types = counts ? SCN_ARENA_BOTS : SCN_ARENA_BOTS;
    for (const b of types) {
      box.append(sbEl('label', { className: 'sb-inline' }, SW_BOT[b], sbNum(get()?.[b], { min: 1, max: counts ? 200 : undefined, placeholder: '—', width: '64px' }, (v) => {
        const next = { ...(sbIsObj(get()) ? get() : {}) };
        sbPut(next, b, v);
        set(Object.keys(next).length ? next : undefined);
      })));
    }
    return box;
  }

  /** Where bots appear: the mode's place, anywhere, around a label (and, for spawnBot, around a person). */
  function positionEditor(api, get, make, { allowRoles = false, ev } = {}) {
    const e = () => get() || {};
    const pos = e().position || 'modeDefault';
    const words = SW_WAVE_KEY.position.options;
    const opts = [['modeDefault', allowRoles ? 'The team\'s usual place' : words.modeDefault], ['random', words.random], ['label', words.label]];
    if (allowRoles) for (const r of SCN_EVENTS[ev]?.roles || []) opts.push([r, `Around ${swRole(r, ev)}`]);
    const box = sbEl('div', { className: 'sb-stack' });
    box.append(sbSelect(opts, pos, (v) => {
      const x = make();
      if (!v || v === 'modeDefault') delete x.position; else x.position = v;
      if (v !== 'label') delete x.label; else x.label = x.label || labels()[0] || 'label';
      if (v === 'random') { delete x.radius; delete x.minRadius; }
      api.commit({ rerender: true });
    }));
    if (pos === 'label') box.append(labelPicker(e().label, (v) => { make().label = v; api.commit(); }));
    if (pos !== 'random') {
      box.append(sbEl('span', { className: 'sb-inline' }, 'at least', sbNum(e().minRadius, { min: 0, int: false, width: '60px', placeholder: '0' }, (v) => { sbPut(make(), 'minRadius', v); api.commit(); }),
        'and up to', sbNum(e().radius, { min: 0, int: false, width: '60px', placeholder: '1' }, (v) => { sbPut(make(), 'radius', v); api.commit(); }), 'm away'));
    }
    return box;
  }

  /** A map label: the ones on this map, or one typed. */
  function labelPicker(value, set) {
    const on = labels();
    const box = sbEl('span', { className: 'sb-inline' });
    const typed = sbEl('input', { type: 'text', value: value ?? '', placeholder: 'label', style: 'width:140px' });
    typed.oninput = () => set(typed.value);
    if (on.length) {
      box.append(sbSelect(on.map((l) => [l, l]), on.includes(value) ? value : '', (v) => { if (v) { typed.value = v; set(v); } }, { blank: 'On this map…' }));
    }
    box.append(typed);
    if (value && !on.includes(value)) box.append(sbEl('small', { className: 'warn' }, 'No object on this map has it: the match will not start here.'));
    if (!on.length) box.append(sbEl('small', {}, 'Label an object in the map\'s inspector first.'));
    return box;
  }

  /** A botGroups wave's groups. */
  function groupsEditor(box, api, get, make) {
    const groups = sbArr(get()?.botGroups);
    groups.forEach((g, i) => {
      if (!sbIsObj(g)) return;
      const G = () => make().botGroups[i];
      const card = sbEl('div', { className: 'sb-item' }, sbEl('div', { className: 'sb-item-head' }, sbEl('b', {}, `Group ${i + 1}`),
        sbX(() => { const x = make(); x.botGroups.splice(i, 1); api.commit({ rerender: true }); })));
      card.append(sbRow(SW_GROUP_KEY.botTypes.label, mixEditor(api, () => G().botTypes, (v) => { sbPut(G(), 'botTypes', v); api.commit(); }, { counts: true }), { help: 'Exactly these, never scaled. Up to 200 in a group.' }));
      card.append(sbRow(SW_GROUP_KEY.startAfter.label, sbSeg(Object.entries(SW_GROUP_KEY.startAfter.options).map(([k, v]) => [k, i === 0 && k === 'spawned' ? 'the wave starts' : v]), g.startAfter || 'spawned',
        (v) => { sbPut(G(), 'startAfter', v === 'spawned' ? undefined : v); api.commit(); })));
      card.append(sbRow(SW_GROUP_KEY.startDelay.label, sbNum(g.startDelay, { min: 0, int: false, unit: 's', placeholder: '0' }, (v) => { sbPut(G(), 'startDelay', v); api.commit(); })));
      card.append(more(`group-pos-${i}`, 'Where this group appears', (d) => d.append(positionEditor(api, () => G(), () => G(), { allowRoles: false }))));
      box.append(card);
    });
    box.append(sbBtn('+ Another group', () => { const x = make(); x.botGroups = sbArr(x.botGroups); x.botGroups.push({ botTypes: { SMG: 4 }, startAfter: 'cleared' }); api.commit({ rerender: true }); }));
  }

  // ---- step: scoring and winning ----------------------------------------------------------------
  const sbIds = new WeakMap();
  let sbNextId = 1;
  /** A stable number for an object in the scenario, for remembering what is open. */
  const idOf = (o) => { if (!sbIds.has(o)) sbIds.set(o, sbNextId++); return sbIds.get(o); };
  const actsOf = (d) => sbArr(d.triggers).flatMap((t) => (sbIsObj(t) ? sbArr(t.actions).filter(sbIsObj) : []));
  const usesAction = (d, name) => actsOf(d).some((a) => a.action === name);
  const endingTriggers = (d) => sbArr(d.triggers).filter((t) => sbIsObj(t) && sbArr(t.actions).some((a) => a?.action === 'endMatch'));
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const rolesOf = (ev) => SCN_EVENTS[ev]?.roles || [];
  const perOf = (api, name) => { const def = counters(api)[name]; return sbIsObj(def) ? (def.per || 'character') : null; };
  const roleLabel = (api, id) => {
    for (const sec of Object.values(sbIsObj(api.doc.modes) ? api.doc.modes : {})) {
      for (const s of sbArr(sec?.scopes)) if (s?.scopeType === 'scenarioTag' && s.id === id && s.label) return s.label;
    }
    return id;
  };
  const tagOptions = (api) => tags(api).map((id) => [id, `"${roleLabel(api, id)}"`]);

  /** Big choices, one of them on: [value, title, text]. */
  function choice(options, value, pick) {
    const box = sbEl('div', { className: 'sb-cards' });
    for (const [v, title, text] of options) {
      const on = v === value;
      box.append(sbEl('button', { type: 'button', className: 'sb-card' + (on ? ' on' : ''), onclick: () => { if (!on) pick(v); } },
        sbEl('span', { className: 'sb-tick' }, on ? '✓' : ''), sbEl('b', {}, title), text ? sbEl('span', {}, text) : ''));
    }
    return box;
  }

  const SB_OWN_POINTS = {
    TeamDeathMatch: 'A kill gives the killer 100 and their team 100.',
    FreeForAll: 'A kill gives the killer 100.',
    CaptureTheFlag: 'A kill gives the killer 100. The team score is the flags captured.',
    Domination: 'A kill gives the killer 100. The team score comes from the zones held.',
    Survival: 'A kill gives the killer 100 and the team 100. A cleared wave gives nothing.',
  };
  const SB_OWN_END = {
    TeamDeathMatch: 'When the clock runs out, a team reaches the points to win, or a team with one life each is wiped out.',
    FreeForAll: 'When the clock runs out or someone reaches the points to win.',
    CaptureTheFlag: 'When the clock runs out or a team reaches the captures to win.',
    CaptureTheFlagOnce: 'When the clock runs out, a team reaches the captures to win, or the last flag is captured (flags do not come back).',
    Domination: 'When the clock runs out or a team reaches the points to win.',
    Survival: 'When the clock runs out or the players run out of lives.',
  };

  function stepScoring(body, api) {
    head(body, 'Scoring and winning', 'How points are earned, whether the match is played in rounds, when it ends and who wins.');
    const mode = modeBar(body, api);
    if (!mode) return;
    const d = api.doc;
    const S = () => (sbIsObj(d.modes?.[mode]) ? d.modes[mode] : {});
    const teamMode = SCN_TEAM_MODES.includes(mode);

    // -- points
    body.append(sbEl('h4', {}, 'Points'));
    const needsOwn = usesAction(d, 'addScore');
    const notOwned = modesOf(api).filter((m) => d.modes[m]?.scoring?.overrideScoring !== true);
    if (needsOwn && notOwned.length) {
      body.append(sbEl('div', { className: 'sb-note warn' }, `An event gives a player points, and that only works when your events give every point in every mode (${notOwned.map((m) => SW_MODE_NAME[m]).join(', ')} still give their own). `,
        sbBtn('Do that in every mode', () => { for (const m of modesOf(api)) secOf(api, m).scoring = { overrideScoring: true }; api.commit({ rerender: true }); }, { kind: '' })));
    }
    const sc = S().scoring;
    const kind = sbIsObj(sc) && sc.overrideScoring === true ? 'own' : sbIsObj(sc) || bst.dials.has(mode) ? 'dials' : 'mode';
    body.append(choice([
      ['mode', 'The mode\'s own points', SB_OWN_POINTS[mode]],
      ['dials', 'Change the numbers', `Your own points for a kill${mode === 'Survival' ? ', a cleared wave' : ''} and a death.`],
      ['own', 'Your events give every point', 'The game still counts kills and captures on the score table, but gives no points of its own: your events do.'],
    ], kind, (v) => {
      if (v !== 'own' && needsOwn) { toast('An event gives a player points, which needs your events to give every point. Change that event first (Events step).', true); return; }
      const s = secOf(api, mode);
      bst.dials.delete(mode);
      delete s.scoring;
      if (v === 'dials') bst.dials.add(mode);
      if (v === 'own') s.scoring = { overrideScoring: true };
      api.commit({ rerender: true });
    }));
    if (kind === 'dials') {
      const write = (k, v) => {
        const s = secOf(api, mode);
        s.scoring = sbIsObj(s.scoring) && s.scoring.overrideScoring !== true ? s.scoring : {};
        sbPut(s.scoring, k, v);
        if (!Object.keys(s.scoring).length) delete s.scoring;
        api.commit();
      };
      const kill = S().scoring?.kill;
      const table = sbIsObj(kill);
      const killTable = () => {
        const grid = sbEl('div', { className: 'sb-grid' });
        const cur = () => (sbIsObj(S().scoring?.kill) ? S().scoring.kill : {});
        for (const b of ['default', ...SCN_ARENA_BOTS]) {
          grid.append(sbEl('label', { className: 'sb-inline' }, b === 'default' ? 'Anyone else' : SW_BOT[b],
            sbNum(cur()[b], { min: 0, max: 1000000, width: '80px', placeholder: b === 'default' ? 'mode\'s' : 'as others' }, (v) => {
              const next = { ...cur() };
              sbPut(next, b, v);
              write('kill', Object.keys(next).length ? next : undefined);
            })));
        }
        return grid;
      };
      body.append(sbRow('A kill', sbEl('div', { className: 'sb-stack' },
        sbSeg([[false, 'The same for every kill'], [true, 'By the kind of bot killed']], table, (v) => {
          const on = v === true || v === 'true';
          write('kill', on ? { default: typeof kill === 'number' ? kill : 100 } : (sbIsObj(kill) && typeof kill.default === 'number' ? kill.default : undefined));
          api.rerender();
        }, { small: true }),
        table ? killTable() : sbNum(kill, { min: 0, max: 1000000, placeholder: '100', width: '100px' }, (v) => write('kill', v))),
      { help: mode === 'FreeForAll' ? 'To the killer.'
        : mode === 'CaptureTheFlag' || mode === 'Domination' ? 'To the killer and their team. Here the team score is the captures, so kill points count towards the target to win.'
          : 'To the killer and their team.' }));
      body.append(sbRow('A death', sbNum(S().scoring?.death, { min: -1000000, max: 1000000, placeholder: '0', width: '100px' }, (v) => write('death', v)),
        { help: mode === 'FreeForAll' ? 'To the player who died. Negative takes points away.' : 'To the player who died and their team. Negative takes points away.' }));
      if (mode === 'Survival') {
        body.append(sbRow('A cleared wave', sbNum(S().scoring?.wave, { min: 0, max: 1000000, placeholder: '0', width: '100px' }, (v) => write('wave', v)),
          { help: 'To the players\' team, and to each player still alive.' }));
      }
    }
    if (kind === 'own') {
      const pays = actsOf(d).some((a) => a.action === 'addScore' || a.action === 'addTeamScore');
      if (!pays) {
        const box = sbEl('div', { className: 'sb-note warn' }, 'No event gives points yet, so every match ends with no score. ');
        const kp = SW_RECIPES.find((r) => r.id === 'killPoints');
        if (swRecipeFits(kp, d, api.manager)) box.append(sbBtn('Add: a kill scores 100', () => { swAddRecipe(d, 'killPoints', mode); api.commit({ rerender: true }); }, { kind: '' }), ' ');
        box.append(sbBtn('Go to Events', () => api.go('events')));
        body.append(box);
      }
      if (mode === 'CaptureTheFlag' || mode === 'Domination') {
        const ev = mode === 'CaptureTheFlag' ? 'ObjectiveTaken' : 'ObjectiveHeld';
        const has = sbArr(d.triggers).some((t) => t?.onEvent === ev && sbArr(t.actions).some((a) => a?.action === 'addTeamScore'));
        if (!has) {
          body.append(sbEl('div', { className: 'sb-note warn' }, `Here the team score is the ${mode === 'CaptureTheFlag' ? 'captures' : 'zones held'}. With your events giving every point, ${mode === 'CaptureTheFlag' ? 'a capture' : 'a held zone'} adds nothing unless an event gives it. `,
            sbBtn(mode === 'CaptureTheFlag' ? 'Add: a capture scores 1' : 'Add: a held zone scores 1', () => {
              d.triggers = [...sbArr(d.triggers), { onEvent: ev, actions: [{ action: 'addTeamScore', teamOf: 'player', points: 1 }] }];
              api.commit({ rerender: true });
            }, { kind: '' })));
        }
      }
    }

    // -- rounds
    if (teamMode) {
      body.append(sbEl('h4', {}, 'Rounds'));
      const r = S().rounds;
      const on = r !== undefined;
      const ended = usesAction(d, 'endRound');
      body.append(sbRow('Play it', sbSeg([[false, 'As one match'], [true, 'In rounds']], on, (v) => {
        const s = secOf(api, mode);
        if (v === true || v === 'true') s.rounds = { count: 3 };
        else {
          if (ended) { toast('An event ends a round, which needs rounds in every mode. Change that event first (Events step).', true); return false; }
          delete s.rounds;
        }
        api.commit({ rerender: true });
        return true;
      })));
      if (sbIsObj(r)) {
        body.append(sbRow('How many rounds', sbNum(r.count, { min: 1, max: 20, width: '80px', placeholder: ended ? 'not shown' : '' }, (v) => { sbPut(secOf(api, mode).rounds, 'count', v); api.commit(); }),
          { help: ended ? 'An event ends the rounds, so the clock is not split, even if that event never runs: this is only the "round 2 of 5" the score table shows, and reaching it ends nothing.'
            : 'The match clock is split into this many equal rounds. A round goes to the team that scored more in it; level is nobody\'s.' }));
        if (r.count === undefined && !ended) body.append(note('Give a number of rounds, or write an event that ends a round ("End the round"): otherwise no round would ever end.', 'warn'));
        const stand = sbArr(r.standing).filter((x) => SW_STANDING[x]);
        const rank = sbEl('div', { className: 'sb-rank' });
        const writeStand = (list) => {
          const s = secOf(api, mode).rounds;
          const l = [...new Set(list.filter(Boolean))];
          if (l.length) s.standing = l; else delete s.standing;
          api.commit({ rerender: true });
        };
        for (let i = 0; i < 3; i++) {
          if (i > 0 && !stand[i - 1]) break;
          rank.append(sbEl('span', {}, i === 0 ? 'First by' : 'then by'),
            sbSelect(Object.entries(SW_STANDING).filter(([k]) => !stand.slice(0, i).includes(k)), stand[i] || '', (v) => {
              const l = stand.slice(0, i);
              if (v) l.push(v, ...stand.slice(i + 1).filter((x) => x !== v));
              writeStand(l);
            }, { blank: i === 0 ? 'Rounds won, then points (the usual)' : 'nothing else' }));
        }
        body.append(sbRow('Which team is ahead', rank, { help: 'The first decides; the next ones break a tie.' }));
        body.append(note('Rounds raise the points to win to their highest, unless you set them in The match, so points hardly ever end the match early; reaching them still would. Nothing is reset between rounds: the scores carry on. To end a round on something, such as a team being wiped out, write an event that ends the round.', 'small'));
        if (mode === 'CaptureTheFlag' && S().rules?.FlagRespawn === false) {
          body.append(note('Flags do not come back (The match), so a flag captured in one round stays captured in the next, and the last capture ends the match, mid-round too, unless only your events end it.', 'small'));
        }
        if (ended && S().overrideMatchEnd !== true) {
          body.append(note('Your events end the rounds, so the clock or the points can still end the match partway through one. To stop that, choose "Only when an event ends it" below and add an ending.', 'small'));
        }
      }
    }

    // -- when it ends
    body.append(sbEl('h4', {}, 'When the match ends'));
    const ownEnd = S().overrideMatchEnd === true;
    body.append(choice([
      ['mode', 'The mode\'s own way', SB_OWN_END[mode === 'CaptureTheFlag' && S().rules?.FlagRespawn === false ? 'CaptureTheFlagOnce' : mode]],
      ['own', 'Only when an event ends it', 'None of those end the match any more: only an event below, or the person running the match.'],
    ], ownEnd ? 'own' : 'mode', (v) => {
      const s = secOf(api, mode);
      if (v === 'own') s.overrideMatchEnd = true; else delete s.overrideMatchEnd;
      api.commit({ rerender: true });
    }));
    const ends = endingTriggers(d);
    if (ends.length) {
      body.append(sbEl('p', { className: 'sb-lead' }, ownEnd ? 'It ends when:' : 'It also ends when:'));
      for (const t of ends) {
        body.append(sbEl('div', { className: 'sb-line' }, sbEl('span', {}, swSayTrigger(t)),
          sbEl('button', { type: 'button', className: 'sb-edit', onclick: () => { bst.open.add(t); api.go('events'); } }, 'Change'),
          sbX(() => { d.triggers = d.triggers.filter((x) => x !== t); if (!d.triggers.length) delete d.triggers; api.commit({ rerender: true }); }, 'Remove this event')));
      }
    } else if (ownEnd) body.append(note('Nothing ends it yet, so the match runs until the person running it ends it. Add an ending:', 'warn'));
    const endings = SW_RECIPES.filter((r) => r.group === 'Endings' && swRecipeFits(r, d, api.manager) && (r.id !== 'endOnTime' || ownEnd));
    if (endings.length) {
      const box = sbEl('div', { className: 'sb-add' });
      for (const r of endings) box.append(sbBtn(`+ ${r.name}`, () => { swAddRecipe(d, r.id, mode); api.commit({ rerender: true }); toast(`Added. ${r.note}`); }, { title: r.note }));
      body.append(box);
    }

    // -- who wins
    if (mode !== 'FreeForAll') {
      body.append(sbEl('h4', {}, 'Who wins'));
      const own = S().winConditions !== undefined;
      const usual = mode === 'Survival' ? 'The players win unless they run out of lives.'
        : S().rounds !== undefined ? 'The team ahead over the rounds, ranked as above.'
          : `The team with more ${mode === 'CaptureTheFlag' ? 'captures' : 'points'}.`;
      body.append(choice([
        ['mode', 'The usual way', usual],
        ['own', 'What you set', mode === 'Survival' ? 'When the match ends, the players win if they meet it, and lose if not.'
          : 'When the match ends, a team that meets it wins. If neither or both do, it is a draw.'],
      ], own ? 'own' : 'mode', (v) => {
        const s = secOf(api, mode);
        if (v === 'own') s.winConditions = { condition: 'teamScore', team: 'self', compare: '>=', value: mode === 'Survival' ? 3000 : 1000 };
        else { delete s.winConditions; delete s.fallbackToModeWinner; }
        api.commit({ rerender: true });
      }));
      if (own) {
        body.append(winEditor(api, mode));
        body.append(sbRow('When nobody meets it', sbSeg([[false, mode === 'Survival' ? 'The players lose' : 'It is a draw'], [true, 'The usual way decides']], S().fallbackToModeWinner === true,
          (v) => { sbPut(secOf(api, mode), 'fallbackToModeWinner', v === true || v === 'true' ? true : undefined); api.commit(); })));
        body.append(note('This decides who wins, not when the match ends: it is read at the moment the match ends, whichever way it ends.', 'small'));
      }
    }
  }

  const sbIsGroup = (w) => sbIsObj(w) && (Array.isArray(w.all) || Array.isArray(w.any));
  const sbGroupList = (w) => (sbIsGroup(w) ? (w.all || w.any) : sbIsObj(w) ? [w] : []);
  const sbGroupJoin = (w) => (Array.isArray(w?.any) ? 'any' : 'all');

  /** The win conditions: a list of conditions, all or any, with one level of groups inside. */
  function winEditor(api, mode) {
    const box = sbEl('div', { className: 'sb-item' });
    const w = api.doc.modes[mode].winConditions;
    const writeTop = (list, join) => {
      const s = secOf(api, mode);
      if (!list.length) { delete s.winConditions; delete s.fallbackToModeWinner; } else s.winConditions = list.length === 1 ? list[0] : { [join]: list };
      api.commit({ rerender: true });
    };
    const fresh = () => ({ condition: 'teamScore', team: 'self', compare: '>=', value: 100 });
    const freshGroup = () => (mode === 'Survival'
      ? { all: [{ condition: 'teamScore', team: 'self', compare: '>=', value: 3000 }, { condition: 'outOfLives', team: 'self', value: false }] }
      : { any: [{ condition: 'teamScore', team: 'self', compare: '>=', value: 1000 }, { condition: 'teamAlive', team: 'opponent', value: 0 }] });
    const group = (host, list, join, depth, setList) => {
      const g = sbEl('div', { className: 'sb-group' + (depth ? ' nested' : '') });
      const who = mode === 'Survival' ? 'The players win when' : 'A team wins when';
      if (list.length > 1) g.append(sbEl('div', { className: 'sb-sentence' }, depth ? 'This holds when' : who, sbSelect([['all', 'all'], ['any', 'any']], join, (v) => setList(list, v)), 'of these hold:'));
      else g.append(sbEl('div', { className: 'sb-sentence' }, depth ? 'This holds when:' : `${who}:`));
      list.forEach((e, i) => {
        const remove = () => setList(list.filter((_, j) => j !== i), join);
        if (sbIsGroup(e)) {
          if (depth >= 1) {
            g.append(sbEl('div', { className: 'sb-line' }, sbEl('span', {}, swSayWin(e)), sbEl('small', {}, 'Change a group this deep in The file.'), sbX(remove)));
            return;
          }
          const sub = sbEl('div', {});
          group(sub, sbGroupList(e), sbGroupJoin(e), depth + 1, (l, j) => {
            const next = [...list];
            if (!l.length) next.splice(i, 1); else next[i] = l.length === 1 ? l[0] : { [j]: l };
            setList(next, join);
          });
          sub.firstChild?.firstChild?.append(sbX(remove, 'Remove this group'));
          g.append(sub);
          return;
        }
        g.append(winRow(api, mode, e, remove));
      });
      g.append(sbEl('div', { className: 'sb-add' }, sbBtn('+ Another condition', () => setList([...list, fresh()], join)),
        depth === 0 ? sbBtn('+ A group (all or any)', () => setList([...list, freshGroup()], join)) : ''));
      host.append(g);
    };
    group(box, sbGroupList(w), sbGroupJoin(w), 0, writeTop);
    return box;
  }

  function winRow(api, mode, e, remove) {
    const cs = counters(api);
    const tallies = Object.entries(cs).filter(([, def]) => sbIsObj(def) && (def.per === 'team' || def.per === 'match'));
    const whatOpts = [['teamScore', 'score'], ['teamAlive', 'players alive']];
    if (mode === 'Survival') whatOpts.push(['outOfLives', 'lives']);
    for (const [n, def] of tallies) whatOpts.push([`counter:${n}`, `tally "${n}"${def.per === 'match' ? ' (the match\'s)' : ''}`]);
    const what = e.condition === 'counter' ? `counter:${e.name}` : e.condition;
    const per = e.condition === 'counter' ? perOf(api, e.name) : 'team';
    const row = sbEl('div', { className: 'sb-sentence' });
    if (per !== 'match') {
      const teams = mode === 'Survival' ? [['self', 'the players\'']] : [['self', 'their own'], ['opponent', 'the other team\'s']];
      if (mode === 'Survival' && e.team === 'opponent') teams.push(['opponent', 'the bots\' team\'s']);
      row.append(sbSelect(teams, e.team || 'self', (v) => { e.team = v; api.commit(); }));
    }
    row.append(sbSelect(whatOpts, what, (v) => {
      for (const k of ['team', 'name', 'compare', 'value']) delete e[k];
      if (v.startsWith('counter:')) {
        e.name = v.slice(8);
        e.condition = 'counter';
        if (perOf(api, e.name) !== 'match') e.team = 'self';
        e.compare = '>=';
        e.value = 1;
      } else {
        e.condition = v;
        e.team = 'self';
        if (v === 'outOfLives') e.value = false;
        else { e.compare = v === 'teamAlive' ? '==' : '>='; e.value = v === 'teamAlive' ? 0 : 100; }
      }
      api.commit({ rerender: true });
    }));
    if (e.condition === 'outOfLives') {
      const used = (e.value === true) === ((e.compare || '==') === '==');
      row.append(sbSelect([['no', 'are not used up'], ['yes', 'are used up']], used ? 'yes' : 'no', (v) => { delete e.compare; e.value = v === 'yes'; api.commit(); }));
    } else {
      row.append(sbSelect(Object.entries(SW_COMPARE), e.compare || '==', (v) => { e.compare = v; api.commit(); }));
      row.append(sbNum(e.value, { width: '90px' }, (v) => { if (v !== undefined) { e.value = v; api.commit(); } }));
    }
    row.append(sbX(remove));
    return row;
  }

  // ---- events ---------------------------------------------------------------------------------
  function eventOptions(api, current, { hook = false } = {}) {
    const modes = modesOf(api);
    return SW_EVENT_GROUPS.map((g) => ({
      group: g,
      items: Object.entries(SW_EVENT)
        .filter(([k, w]) => w.group === g && (k === current || (!(SCN_EVENTS[k].since > api.manager) && !(hook && k === 'MarkerRead'))))
        .map(([k, w]) => [k, w.modes && modes.length && !modes.some((m) => w.modes.includes(m)) ? `${w.label} (${w.modes.map((m) => SW_MODE_NAME[m]).join(', ')} only)` : w.label]),
    }));
  }
  function actionOptions(api, current) {
    return SW_ACTION_GROUPS.map((g) => ({
      group: g,
      items: Object.entries(SW_ACTION).filter(([k, w]) => w.group === g && (k === current || !(SCN_ACTIONS[k].since > api.manager)))
        .map(([k, w]) => [k, w.label, k === current ? '' : actionBlocked(api, k)]),
    }));
  }
  /**
   * Why an action cannot work in this scenario as it stands, so the list offers it greyed out with the
   * reason rather than letting it in to be refused. What a click can settle is said on the action instead.
   */
  function actionBlocked(api, k) {
    const modes = modesOf(api);
    if ((k === 'addCounter' || k === 'resetCounter') && !Object.keys(counters(api)).length) return 'add a tally first, under Tallies';
    if (k === 'addScore' && !modes.length) return 'choose the modes first';
    if (k === 'endRound' && (!modes.length || modes.some((m) => !SCN_TEAM_MODES.includes(m)))) return 'only when every mode has two teams, played in rounds';
    if (k === 'addTeamScore' && modes.length && modes.every((m) => m === 'FreeForAll')) return 'Free For All has no teams';
    return '';
  }
  /** What an action still needs from the rest of the scenario, with the click that gives it. */
  function actionNeeds(api, a) {
    const d = api.doc;
    const modes = modesOf(api);
    if (a.action === 'addScore') {
      const left = modes.filter((m) => d.modes[m]?.scoring?.overrideScoring !== true);
      if (!left.length) {
        const drawn = modes.filter((m) => SCN_TEAM_MODES.includes(m) && d.modes[m]?.winConditions === undefined);
        if (!drawn.length || usesAction(d, 'addTeamScore')) return null;
        return { text: `In ${drawn.map((m) => SW_MODE_NAME[m]).join(', ')} the winner is the team with more points, and these points are a player's own, so every match would end level. Give the team points too ("Give a team points"), or say who wins under Scoring and winning.` };
      }
      return { text: `Giving a player points only works when your events give every point, and then the game gives none of its own: ${left.map((m) => SW_MODE_NAME[m]).join(', ')} still ${left.length === 1 ? 'gives its' : 'give their'} own.`,
        label: 'Let my events give every point', fix: () => { for (const m of left) secOf(api, m).scoring = { overrideScoring: true }; } };
    }
    if (a.action === 'endRound') {
      const left = modes.filter((m) => SCN_TEAM_MODES.includes(m) && !sbIsObj(d.modes[m]?.rounds));
      if (!left.length) return null;
      return { text: `Ending a round needs the match played in rounds: ${left.map((m) => SW_MODE_NAME[m]).join(', ')} ${left.length === 1 ? 'is' : 'are'} played as one match.`,
        label: 'Play it in 3 rounds', fix: () => { for (const m of left) secOf(api, m).rounds = { count: 3 }; } };
    }
    return null;
  }

  const SB_COND_DEFAULT = {
    team: { value: 1 }, botType: { value: '' }, isAlive: { value: true }, isSpectating: { value: false }, canRespawn: { value: true },
    score: { compare: '>=', value: 100 }, teamScore: { compare: '>=', value: 100 }, teamAlive: { compare: '==', value: 0 },
    counter: { compare: '>=', value: 1 }, weapon: { value: 'Handgun' }, playState: { value: 'LEVEL' }, previousPlayState: { value: 'LOBBY' },
    timeRemaining: { compare: '<=', value: 60 }, timeElapsed: { compare: '>=', value: 60 }, wave: { compare: '>=', value: 5 },
    // Not 0: maps lined up on a printed pair use the low ids (0 and 1, 2 and 3), and those are read too.
    marker: { value: 10 },
    objectType: { value: 'crate' }, penalty: { value: 'insideObject' }, penaltyTime: { compare: '>=', value: 5 },
  };
  function condDefault(api, k) {
    if (k === 'scenarioTag') return { value: tags(api)[0] ?? '' };
    if (k === 'label') return { value: labels()[0] || '' };
    return JSON.parse(JSON.stringify(SB_COND_DEFAULT[k] || { value: 0 }));
  }
  function newCond(api, ev) {
    const props = (SCN_EVENTS[ev]?.props || []).filter((k) => !(SCN_CONDITIONS[k].since > api.manager));
    const roles = rolesOf(ev);
    if (props.length) return { condition: props[0], ...condDefault(api, props[0]) };
    if (roles.length) return { condition: 'team', role: roles[0], ...condDefault(api, 'team') };
    return { condition: 'teamScore', team: 1, ...condDefault(api, 'teamScore') };
  }

  /** Who or what a condition is about: 'r:<role>', 't:<team>', 'e' (the event) or 'm' (the match). */
  function condAbout(api, c, ev) {
    const spec = SCN_CONDITIONS[c.condition];
    if (!spec || spec.kind === 'event') return 'e';
    if (c.team !== undefined) return `t:${c.team}`;
    if (c.condition === 'counter' && perOf(api, c.name) === 'match') return 'm';
    const r = c.role ?? (rolesOf(ev).length === 1 ? rolesOf(ev)[0] : undefined);
    return r ? `r:${String(r).toLowerCase()}` : 'e';
  }

  /** One condition as a sentence of selects: [who] [what] [compare] [value]. */
  function condRow(api, c, ev, { remove }) {
    const cs = counters(api);
    const names = (per) => Object.keys(cs).filter((n) => perOf(api, n) === per);
    const roles = rolesOf(ev);
    const about = condAbout(api, c, ev);
    const subj = roles.map((r) => [`r:${r}`, cap(swRole(r, ev))]);
    subj.push(['t:1', 'The blue team'], ['t:2', 'The orange team']);
    if (SCN_EVENTS[ev]?.props.length) subj.push(['e', 'This event']);
    if (names('match').length || about === 'm') subj.push(['m', 'The match']);
    subj.push({ group: 'A player slot', items: SB_SLOTS.map((n) => [`r:player${n}`, `Player ${n}`]) });
    const whatFor = (a) => {
      if (a.startsWith('r:')) {
        return [
          ...['team', 'botType', 'isAlive', 'isSpectating', 'canRespawn', 'score', 'scenarioTag'].map((k) => [k, SW_CONDITION[k].label]),
          ['teamScore', 'team\'s score'], ['teamAlive', 'team\'s players alive'],
          ...names('character').map((n) => [`counter:${n}`, `tally "${n}"`]),
          ...names('team').map((n) => [`counter:${n}`, `team's tally "${n}"`]),
        ];
      }
      if (a.startsWith('t:')) return [['teamScore', 'score'], ['teamAlive', 'players alive'], ...names('team').map((n) => [`counter:${n}`, `tally "${n}"`])];
      if (a === 'e') return (SCN_EVENTS[ev]?.props || []).filter((k) => !(SCN_CONDITIONS[k].since > api.manager)).map((k) => [k, SW_CONDITION[k].label]);
      return names('match').map((n) => [`counter:${n}`, `tally "${n}"`]);
    };
    const what = c.condition === 'counter' ? `counter:${c.name}` : c.condition;
    const rebuild = (a, w, keep) => {
      const old = { ...c };
      for (const k of Object.keys(c)) delete c[k];
      const name = w.startsWith('counter:') ? w.slice(8) : null;
      c.condition = name ? 'counter' : w;
      if (name) c.name = name;
      if (a.startsWith('r:')) c.role = a.slice(2);
      if (a.startsWith('t:')) c.team = Number(a.slice(2));
      if (keep) {
        for (const k of ['compare', 'value', 'other']) if (old[k] !== undefined) c[k] = old[k];
        if (c.other !== undefined && (!a.startsWith('r:') || c.other === c.role)) { delete c.other; Object.assign(c, condDefault(api, c.condition)); }
      } else Object.assign(c, condDefault(api, c.condition));
    };
    const row = sbEl('div', { className: 'sb-sentence' });
    row.append(sbSelect(subj, about, (a) => {
      const list = whatFor(a);
      const keep = list.some(([k]) => k === what);
      const w = keep ? what : list[0]?.[0];
      if (!w) { toast('There is nothing to ask about that here.', true); api.rerender(); return; }
      rebuild(a, w, keep);
      api.commit({ rerender: true });
    }));
    row.append(sbSelect(whatFor(about), what, (w) => { rebuild(about, w, false); api.commit({ rerender: true }); }));
    const spec = SCN_CONDITIONS[c.condition];
    const words = SW_CONDITION[c.condition] || {};
    if (words.yesno) {
      const yes = (c.value === true) === ((c.compare || '==') === '==');
      row.append(sbSeg([[true, 'yes'], [false, 'no']], yes, (v) => { delete c.compare; c.value = v === true || v === 'true'; api.commit(); }, { small: true }));
    } else if (spec) {
      const eqOnly = spec.type === 'word' || c.condition === 'team';
      const cmps = Object.entries(SW_COMPARE).filter(([k]) => (c.condition === 'marker' ? k === '==' : !eqOnly || k === '==' || k === '!='));
      row.append(sbSelect(cmps, c.compare || '==', (v) => { if (v === '==') delete c.compare; else c.compare = v; api.commit(); }));
      const other = about.startsWith('r:') ? roles.find((r) => r !== about.slice(2)) : null;
      const canOther = other && ['team', 'score', 'botType', 'scenarioTag', 'teamScore', 'teamAlive'].includes(c.condition)
        || (other && c.condition === 'counter' && perOf(api, c.name) !== 'match');
      if (canOther) {
        row.append(sbSelect([['v', c.condition === 'team' ? 'a team' : 'a value'], ['o', `${swRole(other, ev)}'s`]], c.other !== undefined ? 'o' : 'v', (v) => {
          if (v === 'o') { delete c.value; c.other = other; } else { delete c.other; c.value = condDefault(api, c.condition).value; }
          api.commit({ rerender: true });
        }));
      }
      if (c.other === undefined) row.append(condValue(api, c));
    }
    row.append(sbX(remove));
    return row;
  }

  function condValue(api, c) {
    const set = (v) => { c.value = v; api.commit(); };
    switch (c.condition) {
      case 'team': return sbSeg([[1, 'Blue'], [2, 'Orange']], c.value, (v) => set(Number(v)), { small: true });
      case 'botType': return sbSelect([['', 'a human'], ...SCN_ARENA_BOTS.map((b) => [b, SW_BOT[b]])], c.value ?? '', set);
      case 'scenarioTag': return sbSelect([['', 'no role'], ...tagOptions(api)], c.value ?? '', set);
      case 'weapon': return sbSelect(SCN_HOLSTER_WEAPONS.filter((w) => w !== 'None').map((w) => [w, swWeapon(w)]), c.value, set);
      case 'playState': case 'previousPlayState': return sbSelect(SCN_PLAY_STATES.map((s) => [s, SW_CONDITION.playState.words[s]]), c.value, set);
      case 'objectType': return sbSelect([['crate', 'a crate']], c.value, set);
      case 'penalty': return sbSelect([['insideObject', 'inside an object']], c.value, set);
      case 'label': return labelPicker(c.value, set);
      default:
        return sbNum(c.value, { width: '80px', min: c.condition === 'marker' ? 0 : undefined, max: c.condition === 'marker' ? 49 : undefined, unit: SW_CONDITION[c.condition]?.unit || '' },
          (v) => { if (v !== undefined) set(v); });
    }
  }

  // Who an action reaches.
  const SB_WHO_KEYS = ['target', 'team', 'teamOf', 'teamBy', 'scenarioTag'];
  function whoOptions(api, ev, kind) {
    const roles = rolesOf(ev);
    const people = kind === 'chars' || kind === 'charsOpt' || kind === 'tally-char' || kind === 'xray';
    const out = [];
    if (kind === 'charsOpt') out.push(['', 'Everyone']);
    if (kind === 'teamOpt') out.push(['', 'Nobody: no winner']);
    if (people) {
      for (const r of roles) out.push([`target:${r}`, cap(swRole(r, ev))]);
      if (kind !== 'charsOpt') out.push(['target:everyone', 'Everyone']);
    }
    const teams = [['team:1', people ? 'Everyone on the blue team' : 'The blue team'], ['team:2', people ? 'Everyone on the orange team' : 'The orange team']];
    for (const r of roles) teams.push([`teamOf:${r}`, people ? `Everyone on ${swRole(r, ev)}'s team` : `${cap(swRole(r, ev))}'s team`]);
    teams.push(['teamBy:alive', people ? 'Everyone on the team with more players alive' : 'The team with more players alive']);
    out.push({ group: 'Teams', items: teams });
    if (people) {
      const tg = tagOptions(api);
      if (tg.length && kind !== 'xray') out.push({ group: 'By role', items: tg.map(([id, l]) => [`tag:${id}`, `Everyone with the role ${l}`]) });
      out.push({ group: 'Bots', items: [['target:npcs', 'Spawned bots']] });
      out.push({ group: 'A player slot', items: SB_SLOTS.map((n) => [`target:player${n}`, `Player ${n}`]) });
    }
    return out;
  }
  function whoValue(a) {
    if (a.scenarioTag !== undefined) return `tag:${a.scenarioTag}`;
    if (a.target !== undefined) return `target:${String(a.target).toLowerCase()}`;
    if (a.teamBy !== undefined) return `teamBy:${a.teamBy}`;
    if (a.teamOf !== undefined) return `teamOf:${String(a.teamOf).toLowerCase()}`;
    if (a.team !== undefined) return `team:${a.team}`;
    return '';
  }
  /** Keys in the order a person reads them: the action, who, then the rest. */
  function tidyAction(a) {
    const copy = { ...a };
    for (const k of Object.keys(a)) delete a[k];
    for (const k of ['action', ...SB_WHO_KEYS]) if (k in copy) a[k] = copy[k];
    for (const [k, v] of Object.entries(copy)) if (!(k in a)) a[k] = v;
  }
  function setWho(a, v) {
    for (const k of SB_WHO_KEYS) delete a[k];
    if (v) {
      const i = v.indexOf(':');
      const k = v.slice(0, i);
      const x = v.slice(i + 1);
      if (k === 'tag') a.scenarioTag = x;
      else if (k === 'team') a.team = Number(x);
      else a[k] = x;
    }
    tidyAction(a);
  }
  /** A tally's action names whoever the tally belongs to: nobody, a team, or people. */
  function fixCounterWho(api, a, ev) {
    const per = perOf(api, a.name);
    const roles = rolesOf(ev);
    if (per === 'match') { for (const k of SB_WHO_KEYS) delete a[k]; return; }
    if (per === 'team') {
      if (typeof a.target === 'string' && /^(attacker|victim|player)$/i.test(a.target) && a.teamOf === undefined) a.teamOf = a.target;
      delete a.target;
      delete a.scenarioTag;
      if (a.team === undefined && a.teamOf === undefined && a.teamBy === undefined) { if (roles[0]) a.teamOf = roles[0]; else a.team = 1; }
      tidyAction(a);
      return;
    }
    if (!SB_WHO_KEYS.some((k) => a[k] !== undefined)) a.target = roles[0] || 'everyone';
    tidyAction(a);
  }

  const SB_ACTION_DEFAULTS = {
    showGameMessage: { text: 'Something happened' }, showMessage: { text: 'Something happened' }, addScore: { points: 100 }, addTeamScore: { points: 100 },
    heal: { percent: 50 }, damage: { percent: 25, cause: 'Scenario' }, kill: { cause: 'Scenario' }, setHealth: { percent: 100 }, revive: { delay: 3 },
    setRespawn: { allowed: false }, setMatchTime: { seconds: 60 }, addMatchTime: { seconds: 30 }, spawnBot: { team: 2, type: 'SMG', count: 2 },
    addBot: { team: 2 }, removeBot: { team: 2 }, setBotParameters: { damageMultiplier: 1.5 }, setColor: { color: '#FF0000' },
    setXRay: { viewerTeam: 1, enabled: true }, setName: { scopeType: 'team', id: 1, name: 'Red' }, setSpectating: { spectating: true },
    setMapVisible: { visible: false }, setMapObject: { health: 100 },
  };
  /** A new action of kind `name`, keeping who it reached from `old` where that still makes sense. */
  function freshAction(api, name, ev, old) {
    const spec = SCN_ACTIONS[name];
    const a = { action: name };
    const roles = rolesOf(ev);
    if (spec.who === 'chars' || spec.who === 'charsOpt' || spec.who === 'xray') {
      const oldKind = SCN_ACTIONS[old?.action]?.who;
      if (old && ['chars', 'charsOpt', 'xray'].includes(oldKind)) for (const k of SB_WHO_KEYS) if (old[k] !== undefined) a[k] = old[k];
      if (name === 'setXRay') delete a.scenarioTag;
      if (spec.who !== 'charsOpt' && !SB_WHO_KEYS.some((k) => a[k] !== undefined)) a.target = roles[0] || 'everyone';
    }
    if (spec.who === 'team') { if (roles[0]) a.teamOf = roles[0]; else a.team = 1; }
    Object.assign(a, JSON.parse(JSON.stringify(SB_ACTION_DEFAULTS[name] || {})));
    if (spec.who === 'counter') {
      const names = Object.keys(counters(api));
      if (names.length) { a.name = names[0]; fixCounterWho(api, a, ev); }
    }
    tidyAction(a);
    return a;
  }

  function paramControl(api, a, k, ps, ev) {
    const set = (v, rerender = false) => { sbPut(a, k, v); api.commit({ rerender }); };
    const words = swParam(a.action, k);
    if (a.action === 'spawnBot' && k === 'type') return sbSelect(SCN_SPAWNBOT_TYPES.map((b) => [b, SW_BOT[b]]), a.type, (v) => set(v));
    if (k === 'team' && (ps.options || a.action === 'addBot' || a.action === 'removeBot')) {
      const opts = [[1, words.options?.[1] || 'Blue'], [2, words.options?.[2] || 'Orange']];
      if (!ps.req) opts.unshift(['', words.blank || 'Either']);
      return sbSeg(opts, a.team ?? '', (v) => set(v === '' ? undefined : Number(v)), { small: true });
    }
    if (a.action === 'setName' && k === 'scopeType') {
      return sbSeg([['team', 'A team'], ['player', 'A player slot']], a.scopeType, (v) => { a.scopeType = v; a.id = 1; api.commit({ rerender: true }); }, { small: true });
    }
    if (a.action === 'setName' && k === 'id') {
      return a.scopeType === 'player' ? sbSelect(Array.from({ length: 16 }, (_, i) => [i + 1, `Player ${i + 1}`]), a.id, (v) => set(Number(v)))
        : sbSeg([[1, 'Blue'], [2, 'Orange']], a.id, (v) => set(Number(v)), { small: true });
    }
    if ((a.action === 'addCounter' || a.action === 'resetCounter') && k === 'name') {
      const names = Object.keys(counters(api));
      if (!names.length) return sbEl('small', { className: 'warn' }, 'No tallies yet: add one under Tallies, below.');
      return sbSelect(names.map((n) => [n, `"${n}"`]), a.name ?? '', (v) => { a.name = v; fixCounterWho(api, a, ev); api.commit({ rerender: true }); });
    }
    if (k === 'color') {
      const isDef = a.color === 'default';
      const pick = sbEl('input', { type: 'color', className: 'sb-colour', value: /^#[0-9a-f]{6}$/i.test(a.color || '') ? a.color.toLowerCase() : '#ff0000' });
      pick.oninput = () => { a.color = pick.value.toUpperCase(); api.commit(); };
      pick.disabled = isDef;
      return sbEl('span', { className: 'sb-inline' }, sbSeg([[false, 'A colour'], [true, 'Their team colour']], isDef, (v) => {
        a.color = v === true || v === 'true' ? 'default' : pick.value.toUpperCase();
        api.commit({ rerender: true });
      }, { small: true }), pick);
    }
    if (a.action === 'setMapObject' && k === 'label') {
      const all = a.label === undefined;
      return sbEl('div', { className: 'sb-stack' }, sbSeg([[true, 'Every object'], [false, 'Objects with a label']], all, (v) => {
        if (v === true || v === 'true') delete a.label; else a.label = labels()[0] || 'label';
        api.commit({ rerender: true });
      }, { small: true }), all ? '' : labelPicker(a.label, (v) => { a.label = v; api.commit(); }));
    }
    if (a.action === 'showGameMessage' && k === 'where') {
      return sbSeg([['log', words.options.log], ['persistent', words.options.persistent]], a.where || 'log', (v) => {
        if (v === 'persistent') a.where = 'persistent';
        else { delete a.where; for (const x of ['heading', 'duration', 'priority']) delete a[x]; }
        api.commit({ rerender: true });
      }, { small: true });
    }
    if (a.action === 'setMatchTime' && k === 'seconds') return sbClock(a.seconds, { min: 0, max: 86400 }, (v) => set(v));
    if (ps.type === 'bool') {
      const o = words.options;
      return sbSeg([[true, o?.true || 'Yes'], [false, o?.false || 'No']], a[k], (v) => set(v === true || v === 'true', true), { small: true });
    }
    const optList = ps.options || (words.options && (ps.type === 'int' || ps.type === 'word') ? Object.keys(words.options).map((x) => (ps.type === 'int' ? Number(x) : x)) : null);
    if (optList) {
      const opts = optList.map((v) => [v, words.options?.[v] || String(v)]);
      if (!ps.req && ps.def === undefined) return sbSelect(opts, a[k] ?? '', (v) => set(v === '' ? undefined : ps.type === 'int' ? Number(v) : v, true), { blank: words.blank || '—' });
      return sbSeg(opts, a[k] ?? ps.def, (v) => set(ps.type === 'int' ? Number(v) : v, true), { small: true });
    }
    if (ps.type === 'points') {
      if (sbIsObj(a.points)) return sbEl('small', {}, 'By the kind of bot killed: see below.');
      return sbNum(a.points, { min: -1000000, max: 1000000, width: '100px', placeholder: '0' }, (v) => set(v));
    }
    if (ps.type === 'int' || ps.type === 'number') {
      const unit = k === 'percent' ? '%' : ['seconds', 'delay', 'duration'].includes(k) ? 's' : /Multiplier$/.test(k) ? '×' : '';
      return sbNum(a[k], { min: ps.min, max: ps.max, int: ps.type === 'int', unit, width: '90px', placeholder: ps.def !== undefined ? String(ps.def) : '' }, (v) => set(v));
    }
    return sbText(a[k], { max: ps.maxLen || 64, width: '100%' }, (v) => set(v === '' ? undefined : v));
  }

  function actionCard(api, t, a, i) {
    const ev = t.onEvent;
    const spec = SCN_ACTIONS[a.action];
    const w = SW_ACTION[a.action] || { label: a.action };
    const card = sbEl('div', { className: 'sb-action' });
    card.append(sbEl('div', { className: 'sb-item-head' },
      sbSelect(actionOptions(api, a.action), a.action, (v) => { t.actions[i] = freshAction(api, v, ev, a); api.commit({ rerender: true }); }),
      i > 0 ? sbEl('button', { type: 'button', className: 'sb-move', title: 'Do this one earlier', onclick: () => { [t.actions[i - 1], t.actions[i]] = [t.actions[i], t.actions[i - 1]]; api.commit({ rerender: true }); } }, '↑') : '',
      sbX(() => { t.actions.splice(i, 1); api.commit({ rerender: true }); }, 'Remove this')));
    if (!spec) { card.append(note('OpsForge does not know this action, so it is kept as written. Change it in The file.', 'warn')); return card; }
    const need = actionNeeds(api, a);
    if (need) card.append(sbEl('div', { className: 'sb-note warn' }, `${need.text} `, need.fix ? sbBtn(need.label, () => { need.fix(); api.commit({ rerender: true }); }, { kind: '' }) : ''));
    const paramRow = (k, ps) => {
      if (a.action === 'setXRay' && k !== 'enabled') return;
      if (a.action === 'spawnBot' && ['position', 'label', 'radius', 'minRadius'].includes(k)) return;
      if ((a.action === 'addScore' || a.action === 'addTeamScore') && ['counter', 'perCount', 'countFrom'].includes(k)) return;
      if (ps.persistentOnly && a.where !== 'persistent') return;
      if (a.action === 'setRespawn' && k === 'message' && a.allowed !== false) return;
      const pw = swParam(a.action, k);
      card.append(sbRow(pw.label, paramControl(api, a, k, ps, ev), { help: pw.help, className: 'compact' }));
    };
    const counterAction = a.action === 'addCounter' || a.action === 'resetCounter';
    if (counterAction) paramRow('name', spec.params.name);
    // Who.
    let kind = spec.who;
    if (kind === 'counter') { const per = perOf(api, a.name); kind = !per || per === 'match' ? 'none' : per === 'team' ? 'tally-team' : 'tally-char'; }
    if (kind !== 'none') {
      const label = kind === 'xray' ? 'Seen through walls' : kind === 'teamOpt' ? 'The round goes to' : kind === 'tally-team' ? 'Whose team' : kind === 'tally-char' ? 'Whose tally'
        : kind === 'team' ? 'To' : w.who === 'to' ? 'To' : w.who === 'for' ? 'For' : 'Who';
      card.append(sbRow(label, sbSelect(whoOptions(api, ev, kind === 'tally-team' ? 'team' : kind), whoValue(a), (v) => { setWho(a, v); api.commit({ rerender: true }); }), { className: 'compact' }));
      if ((a.target === 'npcs' || a.scenarioTag !== undefined) && modesOf(api).some((m) => SCN_TEAM_MODES.includes(m))) {
        const cur = a.team !== undefined ? `team:${a.team}` : a.teamOf !== undefined ? `teamOf:${String(a.teamOf).toLowerCase()}` : '';
        const opts = [['', 'on either team'], ['team:1', 'on the blue team'], ['team:2', 'on the orange team'], ...rolesOf(ev).map((r) => [`teamOf:${r}`, `on ${swRole(r, ev)}'s team`])];
        card.append(sbRow('Only those', sbSelect(opts, cur, (v) => {
          delete a.team;
          delete a.teamOf;
          if (v.startsWith('team:')) a.team = Number(v.slice(5)); else if (v) a.teamOf = v.slice(7);
          tidyAction(a);
          api.commit();
        }), { className: 'compact' }));
      }
    }
    if (a.action === 'setXRay') {
      const vv = a.viewer !== undefined ? `viewer:${String(a.viewer).toLowerCase()}` : a.viewerTeam !== undefined ? `viewerTeam:${a.viewerTeam}`
        : a.viewerTeamOf !== undefined ? `viewerTeamOf:${String(a.viewerTeamOf).toLowerCase()}` : '';
      const roles = rolesOf(ev);
      const opts = [...roles.map((r) => [`viewer:${r}`, cap(swRole(r, ev))]), ['viewer:everyone', 'Everyone'], ['viewerTeam:1', 'The blue team'], ['viewerTeam:2', 'The orange team'],
        ...roles.map((r) => [`viewerTeamOf:${r}`, `${cap(swRole(r, ev))}'s team`]), { group: 'A player slot', items: SB_SLOTS.map((n) => [`viewer:player${n}`, `Player ${n}`]) }];
      card.append(sbRow('Whose headset sees them', sbSelect(opts, vv, (v) => {
        delete a.viewer;
        delete a.viewerTeam;
        delete a.viewerTeamOf;
        const at = v.indexOf(':');
        const k = v.slice(0, at);
        a[k] = k === 'viewerTeam' ? Number(v.slice(at + 1)) : v.slice(at + 1);
        api.commit();
      }), { className: 'compact' }));
    }
    for (const [k, ps] of Object.entries(spec.params)) if (!(counterAction && k === 'name')) paramRow(k, ps);
    if (a.action === 'spawnBot') card.append(sbRow('Where', positionEditor(api, () => a, () => a, { allowRoles: true, ev }), { className: 'compact' }));
    if (a.action === 'addScore' || a.action === 'addTeamScore') {
      const busy = sbIsObj(a.points) || a.counter !== undefined;
      card.append(more(`pts-${idOf(a)}`, `More: points by the kind of bot, or by a tally${busy ? ' · set' : ''}`, (m) => {
        m.append(sbRow('Points', sbSeg([[false, 'One number'], [true, 'By the kind of bot killed']], sbIsObj(a.points), (v) => {
          const on = v === true || v === 'true';
          a.points = on ? { default: typeof a.points === 'number' ? a.points : 100 } : (sbIsObj(a.points) && typeof a.points.default === 'number' ? a.points.default : 100);
          api.commit({ rerender: true });
        }, { small: true }), { help: 'Read against whoever the event\'s victim is. "Anyone else" covers the rest, humans included.', className: 'compact' }));
        if (sbIsObj(a.points)) {
          const grid = sbEl('div', { className: 'sb-grid' });
          for (const b of ['default', ...SCN_ARENA_BOTS]) {
            grid.append(sbEl('label', { className: 'sb-inline' }, b === 'default' ? 'Anyone else' : SW_BOT[b], sbNum(a.points[b], { min: -1000000, max: 1000000, width: '80px', placeholder: '—' }, (v) => {
              sbPut(a.points, b, v);
              api.commit();
            })));
          }
          m.append(grid);
        }
        const names = Object.keys(counters(api));
        m.append(sbRow('Times a tally', sbSelect(names.map((n) => [n, `"${n}"`]), a.counter ?? '', (v) => {
          if (v) { a.counter = v; if (!a.perCount) a.perCount = 10; } else { delete a.counter; delete a.perCount; delete a.countFrom; }
          api.commit({ rerender: true });
        }, { blank: names.length ? 'No' : 'No (there are no tallies)' }), { help: 'Pays "for each count" × (the tally − "counting from" + 1), from each one paid\'s own tally.', className: 'compact' }));
        if (a.counter !== undefined) {
          m.append(sbRow(swParam(a.action, 'perCount').label, sbNum(a.perCount, { width: '90px' }, (v) => { sbPut(a, 'perCount', v); api.commit(); }), { className: 'compact' }));
          m.append(sbRow(swParam(a.action, 'countFrom').label, sbNum(a.countFrom, { width: '90px', placeholder: '1' }, (v) => { sbPut(a, 'countFrom', v); api.commit(); }), { className: 'compact' }));
          if (a.action === 'addTeamScore' && a.teamOf === undefined) m.append(note('For a team, this needs "To" set to someone\'s team.', 'warn'));
        }
      }));
    }
    return card;
  }

  /** The event changed: drop what the new one cannot have, and move people to the ones it has. */
  function changeEvent(api, t, v) {
    const roles = rolesOf(v);
    const fit = (r) => {
      const s = String(r).toLowerCase();
      return s === 'everyone' || s === 'npcs' || /^player\d+$/.test(s) || roles.includes(s) ? r : roles[0];
    };
    t.onEvent = v;
    if (Array.isArray(t.conditions)) {
      t.conditions = t.conditions.filter((c) => { const s = SCN_CONDITIONS[c?.condition]; return !s || s.kind !== 'event' || s.events.includes(v); });
      for (const c of t.conditions) {
        if (!sbIsObj(c)) continue;
        if (c.role !== undefined) { const r = fit(c.role); if (r === undefined) delete c.role; else c.role = r; }
        if (c.other !== undefined) {
          const r = fit(c.other);
          if (r === undefined || r === c.role) { delete c.other; Object.assign(c, { value: condDefault(api, c.condition).value }); } else c.other = r;
        }
      }
      if (!t.conditions.length) delete t.conditions;
    }
    for (const a of sbArr(t.actions)) {
      if (!sbIsObj(a)) continue;
      for (const k of ['target', 'teamOf', 'viewer', 'viewerTeamOf', 'position']) {
        if (typeof a[k] !== 'string') continue;
        if (k === 'position' && ['modeDefault', 'random', 'label'].includes(a[k])) continue;
        const r = fit(a[k]);
        if (r !== undefined) { a[k] = r; continue; }
        delete a[k];
        if (k === 'target') a.target = 'everyone';
        if (k === 'teamOf') a.team = 1;
        if (k === 'viewer') a.viewer = 'everyone';
        if (k === 'viewerTeamOf') a.viewerTeam = 1;
      }
      tidyAction(a);
    }
    if (v !== 'MarkerRead') delete t.interval; else if (t.interval === undefined) t.interval = 3;
    if (t.during !== undefined) {
      const E = SCN_EVENTS[v] || {};
      if ((E.matchOnly && t.during !== 'match') || (E.noMatch && t.during === 'match')) delete t.during;
    }
  }

  // What the check says about one event, in plain words, and the click that settles it where one does.
  const SB_EVENT_SAYS = [
    [/^GameEnd arrives in the lobby/, 'This happens back in the lobby, about 4 s after the match, where these actions do nothing.', 'asEnds'],
    [/^MatchTimeChanged fires every second/, 'The clock moves every second, so once it passes the mark this runs every second after it.', 'once'],
    [/^MarkerRead also reads the map's own markers/, 'Headsets also see the markers the map is lined up on, so say which marker this is for.', 'marker'],
    [/causes its own event/, 'This causes the very thing it waits for, so it repeats until something stops it.', 'once'],
    [/^Never revive on PlayerRespawned/, 'Bringing someone back sets this off again, over and over: use another event.', ''],
    [/^addScore needs "scoring"/, 'An event gives a player points, which only works when your events give every point in every mode (Scoring and winning).', ''],
    [/^endRound needs a 'rounds' block/, 'An event ends the round, which needs every mode played in rounds (Scoring and winning).', ''],
  ];
  const sbSaid = (e) => SB_EVENT_SAYS.find(([re]) => re.test(e.message))?.[1] || e.message;
  const SB_EVENT_FIX = {
    asEnds: { label: 'Run it as the match ends', run: (api, t) => {
      changeEvent(api, t, 'PlayStateChanged');
      t.conditions = [...sbArr(t.conditions).filter((c) => c?.condition !== 'previousPlayState'), { condition: 'previousPlayState', value: 'LEVEL' }];
    } },
    once: { label: 'Only once a match', run: (api, t) => { t.maxRuns = 1; } },
    marker: { label: 'Only for one marker', run: (api, t) => { t.conditions = [...sbArr(t.conditions), { condition: 'marker', ...condDefault(api, 'marker') }]; } },
  };
  function eventTold(api, i) {
    const r = api.result || {};
    const at = `triggers[${i}]`;
    const mine = (e) => { const p = String(e?.path || ''); return p === at || p.startsWith(`${at}.`) || p.startsWith(`${at}[`); };
    const out = [];
    for (const [list, bad] of [[sbArr(r.errors), true], [sbArr(r.warnings), false]]) {
      for (const e of list.filter(mine)) {
        const hit = SB_EVENT_SAYS.find(([re]) => re.test(e.message));
        out.push({ bad, text: hit ? hit[1] : e.message, fix: hit?.[2] || '' });
      }
    }
    return out;
  }

  function triggerCard(api, t, i) {
    const d = api.doc;
    const list = d.triggers;
    const open = bst.open.has(t);
    const redo = () => api.commit({ rerender: true });
    const card = sbEl('div', { className: 'sb-event' + (open ? ' open' : '') });
    const tools = sbEl('span', { className: 'sb-tools' },
      sbBtn(open ? 'Done' : 'Change', () => { if (open) bst.open.delete(t); else bst.open.add(t); api.rerender(); }, { kind: open ? '' : 'ghost' }),
      i > 0 ? sbEl('button', { type: 'button', className: 'sb-move', title: 'Move up: events on the same thing run from the top', onclick: () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; redo(); } }, '↑') : '',
      i < list.length - 1 ? sbEl('button', { type: 'button', className: 'sb-move', title: 'Move down', onclick: () => { [list[i + 1], list[i]] = [list[i], list[i + 1]]; redo(); } }, '↓') : '',
      sbEl('button', { type: 'button', className: 'sb-move', title: 'Make a copy', onclick: () => { const c = JSON.parse(JSON.stringify(t)); list.splice(i + 1, 0, c); bst.open.add(c); redo(); } }, '⧉'),
      sbX(() => { list.splice(i, 1); if (!list.length) delete d.triggers; redo(); }, 'Remove this event'));
    const says = sbEl('p', { className: 'sb-says' }, swSayTrigger(t));
    const told = eventTold(api, i);
    card.append(sbEl('div', { className: 'sb-item-head' }, says, tools));
    if (!open) {
      if (told.length) card.append(sbEl('small', { className: told.some((x) => x.bad) ? 'bad' : 'warn' }, told.some((x) => x.bad) ? 'Needs changing before the Manager takes it: Change shows what.' : 'Worth a look: Change shows why.'));
      return card;
    }
    // The sentence follows what is typed and picked inside without redrawing the card.
    const resay = () => { says.textContent = swSayTrigger(t); };
    for (const e of ['input', 'change', 'click']) card.addEventListener(e, resay);
    if (bst.scrollTo === t) {
      // The step may be drawn twice in one go: scroll to whichever card is on the page once it is done.
      card.dataset.scrollMe = '1';
      setTimeout(() => {
        if (bst.scrollTo !== t) return;
        bst.scrollTo = null;
        document.querySelector('.sb-event[data-scroll-me]')?.scrollIntoView({ block: 'start' });
      }, 0);
    }
    const ev = t.onEvent;
    const inner = sbEl('div', { className: 'sb-event-body' });
    for (const said of told) {
      const fix = said.fix && SB_EVENT_FIX[said.fix];
      inner.append(sbEl('div', { className: `sb-note ${said.bad ? 'bad' : 'warn'}` }, `${said.text} `,
        fix ? sbBtn(fix.label, () => { fix.run(api, t); redo(); }, { kind: '' }) : ''));
    }
    inner.append(sbRow('When', sbSelect(eventOptions(api, ev), ev, (v) => { changeEvent(api, t, v); redo(); }), { className: 'compact', help: SW_EVENT[ev]?.modes ? `Happens only in ${SW_EVENT[ev].modes.map((m) => SW_MODE_NAME[m]).join(' and ')}.` : '' }));
    const cbox = sbEl('div', { className: 'sb-stack' });
    sbArr(t.conditions).forEach((c, j) => {
      if (sbIsObj(c)) cbox.append(condRow(api, c, ev, { remove: () => { t.conditions.splice(j, 1); if (!t.conditions.length) delete t.conditions; redo(); } }));
    });
    cbox.append(sbBtn('+ Only if…', () => { t.conditions = sbArr(t.conditions); t.conditions.push(newCond(api, ev)); redo(); }));
    inner.append(sbRow('Only if', cbox, { className: 'compact', help: sbArr(t.conditions).length > 1 ? 'All of them. For "either", write two events.' : '' }));
    const abox = sbEl('div', { className: 'sb-stack' });
    sbArr(t.actions).forEach((a, j) => { if (sbIsObj(a)) abox.append(actionCard(api, t, a, j)); });
    abox.append(sbSelect(actionOptions(api), '', (v) => { if (!v) return; t.actions = sbArr(t.actions); t.actions.push(freshAction(api, v, ev)); redo(); }, { blank: '+ Then…' }));
    inner.append(sbRow('Then', abox, { className: 'compact', help: sbArr(t.actions).length > 1 ? 'In this order.' : '' }));
    const busy = [t.maxRuns, t.delay, t.during].filter((x) => x !== undefined).length;
    inner.append(more(`often-${idOf(t)}`, `How often, and when${busy ? ` · ${busy} set` : ''}`, (m) => {
      const runs = !t.maxRuns ? 'every' : t.maxRuns === 1 ? 'once' : 'n';
      m.append(sbRow('How often', sbEl('div', { className: 'sb-stack' },
        sbSeg([['every', 'Every time'], ['once', 'Once a match'], ['n', 'At most…']], runs, (v) => { if (v === 'every') delete t.maxRuns; else t.maxRuns = v === 'once' ? 1 : 3; redo(); }, { small: true }),
        runs === 'n' ? sbNum(t.maxRuns, { min: 2, unit: 'times a match', width: '70px' }, (v) => { if (v !== undefined) { t.maxRuns = v; api.commit(); } }) : ''), { className: 'compact' }));
      m.append(sbRow('Wait first', sbNum(t.delay, { min: 0, unit: 's', placeholder: '0', width: '80px' }, (v) => { sbPut(t, 'delay', v || undefined); api.commit(); }),
        { help: 'Seconds between the event and the actions. "Only if" is checked when it happens.', className: 'compact' }));
      if (ev === 'MarkerRead') {
        m.append(sbRow('At most every', sbNum(t.interval, { min: 1, unit: 's', placeholder: '3', width: '80px' }, (v) => { sbPut(t, 'interval', v); api.commit(); }),
          { help: 'Needed here: a marker in view is seen many times a second.', className: 'compact' }));
      }
      const E = SCN_EVENTS[ev] || {};
      if (api.manager >= SCN_MANAGER_LATEST && !E.matchOnly) {
        const opts = [['', `As usual (${E.during === 'always' ? 'in the lobby and the match' : 'in the match'})`]];
        if (!E.noMatch) opts.push(['match', 'Only in the match']);
        opts.push(['lobby', 'Only outside the match'], ['always', 'In the lobby and the match']);
        m.append(sbRow('Can happen', sbSelect(opts, t.during ?? '', (v) => { sbPut(t, 'during', v || undefined); api.commit(); }), { className: 'compact' }));
      }
    }));
    card.append(inner);
    return card;
  }

  // Tallies.
  const resetsOf = (def) => (Array.isArray(def.reset) ? def.reset : sbIsObj(def.reset) ? [def.reset] : []);
  const writeResets = (def, list) => { if (!list.length) delete def.reset; else def.reset = list.length === 1 ? list[0] : list; };
  const newHook = (ev, per) => ({ onEvent: ev, ...(per === 'match' ? {} : { role: rolesOf(ev)[0] || 'player1' }) });

  /** A hook: the event, whose tally it moves, and "only if". */
  function hookEditor(api, def, h, { remove, blank }) {
    const per = def.per || 'character';
    const ev = h.onEvent;
    const box = sbEl('div', { className: 'sb-stack' });
    const line = sbEl('div', { className: 'sb-sentence' }, sbSelect(eventOptions(api, ev, { hook: true }), ev, (v) => {
      if (!v) { remove(); return; }
      h.onEvent = v;
      if (per !== 'match') {
        const s = String(h.role || '').toLowerCase();
        if (!(/^player\d+$/.test(s) || (per === 'character' && (s === 'everyone' || s === 'npcs')) || rolesOf(v).includes(s))) h.role = rolesOf(v)[0] || 'player1';
      }
      if (Array.isArray(h.conditions)) {
        h.conditions = h.conditions.filter((c) => { const s = SCN_CONDITIONS[c?.condition]; return !s || s.kind !== 'event' || s.events.includes(v); });
        if (!h.conditions.length) delete h.conditions;
      }
      api.commit({ rerender: true });
    }, blank ? { blank } : {}));
    if (per !== 'match') {
      const roles = rolesOf(ev);
      const opts = roles.map((r) => [r, cap(swRole(r, ev))]);
      if (per === 'character') opts.push(['everyone', 'Everyone'], ['npcs', 'Spawned bots']);
      opts.push({ group: 'A player slot', items: SB_SLOTS.map((n) => [`player${n}`, `Player ${n}`]) });
      line.append(sbEl('span', {}, per === 'team' ? 'for the team of' : 'for'), sbSelect(opts, h.role ?? (roles.length === 1 ? roles[0] : ''), (v) => { h.role = v; api.commit({ rerender: true }); }));
    }
    if (!blank) line.append(sbX(remove));
    box.append(line);
    sbArr(h.conditions).forEach((c, j) => {
      if (sbIsObj(c)) box.append(condRow(api, c, ev, { remove: () => { h.conditions.splice(j, 1); if (!h.conditions.length) delete h.conditions; api.commit({ rerender: true }); } }));
    });
    box.append(sbBtn('+ Only if…', () => { h.conditions = sbArr(h.conditions); h.conditions.push(newCond(api, ev)); api.commit({ rerender: true }); }));
    return box;
  }

  /** A tally's `per` changed: the actions, conditions and win conditions that use it follow. */
  function fixTallyUses(api, name) {
    const d = api.doc;
    const per = perOf(api, name);
    for (const t of sbArr(d.triggers)) {
      if (!sbIsObj(t)) continue;
      for (const a of sbArr(t.actions)) if (sbIsObj(a) && (a.action === 'addCounter' || a.action === 'resetCounter') && a.name === name) fixCounterWho(api, a, t.onEvent);
      for (const c of sbArr(t.conditions)) {
        if (!sbIsObj(c) || c.condition !== 'counter' || c.name !== name) continue;
        if (per === 'match') { delete c.role; delete c.team; if (c.other !== undefined) { delete c.other; c.value = 1; } }
        if (per === 'character') delete c.team;
      }
    }
    const def = counters(api)[name];
    for (const h of [def.add, ...resetsOf(def)]) {
      if (!sbIsObj(h)) continue;
      if (per === 'match') delete h.role;
      else if (h.role === undefined || (per === 'team' && /^(everyone|npcs)$/i.test(h.role))) h.role = rolesOf(h.onEvent)[0] || 'player1';
    }
    for (const sec of Object.values(sbIsObj(d.modes) ? d.modes : {})) {
      const walk = (w) => {
        if (!sbIsObj(w)) return;
        if (sbIsGroup(w)) { sbGroupList(w).forEach(walk); return; }
        if (w.condition !== 'counter' || w.name !== name) return;
        if (per === 'match') delete w.team; else if (w.team === undefined) w.team = 'self';
      };
      walk(sec?.winConditions);
    }
  }

  function counterCard(api, name, def) {
    const d = api.doc;
    const redo = () => api.commit({ rerender: true });
    const card = sbEl('div', { className: 'sb-item' });
    const nameBox = sbEl('input', { type: 'text', value: name, maxLength: 48, style: 'width:180px', title: 'Rename it: every event that uses it follows' });
    nameBox.onchange = () => {
      const v = nameBox.value.trim();
      if (!v || v === name) { nameBox.value = name; return; }
      if (!/^[A-Za-z0-9_-]+$/.test(v)) { toast('A tally\'s name is letters, digits, - and _.', true); nameBox.value = name; return; }
      if (!swRenameCounter(d, name, v)) { toast(`There is already a tally called "${v}".`, true); nameBox.value = name; return; }
      redo();
    };
    const used = JSON.stringify([d.triggers, d.modes]).includes(`"${name}"`);
    const confirming = bst.confirm?.kind === 'tally' && bst.confirm.name === name;
    const drop = () => { delete d.counters[name]; if (!Object.keys(d.counters).length) delete d.counters; bst.confirm = null; redo(); };
    card.append(sbEl('div', { className: 'sb-item-head' }, sbEl('b', {}, 'Tally'), nameBox,
      sbX(() => { if (used && !confirming) { bst.confirm = { kind: 'tally', name }; api.rerender(); return; } drop(); }, 'Remove this tally')));
    if (confirming) {
      card.append(sbEl('div', { className: 'sb-confirm' }, 'Events still use it, and will need changing. Remove it anyway?',
        sbBtn('Remove', drop, { kind: '' }), sbBtn('Keep it', () => { bst.confirm = null; api.rerender(); })));
    }
    const says = sbEl('p', { className: 'sb-says' }, swSayCounter(name, def));
    for (const e of ['input', 'change', 'click']) card.addEventListener(e, () => { says.textContent = swSayCounter(name, def); });
    card.append(says);
    card.append(sbRow('Kept', sbSeg([['', 'For each player and bot'], ['team', 'For each team'], ['match', 'One for the whole match']], def.per ?? '', (v) => {
      sbPut(def, 'per', v || undefined);
      if (!v && !sbIsObj(def.add)) def.add = { onEvent: 'PlayerKill', role: 'attacker' };
      fixTallyUses(api, name);
      redo();
    }, { small: true }), { className: 'compact' }));
    const per = def.per || 'character';
    if (sbIsObj(def.add)) {
      card.append(sbRow('Goes up by 1 when', hookEditor(api, def, def.add, { remove: () => { delete def.add; redo(); }, blank: per === 'character' ? undefined : 'Only when an event adds to it' }), { className: 'compact' }));
    } else {
      card.append(sbRow('Goes up by 1 when', sbSelect(eventOptions(api, '', { hook: true }), '', (v) => { if (v) { def.add = newHook(v, per); redo(); } }, { blank: 'Only when an event adds to it ("Add to a tally")' }), { className: 'compact' }));
    }
    const resets = resetsOf(def);
    const rbox = sbEl('div', { className: 'sb-stack' });
    resets.forEach((h, j) => {
      if (sbIsObj(h)) rbox.append(hookEditor(api, def, h, { remove: () => { writeResets(def, resets.filter((_, k) => k !== j)); redo(); } }));
    });
    rbox.append(sbSelect(eventOptions(api, '', { hook: true }), '', (v) => { if (v) { writeResets(def, [...resets, newHook(v, per)]); redo(); } }, { blank: '+ Back to 0 when…' }));
    card.append(sbRow('Back to 0 when', rbox, { className: 'compact', help: 'Every tally is back to 0 when the match starts.' }));
    card.append(more(`tally-${name}`, 'More settings', (m) => {
      m.append(sbRow('Forgotten after', sbNum(def.resetAfterSeconds, { min: 0, int: false, unit: 's', placeholder: 'never', width: '90px' }, (v) => { sbPut(def, 'resetAfterSeconds', v || undefined); api.commit(); }),
        { help: 'Reads 0 again once it has not gone up for this long.', className: 'compact' }));
      m.append(sbRow('Stops at', sbNum(def.max, { min: 0, max: 1000, placeholder: '1000', width: '90px' }, (v) => { sbPut(def, 'max', v || undefined); api.commit(); }), { className: 'compact' }));
    }));
    return card;
  }

  // ---- step: events -----------------------------------------------------------------------------
  function stepEvents(body, api) {
    const d = api.doc;
    head(body, 'Events', 'When something happens in the match, and only if something is true, do something: show a message, give points, spawn bots, end the match. Start from a ready-made one, or write your own.');
    const list = sbArr(d.triggers);
    const fitting = SW_RECIPES.filter((r) => swRecipeFits(r, d, api.manager));
    const others = SW_RECIPES.filter((r) => !fitting.includes(r));
    const recipeList = (m, recipes) => {
      for (const g of [...new Set(recipes.map((r) => r.group))]) {
        m.append(sbEl('h5', {}, g));
        for (const r of recipes.filter((x) => x.group === g)) {
          const fits = swRecipeFits(r, d, api.manager);
          const why = fits ? '' : r.since && api.manager < r.since ? 'Needs the newer Manager (About → More settings).'
            : r.ownsScoring ? `Only when every mode is ${r.modes.map((x) => SW_MODE_NAME[x]).join(', ')}.`
              : `For ${r.modes.map((x) => SW_MODE_NAME[x]).join(', ')}.`;
          const add = sbBtn('+ Add', () => {
            swAddRecipe(d, r.id, curMode(api));
            api.commit({ rerender: true });
            toast(`Added "${r.name}". It is under Your events, ready to change.`);
          }, { kind: fits ? '' : 'ghost' });
          add.disabled = !fits;
          m.append(sbEl('div', { className: 'sb-recipe' + (fits ? '' : ' off') },
            sbEl('div', {}, sbEl('b', {}, r.name), sbEl('small', {}, r.note), why ? sbEl('small', { className: 'warn' }, why) : ''), add));
        }
      }
    };
    body.append(more('recipes', `Ready-made events (${fitting.length})`, (m) => {
      recipeList(m, fitting);
      if (others.length) m.append(more('recipes-other', `Not for this scenario (${others.length})`, (o) => recipeList(o, others)));
    }, { open: bst.more.has('recipes') || !list.length }));
    body.append(sbEl('h4', {}, `Your events${list.length ? ` (${list.length})` : ''}`));
    if (!list.length) body.append(note('None yet. Add a ready-made one above, or write your own.'));
    list.forEach((t, i) => body.append(sbIsObj(t) ? triggerCard(api, t, i) : note(`Event ${i + 1} is not something OpsForge can show; change it in The file.`, 'warn')));
    body.append(sbEl('div', { className: 'sb-add' }, sbBtn('+ Write a new event', () => {
      d.triggers = sbArr(d.triggers);
      const t = { onEvent: 'GameStart', actions: [{ action: 'showGameMessage', text: 'Good luck' }] };
      d.triggers.push(t);
      bst.open.add(t);
      bst.scrollTo = t;
      api.commit({ rerender: true });
    }, { kind: '' })));
    if (list.length > 1) body.append(note('Events on the same thing run from the top down, except that one whose first step is "Add to a tally" runs before the rest.', 'small'));

    body.append(sbEl('h4', {}, 'Tallies'),
      note('A tally counts something, such as kills since a player last died or flags a team has taken, for your events and win conditions to read.'));
    for (const [n, def] of Object.entries(counters(api))) if (sbIsObj(def)) body.append(counterCard(api, n, def));
    const nameBox = sbEl('input', { type: 'text', placeholder: 'kills, streak, flagsTaken…', maxLength: 48, style: 'width:200px' });
    const addTally = () => {
      const n = nameBox.value.trim();
      if (!/^[A-Za-z0-9_-]+$/.test(n)) { toast('A tally\'s name is letters, digits, - and _.', true); nameBox.focus(); return; }
      if (counters(api)[n]) { toast(`There is already a tally called "${n}".`, true); return; }
      d.counters = sbIsObj(d.counters) ? d.counters : {};
      d.counters[n] = { add: { onEvent: 'PlayerKill', role: 'attacker' } };
      api.commit({ rerender: true });
    };
    nameBox.onkeydown = (e) => { if (e.key === 'Enter') addTally(); };
    body.append(sbEl('div', { className: 'sb-add' }, nameBox, sbBtn('+ Add the tally', addTally)));
  }

  // ---- step: review -----------------------------------------------------------------------------
  const STEP_LABEL = {
    about: 'About', modes: 'Game modes', match: 'The match', weapons: 'Weapons', players: 'Teams and players', bots: 'Bots',
    scoring: 'Scoring and winning', events: 'Events', themes: 'Themes', look: 'Look', playtest: 'Try it', review: 'Review', json: 'The file',
  };
  function goTo(api, step, mode) { if (mode) bst.mode = mode; api.go(step); }

  function stepReview(body, api) {
    const d = api.doc;
    const r = api.result || {};
    head(body, 'Review', 'Everything this scenario sets, on one page. Change it here, or go back to its step.');
    const box = sbEl('div', { className: 'sb-problems' });
    const errors = sbArr(r.errors);
    const warnings = sbArr(r.warnings);
    if (r.ok) box.append(sbEl('p', { className: 'sb-ok' }, `✓ The Manager will accept it.${warnings.length ? ` ${warnings.length} thing${warnings.length === 1 ? '' : 's'} worth a look:` : ''}`));
    else box.append(sbEl('p', { className: 'sb-bad' }, `✗ The Manager would refuse it${errors.length > 1 ? ` (${errors.length} problems; it shows the first)` : ''}:`));
    for (const [kind, items] of [['bad', errors], ['warn', warnings]]) {
      for (const e of items.slice(0, 20)) {
        const at = swPathStep(e.path);
        box.append(sbEl('div', { className: `sb-problem ${kind}` }, sbEl('span', {}, sbSaid(e)), e.path ? sbEl('small', {}, e.path) : '',
          sbBtn(`Go to ${STEP_LABEL[at.step] || at.step}`, () => goTo(api, at.step, at.mode))));
      }
    }
    body.append(box);
    body.append(sbEl('div', { className: 'sb-add' },
      sbBtn('Save file', () => api.saveFile(), { kind: '', title: 'Download the .json for the Manager: Library → Scenarios → Add scenario' }),
      sbBtn(api.modId ? 'Update on mod.io…' : 'Publish to mod.io…', () => api.openPublishDialog()),
      sbBtn('See the file', () => api.go('json'))));
    body.append(sbEl('div', { className: 'sb-modebar' }, sbEl('span', {}, 'Show'),
      sbSeg([[false, 'What you changed'], [true, 'Every setting']], bst.all, (v) => { bst.all = v === true || v === 'true'; api.rerender(); return false; }, { small: true })));
    const line = (text, step, mode, before) => sbEl('div', { className: 'sb-line' }, sbEl('span', {}, text),
      sbEl('button', { type: 'button', className: 'sb-edit', onclick: () => { before?.(); goTo(api, step, mode); } }, 'Change'));

    // About.
    body.append(sbEl('h4', {}, 'About'));
    body.append(line(`"${d.name || 'Unnamed'}"${d.title ? `, shown as "${d.title}"` : ''}${d.author ? `, by ${d.author}` : ''}.`, 'about'));
    if (d.description) body.append(line(d.description, 'about'));

    // Each mode.
    const modes = modesOf(api);
    if (!modes.length) body.append(line('For any mode: it only adds its events and its look.', 'modes'));
    for (const mode of modes) {
      const sec = sbIsObj(d.modes[mode]) ? d.modes[mode] : {};
      body.append(sbEl('h4', {}, SW_MODE_NAME[mode]));
      const rules = sbIsObj(sec.rules) ? sec.rules : {};
      const setIn = (id) => swRuleFamily(id).some((k) => k in rules);
      let shown = 0;
      for (const step of ['match', 'weapons', 'bots']) {
        for (const id of swRulesFor(step, mode)) {
          if (!bst.all && !setIn(id)) continue;
          body.append(ruleRow(api, mode, id, { compact: true, idle: swRuleIdle(mode, id, sec) }));
          shown++;
        }
      }
      if (!shown) body.append(line('Rules: the game\'s defaults.', 'match', mode));
      for (const s of sbArr(sec.scopes)) if (sbIsObj(s)) body.append(line(swSayScope(s, mode), 'players', mode));
      const wb = blockOf(api, 'weapons', mode);
      if (wb && sbIsObj(wb.settings)) {
        for (const [wp, set] of Object.entries(wb.settings)) {
          if (!sbIsObj(set)) continue;
          body.append(line(`${swWeapon(wp)}: ${Object.entries(set).map(([k, v]) => `${(SW_WEAPON_SETTING[k]?.label || k).toLowerCase()} ${v === true ? 'on' : v}`).join(', ')}.`, 'weapons', mode));
        }
      }
      const bb = blockOf(api, 'bots', mode);
      if (bb && sbIsObj(bb.settings)) {
        for (const [g, set] of Object.entries(bb.settings)) {
          if (!sbIsObj(set)) continue;
          body.append(line(`${SW_BOT_GROUP[g] || g}: ${Object.entries(set).map(([k, v]) => `${(SW_BOT_PARAM[k]?.label || k).toLowerCase()} ×${v}`).join(', ')}.`, 'bots', mode));
        }
      }
      if (mode === 'Survival' && (bst.all || sec.waves !== undefined)) {
        const w = sec.waves;
        const n = sbIsObj(w?.waves) ? Object.keys(w.waves).length : 0;
        body.append(line(!sbIsObj(w) ? 'Waves: the game\'s own.' : `Waves: ${w.overrideWaves === true ? 'your own design' : 'the game\'s, with your numbers'}${sbArr(w.scaler).length ? `, growing ${sbArr(w.scaler).length} way${sbArr(w.scaler).length === 1 ? '' : 's'}` : ''}${n ? `, ${n} written out` : ''}.`, 'bots', mode));
      }
      const sc = sec.scoring;
      if (bst.all || sc !== undefined) {
        body.append(line(!sbIsObj(sc) ? 'Points: the mode\'s own.' : sc.overrideScoring === true ? 'Points: only from your events.'
          : `Points: ${[sc.kill !== undefined ? (sbIsObj(sc.kill) ? 'a kill by the kind of bot' : `${sc.kill} a kill`) : '', sc.death !== undefined ? `${sc.death} a death` : '', sc.wave !== undefined ? `${sc.wave} a cleared wave` : ''].filter(Boolean).join(', ')}.`, 'scoring', mode));
      }
      if (sbIsObj(sec.rounds)) {
        const st = sbArr(sec.rounds.standing).map((x) => SW_STANDING[x]?.toLowerCase() || x);
        body.append(line(`In ${sec.rounds.count ?? 'event-ended'} rounds, ranked by ${st.length ? st.join(', then ') : 'rounds won, then points'}.`, 'scoring', mode));
      }
      if (bst.all || sec.overrideMatchEnd === true) body.append(line(sec.overrideMatchEnd === true ? 'Ends only when an event ends it.' : 'Ends the mode\'s own way.', 'scoring', mode));
      if (mode !== 'FreeForAll' && (bst.all || sec.winConditions !== undefined)) {
        body.append(line(sec.winConditions === undefined ? 'Wins: the usual way.' : `Wins: ${swSayWin(sec.winConditions)}${sec.fallbackToModeWinner === true ? '; if nobody does, the usual way' : ''}.`, 'scoring', mode));
      }
    }

    // Events and tallies.
    const list = sbArr(d.triggers);
    body.append(sbEl('h4', {}, `Events (${list.length})`));
    if (!list.length) body.append(line('None.', 'events'));
    for (const t of list) if (sbIsObj(t)) body.append(line(swSayTrigger(t), 'events', null, () => bst.open.add(t)));
    for (const [n, def] of Object.entries(counters(api))) body.append(line(swSayCounter(n, def), 'events'));

    // The look.
    const themes = sbIsObj(d.themes) ? Object.keys(d.themes) : [];
    if (bst.all || themes.length || d.theme !== undefined || d.skinThemes !== undefined || d.mapObjects !== undefined) {
      body.append(sbEl('h4', {}, 'Look'));
      body.append(line(themes.length ? `${themes.length} theme${themes.length === 1 ? '' : 's'}: ${themes.map((x) => `"${x}"`).join(', ')}.` : 'No themes.', 'themes'));
      if (d.theme !== undefined) body.append(line(`Everyone wears "${typeof d.theme === 'string' ? d.theme : '…'}".`, 'look'));
      if (d.skinThemes !== undefined) body.append(line(`${sbArr(d.skinThemes).length} skin${sbArr(d.skinThemes).length === 1 ? '' : 's'} with a theme of their own.`, 'look'));
      if (d.mapObjects !== undefined) body.append(line('Damage boxes: their warning sound is set.', 'look'));
    }
  }

  // ---- the steps ---------------------------------------------------------------------------------
  const steps = [
    { key: 'about', label: 'About', order: 10, render: stepAbout },
    { key: 'modes', label: 'Game modes', order: 20, render: stepModes, live: true },
    { key: 'match', label: 'The match', order: 30, render: stepMatch },
    { key: 'weapons', label: 'Weapons', order: 40, render: stepWeapons },
    { key: 'players', label: 'Teams and players', order: 50, render: stepPlayers },
    { key: 'bots', label: 'Bots', order: 60, render: stepBots },
    { key: 'scoring', label: 'Scoring and winning', order: 70, render: stepScoring },
    { key: 'events', label: 'Events', order: 80, render: stepEvents },
    { key: 'review', label: 'Review', order: 120, render: stepReview, live: true },
  ];
  scn.addSections(steps);
  return {
    steps,
    /** A different scenario opened: forget what was open and which mode was showing. */
    reset() { bst.mode = null; bst.confirm = null; bst.open = new WeakSet(); bst.dials.clear(); },
  };
}
