// ---------------------------------------------------------------------------
// studio.js — the scenario & theme studio
// ---------------------------------------------------------------------------
// The editor's second workspace. "Map" is the map editor; "Studio" (the scenario & theme studio)
// takes the window over: the scenario's forms down the left, and on the right
// the map, the effects bench, the guns on their turntable, or the play test.
// The forms are scenarioui.js's; this adds the studio's own sections (the
// guide, damage boxes, themes, the look, the play test) and switches the
// right-hand side to whatever is being edited.
//
// Top-level names start `std` (the bundle is one scope).
// ---------------------------------------------------------------------------

import { createThemeStage } from './themestage.js';
import { renderThemesSection, renderLookSection } from './themeui.js';
import { THEME_STARTERS } from './themestarters.js';
import { renderWizard } from './scenariowizard.js';
import { createPlayTest } from './playtest.js';
import { checkTheme } from './themecheck.js';
import { SCN_MODES, SCN_TEAM_MODES, SCN_ARENA_BOTS } from './scenarioschema.js';
import { checkScenario } from './scenario.js';
import { scenarioSummary } from './scenariocheck.js';

const STD_MODE_NAME = Object.fromEntries(SCN_MODES.map((m) => [m.id, m.name]));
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
export function createStudio(deps) {
  const { $, vp, scn, toast } = deps;
  const st = {
    on: false, tab: 'map', stage: null, sel: { theme: null, tab: 'effects', effect: null, layer: 0, shape: null, pattern: null, surface: 'gun' },
    wizard: null, play: { mode: null, team: 1, bots: { 1: 1, 2: 2 }, lobbyBot: 'SMG', last: null, filter: 'all' }, edHome: null,
  };
  let play = null;

  // ---- the page's pieces -----------------------------------------------------------
  const stage = $('stage');
  const tabs = stdEl('div', { id: 'studio-tabs', className: 'seg', hidden: true });
  const host = stdEl('div', { id: 'theme-stage', hidden: true });
  const wizard = stdEl('div', { id: 'scn-wizard', hidden: true });
  stage.append(host, tabs);
  $('app').append(wizard);

  function renderTabs() {
    const list = [['map', 'Map'], ['effects', 'Effects'], ['guns', 'Guns & gear'], ['play', 'Play test ▶']];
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
      st.stage.setTheme(name ? checkTheme(themes[name]) : null);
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
    hideWizard();
    st.stage?.hide();
    tabs.hidden = true;
    document.documentElement.classList.remove('studio');
    const ed = $('scn-editor');
    if (st.edHome) st.edHome.parent.insertBefore(ed, st.edHome.next);
    scn.setStudio(false);
    $('b-studio')?.classList.remove('on');
    $('b-ws-map')?.classList.add('on');
    deps.resize();
  }

  // ---- the guide ------------------------------------------------------------------------
  function startGuided() {
    if (!st.on) enter();
    wizard.hidden = false;
    document.documentElement.classList.add('wizard');
    st.wizard = renderWizard(wizard, {
      mapObjects: deps.mapObjects, themes: THEME_STARTERS, manager: scn.api.manager,
      done: (text) => { hideWizard(); scn.openGenerated(text, 'guide'); toast('Created. The checklist shows what is left; Play test tries it on this map.'); },
      cancel: hideWizard,
    }, st.wizard && st.wizard.step < 8 ? st.wizard : undefined);
  }
  function hideWizard() {
    wizard.hidden = true;
    document.documentElement.classList.remove('wizard');
    deps.resize();
  }

  function renderGuide(body, api) {
    const d = api.doc;
    const f = api.form;
    body.append(f.el('h3', {}, 'Checklist'),
      f.el('p', { className: 'hint' }, 'Where this scenario stands, in the order that usually works. Each line opens the section that does it.'));
    let fit = null;
    try { fit = checkScenario(d, deps.mapObjects()); } catch { /* not readable */ }
    const s = scenarioSummary(d) || {};
    const themes = d.themes && typeof d.themes === 'object' ? Object.keys(d.themes) : [];
    const items = [
      [!!(d.name || d.id), 'It has a name and an id', 'general'],
      [!!s.modes?.length, s.modes?.length ? `Modes: ${s.modes.map((m) => STD_MODE_NAME[m]).join(', ')}` : 'Choose its modes (or leave it for any mode)', 'modes'],
      [fit ? fit.fits : false, fit?.fits ? 'It fits this map' : 'It does not fit this map yet: see the Manager tab or Modes', 'modes'],
      [(d.triggers || []).length > 0, `${(d.triggers || []).length} trigger(s): what happens during the match`, 'triggers'],
      [themes.length > 0, themes.length ? `${themes.length} theme(s): ${themes.join(', ')}` : 'A theme, if it should look different', 'themes'],
      [!!(d.theme || themes.length === 0 || (d.modes && JSON.stringify(d.modes).includes('"theme"'))), themes.length ? 'Who wears which theme' : 'Nobody needs a theme yet', 'look'],
      [!!st.play.last, st.play.last ? `Play tested: ${st.play.last.result?.text || 'stopped before the end'}` : 'Play it on this map', 'playtest'],
      [!!api.result?.ok, api.result?.ok ? 'The Manager would accept the file' : `The Manager would refuse it: ${api.result?.errors?.[0]?.message || ''}`, 'json'],
    ];
    const list = f.el('ol', { className: 'std-check' });
    for (const [done, text, go] of items) list.append(f.el('li', { className: done ? 'ok' : '' }, f.el('button', { type: 'button', onclick: () => api.go(go) }, `${done ? '✓' : '○'} ${text}`)));
    body.append(list,
      f.el('div', { className: 'scn-actions' },
        f.el('button', { type: 'button', className: 'btn ghost', onclick: () => scn.saveFile() }, 'Save file'),
        f.el('button', { type: 'button', className: 'btn ghost', onclick: () => scn.openPublishDialog() }, 'Publish or update on mod.io…'),
        f.el('button', { type: 'button', className: 'btn ghost', onclick: startGuided }, 'Guided questions (a new scenario)…')));
  }

  // ---- damage boxes (the mapObjects block) ------------------------------------------------
  function renderDamage(body, api) {
    const d = api.doc;
    const f = api.form;
    const boxes = deps.mapObjects().filter((o) => /^DamageBox/.test(o.type));
    const labels = [...new Set(boxes.map((o) => o.props?.label).filter((l) => typeof l === 'string' && l))].sort();
    body.append(f.el('h3', {}, 'Damage boxes'),
      f.el('p', { className: 'hint' }, `Whether a damage box plays its warning sound. A box takes the entry with its label, else the entry without one, else the map's own switch (the inspector's "Plays its warning sound"). A setMapObject trigger changes it during the match. This map has ${boxes.length} damage box${boxes.length === 1 ? '' : 'es'}${labels.length ? `, labelled ${labels.join(', ')}` : ''}. Needs Manager 1.7.22015.`));
    const list = Array.isArray(d.mapObjects) ? d.mapObjects : [];
    const tidy = () => { if (list.length) d.mapObjects = list; else delete d.mapObjects; };
    list.forEach((e, i) => {
      if (!e || typeof e !== 'object') return;
      const lab = f.el('input', { type: 'text', value: e.label ?? '', placeholder: '(every box without an entry of its own)' });
      lab.setAttribute('list', 'std-dl-dmg');
      lab.oninput = () => { if (lab.value) e.label = lab.value; else delete e.label; api.commit(); };
      body.append(f.el('div', { className: 'scn-item' }, f.el('div', { className: 'scn-params' },
        f.el('label', { className: 'scn-f inline' }, f.el('span', {}, 'label'), lab),
        f.el('label', { className: 'scn-f inline' }, f.el('span', {}, 'sound'), f.select([['true', 'plays'], ['false', 'silent']], String(e.sound ?? ''), (v) => { if (v === '') delete e.sound; else e.sound = v === 'true'; api.commit(); }, { blank: '…' })),
        f.removeBtn(() => { list.splice(i, 1); tidy(); api.commit({ rerender: true }); }))));
    });
    body.append(f.datalist('std-dl-dmg', labels),
      f.addBtn('+ Entry', () => { list.push({ sound: false }); tidy(); api.commit({ rerender: true }); }));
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
    body.append(f.el('h3', {}, 'Play test'),
      f.el('p', { className: 'hint' }, 'Play this scenario on this map, in the browser: the rules, triggers, scoring, rounds and waves run as the Manager\'s guide describes them, and the effects are drawn in each player\'s theme. Bots walk the map\'s bot grid. Bot strength, reload time and the objective timings are OpsForge\'s stand-ins, not the game\'s numbers.'));
    const row = f.el('div', { className: 'scn-params' },
      f.el('label', { className: 'scn-f inline' }, f.el('span', {}, 'mode'), f.select(list.map((m) => [m, `${STD_MODE_NAME[m]}${mapCan.has(m) ? '' : ' (the map cannot play it)'}`]), mode, (v) => { st.play.mode = v; api.rerender(); })));
    if (team) row.append(f.el('label', { className: 'scn-f inline' }, f.el('span', {}, 'you play for'), f.select([[1, 'Team 1 (Blue)'], [2, 'Team 2 (Orange)']], st.play.team, (v) => { st.play.team = Number(v); })));
    if (mode !== 'Survival') {
      for (const t of team ? [1, 2] : [1]) {
        const n = f.el('input', { type: 'number', min: 0, max: 9, value: st.play.bots[t] ?? 0, style: 'width:60px' });
        n.oninput = () => { st.play.bots[t] = Math.max(0, Math.min(9, Number(n.value) || 0)); };
        row.append(f.el('label', { className: 'scn-f inline' }, f.el('span', {}, team ? `lobby bots, team ${t}` : 'lobby bots'), n));
      }
      row.append(f.el('label', { className: 'scn-f inline' }, f.el('span', {}, 'lobby bot type'), f.select(SCN_ARENA_BOTS.filter((b) => b !== 'Helicopter' && b !== 'Drone'), st.play.lobbyBot, (v) => { st.play.lobbyBot = v; })));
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
        f.el('div', { className: 'sc-line' }, `${STD_MODE_NAME[last.mode]} · team scores ${last.teamScores[1]} to ${last.teamScores[2]}${last.rounds.length ? ` · ${last.rounds.length} round(s)` : ''}`),
        ...last.counters.map((c) => f.el('div', { className: 'sc-line' }, `${c.name} (${c.per}): ${typeof c.value === 'object' ? JSON.stringify(c.value) : c.value}`))));
      const filt = f.el('div', { className: 'seg' }, [['all', 'Everything'], ['triggers', 'Triggers only'], ['problems', 'Failures and waits']].map(([k, l]) =>
        f.el('button', { type: 'button', className: 'btn' + (st.play.filter === k ? '' : ' ghost'), onclick: () => { st.play.filter = k; api.rerender(); } }, l)));
      body.append(filt);
      const keep = (e) => st.play.filter === 'all' ? !e.quiet || e.kind !== 'event'
        : st.play.filter === 'triggers' ? ['ran', 'failed', 'wait'].includes(e.kind)
          : ['failed', 'skip', 'wait', 'warn'].includes(e.kind);
      const logBox = f.el('div', { className: 'std-log scroll' });
      for (const e of last.log.filter(keep).slice(-600)) {
        logBox.append(f.el('div', { className: `std-l ${STD_LOG_CLASS[e.kind] || ''}` },
          f.el('i', {}, e.clock != null ? `${Math.floor(e.clock / 60)}:${String(e.clock % 60).padStart(2, '0')}` : '—'), ' ', e.text,
          e.results?.length ? f.el('small', {}, ` → ${e.results.map((r) => `${r.action} ${r.ok ? '✓' : `✗ ${r.why || ''}`}${r.note ? ` (${r.note})` : ''}`).join(', ')}`) : ''));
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
  };
  scn.addSections([
    { key: 'guide', label: 'Checklist', after: null, studioOnly: true, live: true, render: renderGuide },
    { key: 'damage', label: 'Damage boxes', after: 'bots', render: renderDamage, live: true },
    { key: 'themes', label: 'Themes', after: 'triggers', render: (body, api) => renderThemesSection(body, api, ctx) },
    { key: 'look', label: 'Look', after: 'themes', render: (body, api) => renderLookSection(body, api, ctx) },
    { key: 'playtest', label: 'Play test ▶', after: 'look', studioOnly: true, accent: true, live: true, render: renderPlay },
  ]);

  return {
    get on() { return st.on; },
    enter, leave, toggle() { if (st.on) leave(); else enter(); },
    startGuided,
    /** The scenario changed: the bench follows the theme being edited. */
    changed() { if (st.stage) pushTheme(); },
    section(key) {
      // The play test happens on the map, so its section shows the map.
      if (key === 'playtest' && st.tab !== 'play' && !play?.running) { setTab('play', { go: false }); return; }
      if (key === 'themes' || key === 'look') { if ((st.tab === 'map' || st.tab === 'play') && !play?.running && st.sel.theme) ctx.preview('effect', st.sel.effect?.split('.')[0] || 'player_death', st.sel.effect?.split('.')[1] || null); } },
    get playing() { return !!play?.running; },
  };
}
