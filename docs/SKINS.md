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

Spatial Ops publishes no polygon or texture limits. Eight bodies on a Quest is
the real budget: about 20,000 triangles, 2048 px textures and under 8 MB per
skin are comfortable. Those are guidance, not rules the game enforces.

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

## In OpsForge

Not yet. The natural place is the editor's Scale Figure, which could wear a skin
so a map can be judged at a real player's size. That needs only the GLB, which
three.js loads as it is.
