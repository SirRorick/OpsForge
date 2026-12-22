// ---------------------------------------------------------------------------
// themewords.js — a theme layer's settings in plain words, and when each one
// can make a difference
// ---------------------------------------------------------------------------
// The theme guide names a layer's keys the way a file holds them (spawn_radius,
// speed_over_life, alpha_over_life). The studio shows them in words, grouped
// the way a person thinks about an effect: how many and where, how they move,
// how they look, and the shape.
//
// A key only matters in company. A particle born with no speed has no
// direction to fly in, so its spread does nothing; a round sprite looks the
// same at any angle, so spinning it shows nothing; gravity cannot move a
// particle that lives for 0.04 s more than a centimetre. `twIdle` says, for a
// layer as checkTheme resolved it, why a key would make no visible difference
// right now (or null when it would). The studio files those keys apart, with
// the reason, so every control in front of a person does something they can
// see, in the preview and in the game alike.
//
// Headless; top-level names start `tw` (the bundle is one scope).
// ---------------------------------------------------------------------------

import { TH_EFFECTS } from './themeschema.js';

export const TW_GROUPS = [
  ['birth', 'How many, and where they start'],
  ['motion', 'How they move'],
  ['look', 'How they look'],
];

/** Every layer key: its words, where it sits, and words for its choices. */
export const TW_KEY = {
  count: { group: 'birth', label: 'Particles', help: 'How many are born the moment the layer starts.' },
  delay: { group: 'birth', label: 'Start after', help: 'Seconds after the effect fires before this layer starts.' },
  rate: { group: 'birth', label: 'Stream: particles a second', help: 'Keeps making particles, for as long as "Stream for" says.' },
  emit_for: { group: 'birth', label: 'Stream for', help: 'How many seconds the stream runs.' },
  rate_per_metre: { group: 'birth', label: 'Particles per metre flown', help: 'More as the rocket covers ground.' },
  bursts: { group: 'birth', label: 'More bursts later', help: 'Extra puffs of particles at set times.' },
  anchor: { group: 'birth', label: 'Born at', help: 'Where on the scene the layer starts.',
    words: { chest: 'the chest', floor: 'the floor under them', muzzle: 'the muzzle', hit: 'where the bullet hit', center: 'the blast centre', rocket: 'the rocket' } },
  spawn_shape: { group: 'birth', label: 'Born from', help: 'The shape they are scattered over when born.',
    words: { cone: 'a point (a small disc across the direction)', sphere: 'anywhere inside a ball', shell: 'the skin of a ball', ring: 'a flat ring', disc: 'a flat disc', line: 'the whole path of the bullet' } },
  spawn_radius: { group: 'birth', label: 'Birth area size', help: 'How big that point, ball, ring or disc is. 0.3 m is a torso, 0.8 m is around a person.' },
  lift: { group: 'birth', label: 'Raise the start', help: 'Moves where they start up, or down if negative. 0.6 m above the chest is over the head.' },
  ahead: { group: 'birth', label: 'Push the start forward', help: 'Moves where they start along their direction. A stretched streak wants about its own length.' },

  lifetime: { group: 'motion', label: 'Each one lives', help: 'How long each particle lasts. A flash frame lives 0.03 to 0.06 s.' },
  speed: { group: 'motion', label: 'Start speed', help: '0.5 is a puff, 3 a burst, 10 a blast.' },
  direction: { group: 'motion', label: 'Fly', help: 'Which way they set off.',
    words: { shot: 'along the shot', back: 'back towards the shooter', up: 'up', down: 'down', all: 'every way', normal: 'straight out of the surface', reflect: 'off the surface, like a ricochet' } },
  spread: { group: 'motion', label: 'Spread', help: 'How wide the spray is: 0 is a straight jet, 180 a half sphere.' },
  travel: { group: 'motion', label: 'Fly to the hit', help: 'From the muzzle to what the bullet hit, at the bullet\'s speed.' },
  gravity: { group: 'motion', label: 'Gravity', help: '1 falls like a real object, 0 floats on, negative rises.' },
  drag: { group: 'motion', label: 'Air drag', help: 'Slows them down; 1 stops them quickly.' },
  turbulence: { group: 'motion', label: 'Swirl', help: 'A wind that pushes them about. 0.3 is a sway, 1.5 a churn.' },
  turbulence_scale: { group: 'motion', label: 'Swirl size', help: '0.5 is big lazy swirls, 3 a fine jitter.' },
  orbit: { group: 'motion', label: 'Circle round', help: 'Degrees a second they circle the line they fly along. Negative turns the other way.' },
  pull: { group: 'motion', label: 'Pull to the start', help: 'Metres a second they are drawn back to where they started; negative pushes them out.' },
  speed_over_life: { group: 'motion', label: 'Speed over its life', help: 'Multiplies all of their motion as they age: 1 keeps it, 0 stops them.' },
  bounce: { group: 'motion', label: 'Bounce', help: 'Off the floor and the walls instead of passing through.' },

  size: { group: 'look', label: 'Size', help: 'How wide each one is. 0.01 m is a spark, 0.1 a petal, 0.5 a puff, 2 a floor ring.' },
  size_over_life: { group: 'look', label: 'Size over its life', help: 'Grows or shrinks as it ages.' },
  color: { group: 'look', label: 'Colour', help: 'One colour, or up to 4 it passes through from birth to the end.' },
  color_pick: { group: 'look', label: 'Pick a colour each', help: 'Each particle is born one of these and keeps it. Used instead of Colour.' },
  color_variation: { group: 'look', label: 'Shade variation', help: 'Each particle a slightly darker or lighter shade. 0.3 looks natural.' },
  alpha_over_life: { group: 'look', label: 'Fade', help: 'How see-through it is as it ages.' },
  blend: { group: 'look', label: 'Blend', help: 'Glow adds light, so it brightens what is behind; solid covers it like paint.',
    words: { glow: 'glow, adding light', solid: 'solid, covering like paint' } },
  orient: { group: 'look', label: 'Faces', help: 'Which way the flat sprite is turned.',
    words: { camera: 'the viewer', floor: 'up, lying flat', velocity: 'along its flight, stretched' } },
  stretch: { group: 'look', label: 'Stretch', help: 'How long the streak is, along its flight.' },
  random_rotation: { group: 'look', label: 'Random start angle', help: 'Each one turned a different way. Off keeps shapes upright.' },
  spin_speed: { group: 'look', label: 'Spin', help: 'Degrees a second it turns while alive.' },
  core: { group: 'look', label: 'White-hot centre', help: 'Heats the middle towards white: bright, without losing the colour.' },
  dissolve: { group: 'look', label: 'Eaten away', help: 'Noise eats the particle away as it ages.' },
  edge_color: { group: 'look', label: 'Burning edge colour', help: 'The edge while it is eaten away.' },
  dissolve_edge: { group: 'look', label: 'Burning edge width', help: 'How wide that edge is.' },
  wobble: { group: 'look', label: 'Heat-haze wobble', help: 'The shape ripples.' },

  name: { group: 'about', label: 'Name', help: 'For you; the game ignores it.' },
  note: { group: 'about', label: 'Note', help: 'For you; the game ignores it.' },
};

export const TW_SPRITE_KEY = {
  shape: { label: 'Shape', help: 'A built-in shape or one of yours (the Shapes tab).' },
  points: { label: 'Points', help: 'Points of a star, petals of a petal, rays of a flare.' },
  roundness: { label: 'Roundness', help: '0 is sharp and thin, 1 round and fat.' },
  softness: { label: 'Soft edge', help: '0.05 is crisp, 1 a glowing blob.' },
  inner_radius: { label: 'Hole in the middle', help: 'Cuts a round hole out of the centre.' },
  edge_noise: { label: 'Ragged edge', help: 'A torn, organic outline.' },
};

export const TW_SHAPE_WORDS = {
  circle: 'circle', ring: 'ring', star: 'star', petal: 'flower', leaf: 'leaf', heart: 'heart', shard: 'shard',
  spark: 'four-way spark', square: 'square', flare: 'flare (rays)', flame: 'flame tongue', streak: 'slash',
};

/** An effect's variants in words: the one case it gets a look of its own for. */
export const TW_VARIANT = {
  player_death: { bot: 'a bot dying' },
  bullet_tracer: { handgun: 'from the handgun', smg: 'from the SMG', shotgun: 'from the shotgun', sniper: 'from the sniper', minigun: 'from the minigun' },
  muzzle_flash: { handgun: 'the handgun', smg: 'the SMG', shotgun: 'the shotgun', sniper: 'the sniper', minigun: 'the minigun', rpg: 'the RPG' },
  bullet_impact: { concrete: 'on concrete', metal: 'on metal', wood: 'on wood', glass: 'on glass', plastic: 'on plastic' },
  body_hit: { head: 'a headshot' },
  explosion: { rocket: 'a rocket', grenade: 'a grenade', flashbang: 'a flashbang', barrel: 'a barrel' },
};
export const twVariant = (effect, v) => TW_VARIANT[effect]?.[v] || v;

/** A drawn shape's parts in words: how a part joins, what it is, and its numbers. */
export const TW_SHAPE_OPS = { add: 'Add', cut: 'Cut out', keep: 'Keep only the overlap' };
export const TW_PRIMITIVE = {
  circle: 'Circle', box: 'Box', triangle: 'Triangle', diamond: 'Diamond', polygon: 'Polygon', star: 'Star', ring: 'Ring', heart: 'Heart',
  line: 'Line', outline: 'Your own outline',
};
export const TW_PART_KEY = {
  size: ['Size', 'One number, or [width, height]. The canvas runs from −1 to 1.'],
  at: ['Where', '[across, up], each from −1 to 1. 0, 0 is the middle.'],
  rotate: ['Turn', 'Degrees.'],
  corner: ['Round corners', '0 is square, 1 fully round.'],
  sides: ['Sides', ''],
  points: ['Points', ''],
  inner: ['Inner size', 'How deep the points cut in: smaller is spikier.'],
  thickness: ['Thickness', ''],
  width: ['Width', ''],
  width_end: ['Width at the end', 'Left empty, the same all along.'],
  from: ['From', '[across, up]'],
  to: ['To', '[across, up]'],
  vertices: ['Corners', '[[across, up], …], 3 to 16 of them.'],
  smooth: ['Round the join', 'How softly it blends into the parts before it.'],
};

const twRange = (r, unit) => (Array.isArray(r) ? (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`) : `${r}`) + unit;
/** One line for a resolved layer: how many, what shape, how big, for how long. */
export function twLayerSays(L) {
  const n = L.travel ? '1 bolt' : `${L.count}${L.rate ? ` + ${L.rate} a second` : ''}${L.bursts?.length ? ` + ${L.bursts.length} burst${L.bursts.length === 1 ? '' : 's'}` : ''}`;
  return `${n} · ${TW_SHAPE_WORDS[L.sprite.shape] || L.sprite.shape} · ${twRange(L.size, ' m')} · ${L.travel ? 'flies to the hit' : twRange(L.lifetime, ' s')}${L.blend === 'solid' ? ' · solid' : ''}`;
}

/** Ready-made curves for the over-life keys, so nobody has to type [[t, v], …]. */
export const TW_CURVES = {
  size_over_life: [
    ['steady', 'Stays the same', null],
    ['grows', 'Grows', [[0, 0.6], [1, 1.4]]],
    ['shrinks', 'Shrinks away', [[0, 1], [1, 0]]],
    ['pops', 'Pops, then shrinks', [[0, 0.5], [0.15, 1], [1, 0]]],
    ['swells', 'Swells from nothing', [[0, 0.1], [1, 1]]],
  ],
  alpha_over_life: [
    ['steady', 'Fades over its last third', null],
    ['out', 'Fades the whole time', [[0, 1], [1, 0]]],
    ['inout', 'Fades in, then out', [[0, 0], [0.2, 1], [1, 0]]],
    ['late', 'Holds, then snaps off', [[0, 1], [0.9, 1], [1, 0]]],
  ],
  speed_over_life: [
    ['steady', 'Keeps its speed', null],
    ['slows', 'Slows to a stop', [[0, 1], [1, 0]]],
    ['speeds', 'Speeds up', [[0, 0.4], [1, 1.6]]],
  ],
  dissolve: [
    ['none', 'Not eaten away', null],
    ['end', 'Eaten away at the end', [[0, 0], [0.6, 0], [1, 1]]],
    ['through', 'Eaten away the whole time', [[0, 0], [1, 1]]],
  ],
  orbit: [
    ['none', 'Does not circle', null],
    ['steady', 'Circles steadily', 360],
    ['faster', 'Circles faster and faster', [[0, 180], [1, 720]]],
  ],
  pull: [
    ['none', 'No pull', null],
    ['steady', 'Drawn back steadily', 1],
    ['sucked', 'Sucked in at the end', [[0, 0], [0.6, 1], [1, 4]]],
    ['pushed', 'Pushed out', -1],
  ],
};

/**
 * The first preset of each list is "unset", which means the game's own
 * behaviour. Over a template that sets the key, unset would bring back the
 * template's curve, so choosing it writes this value instead: the same
 * behaviour, spelled out.
 */
export const TW_CURVE_NONE = {
  size_over_life: [[0, 1], [1, 1]],
  alpha_over_life: [[0, 1], [0.7, 1], [1, 0]],
  speed_over_life: 1,
  dissolve: [[0, 0], [1, 0]],
  orbit: 0,
  pull: 0,
};

/** Which curve preset a value is, or 'custom'. */
export function twCurvePreset(key, value) {
  const list = TW_CURVES[key];
  if (!list) return 'custom';
  const v = value === undefined ? null : value;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const hit = list.find(([, , c]) => same(c, v) || (c === null && same(TW_CURVE_NONE[key], v)));
  return hit ? hit[0] : 'custom';
}

// -- when a key makes no difference -----------------------------------------------------

const twMax = (r) => (Array.isArray(r) ? Math.max(...r.map(Number)) : Number(r) || 0);
const twCurveMax = (c) => (Array.isArray(c) ? Math.max(...c.map((p) => Math.abs(Number(p[1]) || 0))) : Math.abs(Number(c) || 0));
const twHas = (c) => c !== null && c !== undefined && twCurveMax(c) > 0;

// How high above the floor each anchor usually is, for "can it reach the floor".
const TW_ANCHOR_HEIGHT = { muzzle: 1.2, chest: 1.3, center: 0.5, rocket: 1 };

/** Shapes the roundness and points keys reach. */
const TW_ROUNDNESS_SHAPES = new Set(['ring', 'square', 'star', 'petal', 'leaf', 'spark', 'flare', 'flame']);
const TW_POINTS_SHAPES = new Set(['star', 'petal', 'flare']);
// Built-in shapes that look the same turned any way, while their edge is smooth.
const TW_ROUND_SHAPES = new Set(['circle', 'ring']);

/**
 * Why changing `key` on this resolved layer (checkTheme's) would show nothing,
 * or null when it would show. `effect` is the base effect name.
 */
export function twIdle(effect, L, key) {
  if (!L) return null;
  const def = TH_EFFECTS[effect] || {};
  const travel = !!L.travel;
  const moving = travel || twMax(L.speed) > 0;
  const life = travel ? 0.3 : twMax(L.lifetime);
  const radius = Number(L.spawn_radius) || 0;
  const line = L.spawn_shape === 'line';
  // A move too small to see: under 2 cm, or under a quarter of the particle's own size.
  const size = twMax(L.size);
  const unseen = Math.max(0.02, size * 0.25);
  const tooSmall = (what, d) => `Each lives only ${life} s: even the strongest ${what} moves it ${d < 0.02 ? `${Math.round(d * 1000)} mm` : `${Math.round(d * 100)} cm, too little to see on a particle ${Math.round(size * 100)} cm wide`}.`;
  const anyMotion = moving || Math.abs(Number(L.gravity) || 0) > 0 || (Number(L.turbulence) || 0) > 0 || twHas(L.orbit) || twHas(L.pull);
  const travelWhy = 'A tracer that flies to the hit goes straight there at the bullet\'s speed.';
  switch (key) {
    case 'direction':
      if (travel) return travelWhy;
      if (!moving && !(Number(L.ahead) || 0) && !(twHas(L.orbit) && radius > 0)) return 'They have no speed, so there is no direction to fly in. Give them a start speed.';
      return null;
    case 'spread':
      if (travel) return travelWhy;
      if (!moving) return 'They have no speed, so nothing spreads. Give them a start speed.';
      if (L.direction === 'all' && !['ring'].includes(L.spawn_shape)) return '"Every way" already covers every direction.';
      return null;
    case 'speed':
      return travel ? 'A tracer that flies to the hit always moves at the bullet\'s speed.' : null;
    case 'lifetime':
      return travel ? 'A tracer that flies to the hit lives exactly as long as its flight.' : null;
    case 'spawn_shape':
      if (travel) return 'A tracer that flies to the hit always starts at the muzzle.';
      if (radius <= 0 && !line) return 'The birth area is 0 m, so every shape is the same point. Give it a birth area size.';
      return null;
    case 'spawn_radius':
      if (travel) return 'A tracer that flies to the hit always starts at the muzzle.';
      if (line) return 'Born along the bullet\'s path, which is as long as the shot.';
      return null;
    case 'gravity': {
      if (travel) return travelWhy;
      const fall = 0.5 * 9.81 * 3 * life * life;
      if (fall < unseen) return tooSmall('gravity', fall);
      return null;
    }
    case 'drag':
      if (travel) return travelWhy;
      if (!moving) return 'They have no speed for the air to slow. Give them a start speed.';
      if (life < 0.06) return `Each lives only ${life} s: too short for drag to slow it.`;
      return null;
    case 'turbulence': {
      if (travel) return travelWhy;
      const push = 1.4 * 3 * life;
      if (push < unseen) return tooSmall('swirl', push);
      return null;
    }
    case 'turbulence_scale':
      if (!((Number(L.turbulence) || 0) > 0)) return 'Only with some Swirl.';
      return twIdle(effect, L, 'turbulence');
    case 'orbit':
      if (travel) return travelWhy;
      if (radius <= 0 && (!moving || ((Number(L.spread) || 0) === 0 && L.direction !== 'all'))) return 'They start on the line they would circle and stay on it. Give them a birth area or some spread.';
      return null;
    case 'pull':
      if (travel) return travelWhy;
      if (radius <= 0 && !moving && !((Number(L.turbulence) || 0) > 0) && !(Number(L.gravity) || 0)) return 'They never leave where they start, so there is nothing to pull back.';
      return null;
    case 'speed_over_life':
      if (travel) return travelWhy;
      if (!anyMotion) return 'Nothing moves them, so there is no motion to change.';
      return null;
    case 'bounce': {
      if (travel) return travelWhy;
      if (L.anchor === 'hit' || L.anchor === 'floor') return null;
      const h = (TW_ANCHOR_HEIGHT[L.anchor] ?? 1) + (Number(L.lift) || 0);
      const downSpeed = moving ? twMax(L.speed) : 0;
      const reach = downSpeed * life + 0.5 * 9.81 * Math.max(0, Number(L.gravity) || 0) * life * life;
      if (reach < h * 0.9) return `They never reach the floor: they start about ${h.toFixed(1)} m up and go at most ${reach.toFixed(2)} m in ${life} s.`;
      return null;
    }
    case 'stretch':
      return L.orient === 'velocity' ? null : 'Only when it faces "along its flight, stretched".';
    case 'random_rotation': case 'spin_speed': {
      if (L.orient === 'velocity') return 'A streak always lies along its flight.';
      const s = L.sprite || {};
      if (TW_ROUND_SHAPES.has(s.shape) && !(Number(s.edge_noise) > 0)) return `A ${TW_SHAPE_WORDS[s.shape]} with a smooth edge looks the same turned any way.`;
      if (key === 'spin_speed' && life < 0.05) return `Each lives only ${life} s: too short to see it turn.`;
      return null;
    }
    case 'color':
      return L.color_pick ? 'Each particle picks one of "Pick a colour each" instead.' : null;
    case 'edge_color': case 'dissolve_edge':
      return twHas(L.dissolve) ? null : 'Only while it is eaten away.';
    case 'emit_for':
      if (def.everyShot) return 'This effect plays once a shot, so it cannot stream.';
      return (Number(L.rate) || 0) > 0 ? null : 'Only with a stream rate.';
    case 'rate':
      if (def.everyShot) return 'This effect plays once a shot, so it cannot stream.';
      if (effect !== 'rocket_trail' && !((Number(L.emit_for) || 0) > 0)) return 'Streams nothing until "Stream for" is above 0.';
      return null;
    case 'bursts':
      return def.everyShot ? 'This effect plays once a shot: use Particles, or another layer with a start delay.' : null;
    case 'rate_per_metre':
      return effect === 'rocket_trail' ? null : 'Only the rocket trail makes particles as it flies.';
    case 'travel':
      return effect === 'bullet_tracer' ? null : 'Only a tracer flies to the hit.';
    case 'ahead':
      if (travel) return 'A tracer that flies to the hit always starts at the muzzle.';
      return null;
    case 'anchor':
      return (def.anchors || []).length > 1 ? null : `This effect has only one place to start: ${TW_KEY.anchor.words[def.anchors?.[0]] || def.anchors?.[0]}.`;
    default:
      return null;
  }
}

/** Why a sprite key does nothing for this sprite, or null. `custom` is true for a shape of the theme's own. */
export function twSpriteIdle(sprite, key, custom = false) {
  const shape = sprite?.shape || 'circle';
  if (key === 'points') {
    if (custom) return 'Your own shape is drawn as you made it.';
    return TW_POINTS_SHAPES.has(shape) ? null : `A ${TW_SHAPE_WORDS[shape] || shape} has no points.`;
  }
  if (key === 'roundness') {
    if (custom) return 'Your own shape is drawn as you made it.';
    return TW_ROUNDNESS_SHAPES.has(shape) ? null : `A ${TW_SHAPE_WORDS[shape] || shape} has no roundness to change.`;
  }
  if (key === 'inner_radius') return shape === 'ring' && !custom ? 'A ring already has its hole; Roundness sets how thick it is.' : null;
  return null;
}
