# Themes (Spatial Ops 1.7)

A theme restyles a match's effects (a player's death, the tracer, muzzle flash
and impact of every shot, body hits, explosions, the rocket's trail and
ignition) and the look of the guns, the gear, the pickup holograms and the
kill confirm. It changes looks only: no sounds, pictures, text or lights, and
nothing about how the game plays. A theme lives inside a scenario file, under
a name, and a scenario says who wears which. It needs **Manager 1.7.22015**;
an earlier Manager refuses the file.

**The reference is the Manager's own theme authoring guide**, published at
<https://manager.spatialops.com/help/scenario-guide/1.7/theme-authoring-guide.md>
and installed beside the scenario guide. OpsForge follows the copy updated
2026-12-07. Its format is fixed, and OpsForge checks it. Its look advice is
advice, and OpsForge shows it as tips without enforcing it.

## In OpsForge

Open a scenario in the **Studio** (see [SCENARIOS.md](SCENARIOS.md)).

- **Themes** holds the scenario's themes. **+ New theme** starts one blank or
  from a starter (Ember, Neon grid, Frost). Each has a name, a size meter
  (a theme is refused over 64 KB), **Duplicate** and **Delete**.
- **Effects**: each effect is a list of up to 8 layers, and a layer is
  particles: where they are born, how they move, what they look like. A layer
  can start from one of the guide's templates and change only what it needs.
  Effects have variants (a bot's death, a headshot, the impact on metal or
  glass, each gun's tracer and flash, each kind of explosion). The bars
  measure each effect against its budget: particles, and the area they cover.
- **Palette**: up to 16 named colours the layers can use. `team` is the team
  colour of whoever the effect belongs to.
- **Shapes**: up to 8 sprite shapes of your own, drawn from lines, circles and
  polygons that add, cut or keep. Each shows at full size and at the size it
  reads from 15 m away.
- **Patterns**: up to 4 tiling patterns for the guns' and gear's surfaces.
- **Surfaces**: every gun and piece of gear, part by part (finish, colour,
  shine, pattern), an edge glow and tint, the ammo counter, the two pickup
  holograms and the kill confirm. "All guns" and "All gear" set every one; a
  single item goes over that.
- **JSON**: the theme as text, the same theme as the forms.

**Look** says who wears what. In order, the first that applies wins: a skin's
theme, then the player's own slot or tag, then their team, then the
scenario's theme. A name can also point at a theme in another scenario the
Manager holds; OpsForge cannot see it and says so.

**The check** runs on every edit and finds what the Manager would refuse: a
key, value or name it does not know, a limit passed, a colour or shape that is
not defined. What the game would quietly change is a warning: an effect over
its budget is thinned to fit, and the bench plays it thinned and says by how
much. A death with no sign that reads from 15 m is a warning too.

## The bench

The right half of the studio previews the theme being edited.

- **Effects** plays one effect, or one variant, on a loop: as each team's
  colour or neutral, slowed down, from the shooter's place, from the side, or
  at 1, 5 or 15 m.
- **Guns & gear** turns each gun and piece of gear on a turntable, dressed in
  the theme, as the model or as either hologram. **Fire** shoots it with the
  theme's tracer, muzzle flash and impact; **Kill confirm** shows that.
- **Play test** plays the whole scenario on the map, effects included.

What the bench draws is OpsForge's reading of the guide, not a capture from a
headset. The particles follow the layer's numbers closely. Finishes, patterns
and holograms only approximate the game's shaders. The team colours are
OpsForge's picks (blue `#2F8BFF`, orange `#FF7A1A`, neutral `#FFE2B6`), because
the game's exact effect colours are not published. The templates are
OpsForge's own table, rebuilt from what the guide says each one is, so a layer
that names a template is close to the game's but not identical.

## On mod.io

A theme travels inside its scenario, so publishing the scenario publishes it
(see [SCENARIOS.md](SCENARIOS.md), *On mod.io*). A scenario with a theme also
gets the `VFX Themes` tag. The Manager does not read the tag, but people
looking for themes do. Updating an entry that lacked it adds it.

`src/themeschema.js` is the guide as data, `src/themecheck.js` the check,
`src/themesdf.js` the shapes and patterns, `src/themestarters.js` the
starters, `src/themeui.js` the forms, `src/vfx.js` the particles and
`src/themestage.js` the bench.
