# Player skins (Spatial Ops 1.7)

A skin replaces a player's body. The Manager imports a character from an FBX
(Windows or macOS) and turns it into two files, which is what an organisation
keeps and what a mod.io skin mod holds:

- **`skin.glb`**: the model, written by Unity's glTFast.
- **`skin.manifest.json`**: the humanoid rig: which bone is the hips, the head,
  each finger (`humanBones`), the rest pose (`skeleton`), Unity's muscle
  settings, and **`teamColoredRenderers`**, the meshes that take the team
  colour.

In the lobby each player picks a skin. The headset loads the model, builds a
Unity humanoid Avatar from the manifest, drives it with full-body IK, scales it
to the player's height, and moves the holsters and hit areas to the body.

## What a skin needs

What the headset checks when it loads one, and what makes a skin look right:

1. **Exactly one `.glb` and one `.manifest.json`** in the mod.
2. **Every bone the manifest names exists in the model.** The headset stops at
   the first one it cannot find.
3. **A humanoid Unity accepts**: hips, spine, head, and upper arm, lower arm,
   hand, upper leg, lower leg and foot on both sides. Each bone is used once,
   and each sits under the one before it.
4. **Fingers, ideally.** Without them the IK cannot tell which way a hand faces.
5. **A team-colour mesh.** The game sets the base colour of the materials on
   `teamColoredRenderers`, so that mesh's material should be pale or white
   where the team colour should show. A skin with none shows no team.
6. **Metres, Y up, a standing T- or A-pose** with elbows and knees not locked
   dead straight. Mixamo characters meet all of this as they come.

The Manager's help gives the targets (it does not enforce them): about 6,000
triangles and no more than 10,000; textures within about 16 MB of memory (four
at 1024 × 1024, or one at 2048 × 2048); never 4096 × 4096. The check warns past
each.

## Checking one

```sh
npm run check-skin -- "path/to/skin.glb"       # manifest beside it
npm run check-skin -- "path/to/mod folder"     # as a mod.io download unpacks
```

ERROR is something the headset refuses, WARN something that will look wrong,
INFO the cost.

The three downloaded in November 2026:

| Skin | Verdict | Notes |
|---|---|---|
| The Boss (Mixamo) | loads | Arms straight in the T-pose (usually fine); 7 UV sets where 1 is used |
| Warrok (Mixamo) | loads | 12 MB, almost all of it two 2048 px textures |
| Master Chief | loads, risky | Armature scaled ×100 (exported in centimetres); 28k triangles, barely welded; flat colours, no textures |

Two of the three are Mixamo characters, which are free to use in a game but not
to redistribute as assets. Master Chief belongs to Microsoft. Neither is
OpsForge's to ship or recommend.

## On mod.io

A skin mod is tagged `PlayerSkin`, holds a zip of `<name>.glb` and
`<name>.manifest.json`, and carries no metadata blob. The Manager publishes one
when it imports an FBX; another organisation adds it from Library → cloud icon
→ SKINS → Add. Only the mod.io account that published a skin can update or
archive it.

## In OpsForge

Manager tab → **Check or publish a skin**. Open a .glb with its manifest (or a
zip of both), or any skin on mod.io, and OpsForge:

- checks it with `src/skin.js` (the same checks as `npm run check-skin`);
- shows it in its rest pose, turnable, tinted blue or orange on the meshes that
  take the team colour;
- lets you choose those meshes, rewriting only `teamColoredRenderers` in the
  manifest (the Manager's "Meshes colored by team");
- downloads the pair, or publishes it (a new version of your own entry, or a
  new entry) with a picture drawn from the preview, as the Manager draws one,
  with OpsForge in the corner as on a map's picture.

It does not import FBX. The manifest is a Unity humanoid Avatar description
that only the Manager writes, and a rig the headset cannot build is a skin that
does not load. Make the skin in the Manager; check, adjust and share it here.

