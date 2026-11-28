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
the copy updated 2026-11-26.

## In OpsForge: the Manager tab

- **New**, **Open file**, **From mod.io**: start from a blank file or a
  template, open a .json, or open any scenario on mod.io. One of your own,
  opened from mod.io, publishes back to the same entry.
- **Edit** opens the editor over the viewport: General, Modes & rules (each
  rule with its lock), Teams, players & tags, Weapons, Bots, Counters, Triggers
  (event, conditions, actions, each action's targets and parameters from the
  guide's tables), and the JSON itself. Forms and JSON edit the same text.
  Nested parts the guide describes at length (waves, win conditions, scalers,
  counter hooks) are edited as JSON inside the form.
- **The check** runs on every edit. It is the guide's §10, in the guide's
  order, so the first error is the one the Manager would show. The guide's §12
  pitfalls come back as warnings. Beside it, whether **this map** runs it.
- **Kept in this browser**: every scenario opened or written here is listed
  under the editor and travels in an `.opsproject`. Nothing about a scenario
  enters a map file.
- **Save file** writes the `.json` for Library → folder icon → SCENARIOS → Add
  scenario. **Publish** puts it on mod.io.

`src/scenarioschema.js` is the guide as data, `src/scenariocheck.js` the
check, `src/scenario.js` the map's side, `src/scenarioui.js` the tab and the
editor. The guide is the last word: a file this accepts and the Manager
refuses is a bug here.

## On mod.io

What the Manager publishes, and what OpsForge publishes the same way:

| | |
|---|---|
| tag | `Scenario` |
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
