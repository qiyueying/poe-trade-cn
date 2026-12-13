(function () {
  'use strict';
  var S = window.PoeCnStore;
  var params = new URLSearchParams(location.search);
  var game = params.get('game') === 'poe2' ? 'poe2' : 'poe1';
  var language = game === 'poe1' ? 'tw' : 'cn';

  document.getElementById('realm').textContent =
    (game === 'poe2' ? 'PoE 2' : 'PoE 1') + ' · 国际服';
  document.getElementById('version').textContent =
    (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '—');

  /* ---------- 通用 ---------- */

  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (tab) {
    tab.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
        t.classList.toggle('on', t === tab);
      });
      Array.prototype.forEach.call(document.querySelectorAll('.pane'), function (p) {
        p.classList.toggle('on', p.getAttribute('data-pane') === tab.getAttribute('data-tab'));
      });
    });
  });

  function bindToggle(id, key) {
    var box = document.getElementById(id);
    var defaults = {};
    defaults[key] = true;
    chrome.storage.local.get(defaults, function (stored) {
      box.checked = stored[key] !== false;
    });
    box.addEventListener('change', function () {
      var update = {};
      update[key] = box.checked;
      chrome.storage.local.set(update);
    });
  }

  bindToggle('hlToggle', 'poe-cn-highlight');
  bindToggle('biToggle', 'poe-cn-bilingual');

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  var statusEl = document.getElementById('savedStatus');
  var statusBase = statusEl.textContent;

  function status(text, bad) {
    statusEl.textContent = text;
    statusEl.style.color = bad ? '#c96a5a' : '';
    clearTimeout(status.timer);
    status.timer = setTimeout(function () {
      statusEl.textContent = statusBase;
      statusEl.style.color = '';
    }, 4000);
  }

  /* ---------- 与页面（host.js）的桥 ---------- */

  var seq = 0;
  var pending = {};

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.source !== 'poe-cn-host') return;
    var entry = pending[data.id];
    if (!entry) return;
    delete pending[data.id];
    clearTimeout(entry.timer);
    if (data.ok) entry.resolve(data.data);
    else entry.reject(new Error(data.error || '页面没有响应'));
  });

  function call(type, payload, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var id = 'r' + (seq += 1);
      pending[id] = {
        resolve: resolve,
        reject: reject,
        timer: setTimeout(function () {
          if (!pending[id]) return;
          delete pending[id];
          reject(new Error('页面没有响应'));
        }, timeoutMs || 6000)
      };
      try {
        window.parent.postMessage({ source: 'poe-cn-panel', id: id, type: type, payload: payload }, '*');
      } catch (e) {
        delete pending[id];
        reject(new Error('无法与市集页面通信'));
      }
    });
  }

  /* ---------- 收藏状态 ---------- */

  var state = S.empty();
  var current = null;

  function persist() {
    var update = {};
    update[S.KEY] = state;
    chrome.storage.local.set(update);
  }

  function loadState(done) {
    var defaults = {};
    defaults[S.KEY] = null;
    chrome.storage.local.get(defaults, function (stored) {
      state = S.normalize(stored[S.KEY] || S.empty());
      done();
    });
  }

  function refreshCurrent() {
    call('current', null, 4000).then(function (data) {
      current = data && data.search ? data : null;
      paintSaveState();
    }, function () {
      current = null;
      paintSaveState();
    });
  }

  function paintSaveState() {
    var btn = document.getElementById('saveCurrent');
    var search = current && current.search;
    btn.disabled = !search;
    btn.textContent = search ? '收藏当前搜索' : '先在上方点一次搜索';
    if (search) {
      var league = (current.league || search.league || '');
      statusEl.textContent = '当前条件：' + S.displayName(search.body) + (league ? ' · ' + league : '');
    }
  }

  /* ---------- 渲染 ---------- */

  var CUR = {
    chaos: ['混沌石', '混沌石'],
    divine: ['神圣石', '神聖石'],
    exalted: ['崇高石', '崇高石'],
    mirror: ['卡兰德魔镜', '卡蘭德的魔鏡'],
    alchemy: ['点金石', '點金石'],
    alteration: ['改造石', '改造石'],
    fusing: ['链结石', '鏈結石'],
    chromatic: ['幻色石', '幻色石'],
    jeweller: ['工匠石', '工匠石'],
    regal: ['富豪石', '富豪石'],
    blessed: ['祝福石', '祝福石'],
    vaal: ['瓦尔宝珠', '瓦爾寶珠'],
    annul: ['剥离石', '剝離石'],
    exalted_orb: ['崇高石', '崇高石']
  };

  function currencyName(code) {
    var entry = CUR[String(code || '').toLowerCase()];
    if (!entry) return String(code || '');
    return language === 'tw' ? entry[1] : entry[0];
  }

  function fmtPrice(price) {
    var amount = Math.round(price.amount * 100) / 100;
    return amount + ' ' + currencyName(price.currency);
  }

  function renderFolderSelect() {
    var select = document.getElementById('saveFolder');
    var keep = select.value;
    select.textContent = '';
    var opts = [{ id: '', name: '未分类' }].concat(S.foldersOf(state, game));
    opts.forEach(function (folder) {
      var option = el('option', '', folder.name + (folder.kind === S.PRICE_KIND ? '（查价）' : ''));
      option.value = folder.id;
      select.appendChild(option);
    });
    if (keep && S.foldersOf(state, game).some(function (f) { return f.id === keep; })) {
      select.value = keep;
    }
  }

  function checkPrice(word, priceEl, btn) {
    if (!word.api) {
      priceEl.className = 'price bad';
      priceEl.textContent = '缺接口';
      return;
    }
    btn.disabled = true;
    priceEl.className = 'price';
    priceEl.textContent = '查价中';
    call('price', { api: word.api, body: word.body }, 30000).then(function (res) {
      if (!res || !res.total) {
        priceEl.className = 'price bad';
        priceEl.textContent = '无在售';
      } else if (!res.cheapest) {
        priceEl.className = 'price';
        priceEl.textContent = '共 ' + res.total + ' 条';
      } else {
        priceEl.className = 'price';
        priceEl.textContent = fmtPrice(res.cheapest) + ' · ' + res.total + ' 条';
      }
    }, function (error) {
      priceEl.className = 'price bad';
      priceEl.textContent = String((error && error.message) || error).slice(0, 20);
    }).then(function () {
      btn.disabled = false;
    });
  }

  function applyWord(word) {
    call('apply', {
      page: word.page || (current && current.page) || '',
      body: word.body
    }, 5000).then(function () {
      status('已用这套条件重新搜索');
    }, function (error) {
      status('切换失败：' + ((error && error.message) || error), true);
    });
  }

  function itemRow(word, section) {
    var row = el('div', 'item');
    row.appendChild(el('span', 'name', word.name));
    if (!word.api) row.appendChild(el('span', 'tag', '只读'));

    if (section.kind === S.PRICE_KIND) {
      var price = el('span', 'price', '');
      var check = el('button', 'tiny', '查价');
      check.addEventListener('click', function () { checkPrice(word, price, check); });
      row.appendChild(price);
      row.appendChild(check);
    }

    var go = el('button', 'tiny', '搜');
    go.title = '用这套条件重新搜索';
    go.addEventListener('click', function () { applyWord(word); });
    row.appendChild(go);

    var remove = el('button', 'tiny', '×');
    remove.title = '删除这条收藏';
    remove.addEventListener('click', function () {
      state = S.removeWord(state, word.id);
      persist();
      render();
      status('已删除「' + word.name + '」');
    });
    row.appendChild(remove);
    return row;
  }

  function render() {
    renderFolderSelect();
    var list = document.getElementById('savedList');
    list.textContent = '';
    var sections = [{ id: '', name: '未分类', kind: 'normal' }].concat(S.foldersOf(state, game));
    sections.forEach(function (section) {
      var words = S.wordsOf(state, game, section.id);
      var box = el('section', 'folder');
      var head = el('header');
      head.appendChild(el('span', 'name', section.name));
      head.appendChild(el('span', 'count',
        words.length + (section.kind === S.PRICE_KIND ? '/' + S.MAX_PRICE_ITEMS : '') + ' 条'));
      if (section.id) {
        var del = el('button', 'tiny', '删夹');
        del.title = '删除收藏夹，里面的条目回到未分类';
        del.addEventListener('click', function () {
          state = S.removeFolder(state, section.id);
          persist();
          render();
          status('已删除收藏夹「' + section.name + '」');
        });
        head.appendChild(del);
      }
      box.appendChild(head);
      if (!words.length) {
        box.appendChild(el('p', 'empty', section.kind === S.PRICE_KIND ? '（把要查价的物品收藏进来）' : '（空）'));
      } else {
        words.forEach(function (word) { box.appendChild(itemRow(word, section)); });
      }
      list.appendChild(box);
    });
  }

  /* ---------- 交互 ---------- */

  var form = document.getElementById('folderForm');
  var nameInput = document.getElementById('folderName');
  var formKind = 'normal';

  function openForm(kind) {
    formKind = kind;
    form.classList.remove('hidden');
    nameInput.value = kind === S.PRICE_KIND ? '查价' : '';
    nameInput.focus();
  }

  document.getElementById('newFolder').addEventListener('click', function () { openForm('normal'); });
  document.getElementById('newPriceFolder').addEventListener('click', function () { openForm(S.PRICE_KIND); });
  document.getElementById('folderCancel').addEventListener('click', function () {
    form.classList.add('hidden');
  });
  document.getElementById('folderOk').addEventListener('click', function () {
    var res = S.addFolder(state, { game: game, name: nameInput.value, kind: formKind });
    state = res.state;
    if (res.error) { status(res.error, true); return; }
    persist();
    form.classList.add('hidden');
    render();
    status('已新建收藏夹');
  });

  document.getElementById('saveCurrent').addEventListener('click', function () {
    var search = current && current.search;
    if (!search) { refreshCurrent(); status('先在上方点一次搜索', true); return; }
    var res = S.addWord(state, {
      game: game,
      folderId: document.getElementById('saveFolder').value || '',
      body: search.body,
      league: search.league || (current.league || ''),
      page: search.page,
      api: search.api,
      name: S.displayName(search.body)
    });
    state = res.state;
    if (res.error) { status(res.error, true); return; }
    persist();
    render();
    status(res.duplicate ? '这条搜索已经收藏过了' : '已收藏「' + S.displayName(search.body) + '」');
  });

  window.addEventListener('focus', refreshCurrent);

  /* ---------- 启动 ---------- */

  var langDefaults = { 'poe-cn-lang': 'cn' };
  chrome.storage.local.get(langDefaults, function (stored) {
    if (game !== 'poe1') language = stored['poe-cn-lang'] === 'tw' ? 'tw' : 'cn';
    loadState(function () {
      render();
      refreshCurrent();
    });
  });
})();
