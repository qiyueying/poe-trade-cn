/* Bilingual mod lines: Chinese stays on the line the site rendered, the English
 * original goes underneath in small grey type. The MAIN world cannot hand us
 * objects, so the CN -> EN map arrives as inert JSON in #poe-cn-mod-en. */
(function (root) {
  'use strict';

  var MAP_ID = 'poe-cn-mod-en';
  var CLS = 'poe-cn-en';
  var STYLE_ID = 'poe-cn-bi-style';
  var MARK = 'data-poe-cn-bi';
  var KEY = 'poe-cn-bilingual';
  var SKIP_TAGS = /^(SCRIPT|STYLE|TEXTAREA|INPUT|SELECT|OPTION|CODE|PRE)$/;

  function norm(text) {
    return String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  }

  /* A line is annotatable when its text lives in this element alone: either no
   * element children at all, or nothing but the number spans we wrapped. */
  function isLeaf(el) {
    var kids = el.children;
    if (!kids.length) return true;
    if (kids.length > 4) return false;
    for (var i = 0; i < kids.length; i++) {
      if (!kids[i].classList || !kids[i].classList.contains('poe-cn-num')) return false;
    }
    return true;
  }

  var api = { norm: norm, isLeaf: isLeaf, CLS: CLS };
  root.PoeTradeCnBilingual = api;
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;

  var map = {};
  var lastRaw = null;
  var enabled = true;
  var styled = false;
  var timer = 0;

  function readMap() {
    var node = document.getElementById(MAP_ID);
    if (!node) return false;
    var raw = node.textContent || '';
    if (!raw || raw === lastRaw) return !!Object.keys(map).length;
    lastRaw = raw;
    try { map = JSON.parse(raw) || {}; } catch (e) { return false; }
    return true;
  }

  function injectStyle() {
    if (styled || !document.head) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = '.' + CLS + '{display:block;margin-top:1px;color:#8d8677;font-size:.85em;' +
      'line-height:1.35;font-weight:400;letter-spacing:0}';
    document.head.appendChild(style);
    styled = true;
  }

  function annotate(el) {
    var en = map[norm(el.textContent)];
    if (!en) return 0;
    var span = document.createElement('span');
    span.className = CLS;
    span.textContent = en;
    el.appendChild(span);
    el.setAttribute(MARK, '1');
    return 1;
  }

  function scan(scope) {
    if (!enabled) return 0;
    readMap();
    if (!Object.keys(map).length) return 0;
    injectStyle();
    var target = scope && scope.nodeType === 1 ? scope : document.body;
    if (!target || !target.querySelectorAll) return 0;
    var all = target.querySelectorAll('*');
    var total = 0;
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (SKIP_TAGS.test(el.tagName)) continue;
      /* Marked but the span is gone means the site re-rendered the line with
       * plain text: drop the mark and annotate it again. */
      if (el.getAttribute(MARK) === '1' && el.querySelector('.' + CLS)) continue;
      if (el.closest && el.closest('#poe-cn-panel-host')) continue;
      if (el.querySelector && el.querySelector('.' + CLS)) continue;
      if (!isLeaf(el)) continue;
      total += annotate(el);
    }
    return total;
  }

  function strip() {
    var spans = document.querySelectorAll('.' + CLS);
    for (var i = 0; i < spans.length; i++) {
      if (spans[i].parentNode) spans[i].parentNode.removeChild(spans[i]);
    }
    var marked = document.querySelectorAll('[' + MARK + ']');
    for (var j = 0; j < marked.length; j++) marked[j].removeAttribute(MARK);
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(function () {
      timer = 0;
      scan(document.body);
    }, 200);
  }

  function apply(flag) {
    enabled = flag !== false;
    if (enabled) schedule();
    else strip();
  }

  try {
    chrome.storage.local.get({ 'poe-cn-bilingual': true }, function (stored) {
      apply(stored[KEY]);
    });
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area === 'local' && changes[KEY]) apply(changes[KEY].newValue);
    });
  } catch (e) {
    apply(true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
