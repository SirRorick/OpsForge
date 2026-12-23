// ---------------------------------------------------------------------------
// scenarioschema.js — what a Spatial Ops 1.7 scenario file may contain
// ---------------------------------------------------------------------------
// The scenario authoring guide for Manager 1.7 (updated 2026-12-17), as data:
// every key, word, range and table the validator in scenario.js checks and the
// Scenario tab offers. Where the guide gives a section number it is noted, so a
// later guide can be compared line for line. Change this file, not the forms.
//
// No three.js, no DOM, no imports: the tests, the editor and the assistant
// share it.
// ---------------------------------------------------------------------------

export const SCN_VERSION = 1;
export const SCN_MAX_BYTES = 1048576; // §1: a file over 1 MB is refused

// §3: the five rule sets, by the id a section is keyed by.
export const SCN_MODES = [
  { id: 'FreeForAll', name: 'Free For All', short: 'FFA', teams: false },
  { id: 'TeamDeathMatch', name: 'Team Deathmatch', short: 'TDM', teams: true },
  { id: 'CaptureTheFlag', name: 'Capture The Flag', short: 'CTF', teams: true },
  { id: 'Domination', name: 'Domination', short: 'DOM', teams: true },
  { id: 'Survival', name: 'Co-op Survival', short: 'SUR', teams: false },
];
export const SCN_MODE_IDS = SCN_MODES.map((m) => m.id);
export const SCN_TEAM_MODES = ['TeamDeathMatch', 'CaptureTheFlag', 'Domination'];
export const SCN_SEPARATORS = ['GameSeparator', 'ObjectivesSeparator', 'WeaponsSeparator'];

// §3.1. `modes` is which sets carry the rule; bounds are what the importer
// accepts in a scenario, per set. FlagRespawn joined the guide's table on
// 2026-12-17, which makes 41 settable rules in Capture The Flag.
const ALL = SCN_MODE_IDS;
const TEAMS3 = SCN_TEAM_MODES;
const W_RULE = ['Revolver', 'TommyGun', 'Shotgun', 'SniperRifle', 'Grenade', 'HealthKit', 'RiotShield', 'RPG', 'Flashbang'];
export const SCN_RULES = [
  { id: 'GameDuration', type: 'int', modes: ALL, def: 300, min: 10, max: 43200, unit: 's', per: { Survival: { def: 180, max: 86399 } } },
  { id: 'PlayerRespawnTime', type: 'int', modes: ALL, def: 3, min: 0, max: 300000, unit: 's' },
  { id: 'RespawnInvulnerabilityTime', type: 'int', modes: ALL, def: 3, min: 0, max: 300000, unit: 's' },
  { id: 'Permadeath', type: 'enum', modes: ['FreeForAll'], def: 'Off', options: ['Off', 'Everyone'] },
  { id: 'TeamPermadeath', type: 'enum', modes: TEAMS3, def: 'Off', options: ['Off', 'Team1', 'Team2', 'Everyone'] },
  { id: 'SilentBotSpawning', type: 'bool', modes: ALL, def: false },
  { id: 'FriendlyFire', type: 'bool', modes: ALL, def: false },
  { id: 'ShowVest', type: 'bool', modes: ALL, def: true },
  { id: 'ShowHelmet', type: 'bool', modes: ALL, def: false },
  { id: 'HideMapOnLobby', type: 'bool', modes: ALL, def: false },
  { id: 'RequirePlayersInSpawnZone', type: 'bool', modes: TEAMS3, def: false },
  { id: 'ShowSpawnZoneArrowInLobby', type: 'bool', modes: TEAMS3, def: false },
  { id: 'BotDifficulty', type: 'enum', modes: ALL, def: 'Normal', options: ['Easy', 'Normal', 'Hard'] },
  { id: 'BarrierPenaltyTime', type: 'int', modes: ALL, def: 5, min: 0, max: 100, unit: 's' },
  { id: 'ScoreObjective', type: 'int', modes: ['FreeForAll', 'TeamDeathMatch'], def: 1500, min: 0, max: 300000 },
  { id: 'FlagObjective', type: 'int', modes: ['CaptureTheFlag'], def: 10, min: 1, max: 10000 },
  { id: 'FlagRespawn', type: 'bool', modes: ['CaptureTheFlag'], def: true },
  { id: 'ShowDistanceToObjective', type: 'bool', modes: ['CaptureTheFlag', 'Domination'], def: false },
  { id: 'DominationObjective', type: 'int', modes: ['Domination'], def: 100, min: 1, max: 100000 },
  { id: 'LifeMode', type: 'enum', modes: ['Survival'], def: 'IndividualLives', options: ['IndividualLives', 'TeamLives', 'Permadeath', 'Unlimited'] },
  { id: 'TeamMaxLives', type: 'int', modes: ['Survival'], def: 5, min: 1, max: 1000000 },
  { id: 'PlayerMaxLives', type: 'int', modes: ['Survival'], def: 2, min: 1, max: 100000 },
  { id: 'SurvivalStartWave', type: 'int', modes: ['Survival'], def: 1, min: 1, max: 100 },
  { id: 'DamageModifier', type: 'int', modes: ALL, def: 100, min: 1, max: 10000, unit: '%' },
  { id: 'DamageBoxDamageModifier', type: 'int', modes: ALL, def: 100, min: 1, max: 10000, unit: '%' },
  { id: 'WeaponSource', type: 'flags', modes: ALL, def: ['Spawners'], options: ['Spawners', 'Holsters'] },
  { id: 'EnableWeaponRespawnTimePerWeaponType', type: 'bool', modes: ALL, def: false },
  { id: 'WeaponRespawnTime', type: 'int', modes: ALL, def: 5, min: 1, max: 10000, unit: 's' },
  ...['Handgun', 'SMG', 'Shotgun', 'Sniper', 'Grenade', 'Healthpack', 'Riotshield', 'RPG', 'Flashbang'].map((w) => (
    { id: `WeaponRespawnTime${w}`, type: 'int', modes: ALL, def: 5, min: 0, max: 10000, unit: 's' })),
  { id: 'WeaponDespawnTime', type: 'int', modes: ALL, def: 5, min: 1, max: 10000, unit: 's' },
  { id: 'OneHandShootAllowed', type: 'bool', modes: ALL, def: true },
  { id: 'SingleWeaponPerSpawner', type: 'bool', modes: ALL, def: false },
  { id: 'EnableAllowedWeapons', type: 'bool', modes: ALL, def: false },
  { id: 'AllowedWeapons', type: 'flags', modes: ALL, def: W_RULE, options: W_RULE },
  ...['BackLeft', 'BackRight'].map((s) => ({ id: `HolsterWeapons${s}`, type: 'flags', modes: ALL,
    def: ['TommyGun', 'Shotgun', 'SniperRifle', 'RiotShield', 'RPG'], options: ['TommyGun', 'Shotgun', 'SniperRifle', 'RiotShield', 'RPG'] })),
  ...['ChestLeft', 'ChestRight'].map((s) => ({ id: `HolsterWeapons${s}`, type: 'flags', modes: ALL,
    def: ['Revolver', 'Grenade', 'HealthKit', 'Flashbang'], options: ['Revolver', 'Grenade', 'HealthKit', 'Flashbang'] })),
  ...['WaistLeft', 'WaistRight'].map((s) => ({ id: `HolsterWeapons${s}`, type: 'flags', modes: ALL,
    def: ['Revolver', 'Shotgun', 'Grenade', 'HealthKit', 'Flashbang'], options: ['Revolver', 'Shotgun', 'Grenade', 'HealthKit', 'Flashbang'] })),
];
export const SCN_RULE_BY_ID = new Map(SCN_RULES.map((r) => [r.id, r]));

/** A rule as it is in one mode: the per-set bounds applied. */
export function scnRuleFor(mode, id) {
  const r = SCN_RULE_BY_ID.get(id);
  if (!r || !r.modes.includes(mode)) return null;
  return r.per?.[mode] ? { ...r, ...r.per[mode] } : r;
}
export const scnRulesFor = (mode) => SCN_RULES.filter((r) => r.modes.includes(mode)).map((r) => scnRuleFor(mode, r.id));

// §3.3 scopes.
export const SCN_SCOPE_TYPES = ['team', 'player', 'scenarioTag'];
export const SCN_STATS = {
  healthMultiplier: { type: 'number', gt: 0, def: 1 },
  damageMultiplier: { type: 'number', gt: 0, def: 1 },
  infiniteAmmo: { type: 'bool', def: false },
};
export const SCN_HOLSTER_SLOTS = {
  backLeft: ['SMG', 'Shotgun', 'Sniper', 'RiotShield', 'RPG'],
  backRight: ['SMG', 'Shotgun', 'Sniper', 'RiotShield', 'RPG'],
  waistLeft: ['Handgun', 'Shotgun', 'Grenade', 'Healthpack', 'Flashbang'],
  waistRight: ['Handgun', 'Shotgun', 'Grenade', 'Healthpack', 'Flashbang'],
  chestLeft: ['Handgun', 'Grenade', 'Healthpack', 'Flashbang'],
  chestRight: ['Handgun', 'Grenade', 'Healthpack', 'Flashbang'],
};
export const SCN_HOLSTER_WEAPONS = ['Handgun', 'SMG', 'Shotgun', 'Sniper', 'Grenade', 'Healthpack', 'RiotShield', 'RPG', 'Flashbang', 'None'];
export const SCN_SCOPE_COUNTS = ['allPlayers', 'sameTeam', 'opposingTeam'];
export const SCN_SCOPE_PARAMS = ['healthMultiplier', 'damageMultiplier'];
export const SCN_OPERATIONS = ['additive', 'multiplicative'];
export const SCN_TAG_ID = /^[A-Za-z0-9_-]+$/;
export const SCN_SLOT_WORD = /^player\d+$/i;

// §3.4 waves.
export const SCN_ARENA_BOTS = ['Handgun', 'SMG', 'Shotgun', 'Sniper', 'HandgunShield', 'RPG', 'Drone',
  'CorruptedHandgun', 'CorruptedSMG', 'CorruptedShotgun', 'CorruptedSniper', 'CorruptedRPG', 'Helicopter'];
export const SCN_SPAWNBOT_TYPES = SCN_ARENA_BOTS.filter((t) => t !== 'Helicopter'); // §12
export const SCN_BOT_COST = { Handgun: 1, Drone: 1, SMG: 2, Shotgun: 2, HandgunShield: 3, Sniper: 3, RPG: 4,
  CorruptedHandgun: 2, CorruptedSMG: 3, CorruptedShotgun: 3, CorruptedSniper: 4, CorruptedRPG: 5, Helicopter: 10 };
export const SCN_WAVE_TYPES = ['headCount', 'distributed', 'botGroups'];
export const SCN_BEHAVIOURS = ['Default', 'Aggresive', 'Stationary'];
export const SCN_POSITIONS = ['modeDefault', 'random', 'label'];
export const SCN_START_AFTER = ['spawned', 'cleared'];
export const SCN_WAVE_COUNTS = ['waves', 'allPlayers'];
export const SCN_WAVE_PARAMS = ['spawnBudget', 'enemies', 'maxAlive', 'spawnInterval', 'break', 'healthMultiplier', 'bossHealthMultiplier'];
export const SCN_WAVE_KEYS = ['waveType', 'enemies', 'spawnBudget', 'distribution', 'botGroups', 'maxAlive', 'spawnInterval',
  'break', 'boss', 'spawnsPerSpawner', 'healthMultiplier', 'bossHealthMultiplier', 'behaviour', 'applyPlayerScaling',
  'position', 'label', 'radius', 'minRadius'];
export const SCN_WAVE_TYPE_KEYS = {
  headCount: ['enemies', 'distribution', 'boss'],
  distributed: ['spawnBudget', 'distribution'],
  botGroups: ['botGroups'],
};
export const SCN_GROUP_KEYS = ['botTypes', 'startAfter', 'startDelay', 'position', 'label', 'radius', 'minRadius'];

// §3.5 scoring, §3.10 rounds.
export const SCN_STANDINGS = ['roundsWon', 'totalScore', 'bestRound'];
export const SCN_SECTION_KEYS = ['rules', 'locked', 'scopes', 'waves', 'scoring', 'rounds', 'overrideMatchEnd',
  'winConditions', 'fallbackToModeWinner'];

// §3.7 winConditions.
export const SCN_WIN_CONDITIONS = {
  teamScore: { needs: 'team', type: 'int' },
  teamAlive: { needs: 'team', type: 'int' },
  outOfLives: { needs: 'team', type: 'bool', survivalOnly: true },
  counter: { needs: 'name', type: 'int' },
};

// §3.8 weapons.
export const SCN_GUNS = ['Handgun', 'SMG', 'Shotgun', 'Sniper', 'RPG', 'MinigunMounted'];
const GUN = {
  damagePerHit: { type: 'int', min: 1, max: 10000 },
  roundsPerReload: { type: 'int', min: 1, max: 999 },
  secondsBetweenShots: { type: 'number', min: 0, max: 10 },
  infiniteAmmo: { type: 'bool' },
};
export const SCN_WEAPON_SETTINGS = {
  ...Object.fromEntries(SCN_GUNS.map((g) => [g, GUN])),
  Grenade: { blastDamage: { type: 'int', min: 1, max: 10000 }, blastRadius: { type: 'number', min: 0.1, max: 30 } },
  Flashbang: { blastRadius: { type: 'number', min: 0.1, max: 30 } },
  Healthpack: { healPerSecond: { type: 'int', min: 1, max: 1000 }, healRadius: { type: 'number', min: 0.1, max: 30 } },
  RiotShield: { shieldHealth: { type: 'int', min: 1, max: 10000 } },
};
export const SCN_WEAPON_NORMAL = {
  Handgun: { damagePerHit: 20, roundsPerReload: 6, secondsBetweenShots: 0 },
  SMG: { damagePerHit: 10, roundsPerReload: 40, secondsBetweenShots: 0.083 },
  Shotgun: { damagePerHit: 9, roundsPerReload: 1, secondsBetweenShots: 0.5 },
  Sniper: { damagePerHit: 95, roundsPerReload: 10, secondsBetweenShots: 1 },
  RPG: { damagePerHit: 400, roundsPerReload: 1, secondsBetweenShots: 1 },
  MinigunMounted: { damagePerHit: 18, roundsPerReload: 100, secondsBetweenShots: 0.067 },
  Grenade: { blastDamage: 100, blastRadius: 3 },
  Flashbang: { blastRadius: 10 },
  Healthpack: { healPerSecond: 25, healRadius: 4 },
  RiotShield: { shieldHealth: 200 },
};

// §3.9 bots.
export const SCN_BOT_GROUPS = ['all', 'team1', 'team2'];
export const SCN_BOT_PARAMS = ['damageMultiplier', 'healthMultiplier', 'accuracyMultiplier', 'fireRateMultiplier'];

// §5 events: the people each supplies, the properties only it carries, and
// `during` (§4): the default when a trigger leaves it out, and `matchOnly`
// for the events that only happen in the match (they take only "match").
// GameEnd arrives in the lobby and refuses "match".
export const SCN_EVENTS = {
  GameStart: { roles: [], props: [], during: 'match', matchOnly: true },
  GameEnd: { roles: [], props: [], during: 'always', noMatch: true },
  PlayStateChanged: { roles: [], props: ['playState', 'previousPlayState'], during: 'always' },
  MatchTimeChanged: { roles: [], props: ['timeRemaining', 'timeElapsed'], during: 'match' },
  WaveChanged: { roles: [], props: ['wave'], during: 'match' },
  WaveCompleted: { roles: [], props: ['wave'], during: 'match' },
  PlayerSpawned: { roles: ['player'], props: [], during: 'always' },
  PlayerRespawned: { roles: ['player'], props: [], during: 'match', matchOnly: true },
  PlayerDeath: { roles: ['victim'], props: [], during: 'match' },
  NpcDeath: { roles: ['victim'], props: [], during: 'match' },
  PlayerKill: { roles: ['attacker', 'victim'], props: [], during: 'match' },
  PlayerAssist: { roles: ['attacker', 'victim'], props: [], during: 'match' },
  TeamChanged: { roles: ['player'], props: [], during: 'always' },
  WeaponGrabbed: { roles: ['player'], props: ['weapon'], during: 'match' },
  FlagGrabbed: { roles: ['player'], props: [], during: 'match' },
  ObjectiveTaken: { roles: ['player'], props: [], during: 'match' },
  ObjectiveHeld: { roles: ['player'], props: [], during: 'match' },
  CollectibleActivated: { roles: ['player'], props: [], during: 'match' },
  MarkerRead: { roles: ['player'], props: ['marker'], interval: true, during: 'match', matchOnly: true },
  ObjectDestroyed: { roles: ['player'], props: ['objectType', 'label'], during: 'match', matchOnly: true, since: 22015 },
  PenaltyStarted: { roles: ['player'], props: ['penalty', 'penaltyTime'], during: 'match', matchOnly: true, since: 22015 },
  PenaltyEnded: { roles: ['player'], props: ['penalty', 'penaltyTime'], during: 'match', matchOnly: true, since: 22015 },
};
export const SCN_DURING = ['match', 'lobby', 'always'];
export const SCN_EVENT_NAMES = Object.keys(SCN_EVENTS);
export const SCN_PLAY_STATES = ['LOBBY', 'LEVEL', 'TRANSITION', 'EDIT'];

// §6 conditions. kind: person (needs a role), team (role or a fixed team),
// counter, or event (a property of the event, no role).
export const SCN_CONDITIONS = {
  team: { kind: 'person', type: 'int' },
  botType: { kind: 'person', type: 'word' },
  isAlive: { kind: 'person', type: 'bool' },
  isSpectating: { kind: 'person', type: 'bool' },
  canRespawn: { kind: 'person', type: 'bool' },
  score: { kind: 'person', type: 'int' },
  scenarioTag: { kind: 'person', type: 'word' },
  teamScore: { kind: 'team', type: 'int' },
  teamAlive: { kind: 'team', type: 'int' },
  counter: { kind: 'counter', type: 'int' },
  weapon: { kind: 'event', type: 'word', events: ['WeaponGrabbed'] },
  playState: { kind: 'event', type: 'word', events: ['PlayStateChanged'] },
  previousPlayState: { kind: 'event', type: 'word', events: ['PlayStateChanged'] },
  timeRemaining: { kind: 'event', type: 'int', events: ['MatchTimeChanged'] },
  timeElapsed: { kind: 'event', type: 'int', events: ['MatchTimeChanged'] },
  wave: { kind: 'event', type: 'int', events: ['WaveChanged', 'WaveCompleted'] },
  marker: { kind: 'event', type: 'int', events: ['MarkerRead'], min: 0, max: 49, equalOnly: true },
  objectType: { kind: 'event', type: 'word', events: ['ObjectDestroyed'], options: ['crate'] },
  label: { kind: 'event', type: 'word', events: ['ObjectDestroyed'] },
  penalty: { kind: 'event', type: 'word', events: ['PenaltyStarted', 'PenaltyEnded'], options: ['insideObject'] },
  penaltyTime: { kind: 'event', type: 'int', events: ['PenaltyStarted', 'PenaltyEnded'] },
};
export const SCN_COMPARES = ['==', '!=', '>=', '<=', '>', '<'];
export const SCN_CONDITION_KEYS = ['condition', 'role', 'team', 'name', 'compare', 'value', 'other'];

// §7 actions. who: none (no target keys), chars (one of the target keys,
// required), charsOpt (optional, default everyone), team (team keys only),
// teamOpt (endRound), counter (depends on the counter's `per`), xray.
// Param types: int, number, bool, word, text, points (int or table).
export const SCN_ACTIONS = {
  startMatch: { who: 'none', params: {} },
  addBot: { who: 'none', params: { team: { type: 'int', req: true } } },
  removeBot: { who: 'none', params: { team: { type: 'int', req: true } } },
  spawnBot: { who: 'none', params: {
    team: { type: 'int', req: true, options: [1, 2] },
    type: { type: 'word', req: true, options: SCN_SPAWNBOT_TYPES },
    count: { type: 'int', req: true, min: 1 },
    healthMultiplier: { type: 'number', def: 1 },
    scoring: { type: 'bool', def: false },
    position: { type: 'word', def: 'modeDefault' },
    label: { type: 'text' },
    radius: { type: 'number', def: 1, min: 0 },
    minRadius: { type: 'number', def: 0, min: 0 },
  } },
  setBotParameters: { who: 'none', params: {
    team: { type: 'int', options: [1, 2] },
    damageMultiplier: { type: 'number', min: 0.1, max: 10 },
    healthMultiplier: { type: 'number', min: 0.1, max: 10 },
    accuracyMultiplier: { type: 'number', min: 0.1, max: 10 },
    fireRateMultiplier: { type: 'number', min: 0.1, max: 10 },
  } },
  resetLives: { who: 'none', params: {} },
  setMapObject: { who: 'none', since: 22015, params: {
    label: { type: 'text' },
    health: { type: 'int', min: 1, max: 10000 },
    sound: { type: 'bool' },
  } },
  setMapVisible: { who: 'charsOpt', params: { visible: { type: 'bool', req: true } } },
  setSpectating: { who: 'chars', params: { spectating: { type: 'bool', req: true } } },
  setXRay: { who: 'xray', params: {
    viewer: { type: 'word' }, viewerTeam: { type: 'int', options: [1, 2] }, viewerTeamOf: { type: 'word' },
    enabled: { type: 'bool', req: true },
  } },
  setColor: { who: 'chars', params: { color: { type: 'text', req: true } } },
  setName: { who: 'none', params: {
    scopeType: { type: 'word', req: true, options: ['team', 'player'] },
    id: { type: 'int', req: true },
    name: { type: 'text', req: true, maxLen: 32 },
  } },
  heal: { who: 'chars', params: { percent: { type: 'int', req: true, min: 1 } } },
  damage: { who: 'chars', params: { percent: { type: 'int', req: true, min: 1 }, cause: { type: 'word', req: true } } },
  kill: { who: 'chars', params: { cause: { type: 'word', req: true } } },
  setHealth: { who: 'chars', params: { percent: { type: 'int', req: true, min: 1, max: 100 } } },
  revive: { who: 'chars', params: { delay: { type: 'int', req: true } } },
  endMatch: { who: 'none', params: {} },
  endRound: { who: 'teamOpt', params: {} },
  setMatchTime: { who: 'none', params: { seconds: { type: 'int', req: true, min: 0 } } },
  addMatchTime: { who: 'none', params: { seconds: { type: 'int', req: true } } },
  setRespawn: { who: 'chars', params: { allowed: { type: 'bool', req: true }, message: { type: 'text', maxLen: 64 } } },
  showMessage: { who: 'charsOpt', params: {
    text: { type: 'text', req: true, maxLen: 64 },
    title: { type: 'word', options: ['victory', 'defeat', 'draw'] },
  } },
  showGameMessage: { who: 'charsOpt', params: {
    text: { type: 'text', req: true, maxLen: 64 },
    where: { type: 'word', options: ['log', 'persistent'], def: 'log' },
    heading: { type: 'text', maxLen: 64, persistentOnly: true },
    duration: { type: 'int', min: 1, def: 3, persistentOnly: true },
    priority: { type: 'int', min: 1, max: 3, def: 2, persistentOnly: true },
  } },
  showCountdown: { who: 'none', params: {} },
  addScore: { who: 'chars', params: {
    points: { type: 'points', def: 0 }, counter: { type: 'word' }, perCount: { type: 'int', def: 0 }, countFrom: { type: 'int', def: 1 },
  } },
  addTeamScore: { who: 'team', params: {
    points: { type: 'points', def: 0 }, counter: { type: 'word' }, perCount: { type: 'int', def: 0 }, countFrom: { type: 'int', def: 1 },
  } },
  addCounter: { who: 'counter', params: { name: { type: 'word', req: true }, amount: { type: 'int', def: 1 } } },
  resetCounter: { who: 'counter', params: { name: { type: 'word', req: true } } },
};
export const SCN_ACTION_NAMES = Object.keys(SCN_ACTIONS);
export const SCN_TARGET_KEYS = ['target', 'team', 'teamOf', 'teamBy', 'scenarioTag'];
export const SCN_TEAM_RULES = ['alive'];

// §8 counters.
export const SCN_COUNTER_PER = ['match', 'team'];
export const SCN_COUNTER_KEYS = ['add', 'reset', 'resetAfterSeconds', 'max', 'per'];
export const SCN_HOOK_KEYS = ['onEvent', 'role', 'conditions'];
export const SCN_TRIGGER_KEYS = ['onEvent', 'conditions', 'actions', 'maxRuns', 'delay', 'interval', 'during'];
export const SCN_TOP_KEYS = ['version', 'id', 'name', 'author', 'description', 'title', 'modes', 'weapons', 'bots',
  'mapObjects', 'counters', 'triggers', 'themes', 'theme', 'skinThemes'];
// §3.11 the damage boxes' sound.
export const SCN_MAP_OBJECT_KEYS = ['label', 'sound'];
export const SCN_SKIN_THEME_KEYS = ['skin', 'theme'];

// The two kinds of file a Manager reads, keyed by the first build that reads
// each. 1.7.22058 (2026-12-23) reads exactly what 1.7.22015 reads, and its guide
// (2026-12-17) only says more about rounds and flags, so both are 22015 here.
// The earlier one (1.7.21842, the 2026-11-26 guide) refuses every key 22015
// added, so a file that must load there leaves them out.
export const SCN_MANAGERS = {
  22015: { label: 'Manager 1.7.22058 or 1.7.22015 (guide of 2026-12-17)', guide: '2026-12-17', builds: ['1.7.22058', '1.7.22015'] },
  21842: { label: 'Manager 1.7.21842 (guide of 2026-11-26)', guide: '2026-11-26' },
};
export const SCN_MANAGER_LATEST = 22015;
// What 21842 refuses, by where it sits.
export const SCN_NEW_TOP_KEYS = ['mapObjects', 'themes', 'theme', 'skinThemes'];
export const SCN_NEW_SCOPE_KEYS = ['theme'];
export const SCN_NEW_TRIGGER_KEYS = ['during'];

/** A role word: attacker, victim, player, or playerN with N ≥ 1 (§4). */
export function scnIsRole(w) {
  if (typeof w !== 'string') return false;
  const s = w.toLowerCase();
  return s === 'attacker' || s === 'victim' || s === 'player' || /^player[1-9]\d*$/.test(s);
}
export const scnIsSlot = (w) => typeof w === 'string' && /^player[1-9]\d*$/i.test(w);
