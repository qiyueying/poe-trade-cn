/* 收藏搜索词与查价文件夹的数据层：纯函数，方便在 node 里单测。
 * 单一 storage 键 poe-cn-saved = { v, folders, words }，按游戏（poe1/poe2）分区。 */
(function (root) {
  'use strict';

  var KEY = 'poe-cn-saved';
  var VERSION = 1;
  var MAX_WORDS = 2000;
  var MAX_PRICE_ITEMS = 10;
  var MAX_FOLDERS = 40;
  var PRICE_KIND = 'price';

  function nowIso() { return new Date().toISOString(); }

  function newId(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' +
      Math.random().toString(36).slice(2, 8);
  }

  function isBody(body) {
    return !!body && typeof body === 'object' &&
      (body.query !== undefined || body.exchange !== undefined);
  }

  function gameOf(value) { return value === 'poe2' ? 'poe2' : 'poe1'; }

  function displayName(body) {
    var q = (body && body.query) || {};
    var name = q.name || q.type || '';
    if (name) return String(name).slice(0, 60);
    if (body && body.exchange) return '通货兑换';
    return '搜索条件';
  }

  /* 从页面路径推导 API 路径：/trade/search/X -> /api/trade/search/X */
  function derivePaths(page) {
    var path = String(page || '');
    var m = path.match(/^\/(trade2?)\/search\/(.+)$/);
    if (!m) return { page: path, api: '' };
    return { page: path, api: '/api/' + m[1] + '/search/' + m[2] };
  }

  function normalizeFolder(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var id = String(raw.id || '');
    if (!id) return null;
    var name = String(raw.name || '').trim().slice(0, 24);
    if (!name) return null;
    return {
      id: id,
      game: gameOf(raw.game),
      name: name,
      kind: raw.kind === PRICE_KIND ? PRICE_KIND : 'normal',
      createdAt: String(raw.createdAt || nowIso())
    };
  }

  function normalizeWord(raw, foldersById) {
    if (!raw || typeof raw !== 'object') return null;
    var id = String(raw.id || '');
    if (!id || !isBody(raw.body)) return null;
    var folderId = raw.folderId ? String(raw.folderId) : '';
    if (folderId && !foldersById[folderId]) folderId = '';
    return {
      id: id,
      game: gameOf(raw.game),
      folderId: folderId,
      name: String(raw.name || displayName(raw.body)).slice(0, 60),
      league: String(raw.league || ''),
      page: String(raw.page || ''),
      api: String(raw.api || ''),
      body: raw.body,
      savedAt: String(raw.savedAt || nowIso())
    };
  }

  function normalize(raw) {
    var folders = [];
    var seen = {};
    var list = (raw && Array.isArray(raw.folders)) ? raw.folders : [];
    for (var i = 0; i < list.length; i += 1) {
      var folder = normalizeFolder(list[i]);
      if (!folder || seen[folder.id]) continue;
      seen[folder.id] = true;
      folders.push(folder);
    }
    var words = [];
    var seenWords = {};
    var rawWords = (raw && Array.isArray(raw.words)) ? raw.words : [];
    for (var j = 0; j < rawWords.length; j += 1) {
      var word = normalizeWord(rawWords[j], seen);
      if (!word || seenWords[word.id]) continue;
      seenWords[word.id] = true;
      words.push(word);
    }
    return { v: VERSION, folders: folders, words: words };
  }

  function empty() { return { v: VERSION, folders: [], words: [] }; }

  function foldersOf(state, game) {
    return state.folders.filter(function (f) { return f.game === game; });
  }

  function wordsOf(state, game, folderId) {
    return state.words.filter(function (w) {
      if (w.game !== game) return false;
      if (folderId === undefined) return true;
      return w.folderId === (folderId || '');
    });
  }

  function priceFolder(state, game) {
    for (var i = 0; i < state.folders.length; i += 1) {
      var f = state.folders[i];
      if (f.game === game && f.kind === PRICE_KIND) return f;
    }
    return null;
  }

  function sameBody(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  /* 收藏当前搜索；同一夹里条件完全相同的条目只更新联赛/时间，不重复占位。 */
  function addWord(state, input) {
    var next = normalize(state);
    var body = input && input.body;
    if (!isBody(body)) return { state: next, id: '', error: '搜索条件为空' };
    if (next.words.length >= MAX_WORDS) return { state: next, id: '', error: '收藏已达上限' };
    var game = gameOf(input.game);
    var folderId = input.folderId ? String(input.folderId) : '';
    if (folderId) {
      var folder = next.folders.filter(function (f) { return f.id === folderId; })[0];
      if (!folder) return { state: next, id: '', error: '收藏夹不存在' };
      if (folder.game !== game) return { state: next, id: '', error: '收藏夹与游戏不符' };
      if (folder.kind === PRICE_KIND) {
        var count = wordsOf(next, game, folderId).length;
        if (count >= MAX_PRICE_ITEMS) {
          return { state: next, id: '', error: '查价文件夹最多 ' + MAX_PRICE_ITEMS + ' 个物品' };
        }
      }
    }
    for (var i = 0; i < next.words.length; i += 1) {
      var w = next.words[i];
      if (w.game === game && w.folderId === folderId && sameBody(w.body, body)) {
        w.league = String(input.league || w.league);
        w.savedAt = nowIso();
        return { state: next, id: w.id, duplicate: true };
      }
    }
    var id = newId('w');
    next.words.push({
      id: id,
      game: game,
      folderId: folderId,
      name: String(input.name || displayName(body)).slice(0, 60),
      league: String(input.league || ''),
      page: String(input.page || ''),
      api: String(input.api || ''),
      body: body,
      savedAt: nowIso()
    });
    return { state: next, id: id, duplicate: false };
  }

  function removeWord(state, id) {
    var next = normalize(state);
    next.words = next.words.filter(function (w) { return w.id !== id; });
    return next;
  }

  function addFolder(state, input) {
    var next = normalize(state);
    var game = gameOf(input && input.game);
    var name = String((input && input.name) || '').trim().slice(0, 24);
    if (!name) return { state: next, id: '', error: '收藏夹名称不能为空' };
    var kind = (input && input.kind === PRICE_KIND) ? PRICE_KIND : 'normal';
    var mine = foldersOf(next, game);
    if (mine.length >= MAX_FOLDERS) return { state: next, id: '', error: '收藏夹数量已达上限' };
    for (var i = 0; i < mine.length; i += 1) {
      if (mine[i].name === name) return { state: next, id: '', error: '同名收藏夹已存在' };
    }
    if (kind === PRICE_KIND && priceFolder(next, game)) {
      return { state: next, id: '', error: '每个游戏只能有一个查价文件夹' };
    }
    var id = newId('f');
    next.folders.push({ id: id, game: game, name: name, kind: kind, createdAt: nowIso() });
    return { state: next, id: id, duplicate: false };
  }

  function renameFolder(state, id, name) {
    var next = normalize(state);
    var label = String(name || '').trim().slice(0, 24);
    if (!label) return { state: next, error: '收藏夹名称不能为空' };
    var folder = null;
    for (var i = 0; i < next.folders.length; i += 1) {
      if (next.folders[i].id === id) folder = next.folders[i];
    }
    if (!folder) return { state: next, error: '收藏夹不存在' };
    var clash = next.folders.some(function (f) {
      return f.id !== id && f.game === folder.game && f.name === label;
    });
    if (clash) return { state: next, error: '同名收藏夹已存在' };
    folder.name = label;
    return { state: next };
  }

  /* 删除收藏夹时条目保留为未分类，避免误删搜索结果。 */
  function removeFolder(state, id) {
    var next = normalize(state);
    next.folders = next.folders.filter(function (f) { return f.id !== id; });
    next.words = next.words.map(function (w) {
      if (w.folderId !== id) return w;
      w.folderId = '';
      return w;
    });
    return next;
  }

  function moveWord(state, id, folderId) {
    var next = normalize(state);
    var target = folderId ? String(folderId) : '';
    var word = null;
    for (var i = 0; i < next.words.length; i += 1) {
      if (next.words[i].id === id) word = next.words[i];
    }
    if (!word) return { state: next, error: '条目不存在' };
    if (target) {
      var folder = next.folders.filter(function (f) { return f.id === target; })[0];
      if (!folder) return { state: next, error: '收藏夹不存在' };
      if (folder.game !== word.game) return { state: next, error: '收藏夹与游戏不符' };
      if (folder.kind === PRICE_KIND && wordsOf(next, word.game, target).length >= MAX_PRICE_ITEMS) {
        return { state: next, error: '查价文件夹最多 ' + MAX_PRICE_ITEMS + ' 个物品' };
      }
    }
    word.folderId = target;
    return { state: next };
  }

  root.PoeCnStore = Object.freeze({
    KEY: KEY,
    VERSION: VERSION,
    MAX_WORDS: MAX_WORDS,
    MAX_PRICE_ITEMS: MAX_PRICE_ITEMS,
    MAX_FOLDERS: MAX_FOLDERS,
    PRICE_KIND: PRICE_KIND,
    empty: empty,
    normalize: normalize,
    isBody: isBody,
    displayName: displayName,
    derivePaths: derivePaths,
    foldersOf: foldersOf,
    wordsOf: wordsOf,
    priceFolder: priceFolder,
    addWord: addWord,
    removeWord: removeWord,
    addFolder: addFolder,
    renameFolder: renameFolder,
    removeFolder: removeFolder,
    moveWord: moveWord,
    newId: newId
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
