// ---------------------------------------------------------------------------
// scenarioengine.js — run a scenario the way the Manager's host would
// ---------------------------------------------------------------------------
// The play test's referee. It holds what a match is to a scenario — the play
// state, the clock, scores, counters, run counts, delayed triggers, rounds and
// the winner — and runs the file's triggers and counter hooks on the events the
// play test reports, in the order and under the rules the Manager's scenario
// guide gives (§4 to §8). Bodies, guns, bots and pictures are the play test's:
// every action that touches them goes through `world`, an object of callbacks
// that may leave any of them out (a missing one succeeds and does nothing), so
// the tests can drive a whole match with no scene at all.
//
// Everything that happens is written to a log a person can read: which event
// arrived, which triggers it reached, and for each one whether it ran, waited,
// or why it did not ("its second condition is false: the victim's team is 1").
// That log is the point of a play test, because the game itself does not show
// why an action failed.
//
// This is a model of the documented behaviour, not the game's code. Where the
// guide gives no number (the stock Survival wave table, for one) the values
// used are OpsForge's own and are labelled as such where they are made.
//
// No three.js, no DOM.
// ---------------------------------------------------------------------------

import {
  SCN_EVENTS, SCN_CONDITIONS, SCN_ACTIONS, SCN_SPAWNBOT_TYPES, SCN_BOT_COST, SCN_ARENA_BOTS,
  SCN_WEAPON_NORMAL, SCN_TEAM_MODES, scnRuleFor, scnIsSlot,
} from './scenarioschema.js';
import { scenarioTriggerDuring } from './scenariocheck.js';

const SCE_NPC_CAP = 24;
const SCE_ROUNDS_MAX = 20;
const SCE_XRAY_MAX = 16;
const SCE_GAME_END_DELAY = 4;
const SCE_TARGET_MAX = { ScoreObjective: 300000, FlagObjective: 10000, DominationObjective: 100000 };
const SCE_CLOCK_CAP = { Survival: 86399 };
const SCE_CLOCK_CAP_DEFAULT = 43200;

const sceIsObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sceArr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

/** Plain words for an event, for the log. */
export const SCE_EVENT_WORDS = {
  GameStart: 'the match starts', GameEnd: 'back in the lobby after the match',
  PlayStateChanged: 'the play state changes', MatchTimeChanged: 'the clock ticks',
  WaveChanged: 'a wave is announced', WaveCompleted: 'a wave is cleared',
  PlayerSpawned: 'a character appears', PlayerRespawned: 'a player respawns',
  PlayerDeath: 'a player dies', NpcDeath: 'an NPC dies', PlayerKill: 'a kill',
  PlayerAssist: 'an assist', TeamChanged: 'a team is set', WeaponGrabbed: 'a weapon is picked up',
  FlagGrabbed: 'a flag is picked up', ObjectiveTaken: 'an objective is taken',
  ObjectiveHeld: 'a held point scores', CollectibleActivated: 'a collectible is used',
  MarkerRead: 'a marker is read', ObjectDestroyed: 'a crate breaks',
  PenaltyStarted: 'a player goes inside an object', PenaltyEnded: 'a player is back in play',
};

/**
 * A sentence for one trigger: "On a kill, if attacker team = victim's: addScore
 * attacker −50; addTeamScore teamOf attacker −50 (delay 5 s, at most once)".
 */
export function sceDescribeTrigger(t) {
  if (!sceIsObj(t)) return 'not a trigger';
  const on = SCE_EVENT_WORDS[t.onEvent] ? `On ${SCE_EVENT_WORDS[t.onEvent]}` : `On ${t.onEvent}`;
  const conds = sceArr(t.conditions).map(sceDescribeCondition).filter(Boolean);
  const acts = sceArr(t.actions).map(sceDescribeAction).filter(Boolean);
  const extra = [];
  if (t.delay) extra.push(`after ${t.delay} s`);
  if (t.maxRuns) extra.push(t.maxRuns === 1 ? 'once a match' : `at most ${t.maxRuns} a match`);
  if (t.interval) extra.push(`every ${t.interval} s per marker`);
  if (t.during) extra.push(t.during === 'always' ? 'in the lobby too' : t.during === 'lobby' ? 'outside the match only' : 'in the match only');
  return `${on}${conds.length ? `, if ${conds.join(' and ')}` : ''}: ${acts.join('; ') || 'nothing'}${extra.length ? ` (${extra.join(', ')})` : ''}`;
}

export function sceDescribeCondition(c) {
  if (!sceIsObj(c)) return '';
  const who = c.team !== undefined ? `team ${c.team}` : c.role ? c.role : '';
  const what = c.condition === 'counter' ? `${who ? `${who}'s ` : ''}${c.name}` : `${who ? `${who}'s ` : ''}${c.condition}`;
  const cmp = c.compare || '==';
  const rhs = c.other !== undefined ? `${c.other}'s` : JSON.stringify(c.value);
  return `${what} ${cmp} ${rhs}`;
}

export function sceDescribeAction(a) {
  if (!sceIsObj(a)) return '';
  const who = a.target ?? (a.team !== undefined && SCN_ACTIONS[a.action]?.who !== 'none' ? `team ${a.team}` : null)
    ?? (a.teamOf ? `team of ${a.teamOf}` : null) ?? (a.teamBy ? `team with more alive` : null)
    ?? (a.scenarioTag ? `tag ${a.scenarioTag}` : null);
  const params = Object.entries(a).filter(([k]) => !['action', 'target', 'teamOf', 'teamBy', 'scenarioTag'].includes(k)
    && !(k === 'team' && SCN_ACTIONS[a.action]?.who !== 'none'))
    .map(([k, v]) => `${k} ${typeof v === 'string' ? `"${v}"` : JSON.stringify(v)}`);
  return `${a.action}${who ? ` ${who}` : ''}${params.length ? ` (${params.join(', ')})` : ''}`;
}

/**
 * The stand-in for the game's own wave table when a file leaves a number to it.
 * OpsForge's numbers, not the game's: the guide does not print the asset.
 */
export function sceStandInWave(n, players = 1) {
  return {
    waveType: 'headCount',
    enemies: 3 + 2 * (n - 1) + Math.max(0, players - 1),
    maxAlive: Math.min(12, 3 + n),
    spawnInterval: 2,
    break: 8,
    boss: false,
    spawnsPerSpawner: 0,
    healthMultiplier: 1,
    bossHealthMultiplier: 1,
    standIn: true,
  };
}

const SCE_SCALABLE = ['spawnBudget', 'enemies', 'maxAlive', 'spawnInterval', 'break', 'healthMultiplier', 'bossHealthMultiplier'];

/**
 * A Survival wave's numbers, resolved the way §3.4 lays out: base (or the
 * stand-in table), the `waves` scaler per wave after the first, a numbered
 * wave's own values, then the `allPlayers` scaler unless the value was written.
 * `rolls` keeps a range's rolls so wave n+1 continues wave n's curve.
 */
export function sceResolveWave(block, n, players = 1, rng = Math.random, rolls = new Map()) {
  const b = sceIsObj(block) ? block : {};
  const base = sceIsObj(b.base) ? b.base : {};
  const own = sceIsObj(b.waves) && sceIsObj(b.waves[String(n)]) ? b.waves[String(n)] : null;
  const stand = sceStandInWave(n, players);
  const override = b.overrideWaves === true;
  const scaler = Array.isArray(b.scaler) ? b.scaler.filter(sceIsObj) : [];
  const out = { wave: n, from: {} };
  const step = (rule, key) => {
    if (Array.isArray(rule.range)) {
      if (!rolls.has(key)) rolls.set(key, rule.range[0] + rng() * (rule.range[1] - rule.range[0]));
      return rolls.get(key);
    }
    return Number(rule.value) || 0;
  };
  const clamp = (v, rule) => {
    if (typeof rule.min === 'number') v = Math.max(rule.min, v);
    if (typeof rule.max === 'number') v = Math.min(rule.max, v);
    return v;
  };
  for (const key of SCE_SCALABLE) {
    let v; let src;
    if (base[key] !== undefined && base[key] !== 'spawnerCount') { v = Number(base[key]); src = 'base'; }
    else if (base[key] === 'spawnerCount') { v = 'spawnerCount'; src = 'base'; }
    else if (!override && stand[key] !== undefined) { v = stand[key]; src = 'stand-in'; }
    else if (key === 'healthMultiplier' || key === 'bossHealthMultiplier') { v = 1; src = 'default'; }
    else { v = undefined; }
    if (typeof v === 'number') {
      for (let w = 2; w <= n; w++) {
        for (const r of scaler) {
          if (r.count !== 'waves' || r.parameter !== key) continue;
          const s = step(r, `${key}:${w}`);
          v = r.operation === 'multiplicative' ? v * s : v + s;
          v = clamp(v, r);
          src = `${src} + scaler`;
        }
      }
    }
    let written = false;
    if (own && own[key] !== undefined) { v = own[key] === 'spawnerCount' ? 'spawnerCount' : Number(own[key]); src = `wave ${n}`; written = true; }
    if (typeof v === 'number' && (!written || own?.applyPlayerScaling === true)) {
      let any = false;
      for (const r of scaler) {
        if (r.count !== 'allPlayers' || r.parameter !== key) continue;
        for (let p = 2; p <= Math.min(10, players); p++) {
          const s = step(r, `${key}:p${p}`);
          v = r.operation === 'multiplicative' ? v * s : v + s;
        }
        v = clamp(v, r);
        any = true;
      }
      if (any) src = `${src} + players`;
    }
    if (v !== undefined) { out[key] = v; out.from[key] = src; }
  }
  const pick = (k) => (own && own[k] !== undefined ? own[k] : base[k] !== undefined ? base[k] : undefined);
  out.waveType = own?.waveType || base.waveType || (override ? undefined : 'headCount');
  out.distribution = pick('distribution');
  out.boss = out.waveType === 'headCount' && pick('boss') === true;
  out.spawnsPerSpawner = Number(pick('spawnsPerSpawner') ?? 0);
  out.behaviour = pick('behaviour');
  const posFrom = own && own.position !== undefined ? own : base;
  out.position = posFrom.position || 'modeDefault';
  out.label = posFrom.label;
  out.radius = own?.radius ?? base.radius ?? 1;
  out.minRadius = Math.min(own?.minRadius ?? base.minRadius ?? 0.1, out.radius);
  out.botGroups = out.waveType === 'botGroups' ? (own?.botGroups || base.botGroups || []) : null;
  out.costs = { ...SCN_BOT_COST, ...(sceIsObj(b.botTypeCost) ? b.botTypeCost : {}) };
  if (out.maxAlive !== undefined && typeof out.maxAlive === 'number') out.maxAlive = Math.max(1, Math.floor(out.maxAlive));
  if (typeof out.enemies === 'number') out.enemies = Math.max(1, Math.floor(out.enemies));
  if (typeof out.spawnBudget === 'number') out.spawnBudget = Math.max(1, Math.floor(out.spawnBudget));
  out.standIn = Object.values(out.from).some((s) => String(s).startsWith('stand-in'));
  return out;
}

/** Pick by weight from a { type: weight } table. */
function sceWeighted(table, rng, allow = null) {
  const entries = Object.entries(table || {}).filter(([t, w]) => w > 0 && (!allow || allow(t)));
  const total = entries.reduce((s, [, w]) => s + w, 0);
  if (!total) return null;
  let r = rng() * total;
  for (const [t, w] of entries) { r -= w; if (r <= 0) return t; }
  return entries[entries.length - 1][0];
}

/** The bots one wave spawns, in order. */
export function sceWaveRoster(w, rng = Math.random, spawnerCount = 1) {
  const nonBoss = SCN_ARENA_BOTS.filter((t) => t !== 'Helicopter');
  if (w.waveType === 'distributed') {
    const dist = w.distribution || Object.fromEntries(nonBoss.map((t) => [t, 1]));
    let budget = w.spawnBudget || 1;
    const out = [];
    for (let guard = 0; guard < 400; guard++) {
      const t = sceWeighted(dist, rng, (x) => (w.costs[x] ?? 1) <= budget);
      if (!t) break;
      out.push(t);
      budget -= w.costs[t] ?? 1;
    }
    if (!out.length) {
      const cheapest = Object.keys(dist).sort((a, b) => (w.costs[a] ?? 1) - (w.costs[b] ?? 1))[0];
      if (cheapest) out.push(cheapest);
    }
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return { groups: [{ types: out, startAfter: 'spawned', startDelay: 0 }] };
  }
  if (w.waveType === 'botGroups') {
    return {
      groups: sceArr(w.botGroups).filter(sceIsObj).map((g) => ({
        types: Object.entries(g.botTypes || {}).flatMap(([t, n]) => Array(Math.max(0, Math.floor(n))).fill(t)),
        startAfter: g.startAfter === 'cleared' ? 'cleared' : 'spawned',
        startDelay: Number(g.startDelay) || 0,
        position: g.position, label: g.label, radius: g.radius, minRadius: g.minRadius,
      })),
    };
  }
  const n = w.enemies === 'spawnerCount' ? Math.max(1, spawnerCount) : (w.enemies || 1);
  const types = [];
  for (let i = 0; i < n; i++) {
    if (w.boss) types.push('Helicopter');
    else if (w.distribution) types.push(sceWeighted(w.distribution, rng) || 'Handgun');
    else types.push(rng() < 0.4 ? 'Drone' : nonBoss[Math.floor(rng() * nonBoss.length)]);
  }
  return { groups: [{ types, startAfter: 'spawned', startDelay: 0 }] };
}

/**
 * The referee. `scenario` is the parsed file (it may be null: then the mode is
 * played as the game plays it with no scenario), `mode` the rule set id in play.
 */
export function createScenarioEngine({ scenario = null, mode = 'TeamDeathMatch', world = {}, rng = Math.random, mapLabels = [], onLog = null } = {}) {
  const data = sceIsObj(scenario) ? scenario : {};
  const section = sceIsObj(data.modes?.[mode]) ? data.modes[mode] : {};
  const teamMode = SCN_TEAM_MODES.includes(mode);
  const triggers = sceArr(data.triggers).filter(sceIsObj);
  const counterDefs = sceIsObj(data.counters) ? data.counters : {};
  const scopes = sceArr(section.scopes).filter(sceIsObj);
  const rounds = sceIsObj(section.rounds) ? section.rounds : null;
  const anyEndRound = triggers.some((t) => sceArr(t.actions).some((a) => a?.action === 'endRound'));

  const chars = new Map(); // id -> character (the play test's own object)
  const st = {
    now: 0,
    playState: 'LOBBY',
    ending: false,
    clock: { duration: 0, remaining: 0, elapsed: 0, acc: 0, stopped: false, jumped: false, zeroPending: false },
    teamScores: { 1: 0, 2: 0 },
    teamNames: {},
    counters: new Map(),
    runs: new Map(),
    pending: [],
    seq: 0,
    queue: [],
    markerSeen: new Map(),
    xray: [],
    botOverrides: {},
    soundOverrides: [],
    rounds: [],
    roundBase: { 1: 0, 2: 0 },
    lives: { team: 0, perChar: new Map() },
    result: null,
    endAt: 0,
    wave: null,
    waveRolls: new Map(),
    log: [],
    npcCount: 0,
  };

  // ---- logging -------------------------------------------------------------
  function log(kind, text, extra = {}) {
    const e = { t: st.now, clock: st.playState === 'LEVEL' ? st.clock.elapsed : null, kind, text, ...extra };
    st.log.push(e);
    if (st.log.length > 2000) st.log.splice(0, st.log.length - 2000);
    onLog?.(e);
    return e;
  }

  // ---- rules and settings --------------------------------------------------
  function rule(id) {
    const r = scnRuleFor(mode, id);
    if (sceIsObj(section.rules) && section.rules[id] !== undefined) return section.rules[id];
    if (rounds && SCE_TARGET_MAX[id] !== undefined) return SCE_TARGET_MAX[id];
    return r ? r.def : undefined;
  }
  function weaponSetting(weapon, key) {
    for (const blk of sceArr(data.weapons)) {
      if (sceIsObj(blk) && sceArr(blk.modes).includes(mode) && sceIsObj(blk.settings?.[weapon]) && blk.settings[weapon][key] !== undefined) {
        return blk.settings[weapon][key];
      }
    }
    return SCN_WEAPON_NORMAL[weapon]?.[key] ?? (key === 'infiniteAmmo' ? false : undefined);
  }
  function botParam(team, key) {
    const o = st.botOverrides;
    if (o[`team${team}`]?.[key] !== undefined) return o[`team${team}`][key];
    if (o.all?.[key] !== undefined) return o.all[key];
    for (const blk of sceArr(data.bots)) {
      if (!sceIsObj(blk) || !sceArr(blk.modes).includes(mode)) continue;
      const s = blk.settings || {};
      if (s[`team${team}`]?.[key] !== undefined) return s[`team${team}`][key];
      if (s.all?.[key] !== undefined) return s.all[key];
    }
    return 1;
  }

  // ---- scopes, tags, themes --------------------------------------------------
  const scopeTeam = (n) => scopes.find((s) => s.scopeType === 'team' && Number(s.id) === n) || null;
  const scopePlayer = (n) => scopes.find((s) => s.scopeType === 'player' && Number(s.id) === n) || null;
  const scopeTag = (id) => scopes.find((s) => s.scopeType === 'scenarioTag' && s.id === id) || null;
  /** The entry a character's own tag points at. */
  function ownScope(c) {
    if (!c?.tag) return null;
    const m = /^player(\d+)$/.exec(c.tag);
    return m ? scopePlayer(Number(m[1])) : scopeTag(c.tag);
  }
  /** A character's values: their own entry over their team's (§3.3). Bots get none. */
  function scopeFor(c) {
    const out = { stats: { healthMultiplier: 1, damageMultiplier: 1, infiniteAmmo: false }, holsters: {}, theme: null, name: null };
    if (!c || c.botType) return out;
    const team = teamMode ? scopeTeam(c.team) : null;
    const own = ownScope(c);
    for (const s of [team, own]) {
      if (!s) continue;
      if (sceIsObj(s.stats)) Object.assign(out.stats, s.stats);
      if (sceIsObj(s.holsters)) Object.assign(out.holsters, s.holsters);
      if (typeof s.theme === 'string') out.theme = s.theme;
      if (typeof s.name === 'string' && s.scopeType === 'player') out.name = s.name;
    }
    if (team && st.playState === 'LEVEL' && c.scaled) {
      for (const k of ['healthMultiplier', 'damageMultiplier']) {
        if (!(own && sceIsObj(own.stats) && own.stats[k] !== undefined) && c.scaled[k] !== undefined) out.stats[k] = c.scaled[k];
      }
    }
    return out;
  }
  /** The theme a character is drawn in: skin, then own tag, then team, then the scenario's (§2.2). */
  function themeFor(c, skin = null) {
    if (skin != null) {
      const hit = sceArr(data.skinThemes).find((e) => sceIsObj(e) && String(e.skin).toLowerCase() === String(skin).toLowerCase());
      if (hit && typeof hit.theme === 'string') return { ref: hit.theme, from: 'skin' };
    }
    if (c && !c.botType) {
      const own = ownScope(c);
      if (typeof own?.theme === 'string') return { ref: own.theme, from: 'tag' };
      const team = teamMode ? scopeTeam(c.team) : null;
      if (typeof team?.theme === 'string') return { ref: team.theme, from: 'team' };
    }
    if (typeof data.theme === 'string') return { ref: data.theme, from: 'scenario' };
    return { ref: null, from: 'none' };
  }
  /** Give a character their default tag: their slot's player entry, if it suits their team (§3.3). */
  function defaultTag(c) {
    if (!c || c.botType || c.npc || !c.slot) return '';
    const p = scopePlayer(c.slot);
    if (!p) return '';
    if (p.team !== undefined && Number(p.team) !== c.team) return '';
    return `player${c.slot}`;
  }

  // ---- characters ----------------------------------------------------------
  const slotChars = () => [...chars.values()].filter((c) => c.present !== false && !c.npc);
  const npcs = () => [...chars.values()].filter((c) => c.present !== false && c.npc);
  function bySlot(n) {
    if (scopePlayer(n)) return slotChars().find((c) => c.tag === `player${n}`) || null;
    return slotChars().find((c) => c.slot === n) || null;
  }
  function addCharacter(c) {
    c.present = true;
    c.score = c.score || 0;
    c.alive = c.alive !== false;
    c.spectating = !!c.spectating;
    c.botType = c.botType || '';
    if (c.tag === undefined) c.tag = defaultTag(c);
    chars.set(c.id, c);
    if (c.npc) st.npcCount++;
    raise('PlayerSpawned', { player: c });
    raise('TeamChanged', { player: c });
    return c;
  }
  function removeCharacter(id) {
    const c = chars.get(id);
    if (!c) return;
    c.present = false;
    if (c.npc) st.npcCount = Math.max(0, st.npcCount - 1);
    chars.delete(id);
  }
  function setTeam(c, team) {
    c.team = team;
    if (c.tag) {
      const own = ownScope(c);
      if (own && own.team !== undefined && Number(own.team) !== team) c.tag = defaultTag(c);
    }
    raise('TeamChanged', { player: c });
  }
  const teamAlive = (team) => slotChars().filter((c) => c.team === team && c.alive && !c.spectating).length;

  // ---- counters ------------------------------------------------------------
  const counterPer = (name) => (sceIsObj(counterDefs[name]) ? counterDefs[name].per || 'char' : null);
  const counterMax = (name) => { const m = counterDefs[name]?.max; return m > 0 ? m : 1000; };
  function counterKey(name, scope) { return `${name}|${scope}`; }
  function counterGet(name, scope) {
    const e = st.counters.get(counterKey(name, scope));
    if (!e) return 0;
    const after = counterDefs[name]?.resetAfterSeconds;
    if (after > 0 && st.now - e.t > after) return 0;
    return e.v;
  }
  function counterSet(name, scope, v) {
    st.counters.set(counterKey(name, scope), { v: Math.max(0, Math.min(counterMax(name), v)), t: st.now });
  }
  function counterAdd(name, scope, amount) {
    const before = counterGet(name, scope);
    counterSet(name, scope, before + amount);
    return counterGet(name, scope);
  }

  // ---- events --------------------------------------------------------------
  function listening(ev, during) {
    const hit = (t) => { const d = scenarioTriggerDuring(t); return d === 'always' || d === during; };
    if (triggers.some((t) => t.onEvent === ev && hit(t))) return true;
    for (const def of Object.values(counterDefs)) {
      for (const h of [def?.add, ...sceArr(def?.reset)]) {
        if (sceIsObj(h) && h.onEvent === ev) { const d = SCN_EVENTS[ev]?.during || 'match'; if (d === 'always' || d === during) return true; }
      }
    }
    return false;
  }
  /** Report an event. `roles` maps role words to characters. */
  function raise(name, roles = {}, props = {}) {
    const during = st.playState === 'LEVEL' ? 'match' : 'lobby';
    if (!listening(name, during)) return false;
    st.queue.push({ name, roles, props, during, seq: st.seq++ });
    return true;
  }

  function roleChar(ev, role) {
    if (!role) {
      const rs = SCN_EVENTS[ev.name]?.roles || [];
      if (rs.length === 1) return ev.roles[rs[0]] || null;
      return null;
    }
    const r = String(role).toLowerCase();
    if (scnIsSlot(r)) return bySlot(Number(r.slice(6)));
    const c = ev.roles[r];
    return c && c.present !== false ? c : null;
  }

  function readCondition(ev, c, role) {
    const spec = SCN_CONDITIONS[c.condition];
    if (!spec) return { ok: false };
    if (spec.kind === 'event') {
      const v = ev.props[c.condition];
      return v === undefined ? { ok: false, why: `the event has no ${c.condition}` } : { ok: true, v };
    }
    if (spec.kind === 'person') {
      const p = roleChar(ev, role);
      if (!p) return { ok: false, why: `${role || 'the person'} is not here` };
      switch (c.condition) {
        case 'team': return { ok: true, v: p.team };
        case 'botType': return { ok: true, v: p.botType || '' };
        case 'isAlive': return { ok: true, v: !!p.alive };
        case 'isSpectating': return { ok: true, v: !!p.spectating };
        case 'canRespawn': return { ok: true, v: canRespawn(p) };
        case 'score': return { ok: true, v: p.score || 0 };
        case 'scenarioTag': return { ok: true, v: p.tag || '' };
        default: return { ok: false };
      }
    }
    if (spec.kind === 'team') {
      let team = c.team;
      if (team === undefined) {
        const p = roleChar(ev, role);
        if (!p) return { ok: false, why: `${role || 'the person'} is not here` };
        team = p.team;
      }
      if (c.condition === 'teamScore') return { ok: true, v: st.teamScores[team] ?? 0 };
      return { ok: true, v: teamAlive(team) };
    }
    if (spec.kind === 'counter') {
      const per = counterPer(c.name);
      if (!per) return { ok: false, why: `there is no counter ${c.name}` };
      if (per === 'match') return { ok: true, v: counterGet(c.name, 'm') };
      if (per === 'team') {
        let team = c.team;
        if (team === undefined) {
          const p = roleChar(ev, role);
          if (!p) return { ok: false, why: `${role || 'the person'} is not here` };
          team = p.team;
        }
        return { ok: true, v: counterGet(c.name, `t${team}`) };
      }
      const p = roleChar(ev, role);
      if (!p) return { ok: false, why: `${role || 'the person'} is not here` };
      return { ok: true, v: counterGet(c.name, `c${p.id}`) };
    }
    return { ok: false };
  }
  function compare(a, op, b) {
    switch (op || '==') {
      case '==': return a === b;
      case '!=': return a !== b;
      case '>=': return a >= b;
      case '<=': return a <= b;
      case '>': return a > b;
      case '<': return a < b;
      default: return false;
    }
  }
  function testCondition(ev, c) {
    const lhs = readCondition(ev, c, c.role);
    if (!lhs.ok) return { ok: false, why: lhs.why || `${c.condition} cannot be read` };
    let rhs;
    if (c.other !== undefined) {
      const o = readCondition(ev, c, c.other);
      if (!o.ok) return { ok: false, why: o.why || `${c.other}'s ${c.condition} cannot be read` };
      rhs = o.v;
    } else rhs = c.value;
    const ok = compare(lhs.v, c.compare, rhs);
    return { ok, why: ok ? '' : `${sceDescribeCondition(c)} is false (it reads ${JSON.stringify(lhs.v)})` };
  }

  // ---- targets -------------------------------------------------------------
  function teamByAlive() {
    if (!teamMode) return { team: null, why: 'teamBy works only in the team modes' };
    const a = teamAlive(1); const b = teamAlive(2);
    if (a === b) return { team: null, why: `both teams have ${a} alive` };
    return { team: a > b ? 1 : 2 };
  }
  function pickTeam(a, ev) {
    if (a.team !== undefined) return { team: a.team };
    if (a.teamOf !== undefined) {
      const p = roleChar(ev, a.teamOf);
      return p ? { team: p.team } : { team: null, why: `${a.teamOf} is not here` };
    }
    if (a.teamBy === 'alive') return teamByAlive();
    return { team: undefined };
  }
  /** Who an action reaches; null for "everyone" on the actions that may omit it. */
  function targets(a, ev) {
    if (a.teamBy !== undefined) {
      const t = teamByAlive();
      if (t.team == null) return { list: [], why: t.why };
      return { list: slotChars().filter((c) => c.team === t.team), team: t.team };
    }
    const tm = pickTeam(a, ev);
    if (tm.team === null) return { list: [], why: tm.why };
    if (a.scenarioTag !== undefined) {
      let list = slotChars().filter((c) => c.tag === a.scenarioTag);
      if (tm.team !== undefined) list = list.filter((c) => c.team === tm.team);
      return { list, why: list.length ? '' : `nobody holds the tag ${a.scenarioTag}` };
    }
    if (a.target !== undefined) {
      const w = String(a.target).toLowerCase();
      if (w === 'everyone') return { list: slotChars(), all: true };
      if (w === 'npcs') {
        let list = npcs();
        if (tm.team !== undefined) list = list.filter((c) => c.team === tm.team);
        return { list, why: list.length ? '' : 'there are no NPCs' };
      }
      const p = roleChar(ev, w);
      return p ? { list: [p] } : { list: [], why: `${a.target} is not here` };
    }
    if (tm.team !== undefined) {
      const list = slotChars().filter((c) => c.team === tm.team);
      return { list, team: tm.team, why: list.length ? '' : `team ${tm.team} has nobody` };
    }
    return { list: null };
  }

  // ---- scoring -------------------------------------------------------------
  const scoring = sceIsObj(section.scoring) ? section.scoring : {};
  const ownsScoring = scoring.overrideScoring === true;
  function pointsFor(a, ev, target) {
    let base = 0;
    if (sceIsObj(a.points)) {
      const victim = ev.roles.victim;
      const type = victim?.botType;
      if (type && a.points[type] !== undefined) base = a.points[type];
      else if (a.points.default !== undefined) base = a.points.default;
      else return { why: type ? `the table has no ${type} and no default` : 'the table needs a bot victim or a default' };
    } else base = Number(a.points) || 0;
    let extra = 0;
    if (a.perCount) {
      if (!a.counter || !counterPer(a.counter)) return { why: 'perCount needs a declared counter' };
      const per = counterPer(a.counter);
      let v = 0;
      if (per === 'match') v = counterGet(a.counter, 'm');
      else if (per === 'team') v = counterGet(a.counter, `t${target?.team}`);
      else v = counterGet(a.counter, `c${target?.id}`);
      extra = a.perCount * Math.max(0, v - (a.countFrom ?? 1) + 1);
    }
    return { pts: Math.max(-1000000, Math.min(1000000, base + extra)) };
  }
  function addTeamPoints(team, pts) {
    if (team == null || !teamMode && mode !== 'Survival') return false;
    st.teamScores[team] = (st.teamScores[team] || 0) + pts;
    return true;
  }
  /** The mode's own points for a kill (§3.5), unless the scenario owns scoring. */
  function builtInKill(attacker, victim) {
    if (ownsScoring || !attacker) return;
    if (attacker.spectating) return;
    if (attacker.npc && !attacker.scoring) return;
    if (attacker === victim) return;
    if (mode !== 'FreeForAll' && attacker.team === victim.team) return;
    let personal = 100; let team = (mode === 'CaptureTheFlag' || mode === 'Domination' || mode === 'FreeForAll') ? 0 : 100;
    if (scoring.kill !== undefined) {
      let k = scoring.kill;
      if (sceIsObj(k)) k = victim.botType && k[victim.botType] !== undefined ? k[victim.botType] : k.default;
      if (k !== undefined) { personal = k; team = mode === 'FreeForAll' ? 0 : k; }
    }
    if (!attacker.npc) attacker.score = (attacker.score || 0) + personal;
    if (team) addTeamPoints(attacker.team, team);
  }
  function builtInDeath(victim) {
    if (ownsScoring || victim.npc || scoring.death === undefined) return;
    victim.score = (victim.score || 0) + scoring.death;
    if (mode !== 'FreeForAll') addTeamPoints(victim.team, scoring.death);
  }

  // ---- lives (Survival) and permadeath ---------------------------------------
  function canRespawn(c) {
    if (c.hold) return false;
    if (c.permadead) return false;
    if (mode === 'Survival' && st.playState === 'LEVEL') {
      const lm = rule('LifeMode');
      if (lm === 'Unlimited') return true;
      if (lm === 'Permadeath') return !c.deaths;
      if (lm === 'TeamLives') return st.lives.team > 0;
      return (st.lives.perChar.get(c.id) ?? rule('PlayerMaxLives')) > 0;
    }
    return true;
  }
  function outOfLives() {
    if (mode !== 'Survival') return false;
    const lm = rule('LifeMode');
    if (lm === 'Unlimited') return false;
    const team1 = slotChars().filter((c) => c.team === 1);
    if (!team1.length) return false;
    return team1.every((c) => !c.alive && !canRespawn(c));
  }

  // ---- actions -------------------------------------------------------------
  const ok = (note = '') => ({ ok: true, note });
  const fail = (why) => ({ ok: false, why });
  const inLevel = () => st.playState === 'LEVEL' && !st.ending;
  const call = (fn, ...args) => {
    if (typeof world[fn] !== 'function') return ok();
    const r = world[fn](...args);
    if (r === false) return fail('the play test could not do it');
    if (sceIsObj(r) && r.ok === false) return fail(r.why || 'the play test could not do it');
    return ok(sceIsObj(r) ? r.note || '' : '');
  };

  function runAction(a, ev) {
    const spec = SCN_ACTIONS[a.action];
    if (!spec) return fail(`${a.action} is not an action`);
    const tg = () => targets(a, ev);
    switch (a.action) {
      case 'startMatch':
        if (st.playState !== 'LOBBY') return fail('not in the lobby');
        world.requestStart ? world.requestStart() : startMatch();
        return ok();
      case 'addBot': return call('addBot', a.team);
      case 'removeBot': return call('removeBot', a.team);
      case 'spawnBot': {
        if (!inLevel()) return fail('not in the match');
        if (![1, 2].includes(a.team)) return fail(`team ${a.team} is not 1 or 2`);
        if (!SCN_SPAWNBOT_TYPES.includes(a.type)) return fail(`${a.type} is not one of the 12 bot types`);
        if (!(a.count > 0) || (a.healthMultiplier !== undefined && !(a.healthMultiplier > 0))) return fail('count and multiplier must be above 0');
        if (st.npcCount >= SCE_NPC_CAP) return fail('24 NPCs are already alive');
        let at = null;
        const pos = a.position || 'modeDefault';
        if (pos !== 'modeDefault' && pos !== 'random' && pos !== 'label' && pos !== '') {
          at = roleChar(ev, pos);
          if (!at) return fail(`${pos} is not here`);
        }
        if (pos === 'label' && !mapLabels.includes(a.label)) return fail(`no object on the map has the label "${a.label}"`);
        const room = SCE_NPC_CAP - st.npcCount;
        const want = Math.min(a.count, room);
        const n = typeof world.spawnBot === 'function'
          ? world.spawnBot({ team: a.team, type: a.type, count: want, healthMultiplier: a.healthMultiplier ?? 1, scoring: !!a.scoring,
            position: pos || 'modeDefault', label: a.label, radius: a.radius ?? (pos === 'modeDefault' || !pos ? 0 : 1), minRadius: a.minRadius ?? 0, at })
          : want;
        if (!n) return fail('no bot found floor to stand on');
        return ok(n < a.count ? `${n} of ${a.count} spawned` : `${n} spawned`);
      }
      case 'setBotParameters': {
        if (!inLevel()) return fail('not in the match');
        if (a.team !== undefined && mode === 'FreeForAll') return fail('Free For All has no teams');
        const key = a.team !== undefined ? `team${a.team}` : 'all';
        const vals = Object.fromEntries(['damageMultiplier', 'healthMultiplier', 'accuracyMultiplier', 'fireRateMultiplier']
          .filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));
        st.botOverrides[key] = { ...(st.botOverrides[key] || {}), ...vals };
        if (key === 'all') for (const t of ['team1', 'team2']) if (st.botOverrides[t]) for (const k of Object.keys(vals)) delete st.botOverrides[t][k];
        world.botsChanged?.();
        return ok();
      }
      case 'resetLives':
        st.lives.team = rule('TeamMaxLives');
        st.lives.perChar.clear();
        for (const c of slotChars()) c.deaths = 0;
        return call('resetLives');
      case 'setMapObject': {
        if (!inLevel()) return fail('not in the match');
        if (a.health === undefined && a.sound === undefined) return fail('it sets nothing');
        if (a.sound !== undefined) st.soundOverrides.push({ label: a.label, sound: a.sound });
        return call('setMapObject', { label: a.label, health: a.health, sound: a.sound });
      }
      case 'setMapVisible': {
        if (st.playState !== 'LEVEL' && st.playState !== 'LOBBY') return fail('not in a match');
        const t = tg();
        if (t.list && !t.list.length) return fail(t.why || 'nobody to show it to');
        return call('setMapVisible', t.list && !t.all ? t.list : null, a.visible);
      }
      case 'setSpectating': {
        const t = tg();
        const humans = (t.list || []).filter((c) => !c.botType);
        if (!humans.length) return fail(t.why || 'no player among the targets (bots cannot spectate)');
        for (const c of humans) c.spectating = !!a.spectating;
        return call('setSpectating', humans, !!a.spectating);
      }
      case 'setXRay': {
        if (!inLevel()) return fail('not in the match');
        const viewer = a.viewer !== undefined ? { viewer: String(a.viewer).toLowerCase() === 'everyone' ? 'everyone' : roleChar(ev, a.viewer) }
          : a.viewerTeam !== undefined ? { team: a.viewerTeam } : { team: roleChar(ev, a.viewerTeamOf)?.team };
        if (viewer.viewer === null || viewer.team === undefined && viewer.viewer === undefined) return fail('the viewer is not here');
        if (viewer.viewer && viewer.viewer !== 'everyone' && viewer.viewer.botType) return fail('a bot has no headset');
        const t = tg();
        if (t.list && !t.list.length && !t.all) return fail(t.why || 'nobody to glow');
        const rule0 = { viewer, glow: t, key: JSON.stringify([a.viewer, a.viewerTeam, a.viewerTeamOf, a.target, a.team, a.teamOf]) };
        if (a.enabled) {
          if (st.xray.length >= SCE_XRAY_MAX) return fail('16 rules are already on');
          st.xray.push(rule0);
        } else {
          const i = st.xray.findIndex((r) => r.key === rule0.key);
          if (i < 0) return fail('no such rule is on');
          st.xray.splice(i, 1);
        }
        return call('setXRay', st.xray.slice());
      }
      case 'setColor': {
        const t = tg();
        const humans = (t.list || []).filter((c) => !c.botType && !c.npc);
        if (!humans.length) return fail(t.why || 'no player among the targets (only bots or NPCs)');
        for (const c of humans) c.color = a.color === 'default' ? null : a.color;
        return call('setColor', humans, a.color);
      }
      case 'setName': {
        if (a.scopeType === 'team') { st.teamNames[a.id] = a.name; return call('setName', { team: a.id, name: a.name }); }
        const c = bySlot(a.id);
        if (!c || c.botType) return fail('the slot is empty or holds a bot');
        c.name = a.name;
        return call('setName', { player: c, name: a.name });
      }
      case 'heal': case 'damage': case 'kill': case 'setHealth': case 'revive': {
        if (a.percent !== undefined && !(a.percent > 0)) return fail('percent must be above 0');
        const t = tg();
        if (!t.list?.length) return fail(t.why || 'no target');
        let note = '';
        // The play test does these to bodies, and reports what follows (a death
        // through reportDeath, a return through respawned). With no play test, a
        // kill and a revive are done here so a headless run still follows them.
        for (const c of t.list) {
          const r = typeof world[a.action] === 'function' ? world[a.action](c, a, ev) : null;
          if (sceIsObj(r) && r.note) note = r.note;
          if (typeof world[a.action] !== 'function') {
            if (a.action === 'kill' && c.alive) reportDeath(c, null, a.cause);
            if (a.action === 'revive') respawned(c);
          }
        }
        return ok(note);
      }
      case 'endMatch':
        if (!inLevel()) return fail(st.ending ? 'the match is already ending' : 'not in the match');
        endMatch('an endMatch action');
        return ok();
      case 'endRound': {
        if (!inLevel()) return fail('not in the match');
        if (!rounds) return fail('the mode in play has no rounds block');
        if (st.rounds.length >= SCE_ROUNDS_MAX) return fail('the match has had 20 rounds');
        let winner = null;
        if (a.team !== undefined || a.teamOf !== undefined || a.teamBy !== undefined) winner = pickTeam(a, ev).team ?? null;
        bookRound(winner);
        return ok(winner ? `round won by team ${winner}` : 'round with no winner');
      }
      case 'setMatchTime': case 'addMatchTime': {
        if (!inLevel()) return fail(st.ending ? 'the match is already ending' : 'not in the match');
        const cap = (SCE_CLOCK_CAP[mode] || SCE_CLOCK_CAP_DEFAULT) - st.clock.elapsed;
        const k = st.clock;
        if (a.action === 'addMatchTime') {
          if (a.seconds > 0 && k.remaining >= cap) return fail(`the match is at its ${SCE_CLOCK_CAP[mode] || SCE_CLOCK_CAP_DEFAULT} s limit`);
          if (a.seconds < 0 && k.remaining <= 0) return fail('the clock is already at 0');
          k.remaining = Math.max(0, Math.min(cap, k.remaining + a.seconds));
        } else {
          k.remaining = Math.max(0, Math.min(cap, a.seconds));
        }
        k.jumped = true;
        k.stopped = false;
        if (k.remaining === 0 && !section.overrideMatchEnd) k.zeroPending = true;
        return ok(`clock now ${k.remaining} s`);
      }
      case 'setRespawn': {
        if (!inLevel()) return fail('not in the match');
        const t = tg();
        const list = (t.list || []).filter((c) => !c.npc);
        if (!list.length) return fail(t.why || 'no target');
        for (const c of list) { c.hold = !a.allowed; c.holdMessage = a.allowed ? null : a.message || null; }
        return call('setRespawn', list, !!a.allowed, a.message);
      }
      case 'showMessage': case 'showGameMessage': {
        if (!inLevel()) return fail('not in the match');
        const t = tg();
        const list = t.list && !t.all ? t.list.filter((c) => !c.botType && !c.npc) : null;
        if (list && !list.length) return fail(t.why || 'no player headset among the targets');
        return call('message', { kind: a.action === 'showMessage' ? 'banner' : (a.where === 'persistent' ? 'panel' : 'log'),
          text: a.text, title: a.title, heading: a.heading, duration: a.duration ?? 3, priority: a.priority ?? 2, to: list });
      }
      case 'showCountdown':
        if (!inLevel()) return fail('not in the match');
        return call('countdown');
      case 'addScore': {
        if (!ownsScoring) return fail('the mode does not own scoring (scoring.overrideScoring)');
        const t = tg();
        if (!t.list?.length) return fail(t.why || 'no target');
        let any = false;
        for (const c of t.list) {
          const p = pointsFor(a, ev, c);
          if (p.why) return fail(p.why);
          if (p.pts) { c.score = (c.score || 0) + p.pts; any = true; }
        }
        return any ? ok() : fail('every total is 0');
      }
      case 'addTeamScore': {
        if (mode === 'FreeForAll') return fail('Free For All has no team ledger');
        if (a.perCount && a.teamOf === undefined) return fail('perCount needs teamOf');
        const tm = pickTeam(a, ev);
        if (tm.team == null) return fail(tm.why || 'no team');
        const p = pointsFor(a, ev, a.teamOf ? roleChar(ev, a.teamOf) : null);
        if (p.why) return fail(p.why);
        if (!p.pts) return fail('the total is 0');
        st.teamScores[tm.team] = (st.teamScores[tm.team] || 0) + p.pts;
        return ok(`team ${tm.team} ${p.pts > 0 ? '+' : ''}${p.pts}`);
      }
      case 'addCounter': case 'resetCounter': {
        const per = counterPer(a.name);
        if (!per) return fail(`there is no counter ${a.name}`);
        const amount = a.action === 'addCounter' ? (a.amount ?? 1) : null;
        if (amount === 0) return fail('amount is 0');
        const apply = (scope) => (amount === null ? counterSet(a.name, scope, 0) : counterAdd(a.name, scope, amount));
        if (per === 'match') { apply('m'); return ok(`${a.name} = ${counterGet(a.name, 'm')}`); }
        if (per === 'team') {
          let team;
          if (a.target !== undefined) team = roleChar(ev, a.target)?.team;
          else team = pickTeam(a, ev).team;
          if (team == null) return fail('no team');
          apply(`t${team}`);
          return ok(`${a.name} of team ${team} = ${counterGet(a.name, `t${team}`)}`);
        }
        const t = tg();
        if (!t.list?.length) return fail(t.why || 'no target');
        for (const c of t.list) apply(`c${c.id}`);
        return ok(t.list.length === 1 ? `${a.name} of ${t.list[0].name || t.list[0].id} = ${counterGet(a.name, `c${t.list[0].id}`)}` : `${t.list.length} counted`);
      }
      default:
        return fail('not modelled');
    }
  }

  // ---- running an event ----------------------------------------------------
  function standing(t) {
    const first = sceArr(t.actions)[0]?.action;
    return first === 'addCounter' ? 0 : first === 'resetCounter' ? 2 : 1;
  }
  function handlersFor(ev) {
    const list = [];
    triggers.forEach((t, i) => { if (t.onEvent === ev.name) list.push({ kind: 'trigger', t, i, standing: standing(t) }); });
    for (const [name, def] of Object.entries(counterDefs)) {
      if (!sceIsObj(def)) continue;
      if (sceIsObj(def.add) && def.add.onEvent === ev.name) list.push({ kind: 'add', name, h: def.add, standing: 0 });
      for (const h of sceArr(def.reset)) if (sceIsObj(h) && h.onEvent === ev.name) list.push({ kind: 'reset', name, h, standing: 2 });
    }
    return list.map((x, k) => ({ ...x, k })).sort((a, b) => a.standing - b.standing || (a.kind === 'trigger' ? 0 : 1) - (b.kind === 'trigger' ? 0 : 1) || a.k - b.k);
  }
  function runHook(x, ev) {
    const d = SCN_EVENTS[ev.name]?.during || 'match';
    if (d !== 'always' && d !== ev.during) return;
    for (const c of sceArr(x.h.conditions)) if (sceIsObj(c) && !testCondition(ev, c).ok) return;
    const per = counterPer(x.name);
    let scope;
    const group = String(x.h.role || '').toLowerCase();
    if (per === 'match') scope = 'm';
    else if (per !== 'team' && (group === 'everyone' || group === 'npcs')) {
      for (const c of (group === 'everyone' ? slotChars() : npcs())) {
        if (x.kind === 'add') counterAdd(x.name, `c${c.id}`, 1); else counterSet(x.name, `c${c.id}`, 0);
      }
      log('counter', `${x.name} ${x.kind === 'add' ? '+1' : 'reset'} for ${group} by its ${x.kind} hook`, { counter: x.name });
      return;
    } else {
      const p = roleChar(ev, x.h.role);
      if (!p) return;
      scope = per === 'team' ? `t${p.team}` : `c${p.id}`;
    }
    if (x.kind === 'add') counterAdd(x.name, scope, 1); else counterSet(x.name, scope, 0);
    log('counter', `${x.name} ${x.kind === 'add' ? '+1' : 'reset'}${scope === 'm' ? '' : scope[0] === 't' ? ` (team ${scope.slice(1)})` : ` (${chars.get(scope.slice(1))?.name || scope.slice(1)})`} by its ${x.kind} hook`, { counter: x.name });
  }
  function runTriggerActions(x, ev, delayed) {
    const results = sceArr(x.t.actions).map((a) => {
      if (!sceIsObj(a)) return { action: '?', ok: false, why: 'not an action' };
      let r;
      try { r = runAction(a, ev); } catch (e) { r = fail(String(e?.message || e)); }
      return { action: a.action, ok: r.ok, why: r.why || '', note: r.note || '' };
    });
    const ran = results.some((r) => r.ok);
    if (ran) st.runs.set(x.i, (st.runs.get(x.i) || 0) + 1);
    log(ran ? 'ran' : 'failed', `${delayed ? 'Delayed: ' : ''}trigger ${x.i + 1} ${ran ? 'ran' : 'did nothing: every action failed'}`, { trigger: x.i, event: ev.name, results });
  }
  function processEvent(ev) {
    for (const r of ['victim', 'player']) if (ev.roles[r] && ev.roles[r].present === false) return;
    const list = handlersFor(ev);
    if (!list.length) return;
    const who = Object.entries(ev.roles).filter(([, c]) => c).map(([r, c]) => `${r} ${c.name || c.id}`).join(', ');
    const props = Object.entries(ev.props).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ');
    if (ev.name !== 'MatchTimeChanged' || list.some((x) => x.kind === 'trigger')) {
      log('event', `${ev.name}${who || props ? ` (${[who, props].filter(Boolean).join('; ')})` : ''}`, { event: ev.name, quiet: ev.name === 'MatchTimeChanged' });
    }
    for (const x of list) {
      if (x.kind !== 'trigger') { runHook(x, ev); continue; }
      const t = x.t;
      const d = scenarioTriggerDuring(t);
      if (d !== 'always' && d !== ev.during) {
        log('skip', `trigger ${x.i + 1} waits: it runs ${d === 'match' ? 'in the match only' : 'outside the match only'}`, { trigger: x.i, event: ev.name, quiet: true });
        continue;
      }
      if (t.maxRuns > 0 && (st.runs.get(x.i) || 0) >= t.maxRuns) {
        log('skip', `trigger ${x.i + 1} has run its ${t.maxRuns} time${t.maxRuns === 1 ? '' : 's'} this match`, { trigger: x.i, event: ev.name, quiet: ev.name === 'MatchTimeChanged' });
        continue;
      }
      if (ev.name === 'MarkerRead' && t.interval > 0) {
        const key = `${x.i}|${ev.roles.player?.id}|${ev.props.marker}`;
        const last = st.markerSeen.get(key);
        if (last !== undefined && st.now - last < t.interval) continue;
      }
      let failed = null;
      sceArr(t.conditions).some((c, ci) => {
        if (!sceIsObj(c)) return false;
        const r = testCondition(ev, c);
        if (!r.ok) { failed = { ci, why: r.why }; return true; }
        return false;
      });
      if (failed) {
        log('skip', `trigger ${x.i + 1}: condition ${failed.ci + 1}, ${failed.why}`, { trigger: x.i, event: ev.name, quiet: ev.name === 'MatchTimeChanged' });
        continue;
      }
      if (ev.name === 'MarkerRead') st.markerSeen.set(`${x.i}|${ev.roles.player?.id}|${ev.props.marker}`, st.now);
      if (t.delay > 0) {
        st.pending.push({ due: st.now + t.delay, x, ev, seq: st.seq++ });
        log('wait', `trigger ${x.i + 1} will run in ${t.delay} s`, { trigger: x.i, event: ev.name });
        continue;
      }
      runTriggerActions(x, ev, false);
    }
  }

  // ---- the match -----------------------------------------------------------
  function clean() {
    st.counters.clear();
    st.runs.clear();
    st.pending.length = 0;
    st.markerSeen.clear();
  }
  function setPlayState(next) {
    const prev = st.playState;
    if (prev === next) return;
    st.playState = next;
    log('state', `${prev} → ${next}`);
    world.playState?.(next, prev);
    raise('PlayStateChanged', {}, { playState: next, previousPlayState: prev });
  }
  function startMatch() {
    if (st.playState !== 'LOBBY') return false;
    st.queue.length = 0; // what was queued before the match leaves nothing for it (§4)
    clean();
    st.ending = false;
    st.result = null;
    st.teamScores = { 1: 0, 2: 0 };
    st.rounds = [];
    st.roundBase = { 1: 0, 2: 0 };
    st.botOverrides = {};
    st.soundOverrides = [];
    st.xray = [];
    for (const c of slotChars()) { c.score = 0; c.deaths = 0; c.hold = false; c.permadead = false; c.color = null; }
    st.lives = { team: rule('TeamMaxLives'), perChar: new Map() };
    const dur = Number(rule('GameDuration')) || 300;
    st.clock = { duration: dur, remaining: dur, elapsed: 0, acc: 0, stopped: false, jumped: false, zeroPending: false };
    // Team scope scalers, counted once now (§3.3).
    const players = slotChars();
    for (const c of players) {
      c.scaled = null;
      const s = teamMode ? scopeTeam(c.team) : null;
      if (!s || !Array.isArray(s.scaler)) continue;
      const out = {};
      for (const k of ['healthMultiplier', 'damageMultiplier']) {
        let v = sceIsObj(s.stats) && s.stats[k] !== undefined ? s.stats[k] : 1;
        let touched = false;
        for (const r of s.scaler) {
          if (!sceIsObj(r) || r.parameter !== k) continue;
          const n = Math.min(10, r.count === 'allPlayers' ? players.length : r.count === 'sameTeam'
            ? players.filter((p) => p.team === c.team).length : players.filter((p) => p.team !== c.team).length);
          for (let i = 1; i < n; i++) {
            const step = Array.isArray(r.range) ? r.range[0] + rng() * (r.range[1] - r.range[0]) : Number(r.value) || 0;
            v = r.operation === 'multiplicative' ? v * step : v + step;
          }
          if (typeof r.min === 'number') v = Math.max(r.min, v);
          if (typeof r.max === 'number') v = Math.min(r.max, v);
          touched = true;
        }
        if (touched) out[k] = Math.max(0.1, v);
      }
      c.scaled = out;
    }
    setPlayState('LEVEL');
    log('match', `Match starts: ${mode}, ${dur} s on the clock${data.id ? `, scenario ${data.id}` : ''}.`);
    if (mode === 'Survival') startWaveDirector();
    raise('GameStart');
    world.matchStarted?.();
    return true;
  }
  function endMatch(reason) {
    if (st.playState !== 'LEVEL' || st.ending) return false;
    st.ending = true;
    // A match in rounds on the clock books its last round when the clock runs out,
    // before the winner is named. Ended any other way, the round in play is not booked.
    if (rounds && !anyEndRound && rounds.count > 0 && reason === 'time ran out') bookRound(clockRoundWinner());
    st.result = decideWinner();
    log('match', `Match ends (${reason}). ${st.result.text}`);
    world.matchEnded?.(st.result);
    clean(); // counters, run counts and delayed triggers go when the match leaves LEVEL
    setPlayState('TRANSITION');
    st.endAt = st.now + SCE_GAME_END_DELAY;
    return true;
  }
  function backToLobby() {
    clean();
    st.ending = false;
    st.xray = [];
    st.botOverrides = {};
    st.soundOverrides = [];
    for (const c of npcs()) { world.removeNpc?.(c); removeCharacter(c.id); }
    for (const c of slotChars()) { c.hold = false; c.color = null; c.spectating = false; }
    st.wave = null;
    setPlayState('LOBBY');
    raise('GameEnd');
  }

  // ---- rounds ----------------------------------------------------------------
  function bookRound(winner) {
    const pts = { 1: (st.teamScores[1] || 0) - st.roundBase[1], 2: (st.teamScores[2] || 0) - st.roundBase[2] };
    st.rounds.push({ winner, points: pts });
    st.roundBase = { 1: st.teamScores[1] || 0, 2: st.teamScores[2] || 0 };
    log('round', `Round ${st.rounds.length} booked: ${winner ? `team ${winner} wins it` : 'no winner'} (${pts[1]} to ${pts[2]}).`);
    world.roundBooked?.(st.rounds.length, winner, pts);
  }
  function clockRoundWinner() {
    const pts = { 1: (st.teamScores[1] || 0) - st.roundBase[1], 2: (st.teamScores[2] || 0) - st.roundBase[2] };
    return pts[1] === pts[2] ? null : pts[1] > pts[2] ? 1 : 2;
  }
  function standingOf(team) {
    const measures = Array.isArray(rounds?.standing) && rounds.standing.length ? rounds.standing : ['roundsWon', 'totalScore'];
    return measures.map((m) => (m === 'roundsWon' ? st.rounds.filter((r) => r.winner === team).length
      : m === 'totalScore' ? st.teamScores[team] || 0
        : Math.max(0, ...st.rounds.map((r) => r.points[team] || 0))));
  }

  // ---- the winner (§3.7) -------------------------------------------------------
  function winHolds(entry, team) {
    if (!sceIsObj(entry)) return false;
    if (Array.isArray(entry.all)) return entry.all.every((e) => winHolds(e, team));
    if (Array.isArray(entry.any)) return entry.any.some((e) => winHolds(e, team));
    const which = entry.team === 'opponent' ? (team === 1 ? 2 : 1) : team;
    let v;
    switch (entry.condition) {
      case 'teamScore': v = st.teamScores[which] || 0; break;
      case 'teamAlive': v = teamAlive(which); break;
      case 'outOfLives': v = outOfLives(); break;
      case 'counter': v = counterPer(entry.name) === 'match' ? counterGet(entry.name, 'm') : counterGet(entry.name, `t${which}`); break;
      default: return false;
    }
    return compare(v, entry.compare, entry.value);
  }
  function modeWinner() {
    if (mode === 'Survival') return outOfLives() ? { outcome: 'defeat', text: 'Defeat: out of lives.' } : { outcome: 'victory', text: 'Victory.' };
    if (mode === 'FreeForAll') {
      const best = slotChars().sort((a, b) => (b.score || 0) - (a.score || 0));
      if (!best.length) return { outcome: 'draw', text: 'Nobody played.' };
      if (best[1] && best[0].score === best[1].score) return { outcome: 'draw', text: `A draw at ${best[0].score}.` };
      return { outcome: 'player', player: best[0], text: `${best[0].name || best[0].id} wins with ${best[0].score}.` };
    }
    const a = st.teamScores[1] || 0; const b = st.teamScores[2] || 0;
    if (a === b) return { outcome: 'draw', text: `A draw, ${a} each.` };
    const w = a > b ? 1 : 2;
    return { outcome: 'team', team: w, text: `${st.teamNames[w] || (w === 1 ? 'Blue' : 'Orange')} wins, ${Math.max(a, b)} to ${Math.min(a, b)}.` };
  }
  function decideWinner() {
    const wc = section.winConditions;
    if (sceIsObj(wc)) {
      if (mode === 'Survival') {
        if (winHolds(wc, 1)) return { outcome: 'victory', text: 'Victory: the win conditions hold.' };
        return section.fallbackToModeWinner ? { ...modeWinner(), text: `${modeWinner().text} (the mode's own rule, by fallback)` } : { outcome: 'defeat', text: 'Defeat: the win conditions do not hold.' };
      }
      const one = winHolds(wc, 1); const two = winHolds(wc, 2);
      if (one !== two) { const w = one ? 1 : 2; return { outcome: 'team', team: w, text: `${st.teamNames[w] || (w === 1 ? 'Blue' : 'Orange')} wins: the win conditions hold for it alone.` }; }
      if (section.fallbackToModeWinner) { const m = modeWinner(); return { ...m, text: `${m.text} (the mode's own rule, by fallback)` }; }
      return { outcome: 'draw', text: one ? 'A draw: the win conditions hold for both teams.' : 'A draw: the win conditions hold for neither team.' };
    }
    if (rounds && teamMode) {
      const a = standingOf(1); const b = standingOf(2);
      for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) { const w = a[i] > b[i] ? 1 : 2; return { outcome: 'team', team: w, text: `${st.teamNames[w] || (w === 1 ? 'Blue' : 'Orange')} wins on the standing (${a.join('/')} to ${b.join('/')}).` }; }
      }
      return { outcome: 'draw', text: `A draw on every measure (${a.join('/')}).` };
    }
    return modeWinner();
  }

  // ---- Survival waves --------------------------------------------------------
  function startWaveDirector() {
    const n = Number(rule('SurvivalStartWave')) || 1;
    st.waveRolls = new Map();
    st.wave = { n: n - 1, phase: 'break', timer: 1, plan: null, groups: [], gi: 0, spawned: 0, gateAt: 0, nextSpawn: 0 };
    beginWave();
  }
  function beginWave() {
    const w = st.wave;
    w.n += 1;
    const players = Math.max(1, Math.min(10, slotChars().length));
    w.plan = sceResolveWave(section.waves, w.n, players, rng, st.waveRolls);
    const roster = sceWaveRoster(w.plan, rng, world.spawnerCount?.() || 1);
    w.groups = roster.groups;
    w.gi = 0;
    w.spawned = 0;
    w.alive = 0;
    w.gateOpen = false;
    w.phase = 'break';
    // The first wave of a match starts about 1 s in, whatever its break (§3.4).
    w.timer = w.n === (Number(rule('SurvivalStartWave')) || 1) ? 1 : Number(w.plan.break) || 0;
    raise('WaveChanged', {}, { wave: w.n });
    log('wave', `Wave ${w.n}: ${w.plan.waveType}, ${w.groups.reduce((s, g) => s + g.types.length, 0)} bots, ${w.plan.maxAlive} at once${w.plan.standIn ? ' (some numbers are OpsForge stand-ins for the game\'s own wave table)' : ''}.`);
    world.waveChanged?.(w.n, w.plan);
  }
  function team2Npcs() { return npcs().filter((c) => c.team === 2 && c.alive); }
  function stepWaves(dt) {
    const w = st.wave;
    if (!w || st.ending) return;
    if (w.phase === 'break') {
      w.timer -= dt;
      if (w.timer <= 0) { w.phase = 'spawning'; w.nextSpawn = 0; w.groupWait = null; }
      return;
    }
    if (w.phase === 'spawning') {
      const g = w.groups[w.gi];
      if (!g) { w.phase = 'clearing'; return; }
      if (w.groupWait == null) {
        if (g.startAfter === 'cleared' && team2Npcs().length) return;
        w.groupWait = g.startDelay;
        w.gq = g.types.slice();
      }
      if (w.groupWait > 0) { w.groupWait -= dt; return; }
      w.nextSpawn -= dt;
      const maxAlive = typeof w.plan.maxAlive === 'number' ? w.plan.maxAlive : 6;
      if (w.nextSpawn <= 0 && team2Npcs().length < maxAlive && st.npcCount < SCE_NPC_CAP) {
        const type = w.gq.shift();
        if (type) {
          const ok1 = world.spawnWaveBot ? world.spawnWaveBot({ type, wave: w.n, plan: w.plan, group: g }) : true;
          if (ok1) w.spawned++;
          w.nextSpawn = Number(w.plan.spawnInterval) || 0;
        }
        if (!w.gq.length) { w.gi++; w.groupWait = null; }
      }
      return;
    }
    if (w.phase === 'clearing' && !team2Npcs().length) {
      if (w.spawned > 0) {
        raise('WaveCompleted', {}, { wave: w.n });
        if (!ownsScoring && scoring.wave) {
          addTeamPoints(1, scoring.wave);
          for (const c of slotChars()) if (c.team === 1 && c.alive && !c.spectating) c.score = (c.score || 0) + scoring.wave;
        }
        log('wave', `Wave ${w.n} cleared.`);
      }
      beginWave();
    }
  }

  // ---- deaths, reported by the play test --------------------------------------
  function reportDeath(victim, attacker = null, cause = '') {
    victim.alive = false;
    if (!victim.npc) {
      victim.deaths = (victim.deaths || 0) + 1;
      if (mode === 'Survival' && st.playState === 'LEVEL') {
        if (rule('LifeMode') === 'TeamLives') st.lives.team = Math.max(0, st.lives.team - 1);
        else st.lives.perChar.set(victim.id, (st.lives.perChar.get(victim.id) ?? rule('PlayerMaxLives')) - 1);
      }
      const pd = mode === 'FreeForAll' ? rule('Permadeath') : teamMode ? rule('TeamPermadeath') : 'Off';
      if (st.playState === 'LEVEL' && (pd === 'Everyone' || pd === `Team${victim.team}`)) victim.permadead = true;
    }
    if (attacker && attacker !== victim && st.playState === 'LEVEL') builtInKill(attacker, victim);
    if (st.playState === 'LEVEL') builtInDeath(victim);
    if (attacker && attacker !== victim) raise('PlayerKill', { attacker, victim });
    raise(victim.npc ? 'NpcDeath' : 'PlayerDeath', { victim }, {});
    void cause;
  }

  /** A character comes back: after dying, or after a revive. */
  function respawned(c) {
    c.alive = true;
    if (!c.npc && st.playState === 'LEVEL') raise('PlayerRespawned', { player: c });
  }

  function modeEndCheck() {
    if (st.playState !== 'LEVEL' || st.ending || section.overrideMatchEnd) return;
    const tgt = (id) => Number(rule(id));
    if (mode === 'FreeForAll') {
      if (slotChars().some((c) => (c.score || 0) >= tgt('ScoreObjective'))) endMatch('the score target');
    } else if (mode === 'TeamDeathMatch') {
      if ((st.teamScores[1] || 0) >= tgt('ScoreObjective') || (st.teamScores[2] || 0) >= tgt('ScoreObjective')) endMatch('the score target');
    } else if (mode === 'CaptureTheFlag') {
      if ((st.teamScores[1] || 0) >= tgt('FlagObjective') || (st.teamScores[2] || 0) >= tgt('FlagObjective')) endMatch('the flag target');
    } else if (mode === 'Domination') {
      if ((st.teamScores[1] || 0) >= tgt('DominationObjective') || (st.teamScores[2] || 0) >= tgt('DominationObjective')) endMatch('the domination target');
    }
    if (st.ending) return;
    if (mode === 'Survival' && outOfLives()) { endMatch('out of lives'); return; }
    if (teamMode && rule('TeamPermadeath') !== 'Off') {
      for (const team of [1, 2]) {
        const on = slotChars().filter((c) => c.team === team);
        if (on.length && on.every((c) => !c.alive && c.permadead)) { endMatch(`team ${team} wiped out`); return; }
      }
    }
  }

  // ---- the tick ------------------------------------------------------------
  function stepClock(dt) {
    const k = st.clock;
    if (k.zeroPending) { k.zeroPending = false; endMatch('the clock was set to 0'); return; }
    if (k.jumped) {
      k.jumped = false;
      raise('MatchTimeChanged', {}, { timeRemaining: k.remaining, timeElapsed: Math.max(1, k.elapsed) });
    }
    k.acc += dt;
    while (k.acc >= 1 && !st.ending) {
      k.acc -= 1;
      k.elapsed += 1;
      if (k.remaining > 0) {
        k.remaining -= 1;
        raise('MatchTimeChanged', {}, { timeRemaining: k.remaining, timeElapsed: k.elapsed });
        if (rounds && !anyEndRound && rounds.count > 0) {
          const len = k.duration / rounds.count;
          if (st.rounds.length < rounds.count - 1 && k.elapsed >= len * (st.rounds.length + 1)) bookRound(clockRoundWinner());
        }
        if (k.remaining === 0) {
          if (!section.overrideMatchEnd) { st.clockOutAt = st.now + 0.5; }
          else k.stopped = true;
        }
      }
    }
    if (st.clockOutAt && st.now >= st.clockOutAt) { st.clockOutAt = 0; endMatch('time ran out'); }
  }

  function tick(dt) {
    st.now += dt;
    if (st.playState === 'LEVEL' && !st.ending) {
      stepClock(dt);
      if (mode === 'Survival') stepWaves(dt);
    }
    // Delayed triggers due now, last scheduled first (§4).
    const due = st.pending.filter((p) => p.due <= st.now).sort((a, b) => b.seq - a.seq);
    if (due.length) {
      st.pending = st.pending.filter((p) => p.due > st.now);
      for (const p of due) {
        if (['victim', 'player'].some((r) => p.ev.roles[r] && p.ev.roles[r].present === false)) continue;
        runTriggerActions(p.x, p.ev, true);
      }
    }
    // Events in the order they were raised; events raised while running join the end.
    let guard = 0;
    while (st.queue.length && guard++ < 500) processEvent(st.queue.shift());
    if (guard >= 500) log('warn', 'Over 500 events in one tick: a trigger is probably causing its own event with no limit.');
    modeEndCheck();
    if (st.playState === 'TRANSITION' && st.now >= st.endAt) backToLobby();
  }

  // ---- map object state ------------------------------------------------------
  /** Does a damage box with this label play its sound now? `fileSound` is the map's switch. */
  function soundFor(label, fileSound = true) {
    if (st.playState === 'LEVEL') {
      for (let i = st.soundOverrides.length - 1; i >= 0; i--) {
        const o = st.soundOverrides[i];
        if (o.label === undefined || o.label === label) return o.sound;
      }
    }
    const block = sceArr(data.mapObjects).filter(sceIsObj);
    const hit = (label != null && block.find((e) => e.label === label)) || block.find((e) => e.label === undefined);
    if (hit && typeof hit.sound === 'boolean') return hit.sound;
    return fileSound !== false;
  }

  return {
    mode, section, scenario: data, teamMode,
    get state() { return st; },
    get playState() { return st.playState; },
    get clock() { return st.clock; },
    get log() { return st.log; },
    get result() { return st.result; },
    get rounds() { return st.rounds; },
    get wave() { return st.wave; },
    get xray() { return st.xray; },
    teamScore: (t) => st.teamScores[t] || 0,
    teamName: (t) => st.teamNames[t] || scopeTeam(t)?.name || (t === 1 ? 'Blue' : 'Orange'),
    counter: (name, scope) => counterGet(name, scope),
    counters: () => {
      const out = [];
      for (const name of Object.keys(counterDefs)) {
        const per = counterPer(name);
        if (per === 'match') out.push({ name, per, value: counterGet(name, 'm') });
        else if (per === 'team') out.push({ name, per, value: { 1: counterGet(name, 't1'), 2: counterGet(name, 't2') } });
        else out.push({ name, per, value: Object.fromEntries([...chars.values()].map((c) => [c.name || c.id, counterGet(name, `c${c.id}`)]).filter(([, v]) => v)) });
      }
      return out;
    },
    runs: (i) => st.runs.get(i) || 0,
    rule, weaponSetting, botParam, scopeFor, themeFor, soundFor, canRespawn,
    characters: () => [...chars.values()],
    character: (id) => chars.get(id) || null,
    bySlot, addCharacter, removeCharacter, setTeam, teamAlive,
    raise, reportDeath, respawned, startMatch, endMatch, tick,
    /** A flag brought home or a zone held: the mode's own objective points. Scenario-owned scoring takes none. */
    objective(c, team, points = 1, what = 'objective') {
      if (st.playState !== 'LEVEL' || st.ending || ownsScoring) return false;
      addTeamPoints(team, points);
      if (c) c.score = (c.score || 0) + (what === 'flag' ? 100 : 0);
      log('counter', `${what === 'flag' ? 'Flag captured' : 'Zone held'}: team ${team} +${points}.`, { quiet: what !== 'flag' });
      return true;
    },
    /**
     * Every flag captured with FlagRespawn off, where each flag is captured
     * once: the game ends the match, mid-round too, unless the section has
     * overrideMatchEnd.
     */
    allFlagsCaptured() {
      if (mode !== 'CaptureTheFlag' || rule('FlagRespawn') !== false) return false;
      if (st.playState !== 'LEVEL' || st.ending || section.overrideMatchEnd) return false;
      endMatch('the last flag was captured');
      return true;
    },
    livesLeft: (c) => (rule('LifeMode') === 'TeamLives' ? st.lives.team : st.lives.perChar.get(c.id) ?? rule('PlayerMaxLives')),
    logLine: log,
  };
}
