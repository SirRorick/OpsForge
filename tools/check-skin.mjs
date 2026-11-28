#!/usr/bin/env node
// Check a Spatial Ops 1.7 player skin before it goes to a headset.
//
//   node tools/check-skin.mjs <skin.glb | folder> [skin.manifest.json]
//
// The checks themselves are src/skin.js, which the editor's skin dialog runs
// too: ERROR is something a skin cannot load with, WARN something that will
// look wrong or is past the Manager's own guidance, INFO the cost. This file
// only finds the two files and prints the report.

import { readFileSync, statSync, readdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { checkSkin, pairSkinFiles } from '../src/skin.js';

const [a, b] = process.argv.slice(2);
if (!a) {
  console.error('usage: node tools/check-skin.mjs <skin.glb | folder> [skin.manifest.json]');
  process.exit(2);
}

let report;
let name = basename(a);
try {
  let glb;
  let manifestText;
  if (statSync(a).isDirectory()) {
    const files = readdirSync(a).filter((f) => /\.glb$|\.manifest\.json$/i.test(f))
      .map((f) => ({ name: f, bytes: new Uint8Array(readFileSync(join(a, f))) }));
    const pair = pairSkinFiles(files);
    ({ glb, manifestText } = pair);
    name = `${pair.baseName}.glb`;
  } else {
    glb = new Uint8Array(readFileSync(a));
    const m = b || join(dirname(a), basename(a).replace(/\.glb$/i, '') + '.manifest.json');
    manifestText = readFileSync(m, 'utf8');
  }
  report = checkSkin({ glb, manifestText });
} catch (e) {
  report = { error: [e.message], warn: [], info: [] };
}

console.log(`\n${name}`);
for (const [level, tag] of [['error', 'ERROR'], ['warn', 'WARN '], ['info', 'INFO ']]) {
  for (const line of report[level]) console.log(`  ${tag} ${line}`);
}
const verdict = report.error.length ? 'will not load' : report.warn.length ? 'loads, with things to fix' : 'looks good';
console.log(`  => ${verdict}`);
process.exitCode = report.error.length ? 1 : 0;
