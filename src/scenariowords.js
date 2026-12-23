// ---------------------------------------------------------------------------
// scenariowords.js — a scenario in plain words
// ---------------------------------------------------------------------------
// The step-by-step scenario builder says everything in the words a person
// running a match would use, and this file is where those words live: a name
// and a line of help for every rule, weapon, bot, holster, wave key, event,
// condition, action and parameter the Manager's scenario guide documents, the
// steps each setting belongs to, the ready-made events, and the plain
// sentence a trigger or a tally reads as. A test holds it to scenarioschema.js,
// so a key the guide adds cannot go unlabelled.
//
// What a setting does is said only where the guide (or the game's own lobby)
// says it; otherwise the row shows the lobby's own name and nothing more.
//
// No DOM, no three.js. Top-level names start `SW_` / `sw` (the bundle is one
// scope).
// ---------------------------------------------------------------------------

import {
  SCN_MODES, SCN_TEAM_MODES, SCN_RULE_BY_ID, scnRuleFor, SCN_EVENTS, SCN_CONDITIONS, SCN_ACTIONS,
} from './scenarioschema.js';

const swIsObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const swArr = (v) => (Array.isArray(v) ? v : []);
const swClone = (v) => JSON.parse(JSON.stringify(v));

// -- modes ----------------------------------------------------------------------------

export const SW_MODE_TEXT = {
  FreeForAll: 'Every player for themselves. The highest score wins.',
  TeamDeathMatch: 'Blue against orange. The team with more points wins.',
  CaptureTheFlag: 'Take the other team\'s flag back to your base.',
  Domination: 'Hold the capture zones to earn points.',
  Survival: 'The players together against waves of bots.',
};
export const SW_MODE_NAME = Object.fromEntries(SCN_MODES.map((m) => [m.id, m.name]));
export const SW_TEAM_NAME = { 1: 'Blue team', 2: 'Orange team' };

// -- names of things ---------------------------------------------------------------------

/** A weapon, in either spelling (the object/holster word or the rule word), as the lobby names it. */
export const SW_WEAPON = {
  Handgun: 'Revolver', SMG: 'Tommy gun', Shotgun: 'Shotgun', Sniper: 'Sniper rifle', Grenade: 'Grenade',
  Healthpack: 'Health kit', RiotShield: 'Riot shield', RPG: 'RPG', Flashbang: 'Flashbang', MinigunMounted: 'Mounted minigun',
  None: 'Empty', Revolver: 'Revolver', TommyGun: 'Tommy gun', SniperRifle: 'Sniper rifle', HealthKit: 'Health kit',
  Riotshield: 'Riot shield',
};
export const swWeapon = (w) => SW_WEAPON[w] || w;

export const SW_BOT = {
  Handgun: 'Revolver bot', SMG: 'Tommy gun bot', Shotgun: 'Shotgun bot', Sniper: 'Sniper bot', HandgunShield: 'Shield bot',
  RPG: 'RPG bot', Drone: 'Drone', CorruptedHandgun: 'Corrupted revolver bot', CorruptedSMG: 'Corrupted tommy gun bot',
  CorruptedShotgun: 'Corrupted shotgun bot', CorruptedSniper: 'Corrupted sniper bot', CorruptedRPG: 'Corrupted RPG bot',
  Helicopter: 'Helicopter (the boss)',
};
export const swBot = (b) => (b === '' ? 'a human' : SW_BOT[b] || b);

export const SW_HOLSTER = {
  backLeft: 'Left shoulder', backRight: 'Right shoulder', chestLeft: 'Left chest', chestRight: 'Right chest',
  waistLeft: 'Left hip', waistRight: 'Right hip',
};
/** The holster slots as the rules name them (HolsterWeapons<Slot>), to the scope's slot words. */
export const SW_HOLSTER_RULE = {
  backLeft: 'HolsterWeaponsBackLeft', backRight: 'HolsterWeaponsBackRight', chestLeft: 'HolsterWeaponsChestLeft',
  chestRight: 'HolsterWeaponsChestRight', waistLeft: 'HolsterWeaponsWaistLeft', waistRight: 'HolsterWeaponsWaistRight',
};

export const SW_STAT = {
  healthMultiplier: { label: 'Health', help: '× normal health. 1 is normal.' },
  damageMultiplier: { label: 'Damage', help: '× the damage their guns, RPGs and grenades do. Above about 2 kills a normal player in one hit.' },
  infiniteAmmo: { label: 'Unlimited ammo', help: 'Their weapons never run out.' },
};

export const SW_WEAPON_SETTING = {
  damagePerHit: { label: 'Damage per hit' },
  roundsPerReload: { label: 'Shots before reloading' },
  secondsBetweenShots: { label: 'Seconds between shots', help: 'The shortest gap from one shot to the next.' },
  infiniteAmmo: { label: 'Unlimited ammo' },
  blastDamage: { label: 'Blast damage' },
  blastRadius: { label: 'Blast reaches', unit: 'm' },
  healPerSecond: { label: 'Healing a second', help: 'Given each second, for three seconds.' },
  healRadius: { label: 'Healing reaches', unit: 'm' },
  shieldHealth: { label: 'Shield strength', help: 'The damage it takes before it breaks.' },
};
/** Where a weapon's normal value needs a word. It replaces the setting's own help. */
export const SW_WEAPON_NOTE = {
  'Shotgun.damagePerHit': 'Per pellet: a shot is ten pellets.',
  'Shotgun.roundsPerReload': 'Shots per pump.',
  'MinigunMounted.roundsPerReload': 'Shots before it overheats.',
  'Handgun.secondsBetweenShots': '0: as fast as the trigger is pulled.',
};

export const SW_BOT_GROUP = { all: 'Every bot', team1: 'Blue team\'s bots', team2: 'Orange team\'s bots' };
export const SW_BOT_PARAM = {
  damageMultiplier: { label: 'Damage', help: '× the damage their weapons do.' },
  healthMultiplier: { label: 'Health', help: '× their health.' },
  accuracyMultiplier: { label: 'Aim', help: '2 halves their aim error, 0.5 doubles it. Drones and the helicopter ignore it.' },
  fireRateMultiplier: { label: 'Fire rate', help: '2 shoots twice as often. Drones and the helicopter ignore it.' },
};

// -- the rules ----------------------------------------------------------------------------
// `step` is the builder step a rule is set in; `more` puts it under "More settings".
// `lobby` is the lobby's own name for it, shown under the plain one, so a host
// who knows the lobby finds it.

export const SW_RULE = {
  GameDuration: { step: 'match', label: 'Match length', lobby: 'Game Duration', clock: true, help: 'The match ends when the clock runs out.' },
  ScoreObjective: { step: 'match', label: 'Points to win', lobby: 'Score Objective', help: 'The match ends as soon as someone has this many.', teamHelp: 'The match ends as soon as a team has this many.' },
  FlagObjective: { step: 'match', label: 'Captures to win', lobby: 'Flags Objective', help: 'The match ends as soon as a team has captured this many flags.' },
  FlagRespawn: { step: 'match', label: 'Flags come back after a capture', lobby: 'Flag Respawn', help: 'Off: a captured flag is gone for the rest of the match, so each can be captured once, and the last capture ends the match unless only your events end it. A new round does not bring flags back.' },
  DominationObjective: { step: 'match', label: 'Points to win', lobby: 'Domination Objective', help: 'Held capture zones earn the points; the match ends as soon as a team has this many.' },
  LifeMode: { step: 'match', label: 'Lives', lobby: 'Life Mode',
    options: { IndividualLives: 'Each player has their own', TeamLives: 'The team shares them', Permadeath: 'One life each', Unlimited: 'Unlimited' } },
  PlayerMaxLives: { step: 'match', label: 'Lives for each player', lobby: 'Individual Player Lives' },
  TeamMaxLives: { step: 'match', label: 'Lives the team shares', lobby: 'Shared Team Lives' },
  SurvivalStartWave: { step: 'match', label: 'Start at wave', lobby: 'Start Wave' },
  Permadeath: { step: 'match', label: 'One life only', lobby: 'Permadeath', options: { Off: 'No, players come back', Everyone: 'Yes, out after one death' } },
  TeamPermadeath: { step: 'match', label: 'One life only for', lobby: 'Team Permadeath',
    options: { Off: 'Nobody', Team1: 'The blue team', Team2: 'The orange team', Everyone: 'Everyone' } },
  PlayerRespawnTime: { step: 'match', label: 'Wait before coming back', lobby: 'Player Respawn Time', help: 'Seconds a player who died waits to respawn.' },
  FriendlyFire: { step: 'match', label: 'Friendly fire', lobby: 'Friendly Fire', help: 'Players can hurt their own team.', survivalHelp: 'Players can hurt each other.' },
  RespawnInvulnerabilityTime: { step: 'match', more: true, label: 'Spawn protection', lobby: 'Respawn Invulnerability Time', help: 'Seconds a player cannot be hurt after coming back.' },
  DamageModifier: { step: 'match', more: true, label: 'Weapon damage', lobby: 'Damage Modifier', help: 'How hard every weapon hits: 100 % is normal, 200 % twice as hard.' },
  DamageBoxDamageModifier: { step: 'match', more: true, label: 'Damage box damage', lobby: 'Damage Box Modifier', help: 'How hard damage boxes hurt: 100 % is normal.' },
  BarrierPenaltyTime: { step: 'match', more: true, label: 'Time out after walking into scenery', lobby: 'Penalty Time',
    help: 'A player whose head or body goes into a wall or a crate cannot shoot or pick anything up; once they are out, they wait this long.',
    flagHelp: 'A player whose head or body goes into a wall or a crate cannot shoot or pick anything up, and drops the flag; once they are out, they wait this long.' },
  RequirePlayersInSpawnZone: { step: 'match', more: true, label: 'Everyone stands in their spawn zone to start', lobby: 'Require Players In Spawn Zones At Match Start' },
  ShowSpawnZoneArrowInLobby: { step: 'match', more: true, label: 'Show the way to the spawn zone in the lobby', lobby: 'Show Arrow To Spawn Zone In Lobby' },
  ShowDistanceToObjective: { step: 'match', more: true, label: 'Show the distance to the objective', lobby: 'Show Distance To Objective' },
  HideMapOnLobby: { step: 'match', more: true, label: 'Hide the map in the lobby', lobby: 'Hide Map In Lobby' },
  ShowVest: { step: 'match', more: true, label: 'Players wear their vest', lobby: 'Show Vest' },
  ShowHelmet: { step: 'match', more: true, label: 'Players wear a helmet', lobby: 'Show Helmet' },

  WeaponSource: { step: 'weapons', label: 'Where weapons come from', lobby: 'Weapon Source',
    options: { Spawners: 'Spawners on the map', Holsters: 'Holsters: players start carrying them' } },
  EnableAllowedWeapons: { step: 'weapons', label: 'Which weapons the spawners offer', lobby: 'Enable Allowed Weapons', pair: 'AllowedWeapons' },
  AllowedWeapons: { step: 'weapons', label: 'Weapons the spawners offer', lobby: 'Allowed Weapons', partOf: 'EnableAllowedWeapons' },
  EnableWeaponRespawnTimePerWeaponType: { step: 'weapons', label: 'A taken weapon is replaced after', lobby: 'Weapon Respawn Time', pair: 'WeaponRespawnTime',
    help: 'Seconds before a spawner or a holster has a new one ready.' },
  WeaponRespawnTime: { step: 'weapons', label: 'Weapon respawn', lobby: 'Weapon Respawn Time', partOf: 'EnableWeaponRespawnTimePerWeaponType' },
  WeaponDespawnTime: { step: 'weapons', more: true, label: 'A dropped weapon vanishes after', lobby: 'Weapon Despawn Time', help: 'Seconds a weapon left on the floor stays there.' },
  SingleWeaponPerSpawner: { step: 'weapons', more: true, label: 'One weapon per spawner', lobby: 'Single Weapon Per Spawner' },
  OneHandShootAllowed: { step: 'weapons', more: true, label: 'One-handed firing', lobby: 'One-Handed Firing Allowed' },

  BotDifficulty: { step: 'bots', label: 'Bot difficulty', lobby: 'Bot Difficulty', options: { Easy: 'Easy', Normal: 'Normal', Hard: 'Hard' } },
  SilentBotSpawning: { step: 'bots', label: 'Bots spawn silently', lobby: 'Silent Bot Spawning' },
};
for (const w of ['Handgun', 'SMG', 'Shotgun', 'Sniper', 'Grenade', 'Healthpack', 'Riotshield', 'RPG', 'Flashbang']) {
  SW_RULE[`WeaponRespawnTime${w}`] = { step: 'weapons', label: swWeapon(w), lobby: `${swWeapon(w)} Respawn Time`, partOf: 'EnableWeaponRespawnTimePerWeaponType' };
}
for (const [slot, id] of Object.entries(SW_HOLSTER_RULE)) {
  SW_RULE[id] = { step: 'weapons', more: true, holsterRule: slot, label: `Allowed in the ${SW_HOLSTER[slot].toLowerCase()} holster`, lobby: id.replace(/([a-z])([A-Z])/g, '$1 $2'),
    help: 'What a player may carry here. A starting weapon it does not allow is swapped for the first one it does.' };
}

/** A rule's help in a mode: some say it differently where there are teams, flags, or one side. */
export function swRuleHelp(id, mode, sec) {
  const w = SW_RULE[id] || {};
  if (id === 'GameDuration' && sec?.overrideMatchEnd === true) return 'Only your events end this match: the clock still counts down, and an event can end the match when it runs out.';
  if (mode === 'Survival' && w.survivalHelp) return w.survivalHelp;
  if (mode === 'CaptureTheFlag' && w.flagHelp) return w.flagHelp;
  if (SCN_TEAM_MODES.includes(mode) && mode !== 'Survival' && w.teamHelp) return w.teamHelp;
  return w.help || '';
}

/**
 * Why a rule would change nothing in `mode` with the section `sec` as it
 * stands, or '' when it can. Only what the game itself says: a respawn wait
 * when nobody comes back, a score target when only events end the match,
 * spawner rules with weapons from holsters only, holster rules with weapons
 * from spawners only. The holsters refill on the same respawn and despawn
 * times as the spawners, so those two count for both.
 */
export function swRuleIdle(mode, id, sec) {
  const rules = swIsObj(sec?.rules) ? sec.rules : {};
  const has = (k) => !!scnRuleFor(mode, k);
  const val = (k) => (k in rules ? rules[k] : scnRuleFor(mode, k)?.def);
  const src = swArr(val('WeaponSource'));
  const oneLife = (has('Permadeath') && val('Permadeath') === 'Everyone') || (has('TeamPermadeath') && val('TeamPermadeath') === 'Everyone')
    || (has('LifeMode') && val('LifeMode') === 'Permadeath');
  if (id === 'PlayerRespawnTime' && oneLife) return 'Everyone has one life, so nobody comes back to wait.';
  if (['ScoreObjective', 'FlagObjective', 'DominationObjective'].includes(id) && sec?.overrideMatchEnd === true) {
    return 'Only your events end this match (Scoring and winning), so reaching it ends nothing.';
  }
  if ((id === 'EnableAllowedWeapons' || id === 'SingleWeaponPerSpawner') && !src.includes('Spawners')) return 'Weapons come only from holsters, so the spawners on the map are not used.';
  if (SW_RULE[id]?.holsterRule && !src.includes('Holsters')) return 'Weapons come only from spawners, so nobody carries anything in a holster.';
  return '';
}

/** The rules a step shows for a mode, in order, `more` ones last. Paired rules are shown by their first. */
export function swRulesFor(step, mode) {
  const out = [];
  const carried = new Set();
  for (const id of Object.keys(SW_RULE)) {
    if (!scnRuleFor(mode, id)) continue;
    for (const k of swRuleFamily(id)) if (k !== id) carried.add(k);
  }
  for (const [id, w] of Object.entries(SW_RULE)) {
    if (w.step !== step || w.partOf || carried.has(id)) continue;
    if (!scnRuleFor(mode, id)) continue;
    out.push(id);
  }
  return out.sort((a, b) => (SW_RULE[a].more ? 1 : 0) - (SW_RULE[b].more ? 1 : 0));
}

/** A map object's (or holster's) weapon word, as the rules spell it. */
export const SW_RULE_WEAPON = { Handgun: 'Revolver', SMG: 'TommyGun', Sniper: 'SniperRifle', Healthpack: 'HealthKit' };
/**
 * Why players in `mode` could never hold `weapon` (the object spelling), or ''.
 * The mounted minigun stands on the map and is no spawner's or holster's, so it
 * is always reachable where a map has one.
 */
export function swWeaponIdle(mode, weapon, sec) {
  if (weapon === 'MinigunMounted') return '';
  const rules = swIsObj(sec?.rules) ? sec.rules : {};
  const val = (k) => (k in rules ? rules[k] : scnRuleFor(mode, k)?.def);
  const word = SW_RULE_WEAPON[weapon] || weapon;
  const src = swArr(val('WeaponSource'));
  const spawned = src.includes('Spawners') && (val('EnableAllowedWeapons') !== true || swArr(val('AllowedWeapons')).includes(word));
  const holstered = src.includes('Holsters') && Object.values(SW_HOLSTER_RULE).some((k) => swArr(val(k)).includes(word));
  if (spawned || holstered) return '';
  const why = [];
  if (src.includes('Spawners')) why.push('the spawners do not offer it');
  if (src.includes('Holsters')) why.push('no holster allows it');
  return `Nobody can get one in this mode: ${why.join(' and ')} (the rules above).`;
}

/** Every rule id a row stands for: itself and what it carries (the allowed list, the respawn times). */
export function swRuleFamily(id) {
  if (id === 'EnableAllowedWeapons') return ['EnableAllowedWeapons', 'AllowedWeapons'];
  if (id === 'EnableWeaponRespawnTimePerWeaponType') {
    return ['EnableWeaponRespawnTimePerWeaponType', 'WeaponRespawnTime',
      ...Object.keys(SW_RULE).filter((k) => /^WeaponRespawnTime[A-Z]/.test(k))];
  }
  if (id === 'LifeMode') return ['LifeMode', 'PlayerMaxLives', 'TeamMaxLives'];
  return [id];
}

/** A rule's value as a phrase. */
export function swRuleValue(id, v, mode) {
  const w = SW_RULE[id] || {};
  const r = (mode && scnRuleFor(mode, id)) || SCN_RULE_BY_ID.get(id);
  if (v === undefined) v = r?.def;
  if (w.clock) return swClock(v);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  if (Array.isArray(v)) return v.length ? v.map((x) => w.options?.[x] || swWeapon(x)).join(', ') : 'none';
  if (w.options?.[v]) return w.options[v];
  if (r?.unit === 's') return `${v} s`;
  if (r?.unit === '%') return `${v} %`;
  return String(v);
}

/** Seconds as "5 min", "1 h 30 min", "45 s". */
export function swClock(s) {
  s = Math.max(0, Math.round(Number(s) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const parts = [];
  if (h) parts.push(`${h} h`);
  if (m) parts.push(`${m} min`);
  if (r || !parts.length) parts.push(`${r} s`);
  return parts.join(' ');
}

// -- waves ----------------------------------------------------------------------------------

export const SW_WAVE_TYPE = {
  headCount: { label: 'A number of bots', help: 'The spawners send this many, picking from their own kinds or your mix.' },
  distributed: { label: 'A budget spent on a mix', help: 'Each kind of bot costs points; the wave buys a random roster from your mix until the budget runs out.' },
  botGroups: { label: 'Groups you list', help: 'Exact bots in groups, one after another.' },
};
export const SW_WAVE_KEY = {
  enemies: { label: 'Bots in the wave', help: '1 to 200, or one per spawner.' },
  spawnBudget: { label: 'Budget', help: 'Points to spend; see the bot prices below.' },
  distribution: { label: 'The mix', help: 'How often each kind is picked: 3 against 1 picks it three times as often. Kinds not listed never come.' },
  botGroups: { label: 'Groups' },
  maxAlive: { label: 'Most alive at once', help: '1 to 200, or one per spawner. More come as these die.' },
  spawnInterval: { label: 'Seconds between spawns', help: '0 sends them as fast as the limit allows.' },
  break: { label: 'Rest before the wave', help: 'Seconds. The first wave starts about a second into the match whatever this says.' },
  boss: { label: 'Boss wave', help: 'Only boss bots, from spawners that can send one.' },
  spawnsPerSpawner: { label: 'Times each spawner may send a bot', help: '0 is no limit.' },
  healthMultiplier: { label: 'Bot health', help: '× normal.' },
  bossHealthMultiplier: { label: 'Boss health', help: '× normal.' },
  behaviour: { label: 'How they fight', options: { Default: 'The game decides', Aggresive: 'Aggressive', Stationary: 'Stay where they spawn' } },
  position: { label: 'Where they appear', options: { modeDefault: 'At the enemy spawners', random: 'Anywhere on the map', label: 'Around objects with a label' } },
  label: { label: 'Label' },
  radius: { label: 'Up to (m) away' },
  minRadius: { label: 'At least (m) away' },
  applyPlayerScaling: { label: 'Grow with the number of players too', help: 'A wave you write is exact unless this is on.' },
};
export const SW_GROUP_KEY = {
  botTypes: { label: 'Bots' },
  startAfter: { label: 'Starts when', options: { spawned: 'the group before has all arrived', cleared: 'every enemy is dead' } },
  startDelay: { label: 'Then waits (s)' },
};
export const SW_SCALER_COUNT = {
  waves: 'wave after the first',
  allPlayers: 'player after the first',
  sameTeam: 'player on this team after the first',
  opposingTeam: 'player on the other team after the first',
};
export const SW_SCALER_PARAM = {
  spawnBudget: 'the budget', enemies: 'the number of bots', maxAlive: 'the most alive at once', spawnInterval: 'the seconds between spawns',
  break: 'the rest before a wave', healthMultiplier: 'bot health', bossHealthMultiplier: 'boss health',
};
export const SW_TEAM_SCALER_PARAM = { healthMultiplier: 'health', damageMultiplier: 'damage' };
export const SW_OPERATION = { additive: 'goes up by', multiplicative: 'is multiplied by' };

// -- scoring and winning ----------------------------------------------------------------------

export const SW_STANDING = { roundsWon: 'Rounds won', totalScore: 'Points over the whole match', bestRound: 'Best single round' };
export const SW_WIN_CONDITION = {
  teamScore: { label: 'Team score' },
  teamAlive: { label: 'Players alive' },
  outOfLives: { label: 'Out of lives', survival: true },
  counter: { label: 'A tally' },
};

// -- events, people, conditions, actions -----------------------------------------------------

export const SW_EVENT_GROUPS = ['The match', 'Players', 'Bots', 'Objectives', 'The map'];
export const SW_EVENT = {
  GameStart: { group: 'The match', label: 'The match starts' },
  MatchTimeChanged: { group: 'The match', label: 'Every second of the match clock' },
  WaveChanged: { group: 'The match', label: 'A wave starts', modes: ['Survival'] },
  WaveCompleted: { group: 'The match', label: 'A wave is cleared', modes: ['Survival'] },
  GameEnd: { group: 'The match', label: 'The match is over (back in the lobby)' },
  PlayStateChanged: { group: 'The match', label: 'The game moves between lobby, match and editor' },
  PlayerKill: { group: 'Players', label: 'Someone gets a kill', roles: { attacker: 'the killer', victim: 'the one killed' } },
  PlayerDeath: { group: 'Players', label: 'A player dies', roles: { victim: 'the player who died' } },
  PlayerAssist: { group: 'Players', label: 'Someone gets an assist', roles: { attacker: 'the assister', victim: 'the one killed' } },
  PlayerRespawned: { group: 'Players', label: 'A player comes back after dying', roles: { player: 'the player' } },
  PlayerSpawned: { group: 'Players', label: 'Someone appears: joins, or a bot is added or spawned', roles: { player: 'whoever appeared' } },
  TeamChanged: { group: 'Players', label: 'Someone changes team', roles: { player: 'whoever changed' } },
  NpcDeath: { group: 'Bots', label: 'A spawned or wave bot dies', roles: { victim: 'the bot' } },
  WeaponGrabbed: { group: 'Objectives', label: 'Someone picks up a weapon', roles: { player: 'whoever picked it up' } },
  FlagGrabbed: { group: 'Objectives', label: 'Someone picks up a flag', roles: { player: 'the flag carrier' }, modes: ['CaptureTheFlag'] },
  ObjectiveTaken: { group: 'Objectives', label: 'A flag is scored or a zone is captured', roles: { player: 'whoever took it' } },
  ObjectiveHeld: { group: 'Objectives', label: 'A held zone scores', roles: { player: 'the last to capture it' }, modes: ['Domination'] },
  CollectibleActivated: { group: 'Objectives', label: 'A collectible is activated', roles: { player: 'whoever activated it' } },
  ObjectDestroyed: { group: 'The map', label: 'A crate is broken', roles: { player: 'whoever broke it' } },
  PenaltyStarted: { group: 'The map', label: 'A player walks into scenery', roles: { player: 'the player' } },
  PenaltyEnded: { group: 'The map', label: 'A player is back in play after walking into scenery', roles: { player: 'the player' } },
  MarkerRead: { group: 'The map', label: 'A headset sees a printed marker', roles: { player: 'the player who saw it' } },
};
/** Who a role word is, on an event. */
export function swRole(role, ev) {
  if (!role) return '';
  const r = String(role).toLowerCase();
  if (r === 'everyone') return 'everyone';
  if (r === 'npcs') return 'spawned bots';
  const m = /^player(\d+)$/.exec(r);
  if (m) return `player ${m[1]}`;
  return SW_EVENT[ev]?.roles?.[r] || r;
}

export const SW_COMPARE = { '==': 'is', '!=': 'is not', '>=': 'is at least', '<=': 'is at most', '>': 'is more than', '<': 'is less than' };

export const SW_CONDITION = {
  team: { label: 'team', person: true },
  botType: { label: 'kind', person: true, help: 'A human, or one kind of bot.' },
  isAlive: { label: 'is alive', person: true, yesno: true },
  isSpectating: { label: 'is spectating', person: true, yesno: true },
  canRespawn: { label: 'could respawn now', person: true, yesno: true },
  score: { label: 'score', person: true },
  scenarioTag: { label: 'role', person: true },
  teamScore: { label: 'score', team: true },
  teamAlive: { label: 'players alive', team: true },
  counter: { label: 'tally', counter: true },
  weapon: { label: 'the weapon' },
  playState: { label: 'where the game is now', words: { LOBBY: 'the lobby', LEVEL: 'the match', TRANSITION: 'between the two', EDIT: 'the map editor' } },
  previousPlayState: { label: 'where the game was', words: { LOBBY: 'the lobby', LEVEL: 'the match', TRANSITION: 'between the two', EDIT: 'the map editor' } },
  timeRemaining: { label: 'the time left', unit: 's' },
  timeElapsed: { label: 'the time played', unit: 's' },
  wave: { label: 'the wave number' },
  marker: { label: 'the marker number' },
  objectType: { label: 'the object', words: { crate: 'a crate' } },
  label: { label: 'the object\'s label' },
  penalty: { label: 'the penalty', words: { insideObject: 'inside an object' } },
  penaltyTime: { label: 'the penalty\'s time out', unit: 's' },
};

export const SW_ACTION_GROUPS = ['Messages', 'Points', 'Health and lives', 'The match', 'Bots', 'How players look', 'The map', 'Tallies'];
export const SW_ACTION = {
  showGameMessage: { group: 'Messages', label: 'Show a message', who: 'to' },
  showMessage: { group: 'Messages', label: 'Show a banner', who: 'to' },
  showCountdown: { group: 'Messages', label: 'Play the 3-2-1 countdown' },
  addScore: { group: 'Points', label: 'Give a player points', who: 'to' },
  addTeamScore: { group: 'Points', label: 'Give a team points', who: 'to' },
  heal: { group: 'Health and lives', label: 'Heal', who: '' },
  damage: { group: 'Health and lives', label: 'Hurt', who: '' },
  kill: { group: 'Health and lives', label: 'Kill', who: '' },
  setHealth: { group: 'Health and lives', label: 'Set the health of', who: '' },
  revive: { group: 'Health and lives', label: 'Bring back', who: '' },
  setRespawn: { group: 'Health and lives', label: 'Let or stop respawning', who: 'for' },
  resetLives: { group: 'Health and lives', label: 'Give everyone their lives back' },
  startMatch: { group: 'The match', label: 'Start the match' },
  endMatch: { group: 'The match', label: 'End the match' },
  endRound: { group: 'The match', label: 'End the round' },
  setMatchTime: { group: 'The match', label: 'Set the clock' },
  addMatchTime: { group: 'The match', label: 'Add time to the clock' },
  spawnBot: { group: 'Bots', label: 'Spawn bots' },
  addBot: { group: 'Bots', label: 'Add a lobby bot' },
  removeBot: { group: 'Bots', label: 'Remove a lobby bot' },
  setBotParameters: { group: 'Bots', label: 'Change how strong bots are' },
  setColor: { group: 'How players look', label: 'Paint the vest and gloves of', who: '' },
  setXRay: { group: 'How players look', label: 'Let someone see players through walls' },
  setName: { group: 'How players look', label: 'Rename a team or a player' },
  setSpectating: { group: 'How players look', label: 'Make a spectator of', who: '' },
  setMapVisible: { group: 'The map', label: 'Hide or show the map', who: 'for' },
  setMapObject: { group: 'The map', label: 'Change crates or damage boxes' },
  addCounter: { group: 'Tallies', label: 'Add to a tally' },
  resetCounter: { group: 'Tallies', label: 'Set a tally back to 0' },
};
/** Each action parameter's words. `ACTION.param` overrides the shared one. */
export const SW_PARAM = {
  text: { label: 'Text', help: 'Up to 64 characters.' },
  title: { label: 'Heading', options: { victory: 'Victory', defeat: 'Defeat', draw: 'Draw' }, blank: 'None: one large line' },
  where: { label: 'Where', options: { log: 'A line in the match log', persistent: 'A panel in front of the player' } },
  heading: { label: 'Panel heading', help: 'About 32 characters fit on one line.' },
  duration: { label: 'For (s)' },
  priority: { label: 'Priority', options: { 1: 'Over everything', 2: 'Normal', 3: 'Waits for the game\'s own messages' } },
  points: { label: 'Points', help: 'Negative takes points away.' },
  counter: { label: 'Times a tally' },
  perCount: { label: 'Points for each count' },
  countFrom: { label: 'Counting from' },
  percent: { label: '% of their health' },
  cause: { label: 'Kill-feed text' },
  delay: { label: 'After (s)' },
  allowed: { label: 'Respawning', options: { true: 'Allowed again', false: 'Stopped: they stay dead' } },
  message: { label: 'Death screen message', help: 'Up to 64 characters.' },
  seconds: { label: 'Seconds' },
  'addMatchTime.seconds': { label: 'Seconds', help: 'Negative takes time off.' },
  team: { label: 'Team', options: { 1: 'Blue', 2: 'Orange' } },
  'setBotParameters.team': { label: 'Which bots', options: { 1: 'Blue team\'s', 2: 'Orange team\'s' }, blank: 'Every bot' },
  type: { label: 'Kind of bot' },
  count: { label: 'How many', help: 'At most 24 spawned bots are alive at once.' },
  healthMultiplier: { label: 'Health ×' },
  scoring: { label: 'Their kills score for the team' },
  position: { label: 'Where' },
  label: { label: 'Label' },
  'setMapObject.label': { label: 'Objects with the label', blank: 'Every object' },
  radius: { label: 'Up to (m) away' },
  minRadius: { label: 'At least (m) away' },
  damageMultiplier: { label: 'Damage ×' },
  accuracyMultiplier: { label: 'Aim ×' },
  fireRateMultiplier: { label: 'Fire rate ×' },
  health: { label: 'Crate health', help: 'Crates have 100.' },
  sound: { label: 'Damage boxes play their warning sound' },
  visible: { label: 'The map', options: { true: 'Shown', false: 'Hidden' } },
  spectating: { label: 'Spectating', options: { true: 'Yes', false: 'No, back in play' } },
  color: { label: 'Colour' },
  enabled: { label: 'Seeing through walls', options: { true: 'On', false: 'Off' } },
  viewer: { label: 'Whose headset sees' },
  viewerTeam: { label: 'Whose headset sees' },
  viewerTeamOf: { label: 'Whose headset sees' },
  scopeType: { label: 'Rename', options: { team: 'A team', player: 'A player slot' } },
  id: { label: 'Which' },
  name: { label: 'New name', help: 'Up to 32 characters.' },
  'addCounter.name': { label: 'Tally' },
  'resetCounter.name': { label: 'Tally' },
  amount: { label: 'By' },
};
export function swParam(action, key) {
  return SW_PARAM[`${action}.${key}`] || SW_PARAM[key] || { label: key };
}

// -- sentences ------------------------------------------------------------------------------

const swQ = (s) => `"${s}"`;

/** Who an action reaches, in words. */
export function swWho(a, ev) {
  if (!swIsObj(a)) return '';
  if (a.scenarioTag) return `everyone with the role ${swQ(a.scenarioTag)}${a.team ? ` on the ${SW_TEAM_NAME[a.team]?.toLowerCase() || `team ${a.team}`}` : a.teamOf ? ` on ${swRole(a.teamOf, ev)}'s team` : ''}`;
  if (a.target === 'npcs' && (a.team || a.teamOf)) return `spawned bots on ${a.team ? `the ${SW_TEAM_NAME[a.team]?.toLowerCase()}` : `${swRole(a.teamOf, ev)}'s team`}`;
  if (a.target) return swRole(a.target, ev);
  if (a.teamBy) return 'the team with more players alive';
  if (a.teamOf) return `${swRole(a.teamOf, ev)}'s team`;
  if (SCN_ACTIONS[a.action]?.who !== 'none' && a.team !== undefined) return `the ${SW_TEAM_NAME[a.team]?.toLowerCase() || `team ${a.team}`}`;
  return '';
}

/** A condition, in words. */
export function swSayCondition(c, ev) {
  if (!swIsObj(c)) return '';
  const w = SW_CONDITION[c.condition];
  if (!w) return `${c.condition} ${c.compare || '=='} ${JSON.stringify(c.value)}`;
  const cmp = SW_COMPARE[c.compare || '=='] || c.compare;
  const val = (v) => {
    if (c.condition === 'team') return SW_TEAM_NAME[v]?.toLowerCase().replace(' team', '') || String(v);
    if (c.condition === 'botType') return swBot(v);
    if (c.condition === 'weapon') return swWeapon(v);
    if (c.condition === 'scenarioTag') return v === '' ? 'none' : swQ(v);
    if (w.words?.[v]) return w.words[v];
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    return `${v}${w.unit ? ` ${w.unit}` : ''}`;
  };
  const rhs = c.other !== undefined ? `the same as ${swRole(c.other, ev)}'s` : val(c.value);
  const only = SCN_EVENTS[ev]?.roles?.length === 1 ? SCN_EVENTS[ev].roles[0] : undefined;
  const role = c.role ?? (c.team === undefined ? only : undefined);
  if (w.yesno) {
    const yes = (c.value === true) === ((c.compare || '==') === '==');
    return `${swRole(role, ev) || 'they'} ${yes ? w.label : w.label.replace(/^is /, 'is not ').replace(/^could /, 'could not ')}`;
  }
  if (w.person) return `the ${w.label} of ${swRole(role, ev) || 'them'} ${cmp} ${rhs}`;
  if (w.team) {
    const whose = c.team !== undefined ? `the ${SW_TEAM_NAME[c.team]?.toLowerCase() || `team ${c.team}`}'s`
      : role ? `${swRole(role, ev)}'s team's` : 'their team\'s';
    return `${whose} ${w.label} ${cmp} ${rhs}`;
  }
  if (w.counter) {
    const whose = c.team !== undefined ? `the ${SW_TEAM_NAME[c.team]?.toLowerCase()}'s ` : role ? `${swRole(role, ev)}'s ` : '';
    return `${whose}tally ${swQ(c.name || '?')} ${cmp} ${rhs}`;
  }
  return `${w.label} ${cmp} ${rhs}`;
}

/** An action, in words. */
export function swSayAction(a, ev) {
  if (!swIsObj(a)) return '';
  const w = SW_ACTION[a.action];
  if (!w) return String(a.action || 'nothing');
  const who = swWho(a, ev);
  const pts = (p) => (typeof p === 'number' ? `${p} point${Math.abs(p) === 1 ? '' : 's'}` : swIsObj(p) ? 'points by the kind of bot killed' : '0 points');
  const per = a.counter && a.perCount ? ` (${a.perCount} for each count of ${swQ(a.counter)})` : '';
  switch (a.action) {
    case 'showGameMessage': return `show ${swQ(a.text || '')}${a.where === 'persistent' ? ' on a panel' : ' in the match log'}${who ? ` to ${who}` : ''}`;
    case 'showMessage': return `show the banner ${swQ(a.text || '')}${a.title ? ` under ${SW_PARAM.title.options[a.title] || a.title}` : ''}${who ? ` to ${who}` : ''}`;
    case 'addScore': return typeof a.points === 'number' && a.points < 0 && !per ? `take ${pts(-a.points)} from ${who || 'them'}` : `give ${who || 'them'} ${pts(a.points)}${per}`;
    case 'addTeamScore': return typeof a.points === 'number' && a.points < 0 && !per ? `take ${pts(-a.points)} from ${who || 'a team'}` : `give ${who || 'a team'} ${pts(a.points)}${per}`;
    case 'heal': return `heal ${who} by ${a.percent ?? '?'} %`;
    case 'damage': return `hurt ${who} by ${a.percent ?? '?'} %`;
    case 'kill': return `kill ${who}`;
    case 'setHealth': return `set ${who}'s health to ${a.percent ?? '?'} %`;
    case 'revive': return `bring ${who} back after ${a.delay ?? 0} s`;
    case 'setRespawn': return a.allowed === false ? `stop ${who} respawning` : `let ${who} respawn again`;
    case 'setMatchTime': return `set the clock to ${swClock(a.seconds)}`;
    case 'addMatchTime': return (a.seconds ?? 0) < 0 ? `take ${swClock(-a.seconds)} off the clock` : `add ${swClock(a.seconds)} to the clock`;
    case 'spawnBot': return `spawn ${a.count ?? '?'} ${swBot(a.type || '?')}${a.count === 1 ? '' : 's'} for the ${SW_TEAM_NAME[a.team]?.toLowerCase() || `team ${a.team}`}${a.position === 'label' ? ` around ${swQ(a.label || '?')}` : a.position === 'random' ? ' anywhere' : a.position && a.position !== 'modeDefault' ? ` around ${swRole(a.position, ev)}` : ''}`;
    case 'addBot': return `add a lobby bot to the ${SW_TEAM_NAME[a.team]?.toLowerCase() || `team ${a.team}`}`;
    case 'removeBot': return `remove a lobby bot from the ${SW_TEAM_NAME[a.team]?.toLowerCase() || `team ${a.team}`}`;
    case 'setBotParameters': return `make ${a.team ? `the ${SW_TEAM_NAME[a.team]?.toLowerCase()}'s bots` : 'every bot'} ${['damageMultiplier', 'healthMultiplier', 'accuracyMultiplier', 'fireRateMultiplier'].filter((k) => a[k] !== undefined).map((k) => `${SW_BOT_PARAM[k].label.toLowerCase()} ×${a[k]}`).join(', ') || 'normal'}`;
    case 'setColor': return a.color === 'default' ? `give ${who} their team colour back` : `paint ${who} ${a.color || '?'}`;
    case 'setXRay': {
      const viewer = a.viewer ? swRole(a.viewer, ev) : a.viewerTeam ? `the ${SW_TEAM_NAME[a.viewerTeam]?.toLowerCase()}` : a.viewerTeamOf ? `${swRole(a.viewerTeamOf, ev)}'s team` : '?';
      return a.enabled === false ? `stop ${viewer} seeing ${who} through walls` : `let ${viewer} see ${who} through walls`;
    }
    case 'setName': return `rename ${a.scopeType === 'team' ? `the ${SW_TEAM_NAME[a.id]?.toLowerCase() || `team ${a.id}`}` : `player ${a.id}`} ${swQ(a.name || '')}`;
    case 'setSpectating': return a.spectating === false ? `put ${who} back in play` : `make ${who} a spectator`;
    case 'setMapVisible': return `${a.visible === false ? 'hide' : 'show'} the map${who && who !== 'everyone' ? ` for ${who}` : ''}`;
    case 'setMapObject': return `set ${a.label ? `objects labelled ${swQ(a.label)}` : 'every object'}${a.health !== undefined ? ` to ${a.health} health` : ''}${a.sound !== undefined ? `${a.health !== undefined ? ' and' : ''} to ${a.sound ? 'play' : 'not play'} their sound` : ''}`;
    case 'addCounter': return `add ${a.amount ?? 1} to ${who ? `${who}'s ` : ''}tally ${swQ(a.name || '?')}`;
    case 'resetCounter': return `set ${who ? `${who}'s ` : ''}tally ${swQ(a.name || '?')} to 0`;
    case 'endRound': return `end the round${who ? `, won by ${who}` : ', with no winner'}`;
    default: return w.label.toLowerCase();
  }
}

/** A trigger, as one sentence. */
export function swSayTrigger(t) {
  if (!swIsObj(t)) return 'Not an event.';
  const ev = t.onEvent;
  const when = SW_EVENT[ev]?.label || ev || 'Something happens';
  const conds = swArr(t.conditions).map((c) => swSayCondition(c, ev)).filter(Boolean);
  const acts = swArr(t.actions).map((a) => swSayAction(a, ev)).filter(Boolean);
  const extra = [];
  if (t.delay) extra.push(`after ${t.delay} s`);
  if (t.maxRuns) extra.push(t.maxRuns === 1 ? 'once a match' : `at most ${t.maxRuns} times a match`);
  if (t.interval) extra.push(`at most every ${t.interval} s`);
  if (t.during) extra.push(t.during === 'always' ? 'in the lobby too' : t.during === 'lobby' ? 'only outside the match' : 'only in the match');
  const s = `${when}${conds.length ? `, if ${conds.join(' and ')}` : ''}: ${acts.join(', then ') || 'nothing yet'}${extra.length ? ` (${extra.join(', ')})` : ''}.`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A tally (counter), as one sentence. */
export function swSayCounter(name, def) {
  if (!swIsObj(def)) return `Tally "${name}".`;
  const whose = def.per === 'match' ? 'one for the whole match' : def.per === 'team' ? 'one for each team' : 'one for each player and bot';
  const hook = (h) => {
    if (!swIsObj(h)) return '';
    const ev = h.onEvent;
    const conds = swArr(h.conditions).map((c) => swSayCondition(c, ev)).filter(Boolean);
    return `${(SW_EVENT[ev]?.label || ev || '?').toLowerCase()}${h.role ? ` (${swRole(h.role, ev)})` : ''}${conds.length ? `, if ${conds.join(' and ')}` : ''}`;
  };
  const resets = (Array.isArray(def.reset) ? def.reset : def.reset ? [def.reset] : []).map(hook).filter(Boolean);
  const parts = [`Tally "${name}", ${whose}`];
  if (def.add) parts.push(`goes up when ${hook(def.add)}`);
  if (resets.length) parts.push(`back to 0 when ${resets.join(' or ')}`);
  if (def.resetAfterSeconds) parts.push(`forgotten after ${def.resetAfterSeconds} s without a count`);
  if (def.max) parts.push(`stops at ${def.max}`);
  return `${parts.join(', ')}.`;
}

/** A win condition (or group), in words. */
export function swSayWin(w) {
  if (!swIsObj(w)) return '';
  if (Array.isArray(w.all)) return w.all.length > 1 ? `all of: ${w.all.map(swSayWin).join('; ')}` : swSayWin(w.all[0]);
  if (Array.isArray(w.any)) return w.any.length > 1 ? `any of: ${w.any.map(swSayWin).join('; ')}` : swSayWin(w.any[0]);
  const team = w.team === 'opponent' ? 'the other team\'s' : 'their';
  const cmp = SW_COMPARE[w.compare || '=='];
  if (w.condition === 'outOfLives') return w.value === false ? `${team === 'their' ? 'they have' : 'the other team has'} lives left` : `${team === 'their' ? 'they are' : 'the other team is'} out of lives`;
  if (w.condition === 'counter') return `${w.team ? `${team} ` : ''}tally "${w.name || '?'}" ${cmp} ${w.value}`;
  return `${team} ${w.condition === 'teamScore' ? 'score' : 'players alive'} ${cmp} ${w.value}`;
}

// -- ready-made events -------------------------------------------------------------------------
// One button each: triggers (and the tallies, roles and scoring they need)
// added to the scenario as ordinary triggers, which the person can then read
// and change like their own. `modes` limits where one makes sense; `needs`
// says what else it adds.

export const SW_RECIPES = [
  { id: 'welcome', group: 'Messages', name: 'Greet everyone when the match starts', note: 'A panel with the scenario\'s name for five seconds.',
    build: (d) => ({ triggers: [{ onEvent: 'GameStart', actions: [{ action: 'showGameMessage', where: 'persistent', heading: String(d.name || 'Good luck').slice(0, 32), text: String(d.description || 'Good luck').slice(0, 64), duration: 5 }] }] }) },
  { id: 'halftime', group: 'Messages', name: 'Announce half time', note: 'A banner when half the clock has gone.',
    build: (d, mode) => {
      const dur = Number(d.modes?.[mode]?.rules?.GameDuration) || scnRuleFor(mode || 'TeamDeathMatch', 'GameDuration')?.def || 300;
      return { triggers: [{ onEvent: 'MatchTimeChanged', maxRuns: 1, conditions: [{ condition: 'timeElapsed', compare: '>=', value: Math.max(1, Math.round(dur / 2)) }], actions: [{ action: 'showMessage', text: 'Half time' }] }] };
    } },
  { id: 'lastMinute', group: 'Messages', name: 'Warn when a minute is left', note: 'A line in the match log at one minute to go.',
    build: () => ({ triggers: [{ onEvent: 'MatchTimeChanged', maxRuns: 1, conditions: [{ condition: 'timeRemaining', compare: '<=', value: 60 }], actions: [{ action: 'showGameMessage', text: 'One minute left' }] }] }) },
  { id: 'streak', group: 'Messages', name: 'Call out a three-kill streak', note: 'Counts kills since a player\'s last death; on the third, a panel for them and a line for everyone.',
    build: () => ({
      counters: { streak: { add: { onEvent: 'PlayerKill', role: 'attacker' }, reset: { onEvent: 'PlayerDeath' } } },
      triggers: [{ onEvent: 'PlayerKill', conditions: [{ condition: 'counter', name: 'streak', role: 'attacker', value: 3 }],
        actions: [{ action: 'showGameMessage', target: 'attacker', where: 'persistent', heading: 'Kill streak', text: 'Three in a row', duration: 3 },
          { action: 'showGameMessage', text: 'Someone is on a streak' }] }],
    }) },
  { id: 'flagCall', group: 'Messages', name: 'Call out the flag carrier', note: 'A line for everyone when a flag is picked up, and the carrier shows through walls to the other team for 10 s.', modes: ['CaptureTheFlag'],
    build: () => ({ triggers: [
      { onEvent: 'FlagGrabbed', actions: [{ action: 'showGameMessage', text: 'The flag is taken' }] },
      { onEvent: 'FlagGrabbed', conditions: [{ condition: 'team', role: 'player', value: 2 }], actions: [{ action: 'setXRay', viewerTeam: 1, target: 'player', enabled: true }] },
      { onEvent: 'FlagGrabbed', conditions: [{ condition: 'team', role: 'player', value: 1 }], actions: [{ action: 'setXRay', viewerTeam: 2, target: 'player', enabled: true }] },
      { onEvent: 'FlagGrabbed', delay: 10, conditions: [{ condition: 'team', role: 'player', value: 2 }], actions: [{ action: 'setXRay', viewerTeam: 1, target: 'player', enabled: false }] },
      { onEvent: 'FlagGrabbed', delay: 10, conditions: [{ condition: 'team', role: 'player', value: 1 }], actions: [{ action: 'setXRay', viewerTeam: 2, target: 'player', enabled: false }] }] }) },
  { id: 'endAtWave', group: 'Endings', name: 'End after a wave', note: 'The match ends, as a win, when wave 10 is cleared. Change the number in the event.', modes: ['Survival'],
    build: () => ({ triggers: [{ onEvent: 'WaveCompleted', maxRuns: 1, conditions: [{ condition: 'wave', compare: '>=', value: 10 }], actions: [{ action: 'endMatch' }] }] }) },
  { id: 'endAtScore', group: 'Endings', name: 'End when a team reaches a score', note: 'Checked every second: the match ends as soon as either team has 1000 points.', modes: [...SCN_TEAM_MODES, 'Survival'],
    build: (d, mode) => ({ triggers: (mode === 'Survival' ? [1] : [1, 2]).map((t) => ({ onEvent: 'MatchTimeChanged', maxRuns: 1, conditions: [{ condition: 'teamScore', team: t, compare: '>=', value: 1000 }], actions: [{ action: 'endMatch' }] })) }) },
  { id: 'endOnTime', group: 'Endings', name: 'End when the clock runs out', note: 'For a scenario that ends the match itself: without this, only another event or the person running the match ends it.',
    build: () => ({ triggers: [{ onEvent: 'MatchTimeChanged', maxRuns: 1, conditions: [{ condition: 'timeRemaining', compare: '<=', value: 0 }], actions: [{ action: 'endMatch' }] }] }) },
  { id: 'killPoints', group: 'Points', name: 'Kills score 100, as the game normally gives', note: 'For a scenario whose events give every point: the killer and their team get 100 a kill of someone on another team. Added for you when an event takes the scoring over.', ownsScoring: true, modes: ['TeamDeathMatch', 'FreeForAll', 'Survival'],
    // Free For All has no team score: there, only the killer's own.
    build: (d) => {
      const ffaOnly = swModes(d).length > 0 && swModes(d).every((m) => m === 'FreeForAll');
      return { triggers: [{ onEvent: 'PlayerKill', conditions: [{ condition: 'team', role: 'attacker', compare: '!=', other: 'victim' }, { condition: 'isSpectating', role: 'attacker', value: false }],
        actions: [{ action: 'addScore', target: 'attacker', points: 100 }, ...(ffaOnly ? [] : [{ action: 'addTeamScore', teamOf: 'attacker', points: 100 }])] }] };
    } },
  { id: 'wallPenalty', group: 'Points', name: 'Walking into scenery costs points', note: 'Going inside a wall or crate takes 5 points off that player; coming back out says so. Your events then give every point.', since: 22015, ownsScoring: true, modes: ['TeamDeathMatch', 'FreeForAll', 'Survival'],
    build: () => ({ triggers: [
      { onEvent: 'PenaltyStarted', actions: [{ action: 'addScore', target: 'player', points: -5 }] },
      { onEvent: 'PenaltyEnded', actions: [{ action: 'showGameMessage', target: 'player', text: 'Back in play' }] }] }) },
  { id: 'crateBonus', group: 'Points', name: 'Breaking a crate scores', note: 'Whoever breaks a crate gets 25 points. Your events then give every point.', since: 22015, ownsScoring: true, modes: ['TeamDeathMatch', 'FreeForAll', 'Survival'],
    build: () => ({ triggers: [{ onEvent: 'ObjectDestroyed', conditions: [{ condition: 'objectType', value: 'crate' }], actions: [{ action: 'addScore', target: 'player', points: 25 }] }] }) },
  { id: 'vipBounty', group: 'Points', name: '500 points to the team that kills the VIP', note: 'Adds a VIP role, one on each team, tougher than the rest. The killer\'s team gets 500 and everyone hears about it.', modes: ['TeamDeathMatch'], needsMode: true,
    build: () => ({
      scopes: [{ scopeType: 'scenarioTag', id: 'vip', label: 'VIP', maxPlayers: 1, stats: { healthMultiplier: 2 } }],
      triggers: [{ onEvent: 'PlayerKill', conditions: [{ condition: 'scenarioTag', role: 'victim', value: 'vip' }],
        actions: [{ action: 'addTeamScore', teamOf: 'attacker', points: 500 }, { action: 'showMessage', text: 'A VIP is down' }] }] }) },
  { id: 'ambush', group: 'Bots', name: 'An ambush at a labelled spot', note: 'Thirty seconds in, two tommy gun bots for the orange team around every object labelled "ambush". Label an object ambush in the inspector; bots need a bot grid.', modes: ['TeamDeathMatch', 'Survival', 'CaptureTheFlag', 'Domination'],
    build: () => ({ triggers: [{ onEvent: 'MatchTimeChanged', maxRuns: 1, conditions: [{ condition: 'timeElapsed', compare: '>=', value: 30 }],
      actions: [{ action: 'spawnBot', team: 2, type: 'SMG', count: 2, position: 'label', label: 'ambush', radius: 2, minRadius: 0.5 }, { action: 'showMessage', text: 'Ambush!' }] }] }) },
  { id: 'chase', group: 'How players look', name: 'Tag, you\'re it', note: 'Everyone in green, player 1 starts red; a kill passes red to the one killed.',
    build: () => ({ triggers: [
      { onEvent: 'GameStart', actions: [{ action: 'setColor', target: 'everyone', color: '#2E8B57' }, { action: 'setColor', target: 'player1', color: '#FF0000' }] },
      { onEvent: 'PlayerKill', actions: [{ action: 'setColor', target: 'attacker', color: '#2E8B57' }, { action: 'setColor', target: 'victim', color: '#FF0000' }] },
      { onEvent: 'PlayerSpawned', conditions: [{ condition: 'botType', value: '' }], actions: [{ action: 'setColor', target: 'player', color: '#2E8B57' }] }] }) },
];

/** The modes a scenario is set up for. */
export const swModes = (d) => (swIsObj(d?.modes) ? Object.keys(d.modes).filter((m) => SW_MODE_NAME[m]) : []);

/** Does a ready-made event suit this scenario? */
export function swRecipeFits(r, d, manager = 22015) {
  if (r.since && manager < r.since) return false;
  const modes = swModes(d);
  if (r.ownsScoring) return modes.length > 0 && modes.every((m) => r.modes.includes(m));
  // One that adds a role needs a mode to hold it.
  if (r.needsMode) return modes.some((m) => r.modes.includes(m));
  if (!r.modes || !modes.length) return true;
  return modes.some((m) => r.modes.includes(m));
}

/**
 * Add a ready-made event to `d` (in place). Tallies are renamed if the name is
 * taken; a role is added to every team mode that has none by that id; owning
 * the scoring turns it on in every mode.
 */
export function swAddRecipe(d, id, mode) {
  const r = SW_RECIPES.find((x) => x.id === id);
  if (!r) return false;
  const piece = r.build(d, mode || swModes(d)[0]);
  const rename = {};
  if (piece.counters) {
    d.counters = swIsObj(d.counters) ? d.counters : {};
    for (const [name, def] of Object.entries(piece.counters)) {
      let n = name;
      let i = 2;
      while (d.counters[n]) n = `${name}${i++}`;
      if (n !== name) rename[name] = n;
      d.counters[n] = def;
    }
  }
  const fix = (t) => {
    const s = JSON.stringify(t);
    return JSON.parse(Object.entries(rename).reduce((acc, [a, b]) => acc.split(`"${a}"`).join(`"${b}"`), s));
  };
  if (piece.triggers) d.triggers = [...swArr(d.triggers), ...piece.triggers.map(fix)];
  if (piece.scopes) {
    for (const m of swModes(d)) {
      if (!r.modes || r.modes.includes(m)) {
        const sec = d.modes[m];
        sec.scopes = swArr(sec.scopes);
        for (const s of piece.scopes) {
          if (!sec.scopes.some((x) => x?.scopeType === s.scopeType && x?.id === s.id)) sec.scopes.push(swClone(s));
        }
      }
    }
  }
  if (r.ownsScoring) {
    const owned = swModes(d).every((m) => d.modes[m].scoring?.overrideScoring === true);
    for (const m of swModes(d)) d.modes[m].scoring = { overrideScoring: true };
    // Taking the scoring over stops kills scoring: keep them, unless this is that very event.
    const killsPay = swArr(d.triggers).some((t) => t?.onEvent === 'PlayerKill' && swArr(t.actions).some((a) => a?.action === 'addScore' || a?.action === 'addTeamScore'));
    if (!owned && r.id !== 'killPoints' && !killsPay) {
      d.triggers = [...SW_RECIPES.find((x) => x.id === 'killPoints').build(d).triggers, ...swArr(d.triggers)];
    }
  }
  return true;
}

// -- copying a mode's settings to another ----------------------------------------------------------

/**
 * Copy what `from` sets onto `to` (in place): the rules `to` has, their locks,
 * the scopes that suit it, and the scoring, rounds, ending and win conditions
 * where `to` takes them. `to` joins `from`'s weapons and bots blocks.
 */
export function swCopyMode(d, from, to) {
  if (!swIsObj(d?.modes?.[from]) || from === to) return;
  const src = d.modes[from];
  const out = {};
  if (swIsObj(src.rules)) {
    const rules = {};
    for (const [k, v] of Object.entries(src.rules)) {
      const r = scnRuleFor(to, k);
      if (!r) continue;
      if (typeof v === 'number' && (v < r.min || v > r.max)) continue;
      rules[k] = swClone(v);
    }
    if (Object.keys(rules).length) out.rules = rules;
    const locked = swArr(src.locked).filter((k) => k in rules);
    if (locked.length) out.locked = locked;
  }
  const teamMode = SCN_TEAM_MODES.includes(to);
  if (Array.isArray(src.scopes)) {
    const scopes = [];
    for (const s of src.scopes) {
      if (!swIsObj(s)) continue;
      const c = swClone(s);
      if (c.scopeType === 'team') {
        if (to === 'FreeForAll') continue;
        if (to === 'Survival' && c.id !== 1) continue;
        if (!teamMode) delete c.scaler;
        if (to === 'Survival' && Array.isArray(c.scaler)) c.scaler = c.scaler.filter((x) => x?.count !== 'opposingTeam');
      }
      if (!teamMode) delete c.team;
      scopes.push(c);
    }
    if (scopes.length) out.scopes = scopes;
  }
  if (swIsObj(src.scoring)) {
    const sc = swClone(src.scoring);
    if (to !== 'Survival') delete sc.wave;
    if (Object.keys(sc).length) out.scoring = sc;
  }
  if (teamMode && swIsObj(src.rounds)) out.rounds = swClone(src.rounds);
  if (src.overrideMatchEnd === true) out.overrideMatchEnd = true;
  if (to !== 'FreeForAll' && src.winConditions !== undefined) {
    const uses = JSON.stringify(src.winConditions).includes('outOfLives');
    if (to === 'Survival' || !uses) {
      out.winConditions = swClone(src.winConditions);
      if (src.fallbackToModeWinner === true) out.fallbackToModeWinner = true;
    }
  }
  if (to === 'Survival' && src.waves !== undefined) out.waves = swClone(src.waves);
  d.modes[to] = out;
  for (const key of ['weapons', 'bots']) {
    const blocks = swArr(d[key]);
    const home = blocks.find((b) => swArr(b?.modes).includes(from));
    for (const b of blocks) if (b && Array.isArray(b.modes)) b.modes = b.modes.filter((m) => m !== to);
    if (home) {
      if (key === 'bots' && to === 'FreeForAll' && swIsObj(home.settings) && (home.settings.team1 || home.settings.team2)) {
        d.bots = blocks.filter((b) => swArr(b?.modes).length);
        continue;
      }
      home.modes.push(to);
    }
    const kept = blocks.filter((b) => swArr(b?.modes).length);
    if (kept.length) d[key] = kept; else delete d[key];
  }
}

// -- what a rule is, for the builder --------------------------------------------------------------

/** The plain words for a rule id; a rule the table has not met reads as its id. */
export const swRule = (id) => SW_RULE[id] || { label: id, lobby: id };

/** Every key the plain words cover, for the test that holds this file to the schema. */
export const SW_COVERS = {
  rules: () => Object.keys(SW_RULE),
  events: () => Object.keys(SW_EVENT),
  conditions: () => Object.keys(SW_CONDITION),
  actions: () => Object.keys(SW_ACTION),
  params: () => Object.entries(SCN_ACTIONS).flatMap(([a, s]) => Object.keys(s.params).map((k) => [a, k])),
  eventRoles: () => Object.entries(SCN_EVENTS).flatMap(([e, s]) => s.roles.map((r) => [e, r])),
  conditionIds: () => Object.keys(SCN_CONDITIONS),
};

// -- tidy-ups the builder needs ------------------------------------------------------------------

/** A name as a file id or a role id: letters, digits, - and _. */
export const swSlug = (s, fallback = 'scenario') => String(s || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || fallback;

/** Walk every trigger, counter hook and win condition, handing each condition and action to `fn`. */
function swWalk(d, { cond, act } = {}) {
  const conds = (list) => { for (const c of swArr(list)) if (swIsObj(c)) cond?.(c); };
  for (const t of swArr(d.triggers)) {
    if (!swIsObj(t)) continue;
    conds(t.conditions);
    for (const a of swArr(t.actions)) if (swIsObj(a)) act?.(a);
  }
  for (const def of Object.values(swIsObj(d.counters) ? d.counters : {})) {
    if (!swIsObj(def)) continue;
    if (swIsObj(def.add)) conds(def.add.conditions);
    for (const h of Array.isArray(def.reset) ? def.reset : [def.reset]) if (swIsObj(h)) conds(h.conditions);
  }
  const win = (w) => {
    if (!swIsObj(w)) return;
    if (Array.isArray(w.all)) w.all.forEach(win);
    else if (Array.isArray(w.any)) w.any.forEach(win);
    else cond?.(w, true);
  };
  for (const sec of Object.values(swIsObj(d.modes) ? d.modes : {})) if (swIsObj(sec)) win(sec.winConditions);
}

/** Rename a tally everywhere it is read or written. */
export function swRenameCounter(d, from, to) {
  if (!swIsObj(d?.counters) || !(from in d.counters) || !to || to in d.counters) return false;
  const out = {};
  for (const [k, v] of Object.entries(d.counters)) out[k === from ? to : k] = v;
  d.counters = out;
  swWalk(d, {
    cond: (c) => { if (c.condition === 'counter' && c.name === from) c.name = to; },
    act: (a) => {
      if ((a.action === 'addCounter' || a.action === 'resetCounter') && a.name === from) a.name = to;
      if (a.counter === from) a.counter = to;
    },
  });
  return true;
}

/** Rename a role (a scenario tag) everywhere it is declared, read or acted on. */
export function swRenameTag(d, from, to) {
  if (!from || !to || from === to) return false;
  for (const sec of Object.values(swIsObj(d.modes) ? d.modes : {})) {
    for (const s of swArr(sec?.scopes)) if (s?.scopeType === 'scenarioTag' && s.id === from) s.id = to;
  }
  swWalk(d, {
    cond: (c) => { if (c.condition === 'scenarioTag' && c.value === from) c.value = to; },
    act: (a) => { if (a.scenarioTag === from) a.scenarioTag = to; },
  });
  return true;
}

/** Take a mode out: its section, and its place in the weapons and bots blocks. */
export function swRemoveMode(d, mode) {
  if (swIsObj(d.modes)) {
    delete d.modes[mode];
    if (!Object.keys(d.modes).length) delete d.modes;
  }
  for (const key of ['weapons', 'bots']) {
    if (!Array.isArray(d[key])) continue;
    for (const b of d[key]) if (b && Array.isArray(b.modes)) b.modes = b.modes.filter((m) => m !== mode);
    d[key] = d[key].filter((b) => swArr(b?.modes).length);
    if (!d[key].length) delete d[key];
  }
}

/** Starting weapons, as a phrase. */
export function swSayHolsters(h) {
  if (!swIsObj(h)) return '';
  const parts = Object.entries(h).filter(([k]) => SW_HOLSTER[k]).map(([k, v]) => `${swWeapon(v).toLowerCase()} on the ${SW_HOLSTER[k].toLowerCase()}`);
  return parts.length ? `starts with ${parts.join(', ')}` : '';
}

/** A team, role or player slot entry, as one line. */
export function swSayScope(s, mode) {
  if (!swIsObj(s)) return '';
  const who = s.scopeType === 'team' ? (mode === 'Survival' ? 'The players' : SW_TEAM_NAME[s.id] || `Team ${s.id}`)
    : s.scopeType === 'player' ? `Player ${s.id}${s.label ? ` ("${s.label}")` : ''}` : `Role "${s.label || s.id}"`;
  const bits = [];
  if (s.name) bits.push(`renamed "${s.name}"`);
  if (s.scopeType === 'scenarioTag') {
    if (s.maxPlayers) bits.push(`up to ${s.maxPlayers} ${s.maxPlayers === 1 ? 'player' : 'players'}${SCN_TEAM_MODES.includes(mode) && !s.team ? ' a team' : ''}`);
    if (s.team) bits.push(`${SW_TEAM_NAME[s.team]?.toLowerCase()} only`);
    else if (SCN_TEAM_MODES.includes(mode)) bits.push('one for each team');
  }
  if (s.required) bits.push('needed to start');
  const st = swIsObj(s.stats) ? s.stats : {};
  if (st.healthMultiplier !== undefined) bits.push(`health ×${st.healthMultiplier}`);
  if (st.damageMultiplier !== undefined) bits.push(`damage ×${st.damageMultiplier}`);
  if (st.infiniteAmmo) bits.push('unlimited ammo');
  const h = swSayHolsters(s.holsters);
  if (h) bits.push(h);
  if (Array.isArray(s.scaler) && s.scaler.length) bits.push(`${s.scaler.length === 1 ? 'grows' : `${s.scaler.length} ways it grows`} with the number of players`);
  if (s.theme) bits.push(`wears the theme "${s.theme}"`);
  return `${who}: ${bits.join(', ') || 'nothing changed'}.`;
}

/**
 * The builder step a check message is about, from its path: "modes.Survival.waves.base"
 * is the bots step, "triggers[2]" the events step. `mode` is the mode it names, if any.
 */
export function swPathStep(path) {
  const p = String(path || '');
  const m = /^modes\.([A-Za-z]+)(?:\.([A-Za-z]+))?(?:\.([A-Za-z0-9]+))?/.exec(p);
  if (m) {
    const [, mode, key, sub] = m;
    const at = SW_MODE_NAME[mode] ? mode : null;
    if (!key) return { step: 'modes', mode: at };
    if (key === 'rules' || key === 'locked') return { step: SW_RULE[sub]?.step || 'match', mode: at };
    if (key === 'scopes') return { step: 'players', mode: at };
    if (key === 'waves') return { step: 'bots', mode: at };
    return { step: 'scoring', mode: at };
  }
  if (/^(triggers|counters)/.test(p)) return { step: 'events', mode: null };
  if (/^weapons/.test(p)) return { step: 'weapons', mode: null };
  if (/^bots/.test(p)) return { step: 'bots', mode: null };
  if (/^themes/.test(p)) return { step: 'themes', mode: null };
  if (/^(theme|skinThemes|mapObjects)/.test(p)) return { step: 'look', mode: null };
  if (/^modes/.test(p)) return { step: 'modes', mode: null };
  return { step: 'about', mode: null };
}
