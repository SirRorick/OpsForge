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
the copy updated 2026-12-17, which goes with Manager 1.7.22058. That build
reads exactly the files 1.7.22015 reads; its guide only says more about rounds
and flags (below). 1.7.22015 added themes (see [THEMES.md](THEMES.md)), the
damage boxes' warning sound, `during` on a trigger, and three events: a crate
destroyed, a penalty started and a penalty ended. Manager 1.7.21842 refuses all
of these, so the editor has a **Manager** choice: pick the earlier build and
anything it would refuse is reported as an error.

**Rounds and flags, as the guide of 2026-12-17 puts them:**

- Rounds raise the mode's points to win to their highest unless the scenario
  sets them, and reaching the target still ends the match.
- A scenario with an event that ends a round does not split the clock, even if
  that event never runs. The number of rounds is then only the total on the
  score table.
- Nothing is reset between rounds: the scores carry on.
- With **Flags come back after a capture** off (`FlagRespawn`), a captured flag
  is gone for the rest of the match, rounds included. The last capture ends the
  match, mid-round too.
- **Only when an event ends it** (`overrideMatchEnd`) turns off every one of the
  mode's own endings, the last capture included. Rounds that events end are
  best played that way, with an event that ends the match.

The studio says each of these where it applies, and the play test plays them.

## In OpsForge: the studio

**Studio**, beside **Map** in the top bar, takes the window over: the
scenario down the left, one step at a time, and on the right the map, the
effects bench, the guns and gear on a turntable, or a play test. The Manager
tab's **Edit in the studio** opens the same place.

- **Start**: a new scenario, a restyle (a scenario that only carries a look),
  a file, mod.io, one kept in this browser, or an example.
- **The steps**: About, Game modes, The match, Weapons, Teams and players,
  Bots, Scoring and winning, Events, Themes, Look, Try it, Review, and The file
  (the JSON itself). Every setting the guide describes has a place in plain
  words, with the lobby's own name under it; the ones most people leave alone
  are under **More settings** in each step. Steps that differ by mode have a
  switch for the mode, and **Copy to another mode…** copies one mode's set-up
  to another.
- **Rules and locks**: a rule you have not set says **Game default**. Once
  set, it says **Host can change** (the host may change it back in the lobby)
  or **Fixed** (the scenario's `locked` list: greyed out in the lobby); ↺
  returns it to the default.
- **Scoring and winning**: the mode's own points, your own numbers for a kill,
  a death and a wave, or events that give every point; rounds; how the match
  ends; and who wins, with "all of" and "any of" groups.
- **Events and tallies**: ready-made events, or your own as "when … only if …
  then …", each read back as a sentence while you change it. Tallies
  (counters) count something per player, per team or for the match.
- **Review**: what the Manager would refuse, each with a link to its step;
  then what you changed, or every setting, to fine-tune in one place.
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
running, `src/scenariowords.js` the plain words for all of it and the
ready-made events, `src/scenariobuilder.js` the steps, `src/scenarioui.js` the
workspace around them and `src/studio.js` the studio. The guide is the last word: a
file this accepts and the Manager refuses is a bug here.

A scenario file also opens from the top bar's **Open → A scenario**, or dropped
on the page, and lands on **Review**.

### With an AI model

The AI panel, Claude Desktop through the link, and the MCP server
(`tools/mcp-server.mjs`) can all write scenarios. `src/aiscenario.js` is
what they are given: a guide to the format generated from the same tables as
the steps above (`get_scenario_guide`, by topic, or the resource
`opsforge://scenario-guide`), the check (`check_scenario`, the same check as
the studio's, plus whether the map runs it), and `get_scenario`,
`set_scenario` and `edit_scenario` on the scenario in the studio. An edit
names a value by its path (`modes.Survival.waves[0].count`) and a set of
edits applies whole or not at all. The ready-made templates and events are its
examples, each held to zero errors by the tests. The model never saves or
publishes; the MCP server adds `open_scenario` and `save_scenario` for a
`.json` in its own folder.

## The play test

**Try it ▶** plays the scenario on the map you have open, in the browser,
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
