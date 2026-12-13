(function () {
  'use strict';
  var HOST_ID = 'poe-cn-panel-host';
  var FRAME_ID = 'poe-cn-panel-frame';
  var OPEN_KEY = 'poe-cn-panel-open';
  var PANEL_WIDTH = 380;
  var POLL_MS = 250;
  var POLL_MAX = 60;
  var SEARCH_NODE_ID = 'poe-cn-last-search';
  var SOURCE_PANEL = 'poe-cn-panel';
  var SOURCE_HOST = 'poe-cn-host';
  var PRICE_TTL_MS = 30000;
  var PRICE_GAP_MS = 1200;

  if (document.getElementById(HOST_ID)) return;

  function game() {
    return location.pathname.indexOf('/trade2/') === 0 ? 'poe2' : 'poe1';
  }

  /* PoE 2 的路径多一段 /poe2/：/trade2/search/poe2/Standard */
  function league() {
    var m = location.pathname.match(/^\/trade2?\/search\/(?:poe2\/)?([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  /* ---------- 搜索条件中继 ---------- */

  var lastSearch = null;

  function readSearchNode() {
    var node = document.getElementById(SEARCH_NODE_ID);
    if (!node || !node.textContent) return null;
    try { return JSON.parse(node.textContent); } catch (e) { return null; }
  }

  function currentSearch() {
    return lastSearch || readSearchNode();
  }

  document.addEventListener('poe-cn-search', function (event) {
    try { lastSearch = JSON.parse(event.detail); } catch (e) { /* 忽略坏数据 */ }
  });

  /* ---------- 查价 ---------- */

  var priceCache = Object.create(null);
  var priceQueue = Promise.resolve();
  var priceGate = 0;

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function fetchPathOf(apiPath) {
    return String(apiPath || '').replace(/\/search\/.*$/, '') + '/fetch/';
  }

  function cheapestListing(items) {
    var best = null;
    (items || []).forEach(function (entry) {
      var price = entry && entry.listing && entry.listing.price;
      if (!price || typeof price.amount !== 'number') return;
      if (!best || price.amount < best.amount) {
        best = { amount: price.amount, currency: String(price.currency || '') };
      }
    });
    return best;
  }

  function priceCheck(api, body) {
    var key = api + ':' + JSON.stringify(body);
    var hit = priceCache[key];
    if (hit && Date.now() - hit.at < PRICE_TTL_MS) return Promise.resolve(hit.value);

    /* 串行 + 间隔：官方接口对短时间内多次搜索会限流。 */
    var run = priceQueue.then(function () {
      var gap = priceGate + PRICE_GAP_MS - Date.now();
      var ready = gap > 0 ? wait(gap) : Promise.resolve();
      return ready.then(function () {
        priceGate = Date.now();
        return fetch(api, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body)
        }).then(function (res) {
          if (!res.ok) throw new Error('搜索失败 HTTP ' + res.status);
          return res.json();
        }).then(function (data) {
          var ids = (data && data.result) || [];
          var total = data && typeof data.total === 'number' ? data.total : ids.length;
          if (!ids.length) return { total: 0, cheapest: null, sample: 0 };
          var url = fetchPathOf(api) + encodeURIComponent(ids.slice(0, 10).join(',')) +
            '?query=' + encodeURIComponent(data.id);
          return fetch(url, { credentials: 'include' }).then(function (res) {
            if (!res.ok) throw new Error('读取报价失败 HTTP ' + res.status);
            return res.json();
          }).then(function (payload) {
            var items = (payload && payload.result) || [];
            return { total: total, cheapest: cheapestListing(items), sample: items.length };
          });
        });
      });
    });
    priceQueue = run.catch(function () { /* 失败不阻塞后续条目 */ });
    return run.then(function (value) {
      priceCache[key] = { at: Date.now(), value: value };
      return value;
    });
  }

  /* ---------- 应用收藏的搜索 ---------- */

  function applySearch(payload) {
    var body = payload && payload.body;
    var page = (payload && payload.page) || ('/trade/search/' + encodeURIComponent(league()));
    if (!body) throw new Error('搜索条件为空');
    var url = page + '?q=' + encodeURIComponent(JSON.stringify(body));
    location.href = url;
    return { url: url };
  }

  /* ---------- 面板消息桥 ---------- */

  function handle(type, payload) {
    if (type === 'current') {
      return Promise.resolve({
        search: currentSearch(),
        game: game(),
        league: league(),
        page: location.pathname
      });
    }
    if (type === 'apply') {
      try { return Promise.resolve(applySearch(payload)); }
      catch (e) { return Promise.reject(e); }
    }
    if (type === 'price') {
      var body = payload && payload.body;
      var api = (payload && payload.api) || '';
      if (!body || !api) return Promise.reject(new Error('搜索条件不完整'));
      return priceCheck(api, body);
    }
    return Promise.reject(new Error('未知请求 ' + type));
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.source !== SOURCE_PANEL) return;
    var frame = document.getElementById(FRAME_ID);
    if (!frame || event.source !== frame.contentWindow) return;
    handle(data.type, data.payload).then(function (result) {
      frame.contentWindow.postMessage(
        { source: SOURCE_HOST, id: data.id, ok: true, data: result }, '*');
    }, function (error) {
      frame.contentWindow.postMessage({
        source: SOURCE_HOST, id: data.id, ok: false,
        error: String((error && error.message) || error)
      }, '*');
    });
  });

  function mount() {
    if (document.getElementById(HOST_ID)) return;
    if (!document.querySelector('#trade')) return;

    var el = document.createElement('div');
    el.id = HOST_ID;
    el.setAttribute('data-game', game());
    el.style.cssText = [
      'position:fixed', 'top:0', 'right:0', 'height:100vh',
      'display:flex', 'align-items:stretch', 'z-index:2147483000',
      'font:13px/1.5 "Microsoft YaHei","Noto Sans SC",system-ui,sans-serif',
      'pointer-events:auto'
    ].join(';');

    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = 'poe-cn-panel-toggle';
    toggle.title = '展开 / 收起市集助手';
    toggle.textContent = '市集';
    toggle.style.cssText = [
      'width:24px', 'padding:0', 'border:1px solid #3a2d20', 'border-right:0',
      'border-radius:6px 0 0 6px', 'background:#17130f', 'color:#c8a45c',
      'cursor:pointer', 'writing-mode:vertical-rl', 'letter-spacing:.35em',
      'font-size:12px', 'align-self:center', 'height:96px'
    ].join(';');

    var frame = document.createElement('iframe');
    frame.id = FRAME_ID;
    frame.setAttribute('allowtransparency', 'true');
    frame.style.cssText = [
      'width:' + PANEL_WIDTH + 'px', 'height:100%', 'border:0',
      'border-left:1px solid #3a2d20', 'background:#0d0b09',
      'box-shadow:-8px 0 24px rgba(0,0,0,.45)'
    ].join(';');
    frame.src = chrome.runtime.getURL('panel/panel.html') +
      '?game=' + game() + '&league=' + encodeURIComponent(league());

    el.appendChild(toggle);
    el.appendChild(frame);
    (document.body || document.documentElement).appendChild(el);

    var isOpen = true;
    function apply(open) {
      isOpen = open;
      frame.style.display = open ? 'block' : 'none';
      toggle.style.borderRight = open ? '0' : '1px solid #3a2d20';
      toggle.style.borderRadius = open ? '6px 0 0 6px' : '6px';
      chrome.storage.local.set({ [OPEN_KEY]: open });
    }
    toggle.addEventListener('click', function () { apply(!isOpen); });
    chrome.storage.local.get({ [OPEN_KEY]: true }, function (got) {
      apply(got[OPEN_KEY] !== false);
    });
  }

  var tries = 0;
  (function poll() {
    if (document.querySelector('#trade')) { mount(); return; }
    if (++tries > POLL_MAX) return;
    setTimeout(poll, POLL_MS);
  })();
})();
