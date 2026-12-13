'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', 'src', 'panel', 'store.js');
const sandbox = {};
vm.runInNewContext(fs.readFileSync(SRC, 'utf8'), sandbox, { filename: 'store.js' });
const S = sandbox.PoeCnStore;

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass += 1; return; }
  fails.push(name + (extra ? ' -> ' + extra : ''));
}
function eq(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), JSON.stringify(actual));
}

const cold = { query: { name: 'Crimson Amulet', stats: [{ id: 'stat.pseudo.pseudo_total_cold_resistance' }] }, sort: { price: 'asc' } };
const life = { query: { type: 'Siphoning Wand' }, sort: { price: 'asc' } };

eq('empty shape', S.empty(), { v: 1, folders: [], words: [] });
eq('name from query.name', S.displayName(cold), 'Crimson Amulet');
eq('name from query.type', S.displayName(life), 'Siphoning Wand');
eq('name for exchange', S.displayName({ exchange: { have: ['divine'], want: ['chaos'] } }), '通货兑换');
eq('name fallback', S.displayName({ query: {} }), '搜索条件');
eq('body guard', [S.isBody(null), S.isBody({}), S.isBody({ query: {} })], [false, false, true]);
eq('derive poe1', S.derivePaths('/trade/search/Standard'), { page: '/trade/search/Standard', api: '/api/trade/search/Standard' });
eq('derive poe2', S.derivePaths('/trade2/search/poe2/Standard'), { page: '/trade2/search/poe2/Standard', api: '/api/trade2/search/poe2/Standard' });
eq('derive miss', S.derivePaths('/trade/about'), { page: '/trade/about', api: '' });

let st = S.empty();
let res = S.addWord(st, { game: 'poe1', body: cold, league: 'Standard' });
st = res.state;
ok('addWord id', !!res.id && st.words.length === 1);
eq('addWord fields', { game: st.words[0].game, folderId: st.words[0].folderId, name: st.words[0].name, league: st.words[0].league },
  { game: 'poe1', folderId: '', name: 'Crimson Amulet', league: 'Standard' });
res = S.addWord(st, { game: 'poe1', body: cold, league: 'Hardcore' });
st = res.state;
ok('duplicate collapses', res.duplicate === true && st.words.length === 1 && st.words[0].league === 'Hardcore', JSON.stringify(st.words.length));
res = S.addWord(st, { game: 'poe1', body: life });
st = res.state;
ok('second word added', st.words.length === 2);

let f = S.addFolder(st, { game: 'poe1', name: '练级' });
st = f.state;
const folderId = f.id;
ok('folder added', !!folderId && S.foldersOf(st, 'poe1').length === 1);
ok('duplicate folder name rejected', !!S.addFolder(st, { game: 'poe1', name: '练级' }).error);
ok('folder name required', !!S.addFolder(st, { game: 'poe1', name: '  ' }).error);
res = S.addWord(st, { game: 'poe1', folderId: folderId, body: life, name: '虹吸法杖' });
st = res.state;
ok('word moved into folder', S.wordsOf(st, 'poe1', folderId).length === 1 && S.wordsOf(st, 'poe1', folderId)[0].name === '虹吸法杖');

let p = S.addFolder(st, { game: 'poe1', name: '查价', kind: 'price' });
st = p.state;
const priceId = p.id;
ok('price folder added', S.priceFolder(st, 'poe1') && S.priceFolder(st, 'poe1').id === priceId);
ok('second price folder rejected', !!S.addFolder(st, { game: 'poe1', name: '查价2', kind: 'price' }).error);

let appended = st;
let overflow = '';
for (let i = 0; i < S.MAX_PRICE_ITEMS + 1; i += 1) {
  const r = S.addWord(appended, { game: 'poe1', folderId: priceId, body: { query: { name: 'Item ' + i } } });
  appended = r.state;
  if (r.error) overflow = r.error;
}
ok('price folder caps at 10', overflow.indexOf('10') >= 0 && S.wordsOf(appended, 'poe1', priceId).length === S.MAX_PRICE_ITEMS, overflow);

st = S.removeFolder(st, folderId);
ok('removeFolder keeps words', S.wordsOf(st, 'poe1', '').some((w) => w.name === '虹吸法杖'));

const dirty = S.normalize({
  folders: [{ id: 'a', game: 'poe1', name: 'OK' }, { id: 'a', name: 'dup' }, { id: '', name: 'noid' }],
  words: [
    { id: 'w1', game: 'poe1', folderId: 'gone', body: cold },
    { id: 'w1', game: 'poe1', body: life },
    { id: 'w2', game: 'poe1', body: {} }
  ]
});
eq('normalize keeps one folder', dirty.folders.length, 1);
eq('normalize orphans folderId', dirty.words.length === 1 ? dirty.words[0].folderId : 'MISSING', '');
eq('unknown game falls back', S.normalize({ words: [{ id: 'x', game: 'nope', body: cold }] }).words[0].game, 'poe1');
eq('moveWord guard', !!S.moveWord(S.empty(), 'nope', 'nope').error, true);

if (fails.length) {
  console.error('FAIL ' + fails.length + ' of ' + (pass + fails.length));
  fails.forEach((f) => console.error(' - ' + f));
  process.exit(1);
}
console.log(pass + ' store checks passed');
