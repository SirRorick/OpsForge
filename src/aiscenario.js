// ---------------------------------------------------------------------------
// aiscenario.js — what a model may know and do about scenarios and themes
// ---------------------------------------------------------------------------
// ai.js is the map; this is the rest of what OpsForge edits. Two guides, both
// written out from the same data the studio's forms and the check are built
// from (scenarioschema, scenariowords, themeschema, themewords), so a model is
// told exactly what the editor offers and nothing the check would refuse; and
// the tools that read, check and change the scenario open in the studio.
//
// The tools run on a `studio`, which app.js hands in from the scenario
// workspace (or the file MCP server keeps in memory):
//
//   current()                 -> { text, fileName, modId } | null
//   open(text, { fileName, replace })   open it in the studio, or replace the open one
//   mapObjects()              -> [{ type, props }] of the map that is open
//   manager()                 -> 22015 | 21842, the Manager build it is checked for
//                                (22015 also stands for 1.7.22058, which reads the same files)
//
// With no studio (the link with no tab), the guides and the checks still work;
// what changes a scenario says it needs the editor.
//
// Headless: no DOM, no three.js. Top-level names start `aisc` / `AISC_`.
// ---------------------------------------------------------------------------

import {
  SCN_MODES, SCN_MODE_IDS, SCN_RULES, SCN_STATS, SCN_HOLSTER_SLOTS, SCN_SCOPE_COUNTS,
  SCN_SCOPE_PARAMS, SCN_OPERATIONS, SCN_ARENA_BOTS, SCN_BOT_COST, SCN_WAVE_TYPES,
  SCN_BEHAVIOURS, SCN_WAVE_COUNTS, SCN_WAVE_PARAMS, SCN_WAVE_TYPE_KEYS, SCN_STANDINGS, SCN_WIN_CONDITIONS,
  SCN_WEAPON_SETTINGS, SCN_WEAPON_NORMAL, SCN_BOT_GROUPS, SCN_BOT_PARAMS, SCN_EVENTS, SCN_CONDITIONS, SCN_COMPARES,
  SCN_ACTIONS, SCN_MANAGERS, SCN_MANAGER_LATEST, SCN_NEW_TOP_KEYS, SCN_PLAY_STATES,
} from './scenarioschema.js';
import { validateScenario, scenarioSummary } from './scenariocheck.js';
import { checkScenario } from './scenario.js';
import {
  SW_MODE_TEXT, SW_WEAPON, SW_BOT, SW_HOLSTER, SW_STAT, SW_WEAPON_SETTING, SW_WEAPON_NOTE, SW_BOT_PARAM, SW_RULE,
  SW_WAVE_TYPE, SW_WAVE_KEY, SW_GROUP_KEY, SW_STANDING, SW_EVENT, SW_CONDITION, SW_ACTION, swParam, SW_RECIPES,
} from './scenariowords.js';
import {
  TH_VERSION, TH_MAX_BYTES, TH_LIMITS, TH_SECTIONS, TH_EFFECTS, TH_LAYER_KEYS, TH_SPRITE_KEYS, TH_BUILTIN_SHAPES,
  TH_PRIMITIVES, TH_PART_RANGES, TH_SURFACE_KEYS, TH_GUN_PARTS, TH_GEAR_PARTS, TH_FINISHES, TH_PART_KEYS, TH_GUN_KEYS,
  TH_GEAR_KEYS, TH_HOLOGRAM_KEYS, TH_GUN_PART_NOTES, TH_PATTERN_TILE, TH_PAINT_BLOCKS, TH_RELIEF_BLOCKS, TH_BLOCK_AS,
  TH_TEMPLATES, TH_TEMPLATE_GROUPS, TH_EFFECT_TIPS, TH_ORIENTS, TH_BLENDS, TH_FLOOR_WEIGHT,
} from './themeschema.js';
import { checkTheme, thParseJson } from './themecheck.js';
import { TW_KEY, TW_SPRITE_KEY, TW_VARIANT } from './themewords.js';
import { THEME_STARTERS } from './themestarters.js';

export const AISC_SCENARIO_GUIDE_URL = 'https://manager.spatialops.com/help/scenario-guide/1.7/scenario-authoring-guide.md';
export const AISC_THEME_GUIDE_URL = 'https://manager.spatialops.com/help/scenario-guide/1.7/theme-authoring-guide.md';

const aiscIsObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const aiscJson = (v) => JSON.stringify(v);
const aiscList = (a) => a.join(', ');

// -- examples ---------------------------------------------------------------------
// Moved here from scenarioui.js so the link, which carries no DOM, can hand them
// to a model. Each passes the check with no errors (a test holds that).
// The first four follow the Manager's scenario authoring guide's own examples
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

// -- the scenario guide ---------------------------------------------------------------

function aiscRuleLine(r) {
  const w = SW_RULE[r.id] || {};
  const modes = r.modes.length === SCN_MODE_IDS.length ? 'Every mode' : `Only ${r.modes.join(', ')}`;
  let range = '';
  if (r.type === 'int') range = `Whole number ${r.min}–${r.max}${r.unit ? ` ${r.unit}` : ''}, default ${r.def}`;
  else if (r.type === 'bool') range = `true/false, default ${r.def}`;
  else if (r.type === 'enum') range = `One of ${r.options.map(aiscJson).join(' | ')}, default ${aiscJson(r.def)}`;
  else if (r.type === 'flags') range = `A list of any of ${r.options.map(aiscJson).join(', ')}; default ${aiscJson(r.def)}`;
  const per = r.per ? Object.entries(r.per).map(([m, o]) => ` In ${m}: ${Object.entries(o).map(([k, v]) => `${k === 'def' ? 'default' : k} ${v}`).join(', ')}.`).join('') : '';
  const opts = w.options ? ` Values: ${Object.entries(w.options).map(([k, v]) => `${k} = ${v}`).join('; ')}.` : '';
  const help = w.help ? ` ${w.help}` : '';
  return `- \`${r.id}\` — ${w.label || r.id}${w.lobby ? ` (lobby: ${w.lobby})` : ''}. ${modes}. ${range}.${per}${opts}${help}`;
}

const AISC_SCENARIO_OVERVIEW = () => `# Writing a Spatial Ops 1.7 scenario

A scenario is one JSON file the Spatial Ops Manager loads for a session: rules
and their locks, team, player and role health, damage and loadouts, weapon and
bot strength, scoring, rounds, Survival waves, how the match ends, "when this
happens, do that" events, and the looks (themes) players wear. Nothing in it
goes into the map file.

The Manager's own reference is the scenario authoring guide:
${AISC_SCENARIO_GUIDE_URL}
This guide is OpsForge's, written from the same tables the OpsForge check and
studio use. Where the two ever differ, the Manager's guide is right.

## How to work
1. Read the parts of this guide you need (\`get_scenario_guide\` with a topic).
2. Write the whole file, then \`set_scenario\` to open it in the person's studio,
   or \`check_scenario\` to check it without opening it.
3. Fix errors in the order they come back: the first is the one the Manager
   would refuse the file for. Each error has a \`path\` into the JSON. Warnings
   are what the Manager accepts but would change or ignore; fix them unless
   the person meant it.
4. Make further changes with \`edit_scenario\` (set, remove or append at a
   path), which keeps everything else as it is. Every change is checked again.
5. Keep values typed exactly: whole numbers where it says whole number, true
   and false (not "true"), words in quotes. Names are case-sensitive:
   \`TeamDeathMatch\`, \`GameStart\`, \`showMessage\`, \`SMG\`.

## The file
\`\`\`
{
  "version": 1,                       required, always 1
  "id": "short-id",                   letters, digits, - and _; the Manager's key for it
  "name": "Shown in the Manager",     free text
  "author": "", "description": "",    free text
  "title": "Shown in the lobby",      1 to 32 characters; leave it out to show the mode's name
  "modes": { "<ModeId>": { section } }, the modes it is made for, each a section (below)
  "weapons": [ { "modes": [...], "settings": { "<Weapon>": { ... } } } ],
  "bots":    [ { "modes": [...], "settings": { "all" | "team1" | "team2": { ... } } } ],
  "mapObjects": [ { "label": "...", "sound": true } ],   damage boxes' warning sound
  "counters": { "<name>": { ... } },  tallies the events count with
  "triggers": [ { "onEvent": ..., "conditions": [...], "actions": [...] } ],
  "themes": { "<theme name>": { theme } },  looks; see get_theme_guide
  "theme": "<theme name>",            the look everyone wears unless something closer applies
  "skinThemes": [ { "skin": <mod id or name>, "theme": "<theme name>" } ]
}
\`\`\`
No other top-level key is accepted. Every part is optional except \`version\`;
a scenario with no \`modes\` runs in every mode and changes only what its
other parts say. \`"modes": null\` is refused; leave the key out instead.

## Modes
${SCN_MODES.map((m) => `- \`${m.id}\` — ${m.name} (${m.teams ? 'two teams, 1 Blue and 2 Orange' : m.id === 'Survival' ? 'players together on team 1 against bots' : 'no teams'}). ${SW_MODE_TEXT[m.id]}`).join('\n')}

A map plays a mode only when it holds that mode's objectives (spawn zones for
the team modes, flags for Capture The Flag, capture zones for Domination, an
enemy spawner for Survival). \`check_scenario\` in the editor says which modes
the open map can play, and whether every label the scenario needs is on it.

## A mode section
\`\`\`
"TeamDeathMatch": {
  "rules":   { "<RuleId>": value },    set only what changes; an unset rule is the game's default
  "locked":  [ "<RuleId>" ],           rules the host cannot change in the lobby; each must be set in rules
  "scopes":  [ ... ],                  team, player-slot and role (scenarioTag) stats and loadouts
  "waves":   { ... },                  Survival only
  "scoring": { ... },
  "rounds":  { ... },                  the three team modes only
  "overrideMatchEnd": true,            only the scenario's events end the match
  "winConditions": { ... },            who wins when the match ends (not Free For All)
  "fallbackToModeWinner": true         if no win condition decides it, the mode's own winner
}
\`\`\`
\`{}\` is a section that changes nothing but makes the scenario for that mode.

## Manager builds
The check defaults to the newest, \`manager: ${SCN_MANAGER_LATEST}\`. ${Object.entries(SCN_MANAGERS).map(([k, v]) => `${k}: ${v.label}`).join('; ')}.
1.7.22058 reads exactly the files 1.7.22015 reads, so both are \`manager: ${SCN_MANAGER_LATEST}\`.
1.7.21842 refuses ${SCN_NEW_TOP_KEYS.map(aiscJson).join(', ')} at the top, \`theme\` on a scope,
\`during\` on a trigger, and the events and actions marked "1.7.22015" below.
Pass \`manager: 21842\` to check_scenario when the person runs that build.
`;

const AISC_SCENARIO_RULES = () => `# Rules (a section's "rules")

Set only what the scenario changes. The game writes an unset rule as its own
default, so leave a rule out rather than writing its default. A rule listed in
\`locked\` is fixed for the host; anything else they may change back in the lobby.

${SCN_RULES.filter((r) => !/^WeaponRespawnTime[A-Z]/.test(r.id)).map(aiscRuleLine).join('\n')}
- \`WeaponRespawnTime<Weapon>\` for ${['Handgun', 'SMG', 'Shotgun', 'Sniper', 'Grenade', 'Healthpack', 'Riotshield', 'RPG', 'Flashbang'].join(', ')} — each weapon's own respawn time, whole number 0–10000 s, default 5. Used only when \`EnableWeaponRespawnTimePerWeaponType\` is true; then \`WeaponRespawnTime\` is not.

## Spellings
Rules spell weapons as the lobby does: ${['Revolver', 'TommyGun', 'SniperRifle', 'HealthKit', 'RiotShield'].map(aiscJson).join(', ')}
(in \`AllowedWeapons\` and the \`HolsterWeapons*\` rules). Scopes' holsters,
weapon blocks and events spell them as map objects do: ${['Handgun', 'SMG', 'Sniper', 'Healthpack', 'RiotShield'].map(aiscJson).join(', ')}.
The per-weapon respawn rules use their own spellings, as listed above (\`Riotshield\` with a small s).

## What makes a rule do nothing
The studio files these away as "doing nothing right now"; avoid writing them:
- \`PlayerRespawnTime\` when everyone has one life (\`Permadeath\` or \`TeamPermadeath\` "Everyone", or \`LifeMode\` "Permadeath").
- \`ScoreObjective\`, \`FlagObjective\`, \`DominationObjective\` when \`overrideMatchEnd\` is true: only events end the match then.
- \`EnableAllowedWeapons\`, \`AllowedWeapons\` and \`SingleWeaponPerSpawner\` when \`WeaponSource\` has no "Spawners".
- the six \`HolsterWeapons*\` rules when \`WeaponSource\` has no "Holsters".
- \`PlayerMaxLives\` unless \`LifeMode\` is "IndividualLives"; \`TeamMaxLives\` unless it is "TeamLives".
- the weapon respawn and despawn times refill the holsters as well as the spawners, so they always count.
- With \`overrideMatchEnd\` the clock still runs; something has to end the match (an event's \`endMatch\`, often on \`MatchTimeChanged\` with \`timeRemaining\` <= 0).
`;

function aiscStatLines() {
  return Object.entries(SCN_STATS).map(([k, s]) => `  - \`${k}\` — ${SW_STAT[k]?.label}: ${s.type === 'bool' ? 'true/false' : 'a number above 0'}, normally ${s.def}. ${SW_STAT[k]?.help || ''}`).join('\n');
}

const AISC_SCENARIO_PLAYERS = () => `# Teams, player slots and roles (a section's "scopes")

\`scopes\` is a list. Each entry is for one team, one player slot, or one role:
\`\`\`
{ "scopeType": "team", "id": 1, ... }               id 1 (Blue) or 2 (Orange)
{ "scopeType": "player", "id": 3, ... }             a player slot, 1 to 16
{ "scopeType": "scenarioTag", "id": "medic", "label": "Medic", ... }
\`\`\`
One entry per team, slot or tag; put everything for it in that one entry.

- \`stats\`:
${aiscStatLines()}
- \`holsters\`: what they start with, by slot. A loadout needs \`WeaponSource\` to include "Holsters" in that section's rules, or it never appears.
${Object.entries(SCN_HOLSTER_SLOTS).map(([s, ws]) => `  - \`${s}\` (${SW_HOLSTER[s]}): ${ws.map(aiscJson).join(', ')}, or "None" to leave it empty`).join('\n')}
  A weapon not normally allowed in a slot is swapped at match time for the slot's first allowed one.
- \`name\`: renames a team or a player slot, 1 to 32 characters. \`applyNameAtMatchStart\` (player entries with a name): rename when the match starts.
- \`theme\`: the look they wear, a theme's name in \`themes\` (1.7.22015).
- Role (scenarioTag) entries only: \`label\` (what the Manager shows, 1 to 32 characters), \`required\` (the host must give someone the role), \`maxPlayers\` (at least 1), \`team\` (1 or 2, the team modes only). A role's id is letters, digits, _ and -, and not a slot word like player3. Whoever runs the session hands roles out in the Manager.
- Player entries take \`label\`, \`required\` and \`team\` too, but never \`maxPlayers\` (a slot is one player).
- Team entries only: \`scaler\`, a list of rules that grow the team's stats with the numbers in the match:
  \`{ "count": ${SCN_SCOPE_COUNTS.map(aiscJson).join(' | ')}, "parameter": ${SCN_SCOPE_PARAMS.map(aiscJson).join(' | ')}, "operation": ${SCN_OPERATIONS.map(aiscJson).join(' | ')}, "value": n }\`
  or \`"range": [low, high]\` instead of value, with optional \`min\`/\`max\` bounds. Each count is "for every player after the first": allPlayers in the match, sameTeam on this team, opposingTeam on the other (refused in Survival). A multiplicative step must be above 0; a negative additive one needs \`min\`. One rule per count and parameter.

Where several apply, the closest wins: a player's slot, then their role, then their team.
`;

function aiscWeaponLines() {
  return Object.entries(SCN_WEAPON_SETTINGS).map(([w, keys]) => {
    const normal = SCN_WEAPON_NORMAL[w] || {};
    const parts = Object.entries(keys).map(([k, s]) => {
      const note = SW_WEAPON_NOTE[`${w}.${k}`];
      const range = s.type === 'bool' ? 'true/false' : `${s.type === 'int' ? 'whole number ' : ''}${s.min}–${s.max}`;
      return `\`${k}\` (${SW_WEAPON_SETTING[k]?.label}: ${range}${normal[k] !== undefined ? `, normally ${normal[k]}` : ''}${note ? `; ${note}` : ''})`;
    });
    return `- \`${w}\` — ${SW_WEAPON[w] || w}: ${parts.join(', ')}`;
  }).join('\n');
}

const AISC_SCENARIO_WEAPONS = () => `# Weapons, bots and the map's damage boxes

## "weapons" (top level)
A list of blocks, each for some of the scenario's modes:
\`{ "modes": ["TeamDeathMatch"], "settings": { "SMG": { "damagePerHit": 14 } } }\`
A mode may be in only one block, and every mode named must also be in \`modes\`.
${aiscWeaponLines()}

## "bots" (top level)
The same shape, for lobby and wave bots: \`{ "modes": [...], "settings": { "all": { "accuracyMultiplier": 0.8 } } }\`.
Groups: ${SCN_BOT_GROUPS.map(aiscJson).join(', ')} (team1 and team2 are refused in a block that holds FreeForAll).
Each parameter is a multiplier from 0.1 to 10:
${SCN_BOT_PARAMS.map((k) => `- \`${k}\` — ${SW_BOT_PARAM[k].label}: ${SW_BOT_PARAM[k].help}`).join('\n')}

## "mapObjects" (top level, 1.7.22015)
Whether damage boxes play their warning sound: \`[{ "label": "lava", "sound": false }]\`.
An entry with no label sets every damage box; only one entry may leave it out,
and a label may be in only one entry. Labels are set on map objects in the
editor's inspector and match exactly, capitals included.

## Bot kinds
${SCN_ARENA_BOTS.map((b) => `\`${b}\` (${SW_BOT[b]}, costs ${SCN_BOT_COST[b]})`).join(', ')}.
The cost is what a distributed wave spends its budget on. \`spawnBot\` takes every kind but \`Helicopter\`.
`;

const AISC_SCENARIO_WAVES = () => `# Survival waves (a Survival section's "waves")

\`\`\`
"waves": {
  "base":   { wave },          what every wave is, unless a numbered wave says otherwise
  "scaler": [ rules ],         how base grows with each wave and each player
  "waves":  { "5": { wave } }, waves of your own, by number (1 to 1000)
  "botTypeCost": { "SMG": 3 }, prices of your own for the distributed budget
  "overrideWaves": true        the game's own waves are replaced, not adjusted
}
\`\`\`
It needs \`base\` or at least one numbered wave. With \`overrideWaves\`, \`base\` must
set \`maxAlive\`, \`spawnInterval\`, \`break\` and what its type needs.

## A wave
\`waveType\` is required on every entry and never inherited:
${SCN_WAVE_TYPES.map((t) => `- \`${t}\` — ${SW_WAVE_TYPE[t].label}: ${SW_WAVE_TYPE[t].help} Its own keys: ${SCN_WAVE_TYPE_KEYS[t].map((k) => `\`${k}\``).join(', ')}.`).join('\n')}
Keys a wave may have:
${Object.entries(SW_WAVE_KEY).map(([k, w]) => `- \`${k}\` — ${w.label}${w.help ? `: ${w.help}` : ''}${w.options ? ` (${Object.entries(w.options).map(([o, s]) => `"${o}" ${s.toLowerCase()}`).join('; ')})` : ''}`).join('\n')}
Limits: \`enemies\` and \`maxAlive\` 1–200 or "spawnerCount"; \`spawnBudget\` 1–10000 and enough
for the cheapest kind in the mix; \`spawnsPerSpawner\` 0–50; seconds 0 or more; multipliers above 0.
\`distribution\` and a group's \`botTypes\` are \`{ "<kind>": whole number ≥ 1 }\`; a group holds at most 200.
\`boss: true\` only on a headCount wave without a distribution.
\`behaviour\` is ${SCN_BEHAVIOURS.map(aiscJson).join(', ')} (Aggresive with one s, as the game spells it).
Placement: \`position\` "modeDefault", "random" or "label" (with \`label\`); \`radius\`/\`minRadius\` in metres,
not with "random". Bots need the map's bot grid to walk on.

## A bot group (botGroups waves)
${Object.entries(SW_GROUP_KEY).map(([k, w]) => `\`${k}\` (${w.label}${w.options ? `: ${Object.entries(w.options).map(([o, s]) => `"${o}" ${s}`).join(', ')}` : ''})`).join(', ')}, and the same placement keys.

## Scaler rules
\`{ "count": ${SCN_WAVE_COUNTS.map(aiscJson).join(' | ')}, "parameter": ${SCN_WAVE_PARAMS.map(aiscJson).join(' | ')}, "operation": "additive" | "multiplicative", "value": n }\`
(or \`"range": [low, high]\`, with optional \`min\`/\`max\`). "waves" counts each wave after the first,
"allPlayers" each player after the first. A rule can only scale what \`base\` sets: \`enemies\` on a
headCount base, \`spawnBudget\` on a distributed one.
`;

const AISC_SCENARIO_SCORING = () => `# Scoring, rounds and the winner (in a section)

## "scoring"
- \`kill\`: points for a kill, a whole number 0–1000000, or a table by bot kind \`{ "default": 100, "Helicopter": 1000 }\`.
- \`death\`: points for dying, −1000000 to 1000000 (negative takes points away).
- \`wave\`: points for clearing a wave (Survival only).
- \`overrideScoring: true\`: the game gives no points at all; the scenario's events give every point with
  \`addScore\` / \`addTeamScore\`. It cannot go with kill, death or wave. Any \`addScore\` action anywhere needs
  it in every section of \`modes\`.
A scoring block must set something.

## "rounds" (Team Deathmatch, Capture The Flag, Domination)
- \`count\`: 1–20 rounds. When no trigger has an \`endRound\` action, it splits the match clock into that many
  equal rounds. When one does, even one that never runs, the clock is not split and \`count\` is only the total
  the score table shows; reaching it ends nothing.
- \`standing\`: up to 3 of ${SCN_STANDINGS.map((s) => `"${s}" (${SW_STANDING[s].toLowerCase()})`).join(', ')}, the order teams are ranked by over the rounds.
Without \`count\`, some event must run \`endRound\`, or no round would ever end. \`endRound\` anywhere needs a
\`rounds\` block in every section.
Rounds raise the mode's points to win (\`ScoreObjective\` 300000, \`FlagObjective\` 10000, \`DominationObjective\`
100000) unless the section sets them, and reaching the target still ends the match. So does the last capture in
Capture The Flag with \`FlagRespawn\` false, mid-round too. Nothing is reset between rounds: scores carry on, and
flags captured with \`FlagRespawn\` false stay captured. Rounds that events end should set \`overrideMatchEnd\`
true and give the match an \`endMatch\`, so nothing else ends it partway through a round.

## "overrideMatchEnd": true
Only the scenario's events end the match (\`endMatch\`). None of the mode's own endings apply: the clock running
out, the points to win, a team wiped out under permadeath, Survival's lives running out, or the last capture in
Capture The Flag with \`FlagRespawn\` false. The clock keeps counting: give the match an ending, such as
\`MatchTimeChanged\` with \`timeRemaining\` <= 0 → \`endMatch\`.

## "winConditions" (not Free For All)
Who wins when the match ends. One condition, or a group \`{ "all": [...] }\` / \`{ "any": [...] }\` (nestable):
${Object.entries(SCN_WIN_CONDITIONS).map(([k, w]) => `- \`${k}\` — needs ${w.needs === 'team' ? '`team`: "self" or "opponent"' : '`name`: a counter per match or per team (then also `team`)'}, \`value\` ${w.type === 'bool' ? 'true/false (compare == or !=)' : 'a whole number'}${w.survivalOnly ? '; Survival only' : ''}`).join('\n')}
\`compare\` is one of ${SCN_COMPARES.join(' ')} (default ==). A team that meets the conditions wins.
\`fallbackToModeWinner: true\` (needs winConditions): when no team meets them, the mode's own winner wins.
`;

function aiscEventLine(name, e) {
  const w = SW_EVENT[name] || {};
  const roles = e.roles.length ? ` People: ${e.roles.map((r) => `\`${r}\` (${w.roles?.[r] || r})`).join(', ')}.` : ' No people.';
  const props = e.props.length ? ` Its own conditions: ${e.props.map((p) => `\`${p}\``).join(', ')}.` : '';
  const when = e.matchOnly ? ' Only during the match.' : e.noMatch ? ' Arrives in the lobby, after the match.' : ` Runs by default: ${e.during}.`;
  const extra = [e.interval ? ' Needs the trigger\'s `interval` (seconds, at least 1).' : '', e.since ? ` 1.7.${e.since}.` : '', w.modes ? ` Happens in ${w.modes.join(', ')}.` : ''].join('');
  return `- \`${name}\` — ${w.label || name}.${roles}${props}${when}${extra}`;
}

function aiscConditionLine(name, c) {
  const w = SW_CONDITION[name] || {};
  let about = '';
  if (c.kind === 'person') about = 'about a person: `role` names which one (needed when the event has more than one person; a slot word like player1 always works)';
  else if (c.kind === 'team') about = 'about a team: `team` 1 or 2, or `role` for that person\'s team';
  else if (c.kind === 'counter') about = 'a counter: `name`, plus `role` for one per person, or `team`/`role` for one per team';
  else about = `of the event (${c.events.map((e) => `\`${e}\``).join(', ')}); no role`;
  const type = c.type === 'int' ? 'a whole number' : c.type === 'bool' ? 'true/false' : 'a word';
  const words = w.words ? ` Values: ${Object.keys(w.words).map(aiscJson).join(', ')}.` : name === 'playState' || name === 'previousPlayState' ? ` Values: ${SCN_PLAY_STATES.map(aiscJson).join(', ')}.` : '';
  const opts = c.options ? ` Today the only value is ${c.options.map(aiscJson).join(', ')}.` : '';
  const bounds = c.min !== undefined ? ` ${c.min}–${c.max}.` : '';
  const eq = c.equalOnly || c.type !== 'int' ? ' Compare with == or != only.' : '';
  const extra = name === 'botType' ? ' "" is a human; otherwise a bot kind.' : name === 'team' ? ' 1 Blue, 2 Orange.' : name === 'scenarioTag' ? ' A role id declared in a scope.' : '';
  return `- \`${name}\` — ${w.label || name}, ${about}; value ${type}.${extra}${words}${opts}${bounds}${eq}`;
}

function aiscActionLine(name, a) {
  const w = SW_ACTION[name] || {};
  const who = {
    none: 'names no one',
    chars: 'needs someone: target, team, teamOf, teamBy or scenarioTag',
    charsOpt: 'to someone, or everyone when nobody is named',
    team: 'needs a team: team, teamOf or teamBy (not target)',
    teamOpt: 'optionally the round\'s winning team: team, teamOf or teamBy',
    counter: 'names someone only as the counter needs (see counters)',
    xray: 'needs whose players are seen (target, team, teamOf, teamBy) and exactly one viewer key',
  }[a.who] || '';
  const params = Object.entries(a.params).map(([k, p]) => {
    const bits = [];
    bits.push(p.type === 'int' ? 'whole number' : p.type === 'number' ? 'number' : p.type === 'bool' ? 'true/false' : p.type === 'points' ? 'whole number or a table by bot kind' : 'text');
    if (p.req) bits.push('required');
    if (p.options) bits.push(`one of ${p.options.map(aiscJson).join(', ')}`);
    if (p.min !== undefined && p.max !== undefined) bits.push(`${p.min}–${p.max}`);
    else if (p.min !== undefined) bits.push(`at least ${p.min}`);
    if (p.maxLen) bits.push(`up to ${p.maxLen} characters`);
    if (p.def !== undefined) bits.push(`default ${aiscJson(p.def)}`);
    if (p.persistentOnly) bits.push('only with where "persistent"');
    const label = swParam(name, k);
    return `\`${k}\` (${label.label.toLowerCase()}: ${bits.join(', ')}${label.help ? `. ${label.help.replace(/\.$/, '')}` : ''})`;
  });
  return `- \`${name}\` — ${w.label || name}; ${who}.${params.length ? ` ${params.join('; ')}.` : ''}${a.since ? ` 1.7.${a.since}.` : ''}`;
}

const AISC_SCENARIO_EVENTS = () => `# Events, conditions, actions and counters

## A trigger
\`\`\`
{ "onEvent": "PlayerKill",
  "conditions": [ { "condition": "team", "role": "attacker", "value": 1 } ],   all must hold
  "actions": [ { "action": "addTeamScore", "teamOf": "attacker", "points": 50 } ],   at least one
  "maxRuns": 1,          optional: how many times it may run (0 or more)
  "delay": 5,            optional: whole seconds after the event before the actions run
  "during": "match",     optional (1.7.22015): "match", "lobby" or "always"; each event has its own default
  "interval": 3 }        MarkerRead only, and required there
\`\`\`
Triggers are a top-level list; they run in every mode the scenario is made for.

## Events (\`onEvent\`)
${Object.entries(SCN_EVENTS).map(([n, e]) => aiscEventLine(n, e)).join('\n')}

## People in actions and conditions
A role word is a person the event supplies (\`attacker\`, \`victim\`, \`player\`) or a player slot
(\`player1\` … \`player16\`, always accepted). In actions:
- \`target\`: a role, "everyone", or "npcs" (spawned bots; may combine with \`team\`/\`teamOf\`).
- \`team\`: 1 or 2. \`teamOf\`: the team of a role. \`teamBy\`: "alive" (the team with players alive).
- \`scenarioTag\`: everyone with that role (a tag declared in a scope).
Give one way of naming them. \`team\` and \`teamOf\` cannot both be given.

## Conditions
\`{ "condition": <name>, "role"?, "team"?, "name"?, "compare"?: ${SCN_COMPARES.map(aiscJson).join(' | ')} (default "=="), "value" | "other" }\`
\`other\` compares against another person on the same event (a role word) instead of a value.
${Object.entries(SCN_CONDITIONS).map(([n, c]) => aiscConditionLine(n, c)).join('\n')}

## Actions
\`{ "action": <name>, ...people, ...its parameters }\`; no other keys are accepted.
${Object.entries(SCN_ACTIONS).map(([n, a]) => aiscActionLine(n, a)).join('\n')}
Notes:
- \`showGameMessage\` \`where\` "log" is a line in the match log; "persistent" is a panel, which alone takes \`heading\`, \`duration\` and \`priority\` (1 over everything, 2 normal, 3 waits for the game's own).
- \`showMessage\` \`title\` "victory", "defeat" or "draw" gives the banner a heading; without it, one large line.
- \`setColor\` \`color\` is "#RRGGBB" or "default".
- \`setRespawn\` \`message\` only with \`allowed: false\` (it shows on the held player's death screen).
- \`addMatchTime\` \`seconds\` may be negative but not 0.
- \`setMapObject\` needs \`health\` (crates have 100) or \`sound\`; without \`label\` it sets every one.
- \`spawnBot\` \`position\`: "modeDefault", "random", "label" (with \`label\`), or a role (around that person). At most 24 spawned bots are alive at once; \`scoring: true\` makes their kills count for the team.
- \`addScore\` needs \`scoring.overrideScoring: true\` in every section; \`addTeamScore\` does not. With \`counter\`, the points are \`perCount\` for every count from \`countFrom\`.
- \`endRound\` needs \`rounds\` in every section.
- After \`GameEnd\` (in the lobby) match actions do nothing: endMatch, setMatchTime, addMatchTime, setMapObject, setRespawn, the messages, showCountdown, setBotParameters.

## Counters (tallies)
\`"counters": { "kills": { "add": hook, "reset": hook or [hooks], "resetAfterSeconds": n, "max": 0–1000, "per": "match" | "team" } }\`
- No \`per\`: one count for each person; it needs \`add\`. "team": one per team. "match": one for the whole match.
- A hook is \`{ "onEvent": ..., "role": ..., "conditions": [...] }\`: whenever that event happens (and the
  conditions hold), the counter of that role's person or team goes up by one, or back to 0 for reset.
  A per-match counter's hook takes no role. A hook cannot listen to MarkerRead.
- \`max\` caps it (0 means 1000); \`resetAfterSeconds\` sets it back to 0 that long after the last count.
- Actions \`addCounter\` / \`resetCounter\` change it too: a per-match counter names no one; a per-person
  one needs target, team, teamOf, teamBy or scenarioTag; a per-team one needs one team (or a role in target).
- Read it with the \`counter\` condition, a \`counter\` win condition (per match or per team), or
  \`addScore\`/\`addTeamScore\` with \`counter\`.
`;

const AISC_SCENARIO_LOOKS = () => `# Looks: themes in a scenario (1.7.22015)

- \`themes\`: \`{ "<theme name>": { theme } }\`. A name must not be blank or contain "/". Each theme is
  checked on its own; see \`get_theme_guide\`, and \`check_theme\` for one theme.
- Who wears what, the first that applies winning: a skin's theme (\`skinThemes\`), then the player's
  slot or role scope's \`theme\`, then their team scope's \`theme\`, then the scenario's \`theme\`.
- A theme is named exactly as it is in \`themes\`, or as "scenario id/theme name" for a theme in another
  scenario the Manager holds (OpsForge cannot see those, so they are taken on trust).
- \`skinThemes\`: \`[{ "skin": <the skin's mod.io id, or its name as the lobby's skin list shows it>, "theme": "<name>" }]\`, one entry per skin.
- \`set_theme\` puts one theme into the open scenario under a name and can make it the one everyone wears.
- Publishing a scenario that holds themes from OpsForge adds mod.io's "VFX Themes" tag.
`;

function aiscScenarioExamples() {
  const lines = ['# Examples', '', 'Each passes the check. Read them for the shape, then write what the person asked for.', ''];
  for (const t of SCENARIO_TEMPLATES.filter((x) => x.id !== 'blank')) {
    lines.push(`## ${t.name}`, t.note, '```json', JSON.stringify(t.data), '```', '');
  }
  lines.push('## Ready-made events (what the studio\'s one-click events add)', '');
  for (const r of SW_RECIPES) {
    const mode = r.modes?.[0] || 'TeamDeathMatch';
    let built;
    try { built = r.build({ version: 1, name: 'Example', modes: { [mode]: {} } }, mode); } catch { continue; }
    const needs = [r.ownsScoring ? 'needs `scoring: { overrideScoring: true }` in every section' : '', r.modes ? `for ${r.modes.join(', ')}` : '', r.since ? `1.7.${r.since}` : ''].filter(Boolean).join('; ');
    lines.push(`### ${r.name}`, `${r.note}${needs ? ` (${needs})` : ''}`, '```json', JSON.stringify(built), '```', '');
  }
  return lines.join('\n');
}

export const AISC_SCENARIO_TOPICS = {
  overview: AISC_SCENARIO_OVERVIEW,
  rules: AISC_SCENARIO_RULES,
  players: AISC_SCENARIO_PLAYERS,
  weapons: AISC_SCENARIO_WEAPONS,
  waves: AISC_SCENARIO_WAVES,
  scoring: AISC_SCENARIO_SCORING,
  events: AISC_SCENARIO_EVENTS,
  looks: AISC_SCENARIO_LOOKS,
  examples: aiscScenarioExamples,
};

/** The scenario guide, whole or one topic. */
export function aiscScenarioGuide(topic = 'all') {
  if (AISC_SCENARIO_TOPICS[topic]) return AISC_SCENARIO_TOPICS[topic]();
  return Object.values(AISC_SCENARIO_TOPICS).map((f) => f()).join('\n\n');
}

// -- the theme guide ----------------------------------------------------------------

function aiscKeyLine(k, spec) {
  const w = TW_KEY[k] || {};
  let range = '';
  if (spec.kind === 'number' || spec.kind === 'int') range = `${spec.kind === 'int' ? 'whole number ' : ''}${spec.min} to ${spec.max}${spec.unit ? ` ${spec.unit}` : ''}`;
  else if (spec.kind === 'range') range = `a number or [low, high], ${spec.min} to ${spec.max}${spec.unit ? ` ${spec.unit}` : ''}`;
  else if (spec.kind === 'curve') range = `a curve, ${spec.min} to ${spec.max}`;
  else if (spec.kind === 'numOrCurve') range = `a number or a curve, ${spec.min} to ${spec.max}${spec.unit ? ` ${spec.unit}` : ''}`;
  else if (spec.kind === 'bool') range = 'true/false';
  else if (spec.kind === 'colours') range = 'colours (below)';
  else if (spec.kind === 'colourPick') range = `a list of up to ${TH_LIMITS.colorPick} colours`;
  else if (spec.kind === 'colour') range = 'one colour';
  else if (spec.kind === 'bursts') range = `up to ${TH_LIMITS.bursts} [seconds, count] pairs`;
  else if (spec.kind === 'sprite') range = 'a sprite object (below)';
  else if (spec.kind === 'template') range = 'a template name (below)';
  else if (spec.kind === 'text') range = 'text';
  else if (k === 'direction') range = `${['shot', 'back', 'up', 'down', 'all'].map(aiscJson).join(', ')}, and on impacts and body hits also "normal", "reflect"`;
  else if (k === 'spawn_shape') range = `${['cone', 'sphere', 'shell', 'ring', 'disc'].map(aiscJson).join(', ')}, and on the tracer also "line"`;
  else if (k === 'orient') range = TH_ORIENTS.map(aiscJson).join(', ');
  else if (k === 'blend') range = TH_BLENDS.map(aiscJson).join(', ');
  else if (k === 'anchor') range = "one of the effect's anchors";
  const def = spec.def !== undefined ? `; unset is ${aiscJson(spec.def)}` : '';
  const only = spec.only ? `; ${spec.only} only` : '';
  return `- \`${k}\`${w.label ? ` — ${w.label}` : ''}: ${range}${def}${only}. ${w.help || spec.help || ''}`;
}

const AISC_THEME_OVERVIEW = () => `# Writing a Spatial Ops 1.7 theme

A theme restyles a match's effects (a death, every shot's tracer, muzzle flash
and impact, body hits, explosions, the rocket's trail and ignition) and the
look of the guns, the gear, the pickup holograms and the kill confirm. Looks
only: no sound, pictures, text or lights, and nothing about play. A theme lives
in a scenario's \`themes\` under a name (see get_scenario_guide topic "looks")
and needs Manager 1.7.22015.

The Manager's own reference is the theme authoring guide:
${AISC_THEME_GUIDE_URL}
This is OpsForge's guide, from the tables its theme check uses.

## How to work
1. Read what you need here (\`get_theme_guide\` with a topic).
2. Write the theme; \`check_theme\` checks it alone, with each effect measured
   against its budget. \`set_theme\` puts it into the open scenario.
3. Errors are what the Manager refuses; warnings are what the game would change
   (an effect over budget is thinned to fit) or what would show nothing. Fix both.
4. Prefer a template per layer and change only what you need (\`{ "template": "sparks", "color": "team" }\`):
   templates are made for their effects and already read well.

## The theme
\`\`\`
{ "version": ${TH_VERSION},                     required
  "name": "Ember", "description": "...",  text, for people
  "colors":   { "hot": "#FFE29A" },         up to ${TH_LIMITS.colors} named colours
  "shapes":   { "burst": { "parts": [...] } },   up to ${TH_LIMITS.shapes} particle shapes of your own
  "patterns": { "rime": { "tile": 0.08, "blocks": [...] } },  up to ${TH_LIMITS.patterns} surface patterns
  "effects":  { "player_death": { "layers": [ layer, ... ] }, "bullet_impact.metal": { "layers": [...] } },
  "surfaces": { "gun": { ... }, "gear.grenade": { ... }, "kill_confirm": { ... } } }
\`\`\`
Only ${TH_SECTIONS.map(aiscJson).join(', ')}. At most ${Math.round(TH_MAX_BYTES / 1024)} KB written compactly.
Names of colours, shapes and patterns: lower-case letters, digits and _, starting with a letter. A colour
may not be called "team"; a shape may not take a built-in shape's name; a pattern may not be called "none".
Shapes and patterns no layer or part uses are left out by the game.

## Colours
\`"#RRGGBB"\`, a palette name, or \`"team"\`: the team colour of whoever the effect belongs to (each effect says whose).
A layer's \`color\` is one colour, up to ${TH_LIMITS.colorStops} it passes through over its life (\`["#FFFFFF", "team", "ash"]\`),
or up to ${TH_LIMITS.colorStops} \`[time 0–1, colour]\` stops. \`color_pick\` instead gives each particle one of up to ${TH_LIMITS.colorPick}.

## Curves
\`[[time 0–1, value], ...]\`, up to ${TH_LIMITS.curveKeys} points, times rising: \`"size_over_life": [[0, 0.5], [0.2, 1], [1, 0]]\`.
`;

const AISC_THEME_EFFECTS = () => `# Effects

Each effect is \`{ "layers": [ up to ${TH_LIMITS.layers} layers ] }\`. A variant is written \`"<effect>.<variant>"\` and
replaces the effect only for that case; everything else plays the plain effect, and without the plain
effect the game's own plays. Particles per layer at once: up to ${TH_LIMITS.perLayer}.

${Object.entries(TH_EFFECTS).map(([k, e]) => `## \`${k}\` — ${e.label}
${e.plays} ${e.job}
- Anchors (where a layer is born): ${e.anchors.map((a) => `\`${a}\` (${TW_KEY.anchor.words[a] || a})`).join(', ')}; the first when unset.
- Variants: ${e.variants.length ? e.variants.map((v) => `\`${k}.${v}\` (${TW_VARIANT[k]?.[v] || v})`).join(', ') : 'none'}.
- "team" is the colour of ${e.team}.
- Budget each time it plays: ${e.budget.particles} particles${e.budget.alive ? ' alive at once' : ''} and ${e.budget.area} m² of particle area (size² × count, more when stretched; lying on the floor counts ${TH_FLOOR_WEIGHT} as much). Over it, the game thins every layer to fit. Sizes up to ${e.sizeMax} m.${e.everyShot ? '\n- Plays on every shot, so it cannot stream: no `rate`, `emit_for` or `bursts`.' : ''}${e.referenceRadius ? `\n- Written for a ${e.referenceRadius} m blast; the game scales it to the real one.` : ''}
- Advice: ${TH_EFFECT_TIPS[k]}`).join('\n\n')}
`;

const AISC_THEME_LAYERS = () => `# A layer

Every key is optional; an unset key is the default shown (or the template's value when the layer names a
template, which every key you write replaces). Ranges are checked: a value outside is refused.

${Object.entries(TH_LAYER_KEYS).map(([k, s]) => aiscKeyLine(k, s)).join('\n')}

## The sprite
\`"sprite": { "shape": ..., ... }\`:
${Object.entries(TH_SPRITE_KEYS).map(([k, s]) => `- \`${k}\` — ${TW_SPRITE_KEY[k]?.label || k}: ${s.kind === 'shape' ? `a built-in shape (${TH_BUILTIN_SHAPES.map(aiscJson).join(', ')}) or one from shapes` : `${s.min} to ${s.max}`}${s.def !== undefined ? `; unset is ${aiscJson(s.def)}` : ''}. ${TW_SPRITE_KEY[k]?.help || s.help}`).join('\n')}
\`points\` matters only on star, petal and flare; \`roundness\` on ring, square, star, petal, leaf, spark,
flare and flame; neither on your own shapes.

## What makes a key do nothing
The studio files these under "doing nothing with these values"; avoid writing them:
- No start speed (and no \`travel\`): \`direction\`, \`spread\` and \`drag\` change nothing.
- \`direction: "all"\`: \`spread\` changes nothing (except from a ring).
- \`spawn_radius\` 0: every \`spawn_shape\` is the same point; \`orbit\` needs a birth area or spread.
- Particles living under about 0.1 s barely move: \`gravity\`, \`turbulence\`, \`drag\` and \`spin_speed\` show nothing.
- \`turbulence_scale\` only with \`turbulence\`; \`stretch\` only with \`orient: "velocity"\`; a streak
  (\`orient: "velocity"\`) ignores \`random_rotation\` and \`spin_speed\`, as does a smooth circle or ring.
- \`color_pick\` replaces \`color\`. \`edge_color\` and \`dissolve_edge\` only with \`dissolve\`.
- \`rate\` streams only with \`emit_for\` above 0 (the rocket trail streams for its flight); \`emit_for\`
  only with a \`rate\`. Effects played every shot cannot stream or burst at all.
- \`rate_per_metre\` is the rocket trail's only; \`travel\` the tracer's only. A tracer with \`travel\` flies
  muzzle to hit at the bullet's speed, so its \`speed\`, \`lifetime\`, \`direction\`, \`spread\`, \`spawn_shape\`,
  \`spawn_radius\`, \`ahead\` and motion keys do nothing.
- \`bounce\` needs particles that reach the floor in their lifetime.
- \`anchor\` on an effect with one anchor.
`;

const AISC_THEME_TEMPLATES = () => `# Templates

A layer that names a template starts from it; every key you write replaces its value. Templates are
OpsForge's rebuilds of what the theme guide describes, grouped by where they belong:
${Object.entries(TH_TEMPLATE_GROUPS).map(([g, label]) => `
## ${label}
${Object.entries(TH_TEMPLATES).filter(([, t]) => t.group === g).map(([n, t]) => `- \`${n}\` — ${t.about}`).join('\n')}`).join('\n')}
`;

const AISC_THEME_SHAPES = () => `# Particle shapes of your own ("shapes")

\`"shapes": { "chevron": { "parts": [ part, ... ], "description": "..." } }\` — 1 to ${TH_LIMITS.parts} parts, drawn on a
square from −1 to 1 each way, in order. Keep inside ±0.92 or the sprite's edge cuts it off.
A part is exactly one of \`"add"\`, \`"cut"\` or \`"keep"\` (keep only the overlap) naming a primitive:
${Object.entries(TH_PRIMITIVES).map(([n, p]) => `- \`${n}\` — needs ${p.needs.map((x) => `\`${x}\``).join(', ')}${p.own.length ? `; takes ${p.own.map((x) => `\`${x}\``).join(', ')}` : ''}${p.free ? '; placed by its points (no at, rotate or size)' : ''}`).join('\n')}
Every part may take \`mirror\` (true/false) and \`smooth\` (${TH_PART_RANGES.smooth.join('–')}); the placed ones \`at\` ([x, y], −1 to 1),
\`rotate\` (degrees) and \`size\` (${TH_PART_RANGES.size.join('–')}, or [width, height]). Ranges: ${Object.entries(TH_PART_RANGES).filter(([k]) => !['size', 'at', 'smooth'].includes(k)).map(([k, r]) => `${k} ${r.join('–')}`).join(', ')}.
A line is \`{ "add": "line", "from": [x, y], "to": [x, y], "width": 0.15 }\`; an outline \`{ "add": "outline", "vertices": [[x, y], ...] }\` (3 to 16 points).
A shape that draws almost nothing, or fills the whole square, is warned about. A death wants a shape no other
effect uses (its "signature"), or a kill can look like a hit.
`;

const AISC_THEME_SURFACES = () => `# Surfaces and patterns

## "surfaces"
Keys: ${TH_SURFACE_KEYS.map(aiscJson).join(', ')}. "gun" and "gear" set every gun or piece of gear; a single
one ("gun.sniper") goes over that.
- A gun: ${Object.keys(TH_GUN_KEYS).map((k) => `\`${k}\``).join(', ')}. Gear: ${Object.keys(TH_GEAR_KEYS).map((k) => `\`${k}\``).join(', ')}.
  - \`parts\`: \`{ "<part>": { ${Object.keys(TH_PART_KEYS).map((k) => `"${k}"`).join(', ')} } }\`. Gun parts ${TH_GUN_PARTS.map(aiscJson).join(', ')}; gear parts ${TH_GEAR_PARTS.map(aiscJson).join(', ')}.
    \`finish\` ${TH_FINISHES.map(aiscJson).join(', ')} (natural and stock keep the part's own look, so colour and shine do not apply; metal and lacquer need a colour). \`shine\` 0–1, \`pattern\` a pattern's name or "none", \`pattern_scale\` 0.5–2.
  - \`edge\` / \`edge_amount\` (0–0.8): an outline glow, along finished parts. \`tint\` / \`tint_amount\` (0–0.8, guns): a colour grade over the whole gun.
  - \`counter\` (guns): \`{ "digits": colour, "screen": colour }\`; dark digits are lightened.
  - Grenade and flashbang bodies must stay easy to tell apart; too alike and the game shows the flashbang in its own blue.
- "gun_hologram" / "map_hologram" (the pickup holograms): ${Object.entries(TH_HOLOGRAM_KEYS).map(([k, s]) => `\`${k}\` (${s.kind === 'colourList' ? `up to ${s.max} colours` : `${s.min}–${s.max}, unset ${s.def}`})`).join(', ')}.
- "kill_confirm": \`{ "colors": [up to ${TH_LIMITS.killColors} colours] }\`, vivid (a dull one is brightened and washes out).
What each part is on each gun:
${Object.entries(TH_GUN_PART_NOTES).map(([g, parts]) => `- ${g}: ${Object.entries(parts).filter(([, v]) => v).map(([p, v]) => `${p} = ${v}`).join('; ')}`).join('\n')}

## "patterns"
\`"rime": { "tile": ${TH_PATTERN_TILE.def}, "blocks": [ { "add": "speckle", "color": "#9BD3F0", "density": 0.5 }, { "add": "sandblast" } ] }\`
\`tile\` is the repeat in metres (${TH_PATTERN_TILE.min}–${TH_PATTERN_TILE.max}); 1 to ${TH_LIMITS.blocks} blocks, each with optional \`amount\` (0–1) and \`size\`.
- Paint blocks (take \`color\` or up to ${TH_LIMITS.patternColors} \`colors\`, and \`as\`: ${TH_BLOCK_AS.map(aiscJson).join(', ')}): ${Object.entries(TH_PAINT_BLOCKS).map(([k, b]) => `\`${k}\` (${b.label.toLowerCase()}${b.keys.length ? `; ${b.keys.join(', ')}` : ''}${b.needs ? `; needs ${b.needs.join(', ')}` : ''})`).join(', ')}.
- Relief blocks: ${Object.entries(TH_RELIEF_BLOCKS).map(([k, b]) => `\`${k}\` (${b.label.toLowerCase()}${b.keys.length ? `; ${b.keys.join(', ')}` : ''})`).join(', ')}.
\`angle\` is 0, 45, 90 or 135; \`spacing\` up to the tile; \`density\` and \`wobble\` 0–1; \`count\` 1–24; \`upright\` true/false; \`shape\` a sprite shape.
`;

function aiscThemeExamples() {
  const lines = ['# Example themes', '', 'Each passes the check with no warnings.', ''];
  for (const s of THEME_STARTERS.filter((x) => x.id !== 'blank')) lines.push(`## ${s.name}`, s.note, '```json', JSON.stringify(s.theme), '```', '');
  return lines.join('\n');
}

export const AISC_THEME_TOPICS = {
  overview: AISC_THEME_OVERVIEW,
  effects: AISC_THEME_EFFECTS,
  layers: AISC_THEME_LAYERS,
  templates: AISC_THEME_TEMPLATES,
  shapes: AISC_THEME_SHAPES,
  surfaces: AISC_THEME_SURFACES,
  examples: aiscThemeExamples,
};

/** The theme guide, whole or one topic. */
export function aiscThemeGuide(topic = 'all') {
  if (AISC_THEME_TOPICS[topic]) return AISC_THEME_TOPICS[topic]();
  return Object.values(AISC_THEME_TOPICS).map((f) => f()).join('\n\n');
}

/** What a session is told up front: that the two guides and the tools exist. */
export const AISC_INTRO = `\n\n## Scenarios and themes
Besides the map, OpsForge's studio edits Spatial Ops 1.7 scenarios (rules, loadouts, scoring, rounds, waves,
"when this happens, do that" events) and the themes inside them (effects and gun looks). Before writing
either, read \`get_scenario_guide\` / \`get_theme_guide\` (every setting, its range and what it does), then
write the file with \`set_scenario\` and fix whatever \`check_scenario\` reports, first error first. Change a
scenario already open with \`edit_scenario\`, and put a theme in with \`set_theme\`. Never guess a key,
an event or an action name: the guides list every one the Manager accepts.\n`;

// -- the tools -------------------------------------------------------------------------

const AISC_JSON_VALUE = { description: 'The JSON object itself, or its text.' };

export const AISC_TOOLS = [
  {
    name: 'get_scenario_guide',
    description: 'How to write a Spatial Ops 1.7 scenario: the file\'s shape, every rule per mode with its range and default, scopes (teams, slots, roles, loadouts), weapons, bots, waves, scoring, rounds, win conditions, every event, condition and action with its parameters, counters, themes in a scenario, and worked examples. Read it before writing or changing a scenario.',
    input_schema: { type: 'object', properties: { topic: { type: 'string', enum: ['all', ...Object.keys(AISC_SCENARIO_TOPICS)], description: 'One part, or "all" (default).' } } },
  },
  {
    name: 'get_theme_guide',
    description: 'How to write a theme (effects and gun looks) for a scenario: its shape, every effect with anchors, variants and budgets, every layer key with its range, templates, sprite and custom shapes, surfaces and patterns, and example themes. Read it before writing a theme.',
    input_schema: { type: 'object', properties: { topic: { type: 'string', enum: ['all', ...Object.keys(AISC_THEME_TOPICS)], description: 'One part, or "all" (default).' } } },
  },
  {
    name: 'check_scenario',
    description: 'Check a scenario the way the Manager will: errors in the order the Manager meets them (the first is the one it refuses the file for), then warnings. Without `scenario`, checks the one open in the studio. With the editor linked it also says which modes the open map can play and whether the labels the scenario needs are on it.',
    input_schema: { type: 'object', properties: {
      scenario: AISC_JSON_VALUE,
      manager: { type: 'integer', enum: Object.keys(SCN_MANAGERS).map(Number), description: `The Manager build to check for. Default: the person's choice in the studio, or ${SCN_MANAGER_LATEST}.` },
    } },
  },
  {
    name: 'check_theme',
    description: 'Check one theme: errors the Manager refuses, warnings for what the game would change or what would show nothing, and each effect measured against its particle and area budget.',
    input_schema: { type: 'object', required: ['theme'], properties: { theme: AISC_JSON_VALUE } },
  },
  {
    name: 'get_scenario',
    description: 'The scenario open in the person\'s studio: its JSON, its file name, and the check.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'set_scenario',
    description: 'Open a whole scenario in the person\'s studio, where they see it step by step, and return the check. By default it opens as a new scenario beside the ones already kept; `replace: true` writes over the one open instead (use that when revising your own). Must be a JSON object with "version": 1.',
    input_schema: { type: 'object', required: ['scenario'], properties: {
      scenario: AISC_JSON_VALUE,
      file_name: { type: 'string', maxLength: 120, description: 'The .json name it saves as. Default: from its id.' },
      replace: { type: 'boolean', description: 'Write over the scenario open in the studio rather than opening a new one.' },
    } },
  },
  {
    name: 'edit_scenario',
    description: 'Change the scenario open in the studio at given paths, keeping everything else, and return the check. A path is dotted keys and [indexes]: "modes.TeamDeathMatch.rules.GameDuration", "triggers[2].actions[0].text", \'themes.Ember.effects["player_death.bot"]\'. Missing objects on the way are created. All edits apply together or none do.',
    input_schema: { type: 'object', required: ['edits'], properties: {
      edits: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', required: ['path'], properties: {
        path: { type: 'string' },
        value: { description: 'Set the path to this.' },
        remove: { type: 'boolean', description: 'Remove the key, or the list entry, at the path.' },
        append: { description: 'Add this to the end of the list at the path (made if missing).' },
      } } },
    } },
  },
  {
    name: 'set_theme',
    description: 'Put one theme into the open scenario\'s "themes" under a name (replacing one of that name), optionally making it the look everyone wears, and return the theme check and the scenario check.',
    input_schema: { type: 'object', required: ['name', 'theme'], properties: {
      name: { type: 'string', minLength: 1, maxLength: 64 },
      theme: AISC_JSON_VALUE,
      wear: { type: 'boolean', description: 'Also set the scenario\'s "theme" to this name.' },
    } },
  },
];
export const AISC_TOOL_NAMES = new Set(AISC_TOOLS.map((t) => t.name));
export const AISC_MUTATING_TOOLS = new Set(['set_scenario', 'edit_scenario', 'set_theme']);
/** Answered without the editor. */
export const AISC_LOCAL_TOOLS = new Set(['get_scenario_guide', 'get_theme_guide', 'check_theme']);

const AISC_MAX_LIST = 30;

/** Text or an object, as JSON text, or an error. */
function aiscText(v, what) {
  if (typeof v === 'string') return { text: v };
  if (aiscIsObj(v)) return { text: `${JSON.stringify(v, null, 2)}\n` };
  return { error: `${what} must be a JSON object (or its text).` };
}

/** The check, put for a model: the first errors in order, and how many more. */
function aiscCheckOut(text, studio, manager) {
  const m = SCN_MANAGERS[manager] ? Number(manager) : (studio?.manager?.() || SCN_MANAGER_LATEST);
  const r = validateScenario(text, { manager: m });
  const out = {
    manager: SCN_MANAGERS[m].builds ? SCN_MANAGERS[m].builds.join(' or ') : `1.7.${m}`,
    accepted: r.ok,
    error_count: r.errors.length,
    errors: r.errors.slice(0, AISC_MAX_LIST).map((e) => ({ path: e.path, message: e.message })),
    warning_count: r.warnings.length,
    warnings: r.warnings.slice(0, AISC_MAX_LIST).map((w) => ({ path: w.path, message: w.message })),
  };
  if (r.errors.length) out.next = 'Fix the first error first: it is the one the Manager refuses the file for.';
  if (r.data) {
    const s = scenarioSummary(r.data);
    if (s) out.summary = { id: s.id, name: s.name, modes: s.modes, triggers: s.triggers, counters: s.counters, roles: s.tags, themes: s.themes, theme: s.theme };
    const objects = studio?.mapObjects?.();
    if (Array.isArray(objects)) {
      try {
        const fit = checkScenario(r.data, objects);
        out.this_map = {
          runs_here: fit.fits,
          modes: fit.modes.map((x) => ({
            mode: x.mode, map_plays_it: x.playable, ...(x.missing.length ? { map_lacks: x.missing } : {}),
            ...(x.labels.length ? { labels: x.labels.map((l) => ({ label: l.label, on_map: l.count, ...(l.dropped ? { on_objects_this_mode_drops: l.dropped } : {}) })) } : {}),
          })),
          ...(fit.sound.length ? { sound_labels: fit.sound } : {}),
        };
      } catch { /* the fit is extra; the check stands */ }
    }
  }
  return out;
}

function aiscThemeOut(theme) {
  const r = checkTheme(theme);
  const budgets = {};
  for (const [k, e] of Object.entries(r.effects || {})) {
    const b = e.budget || {};
    budgets[k] = {
      particles: Math.round(b.particles || 0), particle_budget: b.of, area_m2: Math.round((b.area || 0) * 100) / 100, area_budget: b.areaOf,
      ...(b.thinned ? { thinned_to_percent: Math.round((b.scale || 1) * 100) } : {}),
    };
  }
  return {
    accepted: r.ok, bytes: r.bytes, byte_limit: TH_MAX_BYTES,
    error_count: r.errors.length, errors: r.errors.slice(0, AISC_MAX_LIST),
    warning_count: r.warnings.length, warnings: r.warnings.slice(0, AISC_MAX_LIST),
    budgets,
  };
}

/** `a.b[2]["c.d"]` -> ['a', 'b', 2, 'c.d']. Throws on a malformed path. */
export function aiscParsePath(path) {
  if (Array.isArray(path)) return path;
  const s = String(path || '');
  const out = [];
  let i = 0;
  const bad = () => { throw new Error(`"${s}" is not a path: write keys with dots and list places in brackets, as triggers[0].actions[1].text.`); };
  while (i < s.length) {
    if (s[i] === '.') {
      if (!out.length || i + 1 >= s.length || s[i + 1] === '.' || s[i + 1] === '[') bad();
      i++;
      continue;
    }
    if (s[i] === '[') {
      const close = s.indexOf(']', i);
      if (close < 0) bad();
      const inner = s.slice(i + 1, close).trim();
      if (/^\d+$/.test(inner)) out.push(Number(inner));
      else if (/^(["']).*\1$/.test(inner)) out.push(inner.slice(1, -1));
      else bad();
      i = close + 1;
      continue;
    }
    let j = i;
    while (j < s.length && s[j] !== '.' && s[j] !== '[') j++;
    const key = s.slice(i, j);
    if (!key) bad();
    out.push(key);
    i = j;
  }
  if (!out.length) bad();
  return out;
}

/** Apply one edit to `root` in place. Throws with a reason. */
function aiscApplyEdit(root, edit) {
  const parts = aiscParsePath(edit.path);
  const has = (k) => edit[k] !== undefined;
  const ops = ['value', 'remove', 'append'].filter((k) => (k === 'remove' ? edit.remove === true : has(k)));
  if (ops.length !== 1) throw new Error(`${edit.path}: give exactly one of value, remove: true, or append.`);
  for (const p of parts) if (p === '__proto__' || p === 'constructor' || p === 'prototype') throw new Error(`${edit.path}: that key cannot be written.`);
  let at = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    const nextIsIndex = typeof parts[i + 1] === 'number';
    if (Array.isArray(at)) {
      if (typeof k !== 'number' || k > at.length) throw new Error(`${edit.path}: ${parts.slice(0, i).join('.') || 'the list'} has no place ${k}.`);
    } else if (!aiscIsObj(at) || typeof k === 'number') {
      throw new Error(`${edit.path}: ${parts.slice(0, i).join('.') || 'the file'} is not an object with keys.`);
    }
    if (at[k] === undefined || at[k] === null) {
      if (ops[0] === 'remove') return; // nothing there to remove
      at[k] = nextIsIndex ? [] : {};
    }
    at = at[k];
  }
  const last = parts[parts.length - 1];
  if (ops[0] === 'append') {
    if (at[last] === undefined) at[last] = [];
    if (!Array.isArray(at[last])) throw new Error(`${edit.path} is not a list, so nothing can be appended to it.`);
    at[last].push(edit.append);
    return;
  }
  if (Array.isArray(at)) {
    if (typeof last !== 'number') throw new Error(`${edit.path}: a list place is a number in brackets.`);
    if (ops[0] === 'remove') { if (last < at.length) at.splice(last, 1); return; }
    if (last > at.length) throw new Error(`${edit.path}: the list has ${at.length} entries; set place ${at.length} to add one, or append.`);
    at[last] = edit.value;
    return;
  }
  if (!aiscIsObj(at) || typeof last === 'number') throw new Error(`${edit.path}: the place above it is not an object with keys.`);
  if (ops[0] === 'remove') delete at[last];
  else at[last] = edit.value;
}

const aiscPretty = (d) => `${JSON.stringify(d, null, 2)}\n`;
const aiscNoStudio = () => ({ ok: false, result: { error: 'This needs the OpsForge editor: open it, and open the Studio (top bar), then try again.' } });
const aiscNoneOpen = () => ({ ok: false, result: { error: 'No scenario is open in the studio. Use set_scenario to open one, or ask the person to open theirs.' } });

/**
 * Run one scenario or theme tool. `studio` is the host described at the top,
 * or null where there is no editor. Returns `{ ok, result }`, as ai.js does.
 */
export function applyScenarioTool(studio, name, input = {}) {
  input = aiscIsObj(input) ? input : {};
  try {
    switch (name) {
      case 'get_scenario_guide': return { ok: true, result: { text: aiscScenarioGuide(input.topic || 'all') } };
      case 'get_theme_guide': return { ok: true, result: { text: aiscThemeGuide(input.topic || 'all') } };
      case 'check_theme': {
        let theme = input.theme;
        if (typeof theme === 'string') {
          const p = thParseJson(theme);
          if (p.error) return { ok: false, result: { error: `The theme is not valid JSON: ${p.error.message}.` } };
          theme = p.value;
        }
        if (!aiscIsObj(theme)) return { ok: false, result: { error: 'A theme is a JSON object.' } };
        return { ok: true, result: aiscThemeOut(theme) };
      }
      case 'check_scenario': {
        let text;
        if (input.scenario !== undefined) {
          const t = aiscText(input.scenario, 'scenario');
          if (t.error) return { ok: false, result: { error: t.error } };
          text = t.text;
        } else {
          if (!studio) return { ok: false, result: { error: 'Give the scenario to check, or link the editor to check the one open in its studio.' } };
          const cur = studio.current();
          if (!cur) return aiscNoneOpen();
          text = cur.text;
        }
        return { ok: true, result: aiscCheckOut(text, studio, input.manager) };
      }
      case 'get_scenario': {
        if (!studio) return aiscNoStudio();
        const cur = studio.current();
        if (!cur) return { ok: true, result: { open: false, note: 'No scenario is open in the studio.' } };
        let scenario = null;
        try { scenario = JSON.parse(cur.text); } catch { /* shown as text */ }
        return { ok: true, result: { open: true, file_name: cur.fileName || '', ...(cur.modId ? { mod_id: cur.modId } : {}),
          ...(scenario ? { scenario } : { text: cur.text }), check: aiscCheckOut(cur.text, studio) } };
      }
      case 'set_scenario': {
        if (!studio) return aiscNoStudio();
        const t = aiscText(input.scenario, 'scenario');
        if (t.error) return { ok: false, result: { error: t.error } };
        let data;
        try { data = JSON.parse(t.text); } catch (e) { return { ok: false, result: { error: `Not valid JSON: ${e.message}` } }; }
        if (!aiscIsObj(data)) return { ok: false, result: { error: 'A scenario is one JSON object, { … }.' } };
        if (data.version !== 1) return { ok: false, result: { error: 'A scenario needs "version": 1 at the top.' } };
        const replace = input.replace === true && !!studio.current();
        const fileName = typeof input.file_name === 'string' && input.file_name.trim()
          ? `${input.file_name.trim().replace(/\.json$/i, '').replace(/[^A-Za-z0-9 _.-]+/g, '-').slice(0, 100)}.json` : '';
        const text = aiscPretty(data);
        studio.open(text, { fileName, replace });
        return { ok: true, result: { opened: true, replaced: replace, check: aiscCheckOut(text, studio) } };
      }
      case 'edit_scenario': {
        if (!studio) return aiscNoStudio();
        const cur = studio.current();
        if (!cur) return aiscNoneOpen();
        let data;
        try { data = JSON.parse(cur.text); } catch { return { ok: false, result: { error: 'The scenario open in the studio is not valid JSON yet, so it cannot be edited by path. Use set_scenario with replace: true.' } }; }
        if (!aiscIsObj(data)) return { ok: false, result: { error: 'The scenario open in the studio is not a JSON object. Use set_scenario with replace: true.' } };
        const edits = Array.isArray(input.edits) ? input.edits : [];
        if (!edits.length) return { ok: false, result: { error: 'Give at least one edit.' } };
        if (edits.length > 100) return { ok: false, result: { error: 'At most 100 edits a call.' } };
        const work = JSON.parse(JSON.stringify(data));
        for (const e of edits) {
          if (!aiscIsObj(e)) return { ok: false, result: { error: 'Each edit is { path, value } or { path, remove: true } or { path, append }.' } };
          aiscApplyEdit(work, e);
        }
        if (work.version !== 1) return { ok: false, result: { error: 'The edits would take away "version": 1; nothing was changed.' } };
        const text = aiscPretty(work);
        studio.open(text, { replace: true });
        return { ok: true, result: { edited: edits.length, check: aiscCheckOut(text, studio) } };
      }
      case 'set_theme': {
        if (!studio) return aiscNoStudio();
        const cur = studio.current();
        if (!cur) return aiscNoneOpen();
        const nm = String(input.name || '').trim();
        if (!nm || nm.includes('/')) return { ok: false, result: { error: 'A theme needs a name, without "/".' } };
        let theme = input.theme;
        if (typeof theme === 'string') {
          const p = thParseJson(theme);
          if (p.error) return { ok: false, result: { error: `The theme is not valid JSON: ${p.error.message}.` } };
          theme = p.value;
        }
        if (!aiscIsObj(theme)) return { ok: false, result: { error: 'A theme is a JSON object.' } };
        let data;
        try { data = JSON.parse(cur.text); } catch { return { ok: false, result: { error: 'The scenario open in the studio is not valid JSON yet. Use set_scenario first.' } }; }
        if (!aiscIsObj(data)) return { ok: false, result: { error: 'The scenario open in the studio is not a JSON object.' } };
        if (!aiscIsObj(data.themes)) data.themes = {};
        data.themes[nm] = theme;
        if (input.wear === true) data.theme = nm;
        const text = aiscPretty(data);
        studio.open(text, { replace: true });
        return { ok: true, result: { theme: nm, worn_by_everyone: data.theme === nm, theme_check: aiscThemeOut(theme), check: aiscCheckOut(text, studio) } };
      }
      default:
        return { ok: false, result: { error: `Unknown tool ${name}.` } };
    }
  } catch (err) {
    return { ok: false, result: { error: err.message } };
  }
}

/** A line for the panel's log. */
export function aiscDescribeCall(name, r) {
  const x = r.result || {};
  const verdict = (c) => (c ? (c.accepted ? 'the Manager would accept it' : `${c.error_count} problem${c.error_count === 1 ? '' : 's'} to fix`) : '');
  switch (name) {
    case 'get_scenario_guide': return 'Read the scenario guide.';
    case 'get_theme_guide': return 'Read the theme guide.';
    case 'check_scenario': return `Checked the scenario: ${verdict(x)}.`;
    case 'check_theme': return `Checked a theme: ${x.accepted ? 'accepted' : `${x.error_count} problem${x.error_count === 1 ? '' : 's'}`}.`;
    case 'get_scenario': return 'Read the scenario.';
    case 'set_scenario': return `${x.replaced ? 'Rewrote' : 'Opened'} a scenario in the studio: ${verdict(x.check)}.`;
    case 'edit_scenario': return `Changed the scenario (${x.edited} edit${x.edited === 1 ? '' : 's'}): ${verdict(x.check)}.`;
    case 'set_theme': return `Put the theme "${x.theme}" in the scenario: ${verdict(x.check)}.`;
    default: return name;
  }
}
