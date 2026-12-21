// ---------------------------------------------------------------------------
// themestarters.js — OpsForge's own starter themes
// ---------------------------------------------------------------------------
// Complete themes to start from or take apart, written for OpsForge. Each one
// passes the theme check with no warnings (a test holds that). Headless: no
// three.js, so the tests and the wizard can read them.
// ---------------------------------------------------------------------------

export const THEME_STARTERS = [
  { id: 'blank', name: 'Blank', note: 'Version 1 and nothing else. Add effects and surfaces as you go.',
    theme: { version: 1, name: 'New theme', description: '' } },
  { id: 'ember', name: 'Ember', note: 'Warm fire: flares, rising embers and a scorch ring on a death; orange tracers; a smoky rocket.',
    theme: { version: 1, name: 'Ember', description: 'Fire and embers.',
      colors: { hot: '#FFE29A', flame: '#FF7A1A', ash: '#3A3430' },
      shapes: { burst: { parts: [{ add: 'star', size: 0.9, points: 8, inner: 0.35 }, { cut: 'circle', size: 0.28 }] } },
      effects: {
        player_death: { layers: [
          { template: 'blast', anchor: 'chest', size: 1.4, color: ['hot', 'team', 'flame'], sprite: { shape: 'burst', edge_noise: 0.4 } },
          { template: 'embers', color: ['hot', 'team'] },
          { template: 'shockwave', color: 'team' }] },
        bullet_tracer: { layers: [{ template: 'bolt', color: ['hot', 'flame'] }] },
        muzzle_flash: { layers: [{ template: 'muzzle_pop', color: 'hot' }, { template: 'muzzle_flame' }] },
        bullet_impact: { layers: [{ template: 'hit_flash', color: 'hot' }, { template: 'chips', color: 'ash' }] },
        body_hit: { layers: [{ template: 'hit_flash', color: 'team' }, { template: 'muzzle_sparks', direction: 'normal', count: 16, color: ['hot', 'team'] }] },
        explosion: { layers: [{ template: 'fireball' }, { template: 'blast_rays' }, { template: 'blast_ring', color: 'flame' }] },
        rocket_trail: { layers: [{ count: 0, rate: 20, rate_per_metre: 8, direction: 'back', spread: 25, speed: [0.2, 0.5], drag: 0.4, gravity: -0.1,
          lifetime: [0.6, 1], size: [0.12, 0.2], size_over_life: [[0, 0.5], [1, 1.5]], color: ['flame', 'ash'], blend: 'solid',
          alpha_over_life: [[0, 0.8], [1, 0]], sprite: { shape: 'circle', softness: 1 } }] },
      },
      surfaces: { gun: { parts: { frame: { finish: 'metal', color: '#2B2624', shine: 0.6 } }, edge: '#FF7A1A', edge_amount: 0.3 },
        kill_confirm: { colors: ['#FFB040'] } } } },
  { id: 'neon', name: 'Neon grid', note: 'Cyan and magenta light: a death that implodes into a chevron, thin beams, holograms in the same colours.',
    theme: { version: 1, name: 'Neon grid', description: 'Bright lines on dark metal.',
      colors: { cyan: '#30E8FF', pink: '#FF3CC8' },
      shapes: { chevron: { parts: [
        { add: 'line', from: [-0.6, -0.3], to: [0, 0.35], width: 0.16 },
        { add: 'line', from: [0.6, -0.3], to: [0, 0.35], width: 0.16 }] } },
      effects: {
        player_death: { layers: [
          { template: 'implode', color: 'team' },
          { count: 1, speed: 0, spread: 0, spawn_radius: 0, lift: 0.55, lifetime: 0.9, size: 0.6, random_rotation: false,
            size_over_life: [[0, 0.3], [0.15, 1], [1, 0.9]], alpha_over_life: [[0, 1], [0.7, 1], [1, 0]], color: 'team', core: 0.4,
            sprite: { shape: 'chevron', softness: 0.1 } },
          { template: 'pillar', color: ['team', 'pink'] }] },
        bullet_tracer: { layers: [{ template: 'beam', color: 'team' }, { template: 'bolt', color: 'cyan' }] },
        muzzle_flash: { layers: [{ template: 'muzzle_pop', color: 'pink' }, { template: 'muzzle_sparks', color: ['cyan', 'pink'] }] },
        bullet_impact: { layers: [{ template: 'slash', color: 'cyan' }, { template: 'ricochet', color: ['cyan', 'pink'] }] },
        body_hit: { layers: [{ template: 'hit_flash', color: 'team', sprite: { shape: 'square', roundness: 0.2 } }] },
        explosion: { layers: [{ template: 'blast', color: ['#FFFFFF', 'cyan', 'pink'] }, { template: 'blast_ring', color: 'pink' }] },
      },
      surfaces: {
        gun: { parts: { frame: { finish: 'metal', color: '#1A1D24', shine: 0.8 }, grip: { finish: 'lacquer', color: '#2A1030' } },
          counter: { digits: '#30E8FF', screen: '#06121A' }, edge: '#FF3CC8', edge_amount: 0.5 },
        gun_hologram: { colors: ['#30E8FF', '#0A5A70', '#FF3CC8'] },
        kill_confirm: { colors: ['#FF3CC8'] } } } },
  { id: 'frost', name: 'Frost', note: 'Ice: a burst of shards and falling snow petals, white-blue impacts, lacquered white guns with a speckle.',
    theme: { version: 1, name: 'Frost', description: 'Cold and bright.',
      colors: { ice: '#CFF4FF', deep: '#3C8DCC' },
      shapes: { flake: { parts: [
        { add: 'line', from: [0, -0.85], to: [0, 0.85], width: 0.12 },
        { add: 'line', from: [-0.74, -0.42], to: [0.74, 0.42], width: 0.12 },
        { add: 'line', from: [-0.74, 0.42], to: [0.74, -0.42], width: 0.12 },
        { add: 'circle', size: 0.3 }] } },
      patterns: { rime: { tile: 0.08, blocks: [{ add: 'speckle', size: 0.002, density: 0.5, color: '#9BD3F0' }, { add: 'sandblast' }] } },
      effects: {
        player_death: { layers: [
          { template: 'flash', color: ['ice', 'team'], size: 1.2, sprite: { shape: 'flake', softness: 0.1 } },
          { template: 'shards', direction: 'all', color: ['ice', 'team'], blend: 'glow', size: [0.08, 0.22] },
          { template: 'rain', color: 'ice', sprite: { shape: 'petal', points: 6, softness: 0.1 } }] },
        bullet_tracer: { layers: [{ template: 'bolt', color: 'ice' }] },
        bullet_impact: { layers: [{ template: 'hit_flash', color: 'ice' }, { template: 'chips', color: 'deep', blend: 'glow' }] },
        body_hit: { layers: [{ template: 'puff', color: 'team', blend: 'glow' }] },
      },
      surfaces: { gun: { parts: { frame: { finish: 'lacquer', color: '#E8F4FA', shine: 0.7, pattern: 'rime' }, magazine: { finish: 'metal', color: '#3C8DCC' } } },
        kill_confirm: { colors: ['#9BEAFF'] } } } },
];

/** A theme name that is free in `themes`. */
export function tuFreeName(themes, base) {
  const stem = String(base || 'theme').replace(/[^A-Za-z0-9 _-]+/g, '').trim() || 'theme';
  if (!themes?.[stem]) return stem;
  for (let i = 2; ; i++) if (!themes[`${stem} ${i}`]) return `${stem} ${i}`;
}
