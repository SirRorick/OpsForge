// The theme format of the Spatial Ops Manager's theme guide (2026-12-07), as data.
//
// A theme restyles a match's effects (deaths, shots, hits, explosions, rockets)
// and the look of the guns, the gear, the pickup holograms and the kill confirm.
// It lives in a scenario file's `themes`, under a name. Everything here is the
// guide's format: the keys, the words, the ranges and the budgets. The look
// advice is the guide's too, condensed into `tip` lines for the editor.
//
// The template table at the end is OpsForge's own: rebuilt from what the guide
// says each template is (its description, particle count, largest size and
// area), so a layer that names a template can be checked, measured and
// previewed. The game's own values are close to these but are not copied here.
//
// No three.js: the check and the tests import this headless.

export const TH_VERSION = 1;
export const TH_MAX_BYTES = 65536;             // a theme, written compactly
export const TH_LIMITS = {
  colors: 16, shapes: 8, parts: 32, shapeName: 32, layers: 8, perLayer: 150,
  bursts: 4, curveKeys: 6, colorStops: 4, colorPick: 8, patterns: 4, blocks: 8,
  patternColors: 4, hologramColors: 3, killColors: 2,
};
export const TH_SECTIONS = ['version', 'name', 'description', 'colors', 'shapes', 'patterns', 'effects', 'surfaces'];
export const TH_NAME_RE = /^[a-z][a-z0-9_]*$/;

// ---- effects ----------------------------------------------------------------

export const TH_EFFECTS = {
  player_death: {
    label: 'Death', anchors: ['chest', 'floor'], variants: ['bot'],
    budget: { particles: 300, area: 30 }, sizeMax: 3, team: "the victim's team",
    plays: 'A player dies. Everyone sees it except the victim.',
    job: 'That player is dead, and this was their team: one glance from 15 m.',
  },
  bullet_tracer: {
    label: 'Tracer', anchors: ['muzzle', 'hit'], variants: ['handgun', 'smg', 'shotgun', 'sniper', 'minigun'],
    budget: { particles: 24, area: 1 }, sizeMax: 3, everyShot: true, team: "the shooter's team",
    plays: 'Every bullet, flying from the gun to what it hits.',
    job: 'A quick line from the gun to the hit, gone 0.3 s after the shot.',
  },
  muzzle_flash: {
    label: 'Muzzle flash', anchors: ['muzzle'], variants: ['handgun', 'smg', 'shotgun', 'sniper', 'minigun', 'rpg'],
    budget: { particles: 60, area: 0.8 }, sizeMax: 3, everyShot: true, team: "the shooter's team",
    plays: 'Every shot, at the muzzle.',
    job: 'This gun fired. Big parts gone in 0.1 s; nothing flies back at the shooter.',
  },
  bullet_impact: {
    label: 'Impact', anchors: ['hit'], variants: ['concrete', 'metal', 'wood', 'glass', 'plastic'],
    budget: { particles: 40, area: 3 }, sizeMax: 3, everyShot: true, team: "the shooter's team", hitDirections: true,
    plays: 'A bullet hits a wall, the floor, a prop or a riot shield.',
    job: 'The bullet hit here: a filled flash, then a few bits, aimed normal or reflect.',
  },
  body_hit: {
    label: 'Body hit', anchors: ['hit'], variants: ['head'],
    budget: { particles: 40, area: 4 }, sizeMax: 3, everyShot: true, team: 'the team of the one hit', hitDirections: true,
    plays: 'A bullet hits a player or a bot.',
    job: 'You hit them, and whether it was a headshot. Smaller and shorter than the death.',
  },
  explosion: {
    label: 'Explosion', anchors: ['center', 'floor'], variants: ['rocket', 'grenade', 'flashbang', 'barrel'],
    budget: { particles: 400, area: 150 }, sizeMax: 6, team: 'a neutral colour', referenceRadius: 3,
    plays: 'A rocket, grenade, flashbang or exploding barrel goes off.',
    job: 'It blew up here, and reaches this far. Written for a 3 m blast; the game scales it.',
  },
  rocket_trail: {
    label: 'Rocket trail', anchors: ['rocket'], variants: [],
    budget: { particles: 150, area: 20, alive: true }, sizeMax: 3, team: 'a neutral colour', referenceSpeed: 8, flightMax: 5,
    plays: 'Rides on an RPG rocket for its whole flight (up to 5 s).',
    job: 'A rocket is coming, along this path. Light: not a wall of smoke.',
  },
  rocket_ignition: {
    label: 'Rocket ignition', anchors: ['rocket'], variants: [],
    budget: { particles: 80, area: 6 }, sizeMax: 3, team: 'a neutral colour', delayAfterLaunch: 0.7,
    plays: "The rocket's booster lights, 0.7 s after launch.",
    job: 'A kick of fire behind the rocket, gone within 0.5 s.',
  },
};
export const TH_EFFECT_ORDER = Object.keys(TH_EFFECTS);
export const TH_BULLET_SPEED = 55;
export const TH_FLOOR_WEIGHT = 0.4;
export const TH_SIGNATURE_SIZE = 0.2;

export const TH_DIRECTIONS = ['shot', 'back', 'up', 'down', 'all'];
export const TH_HIT_DIRECTIONS = ['normal', 'reflect'];
export const TH_SPAWN_SHAPES = ['cone', 'sphere', 'shell', 'ring', 'disc'];
export const TH_ORIENTS = ['camera', 'floor', 'velocity'];
export const TH_BLENDS = ['glow', 'solid'];

export function thDirections(effect) {
  return TH_EFFECTS[effect]?.hitDirections ? [...TH_DIRECTIONS, ...TH_HIT_DIRECTIONS] : TH_DIRECTIONS;
}
export function thSpawnShapes(effect) {
  return effect === 'bullet_tracer' ? [...TH_SPAWN_SHAPES, 'line'] : TH_SPAWN_SHAPES;
}
// "player_death.bot" -> ["player_death", "bot"]
export function thSplitEffect(key) {
  const i = String(key).indexOf('.');
  return i < 0 ? [String(key), null] : [key.slice(0, i), key.slice(i + 1)];
}

// ---- layers -----------------------------------------------------------------
// kind: number | int | range | curve | numOrCurve | bool | word | text | colours
//       | colourPick | colour | bursts | sprite | template
// `def` is what an unset key means; `group` places it in the editor.

export const TH_LAYER_KEYS = {
  name:            { kind: 'text', group: 'where', help: 'A label for people. The game ignores it.' },
  note:            { kind: 'text', group: 'where', help: 'A note for people.' },
  template:        { kind: 'template', group: 'where', help: 'Start from a template; every key you write replaces its value.' },
  enabled:         { kind: 'bool', def: true, group: 'where', help: 'Off switches the layer off.' },
  anchor:          { kind: 'word', group: 'where', help: 'Where particles are born. The effect\'s first anchor when unset.' },
  lift:            { kind: 'number', min: -1, max: 2, def: 0, step: 0.05, unit: 'm', group: 'where', help: 'Moves the birth point up. 0.6 on chest is above the head.' },
  ahead:           { kind: 'number', min: -1, max: 2, def: 0, step: 0.05, unit: 'm', group: 'where', help: 'Moves the birth point along the direction. Stretched particles want about their length.' },
  direction:       { kind: 'word', def: 'shot', group: 'where', help: 'Which way they fly. all is every way.' },
  spread:          { kind: 'number', min: 0, max: 180, def: 60, step: 1, unit: '°', group: 'where', help: 'Width of the cone. 0 a straight jet, 180 a half sphere.' },
  spawn_shape:     { kind: 'word', def: 'cone', group: 'where', help: 'cone from a point, sphere inside a ball, shell on a ball, ring on a circle, disc anywhere on it.' },
  spawn_radius:    { kind: 'number', min: 0, max: 1, def: 0.05, step: 0.01, unit: 'm', group: 'where', help: 'Size of the birth area. 0.3 a torso, 0.8 around a person.' },
  delay:           { kind: 'number', min: 0, max: 2, def: 0, step: 0.01, unit: 's', group: 'where', help: 'When the layer starts after the effect fires.' },
  count:           { kind: 'int', min: 0, max: 150, def: 10, step: 1, group: 'where', help: 'Particles born at once when the layer starts.' },
  rate:            { kind: 'number', min: 0, max: 200, def: 0, step: 1, unit: '/s', group: 'where', help: 'A stream, with emit_for. Not in the every-shot effects.' },
  emit_for:        { kind: 'number', min: 0, max: 2, def: 0, step: 0.05, unit: 's', group: 'where', help: 'How long the stream runs.' },
  bursts:          { kind: 'bursts', group: 'where', help: 'Up to 4 more bursts: [seconds, count].' },
  rate_per_metre:  { kind: 'number', min: 0, max: 40, def: 0, step: 1, unit: '/m', group: 'where', only: 'rocket_trail', help: 'Particles per metre the rocket flies. Rocket trail only.' },
  lifetime:        { kind: 'range', min: 0.02, max: 3, def: [0.5, 0.8], step: 0.01, unit: 's', group: 'motion', help: 'How long each particle lives. A flash frame lives 0.03 to 0.06 s.' },
  speed:           { kind: 'range', min: 0, max: 15, def: [1, 3], step: 0.1, unit: 'm/s', group: 'motion', help: 'Start speed. 0.5 a puff, 3 a burst, 10 a blast.' },
  gravity:         { kind: 'number', min: -2, max: 3, def: 0, step: 0.05, group: 'motion', help: '1 is real gravity; negative rises.' },
  drag:            { kind: 'number', min: 0, max: 1, def: 0, step: 0.05, group: 'motion', help: 'Air resistance.' },
  turbulence:      { kind: 'number', min: 0, max: 3, def: 0, step: 0.05, group: 'motion', help: 'Swirling wind. 0.3 a sway, 1.5 a churn.' },
  turbulence_scale:{ kind: 'number', min: 0.1, max: 5, def: 1, step: 0.1, group: 'motion', help: '0.5 big lazy swirls, 3 jitter.' },
  bounce:          { kind: 'bool', def: false, group: 'motion', help: 'Particles bounce off the floor and the room.' },
  orbit:           { kind: 'numOrCurve', min: -1080, max: 1080, step: 10, unit: '°/s', group: 'motion', help: 'Circle the layer\'s axis.' },
  pull:            { kind: 'numOrCurve', min: -10, max: 10, step: 0.1, unit: 'm/s', group: 'motion', help: 'Drawn to the layer\'s point; negative pushes away.' },
  speed_over_life: { kind: 'numOrCurve', min: 0, max: 3, step: 0.05, group: 'motion', help: 'Multiplies all motion over life.' },
  travel:          { kind: 'bool', def: false, group: 'motion', only: 'bullet_tracer', help: 'Fly from the muzzle to the hit at the bullet\'s speed. Tracer only.' },
  size:            { kind: 'range', min: 0.005, max: 3, def: [0.05, 0.1], step: 0.005, unit: 'm', group: 'look', help: 'Sprite width. 0.01 a spark, 0.1 a petal, 0.5 a puff, 2 a floor ring.' },
  size_over_life:  { kind: 'curve', min: 0, max: 3, group: 'look', help: 'Multiplies size over life.' },
  color:           { kind: 'colours', def: 'team', group: 'look', help: 'One colour, up to 4 over life, or up to 4 [time, colour] stops.' },
  color_pick:      { kind: 'colourPick', group: 'look', help: 'Each particle is born one of these and keeps it. Replaces color.' },
  color_variation: { kind: 'number', min: 0, max: 1, def: 0, step: 0.05, group: 'look', help: 'Each particle its own shade. 0.3 looks natural.' },
  alpha_over_life: { kind: 'curve', min: 0, max: 1, group: 'look', help: 'Opacity over life. Unset: full, fading over the last 30%.' },
  blend:           { kind: 'word', def: 'glow', group: 'look', help: 'glow adds light; solid is paint that covers.' },
  sprite:          { kind: 'sprite', group: 'look', help: 'The particle\'s shape.' },
  orient:          { kind: 'word', def: 'camera', group: 'look', help: 'camera faces you, floor lies flat, velocity stretches along the flight.' },
  stretch:         { kind: 'number', min: 0, max: 4, def: 0, step: 0.05, group: 'look', help: 'With velocity: how long the streak is.' },
  random_rotation: { kind: 'bool', def: true, group: 'look', help: 'A random start angle. Off for shapes that must stay upright.' },
  spin_speed:      { kind: 'range', min: -1080, max: 1080, def: 0, step: 10, unit: '°/s', group: 'look', help: 'Turning while alive.' },
  core:            { kind: 'number', min: 0, max: 1, def: 0, step: 0.05, group: 'look', help: 'Heats the middle towards white: bright without losing the colour.' },
  dissolve:        { kind: 'curve', min: 0, max: 1, group: 'look', help: 'Eats the particle away with noise.' },
  edge_color:      { kind: 'colour', group: 'look', help: 'The burning edge while it dissolves.' },
  dissolve_edge:   { kind: 'number', min: 0.01, max: 0.5, def: 0.12, step: 0.01, group: 'look', help: 'How wide that edge is.' },
  wobble:          { kind: 'number', min: 0, max: 1, def: 0, step: 0.05, group: 'look', help: 'The shape ripples like heat haze.' },
};

export const TH_BUILTIN_SHAPES = ['circle', 'ring', 'star', 'petal', 'leaf', 'heart', 'shard', 'spark', 'square', 'flare', 'flame', 'streak'];
export const TH_SPRITE_KEYS = {
  shape:        { kind: 'shape', def: 'circle', help: 'A built-in shape or one of yours.' },
  points:       { kind: 'int', min: 3, max: 12, def: 5, step: 1, help: 'Points of a star, petals of a petal, rays of a flare.' },
  roundness:    { kind: 'number', min: 0, max: 1, def: 0.5, step: 0.05, help: '0 sharp and thin, 1 round and fat.' },
  softness:     { kind: 'number', min: 0, max: 1, def: 0.2, step: 0.05, help: 'Edge blur. 0.05 crisp, 1 a glowing blob.' },
  inner_radius: { kind: 'number', min: 0, max: 0.8, def: 0, step: 0.05, help: 'A hole in the middle.' },
  edge_noise:   { kind: 'number', min: 0, max: 1, def: 0, step: 0.05, help: 'A ragged, organic edge.' },
};

// ---- shapes -----------------------------------------------------------------

export const TH_PRIMITIVES = {
  circle:   { needs: ['size'], own: [] },
  box:      { needs: ['size'], own: ['corner'] },
  triangle: { needs: ['size'], own: [] },
  diamond:  { needs: ['size'], own: [] },
  polygon:  { needs: ['size'], own: ['sides'] },
  star:     { needs: ['size'], own: ['points', 'inner'] },
  ring:     { needs: ['size'], own: ['thickness'] },
  heart:    { needs: ['size'], own: [] },
  line:     { needs: ['from', 'to'], own: ['width', 'width_end'], free: true },
  outline:  { needs: ['vertices'], own: [], free: true },
};
export const TH_SHAPE_OPS = ['add', 'cut', 'keep'];
export const TH_PART_RANGES = {
  size: [0.02, 2], at: [-1, 1], corner: [0, 1], sides: [3, 12], points: [3, 12], inner: [0.1, 0.9],
  thickness: [0.01, 1], width: [0.01, 1], width_end: [0.01, 1], smooth: [0, 0.5], vertices: [3, 16],
};
export const TH_PART_DEFAULTS = { corner: 0, sides: 6, points: 5, inner: 0.4, thickness: 0.2, width: 0.15, smooth: 0 };

// ---- surfaces ---------------------------------------------------------------

export const TH_GUNS = ['handgun', 'smg', 'shotgun', 'sniper', 'rpg', 'minigun'];
export const TH_GEAR = ['grenade', 'flashbang', 'healthpack', 'shield'];
export const TH_SURFACE_KEYS = ['gun', ...TH_GUNS.map((g) => `gun.${g}`), 'gear', ...TH_GEAR.map((g) => `gear.${g}`), 'gun_hologram', 'map_hologram', 'kill_confirm'];
export const TH_GUN_PARTS = ['frame', 'grip', 'magazine', 'fittings', 'sights', 'ammo'];
export const TH_GEAR_PARTS = ['body', 'fittings'];
export const TH_FINISHES = ['metal', 'lacquer', 'natural', 'stock'];
export const TH_PART_KEYS = {
  finish: { kind: 'word', words: TH_FINISHES }, color: { kind: 'colour' },
  shine: { kind: 'number', min: 0, max: 1, def: 0.5 }, pattern: { kind: 'pattern' },
  pattern_scale: { kind: 'number', min: 0.5, max: 2, def: 1 },
};
export const TH_GUN_KEYS = {
  parts: { kind: 'parts' }, counter: { kind: 'counter' }, edge: { kind: 'colour' },
  edge_amount: { kind: 'number', min: 0, max: 0.8, def: 0.4 }, tint: { kind: 'colour' },
  tint_amount: { kind: 'number', min: 0, max: 0.8, def: 0.5 },
};
export const TH_GEAR_KEYS = { parts: { kind: 'parts' }, edge: { kind: 'colour' }, edge_amount: { kind: 'number', min: 0, max: 0.8, def: 0.4 } };
export const TH_HOLOGRAM_KEYS = { colors: { kind: 'colourList', max: 3 }, grid: { kind: 'int', min: 12, max: 48, def: 33 }, opacity: { kind: 'number', min: 0.5, max: 1, def: 0.8 } };
export const TH_GEAR_OWN = { grenade: '#A8BC3A', flashbang: '#4A84D0', healthpack: '#5FBF7A', steel: '#8C9096' };
export const TH_HOLOGRAM_STOCK = '#FF7700';
export const TH_KILL_STOCK = '#7FD4FF';
export const TH_KILL_MIN = 0.85;
export const TH_DIGITS_MIN = 0.45;
export const TH_ALIKE_MIN = 0.12;
// What each part is on each gun (the guide's table), for the editor.
export const TH_GUN_PART_NOTES = {
  handgun: { frame: 'body and barrel', grip: 'the handle', magazine: 'the cylinder', fittings: 'hammer, hinge, trigger', sights: 'laser under the barrel', ammo: 'bullets, shells' },
  smg: { frame: 'receiver and barrel', grip: 'wooden stock, both hand grips', magazine: 'the two drums', fittings: 'trigger, chamber cap', sights: '', ammo: 'bullets, shells' },
  shotgun: { frame: 'body and barrel', grip: 'the pump', magazine: '', fittings: 'barrel cover, fore-end, loading port, trigger', sights: 'laser, front sight', ammo: '' },
  sniper: { frame: 'body, barrel, stock frame, scope', grip: 'the wooden handguard', magazine: 'magazines', fittings: 'trigger, chamber cap', sights: '', ammo: 'bullets, shells' },
  rpg: { frame: 'the tube', grip: "the tube's coloured wrap and handles", magazine: '', fittings: 'hammer, trigger, the four fins', sights: 'laser', ammo: 'the rocket' },
  minigun: { frame: 'body, barrels, handle', grip: 'small coloured bits', magazine: '', fittings: 'feeds, cables, triggers', sights: '', ammo: '' },
};

// ---- patterns ---------------------------------------------------------------

export const TH_PATTERN_TILE = { min: 0.04, max: 0.3, def: 0.1 };
export const TH_PAINT_BLOCKS = {
  stripes: { size: 0.005, keys: ['spacing', 'angle'], label: 'Parallel bands' },
  checks:  { size: 0.008, keys: ['angle'], label: 'A checkerboard' },
  dots:    { size: 0.004, keys: ['spacing'], label: 'Polka dots' },
  speckle: { size: 0.002, keys: ['density', 'shape'], label: 'Scattered flecks' },
  camo:    { size: 0.03, keys: ['density'], label: 'Soft blotches' },
  waves:   { size: 0.003, keys: ['angle', 'wobble'], label: 'Wavy bands' },
  print:   { size: 0.015, keys: ['shape', 'count', 'upright'], needs: ['shape'], label: 'Copies of a shape' },
  lines:   { size: 0.0008, keys: ['spacing', 'angle'], label: 'Pinstripes' },
  grid:    { size: 0.0008, keys: ['spacing', 'angle'], label: 'A grid of thin lines' },
  circuit: { size: 0.0008, keys: ['density'], label: 'Circuit traces' },
};
export const TH_RELIEF_BLOCKS = {
  brushed:   { keys: ['angle'], label: 'Brushed metal' },
  hammered:  { size: 0.008, keys: [], label: 'Hammered dents' },
  sandblast: { keys: [], label: 'A fine matte grain' },
  grooves:   { size: 0.002, keys: ['spacing', 'angle'], label: 'Fluted grooves' },
  knurl:     { size: 0.0025, keys: [], label: 'Diamond knurling' },
  scratches: { keys: ['density'], label: 'Fine scratches' },
  weave:     { size: 0.004, keys: [], label: 'Carbon weave' },
};
export const TH_BLOCK_AS = ['paint', 'metal', 'engrave', 'glow'];
export const TH_BLOCK_ANGLES = [0, 45, 90, 135];

// ---- colours used by the preview when a theme says "team" -------------------
// The game's exact effect team colours are not published; these are OpsForge's
// picks, and the preview lets the person change them.
export const TH_TEAM_PREVIEW = { blue: '#2F8BFF', orange: '#FF7A1A', neutral: '#FFE2B8' };

// ---- templates (OpsForge's own table) ---------------------------------------
// Rebuilt from the guide's §5: what each template is, how many particles it
// has, its largest size and its area. `group` is the guide's heading.

export const TH_TEMPLATE_GROUPS = {
  any: 'Any effect (made for deaths)',
  floor: 'Death and explosion (need the floor anchor)',
  stream: 'Not in every-shot effects (they stream)',
  tracer: 'Tracer only',
  muzzle: 'Made for the muzzle flash',
  hit: 'Impacts and body hits only',
  blast: 'Explosion only',
};

export const TH_TEMPLATES = {
  flash: { group: 'any', about: 'One soft glow that pops and shrinks away in 0.3 s.', layer: {
    count: 1, speed: 0, spread: 0, spawn_radius: 0, lifetime: 0.3, size: 0.86,
    size_over_life: [[0, 0.55], [0.12, 1], [1, 0]], alpha_over_life: [[0, 1], [0.5, 0.8], [1, 0]],
    core: 0.6, sprite: { shape: 'circle', softness: 1 } } },
  shards: { group: 'any', about: 'Small pieces blown out along the shot, tumbling and falling.', layer: {
    count: 30, direction: 'shot', spread: 80, speed: [2, 5], gravity: 1, drag: 0.15, lifetime: [0.6, 1],
    size: [0.05, 0.14], spin_speed: [-360, 360], color_variation: 0.2, blend: 'solid',
    sprite: { shape: 'shard', softness: 0.05 } } },
  sparks: { group: 'any', about: 'Fast bright streaks that arc down and bounce.', layer: {
    count: 20, direction: 'all', speed: [3, 6], gravity: 1, bounce: true, lifetime: [0.4, 0.8],
    size: [0.03, 0.06], orient: 'velocity', stretch: 2, core: 0.5, sprite: { shape: 'circle', softness: 0.4 } } },
  streaks: { group: 'any', about: 'Very fast thin lines along the shot, gone in 0.25 s.', layer: {
    count: 12, direction: 'shot', spread: 30, speed: [8, 12], lifetime: [0.15, 0.25], size: [0.02, 0.04],
    orient: 'velocity', stretch: 4, ahead: 0.1, sprite: { shape: 'circle', softness: 0.5 } } },
  smoke: { group: 'any', about: 'Big soft slow puffs that rise and break up. Solid grey.', layer: {
    count: 8, direction: 'up', spread: 120, spawn_radius: 0.3, speed: [0.3, 0.8], gravity: -0.15, drag: 0.3,
    turbulence: 0.3, lifetime: [1.2, 2], size: [0.35, 0.6], size_over_life: [[0, 0.6], [1, 1.4]],
    color: '#6E6E6E', color_variation: 0.2, blend: 'solid', alpha_over_life: [[0, 0], [0.15, 0.7], [1, 0]],
    sprite: { shape: 'circle', softness: 1, edge_noise: 0.4 } } },
  drift: { group: 'any', about: 'Light pieces that puff out every way, then float and turn for 2 s.', layer: {
    count: 20, direction: 'all', spawn_shape: 'sphere', spawn_radius: 0.2, speed: [1, 2], drag: 0.6, gravity: 0.1,
    turbulence: 0.4, lifetime: 2, size: [0.08, 0.16], spin_speed: [-120, 120], sprite: { shape: 'leaf', softness: 0.1 } } },
  debris: { group: 'any', about: 'Solid chunks that fall hard, tumble and bounce.', layer: {
    count: 14, direction: 'all', spawn_shape: 'sphere', spawn_radius: 0.2, speed: [2, 4], gravity: 2, bounce: true,
    lifetime: [1, 1.6], size: [0.05, 0.12], spin_speed: [-540, 540], color: '#5A5650', color_variation: 0.3,
    blend: 'solid', sprite: { shape: 'shard', softness: 0.05 } } },
  collapse: { group: 'any', about: 'A ring around the chest swirls faster and is sucked into the centre in 0.9 s.', layer: {
    count: 24, spawn_shape: 'ring', spawn_radius: 0.6, speed: 0, orbit: [[0, 180], [1, 720]],
    pull: [[0, 0], [0.6, 1], [1, 4]], lifetime: 0.9, size: [0.05, 0.08], sprite: { shape: 'circle', softness: 0.6 } } },
  implode: { group: 'any', about: 'A shell of streaks around the body is sucked into the chest in 0.5 s.', layer: {
    count: 40, spawn_shape: 'shell', spawn_radius: 0.8, speed: 0, pull: [[0, 2], [1, 8]], lifetime: 0.5,
    size: [0.03, 0.05], orient: 'velocity', stretch: 2, sprite: { shape: 'circle', softness: 0.5 } } },
  shockwave: { group: 'floor', about: 'A flat ring on the floor that swells to 2.2 m and fades.', layer: {
    anchor: 'floor', orient: 'floor', count: 1, speed: 0, spread: 0, spawn_radius: 0, lifetime: 0.6, size: 2.2,
    size_over_life: [[0, 0.1], [1, 1]], alpha_over_life: [[0, 1], [1, 0]], random_rotation: false,
    sprite: { shape: 'ring', roundness: 0.3, softness: 0.3 } } },
  embers: { group: 'stream', about: 'Tiny hot specks that keep rising for a second, yellow to red.', layer: {
    count: 0, rate: 32, emit_for: 1, direction: 'up', spread: 90, spawn_radius: 0.3, speed: [0.3, 1], gravity: -0.3,
    turbulence: 0.8, lifetime: [0.8, 1.4], size: [0.02, 0.05], color: ['#FFE070', '#FF6A1A', '#9A1A06'], core: 0.6,
    sprite: { shape: 'circle', softness: 0.5 } } },
  vortex: { group: 'stream', about: 'Particles on a ring at waist height spiral up around the body for a second.', layer: {
    count: 0, rate: 48, emit_for: 1, lift: -0.4, direction: 'up', spread: 0, spawn_shape: 'ring', spawn_radius: 0.5,
    speed: [0.8, 1.4], orbit: 360, lifetime: [0.8, 1.1], size: [0.04, 0.07],
    size_over_life: [[0, 0.3], [0.2, 0.62], [1, 0]], sprite: { shape: 'circle', softness: 0.5 } } },
  rain: { group: 'stream', about: 'Pieces fall from above the head for a second and land around the body.', layer: {
    count: 0, rate: 30, emit_for: 1, lift: 1.1, direction: 'down', spread: 10, spawn_shape: 'disc', spawn_radius: 0.6,
    speed: [0.5, 1], gravity: 1, lifetime: [1, 1.4], size: [0.04, 0.08], sprite: { shape: 'circle', softness: 0.3 } } },
  pillar: { group: 'stream', about: 'A column of light shoots straight up from the floor for 0.6 s.', layer: {
    count: 0, rate: 60, emit_for: 0.6, anchor: 'floor', direction: 'up', spread: 3, spawn_shape: 'disc', spawn_radius: 0.25,
    speed: [4, 7], lifetime: [0.4, 0.6], size: [0.04, 0.08], orient: 'velocity', stretch: 3,
    sprite: { shape: 'circle', softness: 0.6 } } },
  bolt: { group: 'tracer', about: 'One bright streak about a metre long that flies to the hit.', layer: {
    count: 1, travel: true, orient: 'velocity', stretch: 0.6, size: 0.04, core: 0.7, sprite: { shape: 'circle', softness: 0.5 } } },
  beam: { group: 'tracer', about: 'A faint line of specks along the whole shot, drifting apart in 0.25 s.', layer: {
    count: 8, spawn_shape: 'line', direction: 'all', speed: [0.05, 0.2], lifetime: [0.15, 0.25], size: [0.015, 0.03],
    alpha_over_life: [[0, 0.7], [1, 0]], sprite: { shape: 'circle', softness: 0.6 } } },
  muzzle_flame: { group: 'muzzle', about: 'Three ragged flame tongues bursting out along the barrel, gone in 0.09 s.', layer: {
    count: 3, direction: 'shot', spread: 18, ahead: 0.2, speed: [1, 2], lifetime: 0.09, size: [0.1, 0.16],
    orient: 'velocity', stretch: 1.9, color: ['#FFF2B0', '#FFB030', '#FF5010'],
    sprite: { shape: 'flame', roundness: 0.35, edge_noise: 0.4 } } },
  muzzle_pop: { group: 'muzzle', about: 'One flare at the muzzle for 0.035 s: the flash frame.', layer: {
    count: 1, speed: 0, spread: 0, spawn_radius: 0, lifetime: 0.035, size: 0.25, color: '#FFE7A0',
    sprite: { shape: 'flare', points: 6, roundness: 0.35 } } },
  muzzle_glow: { group: 'muzzle', about: 'A soft orange halo around the muzzle for 0.08 s.', layer: {
    count: 1, speed: 0, spread: 0, spawn_radius: 0, lifetime: 0.08, size: 0.25, color: '#FF9A3A',
    sprite: { shape: 'circle', softness: 1 } } },
  muzzle_sparks: { group: 'muzzle', about: 'Short sparks spat out in a cone.', layer: {
    count: 30, direction: 'shot', spread: 30, speed: [3, 6], gravity: 0.5, lifetime: [0.1, 0.25], size: [0.007, 0.014],
    orient: 'velocity', stretch: 0.7, color: ['#FFF0B0', '#FF8A20'], sprite: { shape: 'circle', softness: 0.3 } } },
  muzzle_smoke: { group: 'muzzle', about: 'A wisp of grey smoke for most of a second.', layer: {
    count: 2, direction: 'shot', spread: 20, speed: [0.2, 0.5], gravity: -0.2, drag: 0.4, lifetime: [0.6, 0.9],
    size: [0.06, 0.12], size_over_life: [[0, 0.6], [1, 1.44]], color: '#8A8A8A', blend: 'solid',
    alpha_over_life: [[0, 0], [0.1, 0.35], [1, 0]], sprite: { shape: 'circle', softness: 1, edge_noise: 0.4 } } },
  hit_flash: { group: 'hit', about: 'A sharp four-pointed flare at the hit for 0.05 s.', layer: {
    count: 1, direction: 'normal', speed: 0, spread: 0, spawn_radius: 0, lifetime: 0.05, size: 0.25, color: '#FFF4C0',
    sprite: { shape: 'flare', points: 4, roundness: 0.3 } } },
  ricochet: { group: 'hit', about: 'A spray of short sparks bouncing off the surface.', layer: {
    count: 10, direction: 'reflect', spread: 35, speed: [3, 6], gravity: 1, bounce: true, lifetime: [0.15, 0.35],
    size: [0.008, 0.016], orient: 'velocity', stretch: 1, color: ['#FFF0B0', '#FF9030'], sprite: { shape: 'circle', softness: 0.3 } } },
  chips: { group: 'hit', about: 'A few solid chips knocked out, tumbling down.', layer: {
    count: 6, direction: 'normal', spread: 50, speed: [1.5, 3], gravity: 1.5, lifetime: [0.4, 0.6], size: [0.015, 0.03],
    spin_speed: [-540, 540], color: '#5A544C', color_variation: 0.3, blend: 'solid', sprite: { shape: 'shard', softness: 0.05 } } },
  puff: { group: 'hit', about: 'A little cloud of dust that swells and fades. Solid grey.', layer: {
    count: 3, direction: 'normal', spread: 40, speed: [0.3, 0.8], drag: 0.5, lifetime: [0.4, 0.6], size: [0.12, 0.25],
    color: '#9A9690', color_variation: 0.2, blend: 'solid', alpha_over_life: [[0, 0.6], [1, 0]],
    sprite: { shape: 'circle', softness: 1, edge_noise: 0.3 } } },
  slash: { group: 'hit', about: 'One or two bright slashes across the hit for 0.08 s.', layer: {
    count: 2, direction: 'normal', speed: 0, spread: 0, spawn_radius: 0.02, lifetime: 0.08, size: [0.15, 0.25],
    sprite: { shape: 'streak', softness: 0.2 } } },
  blast: { group: 'blast', about: 'A spiky flare of fire filling the blast at once, shrinking away in 0.35 s.', layer: {
    anchor: 'center', count: 1, speed: 0, spread: 0, spawn_radius: 0, lifetime: 0.35, size: 3,
    size_over_life: [[0, 0.5], [0.15, 1], [1, 0.2]], color: ['#FFF0C0', '#FFA030', '#C03010'], core: 0.7,
    sprite: { shape: 'flare', points: 8, roundness: 0.5 } } },
  blast_rays: { group: 'blast', about: 'Streaks of fire shooting out every way in 0.2 s.', layer: {
    count: 24, direction: 'all', speed: [8, 14], lifetime: 0.2, size: [0.04, 0.08], orient: 'velocity', stretch: 1.2,
    color: ['#FFE6A0', '#FF8A20'], sprite: { shape: 'circle', softness: 0.4 } } },
  fireball: { group: 'blast', about: 'Big rolling puffs of fire, yellow to dark red, gone in 0.8 s.', layer: {
    count: 8, direction: 'all', spawn_shape: 'sphere', spawn_radius: 0.6, speed: [1, 2], drag: 0.6, gravity: -0.2,
    turbulence: 0.5, lifetime: [0.6, 0.8], size: [1, 1.6], size_over_life: [[0, 0.5], [0.3, 1.19], [1, 0.8]],
    color: ['#FFE070', '#FF7A1A', '#8A1A08'], color_variation: 0.2, sprite: { shape: 'circle', softness: 0.8, edge_noise: 0.5 } } },
  blast_ring: { group: 'blast', about: 'A ring on the floor that runs out to the blast edge (6 m across) in 0.2 s.', layer: {
    anchor: 'floor', orient: 'floor', count: 1, speed: 0, spread: 0, spawn_radius: 0, lifetime: 0.45, size: 6,
    size_over_life: [[0, 0.1], [0.45, 1], [1, 1.05]], color: '#FFB060', random_rotation: false,
    sprite: { shape: 'ring', roundness: 0.25, softness: 0.3 } } },
};
export const TH_TEMPLATE_NAMES = Object.keys(TH_TEMPLATES);

// The guide's advice per effect, condensed: shown beside the editor.
export const TH_EFFECT_TIPS = {
  player_death: 'A hero of 1 to 2 m in the first 0.3 s, a kill sign that reads at a glance (a drawn shape over the body, a mark on the floor, or a burst that is the symbol), 1 to 3 support layers, 0.6 to 3 s in all. Keep the team colour in a strong layer.',
  bullet_tracer: 'A bolt (a streak that flies there) or a beam (specks along the line), or both. Thin and quick. Keep the shotgun, SMG and minigun light: the shotgun fires ten tracers a shot.',
  muzzle_flash: 'A flash frame of 0.2 to 0.5 m for 0.03 to 0.06 s, something reaching 0.2 to 0.4 m out of the barrel, then 25 to 40 specks of about 1 cm. Aim along the shot.',
  bullet_impact: 'A filled flash of 0.15 to 0.3 m for about 0.05 s, then 15 to 30 bits of 1 to 4 cm gone in 0.5 s. Aim normal or reflect, never shot.',
  body_hit: 'A flash or glow up to 0.4 m for under 0.1 s, then 15 to 30 bits gone in 0.4 s. Never the death\'s signature shape.',
  explosion: 'A filled hero of 2 to 3 m within 0.2 s, pieces of 5 to 15 cm thrown out, and something reaching the blast edge within 0.3 s (a floor ring 6 m across). Faded by 1.5 s.',
  rocket_trail: 'rate 10 to 30 a second and rate_per_metre 6 to 12, direction back, a little speed. Particles live 0.3 to 1.5 s.',
  rocket_ignition: 'A flash frame and a puff, thrown back. Gone within 0.5 s.',
};
