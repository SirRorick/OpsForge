// ---------------------------------------------------------------------------
// studio.js — the scenario & theme studio
// ---------------------------------------------------------------------------
// The editor's second workspace. "Map" is the map editor; "Studio" (the scenario & theme studio)
// takes the window over: the scenario's steps down the left, and on the right
// the map, the effects bench, the guns on their turntable, or the play test.
// The steps are scenariobuilder.js's, run by scenarioui.js's workspace; this
// adds the studio's own (Themes, Look with the damage box sounds, Try it)
// between Events and Review, and switches the right-hand side to whatever is
// being edited.
//
// Top-level names start `std` (the bundle is one scope).
// ---------------------------------------------------------------------------

import { createThemeStage } from './themestage.js';
import { renderThemesSection, renderLookSection } from './themeui.js';
import { THEME_STARTERS } from './themestarters.js';
import { createScenarioBuilder } from './scenariobuilder.js';
import { createPlayTest } from './playtest.js';
import { checkTheme } from './themecheck.js';
import { SCN_MODES, SCN_TEAM_MODES, SCN_ARENA_BOTS, SCN_MANAGER_LATEST } from './scenarioschema.js';
import { checkScenario } from './scenario.js';
import { SW_ACTION, SW_BOT, SW_TEAM_NAME } from './scenariowords.js';

const STD_MODE_NAME = Object.fromEntries(SCN_MODES.map((m) => [m.id, m.name]));
const STD_PER_WORDS = { character: 'each player and bot', team: 'each team', match: 'the whole match' };
const STD_LOG_CLASS = { event: 'ev', ran: 'ran', failed: 'bad', skip: 'skip', wait: 'wait', counter: 'ctr', state: 'st', match: 'st', round: 'st', wave: 'st', warn: 'bad' };

const stdEl = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === 'style') el.style.cssText = v;
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
};

/**
 * `deps`: { $, vp, scn (the scenario workspace), toast, resize(), mapObjects() }.
 */
/**
 * The layer being edited, for the bench: its number as the person sees it
 * (`layer`) and its place among the layers the game plays (`slot`), which
 * skips an entry that is not a layer at all.
 */
function stdFocus(theme, effect, layer) {
  if (!effect) return null;
  const list = theme && typeof theme === 'object' ? theme.effects?.[effect]?.layers : null;
  if (!Array.isArray(list) || !Number.isInteger(layer) || layer < 0 || layer >= list.length) return { effect, layer: null };
  const isLayer = (L) => L !== null && typeof L === 'object' && !Array.isArray(L);
  return { effect, layer, slot: isLayer(list[layer]) ? list.slice(0, layer).filter(isLayer).length : null };
}

export function createStudio(deps) {
  const { $, vp, scn, toast } = deps;
  const st = {
    on: false, tab: 'map', stage: null, sel: { theme: null, tab: 'effects', effect: null, layer: 0, shape: null, pattern: null, surface: 'gun' },
    play: { mode: null, team: 1, bots: { 1: 1, 2: 2 }, lobbyBot: 'SMG', last: null, filter: 'all' }, edHome: null,
  };
  let play = null;

  // ---- the page's pieces -----------------------------------------------------------
  const stage = $('stage');
  const tabs = stdEl('div', { id: 'studio-tabs', className: 'seg', hidden: true });
  const host = stdEl('div', { id: 'theme-stage', hidden: true });
  stage.append(host, tabs);

  function renderTabs() {
    const list = [['map', 'Your map'], ['effects', 'Effects'], ['guns', 'Guns & gear'], ['play', 'Try it ▶']];
    tabs.replaceChildren(...list.map(([k, l]) => stdEl('button', { type: 'button', className: 'btn' + (k === st.tab ? '' : ' ghost') + (k === 'play' ? ' accent' : ''), onclick: () => setTab(k) }, l)));
  }
  function ensureStage() {
    if (!st.stage) {
      st.stage = createThemeStage(host, { vp });
      pushTheme();
    }
    return st.stage;
  }
  function setTab(k, { go = true } = {}) {
    st.tab = k;
    renderTabs();
    if (k === 'effects' || k === 'guns') {
      const s = ensureStage();
      if (s.view !== k) s.setView(k);
      s.show();
    } else {
      st.stage?.hide();
    }
    // The bench covers the map: drawing both would be paying for one unseen.
    vp.suspended = k === 'effects' || k === 'guns';
    if (k === 'play' && go) scn.go('playtest');
    deps.resize();
  }
  /** The theme being edited, checked, to the bench. */
  let pushQueued = false;
  function pushTheme() {
    if (pushQueued) return;
    pushQueued = true;
    requestAnimationFrame(() => {
      pushQueued = false;
      if (!st.stage) return;
      const doc = scn.api.doc;
      const themes = doc && typeof doc.themes === 'object' && !Array.isArray(doc.themes) ? doc.themes : {};
      const name = st.sel.theme && themes[st.sel.theme] ? st.sel.theme : (typeof doc?.theme === 'string' && themes[doc.theme] ? doc.theme : Object.keys(themes)[0]);
      st.stage.setTheme(name ? checkTheme(themes[name]) : null, name || null);
      st.stage.setFocus(stdFocus(themes[name], st.sel.effect, st.sel.layer));
    });
  }

  // ---- in and out -------------------------------------------------------------------
  function enter() {
    if (st.on) return;
    if (vp.previewing) vp.exitPreview();
    st.on = true;
    const ed = $('scn-editor');
    st.edHome = { parent: ed.parentNode, next: ed.nextSibling };
    $('app').insertBefore(ed, stage);
    document.documentElement.classList.add('studio');
    tabs.hidden = false;
    renderTabs();
    scn.setStudio(true);
    setTab(st.tab === 'play' ? 'map' : st.tab);
    $('b-studio')?.classList.add('on');
    $('b-ws-map')?.classList.remove('on');
    deps.resize();
  }
  function leave() {
    if (!st.on) return;
    if (play?.running) play.stop();
    st.on = false;
    st.stage?.hide();
    vp.suspended = false;
    vp.invalidate();
    tabs.hidden = true;
    document.documentElement.classList.remove('studio');
    const ed = $('scn-editor');
    if (st.edHome) st.edHome.parent.insertBefore(ed, st.edHome.next);
    scn.setStudio(false);
    $('b-studio')?.classList.remove('on');
    $('b-ws-map')?.classList.add('on');
    deps.resize();
  }

  // ---- a scenario that only restyles ----------------------------------------------------------
  /** Start a scenario that only changes the look: one of OpsForge's starter themes, worn by everyone. */
  function startRestyle() {
    if (!st.on) enter();
    const s = THEME_STARTERS.find((x) => x.id === 'ember') || THEME_STARTERS[0];
    const name = s.theme.name || s.name;
    st.sel.theme = name;
    const doc = { version: 1, id: 'my-look', name: 'My look', themes: { [name]: JSON.parse(JSON.stringify(s.theme)) }, theme: name };
    scn.openGenerated(JSON.stringify(doc, null, 2), 'themes');
    toast('A scenario that only changes the look. Change this theme, or add another starter under Themes.');
  }

  // ---- damage boxes (the mapObjects block) ------------------------------------------------
  function renderDamage(body, api) {
    const d = api.doc;
    const f = api.form;
    const boxes = deps.mapObjects().filter((o) => /^DamageBox/.test(o.type));
    const labels = [...new Set(boxes.map((o) => o.props?.label).filter((l) => typeof l === 'string' && l))].sort();
    const list = Array.isArray(d.mapObjects) ? d.mapObjects : [];
    const tidy = () => { if (list.length) d.mapObjects = list; else delete d.mapObjects; };
    body.append(f.el('h4', {}, 'Damage box sounds'));
    const older = api.manager < SCN_MANAGER_LATEST;
    if (older && !list.length) {
      body.append(f.el('p', { className: 'hint' }, 'The earlier Manager (About → More settings) does not take damage box sounds, so there is nothing to set here.'));
      return;
    }
    body.append(f.el('p', { className: 'hint' }, 'Whether damage boxes play their warning sound, which only the other team hears. A box follows the line for its label, else the line for every other box, else the map\'s own setting (the inspector\'s "Plays its warning sound"). An event ("Change crates or damage boxes") can change it during the match.'),
      f.el('p', { className: 'hint' }, boxes.length ? `This map has ${boxes.length} damage box${boxes.length === 1 ? '' : 'es'}${labels.length ? `, labelled ${labels.join(', ')}` : ', none of them labelled'}.` : 'This map has no damage boxes; these lines apply on maps that have some.'));
    if (older) body.append(f.el('p', { className: 'hint bad' }, 'The earlier Manager (About → More settings) refuses these lines: remove them, or choose the newer Manager.'));
    list.forEach((e, i) => {
      if (!e || typeof e !== 'object') return;
      // One line may leave the label out (every other box), and each label has one line.
      const taken = new Set(list.filter((x, j) => j !== i && x && typeof x === 'object').map((x) => x.label ?? ''));
      const which = e.label === undefined ? '' : labels.includes(e.label) ? e.label : '__typed';
      const opts = [...(taken.has('') ? [] : [['', 'Every other box']]), ...labels.filter((l) => !taken.has(l) || l === e.label).map((l) => [l, `Boxes labelled "${l}"`]), ['__typed', 'Boxes with another label…']];
      const typed = f.el('input', { type: 'text', value: which === '__typed' ? e.label : '', placeholder: 'label', hidden: which !== '__typed', style: 'width:120px' });
      typed.oninput = () => { if (typed.value) e.label = typed.value; api.commit(); };
      const who = f.select(opts, which, (v) => {
        if (v === '__typed') { e.label = typed.value || 'label'; typed.hidden = false; typed.value = e.label; typed.focus(); api.commit(); return; }
        if (v) e.label = v; else delete e.label;
        api.commit({ rerender: true });
      });
      const sound = f.select([['true', 'Play the warning sound'], ['false', 'Stay silent']], String(e.sound !== false), (v) => { e.sound = v === 'true'; api.commit(); });
      body.append(f.el('div', { className: 'scn-item' }, f.el('div', { className: 'scn-params' }, who, typed, sound,
        f.removeBtn(() => { list.splice(i, 1); tidy(); api.commit({ rerender: true }); }))));
    });
    const used = new Set(list.map((x) => x?.label ?? ''));
    const free = !used.has('') ? undefined : labels.find((l) => !used.has(l));
    if (!used.has('') || free !== undefined || !labels.length) {
      body.append(f.addBtn('+ A line', () => { list.push(used.has('') ? { label: free ?? 'label', sound: false } : { sound: false }); tidy(); api.commit({ rerender: true }); }));
    }
  }

  // ---- the play test ------------------------------------------------------------------------
  function playableModes(d) {
    let fit = null;
    try { fit = checkScenario(d, deps.mapObjects()); } catch { /* none */ }
    const sectioned = d.modes && typeof d.modes === 'object' ? Object.keys(d.modes).filter((m) => STD_MODE_NAME[m]) : [];
    const mapCan = new Set((fit?.modes || []).filter((m) => m.playable).map((m) => m.mode));
    const list = (sectioned.length ? sectioned : SCN_MODES.map((m) => m.id));
    return { list, mapCan };
  }
  function renderPlay(body, api) {
    const d = api.doc;
    const f = api.form;
    const { list, mapCan } = playableModes(d);
    if (!list.includes(st.play.mode)) st.play.mode = list.find((m) => mapCan.has(m)) || list[0];
    const mode = st.play.mode;
    const team = SCN_TEAM_MODES.includes(mode) && mode !== 'Survival';
    body.append(f.el('h3', { className: 'sb-title' }, 'Try it on this map'),
      f.el('p', { className: 'hint' }, 'Play this scenario on this map, in the browser: the rules, events, scoring, rounds and waves run as the Manager\'s guide describes them, and the effects are drawn in each player\'s theme. Bots walk the map\'s bot grid. How strong bots are, reload times and the objective timings are OpsForge\'s stand-ins, not the game\'s numbers.'));
    const row = f.el('div', { className: 'scn-params' },
      f.el('label', { className: 'scn-f inline' }, f.el('span', {}, 'Mode'), f.select(list.map((m) => [m, `${STD_MODE_NAME[m]}${mapCan.has(m) ? '' : ' (this map cannot play it)'}`]), mode, (v) => { st.play.mode = v; api.rerender(); })));
    if (team) row.append(f.el('label', { className: 'scn-f inline' }, f.el('span', {}, 'You play for'), f.select([[1, SW_TEAM_NAME[1]], [2, SW_TEAM_NAME[2]]], st.play.team, (v) => { st.play.team = Number(v); })));
    if (mode !== 'Survival') {
      for (const t of team ? [1, 2] : [1]) {
        const n = f.el('input', { type: 'number', min: 0, max: 9, value: st.play.bots[t] ?? 0, style: 'width:60px' });
        n.oninput = () => { st.play.bots[t] = Math.max(0, Math.min(9, Number(n.value) || 0)); };
        n.onchange = () => api.rerender();
        row.append(f.el('label', { className: 'scn-f inline' }, f.el('span', {}, team ? `Lobby bots on the ${SW_TEAM_NAME[t].toLowerCase()}` : 'Lobby bots'), n));
      }
      // The kind only matters once there is a lobby bot to be one.
      if (Object.entries(st.play.bots).some(([t, v]) => v > 0 && (team || t === '1'))) {
        row.append(f.el('label', { className: 'scn-f inline' }, f.el('span', {}, 'They are'), f.select(SCN_ARENA_BOTS.filter((b) => b !== 'Helicopter' && b !== 'Drone').map((b) => [b, `${SW_BOT[b] || b}s`]), st.play.lobbyBot, (v) => { st.play.lobbyBot = v; })));
      }
    }
    body.append(row);
    const nav = !!(vp.navMask && vp.navGrid && vp.navMask.some?.((x) => x));
    if (!nav) body.append(f.el('p', { className: 'hint bad' }, 'This map has no bot grid: bots will stand still, and the game would not place ground NPCs. Paint one in the Map tab (Map → Bot grid).'));
    if (!mapCan.has(mode)) body.append(f.el('p', { className: 'hint bad' }, `The map is missing what ${STD_MODE_NAME[mode]} needs; it will play, but the Manager would not offer it here.`));
    body.append(f.el('div', { className: 'scn-actions' },
      f.el('button', { type: 'button', className: 'btn accent', onclick: () => startPlay(api) }, play?.running ? 'Restart the play test' : 'Start the play test'),
      f.el('span', { className: 'hint' }, 'Enter starts the match from the lobby; Esc comes back here.')));
    body.append(f.el('details', {}, f.el('summary', {}, 'Keys'),
      f.el('p', { className: 'hint' }, 'Arrows or WASD walk, the mouse looks, click shoots (hold for the SMG and the minigun), R reloads, E grabs from a weapon spawner, Q drops what you hold, 1–9 switch, Tab shows scores, L the scenario log, C crouches, Esc leaves.')));
    const last = st.play.last;
    if (last) {
      body.append(f.el('h4', {}, 'Last run'));
      body.append(f.el('div', { className: 'scn-result' },
        f.el('div', { className: 'sc-head ' + (last.result ? 'ok' : '') }, last.result ? last.result.text : 'Stopped before the match ended.'),
        f.el('div', { className: 'sc-line' }, `${STD_MODE_NAME[last.mode]}${last.mode === 'FreeForAll' ? '' : last.mode === 'Survival' ? ` · team score ${last.teamScores[1]}` : ` · ${SW_TEAM_NAME[1].toLowerCase()} ${last.teamScores[1]}, ${SW_TEAM_NAME[2].toLowerCase()} ${last.teamScores[2]}`}${last.rounds.length ? ` · ${last.rounds.length} round${last.rounds.length === 1 ? '' : 's'}` : ''}`),
        ...last.counters.map((c) => f.el('div', { className: 'sc-line' }, `Tally "${c.name}" (${STD_PER_WORDS[c.per] || c.per}): ${typeof c.value === 'object' ? JSON.stringify(c.value) : c.value}`))));
      const filt = f.el('div', { className: 'seg' }, [['all', 'Everything'], ['triggers', 'Your events only'], ['problems', 'What failed or waited']].map(([k, l]) =>
        f.el('button', { type: 'button', className: 'btn' + (st.play.filter === k ? '' : ' ghost'), onclick: () => { st.play.filter = k; api.rerender(); } }, l)));
      body.append(filt);
      const keep = (e) => st.play.filter === 'all' ? !e.quiet || e.kind !== 'event'
        : st.play.filter === 'triggers' ? ['ran', 'failed', 'wait'].includes(e.kind)
          : ['failed', 'skip', 'wait', 'warn'].includes(e.kind);
      const logBox = f.el('div', { className: 'std-log scroll' });
      for (const e of last.log.filter(keep).slice(-600)) {
        logBox.append(f.el('div', { className: `std-l ${STD_LOG_CLASS[e.kind] || ''}` },
          f.el('i', {}, e.clock != null ? `${Math.floor(e.clock / 60)}:${String(e.clock % 60).padStart(2, '0')}` : '—'), ' ', e.text,
          e.results?.length ? f.el('small', {}, ` → ${e.results.map((r) => `${SW_ACTION[r.action]?.label || r.action} ${r.ok ? '✓' : `✗ ${r.why || ''}`}${r.note ? ` (${r.note})` : ''}`).join(', ')}`) : ''));
      }
      body.append(logBox);
    }
  }
  function startPlay(api) {
    if (!play) {
      play = createPlayTest({
        vp, host: stage, toast,
        onLog: () => {},
        onEnd: (sum, { stopped } = {}) => { st.play.last = sum; if (stopped) { stage.classList.remove('playtesting'); if (st.on) { scn.go('playtest'); } } },
        onChange: () => {},
      });
    }
    const doc = api.doc;
    stage.classList.add('playtesting');
    setTab('map');
    play.start({ scenario: JSON.parse(JSON.stringify(doc || {})), mode: st.play.mode, team: st.play.team, bots: st.play.bots, lobbyBot: st.play.lobbyBot });
  }

  // ---- the sections --------------------------------------------------------------------------
  const ctx = {
    sel: st.sel,
    toast,
    preview(kind, a, b) {
      if (kind === 'effect') { ensureStage().setEffect(a, b); setTab('effects'); }
      else if (kind === 'item') { ensureStage().setItem(a, b); setTab('guns'); }
      else if (kind === 'theme') pushTheme();
    },
    /** The effect and layer being edited, so the bench can play that layer alone. */
    focus(effect, layer) {
      const doc = scn.api.doc;
      const theme = doc?.themes && typeof doc.themes === 'object' ? doc.themes[st.sel.theme] : null;
      st.stage?.setFocus(stdFocus(theme, effect, layer));
    },
  };
  // The builder's steps (About … Events, Review), then the studio's own between them.
  const builder = createScenarioBuilder({ scn, toast, mapObjects: deps.mapObjects });
  scn.onOpen(() => builder.reset());
  scn.addSections([
    { key: 'themes', label: 'Themes', order: 90, render: (body, api) => renderThemesSection(body, api, ctx) },
    { key: 'look', label: 'Look', order: 100, live: true, render: (body, api) => { renderLookSection(body, api, ctx); renderDamage(body, api); } },
    { key: 'playtest', label: 'Try it ▶', order: 110, studioOnly: true, accent: true, live: true, render: renderPlay },
  ]);

  return {
    get on() { return st.on; },
    enter, leave, toggle() { if (st.on) leave(); else enter(); },
    startRestyle,
    /** The scenario changed: the bench follows the theme being edited. */
    changed() { if (st.stage) pushTheme(); },
    section(key) {
      // The play test happens on the map, so its section shows the map.
      if (key === 'playtest' && st.tab !== 'play' && !play?.running) { setTab('play', { go: false }); return; }
      if (key === 'themes' || key === 'look') { if ((st.tab === 'map' || st.tab === 'play') && !play?.running && st.sel.theme) ctx.preview('effect', st.sel.effect?.split('.')[0] || 'player_death', st.sel.effect?.split('.')[1] || null); } },
    get playing() { return !!play?.running; },
  };
}
