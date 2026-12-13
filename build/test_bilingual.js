#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const dir = path.join(__dirname, '..', 'src', 'content');
const src = fs.readFileSync(path.join(dir, 'bilingual.js'), 'utf8');
const core = fs.readFileSync(path.join(dir, 'core.js'), 'utf8');
const hl = fs.readFileSync(path.join(dir, 'highlight.js'), 'utf8');

const ctx = {};
vm.runInNewContext(src, ctx, { filename: 'bilingual.js' });
const B = ctx.PoeTradeCnBilingual;

let pass = 0;
function check(name, cond, extra) {
  if (!cond) {
    console.error('FAIL ' + name + (extra ? ' :: ' + extra : ''));
    process.exit(1);
  }
  pass++;
}
const leaf = (kids) => B.isLeaf({ children: kids });
const numSpan = { classList: { contains: (c) => c === 'poe-cn-num' } };
const otherSpan = { classList: { contains: () => false } };

check('api', B && typeof B.norm === 'function' && typeof B.isLeaf === 'function');
check('cls name', B.CLS === 'poe-cn-en');
check('norm collapses whitespace', B.norm('  +42%\n 总冰霜抗性 ') === '+42% 总冰霜抗性', JSON.stringify(B.norm('  +42%\n 总冰霜抗性 ')));
check('norm tolerates null', B.norm(null) === '');
check('leaf without children', leaf([]) === true);
check('leaf with number spans', leaf([numSpan, numSpan]) === true);
check('leaf rejects extra elements', leaf([numSpan, otherSpan]) === false);
check('leaf rejects plain element child', leaf([{ classList: null }]) === false);
check('leaf rejects long child list', leaf([numSpan, numSpan, numSpan, numSpan, numSpan]) === false);

const coreId = (core.match(/PAIR_NODE_ID\s*=\s*'([^']+)'/) || [])[1];
const mapId = (src.match(/MAP_ID\s*=\s*'([^']+)'/) || [])[1];
check('bridge node id matches core', !!coreId && coreId === mapId, coreId + ' vs ' + mapId);
check('english line is a block', /\{display:block/.test(src) && src.includes('font-size:.85em'));
check('highlight skips english line', /classList\.contains\('poe-cn-en'\)/.test(hl));

console.log(pass + ' bilingual checks passed');
