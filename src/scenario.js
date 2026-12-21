// ---------------------------------------------------------------------------
// scenario.js — does a Spatial Ops scenario fit this map?
// ---------------------------------------------------------------------------
// A scenario (Spatial Ops 1.7) is one JSON file the Manager loads for a
// session. It is the Manager's business, not the map's, except for two things
// the map decides, and those are what this module checks:
//
//   modes   A scenario's sections are keyed by rule set id. A map plays a mode
//           only when it holds that mode's objectives (MODE_REQUIREMENTS).
//   labels  A bot spawn may be placed `"position": "label"` around every
//           object carrying a label. The Manager checks, per mode, the labels
//           of every `spawnBot` in any trigger plus those of that mode's waves,
//           and will not offer the scenario for a map where one of them is on
//           no object the mode keeps. Each mode drops some object types when
//           it loads a map (MODE_DROPS below), and a label on a dropped object
//           does not count.
//
// That is the Manager's rule, from its own scenario authoring guide.
// This does not validate the rest of the file (the Manager does, in full, when
// the file is added); it reads only what it needs and ignores everything else.
// No three.js, no DOM: the panel, the tests and the assistant share it.
// ---------------------------------------------------------------------------

import { MODE_REQUIREMENTS, missingRequirements } from './rules.js';

export const SCENARIO_MAX_BYTES = 1048576; // the Manager refuses a file over 1 MB

/** What each mode drops when it loads a map (the Manager's scenario guide). */
export const MODE_DROPS = {
  Survival: ['CaptureFlagSpawnTeam1', 'CaptureFlagSpawnTeam2', 'DominationZoneA', 'DominationZoneB',
    'DominationZoneC', 'PlayerSpawnZoneTeam1', 'PlayerSpawnZoneTeam2', 'Jumbotron', 'DamageBoxTeam1', 'DamageBoxTeam2'],
  FreeForAll: ['CaptureFlagSpawnTeam1', 'CaptureFlagSpawnTeam2', 'DominationZoneA', 'DominationZoneB',
    'DominationZoneC', 'PlayerSpawnZoneTeam1', 'PlayerSpawnZoneTeam2', 'Jumbotron', 'DamageBoxTeam1',
    'DamageBoxTeam2', 'EnemySpawnPoint'],
  TeamDeathMatch: ['CaptureFlagSpawnTeam1', 'CaptureFlagSpawnTeam2', 'DominationZoneA', 'DominationZoneB',
    'DominationZoneC', 'EnemySpawnPoint'],
  CaptureTheFlag: ['DominationZoneA', 'DominationZoneB', 'DominationZoneC', 'EnemySpawnPoint'],
  Domination: ['CaptureFlagSpawnTeam1', 'CaptureFlagSpawnTeam2', 'EnemySpawnPoint'],
};

const MODE_IDS = Object.keys(MODE_REQUIREMENTS);

/**
 * Read a scenario file's text. Lenient where the Manager is lenient (it
 * tolerates comments and trailing commas; this tolerates neither, and says
 * so), strict about the shape it needs. Throws an Error with a reason.
 */
export function parseScenario(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('That file is empty.');
  if (text.length > SCENARIO_MAX_BYTES) throw new Error('That file is over 1 MB, which the Manager refuses.');
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`That is not plain JSON (${e.message}). The Manager is more forgiving, but check the file.`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('A scenario file is one JSON object.');
  if (data.version !== 1) throw new Error(`Scenario version ${JSON.stringify(data.version)}; 1.7 reads version 1.`);
  if (data.modes != null && (typeof data.modes !== 'object' || Array.isArray(data.modes))) {
    throw new Error('"modes" must be an object keyed by mode.');
  }
  for (const k of Object.keys(data.modes || {})) {
    if (!MODE_IDS.includes(k)) throw new Error(`"${k}" is not a mode (${MODE_IDS.join(', ')}).`);
  }
  return data;
}

const scenarioText = (v) => (typeof v === 'string' ? v : '');
const isLabelPlacement = (o) => o && typeof o === 'object' && o.position === 'label' && scenarioText(o.label);

/** Labels a wave block places bots around: its own entries and their bot groups. */
function waveLabels(waves) {
  const out = new Set();
  if (!waves || typeof waves !== 'object') return out;
  const entries = [waves.base, ...Object.values(waves.waves || {})];
  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    if (isLabelPlacement(e)) out.add(e.label);
    for (const g of Array.isArray(e.botGroups) ? e.botGroups : []) if (isLabelPlacement(g)) out.add(g.label);
  }
  return out;
}

/**
 * Labels the triggers need on the map, in every mode: each spawnBot placed
 * around a label, and each setMapObject that sets a labelled object's health
 * (one that sets only the sound need not find its label).
 */
function triggerLabels(triggers) {
  const out = new Set();
  for (const t of Array.isArray(triggers) ? triggers : []) {
    for (const a of Array.isArray(t?.actions) ? t.actions : []) {
      if (a?.action === 'spawnBot' && isLabelPlacement(a)) out.add(a.label);
      if (a?.action === 'setMapObject' && scenarioText(a.label) && a.health !== undefined) out.add(a.label);
    }
  }
  return out;
}

/**
 * Labels that only set damage boxes' sound: the scenario's mapObjects block and
 * any sound-only setMapObject. The Manager never checks these against the map;
 * a missing one silences nothing. Reported so the editor can say so.
 */
export function scenarioSoundLabels(scenario) {
  const out = new Set();
  for (const e of Array.isArray(scenario?.mapObjects) ? scenario.mapObjects : []) if (scenarioText(e?.label)) out.add(e.label);
  for (const t of Array.isArray(scenario?.triggers) ? scenario.triggers : []) {
    for (const a of Array.isArray(t?.actions) ? t.actions : []) {
      if (a?.action === 'setMapObject' && scenarioText(a.label) && a.health === undefined) out.add(a.label);
    }
  }
  return [...out].sort();
}

/**
 * Which labels the scenario needs in each mode, as the Manager counts them:
 * every trigger's, plus that mode's waves'. `{ [mode]: string[] }` for the
 * modes the file has a section for, or for every mode if it has none.
 */
export function scenarioLabelNeeds(scenario) {
  const fromTriggers = triggerLabels(scenario.triggers);
  const sections = scenario.modes && Object.keys(scenario.modes).length ? Object.keys(scenario.modes) : MODE_IDS;
  const out = {};
  for (const mode of sections) {
    const need = new Set(fromTriggers);
    for (const l of waveLabels(scenario.modes?.[mode]?.waves)) need.add(l);
    out[mode] = [...need].sort();
  }
  return out;
}

/**
 * Check a scenario against a map's objects (`[{ type, props }]`, the shape
 * parseMap and the editor both have). For each mode the scenario is for:
 *   { mode, playable, missing: [objective labels], labels: [{ label, count, dropped }] }
 * where `count` is how many objects the mode keeps carry the label, and
 * `dropped` how many more carry it on objects the mode drops. `fits` is true
 * only when every listed mode is playable with every label found.
 */
export function checkScenario(scenario, objects) {
  const present = new Set((objects || []).map((o) => o.type));
  const needs = scenarioLabelNeeds(scenario);
  const modes = Object.entries(needs).map(([mode, labels]) => {
    const drops = new Set(MODE_DROPS[mode] || []);
    const rows = labels.map((label) => {
      let count = 0;
      let dropped = 0;
      for (const o of objects || []) {
        if (o.props?.label !== label) continue;
        if (drops.has(o.type)) dropped++;
        else count++;
      }
      return { label, count, dropped };
    });
    const missing = missingRequirements(mode, present);
    return { mode, playable: !missing.length, missing, labels: rows };
  });
  // The Manager offers a scenario for the mode being played, so it fits this
  // map when there is at least one mode the map plays with every label found.
  for (const m of modes) m.fits = m.playable && m.labels.every((l) => l.count > 0);
  const sectioned = !!(scenario.modes && Object.keys(scenario.modes).length);
  const sound = scenarioSoundLabels(scenario).map((label) => ({
    label,
    boxes: (objects || []).filter((o) => o.props?.label === label && /^DamageBox/.test(o.type)).length,
  }));
  return {
    name: scenarioText(scenario.name) || scenarioText(scenario.id) || 'Scenario',
    sectioned,
    modes,
    sound,
    fits: modes.some((m) => m.fits),
  };
}
