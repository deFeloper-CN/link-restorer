// ==UserScript==
// @name         网址链接去和谐还原器
// @name:en      Link Restorer
// @namespace    https://github.com/deFeloper-CN/link-restorer
// @version      0.1.3
// @description  选中网页上被插入干扰字符的链接文本，自动还原并在旁边显示可点击的链接。只在选中时触发，不自动跳转。
// @description:en  Select obfuscated link text on a page to restore the real URL. A popup shows copy and open buttons; triggers only on text selection.
// @author       deFeloper-CN
// @match        *://*/*
// @grant        GM_openInTab
// @grant        GM_setClipboard
// @run-at       document-idle
// @license      MIT
// @homepageURL  https://github.com/deFeloper-CN/link-restorer
// @updateURL    https://raw.githubusercontent.com/deFeloper-CN/link-restorer/main/link-restorer.user.js
// @downloadURL  https://raw.githubusercontent.com/deFeloper-CN/link-restorer/main/link-restorer.user.js
// ==/UserScript==

(function () {
  'use strict';

  var PANEL_ID = '__wb_link_restorer_panel__';
  var lastSelection = '';
  var hideTimer = null;

  /* ---------- 干扰字符清理 ---------- */

  function cleanNoise(text) {
    var s = String(text || '');

    // 全角 -> 半角（（）、＠、／、字母数字等）
    try { s = s.normalize('NFKC'); } catch (e) {}

    // 零宽字符 / 不可见控制字符
    s = s.replace(/[\u200B-\u200F\u2060\uFEFF\u00AD]/g, '');

    // 常见写法替换
    s = s.replace(/hxxp/gi, 'http')
         .replace(/\[\s*\.\s*\]|【\s*\.\s*】|\{\s*\.\s*\}|\(\s*\.\s*\)/g, '.')
         .replace(/\[\s*\/\s*\]|\{\s*\/\s*\}/g, '/')
         .replace(/\[\s*:\s*\]|\{\s*:\s*\}/g, ':')
         .replace(/（\s*点\s*）/g, '.')
         .replace(/点(?=[a-z0-9])/gi, '.')
         .replace(/\[at\]|\(at\)|＠/gi, '@');

    // 去掉括号里的短干扰内容，例如 (删)、(防和谐)、(此处省略)
    s = s.replace(/\([^)]{0,12}\)/g, '')
         .replace(/\[[^]]{0,12}\]/g, '');

    // 去掉中文顿号/句号等紧贴在 URL 结构里的标点
    s = s.replace(/(https?:)\s*[。．、]/gi, '$1/');

    return s;
  }

  function candidatesFrom(text) {
    var cleaned = cleanNoise(text);
    // 宽松抓取：允许中间残留少量非 URL 字符，统一在 validate 阶段再清洗一次
    var re = /(?:https?:\/\/|www\.)[^\s<>"'，。；！？）\]}]+/gi;
    var out = [];
    var m;
    while ((m = re.exec(cleaned)) !== null) {
      var c = m[0].replace(/[.,;:!?)\]}]+$/, '');
      if (c) out.push(c);
    }
    return out;
  }

  function normalizeCandidate(c) {
    // 候选串内部再清一次：去空白、去残留 CJK 与全角标点（用于纯干扰场景）
    var s = c.replace(/\s+/g, '')
             .replace(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g, '')
             .replace(/[（）【】《》「」]/g, '');
    if (/^www\./i.test(s)) s = 'https://' + s;
    return s;
  }

  function validate(raw) {
    if (!raw) return null;
    var tryList = [raw, normalizeCandidate(raw)];
    for (var i = 0; i < tryList.length; i++) {
      var s = tryList[i];
      try {
        var u = new URL(s);
        if (!/^https?:$/.test(u.protocol)) continue;
        if (!/^[\w-]+(\.[\w-]+)+$/.test(u.hostname)) continue;
        return u.href;
      } catch (e) {}
    }
    return null;
  }

  function extractUrls(text) {
    var found = [];
    candidatesFrom(text).forEach(function (c) {
      var url = validate(c);
      if (url && found.indexOf(url) === -1) found.push(url);
    });
    return found;
  }

  /* ---------- 浮层 UI ---------- */

  function removePanel() {
    var old = document.getElementById(PANEL_ID);
    if (old) old.remove();
  }

  function showPanel(urls, rect) {
    removePanel();
    if (!urls.length) return;

    var panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.setAttribute('data-wb-panel', '1');
    panel.style.cssText = [
      'position:fixed',
      'z-index:2147483647',
      'box-sizing:border-box',
      'width:420px',
      'max-width:calc(100vw - 24px)',
      'background:#ffffff',
      'color:#1f2329',
      'border:1px solid #e5e6eb',
      'border-radius:10px',
      'box-shadow:0 8px 28px rgba(0,0,0,.16)',
      'font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
      'padding:10px 12px 12px'
    ].join(';');

    var head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;';
    var title = document.createElement('strong');
    title.textContent = '识别到 ' + urls.length + ' 条链接';
    title.style.cssText = 'font-size:13px;';
    var close = document.createElement('button');
    close.textContent = '×';
    close.type = 'button';
    close.style.cssText = 'border:0;background:transparent;color:#86909c;font-size:18px;line-height:1;cursor:pointer;padding:0 2px;';
    close.onclick = function (e) { e.stopPropagation(); removePanel(); };
    head.appendChild(title);
    head.appendChild(close);
    panel.appendChild(head);

    urls.forEach(function (url) {
      var row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px solid #f2f3f5;';

      var textBox = document.createElement('div');
      textBox.style.cssText = 'flex:1;min-width:0;';
      var host = document.createElement('div');
      try { host.textContent = new URL(url).hostname; } catch (e) { host.textContent = ''; }
      host.style.cssText = 'font-size:12px;color:#86909c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      var full = document.createElement('div');
      full.textContent = url;
      full.title = url;
      full.style.cssText = 'font-size:12px;color:#1f2329;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      textBox.appendChild(host);
      textBox.appendChild(full);
      row.appendChild(textBox);

      var copyBtn = document.createElement('button');
      copyBtn.textContent = '复制';
      copyBtn.type = 'button';
      copyBtn.style.cssText = btnStyle(false);
      copyBtn.onclick = function (e) {
        e.stopPropagation();
        try {
          if (typeof GM_setClipboard === 'function') GM_setClipboard(url);
          else navigator.clipboard.writeText(url);
          copyBtn.textContent = '已复制';
          setTimeout(function () { copyBtn.textContent = '复制'; }, 1200);
        } catch (err) { copyBtn.textContent = '复制失败'; }
      };
      row.appendChild(copyBtn);

      var openBtn = document.createElement('button');
      openBtn.textContent = '打开';
      openBtn.type = 'button';
      openBtn.style.cssText = btnStyle(true);
      openBtn.onclick = function (e) {
        e.stopPropagation();
        if (typeof GM_openInTab === 'function') GM_openInTab(url, { active: false, insert: true });
        else window.open(url, '_blank', 'noopener');
      };
      row.appendChild(openBtn);

      panel.appendChild(row);
    });

    var tip = document.createElement('div');
    tip.textContent = '点击「打开」在新标签页访问，不会自动跳转';
    tip.style.cssText = 'margin-top:8px;font-size:11px;color:#86909c;';
    panel.appendChild(tip);

    var left = Math.min(Math.max(12, rect.left), window.innerWidth - panel.offsetWidth - 12);
    var top = rect.bottom + 8;
    if (top + 140 > window.innerHeight) top = Math.max(12, rect.top - 160);
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';

    document.body.appendChild(panel);
  }

  function btnStyle(primary) {
    return [
      'flex:0 0 auto',
      'border:1px solid ' + (primary ? '#3370ff' : '#e5e6eb'),
      'background:' + (primary ? '#3370ff' : '#ffffff'),
      'color:' + (primary ? '#ffffff' : '#4e5969'),
      'border-radius:6px',
      'padding:5px 10px',
      'font-size:12px',
      'cursor:pointer'
    ].join(';');
  }

  /* ---------- 触发 ---------- */

  function inPanel(node) {
    var p = document.getElementById(PANEL_ID);
    return p && node && p.contains(node);
  }

  function onSelect() {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    if (inPanel(sel.anchorNode) || inPanel(sel.focusNode)) return;

    var text = sel.toString().trim();
    if (!text || text === lastSelection) return;
    lastSelection = text;

    var urls = extractUrls(text);
    if (!urls.length) { removePanel(); return; }

    var rect = sel.getRangeAt(0).getBoundingClientRect();
    showPanel(urls, rect);
  }

  function schedule() {
    clearTimeout(hideTimer);
    setTimeout(onSelect, 60);
  }

  document.addEventListener('mouseup', function (e) {
    if (inPanel(e.target)) return;
    schedule();
  });

  document.addEventListener('keyup', function (e) {
    if (e.shiftKey || e.key === 'Shift' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') schedule();
  });

  document.addEventListener('mousedown', function (e) {
    if (inPanel(e.target)) return;
    var sel = window.getSelection();
    if (sel && sel.isCollapsed) { lastSelection = ''; removePanel(); }
  });

  window.addEventListener('scroll', function () { removePanel(); }, { passive: true });
})();
// ==UserScript==
// @name         网址链接去和谐还原器
// @name:en      Link Restorer
// @namespace    https://github.com/deFeloper-CN/link-restorer
// @version      0.1.2
// @description  选中网页上被插入干扰字符的链接文本，自动还原并在旁边显示可点击的链接。只在选中时触发，不自动跳转。
// @author       deFeloper-CN
// @match        *://*/*
// @grant        GM_openInTab
// @grant        GM_setClipboard
// @run-at       document-idle
// @license      MIT
// @homepageURL  https://github.com/deFeloper-CN/link-restorer
// @updateURL    https://raw.githubusercontent.com/deFeloper-CN/link-restorer/main/link-restorer.user.js
// @downloadURL  https://raw.githubusercontent.com/deFeloper-CN/link-restorer/main/link-restorer.user.js
// ==/UserScript==

(function () {
  'use strict';

  var PANEL_ID = '__wb_link_restorer_panel__';
  var lastSelection = '';
  var hideTimer = null;

  /* ---------- 干扰字符清理 ---------- */

  function cleanNoise(text) {
    var s = String(text || '');

    // 全角 -> 半角（（）、＠、／、字母数字等）
    try { s = s.normalize('NFKC'); } catch (e) {}

    // 零宽字符 / 不可见控制字符
    s = s.replace(/[\u200B-\u200F\u2060\uFEFF\u00AD]/g, '');

    // 常见写法替换
    s = s.replace(/hxxp/gi, 'http')
         .replace(/\[\s*\.\s*\]|【\s*\.\s*】|\{\s*\.\s*\}|\(\s*\.\s*\)/g, '.')
         .replace(/\[\s*\/\s*\]|\{\s*\/\s*\}/g, '/')
         .replace(/\[\s*:\s*\]|\{\s*:\s*\}/g, ':')
         .replace(/（\s*点\s*）/g, '.')
         .replace(/点(?=[a-z0-9])/gi, '.')
         .replace(/\[at\]|\(at\)|＠/gi, '@');

    // 去掉括号里的短干扰内容，例如 (删)、(防和谐)、(此处省略)
    s = s.replace(/\([^)]{0,12}\)/g, '')
         .replace(/\[[^]]{0,12}\]/g, '');

    // 去掉中文顿号/句号等紧贴在 URL 结构里的标点
    s = s.replace(/(https?:)\s*[。．、]/gi, '$1/');

    return s;
  }

  function candidatesFrom(text) {
    var cleaned = cleanNoise(text);
    // 宽松抓取：允许中间残留少量非 URL 字符，统一在 validate 阶段再清洗一次
    var re = /(?:https?:\/\/|www\.)[^\s<>"'，。；！？）\]}]+/gi;
    var out = [];
    var m;
    while ((m = re.exec(cleaned)) !== null) {
      var c = m[0].replace(/[.,;:!?)\]}]+$/, '');
      if (c) out.push(c);
    }
    return out;
  }

  function normalizeCandidate(c) {
    // 候选串内部再清一次：去空白、去残留 CJK 与全角标点（用于纯干扰场景）
    var s = c.replace(/\s+/g, '')
             .replace(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g, '')
             .replace(/[（）【】《》「」]/g, '');
    if (/^www\./i.test(s)) s = 'https://' + s;
    return s;
  }

  function validate(raw) {
    if (!raw) return null;
    var tryList = [raw, normalizeCandidate(raw)];
    for (var i = 0; i < tryList.length; i++) {
      var s = tryList[i];
      try {
        var u = new URL(s);
        if (!/^https?:$/.test(u.protocol)) continue;
        if (!/^[\w-]+(\.[\w-]+)+$/.test(u.hostname)) continue;
        return u.href;
      } catch (e) {}
    }
    return null;
  }

  function extractUrls(text) {
    var found = [];
    candidatesFrom(text).forEach(function (c) {
      var url = validate(c);
      if (url && found.indexOf(url) === -1) found.push(url);
    });
    return found;
  }

  /* ---------- 浮层 UI ---------- */

  function removePanel() {
    var old = document.getElementById(PANEL_ID);
    if (old) old.remove();
  }

  function showPanel(urls, rect) {
    removePanel();
    if (!urls.length) return;

    var panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.setAttribute('data-wb-panel', '1');
    panel.style.cssText = [
      'position:fixed',
      'z-index:2147483647',
      'box-sizing:border-box',
      'width:420px',
      'max-width:calc(100vw - 24px)',
      'background:#ffffff',
      'color:#1f2329',
      'border:1px solid #e5e6eb',
      'border-radius:10px',
      'box-shadow:0 8px 28px rgba(0,0,0,.16)',
      'font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
      'padding:10px 12px 12px'
    ].join(';');

    var head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;';
    var title = document.createElement('strong');
    title.textContent = '识别到 ' + urls.length + ' 条链接';
    title.style.cssText = 'font-size:13px;';
    var close = document.createElement('button');
    close.textContent = '×';
    close.type = 'button';
    close.style.cssText = 'border:0;background:transparent;color:#86909c;font-size:18px;line-height:1;cursor:pointer;padding:0 2px;';
    close.onclick = function (e) { e.stopPropagation(); removePanel(); };
    head.appendChild(title);
    head.appendChild(close);
    panel.appendChild(head);

    urls.forEach(function (url) {
      var row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px solid #f2f3f5;';

      var textBox = document.createElement('div');
      textBox.style.cssText = 'flex:1;min-width:0;';
      var host = document.createElement('div');
      try { host.textContent = new URL(url).hostname; } catch (e) { host.textContent = ''; }
      host.style.cssText = 'font-size:12px;color:#86909c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      var full = document.createElement('div');
      full.textContent = url;
      full.title = url;
      full.style.cssText = 'font-size:12px;color:#1f2329;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      textBox.appendChild(host);
      textBox.appendChild(full);
      row.appendChild(textBox);

      var copyBtn = document.createElement('button');
      copyBtn.textContent = '复制';
      copyBtn.type = 'button';
      copyBtn.style.cssText = btnStyle(false);
      copyBtn.onclick = function (e) {
        e.stopPropagation();
        try {
          if (typeof GM_setClipboard === 'function') GM_setClipboard(url);
          else navigator.clipboard.writeText(url);
          copyBtn.textContent = '已复制';
          setTimeout(function () { copyBtn.textContent = '复制'; }, 1200);
        } catch (err) { copyBtn.textContent = '复制失败'; }
      };
      row.appendChild(copyBtn);

      var openBtn = document.createElement('button');
      openBtn.textContent = '打开';
      openBtn.type = 'button';
      openBtn.style.cssText = btnStyle(true);
      openBtn.onclick = function (e) {
        e.stopPropagation();
        if (typeof GM_openInTab === 'function') GM_openInTab(url, { active: false, insert: true });
        else window.open(url, '_blank', 'noopener');
      };
      row.appendChild(openBtn);

      panel.appendChild(row);
    });

    var tip = document.createElement('div');
    tip.textContent = '点击「打开」在新标签页访问，不会自动跳转';
    tip.style.cssText = 'margin-top:8px;font-size:11px;color:#86909c;';
    panel.appendChild(tip);

    var left = Math.min(Math.max(12, rect.left), window.innerWidth - panel.offsetWidth - 12);
    var top = rect.bottom + 8;
    if (top + 140 > window.innerHeight) top = Math.max(12, rect.top - 160);
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';

    document.body.appendChild(panel);
  }

  function btnStyle(primary) {
    return [
      'flex:0 0 auto',
      'border:1px solid ' + (primary ? '#3370ff' : '#e5e6eb'),
      'background:' + (primary ? '#3370ff' : '#ffffff'),
      'color:' + (primary ? '#ffffff' : '#4e5969'),
      'border-radius:6px',
      'padding:5px 10px',
      'font-size:12px',
      'cursor:pointer'
    ].join(';');
  }

  /* ---------- 触发 ---------- */

  function inPanel(node) {
    var p = document.getElementById(PANEL_ID);
    return p && node && p.contains(node);
  }

  function onSelect() {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    if (inPanel(sel.anchorNode) || inPanel(sel.focusNode)) return;

    var text = sel.toString().trim();
    if (!text || text === lastSelection) return;
    lastSelection = text;

    var urls = extractUrls(text);
    if (!urls.length) { removePanel(); return; }

    var rect = sel.getRangeAt(0).getBoundingClientRect();
    showPanel(urls, rect);
  }

  function schedule() {
    clearTimeout(hideTimer);
    setTimeout(onSelect, 60);
  }

  document.addEventListener('mouseup', function (e) {
    if (inPanel(e.target)) return;
    schedule();
  });

  document.addEventListener('keyup', function (e) {
    if (e.shiftKey || e.key === 'Shift' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') schedule();
  });

  document.addEventListener('mousedown', function (e) {
    if (inPanel(e.target)) return;
    var sel = window.getSelection();
    if (sel && sel.isCollapsed) { lastSelection = ''; removePanel(); }
  });

  window.addEventListener('scroll', function () { removePanel(); }, { passive: true });
})();
