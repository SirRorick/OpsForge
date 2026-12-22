// ---------------------------------------------------------------------------
// Game mode rule sets
// ---------------------------------------------------------------------------
// A map carries a list of rule sets. Each has a free-text name, a base mode
// picked from five, and four dictionaries — ints, bools, enums and flags. The
// game writes **only the settings that were changed**. An empty dictionary
// therefore does not mean "off", it means "every setting is at whatever the
// game defaults to". The editor keeps that property: a key appears in the
// exported file only once you touch it, and clearing a field removes the key
// again rather than writing a zero.
//
// Three sources feed this file, and they are not equally strong.
//
//   1. `reference/rules/spatial-ops-rules-spec.md` — a writeup of the in-game
//      rules screen: every field, its control, its default, its range, and the
//      conditions that nest one rule under another. This is where every
//      `fallback`, `min`, `max` and option list below comes from. Nothing else
//      to hand records a single default.
//   2. The reference map exports — the only evidence of what the game actually
//      *writes*. They confirm 23 of the 46 serialised key names, which
//      dictionary each lives in, and that flags are semicolon-joined and
//      spelled out in full rather than collapsed to "All".
//   3. `reference/GameAssets/Definitions/*Rule.asset` — one asset per rule.
//      Their MonoBehaviours are stripped to their names, so they carry no
//      values, but the names and the `m_Script` guids are intact. The guid
//      groups the rules by class, which settles which dictionary each of the
//      other 23 keys belongs in, and the name gives the key itself: for all 23
//      keys a map file confirms, the key is exactly the asset name with the
//      `Rule` suffix removed.
//
//   4. The mod.io library, read in full on 2026-10-08: 633 maps, 3109 rule
//      sets. Each archive says which program zipped it -- 595 by the game,
//      with a ZIP64 extra field and a real timestamp, and 38 by OpsForge, with
//      none and the 1980 epoch -- so what the *game* writes can be told apart
//      from what this editor once wrote and the game merely kept.
//
// Keys carry `confirmed: true` when a game-written map contains them, which is
// now every key here. The library also overturned the asset-name derivation
// for exactly two of them: the lives counts are written `PlayerMaxLives` and
// `TeamMaxLives`, not `IndividualMaxLivesSurvival` and `MaxLivesSurvival` as
// their assets are named -- 54 rule sets use the first pair and none of 3109
// uses the second. See `ruleRepairs` for the values an earlier OpsForge wrote
// that the game does not read.
//
// What is still unknown: the literal an enum writes for a value no game-written
// map used -- `OrangeTeam`, and the Individual life mode, which is the default
// and so never written (see LifeMode).
//
// This module must stay free of three.js imports so it can run outside a
// browser, and free of `packs.js` too — it is built before it (see ORDER in
// build.mjs), which is why the weapon ids below are spelled out rather than
// imported. They are the same ids `specificWeapon` uses, in the rules screen's
// order rather than the library's, so the two lists have to be kept in step by
// hand.
// ---------------------------------------------------------------------------

export const INT = 'int';
export const BOOL = 'bool';
export const ENUM = 'enum';
export const FLAGS = 'flags';

/** Which of the four dictionaries a kind lives in. */
export const DICT_FOR_KIND = {
  [INT]: 'intValues',
  [BOOL]: 'boolValues',
  [ENUM]: 'enumValues',
  [FLAGS]: 'flagsValues',
};

/**
 * The two pseudo-members every flags dropdown offers. Neither is ever written:
 * `All` is how the in-game control *displays* a full selection, and the one
 * export that selected two of two wrote `"Spawners;Holsters"` rather than
 * `"All"`, so a full set is always spelled out. `None` is the other end, and is
 * the one value here that is a guess — see `joinFlags`.
 */
export const FLAG_ALL = 'All';
export const FLAG_NONE = 'None';

// -- the same nine weapons, under two sets of names --------------------------
// The game calls a weapon one thing when a map object names it and another when
// a rule names it, and the two sets are not interchangeable:
//
//   "specificWeapon":"Sniper"                  on a WeaponSpawnPoint
//   "HolsterWeaponsBackLeft":"SniperRifle"     in a rule set
//
// Both are confirmed, and by different evidence. The object spelling appears in
// the reference exports and in the game's own asset names —
// `WeaponRespawnTimeSniperRule`, `WeaponRespawnTimeHealthpackRule`. The rule
// spelling comes from `reference/HolsterRules/`, two maps saved in-headset that
// between them set every option of every holster: the four-of-five and
// three-of-four selections in one, the single odd ones out in the other.
//
// Four of the nine differ, and they are exactly the four the rules screen gives
// a different name to on screen. The rule dictionaries use the screen name with
// its space taken out; the object fields use the internal one. `RiotShield` is
// the near miss that shows this is not simply "the screen name": it is written
// `RiotShield` in both, while the rules *asset* for it is spelled
// `WeaponRespawnTimeRiotshieldRule` with a small s. Three spellings of one
// weapon, and each belongs where it belongs.
//
// This is what made a holster read as None in game. The editor wrote `Sniper`
// into a field that only accepts `SniperRifle`, the game matched nothing, and
// nothing is None.

/**
 * Weapon ids as a *map object* names them, in the order the rules screen lists
 * them (which is not the order the library lists them in). Confirmed: every one
 * appears as a `specificWeapon` value in a reference export, and every one is
 * also a `WeaponRespawnTime<id>Rule` asset — which is what this list is for,
 * since those key names are built from it.
 */
const WEAPON_IDS = [
  'Handgun', 'SMG', 'Shotgun', 'Sniper', 'Grenade',
  'Healthpack', 'RiotShield', 'RPG', 'Flashbang',
];

/**
 * The same weapon as a *rule* names it. Absent means the two agree, which is
 * five of the nine.
 */
const RULE_WEAPON = {
  Handgun: 'Revolver',
  SMG: 'TommyGun',
  Sniper: 'SniperRifle',
  Healthpack: 'HealthKit',
};

/** And back again, for anything keyed by the object spelling — the icons are. */
export const OBJECT_WEAPON = Object.fromEntries(
  Object.entries(RULE_WEAPON).map(([object, rule]) => [rule, object])
);

/** The `specificWeapon` id for a weapon named the way a rule names it. */
export function objectWeapon(value) {
  return OBJECT_WEAPON[value] ?? value;
}

/**
 * Which weapons each holster position accepts, in the order the game writes
 * them. Both confirmed by `reference/HolsterRules/`, including the order: a
 * back holster with everything but the Tommy Gun ticked wrote
 * `Shotgun;SniperRifle;RiotShield;RPG`, which is this list minus its first
 * entry.
 */
const BACK_HOLSTER = ['TommyGun', 'Shotgun', 'SniperRifle', 'RiotShield', 'RPG'];
const CHEST_HOLSTER = ['Revolver', 'Grenade', 'HealthKit', 'Flashbang'];
const WAIST_HOLSTER = ['Revolver', 'Shotgun', 'Grenade', 'HealthKit', 'Flashbang'];

/**
 * Allowed weapons, the seventh flags dropdown, in screen order.
 *
 * Inferred from the holsters when it was written, and since confirmed: 19
 * game-written rule sets in the library carry it, spelled the rule way and in
 * this order -- `Revolver;TommyGun;Shotgun;SniperRifle;Grenade;RPG;Flashbang`.
 */
const ALLOWED_WEAPONS = WEAPON_IDS.map((w) => RULE_WEAPON[w] ?? w);

/**
 * How an option reads in the editor, where the game's own id is not what the
 * rules screen calls it. Everything absent from here shows as its id.
 *
 * Both spellings appear, because both reach this function: the rule spellings
 * label the holster chips, and the object spellings label the per-weapon
 * respawn times, whose keys are built from `WEAPON_IDS`.
 */
const OPTION_LABELS = {
  Handgun: 'Revolver',
  SMG: 'Tommy Gun',
  Sniper: 'Sniper Rifle',
  Healthpack: 'Health Kit',
  TommyGun: 'Tommy Gun',
  SniperRifle: 'Sniper Rifle',
  HealthKit: 'Health Kit',
  RiotShield: 'Riot Shield',
  Team1: 'Blue Team',
  Team2: 'Orange Team',
  IndividualLives: 'Individual',
  TeamLives: 'Team',
  Unlimited: 'Unlimited Lives',
};

export function optionLabel(value) {
  return OPTION_LABELS[value] ?? value;
}

// ---------------------------------------------------------------------------
// The keys
// ---------------------------------------------------------------------------
/**
 * Every setting the rules screen offers.
 *
 * `fallback` is the game's own value for a setting nobody has touched. It is
 * **display only and is never written to a file** — the whole point of the
 * sparse dictionaries is that an untouched setting stays absent, so the editor
 * shows the fallback greyed out in the control and writes nothing. It is called
 * `fallback` rather than `default` so that no future refactor mistakes it for
 * "the value to write when none is set".
 *
 * `min` and `max` are the in-game stepper's limits. They bound what the editor
 * will *write*, and are deliberately not applied to what it reads: the
 * `Rules Examples` export carries `DominationObjective: 101` against a stated
 * ceiling of 100, and clamping on load would rewrite a file the game itself
 * produced. A loaded value outside its range is shown as such and left alone.
 *
 * `when` hides a row unless another setting has a particular value. It reads
 * *effective* values, so a child row appears under a parent still sitting at
 * its untouched default.
 */
const KEYS = {
  // --- Game ---------------------------------------------------------------
  // Seconds, one integer, entered through separate minute and second steppers.
  // The Manager's scenario guide gives 10..43200, and 10..86399 in Survival.
  // Game-written maps go past it -- a library Survival map carries 100000 --
  // so, as everywhere here, the range bounds what is written, not what is
  // read, and the editor keeps the most its two steppers can express. The
  // other ceilings below are the game's own (the same guide, Spatial Ops 1.7).
  GameDuration: {
    kind: INT, label: 'Game duration', confirmed: true, duration: true,
    fallback: 300, min: 10, max: 10000 * 60 + 59, unit: 's',
  },
  // With one life each nobody comes back, so there is no wait to set.
  PlayerRespawnTime: {
    kind: INT, label: 'Player respawn time', confirmed: true,
    fallback: 3, min: 0, max: 300000, unit: 's',
    when: (rs) => !(effectiveValue(rs, 'Permadeath') === 'Everyone' || effectiveValue(rs, 'TeamPermadeath') === 'Everyone'
      || effectiveValue(rs, 'LifeMode') === 'Permadeath'),
  },
  RespawnInvulnerabilityTime: {
    kind: INT, label: 'Respawn invulnerability', confirmed: true,
    fallback: 3, min: 0, max: 300000, unit: 's',
  },
  // The game's words are Off, Team1, Team2 and Everyone (Free For All offers
  // Off and Everyone; the team modes all four), as the Manager's scenario guide
  // lists them. OpsForge once offered `BlueTeam` / `OrangeTeam`, which the game
  // cannot read; `ruleRepairs` puts them right.
  Permadeath: {
    kind: ENUM, label: 'FFA permadeath', confirmed: true,
    fallback: 'Off', options: ['Off', 'Everyone'],
  },
  TeamPermadeath: {
    kind: ENUM, label: 'Team permadeath', confirmed: true,
    fallback: 'Off', options: ['Off', 'Team1', 'Team2', 'Everyone'],
  },
  SilentBotSpawning: { kind: BOOL, label: 'Silent bot spawning', confirmed: true, fallback: false },
  FriendlyFire: { kind: BOOL, label: 'Friendly fire', confirmed: true, fallback: false },
  // Derived from ShowVestRule.asset, which shares SilentBotSpawningRule's
  // class. The one bool that defaults on, along with OneHandShootAllowed.
  ShowVest: { kind: BOOL, label: 'Show vest', confirmed: true, fallback: true },
  ShowHelmet: { kind: BOOL, label: 'Show helmet', confirmed: true, fallback: false },
  HideMapOnLobby: { kind: BOOL, label: 'Hide map in lobby', confirmed: true, fallback: false },
  RequirePlayersInSpawnZone: {
    kind: BOOL, label: 'Require players in spawn zones at start', confirmed: true, fallback: false,
  },
  ShowSpawnZoneArrowInLobby: {
    kind: BOOL, label: 'Show arrow to spawn zone in lobby', confirmed: true, fallback: false,
  },
  BotDifficulty: {
    kind: ENUM, label: 'Bot difficulty', confirmed: true,
    fallback: 'Normal', options: ['Easy', 'Normal', 'Hard'],
  },
  // The rules screen calls this "Penalty Time"; the file calls it
  // BarrierPenaltyTime. Note the ceiling of 100, not the usual 10000.
  BarrierPenaltyTime: {
    kind: INT, label: 'Penalty time', confirmed: true,
    fallback: 5, min: 0, max: 100, unit: 's',
  },

  // --- Objectives ---------------------------------------------------------
  // The spec's ceiling of 10000 is not the game's. Game-written maps from a
  // dozen accounts go past it -- 20000, 41500, 101399, 123729 -- and five
  // separate accounts landed on exactly 300000, never anything higher, which
  // is what holding a stepper against its stop looks like.
  ScoreObjective: {
    kind: INT, label: 'Score objective', confirmed: true, fallback: 1500, min: 0, max: 300000,
  },
  // Nor is 100 this one's. Game-written maps carry 180, 500, 999, 2000, 2989,
  // 6000, 7001 and 7200; no value repeats at the top, so where the stepper
  // stops is not known, and 10000 is the general ceiling every other setting
  // here has, above anything the game has been seen to write.
  DominationObjective: {
    kind: INT, label: 'Domination objective', confirmed: true, fallback: 100, min: 1, max: 100000,
  },
  FlagObjective: {
    kind: INT, label: 'Flags objective', confirmed: true, fallback: 10, min: 1, max: 10000,
  },
  ShowDistanceToObjective: {
    kind: BOOL, label: 'Show distance to objective', confirmed: true, fallback: false,
  },

  // --- New in 1.7 -----------------------------------------------------------
  // Not confirmed in the sense above: no game-written map carries either yet.
  // Both are 1.7 lobby rules (the 1.7 changelog): Flag respawn in Capture The
  // Flag, on by default (off, each flag can be captured once and the match ends
  // when all are taken); Start wave in Co-op Survival, 1 to 100, default 1.
  // Replace `source` with `confirmed: true` once a 1.7 headset has written one.
  FlagRespawn: {
    kind: BOOL, label: 'Flag respawn', fallback: true,
    source: 'a Spatial Ops 1.7 lobby rule, on by default',
  },
  SurvivalStartWave: {
    kind: INT, label: 'Start wave', fallback: 1, min: 1, max: 100,
    source: 'a Spatial Ops 1.7 lobby rule, 1 to 100',
  },
  // The game writes `TeamLives` (8 game-written rule sets) and `Unlimited`
  // (29); `Permadeath` is in the in-game Rules Examples export. These replace
  // the guesses `Team` and `UnlimitedLives`, which the game never wrote.
  //
  // Individual is the default and so never appears in a file. Its spelling is
  // `IndividualLives` (the Manager's scenario guide), not the `PlayerLives`
  // guessed here before; "Default — Individual" in the dropdown
  // still removes the key, which is what the game itself writes for it.
  LifeMode: {
    kind: ENUM, label: 'Life mode', confirmed: true,
    fallback: 'IndividualLives', options: ['TeamLives', 'Permadeath', 'Unlimited'],
  },
  // Keyed as the game writes them, not as their assets are named: see the
  // header. 46 game-written rule sets carry PlayerMaxLives (1–20 seen), 8
  // carry TeamMaxLives, always beside `LifeMode: TeamLives`.
  PlayerMaxLives: {
    kind: INT, label: 'Individual player lives', confirmed: true, fallback: 2, min: 1, max: 100000,
    when: (rs) => effectiveValue(rs, 'LifeMode') === 'IndividualLives',
  },
  TeamMaxLives: {
    kind: INT, label: 'Shared team lives', confirmed: true, fallback: 5, min: 1, max: 1000000,
    when: (rs) => effectiveValue(rs, 'LifeMode') === 'TeamLives',
  },

  // --- Weapon -------------------------------------------------------------
  DamageModifier: {
    kind: INT, label: 'Damage modifier', confirmed: true, fallback: 100, min: 1, max: 10000, unit: '%',
  },
  DamageBoxDamageModifier: {
    kind: INT, label: 'Damage box modifier', confirmed: true, fallback: 100, min: 1, max: 10000, unit: '%',
  },
  // The only flags field a reference export contains, and the one that decides
  // whether the last two sections render at all. It cannot be emptied.
  WeaponSource: {
    kind: FLAGS, label: 'Weapon source', confirmed: true,
    fallback: 'Spawners', options: ['Spawners', 'Holsters'], required: true,
  },
  EnableWeaponRespawnTimePerWeaponType: {
    kind: BOOL, label: 'Weapon respawn time per type', confirmed: true, fallback: false,
  },
  // One global field, or nine per-weapon ones — never both. Note the floors
  // differ: 1 on the global field, 0 on each per-type field.
  WeaponRespawnTime: {
    kind: INT, label: 'Weapon respawn time', confirmed: true, fallback: 5, min: 1, max: 10000, unit: 's',
    when: (rs) => !effectiveValue(rs, 'EnableWeaponRespawnTimePerWeaponType'),
  },
  ...perWeaponRespawnKeys(),
  // Present in both states, always last of the block.
  WeaponDespawnTime: {
    kind: INT, label: 'Weapon despawn time', confirmed: true, fallback: 5, min: 1, max: 10000, unit: 's',
  },
  OneHandShootAllowed: { kind: BOOL, label: 'One-handed firing allowed', confirmed: true, fallback: true },

  // --- Weapon spawners ----------------------------------------------------
  SingleWeaponPerSpawner: {
    kind: BOOL, label: 'Single weapon per spawner', confirmed: true, fallback: false,
  },
  EnableAllowedWeapons: {
    kind: BOOL, label: 'Enable allowed weapons', confirmed: true, fallback: false,
  },
  AllowedWeapons: {
    kind: FLAGS, label: 'Allowed weapons', confirmed: true, fallback: FLAG_ALL, options: ALLOWED_WEAPONS,
    when: (rs) => effectiveValue(rs, 'EnableAllowedWeapons') === true,
  },

  // --- Holsters -----------------------------------------------------------
  // Six independent dropdowns; setting one to None does nothing to the others.
  HolsterWeaponsBackLeft: { kind: FLAGS, label: 'Back left holster', confirmed: true, fallback: FLAG_ALL, options: BACK_HOLSTER },
  HolsterWeaponsBackRight: { kind: FLAGS, label: 'Back right holster', confirmed: true, fallback: FLAG_ALL, options: BACK_HOLSTER },
  HolsterWeaponsChestLeft: { kind: FLAGS, label: 'Chest left holster', confirmed: true, fallback: FLAG_ALL, options: CHEST_HOLSTER },
  HolsterWeaponsChestRight: { kind: FLAGS, label: 'Chest right holster', confirmed: true, fallback: FLAG_ALL, options: CHEST_HOLSTER },
  HolsterWeaponsWaistLeft: { kind: FLAGS, label: 'Waist left holster', confirmed: true, fallback: FLAG_ALL, options: WAIST_HOLSTER },
  HolsterWeaponsWaistRight: { kind: FLAGS, label: 'Waist right holster', confirmed: true, fallback: FLAG_ALL, options: WAIST_HOLSTER },
};

/**
 * The nine per-weapon respawn times, which differ only in which weapon they
 * name. Their key spelling comes from the asset names, and `Riotshield` really
 * is spelled with a small s there while the weapon id itself is `RiotShield` —
 * `WeaponRespawnTimeRiotshieldRule` against `"specificWeapon":"RiotShield"`.
 * Do not tidy that; the two are different strings in the game.
 */
function perWeaponRespawnKeys() {
  const suffix = { RiotShield: 'Riotshield' };
  const out = {};
  for (const w of WEAPON_IDS) {
    out[`WeaponRespawnTime${suffix[w] ?? w}`] = {
      kind: INT, label: `${optionLabel(w)} respawn time`, confirmed: true, fallback: 5, min: 0, max: 10000, unit: 's',
      when: (rs) => effectiveValue(rs, 'EnableWeaponRespawnTimePerWeaponType') === true,
    };
  }
  return out;
}

/** Every per-weapon respawn key, in screen order. */
const PER_WEAPON_RESPAWN = Object.keys(perWeaponRespawnKeys());

// ---------------------------------------------------------------------------
// Sections and modes
// ---------------------------------------------------------------------------
// The rules screen renders five sections top to bottom, the last two only when
// Weapon Source asks for them.

export const SECTIONS = [
  { id: 'game', name: 'Game' },
  { id: 'objectives', name: 'Objectives' },
  { id: 'weapon', name: 'Weapon' },
  {
    id: 'spawners', name: 'Weapon spawners',
    when: (rs) => flagsOf(rs, 'WeaponSource').includes('Spawners'),
  },
  {
    id: 'holsters', name: 'Holsters',
    when: (rs) => flagsOf(rs, 'WeaponSource').includes('Holsters'),
  },
];

// Three sections are the same in all five modes.
const WEAPON_KEYS = [
  'DamageModifier', 'DamageBoxDamageModifier', 'WeaponSource',
  'EnableWeaponRespawnTimePerWeaponType', 'WeaponRespawnTime', ...PER_WEAPON_RESPAWN,
  'WeaponDespawnTime', 'OneHandShootAllowed',
];
const SPAWNER_KEYS = ['SingleWeaponPerSpawner', 'EnableAllowedWeapons', 'AllowedWeapons'];
const HOLSTER_KEYS = [
  'HolsterWeaponsBackLeft', 'HolsterWeaponsBackRight',
  'HolsterWeaponsChestLeft', 'HolsterWeaponsChestRight',
  'HolsterWeaponsWaistLeft', 'HolsterWeaponsWaistRight',
];

// The Game section differs only in its permadeath row and the two spawn-zone
// toggles, so it is assembled rather than written out five times.
const gameKeys = ({ permadeath = null, spawnZones = false } = {}) => [
  'GameDuration', 'PlayerRespawnTime', 'RespawnInvulnerabilityTime',
  ...(permadeath ? [permadeath] : []),
  'SilentBotSpawning', 'FriendlyFire', 'ShowVest', 'ShowHelmet', 'HideMapOnLobby',
  ...(spawnZones ? ['RequirePlayersInSpawnZone', 'ShowSpawnZoneArrowInLobby'] : []),
  'BotDifficulty', 'BarrierPenaltyTime',
];

/**
 * A mode may carry `fallbacks`, overriding the value in KEYS for that mode
 * alone. Same display-only rule as a KEYS entry: never written.
 *
 * Survival's duration defaults to 3m, not the spec's 5m. Three things say so.
 * The game keeps a second duration rule for it -- `GameSurvivalDurationRule
 * .asset` is a separate instance of `GameDurationRule`'s class. The in-game
 * all-changed export wrote 240 there against 360 everywhere else while nudging
 * every other number by exactly one step. And the library, where the game
 * writes only what was changed: across game-written maps 300 is never written
 * for the four other modes and 180 is, while for Survival it is the other way
 * round -- 300 four times, 180 never.
 */
export const MODES = [
  {
    type: 'FreeForAll',
    name: 'Free For All',
    sections: {
      game: gameKeys({ permadeath: 'Permadeath' }),
      objectives: ['ScoreObjective'],
      weapon: WEAPON_KEYS, spawners: SPAWNER_KEYS, holsters: HOLSTER_KEYS,
    },
  },
  {
    type: 'Survival',
    name: 'Co-op Survival',
    fallbacks: { GameDuration: 180 },
    sections: {
      game: gameKeys(),
      objectives: ['LifeMode', 'TeamMaxLives', 'PlayerMaxLives', 'SurvivalStartWave'],
      weapon: WEAPON_KEYS, spawners: SPAWNER_KEYS, holsters: HOLSTER_KEYS,
    },
  },
  {
    type: 'TeamDeathMatch',
    name: 'Team Deathmatch',
    sections: {
      game: gameKeys({ permadeath: 'TeamPermadeath', spawnZones: true }),
      objectives: ['ScoreObjective'],
      weapon: WEAPON_KEYS, spawners: SPAWNER_KEYS, holsters: HOLSTER_KEYS,
    },
  },
  {
    type: 'CaptureTheFlag',
    name: 'Capture The Flag',
    sections: {
      game: gameKeys({ permadeath: 'TeamPermadeath', spawnZones: true }),
      objectives: ['FlagObjective', 'FlagRespawn', 'ShowDistanceToObjective'],
      weapon: WEAPON_KEYS, spawners: SPAWNER_KEYS, holsters: HOLSTER_KEYS,
    },
  },
  {
    type: 'Domination',
    name: 'Domination',
    sections: {
      game: gameKeys({ permadeath: 'TeamPermadeath', spawnZones: true }),
      objectives: ['DominationObjective', 'ShowDistanceToObjective'],
      weapon: WEAPON_KEYS, spawners: SPAWNER_KEYS, holsters: HOLSTER_KEYS,
    },
  },
];

export function modeByType(type) {
  return MODES.find((m) => m.type === type) || null;
}

/** The keys a mode accepts, in screen order. */
export function keysFor(type) {
  const mode = modeByType(type);
  if (!mode) return [];
  return SECTIONS.flatMap((s) => mode.sections[s.id] || []);
}

/** Everything the editor needs to draw one field, in screen order. */
export function fieldsFor(type) {
  const mode = modeByType(type);
  if (!mode) return [];
  return SECTIONS.flatMap((s) =>
    (mode.sections[s.id] || []).map((key) => describeField(mode, key, s.id))
  );
}

function describeField(mode, key, section) {
  const field = { key, section, ...KEYS[key], dict: DICT_FOR_KIND[KEYS[key].kind] };
  field.confirmed = KEYS[key].confirmed === true;
  // A mode's own fallback beats the shared one, and only where it has one.
  if (mode.fallbacks && key in mode.fallbacks) field.fallback = mode.fallbacks[key];
  if (mode.limits && key in mode.limits) Object.assign(field, mode.limits[key]);
  return field;
}

/**
 * The mode's sections with their fields, for one particular rule set: sections
 * and rows whose `when` says they do not apply are marked rather than dropped.
 *
 * Dropping them would lose data. A per-weapon respawn time the user set before
 * turning the parent toggle back off is still in the file and still exported,
 * so hiding the row would leave a value in the map with nothing in the editor
 * that could see or clear it. `active: false` lets the panel show those rows
 * dimmed and say they are not in effect, and skip the rest entirely.
 */
export function layoutFor(ruleSet) {
  const mode = modeByType(ruleSet.type);
  if (!mode) return [];
  return SECTIONS.map((s) => {
    const active = s.when ? !!s.when(ruleSet) : true;
    const fields = (mode.sections[s.id] || []).map((key) => {
      const f = describeField(mode, key, s.id);
      f.active = active && (f.when ? !!f.when(ruleSet) : true);
      f.set = ruleSet[f.dict]?.[key] !== undefined;
      return f;
    });
    return { id: s.id, name: s.name, active, fields };
  }).filter((s) => s.active || s.fields.some((f) => f.set));
}

// ---------------------------------------------------------------------------
// Reading values
// ---------------------------------------------------------------------------

/**
 * What this rule set will actually play at for one setting: the value it has
 * set, or the game's own default if it has none. This is what conditions read,
 * so a child row shows up under a parent still sitting at its default.
 */
export function effectiveValue(ruleSet, key) {
  const f = KEYS[key];
  if (!f) return undefined;
  const v = ruleSet?.[DICT_FOR_KIND[f.kind]]?.[key];
  return v === undefined ? f.fallback : v;
}

/** The effective value of a flags key, expanded to a plain list of members. */
export function flagsOf(ruleSet, key) {
  return parseFlags(effectiveValue(ruleSet, key), KEYS[key]?.options);
}

/** How a fallback reads in the editor, for the tag beside each control. */
export function describeFallback(field) {
  if (field.fallback === undefined) return null;
  if (field.kind === BOOL) return field.fallback ? 'on' : 'off';
  if (field.kind === FLAGS) {
    if (field.fallback === FLAG_ALL) return 'all';
    const list = parseFlags(field.fallback, field.options);
    return list.map(optionLabel).join(' + ') || 'none';
  }
  if (field.duration) return formatDuration(field.fallback);
  return `${field.fallback}${field.unit ?? ''}`;
}

/** Whether a value sits outside the stepper's range. Never enforced on load. */
export function outOfRange(field, value) {
  if (field.kind !== INT || typeof value !== 'number') return false;
  return value < field.min || value > field.max;
}

// ---------------------------------------------------------------------------
// Game duration
// ---------------------------------------------------------------------------
// One integer of seconds in the file, two steppers on the screen. The seconds
// stepper stops at 59 and does not roll over into minutes, so 90 seconds is
// entered as 1m 30s, and the ten-second floor applies to the total rather than
// to either field.

export const DURATION_LIMITS = { maxMinutes: 10000, maxSeconds: 59, minTotal: 10 };

export function splitDuration(total) {
  const t = Math.max(0, Math.round(total || 0));
  return { minutes: Math.floor(t / 60), seconds: t % 60 };
}

export function joinDuration(minutes, seconds) {
  const m = clampNumber(minutes, 0, DURATION_LIMITS.maxMinutes);
  const s = clampNumber(seconds, 0, DURATION_LIMITS.maxSeconds);
  return Math.max(DURATION_LIMITS.minTotal, m * 60 + s);
}

export function formatDuration(total) {
  const { minutes, seconds } = splitDuration(total);
  return `${minutes}m ${seconds}s`;
}

// ---------------------------------------------------------------------------
// Writing values
// ---------------------------------------------------------------------------

/**
 * The five modes, all default, exactly as the game writes them from an
 * untouched rules screen.
 *
 * This is evidence about the format, not the editor's starting point: a map
 * made here starts with no rule sets and gains one per mode as its objectives
 * are placed. See `newMap` in format.js.
 */
export function defaultRuleSets() {
  return MODES.map((m) => emptyRuleSet(m.type, m.name));
}

function emptyRuleSet(type, name) {
  return { name, type, intValues: {}, boolValues: {}, enumValues: {}, flagsValues: {} };
}

/**
 * A new rule set for a mode. Names need not be unique — the game's own list
 * allows two Domination sets that differ only by name — but starting two of
 * them identically named is unhelpful, so a repeat gets a number.
 *
 * There is no id field: the map file has none, and adding one would put a key
 * in the export that the game never wrote. A rule set is identified by its
 * position in the list, which is why order is preserved on save.
 */
export function newRuleSet(type, existing = []) {
  const mode = modeByType(type);
  return emptyRuleSet(type, uniqueName(mode ? mode.name : type, existing));
}

export function duplicateRuleSet(ruleSet, existing = []) {
  return {
    name: uniqueName(ruleSet.name, existing),
    type: ruleSet.type,
    intValues: { ...ruleSet.intValues },
    boolValues: { ...ruleSet.boolValues },
    enumValues: { ...ruleSet.enumValues },
    flagsValues: { ...ruleSet.flagsValues },
  };
}

/**
 * A free name near the one asked for. A trailing number is treated as the
 * counter it usually is, so duplicating "Domination 2" gives "Domination 3"
 * rather than "Domination 2 2".
 */
function uniqueName(base, existing) {
  const taken = new Set(existing.map((r) => r.name));
  if (!taken.has(base)) return base;
  const stem = withoutCounter(base);
  for (let n = 2; ; n++) if (!taken.has(`${stem} ${n}`)) return `${stem} ${n}`;
}

/**
 * `name` with a trailing " 12" taken off. What `/\s+\d+$/` says, walked by hand
 * instead: that pattern backtracks quadratically on a long run of spaces, and a
 * rule set's name comes out of whatever file was opened.
 */
function withoutCounter(name) {
  let i = name.length;
  while (i > 0 && name[i - 1] >= '0' && name[i - 1] <= '9') i--;
  if (i === name.length) return name;
  let j = i;
  while (j > 0 && /\s/.test(name[j - 1])) j--;
  return j < i ? name.slice(0, j) : name;
}

/** Back to every setting at the game's default, which is four empty dictionaries. */
export function resetRuleSet(ruleSet) {
  for (const dict of Object.values(DICT_FOR_KIND)) ruleSet[dict] = {};
  return ruleSet;
}

/**
 * Swap a rule set's base mode. Settings both modes share keep their values;
 * settings only the old mode had are dropped, since the new mode would neither
 * show nor use them.
 *
 * Keys neither mode declares are left alone rather than dropped — those are a
 * future game update's, not ours to throw away.
 */
export function changeBaseMode(ruleSet, type) {
  const before = new Set(keysFor(ruleSet.type));
  const after = new Set(keysFor(type));
  for (const dict of Object.values(DICT_FOR_KIND)) {
    for (const key of Object.keys(ruleSet[dict] || {})) {
      if (before.has(key) && !after.has(key)) delete ruleSet[dict][key];
    }
  }
  ruleSet.type = type;
  return ruleSet;
}

/**
 * Keys present in a rule set that this module does not know about — a setting
 * added by a game update, or a mode we have no reference for. The editor lists
 * them read-only rather than dropping them, so a round trip stays lossless.
 */
export function unknownKeys(ruleSet) {
  const known = new Set(keysFor(ruleSet.type));
  const out = [];
  for (const [kind, dict] of Object.entries(DICT_FOR_KIND)) {
    for (const key of Object.keys(ruleSet[dict] || {})) {
      if (!known.has(key)) out.push({ key, kind, dict, value: ruleSet[dict][key] });
    }
  }
  return out;
}

/**
 * Set or clear one setting. `undefined` (an emptied field) deletes the key so
 * the game falls back to its own default, which is the whole reason the
 * dictionaries are sparse.
 *
 * An empty string clears every kind but one. For a flags field it is the value
 * "nothing ticked" -- a holster that holds nothing -- and deleting it would put
 * the holster back to its default of everything.
 */
export function setValue(ruleSet, key, kind, value) {
  const dict = DICT_FOR_KIND[kind];
  if (!dict) throw new Error(`Unknown rule value kind: ${kind}`);
  if (value === undefined || value === null || (value === '' && kind !== FLAGS)) delete ruleSet[dict][key];
  else ruleSet[dict][key] = value;
  return ruleSet;
}

/** Round and clamp a typed number to the stepper's range before writing it. */
export function clampInt(field, value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return undefined;
  return clampNumber(n, field.min ?? -Infinity, field.max ?? Infinity);
}

function clampNumber(n, lo, hi) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return lo === -Infinity ? 0 : lo;
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Flags are a semicolon-joined set, as in "Spawners;Holsters". `options` is
 * optional and only matters for expanding the display-only `All`.
 */
export function parseFlags(value, options = null) {
  // `""` is how the game writes nothing ticked; `"None"` is how this editor
  // used to, and still reads as nothing.
  const parts = String(value ?? '').split(';').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 1 && parts[0] === FLAG_NONE) return [];
  if (parts.length === 1 && parts[0] === FLAG_ALL) return options ? [...options] : [];
  return parts;
}

/**
 * The inverse. A full selection is spelled out rather than collapsed to `All`,
 * because that is what the game itself wrote for two of two: `Spawners;Holsters`.
 *
 * Nothing ticked is an empty string. This used to write `"None"`, which was a
 * guess; the library settled it: game-written maps carry `""` for an emptied
 * holster 78 times and `"None"` never. `setValue` keeps the empty string for a
 * flags field, since for one of these it is a value rather than a cleared box.
 */
export function joinFlags(list, field = null) {
  let chosen = [...new Set(list.filter(Boolean))];
  if (field?.options) {
    const order = field.options;
    chosen = order.filter((o) => chosen.includes(o)).concat(chosen.filter((c) => !order.includes(c)));
  }
  return chosen.join(';');
}

/** How many settings a rule set overrides, for the panel's summary line. */
export function overrideCount(ruleSet) {
  return Object.values(DICT_FOR_KIND).reduce(
    (n, dict) => n + Object.keys(ruleSet[dict] || {}).length,
    0
  );
}

// ---------------------------------------------------------------------------
// Which modes a map can actually play
// ---------------------------------------------------------------------------
// A mode needs its objectives on the map before the game will let it be picked.
// The editor checks the same thing, but only warns: a map mid-build is allowed
// to hold a rule set whose objectives have not been placed yet, and deleting
// the set out from under the user because they moved a flag would be worse than
// saying so.

// The labels name the teams by colour, matching the library. `Team1` and
// `Team2` are what the file says and never change; blue and orange are what the
// game shows and what anyone building a map is actually looking at.
//
// These are what Spatial Ops 1.7 asks of a map: both spawn zones in the team
// modes, both flags in Capture The Flag, any one of the three zones in
// Domination, and **nothing at all** in Co-op Survival or Free For All. Survival used to ask for an enemy spawner
// here; the game never did, and in 1.7 a scenario can bring the waves in at
// random points or around labels with no spawner on the map. Without one the
// game's own waves have nowhere to come from, which is MODE_ADVICE's job to
// say, not this table's.
export const MODE_REQUIREMENTS = {
  FreeForAll: [],
  Survival: [],
  TeamDeathMatch: [
    { label: 'a blue team spawn zone', types: ['PlayerSpawnZoneTeam1'] },
    { label: 'an orange team spawn zone', types: ['PlayerSpawnZoneTeam2'] },
  ],
  CaptureTheFlag: [
    { label: 'a blue team spawn zone', types: ['PlayerSpawnZoneTeam1'] },
    { label: 'an orange team spawn zone', types: ['PlayerSpawnZoneTeam2'] },
    { label: 'a blue team flag', types: ['CaptureFlagSpawnTeam1'] },
    { label: 'an orange team flag', types: ['CaptureFlagSpawnTeam2'] },
  ],
  Domination: [
    { label: 'a blue team spawn zone', types: ['PlayerSpawnZoneTeam1'] },
    { label: 'an orange team spawn zone', types: ['PlayerSpawnZoneTeam2'] },
    { label: 'a capture zone', types: ['DominationZoneA', 'DominationZoneB', 'DominationZoneC'] },
  ],
};

/**
 * What a mode probably wants without needing it: said, never enforced.
 */
export const MODE_ADVICE = {
  Survival: [{
    types: ['EnemySpawnPoint'],
    text: 'No enemy spawner yet. The game offers Co-op Survival anyway, but its own waves come out of '
      + 'the spawners, so without one only a scenario that spawns bots at random points or around '
      + 'labels has any enemies to send.',
  }],
};

/** The advice that applies to a mode on a map holding `present` types. */
export function modeAdvice(type, present) {
  const have = present instanceof Set ? present : new Set(present || []);
  return (MODE_ADVICE[type] || []).filter((a) => !a.types.some((t) => have.has(t))).map((a) => a.text);
}

/**
 * What a mode still needs before the game would offer it. `present` is any set
 * of the object types on the map.
 */
export function missingRequirements(type, present) {
  const need = MODE_REQUIREMENTS[type];
  if (!need) return [];
  const have = present instanceof Set ? present : new Set(present || []);
  return need.filter((r) => !r.types.some((t) => have.has(t))).map((r) => r.label);
}

// ---------------------------------------------------------------------------
// The tags the library sorts a map by
// ---------------------------------------------------------------------------
// mod.io's "Map files" tag group is the game's mode list under another name,
// and the in-headset browser lists a map under the modes it is tagged for. A
// map published without them is in none of those lists — uploaded, visible on
// the website, and unreachable from a headset, which is exactly what an
// untagged upload looks like from the couch. The strings are mod.io's own and
// have to match character for character, or the submission is rejected whole.
//
// What the game tags is what it would let someone *pick*: a mode the map holds
// a rule set for, whose objectives are actually placed. Free For All needs
// neither — any map plays that way — and Survival, going by every tagged map
// in the library, rides on the rule set alone without its enemy spawner.
export const MODE_TAGS = {
  FreeForAll: 'Free For All',
  Survival: 'Survival',
  TeamDeathMatch: 'Team Death Match',
  CaptureTheFlag: 'Capture The Flag',
  Domination: 'Domination',
};

/** The mode tags a map earns. `present` is any set of its object types. */
export function modeTagsFor(ruleSets, present) {
  const types = new Set((ruleSets || []).map((r) => r.type));
  return Object.entries(MODE_TAGS)
    .filter(([type]) => type === 'FreeForAll' || types.has(type))
    .filter(([type]) => type === 'Survival' || !missingRequirements(type, present).length)
    .map(([, tag]) => tag);
}

// ---------------------------------------------------------------------------
// What an earlier OpsForge wrote that the game does not read
// ---------------------------------------------------------------------------
// The library read of 2026-10-08 found four things this editor used to write
// that no game-written map has ever carried, and that the game therefore
// almost certainly ignores -- a lives count that is never applied, a holster
// that matches nothing:
//
//   - the lives counts under their asset names, IndividualMaxLivesSurvival and
//     MaxLivesSurvival, where the game reads PlayerMaxLives and TeamMaxLives;
//   - the life modes `Team` and `UnlimitedLives`, where it writes `TeamLives`
//     and `Unlimited`, and `Individual`, whose spelling nobody knows -- it is
//     the default, so the fix is to take the key out;
//   - `None` for a holster with nothing in it, where it writes "";
//   - a weapon spelled the way a map object spells it (`Sniper`, `Healthpack`)
//     in a holster or Allowed Weapons, which take the rule spelling.
//
// Maps carrying these are in the library today. Each is found and described
// here, and none is changed until the person says so: opening a map is not
// the moment to rewrite it behind their back.

const RENAMED_RULE_KEYS = { IndividualMaxLivesSurvival: 'PlayerMaxLives', MaxLivesSurvival: 'TeamMaxLives' };
const RENAMED_LIFE_MODES = { Team: 'TeamLives', UnlimitedLives: 'Unlimited', Individual: undefined, PlayerLives: undefined };
// What an OpsForge before 2026-11-27 offered for one team's permadeath.
const RENAMED_PERMADEATH = { BlueTeam: 'Team1', OrangeTeam: 'Team2' };
const WEAPON_FLAG_KEYS = [...HOLSTER_KEYS, 'AllowedWeapons'];

/**
 * Every value in `ruleSets` the game is known not to read, with what it reads
 * instead: `[{ index, name, dict, key, from, to, toKey?, why }]`. `to` of
 * `undefined` means the key comes out; `toKey` means it is renamed.
 */
export function ruleRepairs(ruleSets) {
  const out = [];
  (ruleSets || []).forEach((rs, index) => {
    const at = { index, name: rs.name };
    for (const [old, now] of Object.entries(RENAMED_RULE_KEYS)) {
      const v = rs.intValues?.[old];
      if (v === undefined) continue;
      out.push({ ...at, dict: 'intValues', key: old, from: v, toKey: now, to: v, why: `the game reads this as ${now}` });
    }
    const life = rs.enumValues?.LifeMode;
    if (typeof life === 'string' && Object.hasOwn(RENAMED_LIFE_MODES, life)) {
      const to = RENAMED_LIFE_MODES[life];
      out.push({
        ...at, dict: 'enumValues', key: 'LifeMode', from: life, to,
        why: to ? `the game writes "${to}"` : 'Individual is the default, so the game writes nothing for it',
      });
    }
    const team = rs.enumValues?.TeamPermadeath;
    if (typeof team === 'string' && Object.hasOwn(RENAMED_PERMADEATH, team)) {
      const to = RENAMED_PERMADEATH[team];
      out.push({
        ...at, dict: 'enumValues', key: 'TeamPermadeath', from: team, to,
        why: 'the game spells it "' + to + '" and cannot read "' + team + '"',
      });
    }
    for (const key of WEAPON_FLAG_KEYS) {
      const v = rs.flagsValues?.[key];
      if (typeof v !== 'string') continue;
      let to;
      let why;
      if (v.trim() === FLAG_NONE) {
        to = '';
        why = 'the game writes nothing ticked as an empty value';
      } else {
        const parts = v.split(';').map((p) => p.trim()).filter(Boolean);
        const spelled = parts.map((p) => RULE_WEAPON[p] ?? p);
        if (spelled.some((p, i) => p !== parts[i])) {
          to = joinFlags(spelled, KEYS[key]);
          why = 'a rule names a weapon the rules screen\'s way, and matches nothing spelled the map object\'s way';
        }
      }
      if (to !== undefined && to !== v) out.push({ ...at, dict: 'flagsValues', key, from: v, to, why });
    }
  });
  return out;
}

/**
 * Apply what `ruleRepairs` found, in place. A repair whose value has changed
 * since it was found is skipped rather than applied to something it was not
 * about.
 */
export function applyRuleRepairs(ruleSets, repairs) {
  let n = 0;
  for (const r of repairs) {
    const d = ruleSets?.[r.index]?.[r.dict];
    if (!d || d[r.key] !== r.from) continue;
    if (r.toKey) {
      delete d[r.key];
      if (d[r.toKey] === undefined) d[r.toKey] = r.to;
    } else if (r.to === undefined) {
      delete d[r.key];
    } else {
      d[r.key] = r.to;
    }
    n++;
  }
  return n;
}

/** One repair, the way the dialog lists it. */
export function describeRuleRepair(r) {
  const show = (v) => (v === '' ? 'nothing' : JSON.stringify(v));
  const label = KEYS[r.toKey || r.key]?.label || r.key;
  if (r.toKey) return `${r.name}: ${label} is stored as ${r.key} — ${r.why}.`;
  if (r.to === undefined) return `${r.name}: ${label} ${show(r.from)} — ${r.why}.`;
  return `${r.name}: ${label} ${show(r.from)} → ${show(r.to)} — ${r.why}.`;
}
