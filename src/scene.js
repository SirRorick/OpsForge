// ---------------------------------------------------------------------------
// Viewport
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ComboGizmo } from './gizmo.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { geometryFor } from './placeholders.js';
import { drawWordmark } from './wordmark.js';
import { defFor, modelUrl, iconUrl, sameShapeFamily, damageBoxVisible } from './catalog.js';
import {
  WEAPON_ICONS, WEAPON_ANY, WEAPON_MODELS, WEAPON_HOVER, parseWeapons, longestWeapon,
  ENEMY_ICONS, ENEMY_MODELS, ENEMY_TYPES, ENEMY_ANY, parseEnemyTypes,
  BOUNDARY_PACK,
} from './packs.js';
import {
  convertPosition, unityEulerToQuat, quatToUnityEuler, MODEL_YAW, DEG, wrap360,
  frameFromPlacement, placementFromFrame,
} from './unity.js';
import { decodeNavCloud, navGridFits, NAV_SPACING } from './format.js';

// Scratch, so reading a pose out of the design frame does not allocate a
// matrix per object per export. `designPose` is the only user.
const _designMat = new THREE.Matrix4();
const _designQuat = new THREE.Quaternion();

const ACCENT = 0xe8c547;
const CYAN = 0x4ec9e0;
const ALARM = 0xd8352a;
// Gunmetal, for the weapon a spawner holds. See `_loadWeapon`: the game's
// preview prefabs carry no art at all, so the mesh is its own and the colour
// is the editor's.
const WEAPON_TINT = '#9aa5ae';
// What a weapon prefab's `Visuals` carries besides the weapon. See
// `_weaponPart`, which is the only place this is used and where each of these
// is accounted for.
const WEAPON_KIT =
  /attachment|LOD[1-9]|ModelLODs|SlotMagazine|ReloadMagazine|MagazineReload|ReloadRocket|SpeedLoader|Highlight|HealthCounter|Image_|Instruction|(^|\/)Mesh$/i;

// -- the square the headset draws --------------------------------------------
// Sixty metres on a side, centred on the origin, and the Arena boxes in the
// World tab cap X and Z at exactly that. What is new here is what happens
// outside it: an object placed entirely beyond the square loads, exports and
// reads back perfectly, and then does not appear in the headset at all.
//
// Entirely is the word. A piece that starts inside and is stretched out past
// the edge is drawn in full, so the test is whether *any* of an object's box is
// still within the square — not whether all of it is. Height is not part of it;
// only the floor plan is bounded.
export const PLAYABLE_SIZE = 60;
const PLAYABLE_HALF = PLAYABLE_SIZE / 2;

// -- the camera gestures -----------------------------------------------------
// A mouse and a trackpad ask for the view to move in quite different ways, and
// both of them arrive as `wheel` events. See `_initWheel` for how the two
// schemes are told apart, which is not something the browser can help with.
const WHEEL_LINE = 16;           // a notch reported in lines, in pixels
const WHEEL_PAGE = 400;          // ...and one reported in pages
// How long a gap in the stream ends a two-finger gesture. A pad reports every
// frame or faster while the fingers are down, so several frames of silence is
// the fingers having stopped rather than a slow drag — and anything shorter is
// still the same gesture, including the coasting tail some pads send on after
// the fingers have lifted.
const PAD_IDLE = 140;            // ms

// -- the preview walkaround --------------------------------------------------
// A map is built from above and played from inside it, and those are not the
// same map. A doorway that looks generous in plan is a squeeze at eye level; a
// crate that reads as cover from a bird's seat turns out to hide nothing. So
// the editor can put you on the floor at a player's height and let you walk
// about, which is the only way to answer either question.
//
// Feet, because the sizes here were given in feet and the arithmetic is easier
// to check against the intent than 1.8288 would be.
const FOOT = 0.3048;
const EYE_STANDING = 6 * FOOT;
const EYE_CROUCHED = 3 * FOOT;
const WALK_SPEED = 1.5;          // m/s, an unhurried walk
const WALK_EASE = 0.13;          // seconds to reach it, and to lose it again
const CROUCH_EASE = 0.12;        // seconds to drop to a crouch, and to rise
const BOB_HEIGHT = 0.016;        // metres, peak to middle: a suggestion of gait
const BOB_STEPS = 1.9;           // paces per second at full speed
const LOOK_PER_PIXEL = 0.0022;   // radians of turn per pixel of mouse
const PITCH_LIMIT = THREE.MathUtils.degToRad(85);
const PREVIEW_FOV = 70;          // wider than the editor's 50: a face, not a lens

// The arrows are what the prompt promises. WASD is here as well because a hand
// already on the left of the keyboard for C will reach for it, and a walkaround
// that ignores W is a walkaround that feels broken.
const PREVIEW_KEYS = {
  ArrowUp: 'forward', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'forward', s: 'back', a: 'left', d: 'right',
  // Free camera only: straight up and down, and a burst of speed. Walking
  // ignores all three — a player in the room has a floor under them.
  e: 'up', ' ': 'up', q: 'down', Shift: 'fast',
};

// The free camera is for looking at a map rather than for standing in it —
// lining up a picture, checking a roof from above — so it moves faster than a
// walk and leaves the floor behind. Not below it, though: the underside of the
// ground plane is not a view anybody wants a photograph of.
const FLY_SPEED = 3.5;           // m/s
const FLY_FAST = 3;              // Shift multiplies by this
const FLY_FLOOR = 0.05;          // lowest the camera goes, metres

/**
 * The half turn every mesh carries relative to the map's own frame — see
 * MODEL_YAW in unity.js, which explains where it comes from.
 *
 * It matters here because the pivot the gizmo drives has to be in the *map's*
 * frame, not the mesh's. Left in the mesh's, an unrotated object's own +X
 * points along world −X, so the scale cube for X sat on the opposite side of
 * the gizmo from the X arrow, and the array tool stepped backwards along its
 * own axes. Turning the pivot by the same half turn and letting `attach` push
 * it down onto the mesh cancels both: the object's world transform is untouched
 * (a half turn about Y commutes with any diagonal scale), and every axis the
 * editor draws now means what the map file means by it.
 */
const MAP_FRAME = new THREE.Quaternion().fromArray(MODEL_YAW);

/**
 * A half turn about the object's own Y, as mirroring uses it — the same number
 * as `MAP_FRAME` and nothing to do with it. That one is a frame conversion
 * between the map file and the mesh; this one is a piece being turned round to
 * face the other way. Two things that happen to be the same rotation.
 */
const HALF_TURN_Y = new THREE.Quaternion(0, 1, 0, 0);

// -- prefab meshes -----------------------------------------------------------
// A missing asset is normal, not an error, so each one is mentioned once.
const warnedModels = new Set();

// `vfx` covers the runtime effects the spawners carry: the weapon spawner's
// SpawnBoxVFX holds a single-sided LightQuad two metres by four, which reads as
// a pane hanging in the air that vanishes when you orbit past it.
// `*Hologram` is included on the evidence of the meshes themselves: every one
// is a shell of the object it sits on, a centimetre proud of the
// surface and wearing MATTerminalSpawn, which carries neither a texture nor a
// colour. HandgunBotSpawnerHologram inside EnemySpawnPoint looked from its name
// like the exception — a preview of the bot that spawns there — and was kept
// for a while on that reading. It is not: it measures 1.08 x 0.30 x 1.08
// against the pad's 1.06 x 0.29 x 1.06, so it is the pad's own shell, and being
// colourless it took the catalog's red and hid the textured pad underneath it.
// The prefab's BotPreview node holds no mesh at all; the figure is a separate
// prefab, loaded by `_refreshFigure` below.
const FURNITURE = /manipulator|collider|hologram|ghost|outline|lockspawner|vfx/i;

/** True when the node, or any ancestor, is editor furniture rather than art. */
function isFurniture(node) {
  for (let n = node; n; n = n.parent) {
    if (FURNITURE.test(n.name || '')) return true;
  }
  return false;
}

const lowerLod = (node) => /_LOD[1-9]\d*$/i.test(node.name || '');

/** Is this an invisible wall? Asked by the Hide Boundaries switch. */
const isBoundary = (def) => def?.pack === BOUNDARY_PACK;

/**
 * Narrow a prefab's parts to the ones the catalog says are the object.
 *
 * `isFurniture` above drops what is furniture in every prefab. This drops what
 * is surplus in one, and the boundaries are why: each ships two visuals, the
 * invisible one the game draws in the room and a wood-textured `RemoteVisual`
 * for a spectator watching from outside it, both the same shape in the same
 * place. Keeping both paints every invisible wall in the editor with wood
 * grain. A pattern that matches nothing is ignored rather than obeyed, so a
 * prefab renamed by a game update falls back to the whole thing instead of
 * disappearing.
 */
function keepParts(def, parts) {
  if (!def.keepParts) return parts;
  const re = new RegExp(def.keepParts, 'i');
  const kept = parts.filter((p) => re.test(p.path));
  return kept.length ? kept : parts;
}

/**
 * Sit a loaded prefab on the cell floor, exactly, the way geometryFor does for
 * the placeholders.
 *
 * The prefabs are not authored to the floor — the crate's mesh starts a
 * millimetre below it, the barriers six millimetres above. Floor lock drops a
 * selection until its bounding box rests on y = 0, so a model that misses by
 * any amount shifts the object on every edit and writes that shift into the
 * exported map. That is the invariant that makes an untouched map survive
 * select-all plus a no-op edit byte for byte, and swapping in raw prefab
 * geometry breaks all thirteen reference maps without this.
 *
 * Only the Y origin moves. Nothing is rescaled, so the mesh keeps its real
 * dimensions: a `center` pivot only needs its box to start half a nominal unit
 * below the origin, which is what the game's own placements imply, and the
 * couple of millimetres a mesh falls short of that unit stay at the top where
 * they cost nothing.
 *
 * `hover` is the exception, and it is a real one rather than a fudge: the
 * capture flags are authored a clear 0.8 m off the ground, hanging off a bone
 * the artists called FlagFloat, and there is no base or lower pole anywhere in
 * the prefab to stand them on. Seating those drops the flag to knee height,
 * which is neither where the game puts it nor where anyone placing an objective
 * expects to see it. So the mesh keeps the height it was authored at — and the
 * box is then pulled back down to the floor by hand, because everything that
 * measures an object measures this box: floor lock, array spacing, the gizmo.
 * The object still occupies the full 2.15 m column the game reserves for it;
 * only the part you can see floats.
 */
/**
 * The stage's background — `#stage` in index.html, a glow from the top middle
 * fading to the page colour — painted into a rectangle of a 2D canvas. The
 * renderer clears to nothing and the page shows through it on screen; a
 * picture taken off-screen has no page behind it, so this is put there first.
 */
function paintStage(ctx, x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x + w / 2, y);
  ctx.scale(1.2 * w, 0.9 * h);
  const sky = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  sky.addColorStop(0, '#16222C');
  sky.addColorStop(0.7, '#0A0F14');
  sky.addColorStop(1, '#0A0F14');
  ctx.fillStyle = sky;
  ctx.fillRect(-1, 0, 2, 2);
  ctx.restore();
}

function seatOnFloor(geometry, def) {
  geometry.computeBoundingBox();
  if (!def.hover) geometry.translate(0, -geometry.boundingBox.min.y, 0);
  if (def.pivot === 'center') geometry.translate(0, -def.size[1] / 2, 0);
  geometry.computeBoundingBox();
  if (def.hover) geometry.boundingBox.min.y = 0;
}

/**
 * Stretch a seated model evenly until it stands `height` metres tall, or leave
 * it alone when no height is asked for. Only the scale figure asks: it borrows
 * a 1.72 m bot to stand in for a 1.8 m person. About the origin, so the feet
 * stay on the floor where `seatOnFloor` put them.
 */
function fitToHeight(geometry, height) {
  if (!(height > 0)) return;
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const span = max.y - Math.min(min.y, 0);
  if (span > 1e-6) geometry.scale(height / span, height / span, height / span);
  geometry.computeBoundingBox();
}

/**
 * Which prefabs tile their texture with the object's scale.
 *
 * The building blocks, and only those: solid box, solid wall, solid cylinder
 * and tunnel, plus their grounded twins and every pack's take on them —
 * `sameShapeFamily` is what pulls `wallLayered`, `wallPlain` and `wallPlank`
 * in with `wall`.
 *
 * The tunnel belongs with the other three for the same reason they belong with
 * each other: it is a doorway dragged out to whatever width the gap needs, in
 * every theme, and a tunnel stretched to four metres was four metres of one
 * brick. Nothing about it is painted for a particular size.
 *
 * These are the pieces you build *out of*, sized to the job: a wall is dragged
 * to whatever length the cover needs, and its texture is a material that should
 * read the same at any length. Everything else in the catalog is a thing rather
 * than a material — a crate, a barrier, a coffee machine — and its texture is
 * painted for that object at that size. Scaling one of those is deforming a
 * prop, and its art should deform with it, so those stretch as they always did.
 */
const TILED_SHAPES = ['box', 'cylinder', 'wall', 'tunnel'];
const tilesWithScale = (def) =>
  !!def?.shape && TILED_SHAPES.some((shape) => sameShapeFamily(def.shape, shape));

/**
 * Tile a shape's texture with the object's scale instead of stretching it.
 *
 * A map object stores a scale, and the editor applies it to the mesh, so a
 * solid cube dragged out to five metres is a one-metre cube's geometry
 * multiplied by five — texture and all. Five metres of brick becomes five
 * metres of *one* brick, which is the smeared look this fixes.
 *
 * The scale is read straight out of `modelMatrix`, which is the trick that
 * makes this cheap. Materials are shared between every object that uses a
 * prefab, so a per-object uniform would mean a material per object; but the
 * model matrix is already a per-object uniform three uploads for every draw,
 * and its column lengths are the object's scale. One patched material serves
 * the whole map, and dragging a scale handle changes nothing but a matrix.
 *
 * How much each of the two texture axes stretches is the geometry's to say, not
 * something to infer from the normal. Guessing that U runs along the wider of
 * the two world axes a face spans is right for every box in the catalog and
 * wrong for every cylinder, whose barrel is unwrapped with U running *up* it —
 * the guess tiles those round the circumference and smears them lengthways,
 * which is the bug it was meant to fix wearing a different hat.
 *
 * So `tileU` and `tileV` carry the answer per vertex: the object-space
 * direction a step along U, and along V, actually moves in. Scaling that
 * direction and taking its length is exactly how much that axis stretched, for
 * any unwrap, rotated or skewed. See `addTileAxes`.
 *
 * At scale 1 every factor is 1 and the shader is a no-op, so props placed as
 * the game placed them look exactly as they did before.
 */
const TILE_WITH_SCALE = /* glsl */`
	vec3 soScale = vec3(
		length( modelMatrix[ 0 ].xyz ),
		length( modelMatrix[ 1 ].xyz ),
		length( modelMatrix[ 2 ].xyz ) );
	// A zero axis is addTileAxes reporting no usable unwrap for this triangle;
	// leaving those at 1 stretches them, which is what they did before.
	float soU = length( soScale * tileU );
	float soV = length( soScale * tileV );
	vec2 soTile = vec2( soU > 0.0 ? soU : 1.0, soV > 0.0 ? soV : 1.0 );
	#ifdef USE_MAP
		vMapUv *= soTile;
	#endif
	#ifdef USE_NORMALMAP
		vNormalMapUv *= soTile;
	#endif
`;

/**
 * Which way the texture axes run through the mesh, per vertex.
 *
 * The classic tangent/bitangent calculation, for a different purpose than
 * usual: for each triangle, solve the two edge vectors against the two UV
 * deltas to get dP/du and dP/dv — the object-space directions a step along U
 * and along V move in. Normalised, because only the direction matters; the
 * shader multiplies them by the object's scale and reads off the length.
 *
 * Per triangle rather than averaged per vertex, deliberately. Averaging is what
 * you want for lighting, where a smooth field across a curved surface is the
 * point, and it is wrong here: at the seam of a box two faces meeting at a
 * right angle would average into a direction belonging to neither, and tile by
 * something in between. Every geometry reaching this has been through
 * `toNonIndexed`, so its vertices are already one triangle's each and there is
 * nothing to average anyway.
 *
 * A triangle whose UVs are degenerate — the parts that arrived without an
 * unwrap at all, which `mergeForDisplay` gives a zeroed UV attribute — gets
 * zeroes, and the shader reads that as "leave this one alone".
 */
function addTileAxes(geometry) {
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const count = position.count;
  const tileU = new Float32Array(count * 3);
  const tileV = new Float32Array(count * 3);
  if (uv) {
    for (let i = 0; i + 2 < count; i += 3) {
      const e1x = position.getX(i + 1) - position.getX(i);
      const e1y = position.getY(i + 1) - position.getY(i);
      const e1z = position.getZ(i + 1) - position.getZ(i);
      const e2x = position.getX(i + 2) - position.getX(i);
      const e2y = position.getY(i + 2) - position.getY(i);
      const e2z = position.getZ(i + 2) - position.getZ(i);
      const d1u = uv.getX(i + 1) - uv.getX(i);
      const d1v = uv.getY(i + 1) - uv.getY(i);
      const d2u = uv.getX(i + 2) - uv.getX(i);
      const d2v = uv.getY(i + 2) - uv.getY(i);
      const det = d1u * d2v - d2u * d1v;
      if (!det) continue;                 // no unwrap here; leave the zeroes
      const r = 1 / det;
      const ux = (d2v * e1x - d1v * e2x) * r;
      const uy = (d2v * e1y - d1v * e2y) * r;
      const uz = (d2v * e1z - d1v * e2z) * r;
      const vx = (d1u * e2x - d2u * e1x) * r;
      const vy = (d1u * e2y - d2u * e1y) * r;
      const vz = (d1u * e2z - d2u * e1z) * r;
      const ul = Math.hypot(ux, uy, uz) || 1;
      const vl = Math.hypot(vx, vy, vz) || 1;
      for (let k = 0; k < 3; k++) {
        const o = (i + k) * 3;
        tileU[o] = ux / ul; tileU[o + 1] = uy / ul; tileU[o + 2] = uz / ul;
        tileV[o] = vx / vl; tileV[o + 1] = vy / vl; tileV[o + 2] = vz / vl;
      }
    }
  }
  geometry.setAttribute('tileU', new THREE.BufferAttribute(tileU, 3));
  geometry.setAttribute('tileV', new THREE.BufferAttribute(tileV, 3));
  return geometry;
}

/**
 * Point a material's textures at the shader above, and let them repeat.
 *
 * Without `RepeatWrapping` a UV past 1 clamps to the edge pixel and the tiling
 * shows as a smear of the last row rather than a second tile. The prefab maps
 * are all 512 square so there is no non-power-of-two caveat to worry about.
 */
function tileWithScale(material) {
  let textured = false;
  for (const slot of ['map', 'normalMap']) {
    const texture = material[slot];
    if (!texture) continue;
    if (texture.wrapS !== THREE.RepeatWrapping || texture.wrapT !== THREE.RepeatWrapping) {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.needsUpdate = true;
    }
    textured = true;
  }
  if (!textured) return material;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec3 tileU;\nattribute vec3 tileV;\n${shader.vertexShader}`
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n${TILE_WITH_SCALE}`);
  };
  return material;
}

// -- the electric field ------------------------------------------------------
// The shader behind `_refreshField`. One unit cube stretched to whatever volume
// it is filling, so `position` arrives as [-0.5, 0.5] on every axis whatever
// size the box has been dragged to.
//
// `vCell` is that position multiplied back up by the object's world scale —
// the same `modelMatrix` column-length trick the texture tiling uses — so the
// arcs stay a fixed size in metres instead of stretching with the box. A damage
// box ten metres long has ten metres of crackle in it, not one stretched
// crackle.

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

const FIELD_VERTEX = /* glsl */`
	varying vec3 vCell;
	varying vec3 vLocal;
	void main() {
		vec3 scale = vec3(
			length( modelMatrix[ 0 ].xyz ),
			length( modelMatrix[ 1 ].xyz ),
			length( modelMatrix[ 2 ].xyz ) );
		vLocal = position;
		vCell = position * scale;
		gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
	}
`;

const FIELD_FRAGMENT = /* glsl */`
	uniform float uTime;
	uniform vec3 uColour;
	uniform float uArc;
	varying vec3 vCell;
	varying vec3 vLocal;

	float hash( vec3 p ) {
		return fract( sin( dot( p, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
	}

	// Ordinary value noise. Smooth enough that thresholding it gives a curve
	// rather than a staircase, which is the whole point: an arc is a line.
	float noise( vec3 p ) {
		vec3 i = floor( p );
		vec3 f = fract( p );
		f = f * f * ( 3.0 - 2.0 * f );
		float n000 = hash( i );
		float n100 = hash( i + vec3( 1.0, 0.0, 0.0 ) );
		float n010 = hash( i + vec3( 0.0, 1.0, 0.0 ) );
		float n110 = hash( i + vec3( 1.0, 1.0, 0.0 ) );
		float n001 = hash( i + vec3( 0.0, 0.0, 1.0 ) );
		float n101 = hash( i + vec3( 1.0, 0.0, 1.0 ) );
		float n011 = hash( i + vec3( 0.0, 1.0, 1.0 ) );
		float n111 = hash( i + vec3( 1.0, 1.0, 1.0 ) );
		return mix(
			mix( mix( n000, n100, f.x ), mix( n010, n110, f.x ), f.y ),
			mix( mix( n001, n101, f.x ), mix( n011, n111, f.x ), f.y ), f.z );
	}

	void main() {
		// Two fields drifting past each other. Where they agree is a thin
		// surface through the volume, and a thin surface seen on a face is a
		// line — which is what an arc looks like.
		float a = noise( vCell * 3.0 + vec3( 0.0, uTime * 0.55, 0.0 ) );
		float b = noise( vCell * 4.5 - vec3( uTime * 0.4, 0.0, uTime * 0.22 ) );
		float arc = pow( clamp( 1.0 - abs( a - b ) * 11.0, 0.0, 1.0 ), 5.0 );

		// The box's own edges, so the region it marks stays readable between
		// arcs. An edge is where two of the three local coordinates are at
		// their limit at once.
		vec3 e = smoothstep( 0.44, 0.5, abs( vLocal ) );
		float edge = max( min( e.x, e.y ), max( min( e.y, e.z ), min( e.x, e.z ) ) );

		float glow = arc * 0.9 * uArc + edge * 0.5;
		// A haze thin enough to see a crate through and thick enough to say the
		// volume is there at all.
		float alpha = 0.05 + glow;
		gl_FragColor = vec4( uColour * ( 0.5 + glow * 1.8 ), alpha );
	}
`;

/**
 * Settings for an object the catalog marks translucent. A damage box marks a
 * region rather than filling it, so you have to see what is inside. Depth
 * writing is off so whatever sits behind still draws, and both faces render so
 * the far walls of the volume are visible from outside.
 */
function translucency(opacity) {
  if (opacity >= 1) return {};
  return { transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide };
}

/**
 * A flat marker whose texture is mostly transparent — the domination zones are
 * one quad wearing "Circle Outline 1024px - Stroke 10px.png". glTF only marks a
 * material as cut out when the exporter said so, and this one did not, so the
 * alpha channel was ignored and the ring drew as a solid white square.
 */
function cutout() {
  return {
    transparent: true, alphaTest: 0.05, depthWrite: false, side: THREE.DoubleSide,
  };
}

/**
 * A prefab material as this viewport can light it.
 *
 * Two corrections, both because glTF cannot carry what Unity meant.
 *
 * The solid primitives ship as full metals, and a metal with no environment to
 * reflect has nothing to be lit by, so it renders pitch black under the two
 * lights here. Clamping metalness is the cheap half of what an environment map
 * would do and keeps the editor's flat, readable look.
 *
 * And some prefabs carry no colour at all. The damage boxes are the clearest
 * case: their material is `{"name":"MATDamageBoxRed","pbrMetallicRoughness":{}}`
 * — no texture and no baseColorFactor either, so the glTF default of pure white
 * applies and all three teams render as identical white cubes. The colour
 * survived only in the material's *name*, because Unity's own shader had
 * nothing to map onto glTF's PBR. Where a material brings neither a map nor a
 * colour, the catalog's tint is the only thing that knows red from blue, so it
 * stands in. Anything that does carry colour is left alone.
 */
const displayMaterials = new Map();

/**
 * Team colours recoverable from a material's *name*, for art that arrived
 * without any.
 *
 * The same trick the damage boxes need, and for the same reason: Unity put the
 * colour in a shader glTF has no slot for, and the only thing that survived the
 * export is what the artist called the material.
 */
const NAME_TINTS = [
  [/orange[ _]?team/i, 0xe08a3c],
  [/blue[ _]?team/i, 0x4a90d9],
  [/crystal/i, 0xd98a4a],
];

const nameTint = (name) => NAME_TINTS.find(([re]) => re.test(name || ''))?.[1] ?? null;

const normalMapVerdicts = new Map();

/**
 * Is this texture a normal map wearing a base colour's clothes?
 *
 * The five Corrupted enemy prefabs each carry one, and it is why they render as
 * a wash of violet and blue: the glTF export wrote the humanoid's *normal* map
 * into `baseColorTexture` and left the diffuse behind entirely. A tangent-space
 * normal map is unmistakable — it is a field of (0.5, 0.5, 1.0), so the average
 * pixel is mid red, mid green, near-full blue, and blue is the largest channel
 * almost everywhere. Measured across all thirteen enemy prefabs, the five
 * corrupted bodies score 97-98% blue-dominant with an average of (0.50, 0.50,
 * 0.96) and nothing else comes close, so the test separates them cleanly.
 *
 * The average alone does not, though, which is what `flat` is here to fix. Blue
 * and mid-grey is also what a *blue-grey* piece of art averages to, and Hatchet
 * Corp's barriers are painted exactly that: HatCoBarriersTextureUpdated_Diffuse
 * averages (0.37, 0.60, 0.74) over 94% blue-dominant pixels and passed every
 * test above, so the whole theme lost its artwork and came out flat grey. So
 * the pixels are asked as well as their mean: a normal map is not merely blue
 * *on average*, it is (0.5, 0.5, ~1) nearly everywhere, because nearly every
 * texel of it describes a surface that is flat. Over the 141 textures the
 * prefabs actually put in a base-colour slot, every real normal map scores 99%
 * or better and the Hatchet Corp diffuse scores 56% — a gap wide enough that
 * the threshold could sit almost anywhere between.
 *
 * Sampled at 32x32, which is plenty for an average, and remembered per texture.
 * A cross-origin image would taint the canvas and throw; that answers "no",
 * because guessing wrong here would strip the art off a perfectly good model.
 */
function isNormalMapTexture(texture) {
  if (!texture?.image) return false;
  if (normalMapVerdicts.has(texture.uuid)) return normalMapVerdicts.get(texture.uuid);
  let verdict = false;
  try {
    const N = 32;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = N;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(texture.image, 0, 0, N, N);
    const { data } = ctx.getImageData(0, 0, N, N);
    let n = 0, blueWins = 0, flat = 0, sr = 0, sg = 0, sb = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 8) continue;
      const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
      sr += r; sg += g; sb += b;
      if (b >= r && b >= g) blueWins++;
      // "Points more or less straight out of the surface", the normal that a
      // flat texel carries and a painted one has no reason to.
      if (Math.abs(r - 0.5) < 0.25 && Math.abs(g - 0.5) < 0.25 && b > 0.7) flat++;
      n++;
    }
    if (n) {
      const r = sr / n, g = sg / n, b = sb / n;
      verdict = blueWins / n > 0.9 && flat / n > 0.75
        && b > 0.6 && b > r + 0.12 && b > g + 0.12
        && Math.abs(r - 0.5) < 0.2 && Math.abs(g - 0.5) < 0.25;
    }
  } catch {
    verdict = false;
  }
  normalMapVerdicts.set(texture.uuid, verdict);
  return verdict;
}

// -- text on a pane ----------------------------------------------------------
// A custom message's words, drawn to a canvas so a plane can wear them.
//
// Not cached, unlike every other texture here. One is built per message and
// disposed with it, because the thing that would key a cache is the message
// itself: typing into the inspector would leave one texture per keystroke in
// it, and evicting them by age would take one out from under a sign that is
// still on screen. A canvas this size costs a fraction of a millisecond.

const TEXT_PX = 512;           // across the long side; the pane is a metre or so

/**
 * Lay `content` out on a card of aspect `aspect`, filling it as large as it
 * will go.
 *
 * The size is solved rather than chosen: the words are wrapped at a series of
 * candidate sizes, largest first, and the first that fits both across and down
 * wins. That is what makes one word fill the pane and a paragraph shrink to
 * suit, without the author having to think about either — the game's own field
 * takes a line of text and says nothing about how big it is.
 *
 * `live` is the `showInGame` tick. A message players will never see is drawn
 * greyed and italic over a hatched card, so a glance at the map says which
 * signs are the author's notes to themselves.
 */
/** A frame's `modId`, as a positive integer or 0 for "none chosen". */
function imageModId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** What an empty or unresolved frame says across its opening. */
function imageCardText(entry, id) {
  switch (entry.state) {
    case 'none': return 'Custom image — none chosen yet';
    case 'loading': return `Loading image ${id}…`;
    case 'missing': return `Image ${id} is not on mod.io`;
    case 'notImage': return `mod.io entry ${id} is not an image`;
    default: return `Image ${id} — mod.io could not be reached`;
  }
}

/**
 * Load a picture as a texture, scaled down to at most 2048 px on its long
 * side. Images on mod.io run to 5000 px and 7 MB, which is far more than a
 * frame a metre or two across can show, and a texture past the GPU's limit is
 * resized anyway -- with a console warning and a frame's stall.
 */
async function loadImageTexture(url) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  const LIMIT = 2048;
  const k = Math.min(1, LIMIT / Math.max(img.naturalWidth, img.naturalHeight));
  let source = img;
  if (k < 1) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    source = c;
  }
  const texture = new THREE.Texture(source);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  // `image.width` is what the fit reads, and an <img> reports its CSS size.
  if (source === img) texture.image = Object.assign(img, { width: img.naturalWidth, height: img.naturalHeight });
  return texture;
}

function textTexture(content, aspect, live) {
  const w = aspect >= 1 ? TEXT_PX : Math.max(64, Math.round(TEXT_PX * aspect));
  const h = aspect >= 1 ? Math.max(64, Math.round(TEXT_PX / aspect)) : TEXT_PX;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = live ? '#12181d' : '#171a1c';
  ctx.fillRect(0, 0, w, h);
  if (!live) {
    // Hatching, so "not in the game" reads from across the arena rather than
    // depending on telling two dark greys apart.
    ctx.strokeStyle = '#232a2f';
    ctx.lineWidth = Math.max(2, w / 90);
    ctx.beginPath();
    for (let x = -h; x < w; x += Math.max(10, w / 14)) {
      ctx.moveTo(x, h);
      ctx.lineTo(x + h, 0);
    }
    ctx.stroke();
  }

  const words = content.trim().split(/\s+/).filter(Boolean);
  if (words.length) {
    const pad = Math.round(Math.min(w, h) * 0.08);
    const boxW = w - pad * 2, boxH = h - pad * 2;
    const style = live ? '600' : 'italic 600';
    let chosen = null;
    for (let size = Math.round(h * 0.6); size >= 8; size = Math.round(size * 0.88)) {
      ctx.font = `${style} ${size}px system-ui, sans-serif`;
      const lines = wrapText(ctx, words, boxW);
      if (!lines) continue;                       // a single word too wide to fit
      if (lines.length * size * 1.22 <= boxH) { chosen = { size, lines }; break; }
    }
    // Nothing fits, which one very long word in a very small pane can manage:
    // draw it at the floor size and let it overflow rather than showing blank.
    if (!chosen) {
      ctx.font = `${style} 8px system-ui, sans-serif`;
      chosen = { size: 8, lines: [words.join(' ')] };
    }
    ctx.font = `${style} ${chosen.size}px system-ui, sans-serif`;
    ctx.fillStyle = live ? '#eaf6ff' : '#7f8b93';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const step = chosen.size * 1.22;
    const top = h / 2 - ((chosen.lines.length - 1) * step) / 2;
    chosen.lines.forEach((line, i) => ctx.fillText(line, w / 2, top + i * step));
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Greedy wrap, or null when a single word is wider than the line. */
function wrapText(ctx, words, width) {
  const lines = [];
  let line = '';
  for (const word of words) {
    if (ctx.measureText(word).width > width) return null;
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

function displayMaterial(material, tint, opacity = 1, force = false, cut = false, litByVertex = true,
  tile = false) {
  if (Array.isArray(material)) {
    return material.map((m) => displayMaterial(m, tint, opacity, force, cut, litByVertex, tile));
  }
  if (!material) return material;
  const key = `${material.uuid}|${tint ?? ''}|${opacity}|${force}|${cut}|${litByVertex}|${tile}`;
  if (displayMaterials.has(key)) return displayMaterials.get(key);
  const out = material.clone();
  if (out.metalness !== undefined && !out.envMap) {
    out.metalness = Math.min(out.metalness, 0.25);
    out.roughness = Math.max(out.roughness ?? 0.5, 0.45);
  }
  // Vertex colours the merged geometry cannot supply, or that were only ever
  // black, must not be read. See `usableColour`.
  if (!litByVertex) out.vertexColors = false;
  // A normal map in the base colour slot is put where it belongs — the surface
  // detail it carries is real and worth having — and the colour it was standing
  // in for comes from the material's name. Not the diffuse the artist painted:
  // that texture is not in the file at all. It reads as a crystallised orange
  // bot rather than a violet one, which is what the crystals on its own back
  // say it should be.
  if (out.map && isNormalMapTexture(out.map)) {
    if (!out.normalMap) {
      const bumps = out.map.clone();
      bumps.colorSpace = THREE.NoColorSpace;   // it is geometry, not colour
      bumps.needsUpdate = true;
      out.normalMap = bumps;
    }
    out.map = null;
    out.color.set(nameTint(material.name) ?? 0xb9c3cc);
  }
  // `force` is for prefabs whose art is deliberately colourless and gets its
  // team colour from a shader the export could not carry — the player spawn
  // zones are a white gradient that Unity tints blue or orange. Multiplying a
  // greyscale map by the catalog colour is what that shader did.
  if (tint && (force || (!out.map && out.color?.getHex() === 0xffffff))) out.color.set(tint);
  Object.assign(out, translucency(opacity));
  if (cut) Object.assign(out, cutout());
  // Last, so it sees the map slots as they finally are: the normal-map
  // correction above can move a texture from `map` to `normalMap` and leave the
  // first empty, and it is the one that ends up sampled that has to repeat.
  if (tile) tileWithScale(out);
  displayMaterials.set(key, out);
  return out;
}

/** Largest value a normalised attribute of this type can hold: its "1.0". */
const FULL_SCALE = new Map([
  [Int8Array, 127], [Uint8Array, 255], [Int16Array, 32767], [Uint16Array, 65535],
]);

const matchesTemplate = (attr, template) =>
  attr && attr.itemSize === template.itemSize
  && attr.array.constructor === template.array.constructor
  && attr.normalized === template.normalized;

/**
 * A vertex colour of "no change", in whatever form the prefab already uses.
 *
 * mergeGeometries needs every part to agree on the array *type* of an
 * attribute, not just its item count, and the prefabs do not agree: a player
 * spawn zone mixes parts carrying a normalised Uint8 colour with parts carrying
 * none. Substituting a Float32 white for the missing ones failed the merge, and
 * the fallback below then drew the whole spawn machine as whichever single mesh
 * had the most vertices — its pillar, without the dish on top.
 */
function neutralColour(template, count) {
  const Kind = template.array.constructor;
  const white = template.normalized ? (FULL_SCALE.get(Kind) ?? 1) : 1;
  const attr = new THREE.BufferAttribute(
    new Kind(count * template.itemSize).fill(white), template.itemSize);
  attr.normalized = template.normalized;
  return attr;
}

/**
 * A part's vertex colours, if they are colours at all.
 *
 * The player spawn zone's machine ships a COLOR_0 that is **entirely zero**, and
 * glTF says a base colour is multiplied by it — so the machine, which has a
 * perfectly good 1024px texture atlas, rendered pure black, and both teams'
 * spawn zones looked like scorched metal. Nothing dressed as a base colour can
 * have meant "multiply the artwork by nothing"; Unity's own shader read that
 * channel as a mask for an effect glTF has nowhere to put, and the exporter
 * wrote it out anyway.
 *
 * So an all-black colour attribute is treated as no colour attribute. A single
 * non-zero component anywhere is enough to take it at its word — this is only
 * ever meant to catch the degenerate case, not to second-guess dark shading.
 */
function usableColour(geometry) {
  const attr = geometry.getAttribute('color');
  if (!attr) return null;
  for (let i = 0; i < attr.count; i++) {
    if (attr.getX(i) || attr.getY(i) || attr.getZ(i)) return attr;
  }
  return null;
}

/**
 * One geometry for the whole prefab. Merging needs every part to carry the same
 * attributes, which is not guaranteed across a prefab's meshes, so trim each to
 * position and normal first; if a merge still fails, the largest single part is
 * a better stand-in than nothing.
 *
 * `opacity` is the object's, and a part may override it with its own — one draw
 * group per part means a prefab can hold a translucent volume and a solid
 * machine at once, which is exactly what a player spawn zone is.
 *
 * `tile` says the object's scale should repeat its texture rather than stretch
 * it — see `tilesWithScale`. It gates the geometry as well as the material: the
 * tile axes are two vec3s per vertex, and a prefab that will never tile has no
 * use for them.
 */
function mergeForDisplay(parts, tint, opacity, force, cut, tile = false) {
  const opacityOf = (p) => p.opacity ?? opacity;
  // Some prefabs carry vertex colours on the visible mesh and not on the rest —
  // the solid primitives do, the props do not. GLTFLoader turns that into
  // material.vertexColors, so a part that loses the attribute renders black.
  // Anything missing one gets opaque white, which multiplies to no change.
  const colours = parts.map(({ geometry }) => usableColour(geometry));
  const template = colours.find(Boolean);

  const trimmed = parts.map(({ geometry }, i) => {
    // Non-indexed throughout, or a mix of indexed and not refuses to merge.
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const out = new THREE.BufferGeometry();
    const position = g.getAttribute('position');
    out.setAttribute('position', position);
    const normal = g.getAttribute('normal');
    if (normal) out.setAttribute('normal', normal);
    // Every part needs the same attributes to merge, and the parts without UVs
    // are the ones whose material has no map to sample anyway.
    const uv = g.getAttribute('uv');
    out.setAttribute('uv', uv ?? new THREE.BufferAttribute(new Float32Array(position.count * 2), 2));
    if (template) {
      // `toNonIndexed` above rebuilt the attribute, so the usable one is looked
      // up again on the trimmed copy rather than reused from `colours`.
      const colour = g === geometry ? colours[i] : usableColour(g);
      out.setAttribute('color', matchesTemplate(colour, template)
        ? colour
        : neutralColour(template, position.count));
    }
    if (!normal) out.computeVertexNormals();
    return out;
  });
  // A material may only read vertex colours if the merged geometry has some to
  // read: bound to nothing, the shader's `color` attribute is black and takes
  // the whole mesh with it.
  const lit = !!template;
  try {
    // One draw group per *material*, not per part. A prefab is often a dozen
    // meshes sharing two or three materials, and a group is a draw call in
    // every pass: a weapon spawner was eight draws where two say the same, and
    // a few hundred objects came to thousands of draws a frame. Parts are
    // gathered under the first part to use their material, so the order the
    // materials first appear in is kept.
    const mats = parts.map((p) => displayMaterial(p.material, tint, opacityOf(p), force, cut, lit, tile));
    const order = [];
    const byMat = new Map();
    mats.forEach((m, i) => {
      if (!byMat.has(m)) { byMat.set(m, []); order.push(m); }
      byMat.get(m).push(trimmed[i]);
    });
    const pieces = order.map((m) => {
      const list = byMat.get(m);
      return list.length === 1 ? list[0] : mergeGeometries(list, false);
    });
    const merged = pieces.every(Boolean) ? mergeGeometries(pieces, true) : null;
    if (merged) {
      return {
        geometry: tile ? addTileAxes(merged) : merged,
        materials: order,
      };
    }
  } catch { /* fall through to the largest part */ }
  let best = 0;
  trimmed.forEach((g, i) => {
    if (g.getAttribute('position').count > trimmed[best].getAttribute('position').count) best = i;
  });
  return {
    geometry: tile ? addTileAxes(trimmed[best]) : trimmed[best],
    materials: displayMaterial(
      parts[best].material, tint, opacityOf(parts[best]), force, cut, lit, tile),
  };
}

// -- mirror symmetry ---------------------------------------------------------
// Copying the selection to the far side of the arena is a reflection, and a
// reflection is not a rotation: a corner barrier reflected is a piece no amount
// of turning produces. Working the transform through,
//
//   reflect · T(p)·R(q)·S(s)  =  T(reflect p) · R(q') · S(s with one sign flipped)
//
// where q' is the mirrored quaternion the mirror already writes — and the sign
// that flips is always the object's *local* x for a mirror across world X, and
// its local z for one across world Z, whatever the piece is rotated to.
//
// A negative scale in an exported map is not something the game has ever been
// seen to write, so it is worth spending only where it buys something. Most
// pieces are their own reflection: a crate, a cylinder, a plain wall. Those are
// mirrored by rotation alone and export exactly as they always did.

const symmetryCache = new WeakMap();

// One centimetre. Loose on purpose: this is asking whether a piece has a left
// and a right, and the answer is measured in the tens of centimetres a barrier
// arm or a ramp's slope spans. Exact matching answers "chiral" for everything,
// because the traced numbers carry the real prefabs' own asymmetries — the U
// barrier's notch runs -0.186 to 0.185, one millimetre off centre, which is a
// measurement and not a shape.
const SYMMETRY_EPSILON = 0.01;

/**
 * Is `geometry` unchanged by flipping the sign of `axis` about the origin?
 *
 * Answered off the vertices rather than a hand-kept list of which pieces are
 * chiral: bin every vertex into a coarse grid, then ask of each whether its
 * mirror image has a vertex near it. Triangulation is ignored, so a symmetric
 * shape cut into asymmetric triangles still answers yes; the neighbouring bins
 * are checked as well as the exact one, so a vertex that lands a hair the wrong
 * side of a bin edge does not answer no on its own.
 */
function isMirrorSymmetric(geometry, axis) {
  if (!geometry) return true;
  let entry = symmetryCache.get(geometry);
  if (!entry) symmetryCache.set(geometry, (entry = {}));
  if (entry[axis] !== undefined) return entry[axis];

  const pos = geometry.getAttribute('position');
  const bin = (v) => Math.floor(v / SYMMETRY_EPSILON);
  const filled = new Set();
  for (let i = 0; i < pos.count; i++) {
    filled.add(`${bin(pos.getX(i))},${bin(pos.getY(i))},${bin(pos.getZ(i))}`);
  }
  const near = (x, y, z) => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) if (filled.has(`${x + dx},${y + dy},${z + dz}`)) return true;
      }
    }
    return false;
  };

  let symmetric = true;
  for (let i = 0; i < pos.count && symmetric; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    symmetric = axis === 'x'
      ? near(bin(-x), bin(y), bin(z))
      : near(bin(x), bin(y), bin(-z));
  }
  entry[axis] = symmetric;
  return symmetric;
}

/**
 * Is this catalog entry its own reflection across `axis`?
 *
 * `isMirrorSymmetric` answers off the vertices, which is the right evidence
 * right up until the asymmetry is not in the vertices at all. A jumbotron is a
 * symmetric frame with a screen painted on one face of it; a message pane is a
 * symmetric card with a line of text on one face; a weapon spawner is a
 * symmetric crate with a gun lying across the top. Mirror any of the three by
 * the geometry's answer and it comes out facing the way it came in.
 *
 * So a `facing` axis in the catalog overrides the measurement outright rather
 * than adding to it: it says which axis the piece reads differently along, and
 * that it is its own reflection across the other one.
 */
function mirrorSymmetric(def, axis) {
  if (def?.facing) return def.facing !== axis;
  return isMirrorSymmetric(geometryFor(def), axis);
}

/**
 * Flatten the parts of a prefab that draw a volume rather than a solid.
 *
 * A player spawn zone ships as a one metre cube centred on the object's origin.
 * It marks the area a team spawns in; it is not a wall, and drawn as one it
 * hides everything inside it and drags the rest of the prefab half a metre off
 * the floor when the whole thing is seated. The named parts are remapped
 * together onto [0, height] so the slab rests on the floor exactly, and are
 * handed the area's own opacity so the solid parts stay solid.
 *
 * The parts are remapped as one group rather than each on its own: the zone's
 * four floor quads are flat, and normalising a zero-height part individually
 * would divide by nothing and lose where it sat relative to the cube.
 */
function flattenArea(area, parts) {
  if (!area?.parts) return parts;
  const re = new RegExp(area.parts, 'i');
  const marked = new Set(parts.filter((p) => re.test(p.path)));
  if (!marked.size || marked.size === parts.length) return parts;

  const box = new THREE.Box3();
  for (const p of marked) {
    box.union(new THREE.Box3().setFromBufferAttribute(p.geometry.getAttribute('position')));
  }
  const span = box.max.y - box.min.y;
  const scale = span > 1e-6 ? (area.height ?? 0.1) / span : 1;

  return parts.map((p) => {
    if (!marked.has(p)) return p;
    const geometry = p.geometry.clone();
    geometry.translate(0, -box.min.y, 0);
    geometry.scale(1, scale, 1);
    return { ...p, geometry, opacity: area.opacity ?? 1 };
  });
}

// -- what counts as standing on something -------------------------------------
// Two numbers, and both are about telling a stack from an arrangement.
//
// `STACK_GAP` is how far apart two pieces may be and still be one stack. A
// crate placed on a crate leaves nothing between them; a crate placed by hand a
// couple of centimetres proud is the same intention with a rounding error in
// it. A crate a metre above another is a shelf and a floor, and those are two
// bodies whatever else is true of them.
//
// `STACK_OVERLAP` is how much footprint has to be shared before one piece is on
// top of another rather than beside it. Two crates in a row, pushed together
// until their faces graze, share a millimetre of footprint through nothing but
// floating point, and they are not a stack.
const STACK_GAP = 0.05;        // 5 cm
const STACK_OVERLAP = 0.01;    // 1 cm

/** Is one of these two boxes standing on the other? */
function stacked(a, b) {
  if (Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x) <= STACK_OVERLAP) return false;
  if (Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z) <= STACK_OVERLAP) return false;
  // Negative where they overlap in height, which counts: a piece pushed into
  // another is resting on it as surely as one sitting exactly on top.
  return Math.max(a.min.y - b.max.y, b.min.y - a.max.y) <= STACK_GAP;
}

// -- how big a thing is -------------------------------------------------------
// Several objects carry children that are the editor talking rather than the
// object: the weapon a spawner would produce, hovering at chest height; the bot
// standing on an enemy pad; the crackling field inside a damage box; the
// wireframe over a boundary; the picture across a jumbotron; the words on a
// sign; the red skin over a piece that has left the playable square.
//
// `Box3.expandByObject` walks all of them, and that is wrong for every question
// the editor asks of an object's size. A weapon spawner is a crate 45 cm tall
// carrying a gun a metre above it, so its bounding box was 1.2 m and:
//
//   Under ground     buried the crate three quarters of a metre too deep,
//                    because it lands the box's *top* face on y = 0
//   Drop             landed the next crate on top of the floating gun, since
//                    `_surfaceUnder` raycasts and the gun answered first
//   the badge        floated above the gun rather than above the crate
//   stacking         bound anything within a metre above a spawner into the
//                    same falling body
//
// So `decor` marks those children and this walk skips them. It is not the same
// question as "can you click it" — the gun and the bot must stay pickable, and
// `_clickSelect` says why — so it cannot be done with `raycast`, which is what
// the edges and the message text use for their own narrower version of this.
//
// A prefab part that is genuinely the object stays in: the machine standing at
// the corner of a player spawn zone is drawn in the headset and belongs to the
// size of the thing, whatever `_attachFixedPart` does to its scale.

const _extentBox = new THREE.Box3();
const _extentMat = new THREE.Matrix4();

function unionMapGeometry(box, node, pre) {
  if (node.userData?.decor) return;
  if (node.isMesh && node.geometry) {
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    // One matrix, not two applications of one: a Box3 put through a rotation
    // comes out as the box round the rotated box, so rotating twice would grow
    // it both times and measure something bigger than the object.
    const m = pre ? _extentMat.multiplyMatrices(pre, node.matrixWorld) : node.matrixWorld;
    box.union(_extentBox.copy(node.geometry.boundingBox).applyMatrix4(m));
  }
  for (const child of node.children) unionMapGeometry(box, child, pre);
}

/**
 * Grow `box` by what `mesh` actually is. `Box3.expandByObject` with the
 * editor's own drawing left out — see the note above.
 *
 * `pre` measures it in some frame other than the world's, and the only one
 * anything asks for is the design's: a flip turns a piece round the middle of
 * the piece, and inside a venue the middle of its world bounding box is the
 * middle of a box drawn round it at the venue's angle rather than its own.
 */
function expandByMapExtent(box, mesh, pre = null) {
  mesh.updateWorldMatrix(true, true);
  unionMapGeometry(box, mesh, pre);
  return box;
}

/**
 * The silhouette of a piece of geometry, as a child to hang over it.
 *
 * A boundary is drawn at a tenth opacity, and a tenth of anything is not enough
 * to say where it ends: three invisible walls overlapping read as one smudge,
 * and the corner you are trying to line up with the real sofa is the part you
 * cannot see at all. So the outline is drawn over the top.
 *
 * Thirty degrees, so a cylinder shows its two rims and its silhouette rather
 * than all twenty-four of the seams between its side faces.
 *
 * A free function rather than a method, because both kinds of boundary want
 * exactly the same line: the map's own, through `_refreshEdges`, and the walls
 * a venue template brings in, which are boundaries somebody traced round a room
 * and have no reason to be drawn as anything else.
 */
function edgesOver(geometry, color) {
  const child = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry, 30),
    new THREE.LineBasicMaterial({
      color: new THREE.Color(color), transparent: true, opacity: 0.85,
    })
  );
  // Lines are picked with a world-space threshold rather than by intersecting
  // them, so leaving this raycastable would let the wireframe answer for the
  // object a metre away from it — and `_surfaceUnder` takes the first thing its
  // ray meets, so Drop would land a crate on nothing.
  child.raycast = () => {};
  child.userData.decor = true;
  return child;
}

/**
 * Empty a group, handing back the buffers it was holding.
 *
 * `Object3D.clear` unparents and nothing more, which is right for a child that
 * is going to be used again and wrong for one built to be thrown away. Two
 * groups here are rebuilt outright rather than edited — the arena box on every
 * map open and every undo, and the bot-grid overlay on every dab of the brush,
 * which is once per pointer move — and neither of them shares anything with
 * anything, so what `clear` alone left behind was a fresh geometry and material
 * abandoned on the GPU each time. A long brush stroke leaked hundreds.
 */
function disposeChildren(group) {
  for (const child of group.children) {
    child.geometry?.dispose();
    if (Array.isArray(child.material)) for (const m of child.material) m.dispose();
    else child.material?.dispose();
  }
  group.clear();
}

/**
 * A picture of somebody's own, badged and sized like a captured one.
 *
 * The wordmark goes on a custom thumbnail for the same reason it goes on a
 * rendered one: the corner of a map's library card is where OpsForge gets its
 * only credit, and a map published with a photograph instead of a screenshot is
 * still a map this editor built.
 *
 * Cropped to fill rather than letterboxed. mod.io's card is 16:9 whatever is
 * handed to it, and bars down the side of somebody's artwork look like a
 * mistake in a list of thumbnails that all fill their frame.
 */
export async function brandImage(file, w = 1280, h = 720) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const scale = Math.max(w / bitmap.width, h / bitmap.height);
  const dw = bitmap.width * scale;
  const dh = bitmap.height * scale;
  ctx.drawImage(bitmap, (w - dw) / 2, (h - dh) / 2, dw, dh);
  bitmap.close?.();
  drawWordmark(ctx, w, h);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
}

/**
 * The selection stroke, without the pass that cost a whole extra frame.
 *
 * OutlinePass draws everything that is not selected into a depth buffer first,
 * so that it can paint the stretches of the stroke something stands in front of
 * in a second colour. Both colours are the same yellow here (see
 * `_initOutline`), so that whole-scene draw bought nothing -- and on a map of a
 * few hundred objects it was most of the cost of having anything selected.
 * The depth pass is drawn with the camera seeing no layer at all: nothing is
 * drawn, the buffer stays cleared to "far", and every part of the stroke counts
 * as in view, which is what the two equal colours already said.
 */
class SelectionOutlinePass extends OutlinePass {
  changeVisibilityOfSelectedObjects(bVisible) {
    super.changeVisibilityOfSelectedObjects(bVisible);
    const layers = this.renderCamera.layers;
    if (bVisible === false) {
      this._layerMask = layers.mask;
      layers.mask = 0;
    } else if (this._layerMask !== undefined) {
      layers.mask = this._layerMask;
      this._layerMask = undefined;
    }
  }
}

/**
 * Public viewport methods that only answer questions. Every other public
 * method may change what is drawn, so calling it asks for a frame (see
 * `_watchForChanges`); these do not.
 */
/** The most device pixels per CSS pixel the viewport draws at (see `_initRenderer`). */
const VP_MAX_RATIO = 1.5;
/** Seconds of drawing every frame after a press, a move, a key or the wheel. */
const VP_HOT = 0.4;
/** Seconds after the last activity during which the once-a-second heartbeat runs. */
const VP_TAIL = 6;

const VP_QUERIES = new Set([
  'materialFor', 'peekNextId', 'hiddenCount', 'replacedHere', 'pickable', 'designObjects',
  'editorObjects', 'mapObjectCount', 'layerOwnObjects', 'toDesignPoint', 'imageName',
  'designTransform', 'isAligning', 'designPose', 'worldFromDesign', 'designFromWorld',
  'designDirection', 'worldDirection', 'toMapObject', 'pickAt', 'selectionBounds',
  'mirrorFlipFor', 'reflectedPlacement', 'flipPlan', 'dropPlan', 'viewGroundAxes', 'arraySteps',
  'isOutside', 'outsideCount', 'groundPoint', 'allBounds', 'weaponParts', 'captureMapImage',
  'capturePhoto', 'renderPrefabImages', 'invalidate',
]);

export class Viewport extends EventTarget {
  constructor(canvas) {
    super();
    this.canvas = canvas;
    this.objects = [];
    this.selection = new Set();
    this.uniformScale = true;
    this.snap = { translate: 0.25, rotate: 15, scale: 0 };
    // Draw the procedural stand-ins even when the real prefabs are on disk, so
    // the two can be compared. Off by default: the real art is better when it
    // is there.
    this.usePlaceholders = false;
    // Take the invisible walls out of the view — see setHideBoundaries.
    this.hideBoundaries = false;
    this.showHidden = false;
    // Venue layer view: the design drawn ghosted, and the gizmo placing the
    // whole of it rather than anything in it. Both off is the ordinary editor.
    this.designGhosted = false;
    this.layerAlign = false;
    // Whether the gizmo is currently placing the design as a whole. True only
    // in a venue with nothing selected -- pick one of the venue's own objects
    // and the handle goes to it, exactly as it would on the map itself.
    this._aligning = false;
    // Ids of design objects the venue on screen has taken its own copy of. It
    // no longer inherits them, so while it is open they are not drawn -- they
    // are still the map's, and still in its file, but they are not part of what
    // this hall plays and two crates in one place is not a picture of anything.
    this.detachedHere = new Set();
    // The venue anything built from here on belongs to, or null for the design.
    // Set when a venue is opened, so every path that makes an object -- the
    // library, paste, duplicate, array, mirror, a prefab -- lands it in the
    // right place without any of them having to know a venue exists.
    this.newObjectLayer = null;
    this._faded = new Map();
    this.placing = null;
    this._pointer = null;
    this._nextId = 1;
    this._materials = new Map();
    this._modelCache = new Map();
    this._badges = new Map();
    this._fixedParts = new Map();
    this._figures = new Map();
    this._figureCache = new Map();
    this._weapons = new Map();
    this._weaponCache = new Map();
    this._outside = new Map();
    this._fields = new Map();
    this._fieldMaterials = new Map();
    this._screens = new Map();
    this._screenTextures = new Map();
    this._edges = new Map();
    this._texts = new Map();
    // Custom images: the plane in each frame, and one entry per mod id however
    // many frames show it. `imageSource` is how a mod id becomes a picture --
    // set by app.js, which is where mod.io lives, so nothing here talks to it.
    this._images = new Map();
    this._imageCache = new Map();
    this.imageSource = null;
    this._gltf = new GLTFLoader();

    this._initRenderer();
    this._initScene();
    this._initOutline();
    this._initControls();
    this._initPicking();
    this._watchForChanges();

    this.renderer.setAnimationLoop(() => this._frame());
  }

  // -- drawing only when something changed ------------------------------------
  // The viewport used to draw every frame the browser offered, sixty a second,
  // whether or not anything had moved -- shadows, the scene and the selection
  // outline, again and again over a picture that had not changed. On a map of
  // five hundred objects that held a CPU core two-thirds busy while the editor
  // sat untouched. Now a frame is drawn when something asks for one:
  //
  //   - any public method that can change the scene (`_watchForChanges`), and
  //     every event the viewport emits;
  //   - input anywhere on the page, for a moment after it (`VP_HOT`), which
  //     covers hover highlights and previews that change nothing in the model;
  //   - the camera still easing to a stop after an orbit;
  //   - a model, texture or picture arriving;
  //   - the first-person preview and the play test, which draw every frame;
  //   - and a slow heartbeat for a few seconds after any of those, for whatever
  //     else lands late.
  //
  // The shadow map is drawn again only when the scene changed, not when the
  // camera moved: the light is fixed, so an orbit leaves every shadow where it
  // was. The damage boxes' crackle runs while frames are being drawn and holds
  // still when nothing is.

  /** Ask for a frame. `scene` false when only the view changed, not the world. */
  invalidate(scene = true) {
    this._wantFrame = true;
    if (scene) this._shadowsStale = true;
    this._lastActive = performance.now() / 1000;
  }

  _watchForChanges() {
    this._wantFrame = true;
    this._shadowsStale = true;
    this._hotUntil = 0;
    this._lastDraw = 0;
    this._lastShadow = 0;
    this._lastActive = 0;
    this._orbiting = false;
    // Set while the studio's bench covers the map, so the two are not both drawn.
    this.suspended = false;
    this.renderer.shadowMap.autoUpdate = false;

    for (const name of Object.getOwnPropertyNames(Viewport.prototype)) {
      if (name === 'constructor' || name === 'emit' || name.startsWith('_') || VP_QUERIES.has(name)) continue;
      const desc = Object.getOwnPropertyDescriptor(Viewport.prototype, name);
      if (typeof desc.value !== 'function') continue;
      const method = desc.value;
      this[name] = (...args) => {
        const out = method.apply(this, args);
        this.invalidate();
        // An async change lands later; ask again when it does.
        if (out && typeof out.then === 'function') out.then(() => this.invalidate(), () => this.invalidate());
        return out;
      };
    }

    const wake = (shadows) => {
      const now = performance.now() / 1000;
      this._hotUntil = now + VP_HOT;
      this._wantFrame = true;
      this._lastActive = now;
      if (shadows && !this._orbiting) this._shadowsStale = true;
    };
    // Capture, so nothing that stops an event on its way down keeps a frame from
    // being drawn. A press or a drag can be moving something; a hover or the
    // wheel only changes the view.
    const opts = { capture: true, passive: true };
    addEventListener('pointerdown', () => wake(true), opts);
    addEventListener('pointerup', () => wake(true), opts);
    addEventListener('pointermove', (e) => wake(e.buttons !== 0), opts);
    addEventListener('wheel', () => wake(false), opts);
    addEventListener('keydown', () => wake(true), opts);
    addEventListener('keyup', () => wake(true), opts);
    addEventListener('resize', () => wake(true), opts);
    this.orbit.addEventListener('start', () => { this._orbiting = true; });
    this.orbit.addEventListener('end', () => { this._orbiting = false; });
    this.gizmo.addEventListener('change', () => this.invalidate(false));

    // Models and textures come in through the loaders' shared manager; a mesh
    // is attached in the same turn its load completes.
    const lm = THREE.DefaultLoadingManager;
    const progress = lm.onProgress;
    lm.onProgress = (...a) => { this.invalidate(); progress?.(...a); };
    const done = lm.onLoad;
    lm.onLoad = (...a) => { this.invalidate(); done?.(...a); };
  }

  // -- setup ----------------------------------------------------------------

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    // 1.5 rather than the screen's own 2 or 3: on a high-density screen that
    // is half the pixels to shade, with 4x multisampling smoothing the edges,
    // and the difference is hard to see on a map and easy to feel in a fan.
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, VP_MAX_RATIO));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  /**
   * The yellow stroke round a selected object.
   *
   * Drawn in screen space, off a mask of what the selection actually covers,
   * rather than out of the object's own edges. Two goes at doing it from the
   * geometry both came out wrong in the same way. `EdgesGeometry` drew every
   * crease over 25 degrees and read as a wireframe cage; a real silhouette,
   * computed per frame from which faces turn away from the eye, was right about
   * the outer boundary but drew every *interior* fold it could see as well —
   * the rim of a recessed panel, the corner posts set into a wall — because
   * those are silhouette edges too. They are honest lines and not what was
   * asked for. What was asked for is the stroke round a sprite: one contour, at
   * the outside, a couple of pixels thick.
   *
   * A mask gives that directly. The selection is rendered to an offscreen
   * buffer, the edge of the shape it covers is found and thickened, and the
   * result is laid over the frame — so the contour is the one the *camera*
   * sees, interpenetrating parts and all, and its width is in pixels rather
   * than in metres, which is what makes it read the same on a crate and on a
   * thirty-metre wall.
   *
   * The cost is that the viewport now renders through a composer instead of
   * straight to the canvas; the two settings below are what that costs to keep
   * honest.
   */
  _initOutline() {
    this.composer = new EffectComposer(this.renderer);
    // EffectComposer makes its own buffers and makes them single-sampled, which
    // throws away the `antialias: true` the canvas was created with — every
    // model edge and every line of the grid goes to stairs. Both buffers are
    // asked for the 4x the canvas had. Safe here because nothing has rendered
    // yet, so neither framebuffer has been built.
    this.composer.renderTarget1.samples = 4;
    this.composer.renderTarget2.samples = 4;
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.outline = new SelectionOutlinePass(
      this.renderer.getSize(new THREE.Vector2()), this.scene, this.camera);
    this.outline.visibleEdgeColor.setHex(ACCENT);
    // The same yellow for the parts of the contour that something is standing
    // in front of, so the stroke shows through walls, floors and other pieces
    // and closes into one unbroken loop wherever the selection happens to be.
    //
    // These two colours are the pass's whole answer to occlusion: it splits the
    // contour into the stretches the camera can see and the stretches it
    // cannot, and paints each in its own colour. They used to differ — hidden
    // in black, which the additive overlay draws as nothing — and that made the
    // stroke a report on what was in front of the selection rather than a mark
    // on the selection itself. Looking down at a stack, the piece you had just
    // picked was the one piece with no outline; a crate behind a wall, or a pad
    // lying flat in the floor, had none either. The mark has one job, which is
    // to say *this is the thing you are about to move*, and it cannot do that
    // job only while nothing is in the way.
    this.outline.hiddenEdgeColor.setHex(ACCENT);
    this.outline.edgeGlow = 0;        // a stroke, not a halo
    this.outline.edgeStrength = 6;
    this.outline.edgeThickness = 2;
    this.composer.addPass(this.outline);

    // Render targets hold linear colour. This is what turns it back into sRGB
    // for the screen — the job each material's own shader was doing while the
    // renderer drew straight to the canvas.
    this.composer.addPass(new OutputPass());
  }

  _initScene() {
    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 500);
    this.camera.position.set(7, 6, 9);

    this.scene.add(new THREE.HemisphereLight(0x9fc4e0, 0x1a2028, 2.0));
    const key = new THREE.DirectionalLight(0xfff2df, 2.4);
    key.position.set(6, 12, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const s = 14;
    key.shadow.camera.left = -s;
    key.shadow.camera.right = s;
    key.shadow.camera.top = s;
    key.shadow.camera.bottom = -s;
    key.shadow.camera.far = 60;
    key.shadow.bias = -0.0012;
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x7fa8c9, 0.7);
    fill.position.set(-7, 5, -6);
    this.scene.add(fill);

    // Ground catches shadows but is otherwise invisible.
    //
    // And does not write depth, for the same reason none of the other ground
    // layers below do. A shadow catcher is two hundred metres of nothing, and a
    // plane of nothing standing in the depth buffer hides everything under the
    // floor behind it — which is exactly where the Under ground preview draws
    // its ghosts.
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.ShadowMaterial({ opacity: 0.32, depthWrite: false })
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    // Two millimetres under the floor rather than on it. A domination zone is a
    // flat quad at exactly y = 0 and was fighting this plane for the same
    // pixels; dropping the shadow catcher below the floor leaves y = 0 to the
    // objects that actually sit there.
    this.ground.position.y = -0.002;
    this.scene.add(this.ground);

    // Everything that lives at floor level is coplanar with everything else at
    // floor level, and the depth buffer cannot separate them — which is what
    // made the grid strobe against the shadow plane and the domination rings
    // strobe against both. So the ground layers are stacked in a few
    // millimetres, smallest first, and none of them writes depth.
    this.grid = new THREE.GridHelper(40, 160, 0x2f4553, 0x1c2831);
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.75;
    this.grid.material.depthWrite = false;
    this.grid.position.y = -0.006;
    this.grid.renderOrder = -2;
    this.scene.add(this.grid);

    // A bolder cross through the middle of the arena, so the halfway line is
    // findable when building something symmetrical. Sized in setBounds.
    //
    // Thin quads rather than lines: WebGL ignores `linewidth` on every desktop
    // driver, so a LineBasicMaterial cannot be made any heavier than the grid
    // it has to stand out from. A three centimetre strip can.
    this.centreLines = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        color: 0x5f8ba4, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide,
      })
    );
    this.centreLines.position.y = -0.004;
    this.centreLines.renderOrder = -1;
    this.scene.add(this.centreLines);

    this.boundsGroup = new THREE.Group();
    this.scene.add(this.boundsGroup);

    this.navGroup = new THREE.Group();
    this.scene.add(this.navGroup);

    // The design's own frame, and the parent of every map object.
    //
    // Map objects used to hang off the scene, which is the same thing as long
    // as there is one place to stand. A venue layer is a second one: the design
    // is the design, and the hall decides where in the room it sits. Putting
    // that placement on a group above the objects means aligning a map moves
    // nothing in it -- the file still says what it always said, and what
    // changes is one transform belonging to the layer.
    //
    // Which is why everything that reads an object back for the file reads it
    // *through* this group: see `designPose`. At rest the group is identity and
    // the arithmetic is exactly what it was.
    this.mapRoot = new THREE.Group();
    this.scene.add(this.mapRoot);
    // The arena outline belongs to the design rather than to the room, so it
    // travels with it: in a venue layer the box is the thing being lined up
    // against the walls, and left at the origin it would be drawn around
    // nothing while the map stood somewhere else.
    this.mapRoot.add(this.boundsGroup);

    // A venue template's walls: drawn to align against, never picked, never
    // exported. They are deliberately not in `this.objects`, which is what
    // keeps them out of the file, the outliner, the selection, the undo
    // snapshot and the count of what is outside the arena -- all of which ask
    // that list what the map is made of.
    this.venueGroup = new THREE.Group();
    this.scene.add(this.venueGroup);

    // Where the array and mirror tools draw what they are about to make. Not
    // part of `objects`, so nothing can select one, pick one, frame one or
    // export one — a ghost is a picture of an intention, not an object.
    this.ghostGroup = new THREE.Group();
    this.scene.add(this.ghostGroup);
    this.ghostMaterial = new THREE.MeshStandardMaterial({
      color: ACCENT, roughness: 0.65, metalness: 0,
      // Solid enough to read as the model it stands for, thin enough to be
      // obviously a proposal rather than an object. Depth writing stays *on*:
      // without it every ghost in a row shows through every other one and a
      // wall of them comes out as one flat slab of gold, which answers neither
      // "how many" nor "how far apart". Front faces only, as everything here
      // is, so a ghost cannot hide behind its own back wall.
      transparent: true, opacity: 0.62, depthWrite: true,
    });
    // The exception, for the ghosts that land under the floor. Under ground
    // puts a piece where by definition nothing can be seen — which is the
    // point of it, and useless in a preview whose whole job is to show where
    // the piece is going to end up. Depth testing off, drawn last, so it reads
    // as the hologram it is: the object itself is standing over the top of it,
    // and the floor is in the way as well.
    this.ghostThroughMaterial = new THREE.MeshStandardMaterial({
      color: ACCENT, roughness: 0.65, metalness: 0,
      transparent: true, opacity: 0.4, depthWrite: false, depthTest: false,
    });
    this.ghostGroup.renderOrder = 3;

    // The skin worn by an object outside the playable square. Unlit and flat,
    // because this is a marking rather than a material — a shaded red object
    // reads as a red object, and the point is that something is wrong with
    // where it is. Offset a hair towards the camera so it does not fight the
    // surface it covers for the same pixels.
    this._alarmMaterial = new THREE.MeshBasicMaterial({
      color: ALARM, transparent: true, opacity: 0.85,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      side: THREE.DoubleSide,
    });

    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);
  }

  _initControls() {
    this.orbit = new OrbitControls(this.camera, this.canvas);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.maxPolarAngle = Math.PI * 0.499;
    this.orbit.target.set(0, 0.75, 0);
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Left is reserved for selection. Middle orbits, right pans, Alt+Left orbits.
    this._altDown = false;
    this.orbitAtCursor = false;
    // The mouse scheme until the top bar says otherwise; the buttons above are
    // what it means. The trackpad scheme is three two-finger gestures on top of
    // them — see `_initWheel`.
    this.trackpad = false;
    // Orbit and pan run backwards for some trackpad users' taste — natural-
    // scrolling pads, mostly. Zoom is left alone either way; see `setView('top')`.
    this.trackpadInverted = false;
    this._pivotRay = new THREE.Raycaster();
    this._groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    // The working set for `_turnAbout`, which a pad can call a dozen times
    // between two frames and should not be allocating in.
    this._turn = {
      up: new THREE.Vector3(0, 1, 0),
      spherical: new THREE.Spherical(),
      offset: new THREE.Vector3(),
      axis: new THREE.Vector3(),
      pivot: new THREE.Vector3(),
      yaw: new THREE.Quaternion(),
      pitch: new THREE.Quaternion(),
      turn: new THREE.Quaternion(),
    };
    this._applyOrbitButtons();
    this._initCursorOrbit();
    this._initWheel();

    // One gizmo, doing move, rotate and scale at once. There used to be a mode
    // switch and three single-purpose gizmos behind it; the combined one covers
    // all of it, so the switch went and TransformControls with it.
    this.gizmo = new ComboGizmo(this.camera, this.canvas);
    this.scene.add(this.gizmo);

    this.gizmo.addEventListener('dragging-changed', (e) => {
      this.orbit.enabled = !e.value;
      if (e.value) this._beginDrag();
      else this._endDrag();
    });
    this.gizmo.addEventListener('objectChange', () => {
      this._constrainDuringDrag();
      this.emit('transform');
    });

    // Ctrl is held to marquee- or click-add several objects to the selection
    // — the gizmo sitting on the last-picked one is only in the way of seeing
    // what else is under the cursor while that's happening. `_ctrlDown` is
    // remembered past the keypress too, since `rebuildPivot` re-attaches (and
    // re-shows) the gizmo on every selection change, including the ones ctrl
    // itself is causing.
    this._ctrlDown = false;
    addEventListener('keydown', (e) => {
      if (e.key === 'Alt') { this._altDown = true; this._applyOrbitButtons(); }
      if (e.key === 'Control' || e.key === 'Meta') {
        this._ctrlDown = true;
        if (this.gizmo.object && !this.gizmo.dragging) this.gizmo.visible = false;
      }
    });
    addEventListener('keyup', (e) => {
      if (e.key === 'Alt') { this._altDown = false; this._applyOrbitButtons(); }
      if (e.key === 'Control' || e.key === 'Meta') {
        this._ctrlDown = false;
        if (this.gizmo.object) this.gizmo.visible = true;
      }
    });
    // Alt+tabbing away leaves the keyup on the other window, and the left
    // button would still be orbiting when you came back.
    addEventListener('blur', () => {
      this._altDown = false;
      this._applyOrbitButtons();
      this._ctrlDown = false;
      if (this.gizmo.object) this.gizmo.visible = true;
    });
  }

  /**
   * Which button does what, given whether Alt is held and who is orbiting.
   *
   * With "orbit at cursor" on, the rotate buttons are handed to
   * `_initCursorOrbit` instead: OrbitControls can only ever turn about its own
   * target, so taking the button away from it is what makes another pivot
   * possible at all.
   */
  _applyOrbitButtons() {
    const rotate = this.orbitAtCursor ? null : THREE.MOUSE.ROTATE;
    this.orbit.mouseButtons = {
      LEFT: this._altDown ? rotate : null,
      MIDDLE: rotate,
      RIGHT: THREE.MOUSE.PAN,
    };
  }

  /** Orbit the world, or orbit whatever the pointer was on. */
  setOrbitAtCursor(on) {
    this.orbitAtCursor = !!on;
    this._applyOrbitButtons();
    this.emit('mode');
  }

  /**
   * Which input the view is being driven with.
   *
   * Nothing here can be worked out by asking the browser: a two-finger drag and
   * a wheel notch arrive as the same event, and a laptop with a mouse plugged in
   * has both. So it is a switch, and this is what it sets.
   */
  setTrackpad(on, inverted = false) {
    this.trackpad = !!on;
    this.trackpadInverted = !!on && !!inverted;
    this.emit('mode');
  }

  /** A client point as the -1..1 pair a raycaster wants. */
  _ndcAt(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(
      ((clientX - r.left) / r.width) * 2 - 1,
      -((clientY - r.top) / r.height) * 2 + 1,
    );
  }

  /**
   * What a camera gesture is allowed to aim at.
   *
   * A piece being carried during a placement rides on the cursor, so it is
   * always under the pointer and always at the same place on the screen.
   * Orbiting about it would be turning about something that moves with the
   * camera, which moves nothing at all, and zooming towards it would be zooming
   * towards nothing.
   */
  _pickTargets() {
    return this.placing
      ? this.pickable().filter((m) => !this.placing.meshes.includes(m))
      : this.pickable();
  }

  /**
   * What the pointer is on: an object, failing that the floor, failing
   * that — the pointer is on the sky — the view target, exactly the fallback
   * order `_zoomGesture` uses. `pickable()` only ever holds placed objects,
   * never the ground plane itself, so without the floor test here a cursor
   * anywhere over open ground fell straight through to the view target —
   * indistinguishable from "orbit at cursor" being off, which is most of
   * where the pointer actually sits on an open map.
   */
  _pivotUnder(clientX, clientY) {
    this.camera.updateMatrixWorld();
    this._pivotRay.setFromCamera(this._ndcAt(clientX, clientY), this.camera);
    const hit = this._pivotRay
      .intersectObjects(this._pickTargets(), true)
      .find((h) => h.object.isMesh);
    if (hit) return hit.point.clone();
    const point = new THREE.Vector3();
    if (this._pivotRay.ray.intersectPlane(this._groundPlane, point)) return point;
    return this.orbit.target.clone();
  }

  /**
   * Turn the camera and the view target about `pivot`, as one rigid body.
   *
   * The angles are OrbitControls' own — a drag of the viewport's height is a
   * full turn, both ways — so every gesture that turns the view feels the same
   * under the hand, whichever scheme it came from. Moving the pair together is
   * what lets the pivot be somewhere other than the target at all: OrbitControls
   * can only ever turn about its own target, and setting that target to the
   * picked point would have snapped the camera round to look at it first.
   *
   * The pitch is clamped against the *target*, not the pivot, because that is
   * what OrbitControls will re-assert on the next update; clamping the wrong one
   * lets the camera past the limit and gets it shoved back a frame later.
   */
  _turnAbout(pivot, dTheta, dPhi) {
    const s = this._turn;
    // Taken by value first: callers pass the view target itself when there is no
    // other pivot, and the target is about to move.
    s.pivot.copy(pivot);

    // Where the camera stands relative to what it is looking at: the heading
    // gives the axis to pitch about, and the elevation is the one with a limit
    // on it.
    s.spherical.setFromVector3(s.offset.copy(this.camera.position).sub(this.orbit.target));
    const phi = THREE.MathUtils.clamp(
      s.spherical.phi + dPhi, 1e-6, this.orbit.maxPolarAngle) - s.spherical.phi;
    // The screen's own right, in world terms — perpendicular to up and to the
    // vertical plane the camera sits in.
    s.axis.set(Math.cos(s.spherical.theta), 0, -Math.sin(s.spherical.theta));
    s.yaw.setFromAxisAngle(s.up, dTheta);
    s.pitch.setFromAxisAngle(s.axis, phi);
    s.turn.copy(s.yaw).multiply(s.pitch);

    this.camera.position.sub(s.pivot).applyQuaternion(s.turn).add(s.pivot);
    this.orbit.target.sub(s.pivot).applyQuaternion(s.turn).add(s.pivot);
  }

  /**
   * Turning the view about the point under the pointer rather than about the
   * middle of the view.
   *
   * The distinction only matters once you are working close in. OrbitControls
   * turns about its target, which sits wherever the last frame or pan left it —
   * so leaning in on a doorway at the far end of the arena and then orbiting
   * swings the whole map past you and the doorway leaves the screen. Picking the
   * pivot off the pointer means the thing you are looking at is the thing that
   * stays still.
   *
   * The camera *and* the target turn about the picked point together, as one
   * rigid body — `_turnAbout` does the work, and the trackpad's two-finger orbit
   * shares it. That is what keeps the view from jumping the moment the button
   * goes down: nothing moves until the pointer does.
   */
  _initCursorOrbit() {
    let drag = null;

    this.canvas.addEventListener('pointerdown', (e) => {
      // Placing an object is exactly when you most want to look around — to see
      // where the piece has to go before you drop it. This used to bail out
      // while `placing` was set, which with "orbit at cursor" on left nothing at
      // all on the middle button, since `_applyOrbitButtons` has already taken
      // it off OrbitControls by then.
      if (!this.orbitAtCursor || this.preview) return;
      const wants = e.button === 1 || (e.button === 0 && e.altKey);
      // A handle under the pointer belongs to the gizmo, Alt or no Alt.
      if (!wants || this.gizmo.dragging || this.gizmo.hovered) return;
      e.preventDefault();
      drag = { x: e.clientX, y: e.clientY, pivot: this._pivotUnder(e.clientX, e.clientY) };
      this.canvas.setPointerCapture?.(e.pointerId);
    });

    addEventListener('pointermove', (e) => {
      if (!drag) return;
      const height = this.canvas.getBoundingClientRect().height || 1;
      const dTheta = (-2 * Math.PI * (e.clientX - drag.x)) / height;
      const dPhi = (-2 * Math.PI * (e.clientY - drag.y)) / height;
      drag.x = e.clientX;
      drag.y = e.clientY;
      this._turnAbout(drag.pivot, dTheta, dPhi);
    });

    const end = (e) => {
      if (!drag) return;
      drag = null;
      // Asking to release a pointer that was never captured throws.
      if (this.canvas.hasPointerCapture?.(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    };
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  }

  /**
   * The wheel, the trackpad, and which of the two is talking.
   *
   * A pad's two-finger drag reaches the page as a stream of `wheel` events — the
   * same event a mouse notch arrives as, with different numbers in it and
   * whatever modifiers are held. Nothing in the event says which device sent it,
   * and a laptop with a mouse plugged in has both, so the answer comes from the
   * switch in the top bar and not from the browser. Either way it has to be one
   * listener: two listeners on one event would both fire, both call
   * `preventDefault`, and both move the camera.
   *
   * The pad's scheme is Blender's, because anyone who has built a map before
   * already has it in their fingers — two fingers turn the view, Shift and two
   * fingers slide it, Ctrl or the OS key and two fingers zoom. Blender's fourth
   * gesture, a two-finger tap for a right click, needs nothing here: the
   * operating system has already turned it into one before the page hears about
   * it, so the menu on the right button answers it as it always did.
   *
   * The deltas are taken as the fingers' own direction, which is how Windows and
   * Linux report a pad by default and what makes each gesture the twin of the
   * mouse drag it stands in for. A pad set to "natural" scrolling — the default
   * on macOS — reports them the other way up, and the gestures come out
   * inverted; turning that setting off is the fix, but for whoever would
   * rather flip the sign here instead the top bar's switch has a third
   * position, Trackpad Inverted — `trackpadInverted` below, on orbit and pan
   * only. Zoom keeps its one direction under every scheme.
   */
  _initWheel() {
    // The dolly this replaces. Left on, both would answer the same wheel.
    this.orbit.enableZoom = false;

    const onZoom = this._zoomGesture();
    const onPan = this._panGesture();
    const onOrbit = this._orbitGesture();

    this.canvas.addEventListener('wheel', (e) => {
      // Mid-drag the gizmo is holding the object against a plane pinned to this
      // camera; moving it under the drag would throw the piece across the map.
      // In the walkaround the camera belongs to a pair of feet, not to a wheel.
      if (this.gizmo.dragging || this.preview) return;
      e.preventDefault();
      // Ctrl and the OS key are the pad's zoom, and they are also what a browser
      // puts on a pinch, from a pad or a touchscreen alike. Sending both down the
      // same path means a pinch zooms under either scheme, and the mouse wheel
      // keeps every modifier it ever had.
      if (!this.trackpad || e.ctrlKey || e.metaKey) onZoom(e);
      else if (e.shiftKey) onPan(e);
      else onOrbit(e);
    }, { passive: false });
  }

  /**
   * A wheel event's deltas, in pixels.
   *
   * Firefox reports a mouse notch in lines and a pad's drag in pixels, and the
   * two cannot be scaled by the same number: anything measured against the
   * height of the viewport has to be in the same unit the height is in.
   */
  _wheelPixels(e) {
    const scale = e.deltaMode === 1 ? WHEEL_LINE : e.deltaMode === 2 ? WHEEL_PAGE : 1;
    return { x: e.deltaX * scale, y: e.deltaY * scale };
  }

  /**
   * Two fingers on the pad, turning the view.
   *
   * The same law as the middle button's drag, down to the shared `_turnAbout`, so
   * the pad and the mouse turn the view at the same rate and about the same
   * point. What the pad needs on top is a gesture: the pivot is picked once and
   * kept, rather than picked afresh on every event. A pad sends a dozen of these
   * between two frames, and re-picking each time would chase the surface as the
   * view turned under it — every event aiming somewhere slightly different, and
   * the turn wandering off whatever it started on. A gap of `PAD_IDLE` with
   * nothing arriving is what ends the gesture, which also keeps a coasting tail
   * turning about the point the fingers chose rather than picking a new one.
   */
  _orbitGesture() {
    let pivot = null;
    let last = 0;
    return (e) => {
      const idle = e.timeStamp - last > PAD_IDLE;
      last = e.timeStamp;
      // With "orbit at cursor" off there is nothing to latch onto and nothing to
      // cast for: the pivot is the view target, wherever the last pan or zoom
      // left it, exactly as it is for the mouse.
      if (!this.orbitAtCursor) pivot = this.orbit.target;
      else if (!pivot || idle) pivot = this._pivotUnder(e.clientX, e.clientY);

      const height = this.canvas.getBoundingClientRect().height || 1;
      const { x, y } = this._wheelPixels(e);
      const sign = this.trackpadInverted ? 1 : -1;
      this._turnAbout(pivot, (sign * 2 * Math.PI * x) / height, (sign * 2 * Math.PI * y) / height);
    };
  }

  /**
   * Shift and two fingers on the pad, sliding the view.
   *
   * The arithmetic is OrbitControls' own, so this is the pan on the right button
   * by another route: a pixel is measured against the height of the frustum at
   * the distance being looked at, which is what holds it together at every scale
   * — whatever is under the fingers keeps pace with them, a metre away or thirty.
   *
   * Camera and target move as one, so a pan slides the view without turning it,
   * and the next orbit still pivots on what is in front of you.
   */
  _panGesture() {
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const offset = new THREE.Vector3();

    return (e) => {
      // The camera's basis is only rebuilt when a frame renders, and a pad can
      // send a dozen of these in between.
      this.camera.updateMatrixWorld();
      const height = this.canvas.getBoundingClientRect().height || 1;
      const { x, y } = this._wheelPixels(e);
      // Half the frustum's height in metres, out where the view is pointed.
      const reach = this.camera.position.distanceTo(this.orbit.target)
        * Math.tan((this.camera.fov / 2) * THREE.MathUtils.DEG2RAD);
      const perPixel = (2 * reach) / height;

      // The screen's own right and up, in world terms, so the slide follows the
      // fingers however the view is pitched.
      right.setFromMatrixColumn(this.camera.matrix, 0);
      up.setFromMatrixColumn(this.camera.matrix, 1);
      const sign = this.trackpadInverted ? 1 : -1;
      offset.copy(right).multiplyScalar(sign * x * perPixel).addScaledVector(up, -sign * y * perPixel);
      this.camera.position.add(offset);
      this.orbit.target.add(offset);
    };
  }

  /**
   * The wheel, or Ctrl and two fingers, as a step towards whatever the pointer
   * is over.
   *
   * OrbitControls measures its dolly against the orbit target, and both of that
   * rule's halves go wrong here. The step is a share of the distance to the
   * *target*, so once the target is close the wheel does almost nothing however
   * far away the thing you are actually looking at is; and the camera converges
   * on the target and stops, which is the "scroll limit" — not a setting, but
   * the target sitting in the way. Panning is what makes it bite. Pan moves the
   * camera and the target together, so a target left ten centimetres away by an
   * earlier close-up stays ten centimetres away for the rest of the session,
   * and the wheel is then permanently stuck at millimetre steps.
   *
   * So the wheel is measured against the surface under the pointer instead. The
   * step is a fixed *proportion* of that distance, which is what makes it
   * adaptive in both directions at once: thirty metres out over the far end of
   * the arena, a notch is metres; a hand's breadth from a crate, the same notch
   * is millimetres. Nothing needs a limit, because a proportion of the gap can
   * never close the gap — the surface is approached by halves and never
   * reached. Moving the pointer to something further off is all it takes to
   * start covering ground again.
   *
   * The camera travels along the ray through the pointer rather than along its
   * own axis, so whatever is under the pointer stays under the pointer: the
   * point is on that ray and the camera does not turn, so it cannot leave. The
   * target is then dropped back onto the view axis at the new distance, which
   * is what keeps it from going stale — every scroll leaves the orbit pivot on
   * the thing being looked at, so orbiting and the next scroll both stay honest.
   */
  _zoomGesture() {
    // How much of the distance one pixel of wheel is worth. A notch of a mouse
    // wheel is 100 of them in most browsers, so about a sixth of the gap.
    const RATE = 0.0015;
    // Close enough to read the grain on a crate, and still twice the near
    // plane, so the surface being approached does not clip away as you arrive.
    const NEAR_GAP = 0.12;
    // Far enough that the arena is a speck, and well inside the far plane. Not
    // a limit anybody meets by scrolling; a floor under "lost in the void".
    const FAR_GAP = 400;

    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const point = new THREE.Vector3();
    const forward = new THREE.Vector3();
    const step = new THREE.Vector3();

    return (e) => {
      // A trackpad can deliver a dozen of these between two frames, and the
      // camera's world matrix is only rebuilt when a frame renders. Cast off a
      // matrix that is two moves out of date and the ray leaves from where the
      // camera used to be, which sends the next step somewhere unrelated —
      // upwards, usually, and then the ground is no longer under the pointer
      // and the one after that is wilder still.
      this.camera.updateMatrixWorld();
      ray.setFromCamera(this._ndcAt(e.clientX, e.clientY), this.camera);
      const hit = ray.intersectObjects(this._pickTargets(), true).find((h) => h.object.isMesh);
      // Failing an object, the floor; failing that — the pointer is on the sky —
      // whatever the view is already turned towards, which at least keeps the
      // step the size it was a moment ago.
      if (hit) point.copy(hit.point);
      else if (!ray.ray.intersectPlane(plane, point)) {
        ray.ray.at(this.camera.position.distanceTo(this.orbit.target), point);
      }

      const gap = this.camera.position.distanceTo(point);
      // Exponential, so the wheel is symmetrical: what one notch in takes off,
      // one notch out puts back. Clamped because a trackpad flick can arrive as
      // a single event of several thousand pixels.
      const scale = Math.exp(THREE.MathUtils.clamp(this._wheelPixels(e).y * RATE, -1, 1));
      const next = THREE.MathUtils.clamp(gap * scale, NEAR_GAP, FAR_GAP);

      step.copy(point).sub(this.camera.position).normalize();
      this.camera.position.addScaledVector(step, gap - next);
      this.camera.getWorldDirection(forward);
      this.orbit.target.copy(this.camera.position).addScaledVector(forward, next);
    };
  }

  emit(name, detail) {
    // Everything the viewport reports is something that changed on screen.
    this.invalidate?.();
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  // -- object lifecycle -----------------------------------------------------

  materialFor(def) {
    const opacity = def.opacity ?? 1;
    const key = `${def.color}|${opacity}${def.unknown ? '!' : ''}`;
    if (!this._materials.has(key)) {
      this._materials.set(
        key,
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(def.color),
          roughness: 0.82,
          metalness: 0.04,
          flatShading: false,
          ...translucency(opacity),
        })
      );
    }
    return this._materials.get(key);
  }

  /**
   * Take the id counter past `n`, so nothing minted from here on can collide
   * with an id that arrived in a file.
   *
   * A project carries the id of every object it holds, because a venue layer
   * names the ones it has stopped inheriting and those names have to still
   * mean the same objects tomorrow. Opening one therefore brings ids in from
   * outside this counter's history, and a fresh viewport counting from 1 would
   * hand the same numbers out again. See `identifyObjects` in `project.js`,
   * which adopts before it mints for the same reason.
   */
  seedObjectIds(n) {
    if (Number.isInteger(n) && n > this._nextId) this._nextId = n;
  }

  /** The id the next new object will get, without taking it. */
  peekNextId() {
    return this._nextId;
  }

  /**
   * Add a map object. `mo` uses Unity values, exactly as they appear in the
   * file, so nothing is lost on the way in or out.
   */
  addObject(mo) {
    const def = defFor(mo);
    const mesh = new THREE.Mesh(geometryFor(def), this.materialFor(def));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = {
      // Its own id if it is coming back from somewhere that kept one -- a venue
      // being reopened, an undo -- and a fresh one otherwise. `seedObjectIds`
      // keeps the counter ahead of anything a file brought in.
      id: Number.isInteger(mo.id) ? mo.id : this._nextId++,
      def,
      // The subtype and its extra fields belong to the object, not the catalog
      // entry: a spawner whose weapon the user changed still has to export the
      // value it actually carries.
      objectType: mo.$type || def.objectType || 'MapObject',
      props: { ...(def.props || {}), ...(mo.props || {}) },
      raw: mo.raw || null,
      dirty: !!mo.dirty,
      group: null,
      // The venue this object belongs to and no other, or null for the design.
      // `designObjects` is the map; everything else on screen is one hall's.
      // Stated explicitly wins, including an explicit null -- an undo puts back
      // design objects and venue objects together, and each has to land where
      // it came from rather than wherever the editor is standing.
      layer: mo.layer !== undefined ? mo.layer : this.newObjectLayer,
      // Put away by hand, and nothing to do with the map: an undo has to bring
      // this back with the object, and an export has to ignore it entirely.
      hidden: !!mo.hidden,
    };
    // After `userData`, which it writes into — and which is replaced wholesale
    // just above.
    this._setMaterial(mesh, mesh.material);
    mesh.position.fromArray(convertPosition(mo.position));
    mesh.quaternion.fromArray(unityEulerToQuat(mo.rotation));
    mesh.scale.set(mo.scale.x, mo.scale.y, mo.scale.z);
    this.mapRoot.add(mesh);
    this.objects.push(mesh);
    this._refreshBadge(mesh);
    this._refreshFigure(mesh);
    this._refreshWeapon(mesh);
    this._refreshScreen(mesh);
    this._refreshEdges(mesh);
    this._refreshText(mesh);
    this._refreshImage(mesh);
    this._refreshField(mesh);
    this._refreshOutside(mesh);
    this.applyVisibility(mesh);
    if (def.model && !this.usePlaceholders) this._swapInModel(mesh, def);
    return mesh;
  }

  /**
   * Swap the whole scene between the real prefabs and the procedural
   * placeholders. The placeholders are what the open-source build ships, and
   * the only way to tell whether one of them resembles the piece it stands in
   * for is to look at both in the same viewport.
   *
   * Geometry and material only — nothing about the map changes, so this cannot
   * dirty an object or move it.
   */
  setUsePlaceholders(on) {
    const next = !!on;
    if (next === this.usePlaceholders) return;
    this.usePlaceholders = next;
    for (const mesh of this.objects) {
      const def = mesh.userData.def;
      if (!def.model) continue;
      if (next) {
        this._dropFixedPart(mesh);
        mesh.geometry = geometryFor(def);
        this._setMaterial(mesh, this.materialFor(def));
        this._reskinOutside(mesh);
        this._refreshField(mesh);
        // All three of these are placed off the geometry's own box, which has
        // just changed shape underneath them.
        this._refreshScreen(mesh);
        this._refreshEdges(mesh);
        this._refreshText(mesh);
        this._refreshImage(mesh);
        const figure = this._figures.get(mesh)?.child;
        if (figure) figure.position.y = mesh.geometry.boundingBox.max.y;
      } else {
        this._swapInModel(mesh, def);
      }
    }
    this.rebuildPivot();
    this.emit('change');
  }

  /**
   * Part of a prefab that must not stretch when the object is resized.
   *
   * A player spawn zone is a floor area you drag out to whatever size the team
   * needs, with a machine standing at one corner of it. The map object's scale
   * is the size of the *area*; the machine keeps its own size and rides the
   * corner. Merging the two and scaling the lot would stretch the machine along
   * with the floor.
   *
   * The fixed part is a child of the object, so it follows position, rotation
   * and the corner as the area grows, and its scale is inverted each frame to
   * cancel the parent's.
   */
  _splitFixedPart(mesh, def, parts) {
    const pattern = def.fixedParts;
    if (!pattern) return { scaled: parts, fixed: [] };
    const re = new RegExp(pattern, 'i');
    const scaled = [], fixed = [];
    for (const p of parts) (re.test(p.path) ? fixed : scaled).push(p);
    // All of it fixed, or none of it, means the split has nothing to say.
    return scaled.length && fixed.length ? { scaled, fixed } : { scaled: parts, fixed: [] };
  }

  _attachFixedPart(mesh, def, fixed, dropY) {
    this._dropFixedPart(mesh);
    if (!fixed.length) return;
    // Never tiled: this is the part that keeps its own size, so there is no
    // scale for a texture to repeat with.
    const model = mergeForDisplay(fixed, def.color, def.opacity ?? 1, def.tintModel === true,
      def.cutout === true, false);
    model.geometry.translate(0, dropY, 0);
    const child = new THREE.Mesh(model.geometry, model.materials);
    child.userData.fixedScale = true;
    mesh.add(child);
    this._fixedParts.set(mesh, child);
  }

  _dropFixedPart(mesh) {
    const child = this._fixedParts.get(mesh);
    if (!child) return;
    child.removeFromParent();
    this._fixedParts.delete(mesh);
  }

  // -- getting things out of the way ------------------------------------------
  // Two switches, one idea. An arena full of invisible walls is an arena you
  // cannot see, which is the one drawback of drawing them at all: a boundary is
  // placed around a real sofa, so it stands exactly where you want to look. And
  // a roof, a mezzanine or an outer wall is in front of everything you are
  // trying to build under it, which is what **Hide** on the right-click menu is
  // for — the same problem one object at a time.
  //
  // Neither changes the map. Nothing is marked dirty, nothing is written and
  // nothing is left out of the export: a hidden object goes into the file
  // exactly as it would have done, because this is a way of looking rather than
  // a way of building. `userData.hidden` rides along in the undo snapshot the
  // way `locked` does, so an undo does not resurrect a roof you put away.
  //
  // What "out of the way" has to mean, and the reason `pickable` exists: a
  // hidden object is not there for *anything*. Not for a click, not for a
  // marquee, not for a drop to land on, not for the wheel to measure its zoom
  // against, and not for Orbit at cursor to turn about. A roof you have hidden
  // and can still catch the camera on is a roof you have not hidden. It also
  // leaves the selection, because a selection you cannot see is a gizmo
  // floating in mid-air over nothing.

  /** Hide, or show, every object the Boundaries pack owns. */
  setHideBoundaries(on) {
    const next = !!on;
    if (next === this.hideBoundaries) return;
    this.hideBoundaries = next;
    this._refreshVisibility();
    this._refreshVenueVisibility();
  }

  /**
   * Put these objects away, or bring them back.
   *
   * Per object rather than per kind, and by hand rather than by rule, which is
   * the whole difference from the boundaries switch: what is in the way is
   * whatever happens to be in the way of the thing you are building now.
   */
  setHidden(meshes, hidden) {
    for (const m of meshes) m.userData.hidden = !!hidden;
    this._refreshVisibility();
  }

  /**
   * Bring every hand-hidden object back into view for as long as this is on.
   *
   * Not the same as unhiding them: they come back **faded**, still marked as
   * put away, and turning the switch off puts them back where they were. That
   * is what makes it a way of finding them — a roof drawn exactly like every
   * other object is a roof you cannot pick out of the map to bring back.
   */
  setShowHidden(on) {
    const next = !!on;
    if (next === this.showHidden) return;
    this.showHidden = next;
    this._refreshVisibility();
  }

  /** How many objects are put away by hand. */
  hiddenCount() {
    return this.objects.reduce((n, m) => n + (m.userData.hidden ? 1 : 0), 0);
  }

  /**
   * Re-apply both switches across the map, and drop anything that has just gone
   * out of sight from the selection.
   */
  _refreshVisibility() {
    let dropped = false;
    for (const mesh of this.objects) {
      this.applyVisibility(mesh);
      if (!mesh.visible && this.selection.delete(mesh)) dropped = true;
    }
    if (dropped) {
      this.rebuildPivot();
      this._syncOutline();
      this.emit('selection');
    }
    this.emit('change');
  }

  /** Whether one object is drawn at all, given the switches above. */
  applyVisibility(mesh) {
    const away = !!mesh.userData.hidden;
    mesh.visible = !(this.hideBoundaries && isBoundary(mesh.userData.def))
      && !(away && !this.showHidden)
      && !this.replacedHere(mesh)
      && !(this.preview?.clean && this._notInHeadset(mesh.userData.def));
    this._applyFade(mesh);
  }

  /**
   * Whether this is one of the design's objects that the venue on screen has
   * taken its own copy of.
   *
   * One definition, because two things ask: what gets drawn, and what the
   * outliner lists. The object is still the map's and still in its file; it is
   * simply not part of what this hall plays, and its replacement is standing in
   * the same spot.
   */
  replacedHere(mesh) {
    return !mesh.userData.layer && this.detachedHere.has(mesh.userData.id);
  }

  /**
   * Which of the design's objects the venue on screen has stopped inheriting.
   *
   * They stay in `objects`, because `objects` is what the map is written from
   * and the map still has them -- what changes is that this hall is not showing
   * them, since it is showing its own copy standing in their place instead.
   */
  setDetachedHere(ids) {
    this.detachedHere = new Set(ids || []);
    for (const m of this.objects) this.applyVisibility(m);
  }

  /**
   * Objects a click, a marquee, a drop, the wheel or Orbit at cursor is allowed
   * to find. Everything drawn, and nothing else.
   */
  pickable() {
    // In a venue only that venue's own objects answer the pointer. The design
    // is inherited, and dragging a piece of it here would fork that piece into
    // this hall alone -- which is a thing to mean, not a thing to do by
    // clicking. `objectAt` still finds an inherited one for the right-click
    // menu, which is where meaning it lives.
    if (this.layerAlign) return this.objects.filter((m) => m.visible && m.userData.layer);
    return this.objects.filter((m) => m.visible);
  }

  /**
   * The map: everything on screen that is not one venue's own, and not one of
   * the editor's own helpers. This is the list an export writes, a checkpoint
   * indexes and the assistant is shown, so leaving the scale figure out of it
   * is what keeps it out of all three.
   */
  designObjects() {
    return this.objects.filter((m) => !m.userData.layer && !m.userData.def?.editorOnly);
  }

  /** What the editor stands in the scene to build against, and never writes. */
  editorObjects() {
    return this.objects.filter((m) => m.userData.def?.editorOnly);
  }

  /** How many objects the game will be handed — the number the budget counts. */
  mapObjectCount() {
    return this.objects.reduce((n, m) => n + (m.userData.def?.editorOnly ? 0 : 1), 0);
  }

  /** What belongs to the venue being looked at, and to no other. */
  layerOwnObjects() {
    return this.objects.filter((m) => m.userData.layer);
  }

  /**
   * A point in the world, in the design's frame.
   *
   * Anything that puts an object somewhere the pointer chose has to come
   * through here: the pointer is in the room and an object records where it is
   * in the map, and inside a venue those are metres apart.
   */
  toDesignPoint(world) {
    this.mapRoot.updateWorldMatrix(true, false);
    return this.mapRoot.worldToLocal(world.clone());
  }

  // -- drawing a hidden object as hidden ---------------------------------------
  // With Show hidden on, a put-away object has to look put away. Faded rather
  // than tinted, so it still reads as the piece it is — you are looking for a
  // particular roof, not for "something that was hidden".
  //
  // Materials are shared between every object of a kind, so the fade cannot be
  // a property of the material the object already has: turning one crate down
  // would turn every crate down. So each material gets one faded twin, made on
  // demand and cached against the original, and the object is pointed at the
  // twin. `_setMaterial` is the only place that assigns `mesh.material`, which
  // is what keeps the two in step when the geometry is swapped underneath.

  /** Point an object at a material, remembering it as the solid one. */
  _setMaterial(mesh, material) {
    mesh.userData.solidMaterial = material;
    this._applyFade(mesh);
  }

  _applyFade(mesh) {
    const solid = mesh.userData.solidMaterial;
    if (!solid) return;
    // Ghosted either because it was put away by hand, or because the whole
    // design is standing in a hall it has not been aligned into yet.
    // The design is ghosted whole in a venue it has not been placed in yet. A
    // venue's own objects never are: solid is how you tell what belongs to this
    // hall alone from what every hall inherits.
    const faded = (this.designGhosted && !mesh.userData.layer)
      || (!!mesh.userData.hidden && this.showHidden);
    mesh.material = faded ? this._fadedOf(solid) : solid;
  }

  /** The faded twin of a material, or of a whole array of them. */
  _fadedOf(material) {
    if (Array.isArray(material)) {
      if (!this._faded.has(material)) {
        this._faded.set(material, material.map((m) => this._fadedOf(m)));
      }
      return this._faded.get(material);
    }
    if (!this._faded.has(material)) {
      const twin = material.clone();
      twin.transparent = true;
      twin.opacity = (material.opacity ?? 1) * 0.22;
      // Off, so a faded roof does not stop you seeing the floor through it —
      // which is the entire reason the roof was put away in the first place.
      twin.depthWrite = false;
      this._faded.set(material, twin);
    }
    return this._faded.get(material);
  }

  /** Cancel the parent's scale on every fixed part, once per frame. */
  _holdFixedParts() {
    for (const [mesh, child] of this._fixedParts) {
      child.scale.set(
        1 / (mesh.scale.x || 1e-6),
        1 / (mesh.scale.y || 1e-6),
        1 / (mesh.scale.z || 1e-6),
      );
    }
  }

  // -- spawned figure --------------------------------------------------------
  // An enemy spawner is a bare metal pad. What tells one apart from another is
  // what walks off it, and the assets carry a textured figure of every enemy —
  // `<Enemy>BotSpawner.glb`, a 1.7 m humanoid for the gun bots, a hovering
  // drone or a chopper for the other two. Standing one on the pad is the whole
  // difference between "a spawner" and "a sniper spawner".
  //
  // A child of the object rather than a mesh merged into it: the figure changes
  // whenever the user reticks the enemy list, and it must not join the pad's
  // outline or its picking geometry. It does inherit the object's scale, which
  // is right — a pad stretched to twice the size is drawn with a bot to match.

  /** Build or replace the figure standing on one spawner. */
  _refreshFigure(mesh) {
    const def = mesh.userData.def;
    if (def?.figure !== 'enemy') {
      this._dropFigure(mesh);
      return;
    }
    // Several ticked types means the game picks one at random each spawn, so
    // any of them is an honest illustration; take the first in library order,
    // which makes "All" show a handgun bot — the enemy the prefab itself names.
    const chosen = parseEnemyTypes(mesh.userData.props?.enemyTypes);
    const type = ENEMY_TYPES.find((t) => chosen.includes(t)) ?? chosen[0];
    const model = ENEMY_MODELS[type];
    const current = this._figures.get(mesh);
    if (current?.model === model) return;
    this._dropFigure(mesh);
    if (!model) return;

    // The load is async and the user can retick faster than it resolves, so the
    // token says whether this answer is still the one being waited for.
    const token = {};
    this._figures.set(mesh, { model, token, child: null });
    this._loadFigure(model).then((built) => {
      const entry = this._figures.get(mesh);
      if (!built || entry?.token !== token || !mesh.parent) return;
      const child = new THREE.Mesh(built.geometry, built.materials);
      child.castShadow = true;
      child.receiveShadow = true;
      // The editor's illustration of what this pad produces, not the pad — so
      // it stays out of every measurement of how big the pad is.
      child.userData.decor = true;
      // On top of the pad, in the object's own unscaled space.
      mesh.geometry.computeBoundingBox();
      child.position.y = mesh.geometry.boundingBox.max.y;
      mesh.add(child);
      entry.child = child;
      this.emit('change');
    });
  }

  /** One merged, floor-seated geometry per enemy prefab. */
  async _loadFigure(model) {
    if (!this._figureCache.has(model)) {
      this._figureCache.set(model, (async () => {
        const url = modelUrl({ model });
        try {
          const parts = await this._prefabParts(url);
          if (!parts.length) return null;
          // No tint: these prefabs are fully textured, and a tint would only
          // ever reach a part that shipped without art.
          const built = mergeForDisplay(parts, null, 1, false, false);
          built.geometry.computeBoundingBox();
          // Drone and chopper hover in their own prefabs; only the ground is
          // moved, so whatever height the artists gave them is kept.
          built.geometry.translate(0, -built.geometry.boundingBox.min.y, 0);
          built.geometry.computeBoundingBox();
          return built;
        } catch (err) {
          if (!warnedModels.has(model)) {
            warnedModels.add(model);
            console.warn(`No figure at ${url}, drawing the pad bare.`, err.message ?? err);
          }
          return null;
        }
      })());
    }
    return this._figureCache.get(model);
  }

  _dropFigure(mesh) {
    const entry = this._figures.get(mesh);
    if (!entry) return;
    entry.child?.removeFromParent();
    this._figures.delete(mesh);
  }

  // -- the weapon over a spawner ---------------------------------------------
  // A weapon spawner is a crate 45 cm across. What it actually puts in the room
  // is a gun a metre and a bit long, hovering at chest height and lying *across*
  // the crate rather than along it — so a spawner backed neatly against a wall
  // spawns an RPG with half its tube inside the wall, and nothing about the
  // crate on screen says so. A badge of icons does not say so either. The gun
  // itself does.
  //
  // The prefab drawn is the game's own `<Weapon>Preview` — the thing it floats
  // over a spawner — at the height its own `Preview` node sits at, unrotated,
  // which is where the game puts it. A child of the object, like the enemy
  // figure and for the same reasons: it changes whenever the weapon list is
  // reticked, and it must not join the crate's outline or its picking geometry.

  /**
   * The weapon out of a weapon's prefab: the thing a player picks up, and none
   * of the kit around it.
   *
   * Every weapon prefab has the same shape. `Visuals` holds the real, textured
   * model; a sibling called `VFX…` holds a second copy of the same meshes
   * wearing the spawn shader's empty material, which is what the game dissolves
   * into being over a spawner. Taking the first and leaving the second is the
   * whole of the first line — and it is also what stopped the revolver being
   * drawn twice, since the spawn copy sat twelve centimetres in front of the
   * real one.
   *
   * What is left to exclude is the kit `Visuals` also carries, and every one of
   * these is something the spawner's own copy does without:
   *
   *   attachments   a laser sight and a scope mount, fitted rather than part of
   *                 the weapon
   *   LOD1 and up   the same gun again, coarser. `RPGModelLODs` is the same
   *                 idea under a name the general rule misses
   *   spare magazines and rockets, parked ready for the reload animation.
   *                 `TommyMagazineReload` is one of these under a name the
   *                 general rule misses, and it is why the Tommy gun wore two
   *                 drum magazines: the spare hangs twenty-two centimetres
   *                 below the fitted one, where the hand meets it
   *   `SpeedLoader…`  the revolver's version of the same thing, and it needs
   *                 its own name because the branch is called `Magazine (1)`.
   *                 Six rounds in a carrier sitting four centimetres behind the
   *                 cylinder, inside the frame — a handful of ammunition held
   *                 ready, drawn as though it were part of the gun. The rounds
   *                 in the chambers are not this: `Bullet_1` to `Bullet_6` sit
   *                 in the cylinder itself and are kept
   *   a bare `Mesh`  the shotgun alone carries one directly under `Visuals`,
   *                 wearing the empty `DefaultMaterial` and boxing the whole
   *                 barrel — a working shape left in the prefab rather than
   *                 anything a player sees. Anchored to the node's own name, so
   *                 the riot shield's `RiotShieldMesh` is not caught by it
   *   highlights, health counters and reload instructions — interface, drawn
   *                 for the player holding it and meaningless on a plinth
   *
   * `isFurniture` covers the rest: colliders, hitboxes, manipulators, and the
   * `PowerupVFX…` branch, which is caught by the `vfx` it is named for.
   */
  static _weaponPart(node, path) {
    return /(^|\/)Visuals(\/|$)/i.test(path)
      && !isFurniture(node)
      && !WEAPON_KIT.test(path);
  }

  /** Build or replace the weapon hanging over one spawner. */
  _refreshWeapon(mesh) {
    const def = mesh.userData.def;
    if (!def?.weapon) {
      this._dropWeapon(mesh);
      return;
    }
    const chosen = longestWeapon(parseWeapons(mesh.userData.props?.specificWeapon));
    const model = chosen && WEAPON_MODELS[chosen]?.model;
    const current = this._weapons.get(mesh);
    if (current?.model === model) return;
    this._dropWeapon(mesh);
    if (!model) return;

    const token = {};
    this._weapons.set(mesh, { model, token, child: null });
    this._loadWeapon(model).then((built) => {
      const entry = this._weapons.get(mesh);
      if (!built || entry?.token !== token || !mesh.parent) return;
      const child = new THREE.Mesh(built.geometry, built.materials);
      child.castShadow = true;
      // A metre of gun hanging over a 45 cm crate, and none of it is the crate.
      child.userData.decor = true;
      child.position.y = WEAPON_HOVER;
      mesh.add(child);
      entry.child = child;
      this.emit('change');
    });
  }

  /**
   * One merged geometry per weapon prefab, in the prefab's own space.
   *
   * Not seated on the floor, unlike every other prefab this module loads: a
   * weapon does not stand on anything. Its own origin is where the game holds
   * it, and `WEAPON_HOVER` is the height it holds it at.
   *
   * Tinted, but only where the art runs out. The `Visuals` branch these come
   * from is properly textured — six of the nine weapons entirely so, the rest
   * bar a part or two — and the tint is not forced, so `displayMaterial`
   * colours only the meshes that arrived white and leaves every real texture
   * alone. What it catches is the odd trigger or ammunition counter whose
   * material the export left empty, which would otherwise sit on a textured gun
   * as a bright white patch.
   */
  async _loadWeapon(model) {
    if (!this._weaponCache.has(model)) {
      this._weaponCache.set(model, (async () => {
        const url = modelUrl({ model });
        try {
          const parts = await this._prefabParts(url, Viewport._weaponPart);
          if (!parts.length) return null;
          const built = mergeForDisplay(parts, WEAPON_TINT, 1, false, false);
          built.geometry.computeBoundingBox();
          return built;
        } catch (err) {
          if (!warnedModels.has(model)) {
            warnedModels.add(model);
            console.warn(`No weapon at ${url}, drawing the spawner bare.`, err.message ?? err);
          }
          return null;
        }
      })());
    }
    return this._weaponCache.get(model);
  }

  /**
   * A weapon's or a piece of gear's parts, unmerged and named, for the theme
   * preview's turntable: each keeps its own material and its node path, so a
   * theme's surface can be put on the frame, the magazine or the sights alone.
   * Prefabs with no Visuals branch (the minigun) fall back to every part that
   * is not furniture.
   */
  async weaponParts(model) {
    const url = modelUrl({ model });
    let parts = await this._prefabParts(url, Viewport._weaponPart);
    if (!parts.length) parts = await this._prefabParts(url);
    return parts;
  }

  _dropWeapon(mesh) {
    const entry = this._weapons.get(mesh);
    if (!entry) return;
    entry.child?.removeFromParent();
    this._weapons.delete(mesh);
  }

  // -- edges -----------------------------------------------------------------
  // A boundary is drawn at a tenth opacity, and a tenth of anything is not
  // enough to say where it ends: three invisible walls overlapping read as one
  // smudge, and the corner you are trying to line up with the real sofa is the
  // part you cannot see at all. So the silhouette is drawn over the top.
  //
  // A child of the object rather than geometry merged into it, because it is
  // lines and the object is triangles. It inherits position, rotation and
  // scale, which is what makes it track a boundary being stretched, and it is
  // rebuilt whenever the geometry underneath it changes — the stand-ins toggle
  // and the prefab arriving both do that.
  //
  // Thirty degrees, so a cylinder shows its two rims and its silhouette rather
  // than all twenty-four of the seams between its side faces.

  /** Build or replace the wireframe over one object, and drop it if it has none. */
  _refreshEdges(mesh) {
    this._dropEdges(mesh);
    const def = mesh.userData.def;
    if (!def?.edges) return;
    const child = edgesOver(mesh.geometry, def.color);
    mesh.add(child);
    this._edges.set(mesh, child);
  }

  _dropEdges(mesh) {
    const child = this._edges.get(mesh);
    if (!child) return;
    child.geometry.dispose();
    child.material.dispose();
    child.removeFromParent();
    this._edges.delete(mesh);
  }

  // -- screens ---------------------------------------------------------------
  // The jumbotron is a frame around a hole, and it is a hole in the prefab
  // rather than in the game: what fills it there is a Unity canvas — team
  // crests, two scores, a clock — assembled from UI sprites at runtime. A
  // canvas is not a mesh, so the prefab is the surround and nothing else, and
  // it is the only one in the catalog that carries no texture at all.
  //
  // So the screen is put back as a picture on a plane across the opening: the
  // game's own art, cropped out of the display the library icon is a photograph
  // of, which is the closest thing to the real screen the assets hold. It is
  // a still, and it is meant to be — nothing here is going to run a match clock.
  //
  // A child of the object rather than geometry merged into it, so it can be a
  // plain textured plane while the frame keeps the catalog's tint, and so that
  // swapping to the stand-ins is a matter of rebuilding it against a different
  // box. It does inherit the object's scale, which is right: a jumbotron
  // dragged out to three metres is three metres of screen.

  /** Build or replace the screen inside one object, and drop it if it has none. */
  _refreshScreen(mesh) {
    this._dropScreen(mesh);
    const spec = mesh.userData.def?.screen;
    const url = spec && iconUrl({ icon: spec.image });
    if (!url) return;

    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const b = mesh.geometry.boundingBox;
    const inset = spec.inset ?? 0;
    const width = (b.max.x - b.min.x) - inset * 2;
    const height = (b.max.y - b.min.y) - inset * 2;
    // A frame narrower than its own border has no opening to fill.
    if (!(width > 0 && height > 0)) return;

    const child = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({
        map: this._screenTexture(url),
        // Coplanar with the front rim on the stand-in, which is a solid slab
        // rather than a frame with a recess behind it. Nudging the plane
        // forward instead would put it outside the object's own bounding box,
        // and that box is what every measurement in the editor is taken from.
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      })
    );
    // Across the opening, on the face the frame is open at — the prefab's
    // backing panel is at the far side, so the near one is what you look
    // through. A plane faces +Z, so it is turned to face out.
    child.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.min.z);
    child.rotation.y = Math.PI;
    child.userData.decor = true;
    mesh.add(child);
    this._screens.set(mesh, child);
  }

  // -- message text ----------------------------------------------------------
  // A custom message is a pane with the author's own words on it, and the words
  // are the object: two of them side by side are one sign and another only
  // because of what they say. So they are drawn, rather than left to the
  // inspector.
  //
  // The same hole as the jumbotron's, one step worse. That prefab is at least a
  // frame around its missing canvas; `CustomMessage.glb` carries no mesh at all
  // — its whole visual is a Unity canvas assembled at runtime — so there is
  // no artwork to paint and the text is drawn here, onto a 2D canvas
  // that becomes the texture on a plane across the pane.
  //
  // A message with `showInGame` off is one the author left for themselves, and
  // it is drawn as such: greyed, in italics, over a hatched card. Nothing about
  // the file changes — the tick is the map's, this is only how it reads.

  /** Build or replace the words on one message, and drop them if it has none. */
  _refreshText(mesh) {
    this._dropText(mesh);
    const spec = mesh.userData.def?.text;
    if (!spec) return;

    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const b = mesh.geometry.boundingBox;
    const inset = spec.inset ?? 0;
    const width = (b.max.x - b.min.x) - inset * 2;
    const height = (b.max.y - b.min.y) - inset * 2;
    if (!(width > 0 && height > 0)) return;

    const child = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({
        map: textTexture(
          String(mesh.userData.props?.[spec.prop] ?? ''),
          width / height,
          mesh.userData.props?.showInGame !== false,
        ),
        transparent: true,
        // Coplanar with the face of a one-centimetre pane, which is too thin
        // for a depth test to separate them reliably.
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      })
    );
    // Both faces: a sign is readable from the front and the back is a mirror of
    // it, which is at least honest about which way round it is pointing.
    child.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.min.z);
    child.rotation.y = Math.PI;
    child.raycast = () => {};
    child.userData.decor = true;
    mesh.add(child);
    this._texts.set(mesh, child);
  }

  _dropText(mesh) {
    const child = this._texts.get(mesh);
    if (!child) return;
    child.geometry.dispose();
    child.material.map?.dispose();
    child.material.dispose();
    child.removeFromParent();
    this._texts.delete(mesh);
  }

  // -- custom images ---------------------------------------------------------
  // A frame showing a picture uploaded to mod.io on its own. The map holds only
  // the picture's mod id, so the picture is fetched -- once per id, however
  // many frames show it -- and hung in the opening the way the jumbotron's
  // screen is. Until it arrives, or if it never does, the opening says why.
  //
  // The picture is drawn whole and in proportion inside the opening, however
  // the frame is stretched. That is how the game appears to do it (see the
  // CustomImage entry in packs.js) and it is not confirmed. A child plane is
  // stretched with its parent, so the fit is worked out against the frame's
  // world scale just before each draw, which covers a drag, a typed number
  // and an undo without any of them having to know.

  /** Build or replace the picture in one frame. */
  _refreshImage(mesh) {
    this._dropImage(mesh);
    const spec = mesh.userData.def?.image;
    if (!spec) return;

    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const b = mesh.geometry.boundingBox;
    const inset = spec.inset ?? 0;
    const width = (b.max.x - b.min.x) - inset * 2;
    const height = (b.max.y - b.min.y) - inset * 2;
    if (!(width > 0 && height > 0)) return;

    const id = imageModId(mesh.userData.props?.[spec.prop]);
    const entry = this._imageEntry(id);
    const ready = entry.state === 'ready';

    // A backing across the whole opening, and the thing a click lands on. The
    // game's own frame is backed by a single-sided quad that faces away from
    // the opening, so without this a click on the picture passed straight
    // through the frame and selected nothing. Until there is a picture, the
    // backing is also where the frame says why there is not.
    const backing = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({
        color: ready ? 0x0b1014 : 0xffffff,
        map: ready ? null : textTexture(imageCardText(entry, id), width / height, false),
        side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      })
    );
    backing.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.min.z);
    backing.rotation.y = Math.PI;
    backing.userData.decor = true;

    if (ready) {
      const pic = new THREE.Mesh(
        new THREE.PlaneGeometry(width, height),
        new THREE.MeshBasicMaterial({
          map: entry.texture,
          side: THREE.DoubleSide,
          polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        })
      );
      pic.raycast = () => {};
      pic.userData.decor = true;
      const aspect = entry.aspect;
      const world = new THREE.Vector3();
      pic.onBeforeRender = () => {
        mesh.getWorldScale(world);
        const openW = width * Math.abs(world.x);
        const openH = height * Math.abs(world.y);
        if (!(openW > 0 && openH > 0)) return;
        // Contain: the whole picture, as large as the opening allows.
        const wide = openW / openH > aspect;
        const fx = wide ? (openH * aspect) / openW : 1;
        const fy = wide ? 1 : (openW / aspect) / openH;
        if (pic.scale.x === fx && pic.scale.y === fy) return;
        pic.scale.set(fx, fy, 1);
        pic.updateMatrix();
        pic.matrixWorld.multiplyMatrices(backing.matrixWorld, pic.matrix);
      };
      backing.add(pic);
    }
    mesh.add(backing);
    this._images.set(mesh, backing);
  }

  _dropImage(mesh) {
    const backing = this._images.get(mesh);
    if (!backing) return;
    for (const part of [backing, ...backing.children]) {
      part.geometry.dispose();
      part.material.dispose();
    }
    // The picture is shared by every frame showing that id and stays in the
    // cache; only a card drawn for this frame alone is this frame's to free.
    backing.material.map?.dispose();
    backing.removeFromParent();
    this._images.delete(mesh);
  }

  /**
   * What is known about one image id: `{ state, texture, aspect, name }`,
   * where state is none, loading, ready, missing (no such mod), notImage (a
   * mod that is not an image) or offline. The first ask starts the fetch, and
   * every frame showing the id is redrawn when it settles.
   */
  _imageEntry(id) {
    if (!id) return { state: 'none' };
    let entry = this._imageCache.get(id);
    if (entry) return entry;
    entry = { state: 'loading' };
    this._imageCache.set(id, entry);
    const settle = () => {
      for (const m of this.objects) {
        const spec = m.userData.def?.image;
        if (spec && imageModId(m.userData.props?.[spec.prop]) === id) this._refreshImage(m);
      }
      this.emit('change');
    };
    Promise.resolve(this.imageSource ? this.imageSource(id) : Promise.reject(new Error('offline')))
      .then(async (info) => {
        entry.name = info?.name || '';
        if (!info?.url) { entry.state = 'notImage'; return; }
        const texture = await loadImageTexture(info.url);
        entry.texture = texture;
        entry.aspect = texture.image.width / texture.image.height;
        entry.state = 'ready';
      })
      .catch((err) => {
        entry.state = err?.status === 404 ? 'missing' : 'offline';
        // A failure that might be the network's is not remembered, so the next
        // frame to ask tries again rather than showing "unreachable" for good.
        if (entry.state === 'offline') this._imageCache.delete(id);
      })
      .finally(settle);
    return entry;
  }

  /** The name the library gave an image, once it has been fetched. */
  imageName(id) {
    return this._imageCache.get(imageModId(id))?.name || '';
  }

  /** One texture per image, however many objects wear it. */
  _screenTexture(url) {
    if (!this._screenTextures.has(url)) {
      const texture = new THREE.TextureLoader().load(url, () => this.emit('change'));
      texture.colorSpace = THREE.SRGBColorSpace;
      this._screenTextures.set(url, texture);
    }
    return this._screenTextures.get(url);
  }

  _dropScreen(mesh) {
    const child = this._screens.get(mesh);
    if (!child) return;
    child.geometry.dispose();
    child.material.dispose();
    child.removeFromParent();
    this._screens.delete(mesh);
  }

  /**
   * A model, downloaded. A download the browser drops or cancels without an
   * answer (no HTTP status: "Failed to fetch") is tried twice more; a missing
   * file or a broken one is not. Seen in headless Edge on the software
   * renderer, where long frames got the bench's first two models cancelled.
   */
  async _loadGltf(url) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this._gltf.loadAsync(url);
      } catch (err) {
        const dropped = err instanceof TypeError && !err.response && /fetch|network|load failed/i.test(err.message || '');
        if (!dropped || attempt >= 2) throw err;
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
  }

  /**
   * Every part of a prefab worth drawing, baked into the prefab's own space.
   *
   * Most of a prefab is not the object: drag handles, a hologram shell a couple
   * of centimetres proud of the surface, collider proxies, an outline, and
   * lower LODs. Including them makes every primitive 1.25 m. See
   * tools/measure-prefabs.mjs, which filters identically.
   */
  async _prefabParts(url, wanted = null) {
    const gltf = await this._loadGltf(url);
    const found = [];
    gltf.scene.updateWorldMatrix(true, true);
    gltf.scene.traverse((n) => {
      if (!n.isMesh || lowerLod(n)) return;
      const path = [];
      for (let p = n; p; p = p.parent) path.unshift(p.name || '');
      const joined = path.join('/');
      // `wanted` replaces the furniture test rather than narrowing it, and is
      // handed the node as well as its path because the one caller that passes
      // it has a question the path cannot answer. The weapon previews hang
      // their whole tree off a node called `VFXWeaponSpawn…` — furniture by the
      // general rule, and the weapon by any reading of what is in it.
      if (wanted ? !wanted(n, joined) : isFurniture(n)) return;
      const geometry = n.geometry.clone();
      geometry.applyMatrix4(n.matrixWorld);
      found.push({ geometry, material: n.material, path: joined });
    });
    // A gun's prefab marks where its bullets leave (the minigun's, where its
    // muzzle is). Every gun points along its own +Z, so this is also which end
    // is the front: the theme bench and the play test hold the gun by it.
    gltf.scene.traverse((n) => {
      if (!found.muzzle && /^(BulletSpawnPoint|MuzzleSpawnPoint)\b/.test(n.name || '')) {
        found.muzzle = new THREE.Vector3().setFromMatrixPosition(n.matrixWorld);
      }
    });
    return found;
  }

  /**
   * Replace the placeholder with the real prefab mesh, if the game assets are
   * present. It is gitignored and optional, so a miss keeps the placeholder and
   * says so once rather than failing.
   */
  /**
   * The game's model for an entry, merged, tinted, seated and cached — or null
   * when the entry has none or the file is not there. Shared by the objects in
   * the map and the pictures of a prefab, so both are drawn from the same art.
   */
  async _modelFor(def) {
    const url = modelUrl(def);
    if (!url) return null;
    // Two entries can share a prefab and not a pivot, and the normalisation
    // below depends on both.
    const cacheKey = `${def.model}|${def.pivot}|${def.size[1]}|${def.color}|${def.opacity ?? 1}` +
      `|${def.tintModel}|${def.fixedParts ?? ''}|${def.keepParts ?? ''}|${def.cutout}|${def.hover}` +
      `|${JSON.stringify(def.area ?? null)}|${tilesWithScale(def)}|${def.fitHeight ?? ''}`;
    let model = this._modelCache.get(cacheKey);
    if (!model) {
      const found = keepParts(def, await this._prefabParts(url));
      if (!found.length) return null;

      const { scaled, fixed } = this._splitFixedPart(null, def, found);
      const whole = mergeForDisplay(flattenArea(def.area, scaled), def.color, def.opacity ?? 1,
        def.tintModel === true, def.cutout === true, tilesWithScale(def));
      // Seat on the floor using the whole object's extent, then move the
      // fixed part by the same amount so it does not drift off the area.
      const before = new THREE.Box3().setFromBufferAttribute(
        whole.geometry.getAttribute('position')).min.y;
      seatOnFloor(whole.geometry, def);
      fitToHeight(whole.geometry, def.fitHeight);
      const after = new THREE.Box3().setFromBufferAttribute(
        whole.geometry.getAttribute('position')).min.y;
      model = { ...whole, fixed, dropY: after - before };
      this._modelCache.set(cacheKey, model);
    }
    return model;
  }

  async _swapInModel(mesh, def) {
    const url = modelUrl(def);
    if (!url) return;
    try {
      const model = await this._modelFor(def);
      if (!model) return;
      // The .glb was fetched while all this waited, and in that time the mesh
      // may have been deleted, or the map cleared and rebuilt by an undo, or
      // the object re-skinned into something else by `setProp`. Answering for
      // it now would not just draw on a dead mesh: `_refreshField` and the four
      // below file it in maps keyed by mesh that nothing sweeps, so the mesh
      // would be held alive and its buffers with it. Same token the figure and
      // weapon loaders keep, written the way they were not: those two have an
      // entry to compare, and this has the object's own definition.
      if (!mesh.parent || mesh.userData.def !== def) return;
      mesh.geometry = model.geometry;
      this._setMaterial(mesh, model.materials);
      this._reskinOutside(mesh);
      this._refreshField(mesh);
      this._attachFixedPart(mesh, def, model.fixed, model.dropY);
      this._refreshScreen(mesh);
      this._refreshEdges(mesh);
      this._refreshText(mesh);
      this._refreshImage(mesh);
      // The pad the figure stands on just changed height under it.
      const figure = this._figures.get(mesh)?.child;
      if (figure) figure.position.y = model.geometry.boundingBox.max.y;
      this.emit('change');
    } catch (err) {
      if (!warnedModels.has(def.model)) {
        warnedModels.add(def.model);
        console.warn(`No model for ${def.type} at ${url}, keeping placeholder.`, err.message ?? err);
      }
    }
  }

  removeObjects(meshes) {
    for (const m of meshes) {
      this._dropBadge(m);
      this._dropFixedPart(m);
      this._dropFigure(m);
      this._dropWeapon(m);
      this._dropOutside(m);
      this._dropField(m);
      this._dropScreen(m);
      this._dropEdges(m);
      this._dropText(m);
      this._dropImage(m);
      m.removeFromParent();
      const i = this.objects.indexOf(m);
      if (i >= 0) this.objects.splice(i, 1);
      this.selection.delete(m);
    }
    // Before anything else: a deleted mesh left in the outline's list would be
    // drawn into its mask from outside the scene it no longer belongs to.
    this._syncOutline();
    this.rebuildPivot();
    this.emit('selection');
    this.emit('change');
  }

  clearObjects() {
    if (this.placing) this._endPlacement(false);
    this.clearGhosts();
    this.setSelection([]);
    for (const m of this.objects) {
      this._dropBadge(m);
      this._dropFixedPart(m);
      this._dropFigure(m);
      this._dropWeapon(m);
      this._dropOutside(m);
      this._dropField(m);
      this._dropScreen(m);
      this._dropEdges(m);
      this._dropText(m);
      this._dropImage(m);
      m.removeFromParent();
    }
    this.objects.length = 0;
    this.emit('change');
  }

  // -- venue layers ---------------------------------------------------------
  // Standing the design in one hall of many. Everything here moves the frame
  // the design hangs from, the walls drawn beside it, or the way the two are
  // painted -- and nothing here touches a map object, which is the point.

  /** Stand the design where a layer says it stands in that hall. */
  setDesignTransform(offset, yaw) {
    const o = offset || { x: 0, y: 0, z: 0 };
    // A selection is held by the pivot, and the pivot stands in the room, not
    // in the map. Left there, a selected piece stayed put while the rest of the
    // design went to the hall's placement -- and when opening the venue then
    // let go of the selection, `rebuildPivot` handed it back to the design at
    // that stale room position, which is a different place in the map. So the
    // piece goes back to the design first and rides the frame like the rest.
    const held = this.pivot.children.length > 0;
    for (const child of [...this.pivot.children]) this.mapRoot.attach(child);
    // Unity to three.js is the reflection in Z, and a turn about Y changes sign
    // with it. Same conversion `setNavCloud` makes for the grid, for the same
    // reason and in the same direction.
    const frame = frameFromPlacement(o, yaw || 0);
    this.mapRoot.position.fromArray(frame.position);
    this.mapRoot.rotation.set(0, frame.yaw, 0);
    this.mapRoot.updateMatrixWorld(true);
    // ...and the pivot is stood back over it, wherever that now is.
    if (held) this.rebuildPivot();
  }

  /** The placement it is standing at now, in the values a layer stores. */
  designTransform() {
    const e = new THREE.Euler().setFromQuaternion(this.mapRoot.quaternion, 'YXZ');
    return placementFromFrame(this.mapRoot.position, e.y);
  }

  /**
   * Keep the design flat and the size it is, however the drag went.
   *
   * The gizmo will not offer height, pitch, roll or scale in this mode, but a
   * turn is applied as a quaternion and arrives back as one, and floating point
   * leaves a few millionths of a degree of lean in it. Left alone that
   * accumulates over a session of nudges into a map with a list on it.
   */
  _keepDesignUpright() {
    const e = new THREE.Euler().setFromQuaternion(this.mapRoot.quaternion, 'YXZ');
    this.mapRoot.quaternion.setFromEuler(new THREE.Euler(0, e.y, 0, 'YXZ'));
    this.mapRoot.position.y = 0;
    this.mapRoot.scale.set(1, 1, 1);
    this.mapRoot.updateMatrixWorld(true);
  }

  /**
   * Draw the whole design as something not yet put anywhere.
   *
   * The same fade a put-away object gets, for a different reason and over
   * everything at once: in a hall it has not been aligned into, the design is
   * standing wherever the last hall left it, and it should not look like it
   * belongs there. Solid is what "this is placed" looks like.
   */
  setDesignGhosted(on) {
    const next = !!on;
    if (next === this.designGhosted) return;
    this.designGhosted = next;
    for (const m of this.objects) this._applyFade(m);
  }

  /** True while the gizmo is placing the design itself rather than anything in it. */
  isAligning() {
    return this._aligning;
  }

  /**
   * The hall's own walls, to align against.
   *
   * Built from a venue template's map objects and deliberately kept out of
   * `this.objects`, which is the list every other part of the editor asks what
   * the map is made of. Being absent from it is what keeps a hall wall out of
   * the exported file, the outliner, the selection, the undo snapshot, the
   * object count and the tally of what is standing outside the arena -- all of
   * it, without a flag to test in any of those places.
   *
   * Drawn from the stand-in geometry rather than the game's own models. A
   * template is walls and boxes traced round a room, which is exactly what the
   * stand-ins are honest about, and it keeps twenty halls' worth of scenery out
   * of the model cache. For a boundary that costs nothing at all: the stand-in
   * *is* the shape the game has, since `Box.glb`'s visible mesh is a bare cube
   * and `Cylinder.glb`'s is a bare cylinder.
   *
   * **A hall's walls are drawn as boundaries, because that is what they are.**
   * The pack's own tint at its tenth opacity with the silhouette picked out --
   * the same three things the map's own boundaries are drawn with, from the
   * same catalog entry and the same helper. A wall traced round a room and a
   * wall placed in the editor are the same object in the same game, and there
   * is no reading a room whose walls are painted as something else. Everything
   * else in a template stays the warm neutral below, which is the part that has
   * to read as reference rather than as map.
   *
   * None of it is editable, and none of it needs a flag anywhere to stay that
   * way: `raycast` is stubbed, which takes the walls out of clicks, marquees,
   * drop-onto and orbit-at-cursor in one move, and the meshes are kept out of
   * `this.objects`, which is what every other part of the editor asks what the
   * map is made of. A wall that needs changing is changed in the template, and
   * that is a map like any other.
   */
  setVenueObjects(mapObjects) {
    // `clear` rather than `disposeChildren`: the geometry here comes from the
    // shared placeholder cache and the materials are shared too, and disposing
    // either would empty them out from under every object in the library that
    // draws from them. The outlines are the exception -- an `EdgesGeometry` is
    // built for one mesh and held by nothing else -- so those go by hand.
    for (const m of this.venueGroup.children) disposeChildren(m);
    this.venueGroup.clear();
    for (const mo of mapObjects || []) {
      const def = defFor(mo);
      // A hall's walls are boundary objects like any others, and the switch
      // that puts the map's out of the way has to put these out of the way
      // too -- they are in front of exactly the same thing.
      const boundary = isBoundary(def);
      const mesh = new THREE.Mesh(
        geometryFor(def),
        boundary ? this.materialFor(def) : this._venueMaterial(),
      );
      mesh.position.fromArray(convertPosition(mo.position));
      mesh.quaternion.fromArray(unityEulerToQuat(mo.rotation));
      mesh.scale.set(mo.scale.x, mo.scale.y, mo.scale.z);
      mesh.raycast = () => {};
      mesh.userData.boundary = boundary;
      if (boundary && def.edges) mesh.add(edgesOver(mesh.geometry, def.color));
      this.venueGroup.add(mesh);
    }
    this._refreshVenueVisibility();
    this.emit('change');
  }

  /** The hall's walls answer the boundaries switch, the way the map's do, and the clean view. */
  _refreshVenueVisibility() {
    for (const m of this.venueGroup.children) {
      m.visible = !((this.hideBoundaries || this.preview?.clean) && m.userData.boundary);
    }
  }

  /** One material for every hall wall there will ever be, made once. */
  _venueMaterial() {
    if (!this._venueMat) {
      // A warm neutral, deliberately nothing like the cyan the map's own solid
      // primitives are drawn in. A hall wall that reads as map geometry is a
      // hall wall you cannot line the map up against, which is its whole job.
      this._venueMat = new THREE.MeshStandardMaterial({
        color: 0x7d7266, roughness: 0.95, metalness: 0,
        transparent: true, opacity: 0.4, depthWrite: false,
      });
    }
    return this._venueMat;
  }

  /**
   * Put the gizmo on the design as a whole, and take the map out of reach.
   *
   * Both halves matter. The handle has to move the design rather than a piece
   * of it, and a piece of it has to stop answering the pointer -- because
   * picking one crate here and dragging it would take that crate out of the
   * design and into this hall alone. That is a fork, and a fork should be a
   * thing somebody meant rather than a thing a stray click did.
   */
  setLayerAlign(on) {
    const next = !!on;
    if (next === this.layerAlign) return;
    this.layerAlign = next;
    this.setSelection([]);
    this.rebuildPivot();
  }

  markDirty(mesh) {
    mesh.userData.dirty = true;
  }

  /** Unity-space record for a mesh, ready to hand to the serialiser. */
  /**
   * Where a mesh stands in the design's own frame, whatever it is parented to
   * at the moment.
   *
   * Read through `mapRoot` rather than off the world, because in a venue layer
   * the two are different things and only one of them is the map. The world
   * says where the crate is standing in hall 3; the design frame says where it
   * is in the map, which is the thing the file records and the thing every
   * other hall inherits. Aligning a layer must not edit either.
   *
   * `matrixWorld` on the way in, so this is the same answer whether the mesh
   * is sitting under `mapRoot` or has been picked up by the pivot for a drag.
   *
   * With no layer open `mapRoot` is identity, and inverting and multiplying by
   * an identity matrix is exact in floating point -- the numbers that come out
   * are bit for bit the ones that used to come off `matrixWorld` directly, so
   * an ordinary export is unchanged by any of this.
   */
  designPose(mesh) {
    mesh.updateWorldMatrix(true, false);
    this.mapRoot.updateWorldMatrix(true, false);
    const local = _designMat.copy(this.mapRoot.matrixWorld).invert().multiply(mesh.matrixWorld);
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    local.decompose(p, q, s);
    return { p, q, s };
  }

  /**
   * The way back: a pose read in the design's frame, in the world's.
   *
   * For the two things that stand in the room rather than in the map — the
   * pivot the gizmo drives, and the ghosts a tool draws where it is about to
   * put something. Everything else records where it is in the map and wants
   * `designPose`.
   *
   * Position and rotation are carried separately rather than through a matrix
   * because a mirrored placement carries a negative scale, and `decompose` is
   * free to move that sign onto whichever axis it likes. `mapRoot` never has a
   * scale of its own, so a scale handed through here comes out untouched.
   */
  worldFromDesign(p, q) {
    this.mapRoot.updateWorldMatrix(true, false);
    return {
      position: p.clone().applyMatrix4(this.mapRoot.matrixWorld),
      quaternion: new THREE.Quaternion().copy(this.mapRoot.quaternion).multiply(q),
    };
  }

  /**
   * The map's frame, for a placement worked out in the room's — the inverse of
   * `worldFromDesign`, for a tool that decides where something goes by looking
   * at what is on screen and then has to write it down as the map sees it.
   */
  designFromWorld(p, q) {
    this.mapRoot.updateWorldMatrix(true, false);
    return {
      position: p.clone().applyMatrix4(_designMat.copy(this.mapRoot.matrixWorld).invert()),
      // Its own quaternion rather than the shared scratch: this one is handed
      // to a caller, and the next call through here would overwrite it.
      quaternion: new THREE.Quaternion().copy(this.mapRoot.quaternion).invert().multiply(q),
    };
  }

  /**
   * A direction in the world, as the map reckons it: the turn without the
   * shift. For a step rather than a place — an array's spacing is a direction
   * and a distance, and moving it into the map's frame must not move its
   * origin as well.
   */
  designDirection(v) {
    this.mapRoot.updateWorldMatrix(true, false);
    return v.clone().applyQuaternion(_designQuat.copy(this.mapRoot.quaternion).invert());
  }

  /** The same the other way: a direction the map named, pointing into the room. */
  worldDirection(v) {
    this.mapRoot.updateWorldMatrix(true, false);
    return v.clone().applyQuaternion(this.mapRoot.quaternion);
  }

  toMapObject(mesh) {
    const { p, q, s } = this.designPose(mesh);
    const { def, objectType, props } = mesh.userData;
    return {
      $type: objectType || 'MapObject',
      type: def.type,
      props: props && Object.keys(props).length ? { ...props } : undefined,
      position: { x: p.x, y: p.y, z: -p.z },
      rotation: quatToUnityEuler(q.toArray()),
      scale: { x: s.x, y: s.y, z: s.z },
      raw: mesh.userData.raw,
      dirty: mesh.userData.dirty,
      // Editor-side, and invisible to `serializeMap`, which builds an object
      // out of the six keys above. It travels so that a rebuilt `mapObjects`
      // still names the same objects a venue layer named.
      id: mesh.userData.id,
    };
  }

  /**
   * Put the selection where the inspector's three boxes say, in map values.
   *
   * Goes through the pivot because the pivot is what carries a selection's
   * placement while it is selected, and through here rather than from `app.js`
   * because the pivot is in the map's frame and the quaternion a map rotation
   * converts to is in the mesh's — the half turn between them is this module's
   * business, not the panel's.
   */
  placeSelection(unityPosition, unityRotation) {
    // Through the design frame, because that is the frame the numbers are in.
    // The boxes show where a piece stands in the *map* — `toMapObject` is what
    // fills them — and the pivot stands in the room. Outside a venue those are
    // the same place; inside one they are the venue's whole placement apart,
    // and writing the one straight onto the other moved a piece that far every
    // time anybody typed into the panel, including typing back what was
    // already showing.
    const { position, quaternion } = this.worldFromDesign(
      new THREE.Vector3(unityPosition.x, unityPosition.y, -unityPosition.z),
      new THREE.Quaternion().fromArray(unityEulerToQuat(unityRotation)),
    );
    this.pivot.position.copy(position);
    this.pivot.quaternion.copy(quaternion).multiply(MAP_FRAME);
  }

  /**
   * Change one of a subtype's extra fields — which weapon a spawner holds,
   * how an enemy spawn behaves. Swapping the value can mean a different
   * catalog entry and so a different placeholder, so the mesh is re-skinned.
   */
  setProp(mesh, key, value) {
    mesh.userData.props = { ...mesh.userData.props, [key]: value };
    const def = defFor({ type: mesh.userData.def.type, props: mesh.userData.props });
    if (def !== mesh.userData.def) {
      mesh.userData.def = def;
      mesh.geometry = geometryFor(def);
      this._setMaterial(mesh, this.materialFor(def));
      this._reskinOutside(mesh);
      if (def.model) this._swapInModel(mesh, def);
    }
    this._refreshBadge(mesh);
    this._refreshFigure(mesh);
    this._refreshWeapon(mesh);
    this._refreshScreen(mesh);
    this._refreshEdges(mesh);
    // A damage box's style is a prop, and the three styles are three colours.
    this._refreshField(mesh);
    // The message's own words are a prop, so this is what redraws them.
    this._refreshText(mesh);
    // And a custom image's picture is one too.
    this._refreshImage(mesh);
    this.markDirty(mesh);
    this.emit('change');
  }

  // -- selection ------------------------------------------------------------

  /**
   * A locked object cannot be selected, which is the whole of how locking is
   * enforced. Every way to move, rotate, scale, drop, nudge or delete something
   * goes through the selection, so keeping locked objects out of it means there
   * is exactly one guard rather than one per operation — and no path that
   * quietly forgot about it.
   *
   * Getting it unlocked again therefore cannot go through the selection either.
   * Right-clicking the object reaches it (`pickAt` ignores the lock) and so
   * does the padlock beside its row in the outliner.
   */
  setSelection(list) {
    // A locked object cannot be selected, and inside a venue neither can the
    // design. Held here rather than at each of the places that build a
    // selection -- the pointer, the marquee, the outliner, Select all, "select
    // every one of these" off the menu -- because it only takes one of them
    // forgetting for a piece of the design to be dragged out of shape from
    // inside one hall, and that is the one edit this whole mode exists to make
    // deliberate.
    this.selection = new Set([...list].filter(
      (m) => !m.userData.locked && !(this.layerAlign && !m.userData.layer)
    ));
    this._syncOutline();
    this.rebuildPivot();
    this.emit('selection');
  }

  /** Hand the outline pass the current selection to draw its mask from. */
  _syncOutline() {
    this.outline.selectedObjects = [...this.selection];
  }

  selectAll() {
    this.setSelection(this.pickable());
  }

  setLocked(meshes, locked) {
    for (const m of meshes) m.userData.locked = !!locked;
    if (locked) this.setSelection([...this.selection].filter((m) => !m.userData.locked));
    this.emit('selection');
    this.emit('change');
  }

  /**
   * The object under a screen point, lock and grouping ignored. The context
   * menu needs this: a locked object has to be reachable by the one gesture
   * that can unlock it.
   */
  pickAt(ndcPoint) {
    this.ray.setFromCamera(ndcPoint, this.camera);
    // Everything drawn, not `pickable()`. Outside a venue the two lists are the
    // same; inside one, `pickable` holds back the design so it cannot be
    // dragged out of shape by a stray click -- and right-click is the gesture
    // that takes a piece of it out of the design on purpose, the same way it is
    // the only gesture that reaches a locked object.
    const hits = this.ray.intersectObjects(this.objects.filter((m) => m.visible), true);
    return this._ownerOf(hits.find((h) => h.object.isMesh)?.object) || null;
  }

  /**
   * Expand a click to its whole group, unless the user is overriding.
   *
   * Every member, drawn or not. That is what the outliner and its right-click
   * menu want: the list shows a hidden object precisely so it can be reached,
   * and the menu is the only way to bring one back, so filtering here would
   * make Hide a one-way door. Anything happening in the *viewport* wants
   * `pickGroup` instead.
   */
  expandGroup(mesh, override = false) {
    const g = mesh.userData.group;
    if (!g || override) return [mesh];
    return this.objects.filter((o) => o.userData.group === g);
  }

  /**
   * The same, for a gesture that happened in the view: anything not drawn is
   * left behind.
   *
   * A group is one thing everywhere else in the editor, and that is right — but
   * a group with a hidden member is a group you can only partly see, and
   * expanding a click to the whole of it put an invisible object under the
   * gizmo. It then moved with the arrow keys, scaled with the handles and went
   * with a Delete, none of it on screen. Hide a roof, click the wall it was
   * grouped with, and the roof came too.
   *
   * `pickable` already keeps hidden objects out of what a click can *hit*; this
   * is the other half of the same rule, because the expansion goes on to fetch
   * objects the raycast never touched. It is the reason `_marqueeSelect` looked
   * safe and was not: it only ever considers what is drawn, and then reached
   * past that through the group.
   *
   * Visibility rather than the `hidden` flag, so it covers the boundaries switch
   * as well — and so **Show hidden** puts these members back within reach, which
   * is the whole point of that switch.
   */
  pickGroup(mesh, override = false) {
    return this.expandGroup(mesh, override).filter((o) => o.visible);
  }

  /**
   * The box round the selection, in the world by default.
   *
   * `inDesign` measures it in the map's frame instead, which is what anything
   * quoting a number to the user or writing one into a file wants: inside a
   * venue the world box is drawn round the selection standing at the venue's
   * angle, so it is wider than the selection and centred somewhere the
   * selection's own middle is not. The world box is still the right one for
   * the pivot and for framing the camera, which are both jobs in the room.
   */
  selectionBounds(inDesign = false) {
    const box = new THREE.Box3();
    let pre = null;
    if (inDesign) {
      this.mapRoot.updateWorldMatrix(true, false);
      pre = new THREE.Matrix4().copy(this.mapRoot.matrixWorld).invert();
    }
    for (const m of this.selection) expandByMapExtent(box, m, pre);
    return box;
  }

  /**
   * What mirroring this object across `axis` has to do to it beyond moving and
   * turning it: `'none'`, `'turn'` (an extra half turn about its own Y) or
   * `'scale'` (a negative scale on its own `axis`).
   *
   * The reflection itself is fixed — position flipped, rotation reflected — and
   * what is left over is the piece being turned inside out, which no rotation
   * can do. Except that very often one can. Flipping a piece's local Z is the
   * same transform as turning it half a turn about Y and *then* flipping its
   * local X:
   *
   *   diag(1, 1, -1)  =  Ry(180) · diag(-1, 1, 1)
   *
   * so a piece that is its own reflection left to right needs no negative scale
   * to mirror front to back — a half turn does it exactly. That is most of the
   * catalog: a spawn zone, an explosive barrel, a sofa, the truck. Only a piece
   * with no mirror symmetry at all, like a corner barrier, is left needing the
   * scale.
   *
   * Which matters because a negative scale is a value the game has never been
   * seen to write, and one that does not survive being read back: three.js can
   * only ever park a negative on X, so a mirrored piece that is then replaced
   * or exported comes back with the sign moved from Z to X and a different
   * rotation making up the difference. Spending the scale only where nothing
   * else will do keeps that out of every map that does not genuinely need it.
   *
   * Symmetry is asked of the placeholder rather than of whatever mesh is on
   * screen. The placeholders are the traced silhouette built out of boxes and
   * cylinders, so a symmetric piece is symmetric to the last decimal and the
   * answer is clean. The real prefabs are not: an artist's crate is symmetric to
   * look at and off by a millimetre here and there in fact, which makes every
   * object in the map read as chiral and puts a negative scale on all of them.
   * Same shape, better evidence. Where the placeholder cannot know — a screen
   * painted on one face of a symmetric frame — the catalog says so with
   * `facing`.
   */
  mirrorFlipFor(mesh, axis) {
    const def = mesh.userData.def;
    if (mirrorSymmetric(def, axis)) return 'none';
    return mirrorSymmetric(def, axis === 'x' ? 'z' : 'x') ? 'turn' : 'scale';
  }

  /**
   * Where a reflection puts one object: across the plane perpendicular to
   * `axis` standing at `at` metres along it.
   *
   * `at` is 0 for the Mirror tool, whose plane is the middle of the arena, and
   * the selection's own middle for Flip, which turns a piece round where it
   * stands. Same three things either way — the position reflects, the rotation
   * reflects, and the piece is turned inside out by whichever of the three ways
   * `mirrorFlipFor` says is cheapest.
   *
   * The world transform is what comes back, ready for `compose` — reflected in
   * the map's frame and handed over in the room's. Nothing is moved here: the
   * tool, its ghosts and Flip all want the answer before they want the act.
   */
  reflectedPlacement(mesh, axis, at = 0) {
    // Read in the design's frame, because that is the frame the reflection is
    // about: the plane is the middle of the *arena* and the axis is one of the
    // *map's*. Inside a venue the room is turned relative to both, and a
    // reflection in the room's X is a reflection in no axis the map has.
    const { p, q, s } = this.designPose(mesh);

    const flip = this.mirrorFlipFor(mesh, axis);
    if (flip === 'scale') s[axis] = -s[axis];
    // Under a reflection a rotation about an axis becomes one about the
    // mirrored axis, which for the quaternion is negating the two components
    // perpendicular to the plane.
    const turn = axis === 'x' ? [1, -1, -1] : [-1, -1, 1];
    const quaternion = new THREE.Quaternion(q.x * turn[0], q.y * turn[1], q.z * turn[2], q.w);
    // Local, so it goes on the right: the half turn is the piece turning about
    // its own axis, not the map turning about the world's.
    if (flip === 'turn') quaternion.multiply(HALF_TURN_Y);

    const position = p.clone();
    position[axis] = 2 * at - p[axis];
    // Handed back in world space, which is what the ghosts draw at and what
    // `flipSelection` puts back through each object's own parent. The scale
    // rides through `worldFromDesign` untouched, so a piece that needed a
    // negative keeps it on the axis that was chosen for it.
    return { ...this.worldFromDesign(position, quaternion), scale: s, flip };
  }

  /**
   * Where a flip across `axis` would put each of `meshes`, without moving
   * anything: `[[mesh, placement]]`, worked out against the plane through their
   * own middle.
   *
   * Split out so the act and its preview are the same arithmetic, the way
   * `dropPlan` is split from `dropGhosts`. Every object's answer is computed
   * before any of them moves, because the plane is the selection's own middle
   * and moving the first object would move it.
   */
  flipPlan(meshes, axis) {
    const list = meshes.filter((m) => !m.userData.locked);
    if (!list.length) return [];
    // Measured in the design's frame, to match the frame the reflection is
    // worked out in. A world box round a selection standing at the venue's
    // angle has its middle somewhere the selection's own middle is not.
    this.mapRoot.updateWorldMatrix(true, false);
    const intoDesign = new THREE.Matrix4().copy(this.mapRoot.matrixWorld).invert();
    const box = new THREE.Box3();
    for (const m of list) expandByMapExtent(box, m, intoDesign);
    if (box.isEmpty()) return [];
    const at = box.getCenter(new THREE.Vector3())[axis];
    return list.map((m) => [m, this.reflectedPlacement(m, axis, at)]);
  }

  /** Ghost entries for what a flip would do. Shape for `setGhosts`. */
  flipGhosts(meshes, axis) {
    return this.flipPlan(meshes, axis).map(([m, { position, quaternion, scale }]) => ({
      source: m,
      matrix: new THREE.Matrix4().compose(position, quaternion, scale),
    }));
  }

  /**
   * Turn the selection round where it stands, across `axis`.
   *
   * The Mirror tool's reflection with the plane moved from the middle of the
   * arena to the middle of the selection, and the copies left out: a doorway
   * facing the wrong way is turned to face the right one, and a run of pieces
   * with a left and a right comes out as the run you would have built starting
   * from the other end.
   *
   * The selection is kept, because the objects are the same objects — this is
   * an edit, not a duplication, and the next thing anyone does after flipping a
   * piece is nudge it.
   */
  flipSelection(axis, meshes = null) {
    const placements = this.flipPlan(meshes ?? [...this.selection], axis);
    if (!placements.length) return 0;
    const list = placements.map(([m]) => m);

    const world = new THREE.Matrix4();
    const toLocal = new THREE.Matrix4();
    for (const [m, { position, quaternion, scale }] of placements) {
      world.compose(position, quaternion, scale);
      // A selected object hangs off the pivot rather than off the scene, and
      // the placement is in world space. The pivot never carries a scale, so
      // this is a rotation and a translation to undo and nothing worse.
      if (m.parent && m.parent !== this.scene) {
        toLocal.copy(m.parent.matrixWorld).invert().multiply(world);
        toLocal.decompose(m.position, m.quaternion, m.scale);
      } else {
        world.decompose(m.position, m.quaternion, m.scale);
      }
      this.markDirty(m);
    }

    this.refreshOutside(list);
    this.rebuildPivot();
    this.emit('transform');
    this.emit('commit-end');
    return list.length;
  }

  // -- gizmo ----------------------------------------------------------------

  rebuildPivot() {
    // Hand every child back to the design frame before moving the pivot.
    // `attach` keeps world placement, so an object released after a drag keeps
    // the position the drag gave it -- expressed in the design's own frame,
    // which is the one the file is written in.
    for (const child of [...this.pivot.children]) this.mapRoot.attach(child);

    if (this.layerAlign && !this.selection.size) {
      // Aligning places the design, so the handle belongs to the frame the
      // design hangs from. Nothing in the map moves and nothing in it is
      // dirtied: what the drag changes is one transform belonging to the layer.
      //
      // Only with nothing selected. Picking one of the venue's own objects
      // hands the gizmo to it and the editor behaves as it always does, so
      // clicking off it is how the alignment handle comes back.
      this._aligning = true;
      this.gizmo.attach(this.mapRoot);
      if (this._ctrlDown) this.gizmo.visible = false;
      this._applyGizmoConstraints();
      return;
    }
    this._aligning = false;

    if (!this.selection.size) {
      this.gizmo.detach();
      return;
    }
    const list = [...this.selection];
    if (list.length === 1) {
      const m = list[0];
      m.updateWorldMatrix(true, false);
      const p = new THREE.Vector3();
      const q = new THREE.Quaternion();
      const s = new THREE.Vector3();
      m.matrixWorld.decompose(p, q, s);
      this.pivot.position.copy(p);
      this.pivot.quaternion.copy(q).multiply(MAP_FRAME);
    } else {
      this.pivot.position.copy(this.selectionBounds().getCenter(new THREE.Vector3()));
      this.pivot.quaternion.identity();
    }
    this.pivot.scale.set(1, 1, 1);
    this.pivot.updateMatrixWorld(true);
    for (const m of list) this.pivot.attach(m);

    this.gizmo.attach(this.pivot);
    if (this._ctrlDown) this.gizmo.visible = false;
    this._applyGizmoConstraints();
  }

  /**
   * Which of the three a drag is actually doing. The gizmo offers all three at
   * once, so it only knows once a handle has been grabbed. `_beginDrag` needs
   * the answer to decide whether to capture a scale anchor.
   */
  _activeMode() {
    return this.gizmo.activeMode;
  }

  _applyGizmoConstraints() {
    this.gizmo.translationSnap = this.snap.translate || null;
    this.gizmo.rotationSnap = this.snap.rotate ? THREE.MathUtils.degToRad(this.snap.rotate) : null;
    // Deliberately off. The gizmo can round the scale *factor*, and rounding
    // the resulting *size* to the grid is the thing worth having — see
    // `_snapScaleToGrid`, which does it in `_constrainDuringDrag` where the
    // object's own extent is known.
    this.gizmo.scaleSnap = null;
    this.gizmo.uniform = this.uniformScale;

    if (this._aligning) {
      // A hall is a place on a floor and a direction to face. Height is not
      // one of the choices -- a design sits on the floor of every room it is
      // played in -- and neither is size, since resizing an arena to fit a
      // room is a different act from placing it in one, and one nobody meant
      // to start by grabbing a handle.
      this.gizmo.showAxis = { x: true, y: false, z: true };
      this.gizmo.showRotate = { x: false, y: true, z: false };
      this.gizmo.showScale = false;
      return;
    }
    this.gizmo.showAxis = { x: true, y: true, z: true };
    this.gizmo.showScale = true;
    // All three circles, on everything. The catalog's `rotationAxes` used to
    // hide X and Z on a yaw-only piece, which is what the in-game editor allows
    // rather than what the format allows: the map file stores a full euler for
    // every object, and the reference exports themselves contain damage boxes
    // turned 90 degrees about X and a solid box turned freely. Hiding two
    // thirds of the gizmo enforced a rule the file does not have.
    this.gizmo.showRotate = { x: true, y: true, z: true };
  }

  setSnap(part, value) {
    this.snap[part] = value;
    this._applyGizmoConstraints();
    this.emit('mode');
  }

  /**
   * Scale every axis together, or one at a time. Pushed through to the gizmo
   * here rather than left for the next `rebuildPivot`, which is what used to
   * happen — so ticking the box mid-selection did nothing until you clicked
   * something else.
   */
  setUniformScale(on) {
    this.uniformScale = !!on;
    this._applyGizmoConstraints();
    this.emit('mode');
  }

  _beginDrag() {
    // A layer alignment drags the design frame, not the pivot, so there is no
    // starting scale to capture and no selection whose own scale it multiplies.
    if (this._aligning) return;
    this._dragStartScale = this.pivot.scale.clone();
    // The scale the object already carried, which is what the inspector shows
    // and the file stores. The pivot's own scale starts every drag at 1 and
    // multiplies this, so it is the two together that make the number being
    // snapped. A multi-select has no single answer — each piece has its own —
    // so the group's multiplier is what steps there instead.
    //
    // The pivot is turned a half turn about Y from the mesh under it, and a
    // half turn maps each axis onto itself, so a component read here lines up
    // with the pivot component of the same name.
    this._dragStartWorldScale = this.selection.size === 1
      ? [...this.selection][0].getWorldScale(new THREE.Vector3())
      : new THREE.Vector3(1, 1, 1);
    this._scaleAnchor = this._activeMode() === 'scale' ? this._captureScaleAnchor() : null;
    // Asked once, here, rather than on every frame of the drag: nothing rotates
    // while a scale handle is being pulled, so the answer cannot change, and a
    // selection of two hundred pieces would otherwise be walked sixty times a
    // second to be told the same thing.
    this._perAxisExact = this._perAxisScaleIsExact();
    this._scaleTies = this._perAxisExact ? this._roundScaleTies() : [];
    this.emit('commit-begin');
  }

  /**
   * Which of the pivot's axes have to scale together so that no round piece in
   * the selection comes out oval.
   *
   * A cylinder's own X and Z are its two radii, and the game draws it round
   * whatever the file says — see ROUND_SHAPES in packs.js. Which *pivot* axes
   * those are depends on how the piece is turned: standing up they are the
   * pivot's X and Z, lying along X they are Y and Z. So each round piece ties
   * two pivot axes together, and ties chain — a standing cylinder and a lying
   * one in the same selection tie all three, which is a uniform scale, which is
   * the only stretch that leaves both of them round.
   *
   * Only asked when every piece is square to the pivot. When one is not, the
   * drag is uniform already and there is nothing to tie.
   */
  _roundScaleTies() {
    const axes = ['x', 'y', 'z'];
    const root = { x: 'x', y: 'y', z: 'z' };
    const find = (a) => (root[a] === a ? a : (root[a] = find(root[a])));
    const pivotInv = this.pivot.getWorldQuaternion(new THREE.Quaternion()).invert();
    const q = new THREE.Quaternion();
    const along = (v) => {
      // The pivot axis a square-turned local axis lands on.
      const c = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
      return axes[c.indexOf(Math.max(...c))];
    };
    let any = false;
    for (const m of this.selection) {
      if (!m.userData.def?.round) continue;
      any = true;
      q.copy(pivotInv).multiply(m.getWorldQuaternion(new THREE.Quaternion()));
      const a = along(new THREE.Vector3(1, 0, 0).applyQuaternion(q));
      const b = along(new THREE.Vector3(0, 0, 1).applyQuaternion(q));
      root[find(a)] = find(b);
    }
    if (!any) return [];
    const classes = new Map();
    for (const a of axes) {
      const r = find(a);
      if (!classes.has(r)) classes.set(r, []);
      classes.get(r).push(a);
    }
    return [...classes.values()].filter((c) => c.length > 1);
  }

  /**
   * Give every axis in each tie the same multiplier. The axis being dragged
   * leads when it is one of them; otherwise whichever has moved furthest.
   */
  _applyScaleTies() {
    if (!this._scaleTies?.length || !this._dragStartScale) return;
    const s0 = this._dragStartScale;
    const s = this.pivot.scale;
    const dragged = this.gizmo.axis;
    for (const tie of this._scaleTies) {
      let lead = tie.includes(dragged) ? dragged : tie[0];
      if (!tie.includes(dragged)) {
        for (const a of tie) if (Math.abs(s[a] / s0[a] - 1) > Math.abs(s[lead] / s0[lead] - 1)) lead = a;
      }
      const r = s[lead] / s0[lead];
      for (const a of tie) s[a] = s0[a] * r;
    }
  }

  _constrainDuringDrag() {
    if (this._aligning) return void this._keepDesignUpright();
    this._holdGroundOnly();
    if (this._activeMode() === 'scale') {
      const force = this.uniformScale || !this._perAxisExact;
      if (force && this._dragStartScale) {
        const s0 = this._dragStartScale;
        const s = this.pivot.scale;
        const r = [s.x / s0.x, s.y / s0.y, s.z / s0.z];
        let best = r[0];
        for (const v of r) if (Math.abs(v - 1) > Math.abs(best - 1)) best = v;
        s.set(s0.x * best, s0.y * best, s0.z * best);
      }
      this._snapScaleToGrid(force);
      if (!force) this._applyScaleTies();
      this._applyScaleAnchor();
    }
  }

  /**
   * Whether a per-axis scale of the pivot can be handed back to the objects
   * under it without lying about the result.
   *
   * Stretching one axis of the pivot stretches that direction of *world* space,
   * and a child sitting at an angle to it comes out sheared — a cylinder turned
   * thirty degrees becomes an ellipse leaning over, which no position, rotation
   * and scale can describe and therefore nothing the map file can carry. The
   * decompose on the way out would quietly write a shape that is not the one on
   * screen. A child square to the pivot has no such problem: the stretch lands
   * on one of its own axes, whichever of them is pointing that way, and its own
   * scale absorbs it exactly.
   *
   * So the test is whether every selected piece is square to the pivot — its
   * rotation a quarter turn or a multiple of one, which is the case for almost
   * everything anybody builds with. Only a genuinely skew piece in the
   * selection forces the whole drag uniform.
   *
   * This used to be `selection.size > 1`: any multi-select, skew or not, was
   * scaled uniformly. The common case it broke is the obvious one — pick up
   * half a dozen upright cylinders, pull the green handle to make them all
   * taller, and they came out fatter to match.
   */
  _perAxisScaleIsExact() {
    const e = new THREE.Matrix4();
    for (const m of this.selection) {
      e.makeRotationFromQuaternion(m.quaternion);
      // An orthonormal basis is a signed permutation of the axes exactly when
      // every one of its terms is 0 or ±1.
      for (const v of e.elements) {
        const a = Math.abs(v);
        if (a > 1e-6 && a < 1 - 1e-6) return false;
      }
    }
    return true;
  }

  /**
   * Step a scale drag by the grid, when the grid is on.
   *
   * What steps is the scale itself — the number in the inspector and the number
   * the map file stores. At 25 cm a barrier goes 1, 1.25, 1.5, however far the
   * pointer travelled in between.
   *
   * This did once round the object's *size* to the grid instead, on the
   * reasoning that a grid is a distance. It is, but it made the scale unusable:
   * an asset's mesh is whatever the artist built, so a barrier 1.04 m wide
   * reaching a tidy 1.25 m does it at a scale of 1.2019, and a column of those
   * in the inspector is no way to build anything. Round scales are the ones
   * worth having — they are what the file carries, and a piece at 1.5 is a
   * piece you can match by typing.
   *
   * Snapped against the scale the object *had* when the drag began, not against
   * the pivot's own multiplier, which always starts at 1: those differ for
   * anything already resized, and rounding the multiplier would step a piece
   * sitting at 1.3 to 1.55 rather than to 1.5. The gizmo's own `scaleSnap`
   * rounds that multiplier and is left off for exactly this reason.
   *
   * With uniform scale the same correction goes on all three axes, so the axis
   * being dragged lands on the grid and the other two keep their proportions —
   * which for the usual piece, placed at 1, 1, 1, means all three land on it.
   */
  _snapScaleToGrid(uniform) {
    const step = this.snap.translate;
    const axis = this.gizmo.axis;
    if (!step || !axis || axis === 'view') return;

    const started = Math.abs(this._dragStartWorldScale?.[axis] ?? 1);
    const scale = this.pivot.scale;
    const now = started * Math.abs(scale[axis]);
    if (started < 1e-9 || now < 1e-9) return;
    // Never round away to nothing: a scale of zero is one no further drag can
    // recover, because every scale from there is zero too.
    const wanted = Math.max(step, Math.round(now / step) * step);
    const correction = wanted / now;
    if (!Number.isFinite(correction) || correction <= 0) return;

    if (uniform) scale.multiplyScalar(correction);
    else scale[axis] *= correction;
  }

  // -- scale anchoring -------------------------------------------------------
  // Scaling an object multiplies its own origin outwards, so a crate grows away
  // from every face at once: pull the right-hand handle out and the left-hand
  // face moves too, and shrink a centre-pivot box standing on the floor and it
  // ends up hanging in the air. The side you are *not* dragging should stay
  // exactly where it is, which is what the game's own stretcher does — its
  // spawn zones carry PosX, NegX, PosZ and NegZ handles, one per edge.
  //
  // So the far face is pinned: the point opposite the handle is held still and
  // the children are shifted each frame to keep it there. This applies to
  // uniform scaling as well as per-axis, since "the opposite side stays put" is
  // no less true when the other two axes come along for the ride.

  /**
   * Bounding box of the selection's own geometry in pivot-local space.
   *
   * Its own geometry, not `setFromObject`: the machine on a spawn zone and the
   * bot on an enemy spawner are children, and anchoring to the top of a two
   * metre machine rather than the floor pad it stands on would be wrong. Exact
   * under rotation, because the corners are transformed rather than a world
   * AABB being squeezed back into local space.
   */
  _selectionLocalBox() {
    const box = new THREE.Box3();
    const toLocal = new THREE.Matrix4();
    const corner = new THREE.Vector3();
    this.pivot.updateMatrixWorld(true);
    const inv = this.pivot.matrixWorld.clone().invert();
    for (const m of this.selection) {
      m.updateWorldMatrix(true, false);
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox;
      toLocal.multiplyMatrices(inv, m.matrixWorld);
      for (let i = 0; i < 8; i++) {
        corner.set(
          i & 1 ? bb.max.x : bb.min.x,
          i & 2 ? bb.max.y : bb.min.y,
          i & 4 ? bb.max.z : bb.min.z
        );
        box.expandByPoint(corner.applyMatrix4(toLocal));
      }
    }
    return box;
  }

  /**
   * The point that must not move during this drag, in pivot-local space.
   *
   * The handle grabbed says which end: it is drawn in the pivot's own frame at
   * one end of its axis, and the face to hold still is the other one. Since the
   * X and Z cubes moved to whichever end faces the camera, that end is the
   * gizmo's to report rather than this method's to assume — `scaleSign` says
   * which one it put there. There is still nothing to guess: this used to
   * project the axis to the screen and read which end the cursor was nearer,
   * because the old gizmo labelled both ends of an axis the same.
   *
   * The other two axes hold at the bottom in Y and at the middle in the
   * remaining horizontal, so a piece standing on the floor is still standing on
   * it afterwards and a uniform scale grows evenly sideways.
   */
  _captureScaleAnchor() {
    const box = this._selectionLocalBox();
    if (box.isEmpty()) return null;
    const centre = box.getCenter(new THREE.Vector3());
    const point = new THREE.Vector3(centre.x, box.min.y, centre.z);
    const axis = this.gizmo.axis;
    if (axis && axis !== 'view') {
      point[axis] = this.gizmo.scaleSign[axis] < 0 ? box.max[axis] : box.min[axis];
    }
    return { point, positions: new Map([...this.selection].map((m) => [m, m.position.clone()])) };
  }

  /**
   * Hold the anchor still as the scale changes.
   *
   * A point at pivot-local `p` lands at `S * p`, so restoring it to where `S0`
   * had it means offsetting every child by `(S0/S - 1) * anchor`. Recomputed
   * from the drag-start positions each frame rather than accumulated, so
   * nothing drifts however long the drag goes on.
   *
   * The children move rather than the pivot, deliberately: the gizmo measures
   * the drag against a plane through its own position, so moving the gizmo
   * mid-drag would feed straight back into the scale it computes.
   */
  _applyScaleAnchor() {
    const anchor = this._scaleAnchor;
    if (!anchor) return;
    const s = this.pivot.scale;
    const s0 = this._dragStartScale;
    const shift = new THREE.Vector3(
      (s0.x / (s.x || 1e-6) - 1) * anchor.point.x,
      (s0.y / (s.y || 1e-6) - 1) * anchor.point.y,
      (s0.z / (s.z || 1e-6) - 1) * anchor.point.z,
    );
    for (const [m, start] of anchor.positions) {
      if (m.parent === this.pivot) m.position.copy(start).add(shift);
    }
  }

  /**
   * Let the selection fall until it rests on something.
   *
   * `onto` is 'floor' for the ground, always, 'surface' for whatever is
   * actually underneath — the top of another object if there is one, the ground
   * if there is not — or 'under' for the ground with the object on the far side
   * of it. The second is how a crate goes on a crate: put it roughly over the
   * target and drop it, rather than reading a height off the inspector and
   * typing it. The third is the same gesture for the things a map buries: a
   * ramp's underside, a pit, a barrier used as a floor from below. It lands the
   * object's *top* on y = 0 rather than its bottom, so the whole of it is under
   * the ground and nothing pokes through.
   *
   * Height is otherwise unconstrained. This used to run on every edit, off a
   * Floor tick that was on by default, which made anything the catalog marks
   * `floor` impossible to lift — and maps want that: a walkway over a gap, a
   * barrier used as a ceiling.
   *
   * Loose objects fall on their own rather than the selection moving as one,
   * which is what makes dropping a scattered handful of props onto uneven
   * ground do the useful thing.
   *
   * A group is the exception, and falls as one rigid body. Everywhere else in
   * the editor a group is a single thing — one click takes all of it, one drag
   * moves all of it — and a drop cannot be the one gesture that takes it apart.
   * Dropping the members separately flattens exactly the arrangement that was
   * worth grouping: a crate stacked on a crate is two objects at two heights,
   * and letting each find the floor for itself leaves them side by side on it,
   * one inside the other.
   */
  dropSelection(onto = 'floor') {
    let moved = 0;
    for (const { body, drop } of this.dropPlan(onto)) {
      for (const m of body) {
        const world = new THREE.Vector3();
        m.getWorldPosition(world);
        world.y -= drop;
        m.position.copy(m.parent === this.pivot
          ? this.pivot.worldToLocal(world.clone())
          : this.toDesignPoint(world));
        this.markDirty(m);
        moved++;
      }
    }
    if (!moved) return 0;
    // Under ground would bury a spawner that is not allowed to leave the floor.
    this.settle();
    // The gizmo hangs off the pivot, and the pivot does not follow a child that
    // moves underneath it — so without this the gizmo stayed in the air above
    // whatever had just been dropped until the object was selected again.
    this.rebuildPivot();
    this.emit('transform');
    this.emit('commit-end');
    return moved;
  }

  /**
   * How far each body would fall, without moving anything.
   *
   * Split out of `dropSelection` so the hover preview and the button press are
   * the same arithmetic. Two answers that could disagree would be worse than no
   * preview at all: the whole promise of the ghosts is that the objects land
   * where they are drawn.
   *
   * Bodies that are already resting are left out, so an empty list means there
   * is nothing to do — which is what both callers want to say.
   */
  dropPlan(onto = 'floor') {
    const targets = [...this.selection];
    if (!targets.length) return [];
    // Only things outside the selection can be landed on. Otherwise a stack
    // dropped as a group would rest on itself and never move.
    const others = onto === 'surface'
      ? this.pickable().filter((m) => !this.selection.has(m))
      : [];

    const plan = [];
    for (const body of this._fallingBodies(targets)) {
      const box = new THREE.Box3();
      for (const m of body) expandByMapExtent(box, m);
      if (box.isEmpty()) continue;
      // The whole body's footprint decides what it lands on, and its lowest
      // point decides how far it goes — so the piece at the bottom of a stack
      // is the one that touches down and the rest keep their heights above it.
      // Going under is the same measurement taken off the top face instead:
      // whatever stands highest is what has to clear the ground.
      const rest = others.length ? this._surfaceUnder(box, others) : 0;
      const drop = onto === 'under' ? box.max.y : box.min.y - rest;
      if (Math.abs(drop) < 1e-5) continue;
      plan.push({ body, drop });
    }
    return plan;
  }

  /**
   * What falls together, out of a selection.
   *
   * A landing moves a *body* rather than an object, and the question is which
   * objects make up one. Being in a group is one answer and used to be the only
   * one, which flattened every stack that had not been formally grouped: select
   * three crates piled on each other, press To floor, and all three landed on
   * the floor inside one another. Nobody groups a pile of crates before
   * levelling it, and nobody means "put all of these at height zero" by it.
   *
   * So the other answer is standing on each other, which is what a stack is:
   * footprints overlapping, and the gap between them small enough to be contact
   * rather than clearance. Both answers union — a group falls as one whether or
   * not its pieces touch, and a stack falls as one whether or not it is a
   * group — and a body is a connected component of the two together.
   *
   * That leaves the case the old rule was right about intact: a dozen crates
   * scattered around the arena at a dozen heights touch nothing, so they are a
   * dozen bodies and every one of them lands on the floor.
   */
  _fallingBodies(meshes) {
    // Union-find over the selection, with path halving. A stack is a chain —
    // each crate touches only the one below it — so the components have to be
    // transitive, and comparing pairs alone would not make them so.
    const parent = new Map(meshes.map((m) => [m, m]));
    const find = (x) => {
      while (parent.get(x) !== x) {
        parent.set(x, parent.get(parent.get(x)));
        x = parent.get(x);
      }
      return x;
    };
    const union = (a, b) => {
      const ra = find(a), rb = find(b);
      if (ra !== rb) parent.set(ra, rb);
    };

    const boxes = new Map();
    for (const m of meshes) boxes.set(m, expandByMapExtent(new THREE.Box3(), m));

    // Grouped first, and cheaply: one representative per group id.
    const firstOfGroup = new Map();
    for (const m of meshes) {
      const g = m.userData.group;
      if (!g) continue;
      if (firstOfGroup.has(g)) union(m, firstOfGroup.get(g));
      else firstOfGroup.set(g, m);
    }

    // Then everything resting on everything else. Quadratic in the selection,
    // which for the sizes involved is a few hundred microseconds — the boxes
    // above are the expensive half and they are computed once.
    for (let i = 0; i < meshes.length; i++) {
      for (let j = i + 1; j < meshes.length; j++) {
        if (find(meshes[i]) === find(meshes[j])) continue;
        if (stacked(boxes.get(meshes[i]), boxes.get(meshes[j]))) union(meshes[i], meshes[j]);
      }
    }

    const bodies = new Map();
    for (const m of meshes) {
      const root = find(m);
      if (!bodies.has(root)) bodies.set(root, []);
      bodies.get(root).push(m);
    }
    return [...bodies.values()];
  }

  /**
   * Ghost entries for what a landing would do — one per object that moves,
   * drawn at the height it would end up at. Shape for `setGhosts`.
   */
  dropGhosts(onto = 'floor') {
    const out = [];
    for (const { body, drop } of this.dropPlan(onto)) {
      for (const m of body) {
        m.updateWorldMatrix(true, false);
        const matrix = m.matrixWorld.clone();
        const e = m.matrixWorld.elements;
        matrix.setPosition(e[12], e[13] - drop, e[14]);
        // Anything that ends up below the floor is drawn through whatever is
        // in front of it — the ground, and the object it is about to move out
        // of. Asked of the result rather than of which button was pressed, so
        // a piece dropped onto a surface that happens to be in a pit gets the
        // same treatment.
        out.push({ source: m, matrix, through: e[13] - drop < 0 });
      }
    }
    return out;
  }

  /** Kept for the old name; the floor is the common case. */
  dropToFloor() {
    return this.dropSelection('floor');
  }

  // -- nudging ---------------------------------------------------------------

  /**
   * The two horizontal directions the screen calls "right" and "away", each
   * snapped to whichever axis of the *map* it is nearest, and returned in the
   * map's frame.
   *
   * Snapped, and that is the whole point of them. Arrow keys that moved along
   * the camera's own vectors would step a quarter of a metre north-east while
   * the camera sat at 40 degrees, which is a position no grid contains and no
   * second nudge recovers from. What the keys mean is "that way, as the map
   * reckons it" — so the camera only chooses which of the four axes each arrow
   * points at, and the step itself stays on X or Z.
   */
  viewGroundAxes() {
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    // Into the map's own frame before it is squared up, because the axis it is
    // about to be squared up to has to be one of the map's. Inside a venue the
    // room the camera stands in is turned relative to the map, so an axis
    // picked in the room's frame is a direction the map has no name for — and
    // a step along it lands on no grid square the file could record.
    //
    // `mapRoot` carries a yaw and nothing else, so turning a flat vector into
    // its frame leaves it flat and the snap below still has two axes to choose
    // between. With no venue open the turn is the identity.
    this.mapRoot.updateWorldMatrix(true, false);
    const intoDesign = _designQuat.copy(this.mapRoot.quaternion).invert();
    forward.applyQuaternion(intoDesign);
    forward.y = 0;
    // Straight down, where the view direction has no horizontal part at all:
    // "away" is then whichever way the top of the screen points.
    if (forward.lengthSq() < 1e-8) {
      forward.set(0, 1, 0).applyQuaternion(this.camera.quaternion).applyQuaternion(intoDesign);
      forward.y = 0;
      if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1);
    }
    const away = Math.abs(forward.x) >= Math.abs(forward.z)
      ? new THREE.Vector3(Math.sign(forward.x) || 1, 0, 0)
      : new THREE.Vector3(0, 0, Math.sign(forward.z) || 1);
    return { away, right: new THREE.Vector3().crossVectors(away, new THREE.Vector3(0, 1, 0)) };
  }

  /**
   * Step the selection one grid square, in the direction the view calls
   * `right` / `away` / `up`. Each is -1, 0 or 1.
   *
   * The step is the grid when there is one, and five centimetres when there is
   * not — small enough to be an adjustment rather than a move. Like a gizmo
   * drag, it is the moving component of the *position* that lands on the grid
   * rather than the step being added blind, so a piece that arrived at 0.37
   * comes back onto the grid on the first press instead of carrying the odd
   * two centimetres around with it for ever.
   *
   * No 'commit-end' here, unlike every other move: an arrow key held down
   * repeats, and an undo step per repeat would empty the history in about two
   * seconds. The caller decides when a run of nudges has finished being one.
   */
  nudgeSelection(right, away, up = 0) {
    if (!this.selection.size) return false;
    const step = this.snap.translate || 0.05;
    const axes = this.viewGroundAxes();
    const delta = new THREE.Vector3()
      .addScaledVector(axes.right, right * step)
      .addScaledVector(axes.away, away * step);
    delta.y += up * step;
    if (delta.lengthSq() < 1e-12) return false;

    // Stepped and rounded in the map's frame, then put back into the room.
    // The grid is the map's grid and the file records map coordinates, so a
    // key that landed the piece on a round number of the *room's* metres left
    // it on nothing in particular in the only numbers anybody reads back.
    this.mapRoot.updateWorldMatrix(true, false);
    const p = this.mapRoot.worldToLocal(this.pivot.position.clone()).add(delta);
    if (this.snap.translate) {
      const g = this.snap.translate;
      for (const axis of ['x', 'y', 'z']) {
        if (Math.abs(delta[axis]) > 1e-9) p[axis] = Math.round(p[axis] / g) * g;
      }
    }
    this.pivot.position.copy(this.mapRoot.localToWorld(p));
    for (const m of this.selection) this.markDirty(m);
    this.rebuildPivot();
    this.emit('transform');
    this.settle();
    return true;
  }

  /**
   * Where each copy of an array goes, relative to the original.
   *
   * Shared by the tool and by the ghosts that preview it, so what you are shown
   * and what you get cannot drift apart. The steps are taken along the pivot's
   * axes rather than the world's, so a rotated piece arrays along its own
   * length instead of skewing off it. The original occupies cell 0,0,0 and is
   * not in the list.
   *
   * All three axes come off the pivot, including up. Up used to be world up, on
   * the reasoning that up should stay up whatever the piece is doing, and for a
   * piece turned about Y — which is nearly all of them — the two are the same
   * vector and the distinction never showed. Roll a box a quarter turn about Z
   * and it does: the pivot's own X now points at the sky, so "across" and "up"
   * became the same direction and a row of copies stacked into a column with
   * the wrong spacing. The spacings are measured in the pivot's frame by
   * `selectionExtent`, so the steps have to be taken in it too — measuring a
   * piece along one set of axes and moving it along another is the whole bug.
   *
   * It lives here rather than in the panel that reads the six boxes because
   * what it is about is the pivot, and the pivot is the viewport's.
   */
  arraySteps({ nx, ny, nz, dx, dy, dz }) {
    this.pivot.updateMatrixWorld(true);
    const q = this.pivot.quaternion;
    const basis = {
      x: new THREE.Vector3(1, 0, 0).applyQuaternion(q),
      y: new THREE.Vector3(0, 1, 0).applyQuaternion(q),
      z: new THREE.Vector3(0, 0, 1).applyQuaternion(q),
    };
    const out = [];
    for (let ix = 0; ix < nx; ix++) {
      for (let iy = 0; iy < ny; iy++) {
        for (let iz = 0; iz < nz; iz++) {
          if (!ix && !iy && !iz) continue;
          out.push({
            // Each cell of the array gets its own group id, so the copies can
            // be moved apart later without dragging the whole wall.
            cell: `${ix},${iy},${iz}`,
            step: new THREE.Vector3()
              .addScaledVector(basis.x, ix * dx)
              .addScaledVector(basis.y, iy * dy)
              .addScaledVector(basis.z, iz * dz),
          });
        }
      }
    }
    return out;
  }

  // -- ghosts ----------------------------------------------------------------

  /**
   * Draw translucent stand-ins where a tool is about to put real objects.
   *
   * `entries` is a list of `{ source, matrix }` — the object whose shape to
   * borrow, and the world matrix to draw it at. The geometry is shared with the
   * original rather than copied, so a hundred ghosts cost a hundred draw calls
   * and nothing else; they are rebuilt outright on each change because that is
   * cheaper than working out which ones moved.
   */
  setGhosts(entries) {
    this.ghostGroup.clear();
    for (const { source, matrix, through } of entries) {
      const ghost = new THREE.Mesh(source.geometry,
        through ? this.ghostThroughMaterial : this.ghostMaterial);
      if (through) ghost.renderOrder = 4;
      matrix.decompose(ghost.position, ghost.quaternion, ghost.scale);
      this.ghostGroup.add(ghost);
    }
  }

  clearGhosts() {
    this.ghostGroup.clear();
  }

  /**
   * The height of the highest thing under `box`, or 0 for the ground.
   *
   * Nine rays straight down through the object's footprint — corners, edge
   * middles and centre — rather than one down the middle, so a crate sitting
   * half over the edge of a table lands on the table rather than dropping
   * through it. The highest surface any of them finds wins.
   *
   * Hits above the object's own top are ignored: those are things it is under,
   * not things it is on. Hits between its bottom and its top are kept, so a
   * piece pushed into another one rises to sit on it instead of staying sunk —
   * which is what "drop it on that" means when you have eyeballed the position.
   */
  _surfaceUnder(box, others) {
    const ray = new THREE.Raycaster();
    ray.ray.direction.set(0, -1, 0);
    const size = box.getSize(new THREE.Vector3());
    // Inset from the edges so a ray grazing the side of the object's own
    // footprint is not decided by floating point.
    const ix = Math.min(0.02, size.x / 3);
    const iz = Math.min(0.02, size.z / 3);
    const xs = [box.min.x + ix, (box.min.x + box.max.x) / 2, box.max.x - ix];
    const zs = [box.min.z + iz, (box.min.z + box.max.z) / 2, box.max.z - iz];
    const ceiling = box.max.y - 1e-4;

    let best = 0;
    for (const x of xs) {
      for (const z of zs) {
        ray.ray.origin.set(x, box.max.y + 0.05, z);
        for (const hit of ray.intersectObjects(others, true)) {
          // The gun hovering over a spawner and the bot standing on one are
          // drawn, and so are hit — but they are not surfaces anything lands on.
          if (hit.object.userData?.decor) continue;
          if (hit.point.y > ceiling) continue;   // an overhang, not a shelf
          if (hit.point.y > best) best = hit.point.y;
          break;                                  // hits are sorted, so this is the top
        }
      }
    }
    return best;
  }

  // -- the electric field inside a damage box ---------------------------------
  // A damage box is not a box. What the headset shows is a volume of crackling
  // electricity you can see straight through and straight into — and what the
  // editor showed was a solid-ish coloured slab that hid whatever was standing
  // inside the very region it was marking.
  //
  // The game's own effect cannot be borrowed. `DamageBox.glb` carries the frame
  // and a particle system called `PDamageBoxRed` whose `Spikes`, `Glows` and
  // `ElectricSource` are Unity components rather than meshes, so the exported
  // prefab holds no geometry and no texture for any of it. There is nothing to
  // copy, which leaves drawing one — the same position this module is in for
  // every placeholder shape, and the same rule applies: reproduce what the
  // thing *is*, and be honest that it is a rendition rather than the art.
  //
  // So: two scrolling noise fields, and the filaments are where they cross.
  // Thin, bright, moving, and mostly transparent between, with the box's own
  // edges picked out so its extent stays readable when the arcs are quiet.

  /** Build or replace the field filling one damage box, and drop it if it has none. */
  _refreshField(mesh) {
    this._dropField(mesh);
    const def = mesh.userData.def;
    if (!def?.field) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    // A box with `style: Invisible` still hurts and is not drawn in the
    // headset, so it is drawn here the way a hidden message is: greyed, with
    // the arcs all but gone and the edges left to say where it is.
    const seen = damageBoxVisible(mesh.userData.props);
    const child = new THREE.Mesh(UNIT_BOX, this._fieldMaterial(def.color, !seen));
    child.scale.copy(size);
    child.position.copy(centre);
    child.renderOrder = 2;
    child.userData.decor = true;
    mesh.add(child);
    this._fields.set(mesh, child);
  }

  _dropField(mesh) {
    const child = this._fields.get(mesh);
    if (!child) return;
    child.removeFromParent();
    this._fields.delete(mesh);
  }

  /**
   * One field material per colour, shared by every box wearing it — the same
   * bargain `materialFor` makes, and for the same reason. The clock is a
   * uniform on each, wound on once a frame by `_frame`.
   */
  _fieldMaterial(colour, unseen = false) {
    const key = `${colour}|${unseen}`;
    if (!this._fieldMaterials.has(key)) {
      const tint = new THREE.Color(colour);
      if (unseen) tint.lerp(new THREE.Color(0x8a9099), 0.65);
      this._fieldMaterials.set(key, new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColour: { value: tint },
          uArc: { value: unseen ? 0.12 : 1 },
        },
        vertexShader: FIELD_VERTEX,
        fragmentShader: FIELD_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }));
    }
    return this._fieldMaterials.get(key);
  }

  // -- objects outside the playable square ------------------------------------
  // An object placed entirely beyond the 60 m square does not appear in the
  // headset. It is not dropped from the file and nothing about it is wrong on
  // screen — it is simply not there when the map is played, which is the worst
  // kind of mistake to make: the editor shows a finished arena and the game
  // shows a hole in it.
  //
  // So the ones outside are painted. A flat red skin over the object, sharing
  // its geometry and riding its transform, drawn just proud of the surface so
  // it does not fight it for pixels. Not a tint of the object's own material —
  // materials are shared between every object of a type, and colouring one
  // would colour all of them.

  /** Is this object's whole footprint outside the square the headset draws? */
  isOutside(mesh) {
    // The scale figure is never drawn in the headset anywhere, so there is no
    // edge for it to fall off.
    if (mesh.userData.def?.editorOnly) return false;
    const box = expandByMapExtent(new THREE.Box3(), mesh);
    if (box.isEmpty()) return false;
    return box.min.x > PLAYABLE_HALF || box.max.x < -PLAYABLE_HALF
      || box.min.z > PLAYABLE_HALF || box.max.z < -PLAYABLE_HALF;
  }

  /** How many objects on the map are out there. */
  outsideCount() {
    return this.objects.reduce((n, m) => n + (this._outside.has(m) ? 1 : 0), 0);
  }

  /**
   * Paint or unpaint one object, and say whether it has just gone outside.
   *
   * The answer is what raises the warning, so it is deliberately the *change*
   * rather than the state: an object that was already outside and has been
   * nudged further out is not news.
   */
  _refreshOutside(mesh) {
    const was = this._outside.has(mesh);
    const now = this.isOutside(mesh);
    if (was === now) return false;
    if (!now) {
      this._outside.get(mesh)?.removeFromParent();
      this._outside.delete(mesh);
      return false;
    }
    const skin = new THREE.Mesh(mesh.geometry, this._alarmMaterial);
    skin.userData.skin = true;
    skin.userData.decor = true;
    mesh.add(skin);
    this._outside.set(mesh, skin);
    return true;
  }

  /**
   * Repaint a list of objects — or the whole map, which is the cheap and
   * reliable answer after any edit at all. Returns how many newly went outside.
   *
   * `quiet` paints without saying anything, for the two moments where "newly"
   * is not true of anything: a map being opened, whose objects are wherever its
   * author left them, and an undo, which is putting back a state this session
   * has already seen. Both build their objects at the origin and move them
   * afterwards, so both need the sweep and neither needs the warning.
   */
  refreshOutside(meshes = this.objects, quiet = false) {
    if (this.layerAlign) {
      // The playable square is a fact about the arena, measured out from the
      // design's own origin. In a hall the design is deliberately standing
      // somewhere else, so every object in it would answer "outside" -- and
      // the whole map would go red for doing exactly what it was told to.
      for (const m of meshes) this._dropOutside(m);
      return 0;
    }
    let fresh = 0;
    for (const m of meshes) if (this._refreshOutside(m)) fresh++;
    if (fresh && !quiet) this.emit('outside', { fresh, total: this.outsideCount() });
    return fresh;
  }

  /**
   * The red skin borrows the object's geometry, and `_swapInModel` and the
   * stand-ins switch both change that geometry underneath it.
   */
  _reskinOutside(mesh) {
    const skin = this._outside.get(mesh);
    if (skin) skin.geometry = mesh.geometry;
  }

  _dropOutside(mesh) {
    this._outside.get(mesh)?.removeFromParent();
    this._outside.delete(mesh);
  }

  // -- pieces that may not leave the floor ------------------------------------
  // The enemy spawner, and so far only the enemy spawner. The game spawns its
  // bots on the ground under the pad rather than on the pad, so a spawner lifted
  // onto a crate does not put enemies on the crate — it puts them inside it, or
  // inside whatever else happens to be standing there, which is a map that looks
  // right in the editor and breaks in the headset.
  //
  // Held rather than refused: the gizmo still moves, the piece still follows the
  // pointer across the floor, and only the height is taken back. A drag that
  // fought the pointer would read as a bug.

  /**
   * Put every ground-only piece in the selection back on the floor, and
   * remember that it had to be done. Returns how many were moved.
   *
   * The same measurement To floor makes — the object's own box resting on
   * y = 0 — so holding a piece down and dropping it agree about where the
   * ground is.
   */
  _holdGroundOnly() {
    let held = 0;
    for (const m of this.selection) {
      if (!m.userData.def?.groundOnly) continue;
      const box = expandByMapExtent(new THREE.Box3(), m);
      if (box.isEmpty() || Math.abs(box.min.y) < 1e-6) continue;
      const world = new THREE.Vector3();
      m.getWorldPosition(world);
      world.y -= box.min.y;
      m.position.copy(m.parent === this.pivot
          ? this.pivot.worldToLocal(world.clone())
          : this.toDesignPoint(world));
      held++;
    }
    if (held) this._groundHeld = true;
    return held;
  }

  /**
   * The selection has just been moved. Tidy up after it.
   *
   * One call rather than three at every site that moves something: put back
   * whatever may not have left the floor, say so if anything did, and repaint
   * the pieces that have crossed in or out of the playable square. Every
   * gesture that moves an object ends here — the gizmo, the arrow keys, the
   * landing buttons, the inspector's boxes and placement.
   */
  settle() {
    this._holdGroundOnly();
    this._reportGroundHeld();
    this.refreshOutside([...this.selection]);
  }

  /**
   * Say once, at the end of a gesture, that something was held down.
   *
   * At the end rather than during: a drag calls `_holdGroundOnly` on every
   * frame, and whatever listens to this puts a dialog on the screen. One
   * dialog, when the pointer is let go.
   */
  _reportGroundHeld() {
    if (!this._groundHeld) return;
    this._groundHeld = false;
    this.emit('ground-held');
  }

  _endDrag() {
    if (this._aligning) {
      // Nothing in the map moved, so nothing in it is dirty, and the pivot has
      // no selection to rebuild around. The placement the drag arrived at is
      // read straight off the design frame by whoever asked for the alignment.
      this._keepDesignUpright();
      this.emit('transform');
      return;
    }
    this.settle();
    this._scaleAnchor = null;
    for (const m of this.selection) this.markDirty(m);
    this.rebuildPivot();
    this.emit('transform');
    this.emit('commit-end');
  }

  // -- picking --------------------------------------------------------------

  _initPicking() {
    this.ray = new THREE.Raycaster();
    this.marquee = null;
    const pt = new THREE.Vector2();

    const ndc = (e) => {
      const r = this.canvas.getBoundingClientRect();
      pt.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      return pt;
    };

    let down = null;

    this.canvas.addEventListener('pointerdown', (e) => {
      // In the walkaround a click is how you take the pointer lock back, and
      // nothing in the view is a target.
      if (this.preview) return;
      // Recorded before the early returns below: `beginPlacement` puts what it
      // is carrying under the cursor straight away, and a press with no move
      // before it would otherwise leave this stale.
      this._pointer = { clientX: e.clientX, clientY: e.clientY };
      // A press in the view is a press away from whichever panel field had the
      // caret. The canvas takes no focus of its own, so without this the field
      // keeps it and every keyboard shortcut goes there instead of to the map —
      // and the arrow keys worst of all, since a number box answers those by
      // counting up.
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) {
        document.activeElement.blur();
      }
      // While a brush is up, the left button paints the bot grid and does not
      // select. Checked before the gizmo, because the gizmo is hidden anyway
      // and a stray hover must not swallow the stroke.
      if (this.navPaint && e.button === 0 && !e.altKey) {
        e.preventDefault();
        this._painting = true;
        this.orbit.enabled = false;
        this.emit('commit-begin');
        this._paintNavAt(e);
        return;
      }
      // `hovered` is set while a handle is under the pointer, so a press meant
      // for the gizmo never starts a marquee behind it.
      if (e.button !== 0 || e.altKey || this.gizmo.dragging || this.gizmo.hovered) return;
      if (this.placing) return;   // that click drops what is being placed
      down = { x: e.clientX, y: e.clientY, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
      this.emit('marquee-start', down);
    });

    addEventListener('pointermove', (e) => {
      this._pointer = { clientX: e.clientX, clientY: e.clientY };
      if (this._painting) { this._paintNavAt(e); return; }
      if (!down) return;
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      if (!down.active && Math.hypot(dx, dy) > 4) down.active = true;
      if (down.active) {
        this.marquee = {
          x1: Math.min(down.x, e.clientX), y1: Math.min(down.y, e.clientY),
          x2: Math.max(down.x, e.clientX), y2: Math.max(down.y, e.clientY),
        };
        this.emit('marquee-move', this.marquee);
      }
    });

    addEventListener('pointerup', (e) => {
      if (this._painting) {
        this._painting = false;
        this.orbit.enabled = true;
        // One undo step per stroke, not per cell.
        this.emit('nav-painted');
        return;
      }
      if (!down) return;
      const wasDrag = down.active;
      const mods = { shift: down.shift, ctrl: down.ctrl };
      const box = this.marquee;
      down = null;
      this.marquee = null;
      this.emit('marquee-end');
      if (wasDrag && box) this._marqueeSelect(box, mods);
      else this._clickSelect(ndc(e), mods);
    });
  }

  /** The object a raycast hit belongs to, or null if it hit scenery. */
  _ownerOf(node) {
    for (let n = node; n; n = n.parent) if (this.objects.includes(n)) return n;
    return null;
  }

  _clickSelect(ndcPoint, mods) {
    this.ray.setFromCamera(ndcPoint, this.camera);
    // Recursive: half of what you see of some objects is a child rather than
    // the object's own geometry — the spawn zone's machine, the bot standing on
    // an enemy spawner — and clicking the visible thing has to select it.
    // Meshes only, because the selection outline is a child too, and line
    // picking uses a one metre threshold that would grab it from across the map.
    const hits = this.ray.intersectObjects(this.pickable(), true);
    const hit = this._ownerOf(hits.find((h) => h.object.isMesh)?.object);
    if (!hit) {
      if (!mods.shift && !mods.ctrl) this.setSelection([]);
      return;
    }
    // A locked object is not a target, so a click on one selects nothing —
    // exactly as a click on the floor does, and for the same reason: you have
    // pointed at something that cannot be picked up. What it must not do is
    // *keep* the old selection, which is what "do nothing at all" amounted to:
    // the gizmo stayed on a piece across the map while you were plainly looking
    // at another one, and the next drag moved the wrong thing. Shift and Ctrl
    // still hold, so a locked piece cannot break up a selection being built.
    // The right-click menu reaches it either way, which is what keeps locking
    // reversible.
    if (hit.userData.locked) {
      if (!mods.shift && !mods.ctrl) this.setSelection([]);
      return;
    }
    const picked = this.pickGroup(hit, mods.shift);
    if (mods.ctrl) {
      const next = new Set(this.selection);
      const allIn = picked.every((m) => next.has(m));
      for (const m of picked) allIn ? next.delete(m) : next.add(m);
      this.setSelection([...next]);
    } else {
      this.setSelection(picked);
    }
  }

  _marqueeSelect(box, mods) {
    const r = this.canvas.getBoundingClientRect();
    const toScreen = (v) => {
      const p = v.clone().project(this.camera);
      return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height, z: p.z };
    };
    const corner = new THREE.Vector3();
    const inside = [];
    for (const m of this.pickable()) {
      // Dragged over rather than clicked, but a lock is a lock: the box does
      // not see it. Filtering these out here rather than leaving it to
      // `setSelection` also keeps a locked piece from dragging its unlocked
      // group-mates in through `pickGroup` below.
      if (m.userData.locked) continue;
      m.updateWorldMatrix(true, false);
      // Everything drawn, decoration included, and the one place that is right.
      // A marquee is about what you can see: the gun over a spawner and the bot
      // on a pad are on the screen, so a box dragged around one of them has
      // plainly been dragged around its spawner. Every *other* question about
      // an object's extent is about the object — see `expandByMapExtent`.
      const bb = new THREE.Box3().setFromObject(m);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, visible = false;
      for (let i = 0; i < 8; i++) {
        corner.set(
          i & 1 ? bb.max.x : bb.min.x,
          i & 2 ? bb.max.y : bb.min.y,
          i & 4 ? bb.max.z : bb.min.z
        );
        const s = toScreen(corner);
        if (s.z < 1) visible = true;
        minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
        minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
      }
      if (!visible) continue;
      const overlaps = maxX >= box.x1 && minX <= box.x2 && maxY >= box.y1 && minY <= box.y2;
      if (overlaps) inside.push(m);
    }

    const expanded = new Set();
    for (const m of inside) {
      for (const g of this.pickGroup(m, mods.shift)) if (!g.userData.locked) expanded.add(g);
    }

    if (mods.ctrl) {
      const next = new Set(this.selection);
      for (const m of expanded) next.add(m);
      this.setSelection([...next]);
    } else {
      this.setSelection([...expanded]);
    }
  }

  // -- follow-the-cursor placement ------------------------------------------

  /**
   * Carry `meshes` under the pointer until a left click drops them. They ride
   * on the pivot like any other selection, so this only has to move the pivot
   * and each piece keeps whatever height it was created at. Ends by emitting
   * 'placement-end' with { committed, meshes }; a cancelled placement leaves the
   * meshes in the scene for the caller to dispose of.
   */
  beginPlacement(meshes) {
    if (this.placing) this._endPlacement(false);
    if (!meshes.length) return;

    // Reaching for an object puts any bot-grid brush down. The left button
    // cannot both paint the floor and drop what is riding on the cursor, and of
    // the two the thing in your hand is obviously the one you meant.
    this.setNavPaint(null);
    this.setSelection(meshes);
    // The gizmo would swallow the click that drops them, and there is nothing
    // worth transforming until they have landed.
    this.gizmo.detach();

    const centre = this.selectionBounds().getCenter(new THREE.Vector3());
    // Constant offset from the point under the cursor to the pivot, so the
    // group keeps its own layout and its heights while it follows.
    const lead = this.pivot.position.clone().sub(new THREE.Vector3(centre.x, 0, centre.z));

    const move = (e) => {
      const g = this.groundPoint(e.clientX, e.clientY);
      this.pivot.position.copy(g).add(lead);
      // Snap after the lead offset, not before it. `lead` is the gap between
      // the cursor and the pivot, and for anything whose origin is not in the
      // middle of its own footprint — a corner barrier is 44 cm out — it is not
      // a whole number of grid steps. Snapping the ground point and then adding
      // it put the object down off-grid, which is the position that gets
      // exported.
      const s = this.snap.translate;
      if (s) {
        this.pivot.position.x = Math.round(this.pivot.position.x / s) * s;
        this.pivot.position.z = Math.round(this.pivot.position.z / s) * s;
      }
      this.emit('transform');
    };
    // Where the left button went down, so a release can tell a click from the
    // end of a drag. Alt+left orbits, and orbiting to see where the piece
    // should go must not be the gesture that puts it there — the release would
    // otherwise drop it wherever the camera drag happened to leave the cursor.
    // Four pixels is the same slack the marquee allows a click.
    let press = null;
    const arm = (e) => { if (e.button === 0) press = { x: e.clientX, y: e.clientY }; };
    const drop = (e) => {
      if (e.button !== 0) return;
      const travelled = press ? Math.hypot(e.clientX - press.x, e.clientY - press.y) : 0;
      press = null;
      if (travelled <= 4) this._endPlacement(true);
    };

    this.canvas.addEventListener('pointerdown', arm);
    this.canvas.addEventListener('pointermove', move);
    this.canvas.addEventListener('pointerup', drop);
    this.canvas.style.cursor = 'copy';
    this.placing = {
      meshes,
      dispose: () => {
        this.canvas.removeEventListener('pointerdown', arm);
        this.canvas.removeEventListener('pointermove', move);
        this.canvas.removeEventListener('pointerup', drop);
      },
    };
    // Until the mouse moves they stay where they were created.
    if (this._pointer) move(this._pointer);
  }

  cancelPlacement() {
    this._endPlacement(false);
  }

  _endPlacement(committed) {
    if (!this.placing) return;
    const { meshes, dispose } = this.placing;
    this.placing = null;
    dispose();
    this.canvas.style.cursor = '';
    if (committed) {
      for (const m of meshes) this.markDirty(m);
      this.settle();
      this.refreshOutside(meshes);
      this.rebuildPivot();
    }
    this.emit('placement-end', { committed, meshes });
  }

  /** Where a screen point meets the ground plane, for drag-and-drop placement. */
  groundPoint(clientX, clientY) {
    this.ray.setFromCamera(this._ndcAt(clientX, clientY), this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const out = new THREE.Vector3();
    return this.ray.ray.intersectPlane(plane, out) ? out : new THREE.Vector3(0, 0, 0);
  }

  // -- arena and play space -------------------------------------------------

  setBounds(size) {
    disposeChildren(this.boundsGroup);
    this.boundsSize = { ...size };
    const { x, y, z } = size;
    const geo = new THREE.BoxGeometry(x, y, z);
    geo.translate(0, y / 2, 0);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({ color: CYAN, transparent: true, opacity: 0.5 })
    );
    this.boundsGroup.add(edges);

    // Solid corner brackets read as an arena; a plain wire box reads as noise.
    const len = Math.min(0.6, Math.min(x, z) * 0.18);
    const mat = new THREE.LineBasicMaterial({ color: CYAN });
    const pts = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = (sx * x) / 2;
        const cz = (sz * z) / 2;
        pts.push(cx, 0, cz, cx - sx * len, 0, cz);
        pts.push(cx, 0, cz, cx, 0, cz - sz * len);
        pts.push(cx, 0, cz, cx, len, cz);
        pts.push(cx, y, cz, cx - sx * len, y, cz);
        pts.push(cx, y, cz, cx, y, cz - sz * len);
        pts.push(cx, y, cz, cx, y - len, cz);
      }
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.boundsGroup.add(new THREE.LineSegments(bg, mat));
    geo.dispose();

    // The halfway cross, a little longer than the arena so it reads as a datum
    // rather than as part of the box. Two strips lying flat, as triangles.
    const over = 0.6;
    const w = 0.015;                       // half width, so 3 cm across
    const halfX = x / 2 + over;
    const halfZ = z / 2 + over;
    const quad = (x0, z0, x1, z1) => [
      x0, 0, z0, x1, 0, z0, x1, 0, z1,
      x0, 0, z0, x1, 0, z1, x0, 0, z1,
    ];
    const cross = new THREE.BufferGeometry();
    cross.setAttribute('position', new THREE.Float32BufferAttribute([
      ...quad(-halfX, -w, halfX, w),
      ...quad(-w, -halfZ, w, halfZ),
    ], 3));
    this.centreLines.geometry.dispose();
    this.centreLines.geometry = cross;
  }

  /** Draw the play space mask so it is obvious where the player can walk. */
  /**
   * The walkable grid, kept decoded so a brush stroke does not have to gzip
   * anything between one cell and the next. `navMask` is the live copy;
   * `app.js` re-encodes it once a stroke ends.
   *
   * `navCloud.position` and `.rotation` are where the player last aligned this
   * grid to their room — set by the headset, not by anything in this editor —
   * and are carried on `navGroup`'s own transform rather than baked into the
   * mask's vertices. Everything downstream (`_renderNavMask`, `_paintNavAt`)
   * works in the group's local space, so a grid that arrived off-centre or
   * turned stays exactly that way instead of snapping to the world origin.
   */
  async setNavCloud(navCloud) {
    disposeChildren(this.navGroup);
    this.navGroup.position.set(0, 0, 0);
    this.navGroup.rotation.set(0, 0, 0);
    this.navMask = null;
    this.navGrid = null;
    // A grid bigger than any headset writes is left undrawn rather than
    // allocated: its size comes straight from the file.
    if (!navCloud || !navGridFits(navCloud.divisions)) return;
    const N = navCloud.divisions.x;
    const M = navCloud.divisions.y;
    let bytes;
    if (navCloud.encodedPoints) {
      try { bytes = await decodeNavCloud(navCloud.encodedPoints); } catch { return; }
    } else {
      bytes = new Uint8Array(N * M);
    }
    if (bytes.length < N * M) {
      const grown = new Uint8Array(N * M);
      grown.set(bytes.subarray(0, Math.min(bytes.length, grown.length)));
      bytes = grown;
    }
    this.navMask = bytes;
    // Falls back to the format's known spacing rather than dividing by zero on
    // a one-point-wide grid, which the game has never written but which JSON
    // does not forbid.
    const spacingX = N > 1 ? navCloud.size.x / (N - 1) : NAV_SPACING;
    const spacingZ = M > 1 ? navCloud.size.y / (M - 1) : NAV_SPACING;
    this.navGrid = { N, M, spacingX, spacingZ };
    const [px, py, pz] = convertPosition(navCloud.position || { x: 0, y: 0, z: 0 });
    this.navGroup.position.set(px, py, pz);
    // Only yaw: this is a floor mask, and the format has never carried a
    // tilted one. Same sign flip as `unityEulerToQuat`'s Y term.
    this.navGroup.rotation.set(0, -(navCloud.rotation?.y || 0) * DEG, 0);
    this._renderNavMask();
  }

  /** Redraw the outline from whatever `navMask` currently says. */
  _renderNavMask() {
    disposeChildren(this.navGroup);
    const bytes = this.navMask;
    if (!bytes || !this.navGrid) return;
    const { N, M, spacingX, spacingZ } = this.navGrid;
    const positions = [];
    // Outline only: draw an edge wherever an inside cell touches an outside one.
    const at = (r, c) => (r < 0 || c < 0 || r >= M || c >= N ? 0 : bytes[r * N + c]);
    const h = 0.012;
    // Local to `navGroup`, which itself carries the grid's position and yaw.
    const localX = (c) => (c - (N - 1) / 2) * spacingX;
    const localZ = (r) => -(r - (M - 1) / 2) * spacingZ;
    for (let r = 0; r < M; r++) {
      for (let c = 0; c < N; c++) {
        if (!at(r, c)) continue;
        const x0 = localX(c) - spacingX / 2;
        const x1 = x0 + spacingX;
        const z0 = localZ(r) + spacingZ / 2;
        const z1 = z0 - spacingZ;
        if (!at(r - 1, c)) positions.push(x0, h, z0, x1, h, z0);
        if (!at(r + 1, c)) positions.push(x0, h, z1, x1, h, z1);
        if (!at(r, c - 1)) positions.push(x0, h, z0, x0, h, z1);
        if (!at(r, c + 1)) positions.push(x1, h, z0, x1, h, z1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    this.navGroup.add(
      new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x5ad6a0, transparent: true, opacity: 0.85 }))
    );
  }

  /**
   * Pick up or put down a brush. 'add' and 'remove' both paint with the left
   * button; null hands it back to selection.
   */
  setNavPaint(mode, radius = 0.5) {
    this.navPaint = mode || null;
    this.navBrush = radius;
    this.canvas.style.cursor = mode ? 'crosshair' : '';
    this.emit('mode');
  }

  /** Wipe the grid without touching its size or spacing. */
  clearNavMask() {
    if (!this.navMask) return;
    this.navMask.fill(0);
    this._renderNavMask();
  }

  /**
   * Paint one dab where the pointer meets the floor.
   *
   * The hit point is in world space; `navGroup` carries the grid's own
   * position and yaw, so it is converted into the group's local space first —
   * the same space `_renderNavMask` draws in — before it is turned into a
   * cell. Skipping that step is exactly the old bug: a brush stroke would land
   * as if the grid were still centred on the world origin and square to the
   * axes, even when it is not.
   *
   * The row index runs the opposite way to local Z — `_renderNavMask` draws row
   * r at `-localZ(r)` — so the inverse has to negate as well, or the grid comes
   * out mirrored front to back against the map it belongs to.
   */
  _paintNavAt(e) {
    if (!this.navMask || !this.navGrid || !this.navPaint) return;
    const hit = this.groundPoint(e.clientX, e.clientY);
    if (!hit) return;
    const local = this.navGroup.worldToLocal(hit.clone());
    const { N, M, spacingX, spacingZ } = this.navGrid;
    const value = this.navPaint === 'add' ? 1 : 0;
    const cx = local.x / spacingX + (N - 1) / 2;
    const cr = -local.z / spacingZ + (M - 1) / 2;
    const reachX = this.navBrush / spacingX;
    const reachZ = this.navBrush / spacingZ;
    const r0 = Math.max(0, Math.floor(cr - reachZ)), r1 = Math.min(M - 1, Math.ceil(cr + reachZ));
    const c0 = Math.max(0, Math.floor(cx - reachX)), c1 = Math.min(N - 1, Math.ceil(cx + reachX));
    let touched = false;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (((r - cr) / reachZ) ** 2 + ((c - cx) / reachX) ** 2 > 1) continue;
        const i = r * N + c;
        if (this.navMask[i] === value) continue;
        this.navMask[i] = value;
        touched = true;
      }
    }
    if (touched) this._renderNavMask();
  }

  // -- camera ---------------------------------------------------------------

  frameSelection() {
    const box = this.selection.size ? this.selectionBounds() : this._viewBox();
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.8);
    const dir = this.camera.position.clone().sub(this.orbit.target).normalize();
    this.orbit.target.copy(center);
    this.camera.position.copy(center).add(dir.multiplyScalar(radius * 3));
  }

  /** The footprint of every placed object, regardless of selection. */
  allBounds() {
    const box = new THREE.Box3();
    for (const m of this.objects) expandByMapExtent(box, m);
    return box;
  }

  /**
   * What a view command should aim at: the objects if there are any, and the
   * arena itself if there are not.
   *
   * An empty map used to fall back to a fixed ten metre cube, which is a size
   * the format never mentions — a new map's arena is seven metres, and Top on
   * one framed a third more floor than exists. The arena is the thing being
   * built in, so it is what "everything" means when nothing has been built yet.
   */
  _viewBox() {
    const box = this.allBounds();
    if (!box.isEmpty() || !this.boundsSize) return box;
    const { x, y, z } = this.boundsSize;
    return new THREE.Box3(
      new THREE.Vector3(-x / 2, 0, -z / 2),
      new THREE.Vector3(x / 2, y, z / 2),
    );
  }

  setView(name) {
    const box = this._viewBox();
    const center = box.isEmpty() ? new THREE.Vector3(0, 0.75, 0) : box.getCenter(new THREE.Vector3());
    const d = box.isEmpty() ? 10 : Math.max(box.getSize(new THREE.Vector3()).length(), 6);
    const offsets = {
      // A millimetre toward the front and none at all to the side. The nudge is
      // there because straight down is degenerate — the camera's up vector and
      // its view direction would be the same line — and OrbitControls reads the
      // heading off that offset as `atan2(x, z)`. Equal nudges on both, which is
      // what this was, is a heading of 45 degrees: the map came up turned, and
      // no amount of "top" is a corner view. Zero in x pins it to due north.
      top: [0, d, 0.001],
      front: [0, d * 0.25, d],
      side: [d, d * 0.25, 0],
      persp: [d * 0.7, d * 0.6, d * 0.9],
    };
    const o = offsets[name] || offsets.persp;
    this.orbit.target.copy(center);
    this.camera.position.set(center.x + o[0], center.y + o[1], center.z + o[2]);
  }

  resize() {
    const r = this.canvas.parentElement.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // Browser zoom and a move to another monitor both change this, and a
    // renderer still on the old ratio draws a buffer the wrong size for its box.
    const ratio = Math.min(devicePixelRatio, VP_MAX_RATIO);
    if (this.renderer.getPixelRatio() !== ratio) {
      this.renderer.setPixelRatio(ratio);
      this.composer.setPixelRatio?.(ratio);
    }
    this.camera.aspect = r.width / r.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(r.width, r.height, false);
    // In CSS pixels: the composer multiplies by the renderer's pixel ratio
    // itself, and hands every pass the size in device pixels.
    this.composer.setSize(r.width, r.height);
  }

  /**
   * A logo shot for the mod.io upload dialog, framed the way `setView('top')`
   * frames it — straight down, an orthographic camera rather than a
   * perspective one so the map reads as a plan rather than a photo, and
   * sized to the map's footprint on the ground plane rather than its full 3D
   * extent, so a long thin map isn't shrunk to fit a diagonal a straight-down
   * view never sees. A second `WebGLRenderer`, not the main canvas, so the
   * main renderer never needs `preserveDrawingBuffer` — which would cost
   * frame rate on every frame for the sake of one — and the yellow selection
   * outline never enters the shot, since there is no `EffectComposer` here
   * to draw it.
   *
   * Watermarked with the same wordmark as the top bar's corner, bottom right,
   * so a map's mod.io listing still reads as OpsForge's once it is on someone
   * else's screen. Composited on a 2D canvas afterward, since the render
   * itself is a plain WebGL frame with nothing to draw text into.
   */
  /**
   * Everything in the scene that is the editor talking rather than the map.
   *
   * A picture of a map should be a picture of the map. All of this is drawn
   * *about* the objects rather than being any of them: none of it is exported,
   * none of it is in the headset, and every piece of it says "this is a thing
   * being worked on" to anyone browsing a library of finished ones.
   *
   *   the grid and its halfway cross   a drawing on the floor, and the floor is
   *                                    not part of the map either
   *   the walkable overlay             a map of where the bots may go, painted
   *                                    over the map it is about
   *   badges                           the icons naming what a spawner holds —
   *                                    interface, and the one thing here that
   *                                    is drawn flat at the camera rather than
   *                                    standing in the world
   *   the gizmo                        a metre of coloured arrows across the
   *                                    middle of the picture
   *   ghosts                           a proposal that was never accepted
   *
   * The weapon a crate would produce and the bot a pad would **stay**. They are
   * drawn where the game itself puts them, at the height and angle it holds
   * them, so they are a picture of what the map does rather than a note about
   * it — a spawner is a crate until you can see the RPG it hands out, and the
   * clearance that gun needs is the whole reason it is drawn at all.
   *
   * The arena box stays. It is the edge of the thing being photographed rather
   * than a note about it, and a map floating in an unbounded grey is harder to
   * read at thumbnail size than one sitting in its own frame.
   *
   * Returns only what is visible right now, so putting them back afterwards
   * restores exactly the state that was found — a nav overlay that was already
   * switched off does not come back switched on.
   */
  _editorFurniture() {
    return [
      this.grid, this.centreLines, this.navGroup, this.ghostGroup, this.gizmo,
      ...this._objectFurniture(),
      // The scale figure is a ruler, not a resident: the map it is measuring
      // has nobody standing in it.
      ...this.editorObjects(),
    ].filter((o) => o?.visible);
  }

  /**
   * The half of that which hangs off the objects rather than off the scene.
   *
   * Split out because the walkaround wants exactly this list and none of the
   * rest: the grid stays there on purpose, and the arena box, the overlay and
   * the gizmo are switched off by name because their old state has to be put
   * back afterwards.
   *
   * **Only the interface.** The badge over a spawner is an icon drawn flat at
   * the camera, at a fixed size on screen, naming a setting — it is a label on
   * a thing rather than the thing, it does not belong in a photograph of a map
   * and it certainly does not belong hanging in the air in front of somebody
   * walking around one.
   *
   * The weapon and the bot are the opposite case and they stay in both. They
   * stand in the world at the height and angle the game itself uses, they are
   * to scale, and they are the answer to the question the preview exists to
   * ask: an RPG is a metre long, and whether a spawner set against a wall has
   * the clearance to hand one out is something you find out by standing next to
   * it. A picture of a map with its weapons in it is a better picture of that
   * map.
   *
   * The red skin over a piece outside the playable square goes as well. It is a
   * warning to whoever is building, drawn *as* the object rather than beside
   * it, and a headset would show neither the red nor the object.
   *
   * Everything is returned whether or not it is visible; both callers filter to
   * what is showing so that putting them back restores what they found.
   */
  _objectFurniture() {
    const out = [];
    for (const badge of this._badges.values()) out.push(badge.sprite);
    for (const skin of this._outside.values()) out.push(skin);
    return out;
  }

  captureMapImage(w = 1280, h = 720) {
    const canvas = document.createElement('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(w, h, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // The shot is the view. Whoever is about to publish has spent the last hour
    // moving this camera around and has already decided what the map looks like
    // from — a fixed plan view of it was a picture nobody chose, and one that
    // makes every map in the library look like every other one. Frame it, then
    // publish it.
    //
    // A clone rather than the camera itself: the thumbnail is 16:9 and the
    // viewport is whatever shape the window is, and reaching into the live
    // camera's projection would leave the editor looking through it.
    const camera = this.camera.clone();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);

    const hidden = this._editorFurniture();
    for (const o of hidden) o.visible = false;
    try {
      renderer.render(this.scene, camera);
    } finally {
      for (const o of hidden) o.visible = true;
    }

    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    ctx.drawImage(canvas, 0, 0, w, h);
    drawWordmark(ctx, w, h);

    return new Promise((resolve) => {
      out.toBlob((blob) => { renderer.dispose(); resolve(blob); }, 'image/jpeg', 0.9);
    });
  }

  // -- preview walkaround ----------------------------------------------------

  get previewing() {
    return !!this.preview;
  }

  togglePreview() {
    if (this.preview) this.exitPreview();
    else this.enterPreview();
  }

  /**
   * Stand up in the map at a player's eye height and walk about.
   *
   * The camera is taken off OrbitControls entirely for the duration rather than
   * being driven through it: OrbitControls exists to look *at* a point from
   * outside, and every part of it — the target, the polar clamp, the damping —
   * is the wrong shape for standing inside something and turning your head. It
   * is switched off, the camera is driven directly, and the whole of its state
   * is put back on the way out, so leaving the preview returns you to the exact
   * view you left rather than to an approximation of it.
   *
   * You start where the editor was looking, facing the way it faced. Dropping
   * the player at the origin instead would mean walking back to the part of the
   * map you were working on every single time.
   *
   * The editor's own furniture goes: the arena box, the walkable overlay, the
   * gizmo, the selection stroke, the spawner badges and the red skin over a
   * piece outside the playable square. None of it exists for the player, and a
   * preview that shows it is answering a question nobody asked.
   * `_objectFurniture` is the same list `captureMapImage` keeps out of a
   * published thumbnail, for the same reason.
   *
   * What stays is everything that stands in the world at its own size: the
   * weapon a crate would hand out and the bot a pad would put on the floor. A
   * walkaround is for finding out whether a doorway is a squeeze and whether a
   * crate is cover, and the gun a spawner produces is the same kind of
   * question — you cannot judge the clearance an RPG needs from a crate with
   * nothing on it.
   */
  enterPreview() {
    if (this.preview) return;
    if (this.placing) this._endPlacement(false);
    this.setNavPaint?.(null);

    const camera = this.camera;
    const restore = {
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone(),
      rotationOrder: camera.rotation.order,
      fov: camera.fov,
      target: this.orbit.target.clone(),
      centre: this.centreLines.visible,
      bounds: this.boundsGroup.visible,
      nav: this.navGroup.visible,
      ghosts: this.ghostGroup.visible,
      // Whatever of the per-object furniture is showing right now, so that
      // leaving puts back exactly what was found rather than switching the lot
      // on — a badge already hidden for some other reason stays hidden.
      furniture: this._objectFurniture().filter((o) => o.visible),
    };

    // Where the editor was looking, on the floor. The heading is the camera's
    // own, flattened — a view pitched down at the map becomes a level gaze
    // across it, which is what standing up in the same spot would give you.
    const heading = new THREE.Vector3();
    camera.getWorldDirection(heading);
    const yaw = Math.atan2(-heading.x, -heading.z);
    const feet = this.orbit.target.clone();

    // The grid stays. Everything else here is a drawing of the map rather than
    // a part of it, but a floor with nothing on it gives the eye nothing to
    // measure a step against — you walk and cannot tell you are walking. The
    // grid is the ground, and worth the small lie for that alone.
    this.centreLines.visible = false;
    this.boundsGroup.visible = false;
    this.navGroup.visible = false;
    this.ghostGroup.visible = false;
    this.gizmo.detach();
    this.outline.selectedObjects = [];
    for (const o of restore.furniture) o.visible = false;

    this.orbit.enabled = false;
    camera.rotation.order = 'YXZ';
    camera.fov = PREVIEW_FOV;
    camera.updateProjectionMatrix();

    this.preview = {
      restore,
      yaw,
      pitch: 0,
      held: new Set(),
      crouched: false,
      eye: EYE_STANDING,
      // Where the feet are. Height is kept apart from it because the eye rides
      // above on two springs of its own — the crouch and the bob — and mixing
      // the three into one number makes each of them impossible to reason about.
      at: new THREE.Vector3(feet.x, 0, feet.z),
      velocity: new THREE.Vector3(),
      bob: 0,
      // Free camera: where the eye is, all three axes, with nothing holding it
      // to the floor. Null while walking.
      fly: null,
      // Clean view (G): the grid and the rest of what no headset draws, gone too.
      clean: false,
      gridWas: this.grid.visible,
      listeners: [],
    };

    const on = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      this.preview.listeners.push(() => target.removeEventListener(type, fn, opts));
    };
    on(window, 'keydown', (e) => this._previewKey(e, true));
    on(window, 'keyup', (e) => this._previewKey(e, false));
    on(window, 'blur', () => this.preview?.held.clear());
    // `movementX` is filled in whether or not the pointer is locked, so looking
    // still works if the lock is refused — the pointer simply leaves the canvas
    // eventually, which is exactly the nuisance the lock is there to remove.
    on(this.canvas, 'mousemove', (e) => this._previewLook(e.movementX || 0, e.movementY || 0));
    // Clicking back into the view re-takes a lock the browser dropped, which it
    // does on its own after Escape and on tabbing away.
    on(this.canvas, 'mousedown', (e) => {
      // A browser that refuses the lock (a sandboxed frame, some headless
      // ones) still gets its clicks: they shoot instead of asking again.
      if (document.pointerLockElement !== this.canvas && !this._lockRefused) this._requestLock();
      else this.previewHook?.mouse?.(e, true);
    });
    on(window, 'mouseup', (e) => this.previewHook?.mouse?.(e, false));
    // Escape releases the lock before any key handler sees it, so the release
    // is what ends the preview. Only once it has actually been held, or the
    // lock being refused outright would close the preview on the spot.
    on(document, 'pointerlockchange', () => {
      if (document.pointerLockElement === this.canvas) this.preview.wasLocked = true;
      else if (this.preview?.wasLocked) this.exitPreview();
    });

    this.canvas.style.cursor = 'none';
    this._lockRefused = false;
    this._requestLock();
    this._lastFrame = 0;
    this._stepPreview(0);
    this.emit('preview', { on: true });
  }

  exitPreview() {
    const p = this.preview;
    if (!p) return;
    this.preview = null;
    for (const off of p.listeners) off();
    this.previewHook?.exit?.();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();

    this.camera.position.copy(p.restore.position);
    this.camera.quaternion.copy(p.restore.quaternion);
    this.camera.rotation.order = p.restore.rotationOrder;
    this.camera.fov = p.restore.fov;
    this.camera.updateProjectionMatrix();
    this.orbit.target.copy(p.restore.target);
    this.orbit.enabled = true;

    if (p.clean) {
      // `this.preview` is already gone, so these come back to what the
      // editor's own switches say rather than to what the clean view said.
      this.grid.visible = p.gridWas;
      for (const mesh of this.objects) this.applyVisibility(mesh);
      this._refreshVenueVisibility();
    }
    this.centreLines.visible = p.restore.centre;
    this.boundsGroup.visible = p.restore.bounds;
    this.navGroup.visible = p.restore.nav;
    this.ghostGroup.visible = p.restore.ghosts;
    for (const o of p.restore.furniture) o.visible = true;
    this._syncOutline();
    this.rebuildPivot();

    this.canvas.style.cursor = '';
    this.emit('preview', { on: false });
  }

  /** Ask for the pointer; a refusal is remembered rather than thrown. */
  _requestLock() {
    try {
      const p = this.canvas.requestPointerLock?.();
      p?.catch?.(() => { this._lockRefused = true; });
    } catch { this._lockRefused = true; }
  }

  /** The keys the walkaround answers to. Everything else is left alone. */
  _previewKey(e, down) {
    const p = this.preview;
    if (!p) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    // The play test takes the keys it uses (reload, weapon slots, throw) first.
    if (key !== 'Escape' && this.previewHook?.key?.(e, down, key)) return;
    if (key === 'Escape') {
      if (down) this.exitPreview();
      return;
    }
    if (key === 'c') {
      // On the press, not the release, and a toggle rather than a hold: you
      // crouch to look at something, and holding a key while you look at it is
      // a third hand nobody has.
      if (down && !e.repeat && !p.fly) p.crouched = !p.crouched;
      e.preventDefault();
      return;
    }
    // Four switches, all on the press: walk or fly, the hint on or off, the
    // clean view, and a picture of the view. The last three are what photo mode
    // is — the editor's panels are already gone, so the hint, the grid and the
    // editor's drawings of invisible things are all that is left to take away.
    if (key === 'f' || key === 'h' || key === 'g' || key === 'p') {
      e.preventDefault();
      if (!down || e.repeat) return;
      if (key === 'f') this.setPreviewFly(!p.fly);
      else if (key === 'g') this.setPreviewClean(!p.clean);
      else this.emit(key === 'h' ? 'preview-hint' : 'preview-photo', {});
      return;
    }
    const move = PREVIEW_KEYS[key];
    if (!move) return;
    e.preventDefault();
    if (down) p.held.add(move);
    else p.held.delete(move);
  }

  _previewLook(dx, dy) {
    const p = this.preview;
    if (!p) return;
    p.yaw -= dx * LOOK_PER_PIXEL;
    // Stopped just short of straight up and straight down. At the poles the
    // heading is undefined and the view rolls as it passes through, which reads
    // as the map turning over.
    p.pitch = THREE.MathUtils.clamp(p.pitch - dy * LOOK_PER_PIXEL, -PITCH_LIMIT, PITCH_LIMIT);
  }

  /**
   * One frame of walking.
   *
   * The keys ask for a speed rather than setting one, and the actual speed
   * chases it — the same exponential approach the whole file uses, so it is
   * frame-rate independent and has no overshoot. It is what stops a walk from
   * starting and stopping like a lift door: a tenth of a second of run-up, and
   * the same again of coasting when the key comes up.
   *
   * The bob rides on how fast you are actually going, which is what ties it to
   * the ease: it fades up as you get under way and fades out as you coast to a
   * stop, without either being written down anywhere. Its phase only advances
   * while you are moving, so a stop leaves the head wherever the last step put
   * it rather than snapping it level.
   */
  /**
   * Walk, or fly. Taking off starts from wherever the eye is, and landing puts
   * the feet under wherever the camera was and lets the eye settle back to
   * standing height on the same spring a crouch uses — so neither switch is a
   * jump cut.
   */
  setPreviewFly(on) {
    const p = this.preview;
    if (!p || !!p.fly === !!on) return;
    if (on) {
      p.fly = this.camera.position.clone();
      p.crouched = false;
    } else {
      p.at.set(p.fly.x, 0, p.fly.z);
      p.eye = Math.max(p.fly.y, EYE_CROUCHED);
      p.fly = null;
    }
    p.velocity.set(0, 0, 0);
    this.emit('preview-mode', { fly: !!p.fly });
  }

  /**
   * The clean view: what the walkaround keeps on purpose goes as well, so that
   * what is left is what a headset would draw. The floor grid, which stays
   * otherwise so that a step has something to be measured against; the
   * boundaries, which the game never draws at all; and the scale figure, which
   * is a ruler rather than anybody standing there. The line of keys goes too —
   * that half is app.js, on `preview-clean`.
   *
   * By rule rather than by flipping `visible` on each mesh, so nothing has to
   * remember what it found: `applyVisibility` asks, and leaving the preview
   * asks again with the preview gone. Nothing leaves the selection on the way —
   * the walkaround has the gizmo down already, and coming back to the editor
   * with a different selection than you left would be a surprise.
   */
  setPreviewClean(on) {
    const p = this.preview;
    if (!p || p.clean === !!on) return;
    p.clean = !!on;
    if (p.clean) p.gridWas = this.grid.visible;
    this.grid.visible = p.clean ? false : p.gridWas;
    for (const mesh of this.objects) this.applyVisibility(mesh);
    this._refreshVenueVisibility();
    this.emit('preview-clean', { clean: p.clean });
  }

  /** What the clean view takes away: what a headset would not draw at all. */
  _notInHeadset(def) {
    return isBoundary(def) || def?.editorOnly === true;
  }

  /** One frame of the free camera: along the gaze, pitch and all. */
  _stepFly(dt) {
    const p = this.preview;
    const h = p.held;
    const wish = new THREE.Vector3(
      (h.has('right') ? 1 : 0) - (h.has('left') ? 1 : 0),
      0,
      (h.has('back') ? 1 : 0) - (h.has('forward') ? 1 : 0),
    );
    wish.applyEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ'));
    wish.y += (h.has('up') ? 1 : 0) - (h.has('down') ? 1 : 0);
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(FLY_SPEED * (h.has('fast') ? FLY_FAST : 1));
    const chase = dt > 0 ? 1 - Math.exp(-dt / WALK_EASE) : 1;
    p.velocity.lerp(wish, chase);
    if (p.velocity.lengthSq() < 1e-8) p.velocity.set(0, 0, 0);
    p.fly.addScaledVector(p.velocity, dt);
    p.fly.y = Math.max(FLY_FLOOR, p.fly.y);
    this.camera.position.copy(p.fly);
    this.camera.rotation.set(p.pitch, p.yaw, 0);
  }

  /**
   * The view as a PNG, at `scale` times the size it is on screen, with none of
   * the page around it. Rendered again rather than read back off the canvas,
   * which is cleared as soon as it is composited; everything the walkaround
   * hides is already hidden, so what comes out is what you are looking at.
   */
  capturePhoto(scale = 2) {
    const { clientWidth: cw, clientHeight: ch } = this.canvas;
    const w = Math.max(1, Math.round(cw * scale));
    const h = Math.max(1, Math.round(ch * scale));
    const canvas = document.createElement('canvas');
    // With an alpha channel, as the editor's own renderer has, so the background
    // painted underneath below shows through where nothing was drawn.
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(w, h, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = this.renderer.toneMapping;
    renderer.toneMappingExposure = this.renderer.toneMappingExposure;
    renderer.outputColorSpace = this.renderer.outputColorSpace;
    const camera = this.camera.clone();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    // Outside the walkaround the editor's furniture is still up; a picture
    // taken from the editor gets the same treatment a published thumbnail does.
    const hidden = this.preview ? [] : this._editorFurniture();
    for (const o of hidden) o.visible = false;
    try {
      renderer.render(this.scene, camera);
    } finally {
      for (const o of hidden) o.visible = true;
    }
    // Under the render, or the sky comes out transparent and most viewers show
    // that as black. See paintStage.
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    paintStage(ctx, 0, 0, w, h);
    ctx.drawImage(canvas, 0, 0, w, h);
    renderer.dispose();
    return new Promise((resolve) => out.toBlob(resolve, 'image/png'));
  }

  // -- the pictures a shared prefab carries ------------------------------------
  // Every prefab in the library is shown the same way, so they can be compared
  // at a glance: the game's own models, on the stage's own background, from a
  // camera at the same height and angle, framed to the prefab's size and
  // nothing else. A still for the card, and a strip of frames going once round
  // it for the card to play while the pointer is over it. The still is the
  // strip's first frame, so the turn starts from the picture you were looking
  // at. Rendered here, at the moment of sharing, from the prefab itself rather
  // than from the view — whatever the person was looking at has no say in it.

  /**
   * `{ thumb, spin }` as data URLs (WebP where the browser can write it, PNG
   * where it cannot) for a prefab document in the editor's own format.
   */
  async renderPrefabImages(doc, { thumb = 384, frame = 192, frames = 24 } = {}) {
    const inner = new THREE.Group();
    const meshes = await Promise.all(doc.objects.map(async (o) => {
      const def = defFor({ type: o.type, props: o.props });
      // The game's art whenever it is there, whatever the Stand-ins switch says:
      // the picture is for everybody, and everybody gets the same one.
      const model = def.model ? await this._modelFor(def).catch(() => null) : null;
      const m = model
        ? new THREE.Mesh(model.geometry, model.materials)
        : new THREE.Mesh(geometryFor(def), this.materialFor(def));
      m.position.fromArray(o.p);
      m.quaternion.fromArray(o.q);
      m.scale.fromArray(o.s);
      return m;
    }));
    for (const m of meshes) inner.add(m);
    const box = new THREE.Box3().setFromObject(inner);
    if (box.isEmpty()) throw new Error('that prefab has nothing to draw');
    const centre = box.getCenter(new THREE.Vector3());
    const radius = Math.max(0.25, box.getSize(new THREE.Vector3()).length() / 2);
    inner.position.sub(centre);
    const turntable = new THREE.Group();
    turntable.add(inner);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0x9fc4e0, 0x1a2028, 2.0));
    const key = new THREE.DirectionalLight(0xfff2df, 2.4);
    key.position.set(6, 12, 5);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x7fa8c9, 0.7);
    fill.position.set(-7, 5, -6);
    scene.add(fill);
    scene.add(turntable);

    const FOV = 30, ELEVATION = THREE.MathUtils.degToRad(28), START = THREE.MathUtils.degToRad(-35);
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 1000);
    const distance = (radius / Math.sin(THREE.MathUtils.degToRad(FOV / 2))) * 1.06;
    camera.position.set(0, Math.sin(ELEVATION) * distance, Math.cos(ELEVATION) * distance);
    camera.lookAt(0, 0, 0);

    const canvas = document.createElement('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.toneMapping = this.renderer.toneMapping;
    renderer.toneMappingExposure = this.renderer.toneMappingExposure;
    renderer.outputColorSpace = this.renderer.outputColorSpace;
    const shot = (size, angle) => {
      renderer.setSize(size, size, false);
      turntable.rotation.y = angle;
      renderer.render(scene, camera);
      return canvas;
    };
    const encode = (c, quality) => {
      const webp = c.toDataURL('image/webp', quality);
      return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png');
    };
    try {
      const still = document.createElement('canvas');
      still.width = still.height = thumb;
      const sctx = still.getContext('2d');
      paintStage(sctx, 0, 0, thumb, thumb);
      sctx.drawImage(shot(thumb, START), 0, 0, thumb, thumb);

      const strip = document.createElement('canvas');
      strip.width = frame * frames;
      strip.height = frame;
      const tctx = strip.getContext('2d');
      for (let i = 0; i < frames; i++) {
        paintStage(tctx, i * frame, 0, frame, frame);
        tctx.drawImage(shot(frame, START + (i / frames) * Math.PI * 2), i * frame, 0, frame, frame);
      }
      return { thumb: encode(still, 0.88), spin: encode(strip, 0.8) };
    } finally {
      renderer.dispose();
    }
  }

  _stepPreview(dt) {
    const p = this.preview;
    if (p.fly) return void this._stepFly(dt);
    const forward = (p.held.has('back') ? 1 : 0) - (p.held.has('forward') ? 1 : 0);
    const strafe = (p.held.has('right') ? 1 : 0) - (p.held.has('left') ? 1 : 0);

    const wish = new THREE.Vector3(strafe, 0, forward);
    if (wish.lengthSq() > 0) wish.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
    wish.multiplyScalar(WALK_SPEED);

    const chase = (ease) => (dt > 0 ? 1 - Math.exp(-dt / ease) : 1);
    p.velocity.lerp(wish, chase(WALK_EASE));
    if (p.velocity.lengthSq() < 1e-8) p.velocity.set(0, 0, 0);
    p.at.addScaledVector(p.velocity, dt);

    const wanted = p.crouched ? EYE_CROUCHED : EYE_STANDING;
    p.eye += (wanted - p.eye) * chase(CROUCH_EASE);

    const pace = p.velocity.length() / WALK_SPEED;
    p.bob += dt * BOB_STEPS * 2 * Math.PI * pace;
    const bob = Math.sin(p.bob) * BOB_HEIGHT * pace;

    this.camera.position.set(p.at.x, p.eye + bob, p.at.z);
    this.camera.rotation.set(p.pitch, p.yaw, 0);
  }

  // -- spawner badge ---------------------------------------------------------
  // A spawner's whole configuration is one or two props, and a pad looks the
  // same whatever it holds, so the set is drawn above it. Kept as a scene-level
  // sprite rather than a child of the mesh: a child inherits the object's
  // scale, and a spawner stretched to 3 m would stretch its label with it.

  /**
   * What one object's badge should say, or null when it wants none.
   *
   * `value` is the whole content collapsed to a string, so the repaint check is
   * one comparison however many props feed it.
   */
  _badgeContent(mesh) {
    const def = mesh.userData.def;
    const props = mesh.userData.props || {};
    // A domination zone is a ring painted on the floor, which says nothing
    // about which of the three it is; the letter is the whole identity.
    if (def?.badge) return { value: def.badge, letter: def.badge, colour: def.color };
    if (props.specificWeapon !== undefined) {
      return {
        value: `w:${props.specificWeapon}`,
        items: parseWeapons(props.specificWeapon),
        icons: WEAPON_ICONS,
        any: props.specificWeapon === WEAPON_ANY,
      };
    }
    if (props.enemyTypes !== undefined) {
      // Behaviour is the other half of what a spawner is set to, and unlike the
      // enemy list it has no icon anywhere in the assets, so it goes in as
      // text.
      return {
        value: `e:${props.enemyTypes}|${props.behaviour ?? ''}`,
        items: parseEnemyTypes(props.enemyTypes),
        icons: ENEMY_ICONS,
        any: props.enemyTypes === ENEMY_ANY,
        note: props.behaviour,
      };
    }
    return null;
  }

  /** Build or refresh the badge for one object, and drop it if it has none. */
  _refreshBadge(mesh) {
    const content = this._badgeContent(mesh);
    if (!content) {
      this._dropBadge(mesh);
      return;
    }

    let badge = this._badges.get(mesh);
    if (!badge) {
      const texture = new THREE.CanvasTexture(document.createElement('canvas'));
      texture.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texture, transparent: true, depthTest: false, sizeAttenuation: true,
      }));
      sprite.renderOrder = 10;
      this.scene.add(sprite);
      badge = { sprite, texture, value: null };
      this._badges.set(mesh, badge);
    }
    if (badge.value === content.value) return;
    badge.value = content.value;
    if (content.letter) this._drawLetterBadge(badge, content.letter, content.colour);
    else this._drawBadge(badge, content);
  }

  /** Paint a single big letter, for the domination zones. */
  _drawLetterBadge(badge, letter, colour) {
    const canvas = badge.texture.image;
    if (canvas.width !== 128 || canvas.height !== 128) {
      canvas.width = canvas.height = 128;
      badge.texture.dispose();
      badge.texture = new THREE.CanvasTexture(canvas);
      badge.texture.colorSpace = THREE.SRGBColorSpace;
      badge.sprite.material.map = badge.texture;
      badge.sprite.material.needsUpdate = true;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = 'rgba(10,15,20,0.78)';
    ctx.strokeStyle = colour ?? '#E8C547';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(2, 2, 124, 124, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = colour ?? '#E8C547';
    ctx.font = '700 82px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, 64, 70);
    badge.texture.needsUpdate = true;
    badge.sprite.scale.set(0.3, 0.3, 1);
  }

  /** Paint the icon strip. Icons decode late, so it repaints as they arrive. */
  _drawBadge(badge, { items, icons, any, note }) {
    const CELL = 64, PAD = 6;
    const shown = items.slice(0, 6);
    const cols = Math.max(1, shown.length);
    const canvas = badge.texture.image;
    // Thirteen enemy types do not fit in one row, so what the strip leaves out
    // is said in the footer alongside the behaviour: "+2 · Aggresive". A
    // spawner set to everything says so instead of counting — "ANY" already
    // means the six icons are a sample.
    const spare = !any && items.length > shown.length ? `+${items.length - shown.length}` : null;
    const footer = [any ? 'ANY' : spare, note].filter(Boolean).join(' · ');
    const width = cols * CELL + PAD * 2;
    const height = CELL + PAD * 2 + (footer ? 20 : 0);

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      // Resizing a canvas behind a live texture leaves the old bitmap on the
      // GPU, so the sprite would wear the previous weapon set stretched to the
      // new shape. Hand the material a fresh texture instead.
      badge.texture.dispose();
      badge.texture = new THREE.CanvasTexture(canvas);
      badge.texture.colorSpace = THREE.SRGBColorSpace;
      badge.sprite.material.map = badge.texture;
      badge.sprite.material.needsUpdate = true;
    }

    const paint = () => {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'rgba(10,15,20,0.78)';
      ctx.strokeStyle = 'rgba(232,197,71,0.55)';
      ctx.lineWidth = 2;
      const r = 8;
      ctx.beginPath();
      ctx.roundRect(1, 1, canvas.width - 2, canvas.height - 2, r);
      ctx.fill();
      ctx.stroke();
      shown.forEach((w, i) => {
        const img = badge.images?.[w];
        if (img?.complete && img.naturalWidth) {
          ctx.drawImage(img, PAD + i * CELL, PAD, CELL, CELL);
        }
      });
      if (footer) {
        ctx.fillStyle = '#E8C547';
        ctx.font = '600 15px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(footer, canvas.width / 2, canvas.height - 7);
      }
      badge.texture.needsUpdate = true;
      this.invalidate(false);
      // Height fixed, width follows the icon count, so one weapon reads as a
      // small tag rather than a banner.
      const H = 0.22;
      badge.sprite.scale.set(H * (canvas.width / canvas.height), H, 1);
    };

    badge.images = {};
    for (const w of shown) {
      const url = iconUrl({ icon: icons?.[w] });
      if (!url) continue;
      const img = new Image();
      img.onload = paint;
      img.src = url;
      badge.images[w] = img;
    }
    paint();
  }

  _dropBadge(mesh) {
    const badge = this._badges.get(mesh);
    if (!badge) return;
    this.scene.remove(badge.sprite);
    badge.sprite.material.map?.dispose();
    badge.sprite.material.dispose();
    this._badges.delete(mesh);
  }

  /** Float each badge just above its object, in world space. */
  _placeBadges() {
    if (!this._badges.size) return;
    const box = new THREE.Box3();
    for (const [mesh, badge] of this._badges) {
      expandByMapExtent(box.makeEmpty(), mesh);
      if (box.isEmpty()) continue;
      badge.sprite.position.set(
        (box.min.x + box.max.x) / 2,
        box.max.y + 0.28,
        (box.min.z + box.max.z) / 2,
      );
    }
  }

  _frame() {
    const now = performance.now() / 1000;
    // Clamped, because a tab left in the background hands back a delta measured
    // in minutes on the first frame after it wakes, and a walk of that length
    // would put the player outside the map.
    const dt = Math.min(0.1, this._lastFrame ? now - this._lastFrame : 0);
    this._lastFrame = now;

    let draw = false;
    if (this.preview) {
      this._stepPreview(dt);
      // The play test rides on the walkaround: guns, bots and the referee step here.
      this.previewHook?.step?.(dt);
      draw = true;
    } else {
      // True while the camera is still moving, the ease after an orbit included.
      if (this.orbit.update()) draw = true;
      // Covered by the studio's bench: nothing here can be seen.
      if (this.suspended) return;
    }
    if (this._wantFrame || this.placing || now < this._hotUntil) draw = true;
    // The heartbeat: once a second for a few seconds after anything happened,
    // for whatever arrived without saying so.
    if (!draw && now - this._lastActive < VP_TAIL && now - this._lastDraw >= 1) draw = true;
    if (!draw) return;
    this._wantFrame = false;

    if (!this.preview) {
      this.gizmo.update();
      this._placeBadges();
    }
    this._holdFixedParts();
    // The damage boxes' clock. One number per colour, whatever the map holds.
    for (const m of this._fieldMaterials.values()) m.uniforms.uTime.value = now;
    // Shadows again only when the world changed. In the preview and the play
    // test, where the walls stand still and only people move, at most twice a
    // second -- enough for a crate that breaks.
    if (this._shadowsStale && (!this.preview || now - this._lastShadow >= 0.5)) {
      this.renderer.shadowMap.needsUpdate = true;
      this._shadowsStale = false;
      this._lastShadow = now;
    }
    this.composer.render();
    this._lastDraw = now;
  }
}
