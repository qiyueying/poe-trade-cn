#!/usr/bin/env node
'use strict';
/* 收藏搜索词 + 查价夹端到端：假页面发一次 POST 搜索 -> 面板「收藏当前搜索」-> 查价夹查价。 */
const http = require('http');
const PORT = 9444;
const PAGE = 'https://www.pathofexile.com/trade2/search/TestLeague';
const SEARCH_BODY = { query: { status: { option: 'online' }, name: "Adonia's Ego" }, sort: { price: 'asc' } };

function getJson(path) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

const pageHtml = '<!doctype html><html><head><title>Search</title></head><body>' +
  '<div id="trade"><h1 id="heading">Search</h1><div id="log">pending</div>' +
  '<script>fetch("/api/trade2/search/TestLeague",{method:"POST",headers:{"content-type":"application/json"},' +
  'body:JSON.stringify(' + JSON.stringify(SEARCH_BODY) + ')}).then(function(r){return r.json();})' +
  '.then(function(d){document.getElementById("log").textContent="search "+d.total;});</script></div></body></html>';

const searchReply = { id: 'abc123', result: ['a1', 'a2', 'a3'], total: 3 };
const fetchReply = { result: [
  { id: 'a1', listing: { price: { amount: 12, currency: 'divine' } } },
  { id: 'a2', listing: { price: { amount: 5, currency: 'chaos' } } },
  { id: 'a3', listing: { indexed: 'x' } }
] };

function connect(wsUrl, onEvent) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let seq = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
        return;
      }
      if (m.method && onEvent) onEvent(m.method, m.params);
    };
    ws.onopen = () => resolve({
      send: (method, params) => new Promise((res, rej) => {
        const id = ++seq;
        pending.set(id, { resolve: res, reject: rej });
        ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
      }),
      close: () => ws.close()
    });
    ws.onerror = reject;
  });
}

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function evalIn(conn, expression, awaitPromise) {
  const r = await conn.send('Runtime.evaluate', {
    expression: expression, returnByValue: true, awaitPromise: !!awaitPromise
  });
  if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result ? r.result.value : undefined;
}

async function findPanel() {
  for (let i = 0; i < 24; i++) {
    const list = await getJson('/json/list');
    const hit = list.find((t) => t.type === 'iframe' && String(t.url).indexOf('panel/panel.html') > -1);
    if (hit) return hit;
    await wait(300);
  }
  return null;
}

function fulfill(conn, requestId, payload, type) {
  return conn.send('Fetch.fulfillRequest', {
    requestId: requestId,
    responseCode: 200,
    responseHeaders: [{ name: 'Content-Type', value: type || 'application/json; charset=utf-8' }],
    body: Buffer.from(payload).toString('base64')
  }).catch(() => {});
}

(async () => {
  const list = await getJson('/json/list');
  const target = list.find((t) => t.type === 'page' && t.url === 'about:blank') || list.find((t) => t.type === 'page');
  let pageConn = null;
  pageConn = await connect(target.webSocketDebuggerUrl, (method, params) => {
    if (method !== 'Fetch.requestPaused') return;
    const u = params.request.url;
    let body = null;
    if (u.indexOf('/api/trade2/search/') > -1 && params.request.method === 'POST') body = JSON.stringify(searchReply);
    else if (u.indexOf('/api/trade2/fetch/') > -1) body = JSON.stringify(fetchReply);
    else if (u.indexOf('/trade2/search/') > -1) body = pageHtml;
    if (body === null) {
      pageConn.send('Fetch.continueRequest', { requestId: params.requestId }).catch(() => {});
      return;
    }
    fulfill(pageConn, params.requestId, body, u.indexOf('/trade2/search/') > -1 && u.indexOf('/api/') !== 0 ? 'text/html; charset=utf-8' : undefined);
  });

  await pageConn.send('Page.enable');
  await pageConn.send('Runtime.enable');
  await pageConn.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  await pageConn.send('Page.navigate', { url: PAGE });
  await wait(5000);

  const sv = JSON.parse(await evalIn(pageConn, "JSON.stringify({log:(document.getElementById('log')||{}).textContent,node:!!document.getElementById('poe-cn-last-search'),body:(document.getElementById('poe-cn-last-search')||{}).textContent})"));
  if (!sv.node || !sv.body) { console.error('FAIL 页面没有发布最近一次搜索条件: ' + JSON.stringify(sv)); process.exit(1); }

  const pt = await findPanel();
  if (!pt) { console.error('FAIL 面板 iframe 未加载'); process.exit(1); }
  let panel = await connect(pt.webSocketDebuggerUrl);

  const savedMiss = [];

  await evalIn(panel, "new Promise(function(res){chrome.storage.local.remove('poe-cn-saved',function(){res(1)});})", true);
  try { await evalIn(panel, 'location.reload(), 1'); } catch (e) { /* reload 打断本次求值 */ }
  panel.close();
  await wait(2000);
  const pt2 = await findPanel();
  panel = await connect(pt2.webSocketDebuggerUrl);
  await evalIn(panel, "window.dispatchEvent(new Event('focus')), 1");
  await wait(1500);

  const saveState = JSON.parse(await evalIn(panel, "JSON.stringify({text:document.getElementById('saveCurrent').textContent,disabled:document.getElementById('saveCurrent').disabled,status:document.getElementById('savedStatus').textContent})"));
  if (saveState.disabled) savedMiss.push('收藏按钮不可用（没拿到当前条件）');
  if (saveState.text !== '收藏当前搜索') savedMiss.push('按钮文案=' + saveState.text);
  if (String(saveState.status).indexOf("Adonia's Ego") === -1) savedMiss.push('状态行=' + saveState.status);

  await evalIn(panel, "document.getElementById('saveCurrent').click(), 1");
  await wait(500);
  const s1 = JSON.parse(await evalIn(panel, "JSON.stringify({list:document.getElementById('savedList').innerText,status:document.getElementById('savedStatus').textContent})"));
  if (String(s1.list).indexOf("Adonia's Ego") === -1) savedMiss.push('未分类里没有条目: ' + String(s1.list).replace(/\s+/g, ' ').slice(0, 80));

  await evalIn(panel, "document.getElementById('newPriceFolder').click();document.getElementById('folderName').value='查价';document.getElementById('folderOk').click(), 1");
  await wait(400);
  const pick = JSON.parse(await evalIn(panel, "(function(){var s=document.getElementById('saveFolder');var o=[].slice.call(s.options).filter(function(x){return x.textContent.indexOf('（查价）')>-1;})[0];if(!o)return JSON.stringify({found:false});s.value=o.value;s.dispatchEvent(new Event('change'));return JSON.stringify({found:true});})()"));
  if (!pick.found) savedMiss.push('没有生成查价夹下拉项');
  await evalIn(panel, "document.getElementById('saveCurrent').click(), 1");
  await wait(600);

  const before = JSON.parse(await evalIn(panel, "(function(){var f=[].slice.call(document.querySelectorAll('.folder')).filter(function(s){return s.querySelector('header .name').textContent==='查价';})[0];if(!f)return JSON.stringify({found:false});var rows=[].slice.call(f.querySelectorAll('.item'));if(!rows.length)return JSON.stringify({found:true,rows:0});rows[0].querySelector('button').click();return JSON.stringify({found:true,rows:rows.length,name:rows[0].querySelector('.name').textContent});})()"));
  if (!before.found || !before.rows) savedMiss.push('查价夹里没有条目: ' + JSON.stringify(before));
  await wait(3000);
  const priceText = await evalIn(panel, "(function(){var f=[].slice.call(document.querySelectorAll('.folder')).filter(function(s){return s.querySelector('header .name').textContent==='查价';})[0];if(!f)return '';var row=f.querySelector('.item');var p=row?row.querySelector('.price'):null;return p?p.textContent:'';})()");
  if (String(priceText).indexOf('5 混沌石') === -1) savedMiss.push('最低价不对: ' + priceText);
  if (String(priceText).indexOf('3 条') === -1) savedMiss.push('条数不对: ' + priceText);

  const st = JSON.parse(await evalIn(panel, "new Promise(function(res){chrome.storage.local.get({'poe-cn-saved':null},function(d){var s=d['poe-cn-saved']||{};res(JSON.stringify({folders:(s.folders||[]).length,words:(s.words||[]).length}));});})", true));
  if (st.folders !== 1) savedMiss.push('收藏夹数=' + st.folders);
  if (st.words !== 2) savedMiss.push('收藏条目数=' + st.words);

  if (savedMiss.length) { console.error('FAIL 收藏/查价异常: ' + savedMiss.join(' | ')); process.exit(1); }
  console.error('ok   search captured: ' + String(sv.body).slice(0, 60));
  console.error('ok   saved current: ' + String(s1.list).replace(/\s+/g, ' ').slice(0, 60));
  console.error('ok   price check: ' + priceText + ' (folders=' + st.folders + ' words=' + st.words + ')');
  panel.close();
  pageConn.close();
})().catch((e) => { console.error(e); process.exit(1); });
