# OpsForge

A self-hosted map editor for the VR game **Spatial Ops**, running in your own
browser on your own machine. Open a map exported from the game, build with it,
and export a file the game reads back — or open one straight from the Spatial
Ops map library, and publish yours back to it. Nothing is uploaded unless you
ask for it, and when you do it goes from your browser straight to mod.io under
your own token — there is no OpsForge server for it to pass through.

The game's own models and thumbnails are included, so what you place is what
you will see in the headset.

OpsForge is an unofficial community project. Not affiliated with the developers
of Spatial Ops (Resolution Games).

## Licence

**OpsForge Project & Asset License**

You may use, modify, and share this project and all included assets only for
OpsForge or for Spatial Ops projects — maps, mods, tools, and content built for
Spatial Ops related projects, or contributions back to this repo.

**You may:** build and publish Spatial Ops content with these files, modify
them, and redistribute them for that purpose — free of charge, with credit, and
under this same license.

**You may not:** use them in any other game, engine, app, or product; repackage
them as an asset pack; sell them or put them behind a paywall; or use them to
train AI models.

Additional licence information can be found in [LICENSE.md](LICENSE.md).

The artwork in `assets/` is Spatial Ops' own, included here with the
developers' permission to redistribute it with this editor. See
[assets/Icons/NOTICE.md](assets/Icons/NOTICE.md) and
[assets/Prefabs/README.md](assets/Prefabs/README.md).

## Run it on your own computer

**[Node.js](https://nodejs.org) is required.** Version 18 or newer. Install it
first — the editor will not run without it.

The editor has to be served over http. Opening the page from disk does not
work: browsers will not let a `file://` page load the models, thumbnails and
packs it needs.

1. Download the latest zip from [Releases](../../releases).
2. Extract it anywhere.
3. Open a command prompt in the extracted `spatial-ops-map-editor` folder.
4. Run:

   ```sh
   npx serve .
   ```

5. Ctrl+click the `localhost` link it prints, or type that address into your
   browser.

Leave the command prompt open while you work — closing it stops the server.

Exported maps have **no file extension**. That is correct.

- **On a headset**, copy the file straight into the game's maps folder.
- **With Spatial Ops Manager**, don't copy it into the Manager's maps folder on
  the PC. The Manager empties that folder and downloads your organization's maps
  again every time it starts or syncs, so the map is lost. Instead, either:
  - copy it into the maps folder of a headset linked to your organization, then
    open it in the game's map editor, align it and save. The save sends it to
    your organization, and the Manager lists it the next time it starts or
    syncs. The map stays private; or
  - publish it from **Export** (this makes it public) and download it from the
    Online Map Library. From 1.7 you can download it in the Manager's Library,
    which adds it to your organization directly. On a headset, open it in the
    map editor and save it, as above.

## Build your own copy from this repo

Clone the repository. There is nothing to install first: the project has no
dependencies. Node.js 18 or newer is the only requirement, on Windows, macOS or
Linux.

```sh
npm run build      # dist/spatial-ops-map-editor.html — the editor in one file
npm run package    # dist/spatial-ops-map-editor/ and .zip — that plus the art
```

The single file `npm run build` writes really is the whole editor, but it
fetches `assets/` from wherever it is served, so on its own it has
no artwork. `npm run package` puts the two together and produces the same zip
the releases carry. `dist/` is a build output and is not committed.

To work on the editor, use the dev server instead, which serves `src/`
unbundled:

```sh
npm run serve            # this computer only
npm run serve -- --lan   # also reachable from other machines on your network
```

It serves the editor's own files and nothing else in the folder.

three.js is loaded from a CDN, so the first load needs an internet connection.
Every three.js file is pinned by hash in the page's import map, so the browser
refuses anything the CDN serves other than the exact published files.

A clone is about 115 MB, nearly all of it the models in `assets/Prefabs/`. If
you only want to read the code, `git clone --filter=blob:none` leaves those on
the server until something asks for them.

## Features

**Building**

- 173 objects in 14 packs — eleven themes and the boundaries, plus gameplay
  objects and mode objectives, drawn with the game's own meshes. Boxes, walls,
  cylinders and tunnels tile their texture as they are stretched, so four metres
  of wall is four metres of brick rather than one smeared one. Every object
  also has a built-in stand-in shape, and the **Stand-ins** switch in the top
  right corner of the view draws those instead at any time.
- **Anything can be stretched on any axis**, cylinders included, even where the
  headset's own editor only offers an even scale. The game draws most of what
  this editor writes as it is written; if a stretched cylinder ever shows round
  in the headset, that is worth reporting.
- **Scale Figure**, under **Editor Only** at the bottom of the library, is a
  1.8 m person to build against — the game's own bot, dyed magenta so it cannot
  be mistaken for anything real. Move it, turn it and copy it like any other
  piece. It is never written to the map, never counted against the 700, left
  out of published thumbnails and invisible to the assistant; checkpoints keep
  it beside the map.
- **Hide** on the right-click menu puts finished work out of the way — a roof
  over the room you are building, an outer wall between the camera and
  everything behind it. Hidden objects stay on the map and export exactly as
  they would have done; what they stop doing is being *there*, so a click, a
  marquee, a drop, the wheel and **Orbit at cursor** all pass straight through
  where they used to be. **Show hidden**, in the top right corner of the view,
  brings them back faded so you can pick one out and restore it for good.
- **Boundaries** are the game's invisible walls, the AR half of the library: a
  box, a cylinder and a wall that give collision without being drawn, so a real
  coffee table becomes cover and a real sofa becomes something to hide behind.
  The editor draws them at a tenth opacity with their edges picked out, and
  **Hide boundaries** in the top right corner of the view takes them out of it
  entirely.
- **Custom Text Message** puts a line of your own text on a pane in the arena,
  with a tick for whether players see it or only you.
- **Custom Image** hangs a picture in a frame. The picture is not inside the
  map: it is its own entry in the mod.io library, tagged as a map-object image,
  and the map points at it by id — exactly how the game does it. **Choose…** in
  the inspector browses every public image, lists your own, takes an id, or
  uploads a new PNG or JPEG under your mod.io account the way the game uploads
  one. The frame shows the real picture, whole and in proportion. **In the
  game** a headset shows the picture only if it is in the organisation's Custom
  Images in the Spatial Ops Manager (up to 30), and the Manager adds only the
  images it uploads itself. So to use an image in a game, upload it in the
  Manager, then pick it here: under **My images** when signed in to the same
  mod.io account as the Manager, or under **Library** or **By id** from any
  account, since the map holds only the image's id. An image uploaded from OpsForge is a real mod.io image, but no
  headset will draw it, and headsets outside an organisation show no custom
  images at all.
- **Weapon spawners** are drawn holding the weapon they would produce, at the
  height and the angle the game holds it — across the crate rather than along
  it. A spawner offering several shows the longest, since that is the one whose
  clearance is in question: an RPG is a metre long, and a spawner set flush
  against a wall spawns it with its tube through the wall.
- **Damage boxes** are drawn as the crackling volume they are in the headset
  rather than as a solid slab, so you can see what is standing inside the
  region they mark. Untick **Visible to players** in the inspector (or choose
  **Invisible to players** on the right-click menu, for several at once) and the
  box still does damage but the game does not draw it — the game's own
  `"Invisible"` style. The editor draws those greyed, with the arcs all but
  gone. Mirroring one into the other team keeps it invisible.
- **Swap theme** on the right-click menu rebuilds a selection in another theme
  where it stands, keeping every position, angle and size.
- **Flip across X** and **Flip across Z**, also on the right-click menu, turn a
  selection round where it stands rather than copying it across the arena. A
  piece with a left and a right comes out the other way round; several pieces
  flip as one, so a run comes out as the run you would have built from the
  other end. Hovering either row draws the result in the view before you commit
  to it, and the selection stays live afterwards.
- One gizmo for everything: arrows move, three coloured circles turn about X, Y
  and Z, cubes scale from the far side, and the centre disc slides across the
  floor.
- Click or drag-box to select, group, duplicate, copy and paste, undo and redo.
- **Copy transform** and **Paste…**, under the numbers in the inspector and on
  the right-click menu, carry one object's position, rotation and scale onto
  another — all three, or any one of them. Pasted onto several objects, rotation
  and scale go onto each piece, and position moves the selection as one across
  the floor, keeping its height.
- Grid and angle snapping, and arrow keys that nudge the selection a grid step
  at a time, the way the view is facing. Angle snap rounds the angle you arrive
  at rather than the turn you make, so a piece left at 43 degrees squares up
  with everything else the next time it is turned.
- **To floor**, **Drop** and **Under ground** land a selection on the ground, on
  whatever is beneath it, or under the ground with nothing showing. Hovering
  any of the three draws the selection where it would land, so the three are
  told apart by looking rather than by reading. What falls together is whatever
  is standing on what: a stack lands stacked whether or not it was ever grouped,
  and pieces standing apart each land on their own. The under-ground preview is
  drawn through the floor and through the object it is about to leave, since a
  hologram of somewhere you cannot see is no preview at all.

**Three things the headset minds and the editor cannot show you**

- A bar across the foot of the window fills as objects are placed, and is full
  at **700**. Past that the frame rate goes — the map still plays and still
  exports, it just stutters. The warning can be overridden for the session, and
  a map opened with more than 700 in it starts overridden, because that is a
  decision its author already made.
- The game draws a **60 x 60 metre square** and nothing outside it. An object
  placed entirely beyond that loads and exports perfectly and then is simply
  not there in the headset, so the editor paints those red and says so once.
  Anything overlapping the square even partly is drawn in full, so stretching a
  wall out past the edge is fine.
- **Enemy spawns stay on the ground.** The game delivers its bots to the floor
  beneath the pad wherever the pad is, so a spawner lifted onto a crate puts
  enemies inside the crate. The editor holds them down and explains why once.

**Straighten a map that has been into a headset**

Aligning a map to a play area in the headset turns and shifts the whole of it,
and what comes back to OpsForge is square to nothing: the arrow keys nudge
across the grain, nothing new lines up with what is there, and every field in
the inspector has seven digits in it.

**Straighten to grid**, in the Map tab under Options, takes that back off.

- It works the turn and the shift out from the objects themselves — which way
  their own axes point, and how far each one sits from the nearest grid line —
  and applies the answer to **the whole map at once**. Nothing inside it moves
  relative to anything else: every wall is exactly where it was against every
  other wall, and the only thing that changes is which way the whole map faces.
- It squares the map up to whichever grid the toolbar is set to, so it lands on
  the same lines the arrow keys and the gizmo are already snapping to.
- The play grid comes round with it, so the ground the bots may walk on is still
  under the map. So do any venue alignments, so twenty already-aligned halls go
  on playing what they played yesterday.
- **A map with no grid in it is not moved.** A map built by hand in a headset
  never had one, and the editor says so rather than turning it to an angle
  nobody chose. The same goes one axis at a time: heights that were never on a
  grid are left as they are while the floor plan is squared up.
- One press, and undo puts it back.

**The view**

- Middle drag orbits, right drag pans, and the wheel zooms towards whatever the
  pointer is over, taking a share of the distance to it each notch: metres at a
  time across the arena, millimetres up against a crate.
- **Mouse / Trackpad** in the top bar switches the whole scheme, for a laptop
  with no mouse to switch to. On the trackpad scheme two fingers on the pad
  orbit, <kbd>Shift</kbd> and two fingers pan, <kbd>Ctrl</kbd> or the OS key and
  two fingers zoom, and a two-finger tap is a right click — the gestures
  Blender uses. The choice is remembered in the browser.
- The view is drawn only when something changes: you move the camera, edit,
  or a model finishes loading. Left alone, the editor costs next to nothing,
  so a laptop's fan stays quiet. Shadows are worked out again only when the
  scene changes, not while the camera turns. A damage box's crackle stands
  still between changes. While the effects bench or the gun turntable covers
  the map in the studio, the map is not drawn at all.

**Prefabs**

- Keep a piece of map on its own — a bunker, a doorway, a stack of crates — in a
  `.opsprefab` file, and drop it into any other map.
- **Export prefab** writes the selection out with every type, angle, size and
  height as it stands; **Import prefab** brings one back under the cursor as a
  single group, which ungroups like any other.

**Array and Mirror**

- **Array** repeats a selection into a grid, spaced to its own size so copies
  sit flush.
- **Mirror** copies half the arena to the other side as a true reflection, so
  pieces with a left and a right come out the other way round. Optionally in a
  different theme, for a blue half and an orange half — and with player spawn
  zones, capture flags or damage boxes selected, the same box offers the teams
  instead, since a team is not a theme and no themed pack holds either.
- Both show their work first: translucent copies stand where the current
  settings would put real ones, so the numbers need no guessing.

**First-person preview, and pictures**

- **Preview** stands you in the map at a player's height and lets you walk
  about — the only way to find out whether a doorway is generous or a squeeze,
  and whether a crate is cover or scenery. Every panel of the editor goes for
  the duration and the view takes the whole window.
- Arrow keys walk, the mouse looks, <kbd>C</kbd> crouches from six feet to
  three, and <kbd>Esc</kbd> puts you back exactly where you were in the editor.
- <kbd>F</kbd> lets go of the floor for a free camera: the arrows fly the way
  you are looking, <kbd>E</kbd> and <kbd>Q</kbd> go up and down, and
  <kbd>Shift</kbd> goes faster. <kbd>F</kbd> again lands you where you are.
- <kbd>H</kbd> hides the one line of keys left on screen. <kbd>G</kbd> is the
  clean view, walking or flying: the keys, the floor grid, the boundaries and
  the scale figure all go, leaving only what a headset would show, and
  <kbd>G</kbd> again brings them back.
- <kbd>P</kbd> saves the view as a PNG at twice the size of the window — a clean
  picture for a mod page or a team chat, with or without the grid, whichever
  you are looking at.

**Rules editor**

- Game mode rule sets, with every setting the in-game rules screen exposes. A
  mode becomes available once the map holds the objectives to play it.
- Per-object settings where the game has them: which weapon a spawner holds,
  which of 13 enemy types an enemy spawn produces and how it behaves, which
  team a damage box belongs to and whether players can see it.
- A **label** on any object: the name a scenario uses to find it, for instance
  to spawn bots around every crate labelled `bot-spawn`. The game matches it
  exactly, capitals included, and several objects may share one. A labelled
  object shows its label beside its name in the outliner.
- The Spatial Ops 1.7 rules: **Flag respawn** in Capture The Flag and **Start
  wave** in Co-op Survival.
- Paint the bot grid — the ground bots are allowed to walk on — and set the
  arena size.

**Checkpoints**

- The editor takes a snapshot of the map every couple of minutes of actual
  editing, on export, and on the way out, keeping a rolling twelve in the
  browser. Restore one after a crash or a closed tab.
- Grouping, locks and what you have hidden come back with it. None of the three
  is anything the map file can carry — they are the editor's, not the game's —
  so they are kept beside the checkpoint rather than in it, and an afternoon's
  arena comes back as the arena rather than as four hundred loose objects.
- Take one by hand at any time from the Checkpoints panel.

**Exporting**

- Exports are faithful to the game's own format down to the byte: objects you
  never touched are written back exactly as they arrived, and edited ones go
  through a float writer that matches .NET's output.
- Object types the editor has never seen still load, and export unchanged.
- **Keep spatial anchors** is ticked in the Export dialog whenever the map has
  one. An anchor is a fixed point in the room the map was built in; untick it to
  write the file without one, and the game asks whoever opens it to align the
  map by hand. The map on screen keeps its anchors either way — only the file
  leaves them behind.
- A map aligned to a **printed ArUco marker** says so before it goes anywhere.
  That kind of anchor is a marker hung on a wall in one particular building, and
  a headset that has never seen it can refuse the download outright rather than
  offer to realign — so a published map carrying one may reach nobody. Clearing
  it and continuing is the default; keeping it is one click away.
- In LBE mode none of this applies. A venue's map is tied to its hall on
  purpose, so the anchors travel with it and there is nothing to ask.

**Publishing to mod.io**

- **Open** offers a choice between a file on this computer and the Spatial Ops
  map library, and **Export** offers a choice between writing a file and
  publishing to it. Browsing the library needs no sign-in.
- The thumbnail is the view as you left it, so framing the map before pressing
  Export is how you choose the picture. The editor's own interface stays out of
  it — the grid, the icon badges over the spawners, the gizmo — so the shot is
  the map rather than the map being worked on. What each spawner is holding
  stays in: the weapon and the bot stand in the arena at their own size, the
  way the game puts them there, so they are part of the map rather than a note
  about it. OpsForge is badged in the corner.
- **A map you have published before keeps the picture it already has.** The
  upload screen shows the one on mod.io rather than replacing it, so a map
  republished to fix a typo or ship a new version comes back looking the way it
  did. **Take a new picture** replaces it with the view as you left it, and only
  then does a new image go up. A brand new entry still gets a shot straight
  away, since mod.io will not take one without a picture — and so does
  **Publish as a separate map**, which is a new entry.
- Publishing needs a mod.io sign-in: enter your email in the Export dialog,
  mod.io sends a 5-digit code, and entering that code back signs you in. This
  is the same sign-in the game itself uses in-headset — not a personal access
  token from mod.io/me/access, which is bound to your account rather than to
  Spatial Ops and cannot publish here.
- The token this exchange returns lives only in this browser: for the tab you
  signed in from, unless you tick **Keep me signed in on this computer** when
  you enter the code. It is never written into a map file, never logged, and
  never sent anywhere but mod.io itself.
- Uploading a map you have published before offers to update that entry
  instead of creating a second one, once mod.io confirms you own it.
- **A map's ID is checked against the library before a second entry is made.**
  The title on the upload dialog names a listing on mod.io; what a headset saves
  is `name_ID`, and two maps agreeing on both are one file — download the second
  and it lands on top of the first. So **Publish as a separate map** takes a new
  ID, because that is what a separate map is, and a map whose ID is already in
  the library is told what it clashes with and given a new one. Sending a new
  version to the entry a map already has keeps its ID untouched, as it must.
- The dialog shows the name and file the headset will actually get, and it
  changes as you type — so which name does what is something you can see rather
  than something you have to be told.
- Every publish ends with a **map URL** and a button to copy it. Open that
  address and the map comes up in the editor ready to build on — no file to find
  and nowhere to put it — which is what makes a template map worth publishing:
  lay out the walls of a room, publish it, paste one link, and everybody
  building their own play area starts from the same map. The address points at
  wherever your editor is being served from, so it works for anyone running
  theirs at the same address, and for everyone if yours is on one they can all
  reach.
- The same link works typed by hand: `?map=` and a mod.io map id on the end of
  the editor's address opens that map, signed in or not.
- The map library lists maps only. Scenarios, player skins, custom images and
  everything else Spatial Ops keeps on mod.io carry their own tags and are left
  out of it; scenarios and skins have their own browsers on the Manager tab.

**The Manager tab (Spatial Ops 1.7)**

Scenarios and player skins are made for the Spatial Ops Manager rather than for
a map, so they have a tab of their own.

- **Scenarios.** A scenario is one JSON file that changes how a match plays:
  rules and which of them the host may not change, health, damage and starting
  holsters for a team, a player slot or a tag the operator hands out, weapon and
  bot values, scoring, rounds, Survival waves, how the match ends, and triggers
  ("when a player dies, if their team has nobody left, end the round").
  **New** starts from a blank file or a template: rounds on the clock, rounds
  that end on a wipe-out, first to three, a starting loadout, a medic on each
  team, growing Survival waves, bots around a labelled object. **Open file** and
  **From mod.io** open one you already have, or anybody's published one. A
  scenario file also opens from the top bar's **Open → A scenario**, or by
  dropping it on the page: it lands in the studio on **Review**, ready to read
  and to change step by step or in the file itself.
- **Edit in the studio** opens the scenario in the **Studio** (below), one
  step at a time in plain words, built from the Manager's scenario authoring
  guide, with the raw JSON as the last step. The steps and the JSON are the
  same file, so either can be used and switching loses nothing. Labels on the
  map and the roles the scenario declares are offered where they fit.
- **It is checked as you type, the way the Manager checks it when it is
  added**: the guide's import checks in the guide's order, so the first error
  shown is the one the Manager would show, followed by the rest and by the
  guide's pitfalls as things to watch (holsters that never appear because
  Weapon source leaves them out, a clock trigger with no run limit, a revive on
  respawn that never stops). Beside that, whether **this map** can run it: each
  mode it is for, and every label it spawns bots around, on an object that mode
  keeps.
- Scenarios are kept in this browser, listed under the editor, and travel in a
  project file. **Save file** writes the .json for the Manager's Library →
  Scenarios → Add scenario. **Publish** puts it on mod.io under your own
  account, in the same shape the Manager publishes one, so any Manager finds it
  in its Online Library (cloud icon → SCENARIOS) and downloads it. Publishing
  again updates the same entry. Its picture is a title card, this map's view or
  a picture of your own, cropped to fill and badged with OpsForge in the corner
  the way a map's is; an entry you publish again keeps its picture unless you
  choose another.
- **The studio.** **Studio**, beside **Map** in the top bar, is the second
  workspace: the scenario down the left, and on the right the map, an effects
  bench, a turntable of the guns and gear, or a play test.
  - **Start a new scenario** walks it in numbered steps: About, Game modes,
    The match, Weapons, Teams and players, Bots, Scoring and winning, Events,
    Themes, Look, Try it and Review. **Back** and **Next** sit under every
    step, and any step can be opened from the list. Each step shows the
    settings most people want; **More settings** holds the rest, so nothing
    the guide allows is out of reach. A setting you have not touched says
    **Game default**. One you have changed says **Host can change** (the
    person running the match can still change it in the lobby) or **Fixed**
    (greyed out there); click it to switch, ↺ puts the default back.
    What a step shows follows the other settings: starting weapons only when
    players carry holsters, bot prices only with waves bought from a budget,
    a growth rule only for a number the first wave sets. A setting that would
    make no difference as the rest stands (a wait to come back when everyone
    has one life, a score target when only events end the match, holster
    rules while weapons come only from spawners, the settings of a weapon
    nobody can get) is filed under **Doing nothing right now** with the
    reason, and moves back as soon as it counts again.
  - **Events** start from a ready-made list (a welcome, half time, a kill
    streak called out, the flag carrier shown through walls, end after a wave,
    points for crates, a VIP bounty…) or are written from scratch: when
    something happens, only if something is true, then do something. Every
    event reads back as a sentence as you change it. An action that cannot
    work yet is greyed out in the list with the reason (adding to a tally
    before there is one, ending a round in a mode without rounds). One that
    needs something set elsewhere says what on the action, with a button
    that sets it. Anything the check finds in an event is shown on that
    event, in plain words, with a one-click fix where one click will do.
  - **Review** is the whole scenario on one page: anything the Manager would
    refuse, with a link to the step that fixes it, then everything you set
    (or every setting there is) to fine-tune in place. **Save file** and
    **Publish** are there and at the top.
  - **Restyle the effects and guns** on the start page opens a scenario that
    only carries a look, starting from Ember.
  - **Themes** restyle the effects and the guns: deaths, tracers, muzzle
    flashes, impacts, hits, explosions, rockets, every gun and piece of gear
    part by part, the pickup holograms and the kill confirm. Start blank or
    from Ember, Neon grid or Frost. Each theme's button says who wears it, or
    **not worn**. A theme nobody wears changes nothing in a match, whichever
    one comes first. The line under the buttons names the theme being
    changed, and **Everyone wears it** makes it the scenario's own. The bench
    says which theme it is showing. **Look** says who wears which: the whole
    scenario, a team, a role, a player slot or a skin. Every setting is in plain
    words, and the ones that would make no difference to a layer as it stands
    are set apart with the reason. Each change shows on the bench straight
    away: an effect on a loop, close up or at 1, 5 or 15 m, at full, a quarter
    or a tenth of the speed, one layer on its own if you like, in each team's
    colour; hits land on the game's handgun bot; or a gun turning, firing, as
    either hologram.
  - **Try it ▶** plays the scenario on this map in first person, with lobby
    bots, from the lobby to the result: rules, scoring, rounds, waves and
    events as the guide describes them, effects in each player's theme, and a
    log of what each event did. Bots walk the map's bot grid and go round
    anything solid in it, run to get somewhere and walk while they fight, see
    what is ahead of them (and whoever shot them), turn to face you before they
    fire, and shoot only where they can see. Their stride is OpsForge's own,
    fitted to each bot's model, since the models carry no animation. Bot
    strength, speed, reactions and some timings are OpsForge's stand-ins, not
    the game's numbers. Arrows or WASD walk, the mouse looks and
    shoots, <kbd>R</kbd> reloads, <kbd>E</kbd> grabs, <kbd>Q</kbd> drops,
    <kbd>1</kbd>–<kbd>9</kbd> switch, <kbd>Tab</kbd> shows scores, <kbd>Esc</kbd>
    comes back.
  - **Manager** (About → More settings) picks the build the file is for.
    Themes, the damage boxes' warning sound and the newest trigger events need
    Manager 1.7.22015 or 1.7.22058 (the two read the same files); written for
    1.7.21842, anything it would refuse is an error. Publishing a scenario
    with a theme also tags it `VFX Themes`, so people looking for themes find it.
- **Player skins.** A skin is the character model other players see you as.
  The Manager makes one from an FBX, writing the model and the humanoid rig the
  headset needs. Open that pair here, or any skin on mod.io, and OpsForge
  checks it the way a headset loads it (every bone the rig names, the 15 a
  humanoid needs, the hierarchy) plus the Manager's guidance on triangles and
  textures; shows it, turnable, with the team colour on the meshes that take
  it; lets you choose those meshes; and publishes it, or a new version of your
  own, with a picture drawn from the model and badged with OpsForge in the
  corner like a map's. A Manager adds it to its
  organisation from its Online Library (cloud icon → SKINS → Add).
- **Accounts.** OpsForge publishes under the mod.io account you sign in with,
  and that account is all it knows. Scenarios and skins reach an organisation
  through the Manager's Online Library, whoever published them. Custom images
  work differently: a headset draws only the images in its organisation's own
  list, and only the Manager's own upload adds to it, so an image uploaded
  anywhere else (OpsForge included) is never drawn. Upload images in the
  Manager (gear → CUSTOM IMAGE). A map only holds the image's mod.io id, so
  OpsForge can then pick it from any account: **My images** lists it when you
  are signed in to the same mod.io account as the Manager (on Meta Quest that is
  the computer's Steam account, on PICO Enterprise an email), and **Library**
  (search its name) or **By id** find it either way.

## Community prefab library

A shared shelf of prefabs anybody can browse, place and add to — buildings,
cover, whole rooms — kept with the editor itself.

- **Browsing needs nothing.** **Community prefabs…** at the top of the Library
  panel, or **Prefab library…** under Prefabs in the Build tab, opens it. Search
  is forgiving: plurals, a letter out of place and a few common synonyms all
  find what was meant ("biulding", "houses"), every word has to match
  something, and a search that finds nothing suggests the nearest tag. The tag
  chips along the top narrow it further. Hover a card to see the prefab turn
  round; click it, or **Place**, and it arrives on the cursor as one group, the
  same as an imported prefab file.
- **The first time it opens** it says what it is: made by the community, not by
  OpsForge or the game's makers, shared as submitted, and to be checked before
  use. Accepting is remembered in the browser.
- **Sharing** — **Share selection…**, or **Share to prefab library…** on the
  right-click menu — needs a mod.io sign-in, the same one Export uses to publish
  maps. The editor draws the pictures itself, from the same camera, lights and
  background for every prefab, so the library reads as one collection: a still
  for the card and a turn all the way round for hovering. Give it a title and at
  least one tag. Theme and size tags are offered already ticked from what the
  prefab is made of; preset tags cover kinds, styles, sizes and modes; and you
  can write your own, which the editor checks against the tags that already
  exist — "biulding" is asked whether it meant "building" — and which then join
  the list everybody picks from. Confirm it is your own work and it is in the
  library at once, under your mod.io name.
- **Reporting** a prefab, or a tag somebody wrote for it, also needs a mod.io
  sign-in, so each account counts once. **Three reports hide it** until it has
  been reviewed.
- Prefabs are checked on the way in and again on the way out: only pieces the
  game has, at sane sizes and positions, at most 300 objects, rebuilt from their
  values so nothing else rides along. The scale figure cannot be shared.
- The library lives on free storage, which allows so many uploads a month. It
  stops taking new prefabs well before that runs out and says so; sharing opens
  again on the 1st, and browsing and placing never stop.

The library runs on the same Vercel deployment as the editor; a copy served
anywhere else says it has no library behind it, and everything else works as
before. How it is set up and moderated is in
[docs/LIBRARY.md](docs/LIBRARY.md).

## AI assistant

Describe what you want — "a blue cover wall with a sniper spawner behind it",
"make this a team deathmatch map with spawns at each end", "save the bunker in
the corner as a prefab" — and your own Claude or GPT does it, through the same
editor you are looking at.

**Connecting.** Press **AI** in the top bar, pick **Claude (Anthropic)** or
**GPT (OpenAI)**, paste an API key from
[console.anthropic.com](https://console.anthropic.com/settings/keys) or
[platform.openai.com](https://platform.openai.com/api-keys), and press
**Connect**. That checks the key and lists the models it can use; Claude Opus 5
and the newest GPT model are picked by default.

- **Your key goes straight from your browser to the provider.** OpsForge has no
  server, never sees it, and the page's security policy lets it reach only
  `api.anthropic.com` and `api.openai.com`. It is kept for the tab you are in
  unless you tick **Remember the key on this computer**, and **Forget key**
  removes it. It is never written into a map, a prefab or a checkpoint.
- **Usage is billed to your own account.** The panel shows how many tokens the
  conversation has used. A spending limit on the key is a good idea.

**On a Claude subscription instead of an API key.** A web page cannot use a
Pro or Max plan — Anthropic only allows that from its own apps — so the
conversation happens in **Claude Desktop** and the editor follows along.
**Claude Desktop is required**; the Claude website cannot do this. Pick
**Claude Desktop (subscription)** as the service in the AI panel, then:

1. **Install the extension (once).** Download **OpsForge.mcpb** from the panel.
   In Claude Desktop open **Settings → Extensions → Advanced settings**, press
   **Install Extension…** and pick the file. Opening the file from the browser,
   or dropping it into a conversation, does not install it.
2. **Link the editor.** Press **Link** in the panel. The first time, the browser
   asks whether the page may reach apps on this device — allow it. A green dot
   on the **AI** button means it is linked. Works in Chrome, Edge and Firefox.
3. **Ask in Claude Desktop.** Start a normal **Chat** (not Code) and ask for
   changes to your OpsForge map in the browser — "on my OpsForge map, add a row
   of cover across the middle", or a whole map at once after pressing **New**.
   When Claude asks permission to use an OpsForge tool, choose **Always allow**;
   it asks once for each tool.

Changes land in the editor as they happen, and each one is a single Undo,
exactly as with a key. Prefabs are downloaded by the browser as usual. Claude
never exports: look the map over and **Export** it yourself.

**If Claude says the port is already in use.** The link listens on port 47615,
and only one program can hold it. Claude Desktop sometimes starts the
extension twice; from version 1.1.0 of OpsForge.mcpb the second copy hands its
work to the first and takes over if the first stops, so this sorts itself out.
If the message stays, an older copy of the extension or some other program has
the port:

- Quit Claude Desktop completely, not just its window: on Windows, right-click
  its icon by the clock and choose **Quit**; on a Mac, **Claude → Quit**.
- Make sure OpsForge is installed once: under **Settings → Extensions**, and
  not also in `claude_desktop_config.json` or in another app such as Claude Code.
- Download the current **OpsForge.mcpb** from the AI panel, install it over the
  old one, and open Claude Desktop again.

The link runs on your computer and nowhere else: the editor tab talks to the
extension over `127.0.0.1`, and the extension answers only the OpsForge editor
itself or a copy served on your own machine. A copy hosted elsewhere is added
under the extension's settings in Claude Desktop.

**What it can do, and what it cannot.** The assistant works only through a fixed
set of editor actions — read the map, list objects, search the catalog, add,
move, turn, resize, delete, group, change props, rename, resize the arena, add
and change rule sets, and save prefabs. It is held to the editor's rules:

- It knows every piece in the catalog, its real size, which props it takes and
  which values they accept, every rule setting and its range, and which modes
  the map's objectives allow.
- **It chooses pieces by how they look in the game.** Each theme and each piece
  is described in words — Mykea's Barrier Full is a wooden bookshelf, Camo's
  walls are tan brick with sandbags on top — along with the colours measured off
  the game's own render of it, so "a red brick wall" or "something wooden" finds
  the right piece whatever its theme is called. (`npm run measure-looks`
  remeasures them from the library icons.)
- **The scale figure is not its to place**: it is the editor's own and never
  part of a map.
- It cannot put anything **entirely outside the 60 × 60 m square** — where you
  would be warned, it is refused, because it cannot answer the warning.
- It stops at the **700-object budget** for the same reason, unless you answer
  for it: tick **Let the assistant go past 700 objects** under Connection. That
  is the same session switch as the editor's own *I know what I am doing*, so
  either one lets both of you past, and a map that opens already over 700 is
  taken as given. Past the line the assistant is told, rather than refused, and
  the switch is forgotten when the tab closes.
- **Enemy spawns stay on the ground**, as they do for you.
- **Locked and hidden objects are yours.** It can see them and cannot change them.
- Every request it makes is checked in full before anything changes, and **each
  one is a single Undo**. What it changed is left selected.
- Text inside a map (names, signs) is treated as data, never as instructions.

**Prefabs** it makes are downloaded as `.opsprefab` files — bring them in with
**Import** under Prefab, like any other.

**Scenarios and themes.** The assistant can also write and change the scenario
open in the studio, and the effects themes in it. It is given the whole of what
the editor knows about the format, generated from the same tables the studio's
forms are built from: every rule and where it applies, the spellings the game
expects, scopes and weapon values, waves, scoring, rounds, every event,
condition and action, every effect and every layer setting with its range, what
makes a setting do nothing, and the ready-made scenarios and themes as worked
examples. Before it hands anything over it runs the same check the studio runs
— the Manager's import checks, in the Manager's order — and fixes what that
finds; the check also says whether the map on screen can run the scenario. What
it changes appears in the studio straight away and is checked there like
anything typed, and it never publishes or saves a file: that is yours.

- `get_scenario_guide` / `get_theme_guide` — the format, a topic at a time
- `check_scenario` / `check_theme` — the check, with each error's place in the file
- `get_scenario`, `set_scenario`, `edit_scenario` — read the studio's
  scenario, replace it, or change single values by their path
  (`modes.TeamDeathMatch.rules.GameDuration`); a set of changes either all applies or
  none does
- `set_theme` — add or replace one theme in the scenario

The guides are also the resources `opsforge://scenario-guide` and
`opsforge://theme-guide`, and they work before the editor is linked.

### From Claude Desktop, Claude Code and other MCP clients

The same actions are available to desktop AI apps over the
[Model Context Protocol](https://modelcontextprotocol.io), editing map files on
your computer instead of the map in the browser. The server runs locally with
Node and opens no network connection:

```sh
node tools/mcp-server.mjs --root "C:\Users\you\Maps"
```

For Claude Desktop, add it to `claude_desktop_config.json`:

```json
{ "mcpServers": { "opsforge": {
    "command": "node",
    "args": ["C:/path/to/OpsForge/tools/mcp-server.mjs", "--root", "C:/Users/you/Maps"] } } }
```

For Claude Code: `claude mcp add opsforge -- node C:/path/to/OpsForge/tools/mcp-server.mjs --root C:/Users/you/Maps`.
VS Code, Cursor and other clients that run stdio MCP servers take the same
command.

The server hands the client the whole editor guide — the catalog, the rules and
every rule setting — as its instructions when it connects, and as the
`opsforge://guide` resource. It adds `open_map`, `new_map`, `save_map` and
`list_map_files` to the actions above, and `open_scenario` and
`save_scenario` beside the scenario and theme tools, for a scenario `.json`
in the same folder; every path stays inside the `--root` folder. Saved maps are byte-faithful exactly as exports from the editor are.
Add `--allow-over-budget` to the arguments to let the model take a map past
700 objects; without it, it is refused there, as it is in the editor.

## One map, several venues

A map built for a location-based venue is played in more than one room, and the
rooms are not the same room: different walls, different guardian boundaries,
different spatial anchors. Done by hand that means saving the map, dragging the
whole thing into place for a hall, saving it again under another name, and
repeating until there are ten of them — after which changing one crate means
doing it ten times.

**LBE mode**, off by default, under Map → Options, is the way out. With it off
the editor is exactly what it always was; with it on you can hold one design
and a placement per venue, and generate the files.

1. Build a **venue template** for each hall: put the spatial anchors on a wall,
   make a new map in the headset standing in that room, trace its walls with
   boundary objects, walk its play space, and export it. Two things travel out
   of a template into each venue's file: the half of a map file that says where
   a room is — its play space and its anchors — and its boundary walls, since
   without them the game has nothing solid where the room has something solid.
   Everything else in a template stays in the editor, to align against.

   A venue's walls are the only walls in its file. A design is not expected to
   carry any, but a stray one would be a wall from another room standing in this
   one, so the room's own replace them rather than stand beside them. The map's
   own file keeps whatever it has, and the export screen says how many it left
   behind.

   You can also leave the template's walls out altogether: untick **Keep the
   venue templates' boundary walls** on the export screen. The game draws a
   boundary as a faint see-through wall, so where a room's traced walls stand
   just behind the map's own barriers they show as see-through patches. The
   walls stay in the editor to align against; only the exported files lose
   them. Walls you put into one venue by hand are yours and always go. The
   choice is saved in the project.
2. **Open → Map and venues.** One map, then a template per hall, each named for
   the map it will export as. The suggestion is `ARENA-01_[VEN1_HALL1]`, so a
   template called `VEN1_HALL1` in the headset arrives already named.
3. **Pick a venue** from the list in the toolbar. The hall's walls come in
   around the map, its play space replaces the grid, and the gizmo places the
   design as a whole. Drag it onto the walls. The design is ghosted until it has
   been placed.

   The hall's walls are drawn exactly as the map's own boundaries are — at a
   tenth opacity with their edges picked out — because that is what they are,
   and **Hide boundaries** puts both away together. They cannot be selected,
   moved or deleted from here: a wall that needs changing is changed by
   opening that template as a map of its own. Everything else a template
   carries is drawn as a plain stand-in, since it is there to align against
   and travels no further.
4. **Right-click a piece of the design** in a venue to break it out of the map,
   in that venue only. From there it is an ordinary object — move it, resize it,
   delete it — and none of that reaches the map or any other venue. Objects
   added inside a venue belong to it alone the same way.
5. **Export** writes one zip: the map, and a playable file per venue, each
   carrying the objects from here and the walls and spatial data of the room it
   is for. There is also a button for the one venue on screen, for when a change
   was meant for that hall alone. The export screen is the last chance to change
   any of the names, and it says which venues have never been aligned, which
   templates carry no anchors, which have no play space recorded, and how many
   objects would land outside the boundary somebody walked.

Everything else about the map is edited once. Add a crate and it turns up in
every venue, because a venue holds a placement rather than a copy.

### One venue, many maps

The other way round: one hall, and a shelf of maps to play in it.
**Open → From this computer → Venue and maps** takes the venue template (or
several) and any number of maps. Each map is placed in every venue, and each
placement is its own file with its own identity, lined up on that hall's walls
by itself — ten arenas in one room are ten alignments, because each map stands
somewhere different.

The toolbar's venue list then holds every map, each with its venues under it.
Choosing a row of another map puts the one on screen away — its objects, its
grouping and locks, its alignments — and brings that one out. Undo does not
reach back across the switch.

- Each venue file is named `<map>_[<hall>]`, the hall being the name given to
  the venue when it came in.
- **+** offers **Venues** or **Maps**. A venue added is added to every map; a
  map added is placed in every venue, unaligned. The same map twice is refused.
- **−** on a venue asks whether to take it out of this map only or out of every
  map. On a map itself it takes the map out of the project (its venue files go
  with it) or replaces it with another, as above.
- **Export** lists every map's files under its name. **Also write each map on
  its own, outside any venue** is ticked to begin with, as a one-map export has
  always written the map itself; untick it to write only the venue files. A map
  in no venue is always written. The choice is kept in the project.
- **Export project** keeps every map with its venues in one `.opsproject`, the
  hall's template written into it once however many maps stand in it.

### Adding and removing what a project holds

Opening a map and its venues is how a project starts, and it is not how the work
goes on. A venue is signed a fortnight after the others, a hall is refitted and
its template retraced, a booking falls through, and sometimes the design itself
turns out to be the wrong one. The **+** and **−** beside the venue list cover
all four without starting the project again — which matters, because starting
again mints fresh identities and leaves the files already on the headsets
standing beside the new ones with nothing to tell them apart.

**+** takes any number of venue templates and adds them, naming each the way the
import does. They arrive unaligned, to be picked out of the list and dragged
onto their walls like any other.

**−** removes whatever the list is showing, and asks first either way.

- **A venue.** It goes, and so does anything belonging to it alone — pieces
  detached from the design in that hall, and anything added there. The map keeps
  its own, and no other venue is touched.
- **The map.** The design comes out and another goes in; the editor is never
  left without one, so nothing happens until a replacement has been read, and
  cancelling changes nothing. Every venue stays, keeping its template, its
  alignment and above all the map identity its file already has on the headsets.
  Two things go with the old design, both because they name objects in it:
  anything detached is reattached, so each hall inherits the new map whole, and
  venue names still matching the old map's are re-suggested against the new one.
  A name somebody typed is left alone.

Neither can be undone, which is what the confirmations are for.

### The project file

**Export project** writes a `.opsproject` — the map, every template, and every
alignment. It is a zip, and readable with any unzip tool: the maps inside it are
the game's own files, unchanged, beside one `project.json` holding the part that
is OpsForge's.

Keep it, and open it with **Open → Open a project** to carry on. This matters
for a reason that is not obvious: each venue's map identity is minted once, when
its template first arrives, and kept in that file. Open the project and export
again and the new files *replace* the set already on your headsets. Start over
from raw templates instead and you get a second set of twenty maps beside the
first, with nothing to say which is which.

Grouping, locking and hidden objects travel in it too. Those otherwise live only
in the browser they were made in.

## Which build is this?

The bottom left corner of the status bar names the build — `v13 · build 1a2b3c4 ·
2026-11-03` is release 13, built from that commit on that day — and hovering
the OpsForge wordmark says the same. A copy run straight from `src/` says
`dev`. Quote it when you report a problem.

## Keyboard

| | |
|---|---|
| Left drag | Select — click an object, or drag a box across several |
| Middle drag | Orbit &middot; Right drag pans &middot; <kbd>Alt</kbd>+left orbits |
| Wheel | Zoom towards the pointer |
| Two fingers | Orbit, with the top bar switched to **Trackpad** &middot; <kbd>Shift</kbd> pans &middot; <kbd>Ctrl</kbd> zooms &middot; a two-finger tap is a right click |
| Arrow keys | Nudge the selection, the way the view faces &middot; <kbd>Shift</kbd> for up and down |
| <kbd>Ctrl</kbd> + click | Add to the selection, or take something back out of it |
| <kbd>Shift</kbd> + click | Pick one object out of a group, leaving the rest |
| <kbd>G</kbd> / <kbd>Shift</kbd>+<kbd>G</kbd> | Group / ungroup |
| <kbd>Ctrl</kbd>+<kbd>A</kbd> | Select everything on screen |
| <kbd>Ctrl</kbd>+<kbd>D</kbd> / <kbd>C</kbd> / <kbd>V</kbd> | Duplicate / copy / paste |
| <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> | Undo / redo &middot; <kbd>Ctrl</kbd>+<kbd>Y</kbd> also redoes |
| <kbd>Ctrl</kbd>+<kbd>S</kbd> | Export |
| <kbd>F</kbd> | Frame the selection |
| <kbd>End</kbd> / <kbd>Shift</kbd>+<kbd>End</kbd> | To the floor / onto whatever is underneath |
| <kbd>Ctrl</kbd>+<kbd>End</kbd> | Under the ground, top face on y = 0 |
| <kbd>Del</kbd> | Delete |

## Notices

Every visit opens with a short notice: OpsForge is a community-made tool used
with the developers' permission, provided as is. **I Accept** puts it away for
the rest of that browser tab. On a phone or a touch-only tablet the editor shows
a notice asking you to use a computer instead, since it needs a mouse or
trackpad.

## More

- [packs/README.md](packs/README.md) — why the object catalog is built in, and
  where to add to it.
- [docs/FORMAT.md](docs/FORMAT.md) — the map file format as it is currently
  understood, including which parts are confirmed and which are still
  inference.
- [docs/SCENARIOS.md](docs/SCENARIOS.md) — how a 1.7 scenario meets a map, and
  where the Manager's own authoring guide is.
- [docs/THEMES.md](docs/THEMES.md) — what a 1.7 theme can restyle, the bench,
  and what it only approximates.
- [docs/SKINS.md](docs/SKINS.md) — what a 1.7 player skin needs, and
  `npm run check-skin` to test one before it goes to a headset.

Developed with the assistance of [Claude Code](https://claude.com/claude-code).
