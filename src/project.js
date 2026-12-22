// ---------------------------------------------------------------------------
// project.js — one design, many venues
// ---------------------------------------------------------------------------
// A map built for a location-based venue is played in more than one room, and
// the rooms are not the same room. Hall 1 and hall 2 have different walls,
// different guardian boundaries and different spatial anchors, so the game
// needs a separate file for each — and the way that is done today is to save
// the map, drag the whole thing into place for a hall, save it again under
// another name, and repeat until there are ten of them. After which changing
// one crate means doing it ten times, or doing it once and re-positioning the
// other nine from scratch.
//
// The way out is to stop moving the map. A project is **one design plus a
// placement per venue**, and the ten files are generated rather than kept:
//
//   project = {
//     primary,          the design, and the one map that exports as itself
//     layers: [ ... ],  one per venue
//     maps: [ ... ],    only when it holds more than one design (see below)
//   }
//
//   layer = {
//     id,               editor-side, stable for the life of the project
//     name,             the exported map's name, and so half its file name
//     guid,             minted once when the template arrived, and kept
//     template,         the venue map: walls for reference, spatial data for real
//     offset, yaw,      where the design sits in this hall
//     placed,           whether anyone has aligned it yet
//     detached: [],     ids of primary objects this layer has stopped inheriting
//     objects: [],      this layer's own — the forks of those, and anything added
//   }
//
// Nothing here copies the design. A layer holds a *transform*, so an object
// added to the primary appears in all ten because there was never a second
// copy of it to update. That is the whole feature, and every other rule below
// exists to keep it true.
//
// **Detaching is a fork, not an override, and a copy rather than a move.** Take
// an object out of the group in one hall and the design keeps its own: a copy
// of it goes into `layer.objects`, the original's id goes into `detached` so
// this one hall stops inheriting it, and from then on the copy is edited,
// resized and deleted on its own. Deleting the original from the primary leaves
// the copy standing.
//
// A copy and not a move, because the design is written from the design objects
// the editor is holding — move one into a venue and it would be gone from the
// map, and from every other venue with it. The original stays exactly where it
// was and is simply not drawn while the venue that replaced it is open.
//
// A fork and not an override, because a half-inherited object would need a
// merge rule for every field, and the venue that needed a pillar worked around
// does not want one. It is also the one place drift can get back in, which is
// why it takes a deliberate act to start it.
//
// What a fork does keep is the *frame*. Its position is stored in the design's
// coordinates like everything else, and the hall's placement is applied to it
// on the way out — so nudging an alignment moves the whole of what that hall
// plays rather than sliding the design out from under the pieces put where
// they are to work around a pillar. Shared frame, separate objects.
//
// **What comes from where.** The design's half is the primary's: objects,
// rules, author, and the arena box. The room's half is the template's: the
// nav cloud, the anchors, and `hasArUcoAnchor`, which belongs with them. The
// name and the guid are the layer's own.
//
// `mapBoundsSize` is inherited from the primary and not recomputed. The box is
// always centred on the world origin and the format has no offset to give it
// instead, so an aligned map standing off to one side of a hall would need an
// enormous one to be contained — and the game does not ask for that. Both
// headset-made maps in `test/fixtures/maps` already carry objects outside the
// arena their own file claims, and both play.
//
// Everything in this module works in **Unity values**, exactly as they sit in
// the file. No three.js, no viewport: the fan-out is arithmetic on numbers the
// game wrote, and it is tested as such.
// ---------------------------------------------------------------------------

import { DEG, wrap360 } from './unity.js';
import { parseMap, serializeMap, isGuidN, newGuid, NAV_SPACING } from './format.js';
import { zipRead, zipWrite } from './zip.js';
import { BOUNDARY_TYPES } from './packs.js';

export const PROJECT_FORMAT = 'opsforge.project';
export const PROJECT_VERSION = 2;
export const PROJECT_EXT = 'opsproject';

/** Project name -> file name. Same shape as `mapFileName`, different extension. */
export function projectFileName(name) {
  const safe = String(name || 'Project').replace(/[\\/:*?"<>|]/g, '').trim() || 'Project';
  return `${safe}.${PROJECT_EXT}`;
}

// -- Naming the files a venue writes ----------------------------------------
// The name is the map name the game lists *and* the first half of the file
// name, so it is the only thing telling twenty otherwise identical maps apart
// on a headset. Both of these are shared by the import dialog, which suggests
// the names, and the export dialog, which is the last chance to change them.

/**
 * The name suggested for a venue's map: the design, then the hall in brackets.
 *
 * Matches the convention these files were already being named by hand --
 * `ARENA-01_[VEN1_HALL1]` -- so a template called `VEN1_HALL1` in the headset
 * comes back with its map already named. It is a suggestion and nothing more:
 * anything typed over it is kept.
 */
export function venueMapName(designName, templateName) {
  return `${designName}_[${templateName}]`;
}

/**
 * The first name in `names` that some earlier one already used, or null.
 *
 * Nothing is lost to a repeat -- the guid is in the file name, so two maps of
 * one name are still two files. What is lost is the ability to tell them apart,
 * and the name is the only thing that ever could: on a headset, in a venue,
 * picking ARENA-01 out of a list of ARENA-01 is the whole job. Refused rather
 * than warned about, because it is always a slip.
 */
export function duplicateName(names) {
  const seen = new Set();
  for (const n of names) {
    if (seen.has(n)) return n;
    seen.add(n);
  }
  return null;
}

// -- Object identity --------------------------------------------------------
// A layer names the primary objects it has stopped inheriting, and it has to
// still mean the same objects tomorrow. Position in `mapObjects` will not do:
// the checkpoint sidecar gets away with indices because it snapshots the whole
// map in one go, but a project outlives the editing that reorders it, and
// deleting one object would silently re-point every detachment after it.
//
// So the project stamps an id on each object and carries it. It is editor-side
// only — `serializeMap` builds an object out of `$type`, `props`, `type` and
// the three vectors, so a field beside those never reaches the file, and
// `docs/FORMAT.md` is explicit that a builder must not write keys the game
// never wrote.
//
// One namespace, shared with the ids the viewport puts on meshes, so an object
// keeps the same id whether it arrived from a file or was placed by hand.
// `identifyObjects` adopts before it mints — every id already in the set is
// taken out of circulation first — which is what makes it safe to run over a
// project that came back off disk carrying ids of its own. A load then seeds
// the viewport's counter from `nextObjectId()`, and neither side can hand out
// a number the other is already using.

let objectSeq = 1;
let layerSeq = 1;

/** The next id that will be minted. A load seeds the viewport's counter with it. */
export function nextObjectId() {
  return objectSeq;
}

/** Adopt the ids already in `objects`, then stamp the ones without. */
export function identifyObjects(objects) {
  for (const o of objects) {
    if (Number.isInteger(o.id) && o.id >= objectSeq) objectSeq = o.id + 1;
  }
  for (const o of objects) {
    if (!Number.isInteger(o.id)) o.id = objectSeq++;
  }
  return objects;
}

// -- The model --------------------------------------------------------------

export function newProject(primary, layers = []) {
  identifyObjects(primary.mapObjects || []);
  return { primary, layers, templateWalls: true };
}

export function newLayer({ name, guid, template }) {
  return {
    id: `l${layerSeq++}`,
    name,
    guid,
    template,
    offset: { x: 0, y: 0, z: 0 },
    yaw: 0,
    // Nothing has been aligned yet, which is what draws the design ghosted the
    // first time a layer is opened.
    placed: false,
    detached: [],
    objects: [],
  };
}

/**
 * Move a set of venues onto a different design, in place.
 *
 * The design under a project is replaceable, and the venues are not thrown away
 * with it. Everything a layer knows that is a fact about a *room* survives
 * untouched: the template, the alignment, and above all the guid — the identity
 * that venue's file already has on every headset it has been copied to. Getting
 * a new design into the same halls by re-importing from raw templates would
 * mint twenty fresh identities instead, and leave the old twenty files sitting
 * beside the new ones with nothing to tell them apart. That is the whole reason
 * this exists rather than the caller starting again.
 *
 * Two things do not survive, and both for one reason: they name things in a map
 * that is leaving.
 *
 * `detached` is the list of the design's object ids a venue has stopped
 * inheriting, and the objects it points at are going. Left alone it would go on
 * suppressing whichever objects of the *new* map happened to be handed those
 * numbers — a hall quietly missing pieces, for a reason nobody would ever find.
 * So every venue starts inheriting the new design whole.
 *
 * A name is re-suggested only where it is still the suggestion. A venue called
 * `ARENA-01_[VEN1_HALL1]` under a map now called ARENA-02 is a file named after
 * a map that is not in it; a venue somebody typed a name into is that person's
 * decision, and no rule here is worth overwriting it.
 *
 * A venue's own objects stay. They were forked and placed in that hall for
 * reasons that were about that hall — a pillar worked around, a doorway kept
 * clear — and none of those reasons left with the design. They are stored in
 * the design's frame and placed by the layer's own transform, so they land
 * exactly where they landed before.
 */
export function rebaseLayers(layers, fromName, toName) {
  for (const l of layers) {
    if (l.name === venueMapName(fromName, l.template?.name)) {
      l.name = venueMapName(toName, l.template?.name);
    }
    l.detached = [];
  }
  return layers;
}

// -- The rigid transform ----------------------------------------------------

/**
 * Move one object out of the design's space and into a hall's.
 *
 * Rotate about the origin by `yaw`, then translate by `offset` — which is a
 * complete description of any yaw-and-shift however the alignment was actually
 * dragged, because whatever pivot the pointer used is absorbed into `offset`.
 *
 * Unity turns about Y with
 *
 *   x' =  x cos + z sin
 *   z' = -x sin + z cos
 *
 * and the object's own rotation needs nothing more than an addition on Y. That
 * is not an approximation. Unity composes euler angles as Ry*Rx*Rz (see the
 * note at the top of `unity.js`), and a world-side yaw multiplies on the left,
 * so Ry(t)*Ry(y)*Rx*Rz is Ry(t+y)*Rx*Rz exactly. Pitch and roll come through
 * untouched, which is what keeps a sign angled down at a player angled down at
 * a player in every hall.
 *
 * Only yaw, never pitch or roll: a hall can be turned relative to another, and
 * a hall cannot be tilted. `navCloud` has never carried a tilted floor mask.
 *
 * An identity transform hands the object straight back. That keeps `raw` and
 * `dirty` as they were, so an untouched object in an unaligned layer still
 * re-exports byte for byte instead of being rebuilt from its own numbers.
 */
export function alignMapObject(mo, offset, yaw) {
  const t = wrap360(yaw);
  if (t === 0 && !offset.x && !offset.y && !offset.z) return mo;

  const rad = t * DEG;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const { x, y, z } = mo.position;
  return {
    ...mo,
    position: {
      x: x * cos + z * sin + offset.x,
      y: y + offset.y,
      z: -x * sin + z * cos + offset.z,
    },
    rotation: { ...mo.rotation, y: wrap360(mo.rotation.y + t) },
    // It has moved, so the bytes it arrived as no longer describe it.
    raw: null,
    dirty: true,
  };
}

// -- The fan-out ------------------------------------------------------------

/** A wall, wherever it came from. Boundary objects are the game's own walls. */
export const isBoundaryObject = (o) => BOUNDARY_TYPES.includes(o.type);

/**
 * What one layer's file holds: the design it still inherits, its own, and the
 * walls of the room it is being played in.
 *
 * The first two are placed by the same transform, because both are stored in
 * the design's frame and the placement is the hall's answer to where that
 * frame sits. So nudging an alignment moves the whole of what will be played
 * in that hall, forks and additions included, rather than sliding the design
 * out from under the pieces that were put where they are to work around a
 * pillar. It is the frame they share, not an inheritance: a layer's own object
 * is its own, and no other hall has ever heard of it.
 *
 * The walls are the exception, and they are not transformed. A template's
 * boundary objects were traced round the room they describe, in that room's
 * own coordinates -- which are the coordinates this file is written in, since
 * its play space and its anchors come from that template too. Moving them
 * would move the room away from itself.
 *
 * They are the one thing a template contributes to a file. Everything else in
 * one is reference: it is there to align against and it stays in the editor.
 * The walls have to travel, because without them the game has nothing solid
 * where the room has something solid.
 *
 * **And they are the only walls in it.** A venue's walls are that room's walls,
 * so any the design carries are dropped on the way into one rather than left to
 * stand alongside. A design is not expected to have them at all, but a stray
 * one would be a wall from somewhere else standing in this room, and there is
 * no reading of that which is right. The map's own file keeps whatever it has;
 * this is only what a venue plays.
 *
 * A wall put into a venue by hand is that venue's and stays -- it is in
 * `layer.objects`, which is the record of what somebody meant to do in this
 * hall and nowhere else.
 *
 * **Unless the person says leave the template's walls out** (`templateWalls`
 * false, the export dialog's tick, kept in the project). A template's walls
 * often stand just behind the design's own barriers, and the game draws a
 * boundary as a faint see-through wall, so a hall can show see-through
 * patches where the barrier in front should hide everything. The walls a
 * venue needs while it is being aligned are then not written to its file.
 * Walls put into one venue by hand are that person's own and still go.
 */
export function layerMapObjects(project, layer) {
  const gone = new Set(layer.detached || []);
  const place = (o) => alignMapObject(o, layer.offset, layer.yaw);
  return [
    ...(project.primary.mapObjects || [])
      .filter((o) => !gone.has(o.id) && !isBoundaryObject(o))
      .map(place),
    ...(layer.objects || []).map(place),
    ...(project.templateWalls === false ? [] : (layer.template?.mapObjects || []).filter(isBoundaryObject)),
  ];
}

/** How many of a layer's template walls the export leaves out. */
export function droppedTemplateWalls(project, layer) {
  if (project.templateWalls !== false) return 0;
  return (layer.template?.mapObjects || []).filter(isBoundaryObject).length;
}

/** One layer as a map the game would read. */
export function buildVariant(project, layer) {
  const p = project.primary;
  const t = layer.template;
  return {
    guid: layer.guid,
    version: p.version,
    name: layer.name,
    author: p.author,
    source: p.source,
    createdTime: p.createdTime,
    editedTime: p.editedTime,
    playedTime: p.playedTime,
    mapBoundsSize: { ...p.mapBoundsSize },
    ruleSets: p.ruleSets,
    // The room's half.
    anchors: t.anchors,
    mapObjects: layerMapObjects(project, layer),
    navCloud: t.navCloud,
    hasArUcoAnchor: t.hasArUcoAnchor,
    // Top-level keys a newer build added (1.7's hasMarkerSetAnchor), which
    // describe the template's anchors and so come with them.
    extraTopLevel: t.extraTopLevel,
  };
}

/**
 * Every file an export writes: the primary as itself, then one per layer.
 *
 * The primary comes first and comes through untouched — it is the map that was
 * edited, and it is nobody's variant. A project with no layers is therefore
 * exactly today's single map export, which is the shape the whole feature is
 * built on: with the venue switch off, the editor is running this same path
 * with an empty list.
 */
export function projectVariants(project) {
  return [project.primary, ...project.layers.map((l) => buildVariant(project, l))];
}

// -- More than one map -----------------------------------------------------
// The other way round from everything above: one hall, and a shelf of maps to
// play in it. A venue operator preparing ten arenas for the room they have
// does not want ten projects, each holding the same template; they want the
// template once and the ten maps beside it, each lined up on its walls.
//
// So a project can hold several designs. One is on screen -- it is `primary`
// and `layers`, exactly as a one-map project has always been, and nothing
// above this line knows there are others. The rest are *parked*:
//
//   project.maps = [ parked, null, parked, ... ]   in the order the list shows
//   project.current                                where the null is: the one on screen
//
//   parked = {
//     mapText,          the map as the game's own bytes, the way a project file keeps it
//     ids, editor,      what the text cannot hold: object ids and grouping/locks/hidden
//     layers,           its own placement in each venue, with its own names and guids
//     name, guid,       for the list, and the name wins over the text's if renamed
//     objects,          how many, for the list
//   }
//
// Every design has its own layers, because a placement is a fact about one map
// in one room -- ten maps in one hall are ten alignments and ten files with ten
// identities. What they share is the template: the same parsed object stands
// behind the same venue in every map, which is also how "this venue in every
// map" is recognised. Templates are only ever read, never edited, so sharing
// one is safe.

/** How many maps the project holds. */
export function designCount(project) {
  return project?.maps?.length || 1;
}

/** Every map in order, the one on screen included. */
export function projectDesigns(project) {
  const maps = project.maps?.length ? project.maps : [null];
  return maps.map((d, index) => (d
    ? { index, active: false, name: d.name, guid: d.guid, layers: d.layers || [], parked: d }
    : {
      index, active: true, name: project.primary.name, guid: project.primary.guid,
      layers: project.layers,
    }));
}

/**
 * A parked map as a map again: its own bytes, its ids put back, and the name
 * the project calls it by, which can have been changed on the export screen
 * while it was parked.
 */
export function unparkMap(d) {
  const m = parseMap(d.mapText);
  (d.ids || []).forEach((id, i) => {
    if (Number.isInteger(id) && m.mapObjects[i]) m.mapObjects[i].id = id;
  });
  if (typeof d.name === 'string' && d.name && d.name !== m.name) m.name = d.name;
  return m;
}

/** Put a map aside: the record a list entry is, built from the map as it stands. */
export function parkDesign({ map, mapText, editor = null, layers = [] }) {
  return {
    mapText,
    ids: (map.mapObjects || []).map((o) => (Number.isInteger(o.id) ? o.id : null)),
    editor,
    layers,
    name: map.name,
    guid: map.guid,
    objects: (map.mapObjects || []).length,
  };
}

/**
 * The hall's own name inside a venue's map name, or the template's name.
 *
 * Venue maps are named `<map>_[<hall>]`, so the hall a person typed when the
 * venue first came in can be read back off any map's venue -- which is what a
 * map added later is named with, rather than the template's raw name.
 */
export function hallName(layer, designName) {
  const pre = `${designName}_[`;
  const n = layer?.name || '';
  if (n.startsWith(pre) && n.endsWith(']') && n.length > pre.length + 1) return n.slice(pre.length, -1);
  return layer?.template?.name || 'Venue';
}

/**
 * Add maps to a project, each placed in every venue the map on screen is in.
 *
 * Each gets a layer per venue: the same template, a guid minted here and kept,
 * a name built from the new map and the hall's own name, and no placement yet
 * -- a design that has never been lined up in a room is drawn ghosted there
 * until it is. Returns the parked records, in the order given.
 */
export function addDesigns(project, designs) {
  if (!project.maps?.length) {
    project.maps = [null];
    project.current = 0;
  }
  const halls = project.layers.map((l) => ({ template: l.template, hall: hallName(l, project.primary.name) }));
  const added = [];
  for (const { map, mapText } of designs) {
    const rec = parkDesign({ map, mapText });
    // Nothing names these objects yet -- no venue has detached any -- so the
    // ids the map is parked with are left for the viewport to mint when the
    // map is first opened.
    rec.ids = [];
    rec.layers = halls.map(({ template, hall }) => newLayer({
      name: venueMapName(map.name, hall), guid: newGuid(), template,
    }));
    project.maps.push(rec);
    added.push(rec);
  }
  return added;
}

/**
 * Every file an export could write, map by map: each map as itself, then each
 * of its venues. `own` marks the map-as-itself entries, which an export writes
 * only when asked (`ownFiles`) -- or always, for a map that is in no venue,
 * since it has nothing else to be.
 *
 * Parked maps are parsed here, so this is for an export or its dialog, not for
 * anything that runs on every edit; `exportFileCount` is the cheap answer.
 */
export function projectFiles(project) {
  const out = [];
  for (const d of projectDesigns(project)) {
    const primary = d.active ? project.primary : unparkMap(d.parked);
    const one = { primary, layers: d.layers, templateWalls: project.templateWalls };
    out.push({ design: d, layer: null, map: primary, own: true });
    for (const l of d.layers) out.push({ design: d, layer: l, map: buildVariant(one, l), own: false });
  }
  return out;
}

/** Whether an export writes this entry of `projectFiles`. */
export function writesFile(project, f) {
  return !f.own || project.ownFiles !== false || !f.design.layers.length;
}

/** What an export writes, as maps. One map with no venues is exactly `[primary]`. */
export function exportedFiles(project) {
  return projectFiles(project).filter((f) => writesFile(project, f)).map((f) => f.map);
}

/** How many files an export writes, without building any of them. */
export function exportFileCount(project) {
  let n = 0;
  for (const d of projectDesigns(project)) {
    n += d.layers.length;
    if (project.ownFiles !== false || !d.layers.length) n += 1;
  }
  return n;
}

/** Every venue layer in the project, across every map. */
export function allLayers(project) {
  return projectDesigns(project).flatMap((d) => d.layers);
}

// -- Does it fit in the room ------------------------------------------------
// The one thing about a venue that cannot be seen from the editor and cannot
// be fixed on site: whether the design, stood where this hall stands it,
// actually lands inside that hall's play space.
//
// The play space is the guardian boundary somebody walked in the headset, and
// it is the real constraint — an object outside it is an object a player
// cannot reach. The arena box is not the test: it is authored, it is centred
// on the origin, and both headset-made maps in the fixtures already carry
// objects outside their own. The mask is measured.
//
// Tested at the object's origin rather than over its footprint. Props sit on
// their base and primitives on their centre, so the origin is the piece's own
// spot on the floor either way, and a crate half over the line is a judgement
// nobody wants an editor making for them.

/** Whether a point in map values falls on a painted cell of this play space. */
export function navCloudCovers(navCloud, mask, point) {
  const div = navCloud?.divisions;
  if (!mask?.length || !div?.x || !div?.y) return true; // nothing to measure against

  // Per axis from size and divisions, the way `setNavCloud` derives it, so a
  // grid recorded at another scale is read at that scale.
  const sx = div.x > 1 ? navCloud.size.x / (div.x - 1) : NAV_SPACING;
  const sz = div.y > 1 ? navCloud.size.y / (div.y - 1) : NAV_SPACING;

  // Into the grid's own frame. It carries a position and a yaw of its own --
  // a map realigned in a headset is exactly what writes them -- so the point
  // is brought back by the opposite turn and the opposite shift.
  const at = navCloud.position || { x: 0, y: 0, z: 0 };
  const dx = point.x - (at.x || 0);
  const dz = point.z - (at.z || 0);
  const t = -wrap360(navCloud.rotation?.y || 0) * DEG;
  const cos = Math.cos(t), sin = Math.sin(t);
  const lx = dx * cos + dz * sin;
  const lz = -dx * sin + dz * cos;

  const col = Math.round(lx / sx + (div.x - 1) / 2);
  const row = Math.round(lz / sz + (div.y - 1) / 2);
  if (col < 0 || col >= div.x || row < 0 || row >= div.y) return false;
  // `row * width + col`, col along X and row along Z. See docs/FORMAT.md.
  return mask[row * div.x + col] === 1;
}

/**
 * How many cells of a play space were actually walked.
 *
 * Zero is a real and common answer, and it does not mean the room is empty --
 * it means nobody recorded one. `emptyNavCloud` builds a full-sized grid with
 * every cell clear, so a map that never had its boundary walked carries a
 * perfectly valid play space containing nothing. Told apart from a boundary
 * that was walked, because "nothing was measured" and "nothing is reachable"
 * are opposite things to tell somebody.
 */
export function paintedCells(mask) {
  let n = 0;
  for (let i = 0; i < (mask?.length || 0); i++) if (mask[i] === 1) n++;
  return n;
}

/**
 * Everything in one map that lands outside that map's own play space.
 *
 * Takes a whole map rather than a project and a layer, so the check runs over
 * exactly the files an export is about to write -- `projectVariants` has
 * already put each venue's objects where that venue will play them and given
 * it that room's play space. Checking anything else would be checking a
 * parallel calculation and hoping it agreed.
 *
 * `mask` is the decoded `encodedPoints`. With nothing painted in it there is
 * nothing to measure against and nothing is reported -- `paintedCells` is how
 * a caller tells that apart, and it is worth saying out loud rather than
 * passing over in silence.
 */
export function objectsOutsidePlaySpace(map, mask) {
  // An unwalked boundary is not a boundary every object has fallen outside of.
  // Reporting one as the other means telling somebody all 257 of their objects
  // are unreachable, when what is true is that nothing was measured.
  if (paintedCells(mask) === 0) return [];
  return (map.mapObjects || []).filter((o) => !navCloudCovers(map.navCloud, mask, o.position));
}

// -- The project file -------------------------------------------------------
// `.opsproject` is a zip, and what is in it is deliberately readable with any
// unzip tool: the map and every venue template sit in it as the game's own
// files, unchanged, and one `project.json` holds the part that is OpsForge's --
// where each design stands in each hall, what each hall calls its map, what it
// has stopped inheriting and what it keeps of its own.
//
// It is a zip rather than one JSON document for two reasons. A map already has
// a serialiser that reproduces the game's bytes exactly, and putting a map
// inside JSON would mean escaping those bytes and trusting a second path to
// give them back. And a project that goes wrong should still be a folder of
// maps somebody can rescue by hand.
//
// **The guids in here are the point of the file.** They are minted once, when
// the templates arrive, and kept -- so a second export replaces the set on
// every headset rather than doubling it. That only holds as long as the project
// comes back from here rather than being reassembled from raw templates, which
// is why this exists at all.
//
// The map's objects carry ids that a map file has nowhere to put, since a
// venue names the ones it has stopped inheriting. They travel beside the text
// as a list in file order -- the same bargain the checkpoint sidecar strikes,
// and safe for the same reason: the ids and the text are written in one go.

const MAP_ENTRY = 'map';
const MANIFEST_ENTRY = 'project.json';
const templateEntry = (layer) => `templates/${layer.id}`;
const parkedEntry = (i) => `maps/${i}`;

/** Take the layer id counter past anything a file brought in. */
function adoptLayerIds(layers) {
  for (const l of layers) {
    const n = /^l(\d+)$/.exec(l.id || '');
    if (n && Number(n[1]) >= layerSeq) layerSeq = Number(n[1]) + 1;
  }
}

/**
 * The whole project as one archive.
 *
 * `editor` is the grouping, locking and hidden state of the map's own objects,
 * which the game's format has no room for -- the same sidecar a checkpoint
 * carries, and the reason a project restores an afternoon's arena rather than
 * four hundred loose objects.
 *
 * A project holding more than one map (version 2) lists the others under
 * `maps`, in the order the editor shows them, with `null` where the map in
 * `map` stands. A template the maps share is written once: ten maps in one
 * hall are ten placements against one room, not ten copies of it.
 */
export async function writeProjectArchive(project, { editor = null, scenarios = [] } = {}) {
  // Scenarios (Spatial Ops 1.7) travel beside the map, never in it: each as
  // its own file, exactly as it will be read, with the mod.io entry it was
  // published as so the next publish updates rather than duplicates it.
  const scenarioEntries = (scenarios || []).filter((x) => typeof x?.text === 'string').map((x, i) => ({
    file: `scenarios/${i}-${String(x.fileName || 'scenario.json').replace(/[^A-Za-z0-9_.-]+/g, '-')}`,
    fileName: String(x.fileName || ''), modId: Number(x.modId) || 0, contentId: /^[0-9a-f]{32}$/.test(x.contentId || '') ? x.contentId : '',
    text: x.text,
  }));

  // One entry per distinct template text, named for the first layer to use it.
  const templateFiles = [];
  const byText = new Map();
  const layerRecord = (l) => {
    const text = serializeMap(l.template);
    let entry = byText.get(text);
    if (!entry) {
      entry = templateEntry(l);
      byText.set(text, entry);
      templateFiles.push({ name: entry, data: text });
    }
    return {
      id: l.id,
      name: l.name,
      guid: l.guid,
      template: entry,
      offset: l.offset,
      yaw: l.yaw,
      placed: !!l.placed,
      detached: l.detached || [],
      // A venue's own objects are OpsForge's, not the game's, so they travel as
      // records rather than as a map -- which is also how they keep the editor
      // state a map file could not hold.
      objects: l.objects || [],
    };
  };

  const several = (project.maps || []).some(Boolean);
  const parked = several
    ? project.maps.map((d, i) => (d ? {
      file: parkedEntry(i),
      name: String(d.name ?? ''),
      ids: d.ids || [],
      editor: d.editor || null,
      layers: (d.layers || []).map(layerRecord),
    } : null))
    : null;

  const manifest = {
    format: PROJECT_FORMAT,
    // 1 for everything a one-map project is, so an editor from before several
    // maps reads it as it always did; 2 only when there are maps it would drop.
    version: several ? 2 : 1,
    map: {
      file: MAP_ENTRY,
      // In file order, so index i names the object at index i.
      ids: (project.primary.mapObjects || []).map((o) => o.id ?? null),
      editor,
    },
    layers: project.layers.map(layerRecord),
    ...(parked ? { maps: parked } : {}),
    // Written only when off, so a project that never touched the tick reads
    // the same in an editor that predates it.
    ...(project.templateWalls === false ? { templateWalls: false } : {}),
    ...(project.ownFiles === false ? { ownFiles: false } : {}),
    ...(scenarioEntries.length ? { scenarios: scenarioEntries.map(({ text, ...rest }) => rest) } : {}),
  };

  return zipWrite([
    { name: MANIFEST_ENTRY, data: JSON.stringify(manifest) },
    { name: MAP_ENTRY, data: serializeMap(project.primary) },
    ...(several ? project.maps.map((d, i) => (d ? { name: parkedEntry(i), data: d.mapText } : null)).filter(Boolean) : []),
    ...templateFiles,
    ...scenarioEntries.map((x) => ({ name: x.file, data: x.text })),
  ]);
}

/**
 * Read one back. Returns the pieces rather than a live project: the map has to
 * go through the editor's own ingest, which is `app.js`'s business.
 *
 * `maps` is null for a one-map project, and otherwise the list as written:
 * parked records, and `null` at `current` for the map in `mapText`.
 *
 * Throws with a reason on anything that is not one of these, because the file
 * picker that reaches here also accepts maps, and "nothing happened" is the
 * worst answer to a wrong file.
 */
export async function readProjectArchive(arrayBuffer) {
  const entries = await zipRead(arrayBuffer);
  const decoder = new TextDecoder();
  const byName = new Map(entries.map((e) => [e.name, decoder.decode(e.bytes)]));

  const raw = byName.get(MANIFEST_ENTRY);
  if (!raw) throw new Error('no project.json in that archive');

  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch {
    throw new Error('the project.json in that archive is not readable');
  }
  if (manifest.format !== PROJECT_FORMAT) throw new Error('that is not an OpsForge project');
  if (!(manifest.version <= PROJECT_VERSION)) {
    throw new Error(`written by a newer editor (project v${manifest.version})`);
  }

  const mapText = byName.get(manifest.map?.file || MAP_ENTRY);
  if (!mapText) throw new Error('the map is missing from that project');

  // Parsed once per entry, so every map's layer for one hall holds the same
  // template -- which is what tells the editor it is the same venue.
  const templates = new Map();
  const readLayer = (l) => {
    const entry = typeof l?.template === 'string' ? l.template : '';
    let template = templates.get(entry);
    if (!template) {
      const templateText = byName.get(entry);
      if (!templateText) throw new Error(`the template for "${l?.name}" is missing`);
      template = parseMap(templateText);
      templates.set(entry, template);
    }
    // The id and guid both end up in file names on the way back out — the id
    // as an entry in the next project archive, the guid in every venue's map
    // file — so anything but their own shapes is replaced rather than trusted.
    // A project this editor wrote always passes both.
    return {
      id: /^l\d+$/.test(l.id || '') ? l.id : null,
      name: String(l.name ?? ''),
      guid: isGuidN(l.guid) ? l.guid : newGuid(),
      template,
      offset: l.offset || { x: 0, y: 0, z: 0 },
      yaw: l.yaw || 0,
      placed: !!l.placed,
      detached: l.detached || [],
      objects: l.objects || [],
    };
  };

  const layers = (manifest.layers || []).map(readLayer);

  let maps = null;
  let current = 0;
  if (Array.isArray(manifest.maps) && manifest.maps.length) {
    maps = [];
    let seenCurrent = false;
    for (const d of manifest.maps) {
      if (d === null) {
        // One place for the map in `map`; a second null is not a map at all.
        if (!seenCurrent) { current = maps.length; maps.push(null); seenCurrent = true; }
        continue;
      }
      const text = typeof d?.file === 'string' ? byName.get(d.file) : undefined;
      if (typeof text !== 'string') throw new Error(`the map "${d?.name ?? ''}" is missing from that project`);
      const parsed = parseMap(text);
      maps.push({
        mapText: text,
        ids: Array.isArray(d.ids) ? d.ids : [],
        editor: d.editor || null,
        layers: (d.layers || []).map(readLayer),
        name: String(d.name || parsed.name || ''),
        guid: parsed.guid,
        objects: parsed.mapObjects.length,
      });
    }
    if (!seenCurrent) { current = 0; maps.unshift(null); }
    if (maps.length < 2) maps = null;
  }

  const every = [...layers, ...(maps || []).flatMap((d) => (d ? d.layers : []))];
  adoptLayerIds(every);
  // Minted after adopting, so a fresh id never collides with a kept one.
  const seen = new Set();
  for (const l of every) {
    if (!l.id || seen.has(l.id)) l.id = `l${layerSeq++}`;
    seen.add(l.id);
  }

  // A scenario is text the Manager reads; it is kept as it came and checked
  // when opened. One missing from the archive is skipped, not fatal.
  const scenarios = (Array.isArray(manifest.scenarios) ? manifest.scenarios : []).map((x) => {
    const text = typeof x?.file === 'string' ? byName.get(x.file) : undefined;
    if (typeof text !== 'string' || text.length > 1048576) return null;
    return {
      text, fileName: String(x.fileName || '').slice(0, 200), modId: Number.isInteger(x.modId) ? x.modId : 0,
      contentId: /^[0-9a-f]{32}$/.test(x.contentId || '') ? x.contentId : '',
    };
  }).filter(Boolean);

  return {
    mapText, ids: manifest.map?.ids || [], editor: manifest.map?.editor || null, layers,
    templateWalls: manifest.templateWalls !== false, ownFiles: manifest.ownFiles !== false,
    maps, current: maps ? current : 0, scenarios,
  };
}
