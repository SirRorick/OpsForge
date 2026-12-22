// ---------------------------------------------------------------------------
// opsforge-link.mjs — Claude Desktop or Codex, editing the map open in the browser
// ---------------------------------------------------------------------------
// The AI panel in the editor needs an API key, because a web page may only
// reach Claude or GPT through the paid API. People on a Claude or ChatGPT
// subscription already have an app that can use tools under that
// subscription — Claude Desktop, or Codex for ChatGPT — and this is the tool
// they give it. It is an MCP server over stdio like tools/mcp-server.mjs, with
// the same tools, but instead of editing files it hands every call to the
// editor tab, which runs it exactly as it runs a call from its own panel: the
// same `applyAiTool`, the same refusals, one undo step per call, drawn as it
// happens.
//
// The tab reaches this process over plain HTTP on the loopback interface. The
// tab asks, never the other way round — a page cannot be called into — so the
// tab long-polls /next for the next call and posts the answer to /result.
// Nothing listens beyond 127.0.0.1, and nothing leaves this machine: the model
// is talking to its own app, and the app is talking to this.
//
// Who may connect. Any web page the person has open can send a request to
// 127.0.0.1, so every request has to prove it came from the editor:
//   - `Origin` is the page's own origin, which a browser sets and a page
//     cannot. It has to be the published editor, a loopback page (a copy served
//     on this machine), or one named in OPSFORGE_LINK_ORIGINS.
//   - `Host` has to be the loopback address, so a hostile DNS name pointed at
//     127.0.0.1 cannot get a same-origin foothold (DNS rebinding).
//   - One tab at a time holds the link, by a session id it made up when it
//     linked; a second tab linking takes over and the first is told so.
//
// Built by `npm run package` into one file with src/ai.js and what it needs
// inlined (see `buildLink` in build.mjs), because the people running it have
// the one file and not this repository. From a checkout it runs as it is:
//
//   node tools/opsforge-link.mjs
//
// No dependencies; Node 18 or newer. stdout carries protocol messages only.
// ---------------------------------------------------------------------------

import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { AI_TOOLS, AI_MUTATING_TOOLS, aiIndex, aiIndexText } from '../src/ai.js';
import {
  AISC_TOOLS, AISC_TOOL_NAMES, AISC_MUTATING_TOOLS, AISC_LOCAL_TOOLS, AISC_INTRO, applyScenarioTool,
  aiscScenarioGuide, aiscThemeGuide,
} from '../src/aiscenario.js';

const LINK_VERSION = '1.2.0';
const LINK_PROTOCOL = 1;
const LINK_EDITOR_URL = 'https://opsforge.roricktech.com';
const LINK_PORT = Number(process.env.OPSFORGE_LINK_PORT) || 47615;   // LINK_PORT in src/link.js
const LINK_POLL_MS = 25000;       // how long a /next is held open with nothing to hand over
const LINK_ALIVE_MS = 40000;      // a tab not heard from for this long is gone
const LINK_CALL_MS = 60000;       // how long a call may take in the tab
const LINK_MAX_BODY = 16 * 1048576;
const LINK_SUPPORTED_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const linkLog = (...a) => process.stderr.write(`[opsforge-link] ${a.join(' ')}\n`);

// -- who may connect -------------------------------------------------------------

// The preview of the next version, on the owner's own domain, so a build can be
// tried with Claude Desktop before it goes live.
const LINK_PREVIEW_URL = 'https://preview.opsforge.roricktech.com';

const LINK_ORIGINS = new Set([
  LINK_EDITOR_URL,
  LINK_PREVIEW_URL,
  ...String(process.env.OPSFORGE_LINK_ORIGINS || '').split(/[\s,]+/).filter(Boolean).map((o) => o.replace(/\/+$/, '')),
]);

/** The editor, a copy of it served on this machine, or one the person named. */
export function linkOriginAllowed(origin) {
  if (typeof origin !== 'string' || !origin) return false;
  if (LINK_ORIGINS.has(origin)) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/.test(origin);
}

function linkHostAllowed(host) {
  return new RegExp(`^(127\\.0\\.0\\.1|localhost|\\[::1\\]):${LINK_PORT}$`).test(String(host || ''));
}

// -- the tab ------------------------------------------------------------------

let mcpClient = '';          // clientInfo from initialize: which app is driving
let tab = null;              // { session, seen, waiter, waitTimer }
let linkDown = null;         // why the HTTP side is not listening, if it is not
let callSeq = 0;
const outbox = [];           // calls waiting for the tab to ask
const inflight = new Map();  // id -> { resolve, timer }

function clientLabel() {
  if (/claude/i.test(mcpClient)) return 'Claude';
  if (/codex|openai|chatgpt/i.test(mcpClient)) return 'Codex';
  return mcpClient.slice(0, 60) || 'an MCP app';
}

const tabAlive = () => !!tab && (!!tab.waiter || Date.now() - tab.seen < LINK_ALIVE_MS);

function notLinked() {
  if (linkDown) return { ok: false, result: { error: linkDown } };
  return {
    ok: false,
    result: {
      error: `The OpsForge editor is not linked. Ask the person to open ${LINK_EDITOR_URL} in Chrome, Edge or Firefox, `
        + 'open the AI panel, choose "Claude Desktop (subscription)" as the service and press Link. '
        + 'If the browser asks whether the page may reach apps on this device, they need to allow it.',
    },
  };
}

function flush() {
  if (!tab?.waiter || !outbox.length) return;
  const res = tab.waiter;
  tab.waiter = null;
  clearTimeout(tab.waitTimer);
  sendJson(res, 200, outbox.shift());
}

/** Hand one call to the tab and wait for what it made of it. */
function forward(name, input) {
  if (!tabAlive()) return Promise.resolve(notLinked());
  return new Promise((resolve) => {
    const id = ++callSeq;
    const timer = setTimeout(() => {
      inflight.delete(id);
      const queued = outbox.findIndex((c) => c.id === id);
      if (queued >= 0) outbox.splice(queued, 1);
      resolve({
        ok: false,
        result: { error: 'The editor did not answer within a minute. The tab may be closed, asleep or busy; ask the person to check it and try again.' },
      });
    }, LINK_CALL_MS);
    inflight.set(id, { resolve, timer });
    outbox.push({ id, name, input });
    flush();
  });
}

// -- HTTP, for the tab ----------------------------------------------------------

function sendJson(res, status, body) {
  if (res.writableEnded) return;
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > LINK_MAX_BODY) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      parts.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch { reject(new Error('not JSON')); }
    });
    req.on('error', reject);
  });
}

const validSession = (s) => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);

export async function handleLinkRequest(req, res) {
  const origin = req.headers.origin;
  if (!linkHostAllowed(req.headers.host) || !linkOriginAllowed(origin)) {
    res.writeHead(403).end();
    return;
  }
  res.setHeader('access-control-allow-origin', origin);
  res.setHeader('vary', 'Origin');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-methods': 'GET, POST',
      'access-control-allow-headers': 'content-type',
      // Chrome's older Private Network Access preflight; its newer Local
      // Network Access asks the person instead and ignores this.
      'access-control-allow-private-network': 'true',
      'access-control-max-age': '600',
    }).end();
    return;
  }
  const url = new URL(req.url, `http://127.0.0.1:${LINK_PORT}`);

  if (req.method === 'POST' && url.pathname === '/hello') {
    let body;
    try { body = await readBody(req); } catch { return sendJson(res, 400, { error: 'bad request' }); }
    if (!validSession(body.session)) return sendJson(res, 400, { error: 'bad session' });
    if (tab && tab.session !== body.session && tab.waiter) {
      const old = tab.waiter;
      clearTimeout(tab.waitTimer);
      sendJson(old, 409, { error: 'replaced' });
    }
    if (!tab || tab.session !== body.session) linkLog('editor tab linked');
    tab = { session: body.session, seen: Date.now(), waiter: null, waitTimer: null };
    return sendJson(res, 200, { app: 'opsforge-link', protocol: LINK_PROTOCOL, version: LINK_VERSION, client: clientLabel() });
  }

  if (req.method === 'GET' && url.pathname === '/next') {
    if (!tab || tab.session !== url.searchParams.get('session')) return sendJson(res, 409, { error: 'replaced' });
    tab.seen = Date.now();
    if (tab.waiter) sendJson(tab.waiter, 204);
    clearTimeout(tab.waitTimer);
    tab.waiter = res;
    const mine = tab;
    mine.waitTimer = setTimeout(() => {
      if (mine.waiter === res) { mine.waiter = null; sendJson(res, 204); }
    }, LINK_POLL_MS);
    res.on('close', () => {
      if (mine.waiter === res) { mine.waiter = null; clearTimeout(mine.waitTimer); mine.seen = Date.now(); }
    });
    flush();
    return undefined;
  }

  if (req.method === 'POST' && url.pathname === '/result') {
    let body;
    try { body = await readBody(req); } catch { return sendJson(res, 400, { error: 'bad request' }); }
    if (!tab || tab.session !== body.session) return sendJson(res, 409, { error: 'replaced' });
    tab.seen = Date.now();
    const waiting = inflight.get(body.id);
    if (waiting) {
      inflight.delete(body.id);
      clearTimeout(waiting.timer);
      const result = body.result && typeof body.result === 'object' ? body.result : { error: 'The editor sent back nothing.' };
      waiting.resolve({ ok: body.ok === true, result });
    }
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'not found' });
}

// -- more than one copy ----------------------------------------------------------
// Claude Desktop can start this server twice (a duplicate install, a copy still
// running in the system tray, Claude Code configured with it too), and only one
// process can hold the port. The tab links to whichever holds it, but the app
// may send its calls to the other. So the copy that finds the port taken by
// another OpsForge link hands its calls to that copy over loopback (a relay),
// and keeps trying the port, taking it over if the holder goes away. Which copy
// the app talks to stops mattering, and nothing has to be killed by hand.
//
// /whoami and /relay are for this process's own siblings, never for a page: no
// `Origin` (a browser always sends one on these requests), no
// `Sec-Fetch-Site`, a loopback `Host`, and a header a page could only send
// after a preflight this server refuses. Anything that passes is a program on
// this computer, which could do far more than ask for a map edit anyway.

const LINK_RELAY_HEADER = 'x-opsforge-link-relay';
const LINK_RETRY_LISTEN_MS = 3000;
let linkRole = 'starting';   // 'primary' holds the port, 'relay' forwards to the copy that does

function linkSiblingRequest(req) {
  return linkHostAllowed(req.headers.host) && !req.headers.origin && !req.headers['sec-fetch-site']
    && req.headers[LINK_RELAY_HEADER] === '1';
}

async function handleSiblingRequest(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/whoami') {
    return sendJson(res, 200, { app: 'opsforge-link', protocol: LINK_PROTOCOL, version: LINK_VERSION, linked: tabAlive() });
  }
  if (req.method === 'POST' && url.pathname === '/relay') {
    let body;
    try { body = await readBody(req); } catch { return sendJson(res, 400, { error: 'bad request' }); }
    const r = await callLinkTool(String(body.name || ''), body.input && typeof body.input === 'object' ? body.input : {}, { local: true });
    return sendJson(res, 200, r);
  }
  return sendJson(res, 404, { error: 'not found' });
}

async function askSibling(port, path, body) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { [LINK_RELAY_HEADER]: '1', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(body ? LINK_CALL_MS + 5000 : 3000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

let linkServerPort = LINK_PORT;

/** Hand a call to the copy holding the port. */
async function relayCall(name, input) {
  try {
    const r = await askSibling(linkServerPort, '/relay', { name, input });
    if (r && typeof r === 'object' && r.result) return r;
    throw new Error('no answer');
  } catch {
    return {
      ok: false,
      result: { error: 'Another copy of the OpsForge link was holding the connection to the editor and has stopped answering. '
        + 'This copy takes over within a few seconds: wait a moment and try again.' },
    };
  }
}

export function startLinkServer(port = LINK_PORT) {
  linkServerPort = port;
  const server = createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    const handled = linkSiblingRequest(req) ? handleSiblingRequest(req, res, url) : handleLinkRequest(req, res);
    handled.catch((err) => {
      linkLog('request failed:', err.message);
      sendJson(res, 500, { error: 'internal' });
    });
  });
  let retry = null;
  const tryListen = () => { retry = null; server.listen(port, '127.0.0.1'); };
  server.on('listening', () => {
    const was = linkRole;
    linkRole = 'primary';
    linkDown = null;
    linkLog(was === 'relay' ? `took over 127.0.0.1:${port}; listening` : `listening on 127.0.0.1:${port}`);
  });
  server.on('error', async (err) => {
    if (err.code !== 'EADDRINUSE') {
      linkDown = `The OpsForge link could not start: ${err.message}`;
      linkLog(linkDown);
      return;
    }
    let sibling = null;
    try { sibling = await askSibling(port, '/whoami'); } catch { /* not one of us, or too old to say */ }
    if (sibling?.app === 'opsforge-link') {
      if (linkRole !== 'relay') linkLog(`port ${port} is held by another copy of the OpsForge link (${sibling.version}); relaying through it`);
      linkRole = 'relay';
      linkDown = null;
    } else {
      linkRole = 'down';
      linkDown = `Port ${port} on this computer is taken by another program, or by an older copy of the OpsForge link. `
        + 'Ask the person to quit Claude Desktop completely (on Windows, right-click its icon by the clock and choose Quit; '
        + 'on a Mac, Claude → Quit), make sure OpsForge is installed only once (Settings → Extensions, and not also in '
        + 'claude_desktop_config.json or another app), install the latest OpsForge.mcpb, and open Claude Desktop again. '
        + 'This copy takes the port by itself as soon as it is free.';
      linkLog(linkDown);
    }
    if (!retry) retry = setTimeout(tryListen, LINK_RETRY_LISTEN_MS);
  });
  tryListen();
  return server;
}

// -- MCP, for the app ------------------------------------------------------------

const LINK_TOOLS = [
  {
    name: 'get_editor_guide',
    description: 'The full OpsForge guide: coordinates, the rules the editor enforces, every catalog piece with its size, prop values and rule settings. Read it before building if it is not already in your context.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'get_link_status',
    description: 'Whether the OpsForge editor tab is linked and ready for edits. Every other tool needs it linked.',
    input_schema: { type: 'object', properties: {} },
  },
];
const LINK_ALL_TOOLS = [...LINK_TOOLS, ...AI_TOOLS, ...AISC_TOOLS];

async function callLinkTool(name, input, { local = false } = {}) {
  if (name === 'get_editor_guide') return { ok: true, result: { text: aiIndexText() } };
  // The scenario and theme guides, and a theme's check, need no editor.
  if (AISC_LOCAL_TOOLS.has(name)) return applyScenarioTool(null, name, input);
  // A copy that does not hold the port asks the one that does.
  if (!local && linkRole === 'relay') {
    const r = await relayCall(name, input);
    if (AISC_TOOL_NAMES.has(name) && !r.ok && /^Unknown tool/.test(r.result?.error || '')) {
      return { ok: false, result: { error: 'The copy of the OpsForge link holding the connection is an older version without the scenario tools. Ask the person to quit and reopen Claude Desktop.' } };
    }
    return r;
  }
  // A scenario given in full is checked here when no tab is linked; the tab
  // adds whether the open map can play it.
  if (name === 'check_scenario' && !tabAlive() && input?.scenario !== undefined) {
    const r = applyScenarioTool(null, name, input);
    if (r.ok) r.result.note = 'The editor is not linked, so this map\'s fit was not checked.';
    return r;
  }
  if (name === 'get_link_status') {
    return {
      ok: true,
      result: tabAlive()
        ? { linked: true, note: 'The editor is linked. Changes appear on the person\'s screen as they are made, and each call is one Undo there.' }
        : { linked: false, ...notLinked().result },
    };
  }
  if (!AI_TOOLS.some((t) => t.name === name) && !AISC_TOOL_NAMES.has(name)) return { ok: false, result: { error: `Unknown tool ${name}.` } };
  return forward(name, input && typeof input === 'object' ? input : {});
}

const mcpSend = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
const mcpReply = (id, result) => mcpSend({ jsonrpc: '2.0', id, result });
const mcpError = (id, code, message) => mcpSend({ jsonrpc: '2.0', id, error: { code, message } });

const LINK_RESOURCES = [
  { uri: 'opsforge://guide', name: 'OpsForge guide', description: 'Rules, coordinates, the whole catalog and every rule setting.', mimeType: 'text/markdown' },
  { uri: 'opsforge://index.json', name: 'OpsForge index (JSON)', description: 'The same facts as data.', mimeType: 'application/json' },
  { uri: 'opsforge://scenario-guide', name: 'Scenario guide', description: 'Every part of a Spatial Ops 1.7 scenario, its settings and examples.', mimeType: 'text/markdown' },
  { uri: 'opsforge://theme-guide', name: 'Theme guide', description: 'Every part of a theme: effects, layers, templates, shapes, surfaces, examples.', mimeType: 'text/markdown' },
];

const LINK_INSTRUCTIONS = `You are editing a Spatial Ops map that is open in the OpsForge editor in the person's web browser. `
  + `Every tool call is carried out in that tab as if the person had done it: they see each change as it lands, `
  + `and each call is one step they can undo. There is no file to open or save here — the map is whatever the editor has open, `
  + `and the person exports it from the editor when they are happy. Prefabs you make are downloaded by their browser. `
  + `Scenarios and themes are edited the same way, in the editor's studio, where the person sees them step by step. `
  + `If a tool says the editor is not linked, tell the person how to link it rather than retrying.\n\n`;

async function handleMcp(msg) {
  const { id, method, params } = msg;
  const isRequest = id !== undefined && id !== null;
  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion;
      mcpClient = String(params?.clientInfo?.title || params?.clientInfo?.name || '');
      return mcpReply(id, {
        protocolVersion: LINK_SUPPORTED_VERSIONS.includes(asked) ? asked : LINK_SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
        serverInfo: { name: 'opsforge', title: 'OpsForge — Spatial Ops map editor', version: LINK_VERSION },
        instructions: LINK_INSTRUCTIONS + aiIndexText() + AISC_INTRO,
      });
    }
    case 'ping':
      return mcpReply(id, {});
    case 'tools/list':
      return mcpReply(id, {
        tools: LINK_ALL_TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.input_schema,
          annotations: {
            readOnlyHint: !(AI_MUTATING_TOOLS.has(t.name) || AISC_MUTATING_TOOLS.has(t.name) || t.name === 'make_prefab'),
            destructiveHint: ['delete_objects', 'remove_rule_set'].includes(t.name),
            openWorldHint: false,
          },
        })),
      });
    case 'tools/call': {
      const r = await callLinkTool(params?.name, params?.arguments || {});
      return mcpReply(id, {
        content: [{ type: 'text', text: typeof r.result.text === 'string' ? r.result.text : JSON.stringify(r.result, null, 1) }],
        ...(r.ok && !r.result.text ? { structuredContent: r.result } : {}),
        isError: !r.ok,
      });
    }
    case 'resources/list':
      return mcpReply(id, { resources: LINK_RESOURCES });
    case 'resources/templates/list':
      return mcpReply(id, { resourceTemplates: [] });
    case 'resources/read': {
      const uri = params?.uri;
      if (uri === 'opsforge://guide') return mcpReply(id, { contents: [{ uri, mimeType: 'text/markdown', text: aiIndexText() }] });
      if (uri === 'opsforge://index.json') return mcpReply(id, { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(aiIndex(), null, 1) }] });
      if (uri === 'opsforge://scenario-guide') return mcpReply(id, { contents: [{ uri, mimeType: 'text/markdown', text: aiscScenarioGuide() }] });
      if (uri === 'opsforge://theme-guide') return mcpReply(id, { contents: [{ uri, mimeType: 'text/markdown', text: aiscThemeGuide() }] });
      return mcpError(id, -32002, `Resource not found: ${uri}`);
    }
    case 'prompts/list':
      return mcpReply(id, { prompts: [] });
    default:
      if (method?.startsWith('notifications/')) return undefined;
      if (isRequest) return mcpError(id, -32601, `Method not found: ${method}`);
      return undefined;
  }
}

export function startMcp() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return mcpError(null, -32700, 'Parse error');
    }
    try {
      await handleMcp(msg);
    } catch (err) {
      linkLog('internal error:', err.stack || err.message);
      if (msg.id !== undefined) mcpError(msg.id, -32603, 'Internal error');
    }
  });
  rl.on('close', () => process.exit(0));
}

if (!process.env.OPSFORGE_LINK_NO_START) {
  startLinkServer();
  startMcp();
  linkLog(`ready, version ${LINK_VERSION}`);
}
