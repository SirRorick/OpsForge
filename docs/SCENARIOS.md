# Scenarios (Spatial Ops 1.7)

A scenario is one JSON file that changes how a match plays: rules, team
health and loadouts, scoring, Survival waves, and "when this happens, do that"
triggers. It is loaded in the **Spatial Ops Manager** (Library → Scenarios) and
run by the host. Ordinary headsets have no way to load one.

**The reference is the Manager's own authoring guide**, installed with it at
`<Manager folder>\spatial-ops-manager_Data\StreamingAssets\Scenario\scenario-authoring-guide.md`.
It is complete, it lists every check the Manager runs in order, and it is
written so an AI assistant can write a working file from it. Write scenarios
from that, not from this page.

## Where a scenario meets a map

Only two things about a scenario are the map's business, and OpsForge handles
both:

- **Modes.** A scenario's sections are keyed by mode (`TeamDeathMatch`,
  `Survival`, ...). A map plays a mode only when it holds that mode's
  objectives: spawn zones, flags, capture zones, an enemy spawner.
- **Labels.** A bot spawn can be placed `"position": "label"` with
  `"label": "<name>"`: around every object in the map carrying that label, picked at
  random. Labels match exactly, capitals included. Set them in OpsForge's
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

## Checking one in OpsForge

**Map → Scenario → Check a scenario…** opens a scenario file and checks it
against the map as it stands: each mode the file is for, whether the map plays
it and what it lacks, and each label with how many objects carry it. It keeps
checking as you edit, so you can label objects until it says the scenario
fits. The file never leaves the computer and is never written into the map.

This is the map side only. The Manager checks the rest of the file in full when
it is added, and stops at the first problem with a message saying what it is.

## Where this comes from

The Manager's scenario authoring guide, which gives the per-mode drop table
above and the rule that a missing label blocks the scenario. `src/scenario.js`
is the check.
