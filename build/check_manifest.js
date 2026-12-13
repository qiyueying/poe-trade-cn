#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.dirname(__dirname);
const DIST = path.join(ROOT, 'dist', 'poe-trade-cn');
const SRC = path.join(ROOT, 'src');

let failed = 0;
function check(name, cond, detail) {
  if (cond) { console.log('  ok   ' + name); return; }
  failed++;
  console.log('  FAIL ' + name + (detail ? ' :: ' + detail : ''));
}

function readManifest(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
}

const srcManifest = readManifest(SRC);
const distManifest = readManifest(DIST);

check('src and dist manifest agree', JSON.stringify(srcManifest) === JSON.stringify(distManifest));

function exists(rel) { return fs.existsSync(path.join(DIST, rel)); }

const scripts = [];
for (const entry of distManifest.content_scripts || []) {
  for (const rel of entry.js || []) scripts.push(rel);
}
const badScripts = scripts.filter((rel) => !exists(rel));
check('every content script exists in dist', badScripts.length === 0, badScripts.join(', '));
check('panel host is registered', scripts.includes('panel/host.js'));

const warPattern = new RegExp('^(https?|\\*)://[^/]+/\\*$');
const war = [];
for (const entry of distManifest.web_accessible_resources || []) {
  const matches = entry.matches || [];
  const bad = matches.filter((p) => !warPattern.test(p) || !p.endsWith('/*'));
  check('war match patterns are valid', bad.length === 0, bad.join(', '));
  for (const rel of entry.resources || []) war.push(rel);
}
const badWar = war.filter((rel) => !exists(rel));
check('every war resource exists in dist', badWar.length === 0, badWar.join(', '));
check('panel page is web accessible', war.includes('panel/panel.html'));

const popup = (distManifest.action || {}).default_popup;
check('popup page exists', !!popup && exists(popup), String(popup));

const icons = Object.values(distManifest.icons || {});
check('every icon exists', icons.every((rel) => exists(rel)), icons.join(', '));

check('host permissions stay on pathofexile only', (distManifest.host_permissions || []).every((p) => p.includes('pathofexile.com')));
check('bilingual script is injected', (distManifest.content_scripts || []).some((s) => (s.js || []).includes('content/bilingual.js')));
check('panel drops the rate module', !war.includes('panel/rates.js'));
check('saved-search store is web accessible', war.includes('panel/store.js'));

const panelHtml = fs.readFileSync(path.join(DIST, 'panel', 'panel.html'), 'utf8');
const storeAt = panelHtml.indexOf('src="store.js"');
const panelAt = panelHtml.indexOf('src="panel.js"');
check('panel loads store before panel.js', storeAt > -1 && panelAt > storeAt, String([storeAt, panelAt]));
check('panel has the saved pane', /data-pane="saved"/.test(panelHtml) && panelHtml.includes('savedList'));
check('panel exposes the price folder entry', panelHtml.includes('newPriceFolder'));

console.log(failed ? 'FAILED ' + failed : 'manifest checks passed');
process.exit(failed ? 1 : 0);
