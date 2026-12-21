// ---------------------------------------------------------------------------
// scenariowizard.js — a scenario from a few questions
// ---------------------------------------------------------------------------
// The guided way in: an idea to start from, a name, the modes, the match's
// numbers, teams and players, weapons, the look, and a list of plain-English
// "when this happens, do that" recipes. The answers are written out as an
// ordinary scenario, checked the way the Manager checks it, and opened in the
// studio, where every part of it can be changed and played.
//
// The wizard writes only keys the Manager's scenario guide documents, and
// leaves anything at the game's default unwritten, as the game itself does.
//
// Top-level names start `wz` (the bundle is one scope).
// ---------------------------------------------------------------------------

import { SCN_MODES, SCN_TEAM_MODES, SCN_MANAGER_LATEST } from './scenarioschema.js';
import { validateScenario, scenarioSummary } from './scenariocheck.js';
import { checkScenario } from './scenario.js';
import { sceDescribeTrigger } from './scenarioengine.js';

const WZ_MODE_NAME = Object.fromEntries(SCN_MODES.map((m) => [m.id, m.name]));

const wzEl = (tag, props = {}, ...kids) => {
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
const wzSlug = (s) => String(s || 'scenario').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'scenario';

/** The ideas to start from. Each sets the answers it cares about. */
export const WZ_IDEAS = [
  { id: 'teamfight', name: 'Team fight, your way', note: 'Team Deathmatch with your numbers: time, score, health, weapons.', modes: ['TeamDeathMatch'], recipes: ['welcome'] },
  { id: 'rounds', name: 'Rounds', note: 'Team Deathmatch split into rounds on the clock; the better team in each round wins it.', modes: ['TeamDeathMatch'], rounds: 3, duration: 900, recipes: ['welcome'] },
  { id: 'vip', name: 'Protect the VIP', note: 'One player per team is the VIP, tougher and marked; kill theirs to score big.', modes: ['TeamDeathMatch'], vip: true, recipes: ['welcome', 'vipBounty'] },
  { id: 'ffa', name: 'Free for all, with a twist', note: 'Every player for themselves, kill streaks called out.', modes: ['FreeForAll'], recipes: ['welcome', 'streak'] },
  { id: 'survival', name: 'Survive the waves', note: 'Co-op Survival: waves that grow, shared lives.', modes: ['Survival'], waves: true, recipes: ['welcome'] },
  { id: 'ctf', name: 'Capture the flag', note: 'Your flag target and respawn time, the flag carrier called out.', modes: ['CaptureTheFlag'], recipes: ['welcome', 'flagCall'] },
  { id: 'domination', name: 'Domination', note: 'Your point target and timings.', modes: ['Domination'], recipes: ['welcome'] },
  { id: 'scratch', name: 'From scratch', note: 'Pick everything yourself.', modes: [], recipes: [] },
];

/**
 * Recipes: one tick, some triggers (and counters). `build(a)` gets the answers
 * and returns { triggers, counters, scopes } pieces; `modes` limits where it makes sense.
 */
export const WZ_RECIPES = [
  { id: 'welcome', name: 'Greet everyone when the match starts', note: 'A message panel with the scenario\'s name for five seconds.',
    build: (a) => ({ triggers: [{ onEvent: 'GameStart', actions: [{ action: 'showGameMessage', where: 'persistent', heading: a.name.slice(0, 32), text: (a.description || 'Good luck').slice(0, 64), duration: 5 }] }] }) },
  { id: 'streak', name: 'Call out a three-kill streak', note: 'Counts kills since a player\'s last death; on the third, a panel for that player and a line for everyone.',
    build: () => ({
      counters: { streak: { add: { onEvent: 'PlayerKill', role: 'attacker' }, reset: { onEvent: 'PlayerDeath' } } },
      triggers: [{ onEvent: 'PlayerKill', conditions: [{ condition: 'counter', name: 'streak', role: 'attacker', value: 3 }],
        actions: [{ action: 'showGameMessage', target: 'attacker', where: 'persistent', heading: 'Kill streak', text: 'Three in a row', duration: 3 },
          { action: 'showGameMessage', text: 'Someone is on a streak' }] }],
    }) },
  { id: 'overtime', name: 'Overtime: a minute more when it is level', note: 'Ten seconds from the end, if the teams are level, one minute is added (once).', modes: ['TeamDeathMatch', 'CaptureTheFlag', 'Domination'],
    build: () => ({ triggers: [{ onEvent: 'MatchTimeChanged', maxRuns: 1, conditions: [{ condition: 'timeRemaining', compare: '<=', value: 10 }],
      actions: [{ action: 'addMatchTime', seconds: 60 }, { action: 'showMessage', text: 'Overtime: one more minute' }] }] }) },
  { id: 'halftime', name: 'Announce half time', note: 'A banner when half the clock has gone.',
    build: (a) => ({ triggers: [{ onEvent: 'MatchTimeChanged', maxRuns: 1, conditions: [{ condition: 'timeElapsed', compare: '>=', value: Math.max(1, Math.round(a.duration / 2)) }],
      actions: [{ action: 'showMessage', text: 'Half time' }] }] }) },
  { id: 'wallPenalty', name: 'Walking into a wall costs points', note: 'Going inside a map object takes 5 points off that player; coming back out says so. Needs Manager 1.7.22015.', since: 22015, modes: ['TeamDeathMatch', 'FreeForAll', 'Survival'], scoring: true,
    build: () => ({ needsScoring: true, triggers: [
      { onEvent: 'PenaltyStarted', actions: [{ action: 'addScore', target: 'player', points: -5 }] },
      { onEvent: 'PenaltyEnded', actions: [{ action: 'showGameMessage', target: 'player', text: 'Back in play' }] }] }) },
  { id: 'crateBonus', name: 'Breaking a crate scores', note: 'Whoever breaks a destructible crate gets 25 points. Needs Manager 1.7.22015.', since: 22015, modes: ['TeamDeathMatch', 'FreeForAll', 'Survival'], scoring: true,
    build: () => ({ needsScoring: true, triggers: [{ onEvent: 'ObjectDestroyed', conditions: [{ condition: 'objectType', value: 'crate' }], actions: [{ action: 'addScore', target: 'player', points: 25 }] }] }) },
  { id: 'vipBounty', name: 'Killing the VIP scores 500 for the team', note: 'Needs the VIP. The killer\'s team gets 500 and everyone hears about it.', modes: ['TeamDeathMatch'], needsVip: true, scoring: true,
    build: () => ({ needsScoring: true, triggers: [{ onEvent: 'PlayerKill', conditions: [{ condition: 'scenarioTag', role: 'victim', value: 'vip' }],
      actions: [{ action: 'addTeamScore', teamOf: 'attacker', points: 500 }, { action: 'showMessage', text: 'A VIP is down' }] }] }) },
  { id: 'flagCall', name: 'Call out the flag carrier', note: 'When a flag is picked up, everyone sees a line, and the carrier glows for the other team for 10 s.', modes: ['CaptureTheFlag'],
    build: () => ({ triggers: [
      { onEvent: 'FlagGrabbed', actions: [{ action: 'showGameMessage', text: 'The flag is taken' }] },
      { onEvent: 'FlagGrabbed', actions: [{ action: 'setXRay', viewerTeam: 1, target: 'player', enabled: true }], conditions: [{ condition: 'team', role: 'player', value: 2 }] },
      { onEvent: 'FlagGrabbed', actions: [{ action: 'setXRay', viewerTeam: 2, target: 'player', enabled: true }], conditions: [{ condition: 'team', role: 'player', value: 1 }] },
      { onEvent: 'FlagGrabbed', delay: 10, actions: [{ action: 'setXRay', viewerTeam: 1, target: 'player', enabled: false }], conditions: [{ condition: 'team', role: 'player', value: 2 }] },
      { onEvent: 'FlagGrabbed', delay: 10, actions: [{ action: 'setXRay', viewerTeam: 2, target: 'player', enabled: false }], conditions: [{ condition: 'team', role: 'player', value: 1 }] }] }) },
  { id: 'ambush', name: 'An ambush at a labelled spot', note: 'Thirty seconds in, two SMG bots for team 2 around every object labelled "ambush". Label an object ambush in the inspector; needs a bot grid.', modes: ['TeamDeathMatch', 'Survival', 'CaptureTheFlag', 'Domination'], needsLabel: 'ambush',
    build: () => ({ triggers: [{ onEvent: 'MatchTimeChanged', maxRuns: 1, conditions: [{ condition: 'timeElapsed', compare: '>=', value: 30 }],
      actions: [{ action: 'spawnBot', team: 2, type: 'SMG', count: 2, position: 'label', label: 'ambush', radius: 2, minRadius: 0.5 }, { action: 'showMessage', text: 'Ambush!' }] }] }) },
];

/** Fresh answers. */
export function wzAnswers() {
  return {
    step: 0, idea: null, name: 'My scenario', description: '', author: '', modes: [], duration: 300, scoreTarget: null, respawn: 3,
    friendlyFire: false, difficulty: 'Normal', rounds: 0, vip: false, team1: '', team2: '', health1: 1, health2: 1, damage1: 1, damage2: 1,
    holsters: false, infiniteAmmo: false, lives: 5, lifeMode: 'TeamLives', waves: false, theme: '', team1Theme: '', team2Theme: '',
    recipes: new Set(), manager: SCN_MANAGER_LATEST,
  };
}

/** Does a recipe suit the answers? One that owns scoring needs modes, all of them ones it suits: owning scoring stops a flag or a point scoring by itself. */
export function wzFits(r, a) {
  if (r.needsVip && !a.vip) return false;
  if (r.since && a.manager < r.since) return false;
  if (!r.modes || (!a.modes.length && !r.scoring)) return true;
  if (r.scoring) return a.modes.length > 0 && a.modes.every((m) => r.modes.includes(m));
  return a.modes.some((m) => r.modes.includes(m));
}

const WZ_TARGET_RULE = { FreeForAll: 'ScoreObjective', TeamDeathMatch: 'ScoreObjective', CaptureTheFlag: 'FlagObjective', Domination: 'DominationObjective' };

/** The answers written out as a scenario. `themes` is the studio's starter list: [{ id, name, theme }]. */
export function wzBuild(a, { themes = [] } = {}) {
  const doc = { version: 1, id: wzSlug(a.name), name: a.name.trim() || 'My scenario' };
  if (a.author.trim()) doc.author = a.author.trim();
  if (a.description.trim()) doc.description = a.description.trim();
  const modes = a.modes.length ? a.modes : [];
  const pieces = [...a.recipes].map((id) => WZ_RECIPES.find((r) => r.id === id)).filter((r) => r && wzFits(r, a))
    .map((r) => r.build(a));
  const ownsScoring = pieces.some((p) => p.needsScoring);
  // Themes the answers name: copied into the file under their starter's name.
  const used = new Set([a.theme, a.team1Theme, a.team2Theme].filter(Boolean));
  if (used.size && a.manager >= SCN_MANAGER_LATEST) {
    doc.themes = {};
    for (const id of used) {
      const s = themes.find((x) => x.id === id);
      if (s) doc.themes[s.name] = JSON.parse(JSON.stringify(s.theme));
    }
    if (a.theme) doc.theme = themes.find((x) => x.id === a.theme)?.name;
    if (!Object.keys(doc.themes).length) delete doc.themes;
  }
  const themeName = (id) => themes.find((x) => x.id === id)?.name;
  if (modes.length) {
    doc.modes = {};
    for (const m of modes) {
      const sec = {};
      const rules = {};
      if (a.duration && a.duration !== 300) rules.GameDuration = a.duration;
      if (a.respawn !== 3) rules.PlayerRespawnTime = a.respawn;
      if (a.friendlyFire) rules.FriendlyFire = true;
      if (a.difficulty !== 'Normal') rules.BotDifficulty = a.difficulty;
      if (a.scoreTarget && WZ_TARGET_RULE[m]) rules[WZ_TARGET_RULE[m]] = a.scoreTarget;
      if (a.holsters) rules.WeaponSource = ['Spawners', 'Holsters'];
      if (m === 'Survival') { rules.LifeMode = a.lifeMode; if (a.lifeMode === 'TeamLives') rules.TeamMaxLives = a.lives; else if (a.lifeMode === 'IndividualLives') rules.PlayerMaxLives = a.lives; }
      if (Object.keys(rules).length) sec.rules = rules;
      const scopes = [];
      if (SCN_TEAM_MODES.includes(m)) {
        for (const t of m === 'Survival' ? [1] : [1, 2]) {
          const s = { scopeType: 'team', id: t };
          const name = a[`team${t}`].trim();
          if (name) s.name = name.slice(0, 32);
          const stats = {};
          if (a[`health${t}`] !== 1) stats.healthMultiplier = a[`health${t}`];
          if (a[`damage${t}`] !== 1) stats.damageMultiplier = a[`damage${t}`];
          if (a.infiniteAmmo) stats.infiniteAmmo = true;
          if (Object.keys(stats).length) s.stats = stats;
          if (a.holsters) s.holsters = { waistLeft: 'Handgun', backRight: 'SMG' };
          const th = themeName(a[`team${t}Theme`]);
          if (th && a.manager >= SCN_MANAGER_LATEST) s.theme = th;
          if (Object.keys(s).length > 2) scopes.push(s);
        }
        if (a.vip && m !== 'Survival') {
          scopes.push({ scopeType: 'scenarioTag', id: 'vip', label: 'VIP', required: true, maxPlayers: 1, stats: { healthMultiplier: 2 } });
        }
      } else if (a.infiniteAmmo || a.holsters) {
        // Free For All has no teams: the values go on every player slot.
        for (let n = 1; n <= 10; n++) {
          const s = { scopeType: 'player', id: n };
          if (a.infiniteAmmo) s.stats = { infiniteAmmo: true };
          if (a.holsters) s.holsters = { waistLeft: 'Handgun', backRight: 'SMG' };
          scopes.push(s);
        }
      }
      if (scopes.length) sec.scopes = scopes;
      if (a.rounds > 1 && SCN_TEAM_MODES.includes(m) && m !== 'Survival') sec.rounds = { count: a.rounds };
      if (m === 'Survival' && a.waves) {
        sec.waves = {
          base: { waveType: 'distributed', spawnBudget: 6, distribution: { Handgun: 3, SMG: 2, Shotgun: 1 } },
          scaler: [{ count: 'waves', parameter: 'spawnBudget', operation: 'additive', value: 3 }, { count: 'allPlayers', parameter: 'spawnBudget', operation: 'additive', value: 2 }],
        };
      }
      if (ownsScoring) sec.scoring = { overrideScoring: true };
      doc.modes[m] = sec;
    }
  }
  const triggers = []; const counters = {};
  for (const p of pieces) {
    if (p.triggers) triggers.push(...p.triggers);
    if (p.counters) Object.assign(counters, p.counters);
  }
  // A scenario that owns scoring has to score the kills itself.
  if (ownsScoring) {
    triggers.unshift({ onEvent: 'PlayerKill', actions: [{ action: 'addScore', target: 'attacker', points: 100 }, ...(modes.some((m) => m === 'TeamDeathMatch' || m === 'Survival') ? [{ action: 'addTeamScore', teamOf: 'attacker', points: 100 }] : [])] });
  }
  if (Object.keys(counters).length) doc.counters = counters;
  if (triggers.length) doc.triggers = triggers;
  return doc;
}

/**
 * Render the wizard into `host`. `deps`: { mapObjects(), themes (starter list),
 * done(text), cancel(), manager }.
 */
export function renderWizard(host, deps, a = wzAnswers()) {
  a.manager = deps.manager ?? a.manager;
  const steps = [
    ['Start from', stepIdea], ['Name it', stepName], ['Modes', stepModes], ['The match', stepMatch],
    ['Teams & players', stepTeams], ['Weapons', stepWeapons], ['The look', stepLook], ['What happens', stepRecipes], ['Review', stepReview],
  ];
  const draw = () => {
    host.replaceChildren();
    const nav = wzEl('ol', { className: 'wz-steps' }, steps.map(([label], i) => wzEl('li', { className: i === a.step ? 'on' : i < a.step ? 'done' : '' },
      wzEl('button', { type: 'button', disabled: i > a.step && !a.idea, onclick: () => { a.step = i; draw(); } }, label))));
    const body = wzEl('div', { className: 'wz-body scroll' });
    steps[a.step][1](body);
    const back = wzEl('button', { type: 'button', className: 'btn ghost', disabled: a.step === 0, onclick: () => { a.step--; draw(); } }, 'Back');
    const next = a.step < steps.length - 1
      ? wzEl('button', { type: 'button', className: 'btn accent', disabled: !a.idea, onclick: () => { a.step++; draw(); } }, 'Next')
      : wzEl('button', { type: 'button', className: 'btn accent', onclick: finish }, 'Create the scenario');
    host.append(wzEl('div', { className: 'scn-ed-bar' }, wzEl('b', {}, 'Guided scenario'), wzEl('span', { className: 'hint' }, `step ${a.step + 1} of ${steps.length}`),
      wzEl('button', { type: 'button', className: 'btn ghost', onclick: deps.cancel }, 'Cancel')), nav, body, wzEl('div', { className: 'wz-foot' }, back, next));
  };
  const field = (label, control, hint) => wzEl('label', { className: 'scn-f' }, wzEl('span', {}, label), control, hint ? wzEl('small', {}, hint) : '');
  const num = (key, { min, max, step = 1 } = {}) => {
    const i = wzEl('input', { type: 'number', value: a[key] ?? '', min, max, step });
    i.oninput = () => { const v = Number(i.value); a[key] = i.value === '' ? null : Number.isFinite(v) ? v : a[key]; };
    return i;
  };
  const text = (key, max = 64) => { const i = wzEl('input', { type: 'text', value: a[key], maxLength: max }); i.oninput = () => { a[key] = i.value; }; return i; };
  const sel = (key, options, onchange) => {
    const s = wzEl('select');
    for (const [v, l] of options) s.append(wzEl('option', { value: v }, l));
    s.value = String(a[key]);
    s.onchange = () => { a[key] = typeof a[key] === 'number' ? Number(s.value) : s.value === 'true' ? true : s.value === 'false' ? false : s.value; onchange?.(); };
    return s;
  };
  const playable = () => {
    try { return new Set(checkScenario({ version: 1 }, deps.mapObjects()).modes.filter((m) => m.playable).map((m) => m.mode)); } catch { return new Set(); }
  };

  function stepIdea(body) {
    body.append(wzEl('p', { className: 'hint' }, 'What kind of match should it be? Each idea fills in sensible answers you can change on the next pages.'));
    const grid = wzEl('div', { className: 'scn-templates' });
    for (const idea of WZ_IDEAS) {
      grid.append(wzEl('button', { type: 'button', className: 'scn-template' + (a.idea === idea.id ? ' on' : ''), onclick: () => {
        a.idea = idea.id;
        a.modes = idea.modes.slice();
        a.recipes = new Set(idea.recipes);
        a.rounds = idea.rounds || 0;
        if (idea.duration) a.duration = idea.duration;
        a.vip = !!idea.vip;
        a.waves = !!idea.waves;
        if (a.name === 'My scenario' && idea.id !== 'scratch') a.name = idea.name;
        a.step = 1;
        draw();
      } }, wzEl('b', {}, idea.name), wzEl('span', {}, idea.note)));
    }
    body.append(grid);
  }
  function stepName(body) {
    body.append(field('Name', text('name', 64), 'What the Manager lists it as.'),
      field('Description', (() => { const t = wzEl('textarea', { rows: 3, value: a.description, maxLength: 512 }); t.oninput = () => { a.description = t.value; }; return t; })(), 'A line or two on what is different about it.'),
      field('Author', text('author', 64)));
  }
  function stepModes(body) {
    const can = playable();
    body.append(wzEl('p', { className: 'hint' }, 'Which modes the scenario is for. The Manager offers it only on a map that can play one of them. Ticked modes this map cannot play yet are marked.'));
    for (const m of SCN_MODES) {
      const c = wzEl('input', { type: 'checkbox', checked: a.modes.includes(m.id) });
      c.onchange = () => { a.modes = c.checked ? [...new Set([...a.modes, m.id])] : a.modes.filter((x) => x !== m.id); draw(); };
      body.append(wzEl('label', { className: 'flagopt wz-mode' }, c, m.name, can.has(m.id) ? '' : wzEl('small', { className: 'bad' }, ' · this map cannot play it yet')));
    }
    if (!a.modes.length) body.append(wzEl('p', { className: 'hint' }, 'None ticked: the scenario runs in whichever mode is played, with only its triggers.'));
  }
  function stepMatch(body) {
    const targets = a.modes.map((m) => WZ_TARGET_RULE[m]).filter(Boolean);
    body.append(field('Match length (seconds)', num('duration', { min: 1, max: 43200 }), '300 is the game\'s five minutes.'),
      field('Respawn time (seconds)', num('respawn', { min: 0, max: 60 })),
      targets.length ? field('Score target', num('scoreTarget', { min: 1 }), `Left empty: the mode's own (${[...new Set(targets)].join(', ')}).`) : '',
      a.modes.includes('Survival') ? field('Lives', sel('lifeMode', [['TeamLives', 'Shared by the team'], ['IndividualLives', 'Each player\'s own'], ['Unlimited', 'Unlimited'], ['Permadeath', 'One life']]), 'How Survival counts deaths.') : '',
      a.modes.includes('Survival') && (a.lifeMode === 'TeamLives' || a.lifeMode === 'IndividualLives') ? field('How many', num('lives', { min: 1, max: 99 })) : '',
      a.modes.includes('Survival') ? wzEl('label', { className: 'flagopt' }, (() => { const c = wzEl('input', { type: 'checkbox', checked: a.waves }); c.onchange = () => { a.waves = c.checked; }; return c; })(), 'Waves that grow each wave and with each player') : '',
      a.modes.some((m) => SCN_TEAM_MODES.includes(m) && m !== 'Survival') ? field('Rounds', num('rounds', { min: 0, max: 20 }), '0 or 1 is one match; more splits the clock into rounds.') : '',
      field('Friendly fire', sel('friendlyFire', [['false', 'off'], ['true', 'on']])),
      field('Bot difficulty', sel('difficulty', [['Easy', 'Easy'], ['Normal', 'Normal'], ['Hard', 'Hard']])));
  }
  function stepTeams(body) {
    const team = a.modes.some((m) => SCN_TEAM_MODES.includes(m));
    if (!team) { body.append(wzEl('p', { className: 'hint' }, 'Free For All has no teams. Every player gets the same values; pick weapons next.')); return; }
    for (const t of a.modes.includes('Survival') && a.modes.length === 1 ? [1] : [1, 2]) {
      body.append(wzEl('h4', {}, `Team ${t}`), field('Name', text(`team${t}`, 32), 'Shown on the scoreboard; empty keeps Blue/Orange.'),
        field('Health ×', num(`health${t}`, { min: 0.1, max: 10, step: 0.1 })), field('Damage ×', num(`damage${t}`, { min: 0.1, max: 10, step: 0.1 })));
    }
    if (a.modes.some((m) => m !== 'Survival' && SCN_TEAM_MODES.includes(m))) {
      body.append(wzEl('label', { className: 'flagopt' }, (() => { const c = wzEl('input', { type: 'checkbox', checked: a.vip }); c.onchange = () => { a.vip = c.checked; if (c.checked) a.recipes.add('vipBounty'); draw(); }; return c; })(),
        'A VIP on each team: the operator gives one player per team the VIP tag; double health'));
    }
  }
  function stepWeapons(body) {
    body.append(wzEl('label', { className: 'flagopt' }, (() => { const c = wzEl('input', { type: 'checkbox', checked: a.holsters }); c.onchange = () => { a.holsters = c.checked; }; return c; })(), 'Start with a handgun and an SMG in the holsters (as well as the spawners)'),
      wzEl('label', { className: 'flagopt' }, (() => { const c = wzEl('input', { type: 'checkbox', checked: a.infiniteAmmo }); c.onchange = () => { a.infiniteAmmo = c.checked; }; return c; })(), 'Infinite ammo'),
      wzEl('p', { className: 'hint' }, 'Damage, rate of fire and magazine size per weapon are in the Weapons section once it is created.'));
  }
  function stepLook(body) {
    if (a.manager < SCN_MANAGER_LATEST) { body.append(wzEl('p', { className: 'hint' }, 'Themes need Manager 1.7.22015; the target Manager is the earlier one, so the look stays the game\'s own.')); return; }
    const opts = [['', 'The game\'s own look'], ...deps.themes.filter((t) => t.id !== 'blank').map((t) => [t.id, t.name])];
    body.append(wzEl('p', { className: 'hint' }, 'A theme restyles the effects (deaths, tracers, hits, explosions) and the guns. Start from one of OpsForge\'s and change it in the Themes section; the Effects and Guns tabs on the right show it.'),
      field('Everyone', sel('theme', opts)));
    if (a.modes.some((m) => SCN_TEAM_MODES.includes(m) && m !== 'Survival')) body.append(field('Team 1 instead', sel('team1Theme', opts)), field('Team 2 instead', sel('team2Theme', opts)));
    for (const t of deps.themes.filter((x) => x.id !== 'blank')) body.append(wzEl('p', { className: 'hint' }, wzEl('b', {}, t.name), ': ', t.note));
  }
  function stepRecipes(body) {
    body.append(wzEl('p', { className: 'hint' }, 'Things that happen during the match. Each becomes a trigger you can read and change in Triggers.'));
    for (const r of WZ_RECIPES) {
      const blocked = (r.needsVip && !a.vip) || (r.since && a.manager < r.since);
      const fits = blocked || wzFits(r, a);
      const c = wzEl('input', { type: 'checkbox', checked: a.recipes.has(r.id) && fits && !blocked, disabled: !fits || blocked });
      c.onchange = () => { if (c.checked) a.recipes.add(r.id); else a.recipes.delete(r.id); };
      body.append(wzEl('label', { className: 'flagopt wz-recipe' + (fits && !blocked ? '' : ' off') }, c, wzEl('span', {}, wzEl('b', {}, r.name), wzEl('small', {}, r.note,
        !fits ? (r.scoring ? ' (it takes over scoring, so it needs modes, and only Team Deathmatch, Free For All or Survival)' : ' (not for the modes picked)') : r.needsVip && !a.vip ? ' (needs the VIP)' : r.since && a.manager < r.since ? ' (needs the later Manager)' : ''))));
    }
  }
  function stepReview(body) {
    const doc = wzBuild(a, { themes: deps.themes });
    const text = `${JSON.stringify(doc, null, 2)}\n`;
    const r = validateScenario(text, { manager: a.manager });
    const s = scenarioSummary(doc) || {};
    body.append(wzEl('h4', {}, doc.name),
      wzEl('p', {}, `${s.modes?.length ? s.modes.map((m) => WZ_MODE_NAME[m]).join(', ') : 'Any mode'} · ${(doc.triggers || []).length} trigger(s)${doc.themes ? ` · ${Object.keys(doc.themes).length} theme(s)` : ''}`),
      wzEl('div', { className: 'sc-head ' + (r.ok ? 'ok' : 'bad') }, r.ok ? '✓ The Manager would accept it.' : `✗ ${r.errors[0]?.message}`));
    if (doc.triggers?.length) body.append(wzEl('h5', {}, 'What happens'), wzEl('ul', { className: 'wz-says' }, doc.triggers.map((t) => wzEl('li', {}, sceDescribeTrigger(t)))));
    for (const w of r.warnings.slice(0, 6)) body.append(wzEl('div', { className: 'scn-warn' }, w.message));
    body.append(wzEl('p', { className: 'hint' }, 'Create opens it in the studio: every section to adjust, the Effects and Guns tabs to see the look, and Play test to try it on this map.'));
  }
  function finish() {
    const doc = wzBuild(a, { themes: deps.themes });
    deps.done(`${JSON.stringify(doc, null, 2)}\n`);
  }
  draw();
  return a;
}
