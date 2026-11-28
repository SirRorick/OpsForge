#!/usr/bin/env node
// Put the working tree's build on https://preview.opsforge.roricktech.com.
//
//   npm run deploy-preview
//
// 1. `npm run package`, the same release folder production gets.
// 2. A Vercel *preview* deployment of it (never --prod: the live editor at
//    opsforge.roricktech.com is not touched), with the prefab library switched
//    off -- BLOB_STORE_ID blank makes every library call answer "not set up on
//    this copy", so nothing tried on the preview writes to the live library or
//    spends its month's allowance.
// 3. preview.opsforge.roricktech.com pointed at that deployment.
//
// Needs the Vercel CLI's login on this machine (`npx vercel login` once). Step
// 3 goes to Vercel's API directly with that same login, because `vercel alias
// set` (CLI 68) sends the deployment's hostname where the API wants its id and
// fails with a bare "Response Error". The token is read and used here and never
// printed. The DNS record is a one-off, done in Cloudflare: CNAME
// `preview.opsforge` -> the target Vercel recommends, DNS only (grey).

import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist', 'spatial-ops-map-editor');
const DOMAIN = 'preview.opsforge.roricktech.com';
const PROJECT = 'opsforge';
const SCOPE = 'rorick-tech';
const win = process.platform === 'win32';
const run = (cmd, args, opts = {}) => execFileSync(win ? `${cmd}.cmd` : cmd, args, { encoding: 'utf8', shell: win, ...opts });

console.log('Packaging...');
run('npm', ['run', 'package'], { cwd: ROOT, stdio: 'inherit' });

console.log('Linking the release folder to the Vercel project...');
run('npx', ['--yes', 'vercel@latest', 'link', '--yes', '--project', PROJECT, '--scope', SCOPE], { cwd: OUT, stdio: 'ignore' });

console.log('Deploying a preview (library off)...');
const out = run('npx', ['--yes', 'vercel@latest', 'deploy', '--yes',
  '--env', 'BLOB_STORE_ID=', '--env', 'BLOB_READ_WRITE_TOKEN=', '--meta', 'branch=preview'], { cwd: OUT });
const url = (out.match(/https:\/\/[a-z0-9-]+\.vercel\.app/g) || [])[0];
if (!url) throw new Error('The deploy printed no URL:\n' + out.slice(-800));
console.log(`  ${url}`);

const authFile = join(process.env.APPDATA || join(process.env.HOME || '', '.local', 'share'), 'com.vercel.cli', 'Data', 'auth.json');
if (!existsSync(authFile)) throw new Error(`No Vercel login at ${authFile}. Run npx vercel login once.`);
const { token } = JSON.parse(readFileSync(authFile, 'utf8'));
const { orgId } = JSON.parse(readFileSync(join(OUT, '.vercel', 'project.json'), 'utf8'));
const api = async (path, init = {}) => {
  const res = await fetch(`https://api.vercel.com${path}${path.includes('?') ? '&' : '?'}teamId=${orgId}`, {
    ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
};

const dep = await api(`/v13/deployments/${new URL(url).host}`);
if (!dep.ok) throw new Error(`Could not look the deployment up (${dep.status}).`);
const alias = await api(`/v2/deployments/${dep.body.id}/aliases`, { method: 'POST', body: JSON.stringify({ alias: DOMAIN }) });
if (!alias.ok) {
  const why = alias.body?.error?.code === 'cert_missing'
    ? `${DOMAIN} has no certificate yet, which means its DNS record is not in place. Add it in Cloudflare `
      + '(CNAME preview.opsforge -> the target `npx vercel domains inspect` gives, DNS only), wait a minute, run this again.'
    : JSON.stringify(alias.body);
  console.log(`\nDeployed to ${url}, but not yet at ${DOMAIN}: ${why}`);
  process.exit(1);
}
console.log(`\nLive at https://${DOMAIN}  (deployment ${url})`);
