# Scenarios (Spatial Ops 1.7)

A scenario is one JSON file that changes how a match plays: rules and their
locks, team, player and tag health, damage and loadouts, weapon and bot
values, scoring, rounds, Survival waves, how the match ends, and "when this
happens, do that" triggers. It is loaded in the **Spatial Ops Manager**
(Library → Scenarios) and run by the host. Ordinary headsets have no way to
load one.

**The reference is the Manager's own scenario authoring guide**, published at
<https://manager.spatialops.com/help/scenario-guide/1.7/scenario-authoring-guide.md>
and installed with the Manager under
`spatial-ops-manager_Data\StreamingAssets\Scenario\`. It lists everything a
file may contain and every check the Manager runs, in order. OpsForge follows
the copy updated 2026-12-09, which goes with Manager 1.7.22015. That build added
themes (see [THEMES.md](THEMES.md)), the damage boxes' warning sound, `during`
on a trigger, and three events: a crate destroyed, a penalty started and a
penalty ended. Manager 1.7.21842 refuses all of these, so the editor has a
**Manager** choice: pick the earlier build and anything it would refuse is
reported as an error.

## In OpsForge: the studio

**Studio**, beside **Map** in the top bar, takes the window over: the
scenario's forms down the left, and on the right the map, the effects bench,
the guns and gear on a turntable, or a play test. The Manager tab's **Edit in
the studio** opens the same place.

- **Start**: **Guided, step by step** asks what kind of match it should be
  (team fight, rounds, protect the VIP, free for all with kill streaks,
  Survival waves, capture the flag, domination, or from scratch), then its
  name, modes, timings, teams, weapons, look and what should happen during
  it (a welcome message, kill streaks, overtime, a half-time message, a
  penalty for walking into a wall, crate bonuses, a VIP bounty, a call when the
  flag is taken, an ambush around a label), and writes a scenario the Manager
  accepts, to adjust from there. Or start from a template, a file, or mod.io.
- **Checklist** says where the scenario stands: a name, its modes, whether it
  fits this map, its triggers, its themes and who wears them, a play test, and
  whether the Manager would accept the file. Each line opens the section that
  does it.
- **Sections**: General, Modes & rules (each rule with its lock), Teams,
  players & tags, Weapons, Bots, Damage boxes, Counters, Triggers, Themes,
  Look, Play test, and the JSON itself. Forms and JSON edit the same text.
  Every trigger card says in a sentence what it does ("When a player dies, if
  their team is 2: show a message…"). Nested parts the guide describes at
  length (waves, win conditions, scalers, counter hooks) are edited as JSON
  inside the form.
- **The check** runs on every edit. It is the guide's §10, in the guide's
  order, so the first error is the one the Manager would show. The guide's §12
  pitfalls come back as warnings. Beside it, whether **this map** runs it.
- **Kept in this browser**: every scenario opened or written here is listed on
  the start page and travels in an `.opsproject`. Nothing about a scenario
  enters a map file.
- **Save file** writes the `.json` for Library → folder icon → SCENARIOS → Add
  scenario. **Publish** puts it on mod.io, and publishing one of your own again
  updates the same entry. The picture (a title card, this map's view, or one of
  your own, cropped to fill) carries OpsForge in the corner, as a map's does.

`src/scenarioschema.js` is the guide as data, `src/scenariocheck.js` the
check, `src/scenario.js` the map's side, `src/scenarioengine.js` the rules
running, `src/scenariowizard.js` the guided questions, `src/scenarioui.js` the
forms and `src/studio.js` the studio around them. The guide is the last word: a
file this accepts and the Manager refuses is a bug here.

## The play test

**Play test ▶** plays the scenario on the map you have open, in the browser,
first person: you and lobby bots in the mode you choose, from the lobby
(<kbd>Enter</kbd> starts the countdown) to the end of the match. The rules,
locks, health, loadouts, scoring, rounds, waves, permadeath, the winner and
every trigger run as the guide describes them, and a log beside the view says
what each trigger did, or why it did not. Shots, hits, deaths, explosions and
the guns in hand are drawn in each player's theme.

It is a rehearsal, not the game. These are OpsForge's stand-ins, chosen to
play sensibly, and none of them is the game's number: how tough and accurate
bots are and how they move, reload time, how long a capture zone takes and how
often it scores, how long a dropped flag lies, a crate's and a barrel's health,
a barrel's blast, and how much a damage box hurts. Bots walk the map's bot
grid, and a map without one gets bots that stand still, which is also why the
game would not place ground bots there. A body hit and an explosion are drawn
in the shooter's or the thrower's theme. That is a guess too: the guide does
not say whose theme they use.

## On mod.io

What the Manager publishes, and what OpsForge publishes the same way:

| | |
|---|---|
| tag | `Scenario`, and `VFX Themes` when it holds a theme (the Manager does not need it; it helps people find themes) |
| file | a zip holding the one `.json` under its own name |
| metadata blob | `{"contentId":"<32 hex>","formatVersion":1,"ruleSets":[the file's section keys],"contentHash":"<SHA-256 of the file's bytes>"}` |
| name, description, picture | at most 50 characters; 10 to 250 characters; PNG or JPEG, 512 × 288 to 2048 × 2048 |

The Manager's library knows a downloaded scenario by `contentId` and sees a
new version by its hash, so an update keeps the `contentId` it was first given.
In the Manager: Library → cloud icon → SCENARIOS → DOWNLOAD, then UPDATE when
a newer version is up. Only the mod.io account that published an entry can
update it.

## Where a scenario meets a map

- **Modes.** A section is keyed by mode (`TeamDeathMatch`, `Survival`, ...). A
  map plays a mode only when it holds that mode's objectives: spawn zones,
  flags, capture zones, an enemy spawner.
- **Labels.** A bot spawn can be placed `"position": "label"` with
  `"label": "<name>"`: around every object in the map carrying that label,
  picked at random. Labels match exactly, capitals included. Set them in the
  inspector (FORMAT.md, `label`).

**The Manager will not offer a scenario for a map missing one of its labels.**
It counts the labels of every trigger's `spawnBot`, plus those of the waves in
the section for the mode being played, and a label counts only on an object
the mode keeps. Each mode drops some object types when it loads a map:

| Mode | Drops |
| --- | --- |
| Co-op Survival | player spawn zones, flags, capture zones, Jumbotron, team damage boxes |
| Free For All | enemy spawners, player spawn zones, flags, capture zones, Jumbotron, team damage boxes |
| Team Deathmatch | enemy spawners, flags, capture zones |
| Capture The Flag | enemy spawners, capture zones |
| Domination | enemy spawners, flags |
