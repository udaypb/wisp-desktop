/**
 * InSync Office Add-on Client Script Builder.
 *
 * Generates a self-contained browser IIFE injected into InSync Docs (`/_office/addon.js`)
 * providing Word Preview, Slides Preview, and `.docx` / `.pptx` / `.xlsx` exports.
 *
 * Security invariants:
 * - Auth token lives solely inside the IIFE closure (never localStorage / window).
 * - Zero `innerHTML` with document or user content (strict DOM APIs + sandboxed iframe).
 * - All `/_office/api/*` requests carry `X-Wisp-Office-Token`.
 */

export function buildOfficeAddonClientScript(token: string): string {
  const serializedToken = JSON.stringify(String(token))

  return `(function () {
  if (window.__wispOfficeAddonMounted) return;
  window.__wispOfficeAddonMounted = true;

  var OFFICE_TOKEN = ${serializedToken};
  var STYLE_ID = 'wisp-office-addon-styles';
  var TOPBAR_GROUP_ID = 'wisp-office-topbar-group';
  var FALLBACK_PILL_ID = 'wisp-office-fallback-pill';
  var EXPORT_MENU_ID = 'wisp-office-export-menu';
  var MODAL_ROOT_ID = 'wisp-office-modal-root';
  var ALLOWED_IMG_PROTOCOLS = { 'http:': true, 'https:': true };
  var ALLOWED_DATA_IMAGE_RE = /^data:image\\/(png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=\\s]+$/i;
  var ALLOWED_LINK_PROTOCOLS = { 'http:': true, 'https:': true, 'mailto:': true };

  var state = {
    modalOpen: false,
    activeTab: 'word', // 'word' | 'slides' | 'excel'
    exportMenuOpen: false,
    loading: false,
    error: null,
    notice: null,
    wordPreview: null,
    slidesModel: null,
    slideStrategy: 'auto',
    activeSlideIndex: 0,
    lastIR: null,
    lastHref: window.location.href,
    popoverAnchor: null,
  };

  // --- Utilities ---

  function isDocumentPage() {
    var p = window.location.pathname || '/';
    return p === '/document' || p === '/document/' || p.indexOf('/document/') === 0;
  }

  function detectDocId() {
    try {
      var params = new URLSearchParams(window.location.search);
      return params.get('id') || params.get('docId') || params.get('documentId') || null;
    } catch (e) {
      return null;
    }
  }

  function getAuthToken() {
    try {
      return localStorage.getItem('insync_demo_session_token') || '';
    } catch (e) {
      return '';
    }
  }

  function isDark() {
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }

  function sanitizeImageUrl(raw) {
    if (typeof raw !== 'string') return null;
    var s = raw.trim();
    if (!s || s.length > 5242880) return null;
    if (s.indexOf('data:') === 0) {
      return ALLOWED_DATA_IMAGE_RE.test(s) ? s : null;
    }
    try {
      var u = new URL(s, window.location.origin);
      return ALLOWED_IMG_PROTOCOLS[u.protocol] ? u.href : null;
    } catch (e) {
      return null;
    }
  }

  function sanitizeLinkUrl(raw) {
    if (typeof raw !== 'string') return null;
    var s = raw.trim();
    if (!s) return null;
    try {
      var u = new URL(s, window.location.origin);
      return ALLOWED_LINK_PROTOCOLS[u.protocol] ? u.href : null;
    } catch (e) {
      return null;
    }
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'className') node.className = String(v);
        else if (k === 'textContent') node.textContent = String(v);
        else if (k === 'style' && typeof v === 'object') {
          for (var sk in v) {
            if (Object.prototype.hasOwnProperty.call(v, sk)) {
              node.style[sk] = v[sk];
            }
          }
        } else if (k.indexOf('on') === 0 && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (v === true) {
          node.setAttribute(k, '');
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    if (children !== undefined && children !== null) {
      if (Array.isArray(children)) {
        for (var i = 0; i < children.length; i++) {
          appendChildSafe(node, children[i]);
        }
      } else {
        appendChildSafe(node, children);
      }
    }
    return node;
  }

  function appendChildSafe(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (typeof child === 'string' || typeof child === 'number') {
      parent.appendChild(document.createTextNode(String(child)));
    } else if (child instanceof Node) {
      parent.appendChild(child);
    }
  }

  function svgIcon(name, size) {
    var sz = size || 15;
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', String(sz));
    svg.setAttribute('height', String(sz));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    var shapes = [];
    if (name === 'file-text') {
      shapes = [
        ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
        ['polyline', { points: '14 2 14 8 20 8' }],
        ['line', { x1: '16', y1: '13', x2: '8', y2: '13' }],
        ['line', { x1: '16', y1: '17', x2: '8', y2: '17' }],
        ['line', { x1: '10', y1: '9', x2: '8', y2: '9' }],
      ];
    } else if (name === 'presentation') {
      shapes = [
        ['path', { d: 'M2 3h20' }],
        ['path', { d: 'M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3' }],
        ['path', { d: 'm7 21 5-5 5 5' }],
      ];
    } else if (name === 'table') {
      shapes = [
        ['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2', ry: '2' }],
        ['line', { x1: '3', y1: '9', x2: '21', y2: '9' }],
        ['line', { x1: '3', y1: '15', x2: '21', y2: '15' }],
        ['line', { x1: '9', y1: '3', x2: '9', y2: '21' }],
      ];
    } else if (name === 'download') {
      shapes = [
        ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
        ['polyline', { points: '7 10 12 15 17 10' }],
        ['line', { x1: '12', y1: '15', x2: '12', y2: '3' }],
      ];
    } else if (name === 'chevron-down') {
      shapes = [['polyline', { points: '6 9 12 15 18 9' }]];
    } else if (name === 'chevron-left') {
      shapes = [['polyline', { points: '15 18 9 12 15 6' }]];
    } else if (name === 'chevron-right') {
      shapes = [['polyline', { points: '9 18 15 12 9 6' }]];
    } else if (name === 'x') {
      shapes = [
        ['line', { x1: '18', y1: '6', x2: '6', y2: '18' }],
        ['line', { x1: '6', y1: '6', x2: '18', y2: '18' }],
      ];
    } else if (name === 'refresh') {
      shapes = [
        ['polyline', { points: '23 4 23 10 17 10' }],
        ['path', { d: 'M20.49 15a9 9 0 1 1-2.12-9.36L23 10' }],
      ];
    }

    for (var i = 0; i < shapes.length; i++) {
      var node = document.createElementNS(ns, shapes[i][0]);
      var attrs = shapes[i][1];
      for (var ak in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, ak)) {
          node.setAttribute(ak, attrs[ak]);
        }
      }
      svg.appendChild(node);
    }
    return svg;
  }

  // --- Stylesheet (uses InSync --wisp-* variables) ---

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      '.wisp-office-topbar-group { display: inline-flex; align-items: center; gap: 6px; position: relative; font-family: var(--font-inter, -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, ui-sans-serif, system-ui, sans-serif); }',
      '.wisp-office-btn { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--wisp-border, #e4e2dd); background: var(--wisp-surface, #fff); color: var(--wisp-text, #111827); font-size: 12.5px; font-weight: 500; cursor: pointer; white-space: nowrap; transition: background-color 0.12s, border-color 0.12s; font-family: inherit; }',
      '.wisp-office-btn:hover { background: var(--wisp-surface-hover, #efece6); border-color: var(--wisp-border-strong, #d0cdc6); }',
      '.wisp-office-btn:focus-visible { outline: 2px solid var(--accent-color, #111827); outline-offset: 2px; }',
      '.wisp-office-btn-primary { background: var(--wisp-accent-solid, #111827); color: var(--wisp-accent-contrast, #fff); border-color: transparent; font-weight: 600; }',
      '.wisp-office-btn-primary:hover { background: var(--wisp-accent-hover, #1f2937); border-color: transparent; opacity: 0.96; }',
      '.wisp-office-btn-teal { background: var(--wisp-agent-solid, #0d9488); color: #fff; border-color: transparent; font-weight: 600; }',
      '.wisp-office-btn-teal:hover { filter: brightness(0.95); border-color: transparent; }',
      '.wisp-office-btn:disabled { opacity: 0.55; cursor: not-allowed; }',
      '.wisp-office-fallback-pill { position: fixed; top: 12px; right: 16px; z-index: 2147482400; display: inline-flex; align-items: center; gap: 6px; padding: 5px 8px; border-radius: 9px; border: 1px solid var(--wisp-border, #e4e2dd); background: var(--wisp-surface-elevated, #fff); box-shadow: var(--wisp-shadow-popover, 0 8px 24px #11182714); }',
      '.wisp-office-export-menu { position: fixed; z-index: 2147482900; min-width: 216px; padding: 6px; border-radius: 8px; border: 1px solid var(--wisp-border, #e4e2dd); background: var(--wisp-surface-elevated, #fff); color: var(--wisp-text, #111827); box-shadow: var(--wisp-shadow-popover, 0 8px 24px #11182714); font-family: var(--font-inter, -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif); }',
      '.wisp-office-menu-item { width: 100%; display: flex; align-items: center; gap: 9px; padding: 8px 10px; border: 0; border-radius: 6px; background: transparent; color: inherit; font-size: 13px; text-align: left; cursor: pointer; font-family: inherit; }',
      '.wisp-office-menu-item:hover { background: var(--wisp-surface-hover, #efece6); }',
      '.wisp-office-menu-divider { height: 1px; margin: 4px 2px; background: var(--wisp-border, #e4e2dd); }',
      '.wisp-office-modal-scrim { position: fixed; inset: 0; z-index: 2147482800; background: rgba(15, 17, 22, 0.56); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; padding: 20px; font-family: var(--font-inter, -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, ui-sans-serif, system-ui, sans-serif); }',
      '.wisp-office-modal { width: min(1060px, 96vw); height: min(86vh, 840px); display: flex; flex-direction: column; border-radius: 8px; border: 1px solid var(--wisp-border, #e4e2dd); background: var(--wisp-surface-elevated, #fff); color: var(--wisp-text, #111827); box-shadow: var(--wisp-shadow-popover, 0 18px 48px rgba(0,0,0,0.24)); overflow: hidden; }',
      '.wisp-office-modal-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 18px; background: var(--wisp-chrome-bg, #f7f6f3); border-bottom: 1px solid var(--wisp-border, #e4e2dd); }',
      '.wisp-office-modal-title-wrap { display: flex; align-items: center; gap: 10px; min-width: 0; }',
      '.wisp-office-modal-title { font-size: 14px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 340px; }',
      '.wisp-office-tabs { display: inline-flex; align-items: center; gap: 4px; padding: 3px; border-radius: 8px; background: var(--wisp-surface, #fff); border: 1px solid var(--wisp-border, #e4e2dd); }',
      '.wisp-office-tab { display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border-radius: 6px; border: 0; background: transparent; color: var(--wisp-text-secondary, #4b5563); font-size: 12.5px; font-weight: 500; cursor: pointer; font-family: inherit; }',
      '.wisp-office-tab.active { background: var(--wisp-accent-solid, #111827); color: var(--wisp-accent-contrast, #fff); font-weight: 600; }',
      '.wisp-office-modal-toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding: 10px 18px; border-bottom: 1px solid var(--wisp-border, #e4e2dd); background: var(--wisp-surface, #fff); }',
      '.wisp-office-stats { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--wisp-text-secondary, #4b5563); }',
      '.wisp-office-pill { padding: 3px 9px; border-radius: 999px; border: 1px solid var(--wisp-border, #e4e2dd); background: var(--wisp-chrome-bg, #f7f6f3); font-size: 11.5px; font-weight: 500; }',
      '.wisp-office-modal-body { flex: 1; min-height: 0; overflow: auto; background: var(--wisp-window-bg, #f7f6f3); display: flex; flex-direction: column; }',
      '.wisp-office-iframe { width: 100%; height: 100%; flex: 1; border: 0; background: #e5e7eb; }',
      '.wisp-office-banner { margin: 10px 18px 0; padding: 8px 12px; border-radius: 7px; font-size: 12.5px; font-weight: 500; }',
      '.wisp-office-banner-error { background: rgba(220, 38, 38, 0.12); color: var(--color-danger, #dc2626); border: 1px solid rgba(220, 38, 38, 0.28); }',
      '.wisp-office-banner-notice { background: rgba(13, 148, 136, 0.12); color: var(--wisp-agent-solid, #0d9488); border: 1px solid rgba(13, 148, 136, 0.28); }',
      '.wisp-office-slide-workspace { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: space-between; padding: 18px; gap: 14px; min-height: 0; }',
      '.wisp-office-slide-stage { width: min(820px, 100%); aspect-ratio: 16 / 9; background: #ffffff; color: #111827; border-radius: 8px; border: 1px solid var(--wisp-border, #e4e2dd); box-shadow: 0 10px 30px rgba(0,0,0,0.14); padding: 36px 44px; display: flex; flex-direction: column; overflow: auto; box-sizing: border-box; }',
      '.wisp-office-slide-stage.is-title { justify-content: center; align-items: flex-start; background: linear-gradient(135deg, #111827 0%, #1e293b 100%); color: #f9fafb; }',
      '.wisp-office-slide-title { font-size: 24px; font-weight: 800; letter-spacing: -0.02em; margin: 0 0 14px; line-height: 1.25; }',
      '.wisp-office-slide-stage.is-title .wisp-office-slide-title { font-size: 34px; margin-bottom: 10px; }',
      '.wisp-office-slide-subtitle { font-size: 15px; opacity: 0.82; margin: 0; }',
      '.wisp-office-slide-bullets { margin: 6px 0 12px; padding-left: 22px; font-size: 15px; line-height: 1.6; }',
      '.wisp-office-slide-para { margin: 0 0 10px; font-size: 15px; line-height: 1.6; }',
      '.wisp-office-slide-code { margin: 8px 0; padding: 10px 12px; border-radius: 6px; background: #f3f4f6; color: #111827; font-family: var(--font-mono, monospace); font-size: 12px; overflow: auto; white-space: pre-wrap; }',
      '.wisp-office-slide-table { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 12.5px; }',
      '.wisp-office-slide-table th, .wisp-office-slide-table td { border: 1px solid #d1d5db; padding: 6px 9px; text-align: left; }',
      '.wisp-office-slide-table th { background: #f3f4f6; font-weight: 700; }',
      '.wisp-office-slide-thumbs { width: 100%; display: flex; gap: 8px; overflow-x: auto; padding: 4px 2px; }',
      '.wisp-office-slide-thumb { flex: 0 0 148px; text-align: left; padding: 8px 10px; border-radius: 7px; border: 1px solid var(--wisp-border, #e4e2dd); background: var(--wisp-surface, #fff); color: var(--wisp-text, #111827); cursor: pointer; font-family: inherit; }',
      '.wisp-office-slide-thumb.active { border-color: var(--wisp-agent-solid, #0d9488); box-shadow: 0 0 0 2px rgba(13, 148, 136, 0.22); }',
      '.wisp-office-excel-list { padding: 18px; display: flex; flex-direction: column; gap: 14px; }',
      '.wisp-office-excel-card { border: 1px solid var(--wisp-border, #e4e2dd); border-radius: 8px; background: var(--wisp-surface, #fff); overflow: hidden; }',
      '.wisp-office-excel-card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 14px; background: var(--wisp-chrome-bg, #f7f6f3); border-bottom: 1px solid var(--wisp-border, #e4e2dd); }',
      '.wisp-office-excel-table-wrap { overflow: auto; max-height: 280px; }',
      '.wisp-office-excel-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }',
      '.wisp-office-excel-table th, .wisp-office-excel-table td { border-bottom: 1px solid var(--wisp-border, #e4e2dd); border-right: 1px solid var(--wisp-border, #e4e2dd); padding: 6px 10px; text-align: left; white-space: nowrap; max-width: 260px; overflow: hidden; text-overflow: ellipsis; }',
      '.wisp-office-excel-table th { background: var(--wisp-chrome-bg, #f7f6f3); font-weight: 600; position: sticky; top: 0; }',
      '.wisp-office-select { height: 32px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--wisp-border, #e4e2dd); background: var(--wisp-surface, #fff); color: var(--wisp-text, #111827); font-size: 12.5px; font-family: inherit; }',
    ].join('\\n');

    var styleEl = document.createElement('style');
    styleEl.id = STYLE_ID;
    styleEl.textContent = css;
    (document.head || document.documentElement).appendChild(styleEl);
  }

  // --- DOM & Markdown Document Extraction ---

  function extractInlineRuns(root) {
    var runs = [];

    function pushRun(text, marks) {
      if (!text) return;
      var run = { text: text };
      if (marks.bold) run.bold = true;
      if (marks.italic) run.italic = true;
      if (marks.underline) run.underline = true;
      if (marks.strike) run.strike = true;
      if (marks.code) run.code = true;
      if (marks.link) run.link = marks.link;
      if (marks.color) run.color = marks.color;
      if (marks.highlight) run.highlight = marks.highlight;
      if (marks.subscript) run.subscript = true;
      if (marks.superscript) run.superscript = true;
      var prev = runs[runs.length - 1];
      if (
        prev &&
        Boolean(prev.bold) === Boolean(run.bold) &&
        Boolean(prev.italic) === Boolean(run.italic) &&
        Boolean(prev.underline) === Boolean(run.underline) &&
        Boolean(prev.strike) === Boolean(run.strike) &&
        Boolean(prev.code) === Boolean(run.code) &&
        (prev.link || '') === (run.link || '') &&
        (prev.color || '') === (run.color || '') &&
        (prev.highlight || '') === (run.highlight || '') &&
        Boolean(prev.subscript) === Boolean(run.subscript) &&
        Boolean(prev.superscript) === Boolean(run.superscript)
      ) {
        prev.text += run.text;
      } else {
        runs.push(run);
      }
    }

    function walk(node, marks) {
      if (!node) return;
      if (node.nodeType === 3) {
        var txt = (node.nodeValue || '').replace(/\\u200B/g, '');
        if (txt) pushRun(txt, marks);
        return;
      }
      if (node.nodeType !== 1) return;

      var tag = node.tagName ? node.tagName.toLowerCase() : '';
      var cls = typeof node.className === 'string' ? node.className : '';
      if (cls.indexOf('ProseMirror-trailingBreak') !== -1 || cls.indexOf('linePermalink') !== -1) return;
      if (tag === 'br') {
        pushRun('\\n', marks);
        return;
      }
      if (tag === 'script' || tag === 'style') return;

      var nextMarks = Object.assign({}, marks);
      if (tag === 'strong' || tag === 'b') nextMarks.bold = true;
      if (tag === 'em' || tag === 'i') nextMarks.italic = true;
      if (tag === 'u') nextMarks.underline = true;
      if (tag === 's' || tag === 'del' || tag === 'strike') nextMarks.strike = true;
      if (tag === 'code') nextMarks.code = true;
      if (tag === 'sub') nextMarks.subscript = true;
      if (tag === 'sup') nextMarks.superscript = true;
      if (tag === 'mark') nextMarks.highlight = (node.style && node.style.backgroundColor) || '#fef08a';
      if (tag === 'a') {
        var safeHref = sanitizeLinkUrl(node.getAttribute('href'));
        if (safeHref) nextMarks.link = safeHref;
      }
      if (node.style) {
        var fw = node.style.fontWeight;
        if (fw === 'bold' || Number(fw) >= 600) nextMarks.bold = true;
        if (node.style.fontStyle === 'italic') nextMarks.italic = true;
        var td = node.style.textDecorationLine || node.style.textDecoration || '';
        if (td.indexOf('underline') !== -1) nextMarks.underline = true;
        if (td.indexOf('line-through') !== -1) nextMarks.strike = true;
        if (node.style.color) nextMarks.color = node.style.color;
        if (node.style.backgroundColor && tag !== 'mark') nextMarks.highlight = node.style.backgroundColor;
      }

      for (var i = 0; i < node.childNodes.length; i++) {
        walk(node.childNodes[i], nextMarks);
      }
    }

    walk(root, {});
    return runs;
  }

  function runsToText(runs) {
    var out = '';
    for (var i = 0; i < runs.length; i++) out += runs[i].text || '';
    return out.trim();
  }

  function extractInlineDatabase(containerEl, index) {
    var id =
      containerEl.getAttribute('data-database-id') ||
      (containerEl.parentElement && containerEl.parentElement.getAttribute('data-database-id')) ||
      containerEl.id ||
      'db-' + (index + 1);

    var titleInput = containerEl.querySelector('.idbTitleInput');
    var titleSpan = containerEl.querySelector('.idbTitleText');
    var title = (
      (titleInput && titleInput.value) ||
      (titleSpan && titleSpan.textContent) ||
      'Database ' + (index + 1)
    ).trim() || 'Database ' + (index + 1);

    var columns = [];
    var rows = [];

    // Prefer visible .idbTable, else hidden .idbPrintTable .idbTable (populated when in board/gallery/list view)
    var table =
      containerEl.querySelector('.idbViewContent > .idbTableWrap .idbTable') ||
      containerEl.querySelector('.idbPrintTable .idbTable') ||
      containerEl.querySelector('table.idbTable');

    if (table) {
      var thCells = table.querySelectorAll('thead th.idbThCell');
      if (!thCells || thCells.length === 0) {
        thCells = table.querySelectorAll('thead th:not(.idbThGutter):not(.idbThAdd)');
      }
      for (var c = 0; c < thCells.length; c++) {
        var th = thCells[c];
        var nameEl = th.querySelector('.idbThName');
        var colName = ((nameEl && nameEl.textContent) || th.textContent || 'Column ' + (c + 1)).trim();
        columns.push({
          id: th.getAttribute('data-col-id') || 'col-' + (c + 1),
          name: colName,
          type: c === 0 ? 'title' : 'text',
        });
      }

      var trList = table.querySelectorAll('tbody tr');
      for (var r = 0; r < trList.length; r++) {
        var tr = trList[r];
        var tdCells = tr.querySelectorAll('td.idbTdCell');
        if (!tdCells || tdCells.length === 0) {
          tdCells = tr.querySelectorAll('td:not(.idbTdGutter):not(.idbTdEmpty)');
        }
        if (tdCells.length === 0) continue;
        var rowObj = {};
        for (var ci = 0; ci < tdCells.length; ci++) {
          var td = tdCells[ci];
          if (!columns[ci]) {
            columns.push({ id: 'col-' + (ci + 1), name: 'Column ' + (ci + 1), type: 'text' });
          }
          var col = columns[ci];
          var cb = td.querySelector('.idbCheckbox');
          var multi = td.querySelector('.idbMultiSelect');
          var tagEl = td.querySelector('.idbTag');
          var urlEl = td.querySelector('a.idbUrlCell');
          var emptyEl = td.querySelector('.idbCellEmpty');

          if (cb) {
            col.type = 'checkbox';
            rowObj[col.id] = cb.classList.contains('checked');
          } else if (multi) {
            col.type = 'multi_select';
            var tags = multi.querySelectorAll('.idbTag');
            var tagLabels = [];
            for (var ti = 0; ti < tags.length; ti++) {
              var lbl = (tags[ti].textContent || '').trim();
              if (lbl) tagLabels.push(lbl);
            }
            rowObj[col.id] = tagLabels.join(', ');
          } else if (tagEl) {
            col.type = 'select';
            rowObj[col.id] = (tagEl.textContent || '').trim();
          } else if (urlEl) {
            col.type = 'url';
            rowObj[col.id] = urlEl.getAttribute('href') || (urlEl.textContent || '').trim();
          } else if (emptyEl && !(td.textContent || '').trim()) {
            rowObj[col.id] = '';
          } else {
            var rawVal = (td.textContent || '').trim();
            if (rawVal !== '' && /^-?\\d+(\\.\\d+)?$/.test(rawVal) && isFinite(Number(rawVal)) && col.type !== 'title') {
              rowObj[col.id] = Number(rawVal);
              if (r === 0) col.type = 'number';
            } else {
              rowObj[col.id] = rawVal;
            }
          }
        }
        rows.push(rowObj);
      }
      return { id: id, title: title, columns: columns, rows: rows };
    }

    // Board fallback
    var boardCols = containerEl.querySelectorAll('.idbBoardCol');
    if (boardCols && boardCols.length > 0) {
      columns = [
        { id: 'title', name: 'Title', type: 'title' },
        { id: 'group', name: 'Group', type: 'select' },
      ];
      for (var bi = 0; bi < boardCols.length; bi++) {
        var bCol = boardCols[bi];
        var gName = ((bCol.querySelector('.idbBoardColName') && bCol.querySelector('.idbBoardColName').textContent) || 'Group').trim();
        var cards = bCol.querySelectorAll('.idbBoardCard');
        for (var ki = 0; ki < cards.length; ki++) {
          var cardText = (cards[ki].textContent || '').trim();
          if (cardText) rows.push({ title: cardText, group: gName });
        }
      }
      return { id: id, title: title, columns: columns, rows: rows };
    }

    // Gallery fallback
    var galleryCards = containerEl.querySelectorAll('.idbGalleryCard');
    if (galleryCards && galleryCards.length > 0) {
      var colMap = { title: { id: 'title', name: 'Title', type: 'title' } };
      columns.push(colMap.title);
      for (var gi = 0; gi < galleryCards.length; gi++) {
        var gc = galleryCards[gi];
        var gTitle = ((gc.querySelector('.idbGalleryTitle') && gc.querySelector('.idbGalleryTitle').textContent) || '').trim();
        var gRow = { title: gTitle };
        var props = gc.querySelectorAll('.idbGalleryProp');
        for (var pi = 0; pi < props.length; pi++) {
          var pname = 'Field ' + (pi + 1);
          var pid = 'field-' + (pi + 1);
          if (!colMap[pid]) {
            colMap[pid] = { id: pid, name: pname, type: 'text' };
            columns.push(colMap[pid]);
          }
          gRow[pid] = (props[pi].textContent || '').trim();
        }
        rows.push(gRow);
      }
      return { id: id, title: title, columns: columns, rows: rows };
    }

    // List fallback
    var listRows = containerEl.querySelectorAll('.idbListRow');
    if (listRows && listRows.length > 0) {
      columns = [{ id: 'title', name: 'Name', type: 'title' }];
      var propHeaders = containerEl.querySelectorAll('.idbListPropH');
      for (var lh = 0; lh < propHeaders.length; lh++) {
        columns.push({ id: 'prop-' + (lh + 1), name: (propHeaders[lh].textContent || 'Field ' + (lh + 1)).trim(), type: 'text' });
      }
      for (var lr = 0; lr < listRows.length; lr++) {
        var lRowEl = listRows[lr];
        var lName = ((lRowEl.querySelector('.idbListName') && lRowEl.querySelector('.idbListName').textContent) || '').trim();
        var lObj = { title: lName };
        var lProps = lRowEl.querySelectorAll('.idbListProp, .idbListCell');
        for (var lp = 0; lp < lProps.length; lp++) {
          var cid = columns[lp + 1] ? columns[lp + 1].id : 'prop-' + (lp + 1);
          lObj[cid] = (lProps[lp].textContent || '').trim();
        }
        rows.push(lObj);
      }
    }

    return { id: id, title: title, columns: columns, rows: rows };
  }

  function extractListItems(listEl) {
    var items = [];
    for (var i = 0; i < listEl.children.length; i++) {
      var li = listEl.children[i];
      if (!li.tagName || li.tagName.toLowerCase() !== 'li') continue;
      var checked = undefined;
      if (li.hasAttribute('data-checked')) {
        checked = li.getAttribute('data-checked') === 'true';
      } else {
        var cb = li.querySelector('input[type="checkbox"]');
        if (cb) checked = Boolean(cb.checked);
      }
      var runs = [];
      for (var c = 0; c < li.childNodes.length; c++) {
        var child = li.childNodes[c];
        if (child.nodeType === 1) {
          var ctag = child.tagName.toLowerCase();
          if (ctag === 'ul' || ctag === 'ol' || ctag === 'label') {
            if (ctag === 'label') continue;
            continue;
          }
        }
        var childRuns = extractInlineRuns(child);
        for (var r = 0; r < childRuns.length; r++) runs.push(childRuns[r]);
      }
      items.push({
        checked: checked,
        runs: runs,
        text: runsToText(runs),
      });
    }
    return items;
  }

  function extractTableBlock(tableEl) {
    var headers = [];
    var rows = [];
    var theadRows = tableEl.querySelectorAll('thead > tr');
    var allRows = tableEl.querySelectorAll('tr');
    if (theadRows.length > 0) {
      var hCells = theadRows[0].querySelectorAll('th, td');
      for (var h = 0; h < hCells.length; h++) {
        headers.push((hCells[h].textContent || '').trim());
      }
      var bodyRows = tableEl.querySelectorAll('tbody > tr');
      for (var b = 0; b < bodyRows.length; b++) {
        var rowCells = bodyRows[b].querySelectorAll('td, th');
        var rowVals = [];
        for (var rc = 0; rc < rowCells.length; rc++) rowVals.push((rowCells[rc].textContent || '').trim());
        if (rowVals.length > 0) rows.push(rowVals);
      }
    } else if (allRows.length > 0) {
      var firstCells = allRows[0].querySelectorAll('th, td');
      var hasTh = allRows[0].querySelectorAll('th').length > 0;
      if (hasTh) {
        for (var fh = 0; fh < firstCells.length; fh++) headers.push((firstCells[fh].textContent || '').trim());
      } else {
        for (var fc = 0; fc < firstCells.length; fc++) headers.push('Column ' + (fc + 1));
      }
      var startIdx = hasTh ? 1 : 0;
      for (var ri = startIdx; ri < allRows.length; ri++) {
        var cells = allRows[ri].querySelectorAll('td, th');
        var vals = [];
        for (var ci = 0; ci < cells.length; ci++) vals.push((cells[ci].textContent || '').trim());
        if (vals.length > 0) rows.push(vals);
      }
    }
    return { type: 'table', headers: headers, rows: rows };
  }

  function parseInlineMarkdown(text) {
    var runs = [];
    var s = String(text || '');
    var pattern = /(\\*\\*([^*]+)\\*\\*|~~([^~]+)~~|\`([^\`]+)\`|\\*([^*]+)\\*|\\[([^\\]]+)\\]\\(([^)]+)\\))/g;
    var last = 0;
    var m;
    while ((m = pattern.exec(s)) !== null) {
      if (m.index > last) {
        runs.push({ text: s.slice(last, m.index) });
      }
      if (m[2]) runs.push({ text: m[2], bold: true });
      else if (m[3]) runs.push({ text: m[3], strike: true });
      else if (m[4]) runs.push({ text: m[4], code: true });
      else if (m[5]) runs.push({ text: m[5], italic: true });
      else if (m[6] && m[7]) {
        var href = sanitizeLinkUrl(m[7]);
        runs.push(href ? { text: m[6], link: href } : { text: m[6] });
      }
      last = pattern.lastIndex;
    }
    if (last < s.length) runs.push({ text: s.slice(last) });
    return runs.length ? runs : [{ text: s }];
  }

  function parseMarkdownToBlocks(md) {
    var lines = String(md || '').replace(/\\r\\n/g, '\\n').split('\\n');
    var blocks = [];
    var i = 0;

    while (i < lines.length) {
      var line = lines[i];
      var trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      if (/^(\\*\\s*\\*\\s*\\*|\\-\\s*\\-\\s*\\-|_\\s*_\\s*_)$/.test(trimmed)) {
        blocks.push({ type: 'horizontalRule' });
        i++;
        continue;
      }

      var fenceMatch = trimmed.match(/^\`\`\`(.*)$/);
      if (fenceMatch) {
        var lang = (fenceMatch[1] || '').trim();
        var codeLines = [];
        i++;
        while (i < lines.length && !/^\`\`\`\\s*$/.test(lines[i].trim())) {
          codeLines.push(lines[i]);
          i++;
        }
        i++;
        if (lang.toLowerCase() === 'mermaid') {
          blocks.push({ type: 'mermaid', code: codeLines.join('\\n') });
        } else {
          blocks.push({ type: 'codeBlock', language: lang || undefined, code: codeLines.join('\\n') });
        }
        continue;
      }

      var headingMatch = trimmed.match(/^(#{1,4})\\s+(.+)$/);
      if (headingMatch) {
        blocks.push({
          type: 'heading',
          level: headingMatch[1].length,
          runs: parseInlineMarkdown(headingMatch[2]),
        });
        i++;
        continue;
      }

      var imgMatch = trimmed.match(/^!\\[([^\\]]*)\\]\\(([^)]+)\\)$/);
      if (imgMatch) {
        var imgUrl = sanitizeImageUrl(imgMatch[2]);
        if (imgUrl) {
          blocks.push({ type: 'image', src: imgUrl, alt: imgMatch[1] || '' });
        }
        i++;
        continue;
      }

      if (trimmed.indexOf('>') === 0) {
        var quoteParts = [];
        while (i < lines.length && lines[i].trim().indexOf('>') === 0) {
          quoteParts.push(lines[i].trim().replace(/^>\\s?/, ''));
          i++;
        }
        blocks.push({ type: 'blockquote', runs: parseInlineMarkdown(quoteParts.join(' ')) });
        continue;
      }

      // Markdown table
      if (
        trimmed.indexOf('|') === 0 &&
        i + 1 < lines.length &&
        /^\\|?[\\s:\\-|]+\\|?$/.test(lines[i + 1].trim()) &&
        lines[i + 1].indexOf('-') !== -1
      ) {
        var parseRow = function (rowLine) {
          return rowLine.trim().replace(/^\\|/, '').replace(/\\|$/, '').split('|').map(function (c) { return c.trim(); });
        };
        var headers = parseRow(trimmed);
        i += 2;
        var tRows = [];
        while (i < lines.length && lines[i].trim().indexOf('|') !== -1) {
          tRows.push(parseRow(lines[i]));
          i++;
        }
        blocks.push({ type: 'table', headers: headers, rows: tRows });
        continue;
      }

      // Task list
      if (/^[-*]\\s+\\[[ xX]\\]\\s+/.test(trimmed)) {
        var taskItems = [];
        while (i < lines.length && /^[-*]\\s+\\[[ xX]\\]\\s+/.test(lines[i].trim())) {
          var tm = lines[i].trim().match(/^[-*]\\s+\\[([ xX])\\]\\s+(.*)$/);
          if (tm) {
            taskItems.push({ checked: tm[1].toLowerCase() === 'x', runs: parseInlineMarkdown(tm[2]) });
          }
          i++;
        }
        blocks.push({ type: 'taskList', items: taskItems });
        continue;
      }

      // Bullet list
      if (/^[-*+]\\s+/.test(trimmed)) {
        var bItems = [];
        while (i < lines.length && /^[-*+]\\s+/.test(lines[i].trim())) {
          bItems.push({ runs: parseInlineMarkdown(lines[i].trim().replace(/^[-*+]\\s+/, '')) });
          i++;
        }
        blocks.push({ type: 'bulletList', items: bItems });
        continue;
      }

      // Ordered list
      if (/^\\d+\\.\\s+/.test(trimmed)) {
        var oItems = [];
        while (i < lines.length && /^\\d+\\.\\s+/.test(lines[i].trim())) {
          oItems.push({ runs: parseInlineMarkdown(lines[i].trim().replace(/^\\d+\\.\\s+/, '')) });
          i++;
        }
        blocks.push({ type: 'orderedList', items: oItems });
        continue;
      }

      // Paragraph
      var paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !/^(#{1,4}\\s+|\`\`\`|>|[-*+]\\s+|\\d+\\.\\s+|---+$|\\*\\*\\*+$)/.test(lines[i].trim())
      ) {
        paraLines.push(lines[i].trim());
        i++;
      }
      if (paraLines.length > 0) {
        blocks.push({ type: 'paragraph', runs: parseInlineMarkdown(paraLines.join(' ')) });
      } else {
        i++;
      }
    }

    return blocks;
  }

  function extractDocumentTitle() {
    var titleInput = document.querySelector('.docTitleInput');
    if (titleInput) {
      var val = typeof titleInput.value === 'string' ? titleInput.value : titleInput.textContent;
      if (val && val.trim()) return val.trim();
    }
    var h1 = document.querySelector('.proseMirrorSurface h1');
    if (h1 && h1.textContent && h1.textContent.trim()) return h1.textContent.trim();
    var docTitle = (document.title || '').replace(/\\s*[|\\u2014-]\\s*InSync.*$/i, '').trim();
    return docTitle || 'Untitled Document';
  }

  async function extractDocumentIR() {
    var docId = detectDocId() || undefined;
    var title = extractDocumentTitle();
    var blocks = [];
    var inlineDatabases = [];
    var pm = document.querySelector('.proseMirrorSurface') || document.querySelector('.ProseMirror');
    var cm = document.querySelector('.cm-theme-wrapper');
    var pmVisible = Boolean(pm && pm.offsetParent !== null);

    if (pm && (pmVisible || !cm)) {
      var children = pm.children;
      for (var i = 0; i < children.length; i++) {
        var node = children[i];
        var tag = node.tagName ? node.tagName.toLowerCase() : '';
        var dataType = node.getAttribute ? (node.getAttribute('data-type') || '') : '';

        // Inline Database
        if (dataType === 'inline-database' || (node.classList && node.classList.contains('idbContainer')) || node.querySelector('.idbContainer')) {
          var dbContainer = (node.classList && node.classList.contains('idbContainer')) ? node : node.querySelector('.idbContainer');
          if (dbContainer) {
            var db = extractInlineDatabase(dbContainer, inlineDatabases.length);
            inlineDatabases.push(db);
            blocks.push({ type: 'inlineDatabase', databaseId: db.id, title: db.title });
          }
          continue;
        }

        // Mermaid diagram
        if (dataType === 'mermaid' || (tag === 'pre' && node.getAttribute('data-language') === 'mermaid')) {
          var mCode = node.getAttribute('data-mermaid-code') || node.textContent || '';
          blocks.push({ type: 'mermaid', code: mCode.trim() });
          continue;
        }

        // Headings H1-H4
        if (/^h[1-4]$/.test(tag)) {
          var level = Number(tag.slice(1));
          blocks.push({
            type: 'heading',
            level: level,
            runs: extractInlineRuns(node),
            textAlign: (node.style && node.style.textAlign) || undefined,
          });
          continue;
        }

        // Horizontal rule
        if (tag === 'hr') {
          blocks.push({ type: 'horizontalRule' });
          continue;
        }

        // Standalone image
        if (tag === 'img') {
          var srcDirect = sanitizeImageUrl(node.getAttribute('src'));
          if (srcDirect) {
            blocks.push({
              type: 'image',
              src: srcDirect,
              alt: node.getAttribute('alt') || '',
              title: node.getAttribute('title') || undefined,
            });
          }
          continue;
        }

        // Paragraph (check if pure image paragraph)
        if (tag === 'p') {
          var imgs = node.querySelectorAll('img');
          if (imgs.length === 1 && !(node.textContent || '').trim()) {
            var pImgSrc = sanitizeImageUrl(imgs[0].getAttribute('src'));
            if (pImgSrc) {
              blocks.push({
                type: 'image',
                src: pImgSrc,
                alt: imgs[0].getAttribute('alt') || '',
                title: imgs[0].getAttribute('title') || undefined,
              });
              continue;
            }
          }
          var pRuns = extractInlineRuns(node);
          if (pRuns.length > 0) {
            blocks.push({
              type: 'paragraph',
              runs: pRuns,
              textAlign: (node.style && node.style.textAlign) || undefined,
            });
          }
          continue;
        }

        // Lists (taskList, bulletList, orderedList)
        if (tag === 'ul') {
          if (dataType === 'taskList') {
            blocks.push({ type: 'taskList', items: extractListItems(node) });
          } else {
            blocks.push({ type: 'bulletList', items: extractListItems(node) });
          }
          continue;
        }
        if (tag === 'ol') {
          blocks.push({ type: 'orderedList', items: extractListItems(node) });
          continue;
        }

        // Blockquote
        if (tag === 'blockquote') {
          blocks.push({ type: 'blockquote', runs: extractInlineRuns(node) });
          continue;
        }

        // Code block
        if (tag === 'pre') {
          var codeEl = node.querySelector('code');
          var langAttr = node.getAttribute('data-language') || '';
          if (!langAttr && codeEl && typeof codeEl.className === 'string') {
            var lm = codeEl.className.match(/language-([a-z0-9_+-]+)/i);
            if (lm) langAttr = lm[1];
          }
          blocks.push({
            type: 'codeBlock',
            language: langAttr || undefined,
            code: (codeEl ? codeEl.textContent : node.textContent) || '',
          });
          continue;
        }

        // Table (not inline database)
        if (tag === 'table' || (tag === 'div' && node.querySelector('table:not(.idbTable)'))) {
          var tbl = tag === 'table' ? node : node.querySelector('table:not(.idbTable)');
          if (tbl) blocks.push(extractTableBlock(tbl));
          continue;
        }

        // Generic container fallback
        var fallbackRuns = extractInlineRuns(node);
        if (fallbackRuns.length > 0) {
          blocks.push({ type: 'paragraph', runs: fallbackRuns });
        }
      }
    } else if (cm) {
      // Markdown view fallback: fetch canonical markdown if docId available, else read CodeMirror DOM
      var mdText = '';
      if (docId) {
        try {
          var hdrs = {};
          var tok = getAuthToken();
          if (tok) hdrs['Authorization'] = 'Bearer ' + tok;
          var mdRes = await fetch('/api/documents/' + encodeURIComponent(docId) + '/markdown', { headers: hdrs });
          if (mdRes.ok) {
            var mdJson = await mdRes.json();
            if (mdJson && typeof mdJson.markdown === 'string') mdText = mdJson.markdown;
          }
        } catch (e) {
          // fallback to CodeMirror DOM below
        }
      }
      if (!mdText) {
        var cmLines = cm.querySelectorAll('.cm-line');
        var rawLines = [];
        for (var li = 0; li < cmLines.length; li++) {
          rawLines.push(cmLines[li].textContent || '');
        }
        mdText = rawLines.join('\\n');
      }
      blocks = parseMarkdownToBlocks(mdText);
    }

    return {
      title: title,
      docId: docId,
      updatedAt: new Date().toISOString(),
      blocks: blocks,
      inlineDatabases: inlineDatabases,
    };
  }

  // --- API Helpers ---

  async function officeApiPost(path, payload) {
    var res = await fetch(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Wisp-Office-Token': OFFICE_TOKEN,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      var errMsg = 'Request failed (' + res.status + ')';
      try {
        var errJson = await res.json();
        if (errJson && errJson.error) errMsg = errJson.error;
      } catch (e) {}
      throw new Error(errMsg);
    }
    return res;
  }

  function parseFilenameFromHeader(headerVal, fallback) {
    if (!headerVal) return fallback;
    var starMatch = headerVal.match(/filename\\*=UTF-8''([^;\\s]+)/i);
    if (starMatch && starMatch[1]) {
      try {
        var dec = decodeURIComponent(starMatch[1]).replace(/[\\\\/]/g, '_');
        if (dec) return dec;
      } catch (e) {}
    }
    var basicMatch = headerVal.match(/filename="([^"]+)"/i);
    if (basicMatch && basicMatch[1]) {
      return basicMatch[1].replace(/[\\\\/]/g, '_');
    }
    return fallback;
  }

  async function exportFormat(format, options, customIR) {
    state.error = null;
    state.notice = null;
    try {
      var ir = customIR || (await extractDocumentIR());
      var res = await officeApiPost('/_office/api/export', {
        format: format,
        document: ir,
        options: options || {},
      });
      var blob = await res.blob();
      var cd = res.headers.get('Content-Disposition');
      var filename = parseFilenameFromHeader(cd, (ir.title || 'document').replace(/[^a-z0-9._-]+/gi, '_') + '.' + format);
      var objUrl = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(objUrl);
        if (a.parentNode) a.parentNode.removeChild(a);
      }, 1000);
      state.notice = 'Exported ' + filename;
      if (state.modalOpen) renderModal();
    } catch (err) {
      state.error = err && err.message ? err.message : 'Export failed';
      if (state.modalOpen) renderModal();
    }
  }

  async function loadWordPreview() {
    state.loading = true;
    state.error = null;
    renderModal();
    try {
      var ir = await extractDocumentIR();
      state.lastIR = ir;
      var res = await officeApiPost('/_office/api/preview/word', { document: ir });
      state.wordPreview = await res.json();
    } catch (err) {
      state.error = err && err.message ? err.message : 'Failed to load Word preview';
    } finally {
      state.loading = false;
      renderModal();
    }
  }

  async function loadSlidesPreview(strategy) {
    state.loading = true;
    state.error = null;
    if (strategy) state.slideStrategy = strategy;
    renderModal();
    try {
      var ir = await extractDocumentIR();
      state.lastIR = ir;
      var res = await officeApiPost('/_office/api/preview/slides', {
        document: ir,
        strategy: state.slideStrategy,
      });
      state.slidesModel = await res.json();
      state.activeSlideIndex = 0;
    } catch (err) {
      state.error = err && err.message ? err.message : 'Failed to build slides preview';
    } finally {
      state.loading = false;
      renderModal();
    }
  }

  async function loadExcelPreview() {
    state.loading = true;
    state.error = null;
    renderModal();
    try {
      state.lastIR = await extractDocumentIR();
    } catch (err) {
      state.error = err && err.message ? err.message : 'Failed to extract databases';
    } finally {
      state.loading = false;
      renderModal();
    }
  }

  function openModal(tab) {
    ensureStyles();
    closeExportMenu();
    state.modalOpen = true;
    state.activeTab = tab || 'word';
    state.notice = null;
    state.error = null;
    if (state.activeTab === 'word') void loadWordPreview();
    else if (state.activeTab === 'slides') void loadSlidesPreview();
    else void loadExcelPreview();
  }

  function closeModal() {
    state.modalOpen = false;
    var root = document.getElementById(MODAL_ROOT_ID);
    if (root && root.parentNode) root.parentNode.removeChild(root);
  }

  // --- Export Dropdown Menu ---

  function closeExportMenu() {
    state.exportMenuOpen = false;
    var menu = document.getElementById(EXPORT_MENU_ID);
    if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
  }

  function toggleExportMenu(anchorEl) {
    if (state.exportMenuOpen) {
      closeExportMenu();
      return;
    }
    ensureStyles();
    state.exportMenuOpen = true;
    var rect = anchorEl.getBoundingClientRect();
    var menu = el('div', {
      id: EXPORT_MENU_ID,
      className: 'wisp-office-export-menu',
      role: 'menu',
      style: {
        top: Math.round(rect.bottom + 6) + 'px',
        right: Math.max(12, Math.round(window.innerWidth - rect.right)) + 'px',
      },
    }, [
      el('button', {
        type: 'button',
        className: 'wisp-office-menu-item',
        onClick: function () { closeExportMenu(); void exportFormat('docx'); },
      }, [svgIcon('file-text', 15), el('span', { textContent: 'Word (.docx)' })]),
      el('button', {
        type: 'button',
        className: 'wisp-office-menu-item',
        onClick: function () { closeExportMenu(); void exportFormat('pptx', { slideSplit: state.slideStrategy }); },
      }, [svgIcon('presentation', 15), el('span', { textContent: 'PowerPoint (.pptx)' })]),
      el('button', {
        type: 'button',
        className: 'wisp-office-menu-item',
        onClick: function () { closeExportMenu(); void exportFormat('xlsx'); },
      }, [svgIcon('table', 15), el('span', { textContent: 'Excel (.xlsx)' })]),
      el('div', { className: 'wisp-office-menu-divider' }),
      el('button', {
        type: 'button',
        className: 'wisp-office-menu-item',
        onClick: function () { openModal('word'); },
      }, [svgIcon('download', 15), el('span', { textContent: 'Open Office Preview...' })]),
    ]);
    document.body.appendChild(menu);
  }

  // --- Modal Rendering (Strict DOM APIs) ---

  function renderModal() {
    if (!state.modalOpen) return;
    ensureStyles();
    var existing = document.getElementById(MODAL_ROOT_ID);
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

    var ir = state.lastIR || { title: extractDocumentTitle(), blocks: [], inlineDatabases: [] };

    var switchTab = function (tab) {
      state.activeTab = tab;
      state.notice = null;
      state.error = null;
      if (tab === 'word') void loadWordPreview();
      else if (tab === 'slides') void loadSlidesPreview();
      else void loadExcelPreview();
    };

    var header = el('div', { className: 'wisp-office-modal-header' }, [
      el('div', { className: 'wisp-office-modal-title-wrap' }, [
        svgIcon('file-text', 16),
        el('div', { className: 'wisp-office-modal-title', textContent: ir.title || 'Untitled Document' }),
      ]),
      el('div', { className: 'wisp-office-tabs', role: 'tablist' }, [
        el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': state.activeTab === 'word' ? 'true' : 'false',
          className: 'wisp-office-tab' + (state.activeTab === 'word' ? ' active' : ''),
          onClick: function () { switchTab('word'); },
        }, [svgIcon('file-text', 14), 'Word Preview']),
        el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': state.activeTab === 'slides' ? 'true' : 'false',
          className: 'wisp-office-tab' + (state.activeTab === 'slides' ? ' active' : ''),
          onClick: function () { switchTab('slides'); },
        }, [svgIcon('presentation', 14), 'Slides']),
        el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': state.activeTab === 'excel' ? 'true' : 'false',
          className: 'wisp-office-tab' + (state.activeTab === 'excel' ? ' active' : ''),
          onClick: function () { switchTab('excel'); },
        }, [svgIcon('table', 14), 'Excel Databases']),
      ]),
      el('button', {
        type: 'button',
        className: 'wisp-office-btn',
        'aria-label': 'Close Office preview',
        onClick: closeModal,
      }, [svgIcon('x', 15)]),
    ]);

    var toolbarLeft = el('div', { className: 'wisp-office-stats' });
    var toolbarRight = el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } });

    var body = el('div', { className: 'wisp-office-modal-body' });

    if (state.error) {
      body.appendChild(el('div', { className: 'wisp-office-banner wisp-office-banner-error', textContent: state.error }));
    }
    if (state.notice) {
      body.appendChild(el('div', { className: 'wisp-office-banner wisp-office-banner-notice', textContent: state.notice }));
    }

    if (state.activeTab === 'word') {
      var wp = state.wordPreview;
      if (wp) {
        toolbarLeft.appendChild(el('span', { className: 'wisp-office-pill', textContent: (wp.wordCount || 0) + ' words' }));
        toolbarLeft.appendChild(el('span', { className: 'wisp-office-pill', textContent: '~' + (wp.pageEstimate || 1) + ' page' + (wp.pageEstimate === 1 ? '' : 's') }));
        toolbarLeft.appendChild(el('span', { className: 'wisp-office-pill', textContent: (wp.databaseCount || 0) + ' inline DB' + (wp.databaseCount === 1 ? '' : 's') }));
      } else {
        toolbarLeft.appendChild(el('span', { textContent: state.loading ? 'Rendering MS Word print layout...' : 'Ready' }));
      }
      toolbarRight.appendChild(el('button', {
        type: 'button',
        className: 'wisp-office-btn',
        disabled: state.loading,
        onClick: function () { void loadWordPreview(); },
      }, [svgIcon('refresh', 14), 'Refresh']));
      toolbarRight.appendChild(el('button', {
        type: 'button',
        className: 'wisp-office-btn wisp-office-btn-primary',
        disabled: state.loading,
        onClick: function () { void exportFormat('docx', {}, state.lastIR); },
      }, [svgIcon('download', 14), 'Download .docx']));

      if (wp && typeof wp.html === 'string') {
        var iframe = el('iframe', {
          className: 'wisp-office-iframe',
          title: 'MS Word Print Preview',
          sandbox: '',
        });
        iframe.srcdoc = wp.html;
        body.appendChild(iframe);
      } else if (state.loading) {
        body.appendChild(el('div', { style: { padding: '28px', textAlign: 'center', fontSize: '13px' }, textContent: 'Generating Word preview...' }));
      }
    } else if (state.activeTab === 'slides') {
      var sm = state.slidesModel;
      var slides = (sm && Array.isArray(sm.slides)) ? sm.slides : [];
      var curIdx = Math.max(0, Math.min(state.activeSlideIndex, Math.max(0, slides.length - 1)));
      var curSlide = slides[curIdx] || null;

      var strategySelect = el('select', {
        className: 'wisp-office-select',
        'aria-label': 'Slide split strategy',
        onChange: function (e) { void loadSlidesPreview(e.target.value); },
      }, [
        el('option', { value: 'auto', textContent: 'Split: Auto', selected: state.slideStrategy === 'auto' }),
        el('option', { value: 'headings', textContent: 'Split: Headings', selected: state.slideStrategy === 'headings' }),
        el('option', { value: 'dividers', textContent: 'Split: Dividers (---)', selected: state.slideStrategy === 'dividers' }),
      ]);
      toolbarLeft.appendChild(strategySelect);
      if (slides.length > 0) {
        toolbarLeft.appendChild(el('span', { className: 'wisp-office-pill', textContent: 'Slide ' + (curIdx + 1) + ' of ' + slides.length }));
      }

      toolbarRight.appendChild(el('button', {
        type: 'button',
        className: 'wisp-office-btn',
        disabled: curIdx <= 0,
        onClick: function () { state.activeSlideIndex = Math.max(0, curIdx - 1); renderModal(); },
      }, [svgIcon('chevron-left', 14), 'Prev']));
      toolbarRight.appendChild(el('button', {
        type: 'button',
        className: 'wisp-office-btn',
        disabled: curIdx >= slides.length - 1,
        onClick: function () { state.activeSlideIndex = Math.min(slides.length - 1, curIdx + 1); renderModal(); },
      }, ['Next', svgIcon('chevron-right', 14)]));
      toolbarRight.appendChild(el('button', {
        type: 'button',
        className: 'wisp-office-btn wisp-office-btn-primary',
        disabled: state.loading,
        onClick: function () { void exportFormat('pptx', { slideSplit: state.slideStrategy }, state.lastIR); },
      }, [svgIcon('download', 14), 'Download .pptx']));

      if (curSlide) {
        var stage = el('div', { className: 'wisp-office-slide-stage' + (curSlide.kind === 'title' ? ' is-title' : '') });
        stage.appendChild(el('h2', { className: 'wisp-office-slide-title', textContent: curSlide.title || 'Slide ' + (curIdx + 1) }));
        if (curSlide.subtitle) {
          stage.appendChild(el('p', { className: 'wisp-office-slide-subtitle', textContent: curSlide.subtitle }));
        }
        if (Array.isArray(curSlide.paragraphs)) {
          for (var pi = 0; pi < curSlide.paragraphs.length; pi++) {
            stage.appendChild(el('p', { className: 'wisp-office-slide-para', textContent: curSlide.paragraphs[pi] }));
          }
        }
        if (Array.isArray(curSlide.bullets) && curSlide.bullets.length > 0) {
          var ul = el('ul', { className: 'wisp-office-slide-bullets' });
          for (var bi = 0; bi < curSlide.bullets.length; bi++) {
            ul.appendChild(el('li', { textContent: curSlide.bullets[bi] }));
          }
          stage.appendChild(ul);
        }
        if (Array.isArray(curSlide.codeBlocks)) {
          for (var ci = 0; ci < curSlide.codeBlocks.length; ci++) {
            stage.appendChild(el('pre', { className: 'wisp-office-slide-code', textContent: curSlide.codeBlocks[ci].code || '' }));
          }
        }
        if (Array.isArray(curSlide.tables)) {
          for (var ti = 0; ti < curSlide.tables.length; ti++) {
            var tblData = curSlide.tables[ti];
            var stbl = el('table', { className: 'wisp-office-slide-table' });
            if (Array.isArray(tblData.headers) && tblData.headers.length > 0) {
              var sthead = el('thead');
              var str = el('tr');
              for (var hi = 0; hi < tblData.headers.length; hi++) {
                str.appendChild(el('th', { textContent: tblData.headers[hi] }));
              }
              sthead.appendChild(str);
              stbl.appendChild(sthead);
            }
            if (Array.isArray(tblData.rows)) {
              var stbody = el('tbody');
              for (var ri = 0; ri < tblData.rows.length; ri++) {
                var rtr = el('tr');
                for (var rci = 0; rci < tblData.rows[ri].length; rci++) {
                  rtr.appendChild(el('td', { textContent: tblData.rows[ri][rci] }));
                }
                stbody.appendChild(rtr);
              }
              stbl.appendChild(stbody);
            }
            stage.appendChild(stbl);
          }
        }

        var thumbStrip = el('div', { className: 'wisp-office-slide-thumbs' });
        for (var si = 0; si < slides.length; si++) {
          (function (idx, sl) {
            thumbStrip.appendChild(el('button', {
              type: 'button',
              className: 'wisp-office-slide-thumb' + (idx === curIdx ? ' active' : ''),
              onClick: function () { state.activeSlideIndex = idx; renderModal(); },
            }, [
              el('div', { style: { fontSize: '10.5px', opacity: '0.65', marginBottom: '2px' }, textContent: 'Slide ' + (idx + 1) }),
              el('div', { style: { fontSize: '12px', fontWeight: '600', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }, textContent: sl.title || 'Untitled' }),
            ]));
          })(si, slides[si]);
        }

        body.appendChild(el('div', { className: 'wisp-office-slide-workspace' }, [stage, thumbStrip]));
      } else {
        body.appendChild(el('div', { style: { padding: '28px', textAlign: 'center', fontSize: '13px' }, textContent: state.loading ? 'Building slides...' : 'No slides detected.' }));
      }
    } else {
      // Excel Databases tab
      var dbs = Array.isArray(ir.inlineDatabases) ? ir.inlineDatabases : [];
      var docTables = [];
      if (dbs.length === 0 && Array.isArray(ir.blocks)) {
        for (var bIdx = 0; bIdx < ir.blocks.length; bIdx++) {
          var blk = ir.blocks[bIdx];
          if (blk && blk.type === 'table') {
            docTables.push({
              id: 'table-' + (docTables.length + 1),
              title: 'Document Table ' + (docTables.length + 1),
              columns: (blk.headers || []).map(function (h, i) { return { id: 'c' + i, name: h || 'Column ' + (i + 1), type: 'text' }; }),
              rows: (blk.rows || []).map(function (r) {
                var o = {};
                for (var ri2 = 0; ri2 < (blk.headers || []).length; ri2++) o['c' + ri2] = r[ri2] !== undefined ? r[ri2] : '';
                return o;
              }),
              isFallbackTable: true,
            });
          }
        }
      }
      var sheets = dbs.length > 0 ? dbs : docTables;
      toolbarLeft.appendChild(el('span', { className: 'wisp-office-pill', textContent: dbs.length + ' inline database' + (dbs.length === 1 ? '' : 's') }));
      if (dbs.length === 0 && docTables.length > 0) {
        toolbarLeft.appendChild(el('span', { className: 'wisp-office-pill', textContent: docTables.length + ' document table fallback' }));
      }
      toolbarRight.appendChild(el('button', {
        type: 'button',
        className: 'wisp-office-btn wisp-office-btn-primary',
        disabled: sheets.length === 0,
        onClick: function () { void exportFormat('xlsx', {}, state.lastIR); },
      }, [svgIcon('download', 14), 'Export All (.xlsx)']));

      var listWrap = el('div', { className: 'wisp-office-excel-list' });
      if (sheets.length === 0) {
        listWrap.appendChild(el('div', {
          className: 'wisp-office-excel-card',
          style: { padding: '24px', textAlign: 'center', fontSize: '13px' },
          textContent: 'No inline databases or tables found in this document yet.',
        }));
      } else {
        for (var di = 0; di < sheets.length; di++) {
          (function (db) {
            var card = el('div', { className: 'wisp-office-excel-card' });
            card.appendChild(el('div', { className: 'wisp-office-excel-card-head' }, [
              el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, [
                svgIcon('table', 15),
                el('strong', { style: { fontSize: '13.5px' }, textContent: db.title || 'Database' }),
                el('span', { className: 'wisp-office-pill', textContent: (db.columns ? db.columns.length : 0) + ' cols · ' + (db.rows ? db.rows.length : 0) + ' rows' }),
              ]),
              el('button', {
                type: 'button',
                className: 'wisp-office-btn wisp-office-btn-teal',
                onClick: function () {
                  void exportFormat('xlsx', db.isFallbackTable ? {} : { databaseId: db.id }, state.lastIR);
                },
              }, [svgIcon('download', 14), 'Export .xlsx']),
            ]));

            var tblWrap = el('div', { className: 'wisp-office-excel-table-wrap' });
            var tbl = el('table', { className: 'wisp-office-excel-table' });
            var thead = el('thead');
            var htr = el('tr');
            var cols = db.columns || [];
            for (var ci2 = 0; ci2 < cols.length; ci2++) {
              htr.appendChild(el('th', { textContent: cols[ci2].name || cols[ci2].id }));
            }
            thead.appendChild(htr);
            tbl.appendChild(thead);

            var tbody = el('tbody');
            var dRows = db.rows || [];
            for (var rj = 0; rj < dRows.length; rj++) {
              var rtr = el('tr');
              for (var cj = 0; cj < cols.length; cj++) {
                var val = dRows[rj][cols[cj].id];
                var display = val === true ? '✓' : val === false ? '☐' : (val === null || val === undefined ? '' : String(val));
                rtr.appendChild(el('td', { textContent: display }));
              }
              tbody.appendChild(rtr);
            }
            tbl.appendChild(tbody);
            tblWrap.appendChild(tbl);
            card.appendChild(tblWrap);
            listWrap.appendChild(card);
          })(sheets[di]);
        }
      }
      body.appendChild(listWrap);
    }

    var toolbar = el('div', { className: 'wisp-office-modal-toolbar' }, [toolbarLeft, toolbarRight]);
    var modal = el('div', {
      className: 'wisp-office-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'InSync Office Preview and Export',
      onClick: function (e) { e.stopPropagation(); },
    }, [header, toolbar, body]);

    var scrim = el('div', {
      id: MODAL_ROOT_ID,
      className: 'wisp-office-modal-scrim',
      onClick: closeModal,
    }, [modal]);

    document.body.appendChild(scrim);
  }

  // --- Host UI Injection ---

  function buildTopbarButtons() {
    var group = el('div', { id: TOPBAR_GROUP_ID, className: 'wisp-office-topbar-group' }, [
      el('button', {
        type: 'button',
        className: 'wisp-office-btn',
        'data-wisp-office-action': 'word',
        title: 'Preview document in MS Word layout',
        onClick: function () { openModal('word'); },
      }, [svgIcon('file-text', 15), el('span', { textContent: 'Word Preview' })]),
      el('button', {
        type: 'button',
        className: 'wisp-office-btn',
        'data-wisp-office-action': 'slides',
        title: 'Preview document as PowerPoint slides',
        onClick: function () { openModal('slides'); },
      }, [svgIcon('presentation', 15), el('span', { textContent: 'Slides' })]),
      el('button', {
        type: 'button',
        className: 'wisp-office-btn',
        'data-wisp-office-action': 'export-menu',
        'aria-haspopup': 'menu',
        title: 'Export as Word, PowerPoint, or Excel',
        onClick: function (e) {
          e.stopPropagation();
          toggleExportMenu(e.currentTarget);
        },
      }, [svgIcon('download', 15), el('span', { textContent: 'Export' }), svgIcon('chevron-down', 13)]),
    ]);
    return group;
  }

  function removeTopbarAndFallback() {
    var topbarGroup = document.getElementById(TOPBAR_GROUP_ID);
    if (topbarGroup && topbarGroup.parentNode) topbarGroup.parentNode.removeChild(topbarGroup);
    var pill = document.getElementById(FALLBACK_PILL_ID);
    if (pill && pill.parentNode) pill.parentNode.removeChild(pill);
    closeExportMenu();
  }

  function syncTopbarQuickActions() {
    if (!isDocumentPage()) {
      removeTopbarAndFallback();
      if (state.modalOpen) closeModal();
      return;
    }

    var hasEditor = Boolean(
      document.querySelector('.editorTopBar') ||
      document.querySelector('.proseMirrorSurface') ||
      document.querySelector('.cm-theme-wrapper')
    );
    if (!hasEditor) {
      removeTopbarAndFallback();
      return;
    }

    ensureStyles();
    var editorStatus = document.querySelector('.editorTopBar .editorStatus');
    if (editorStatus) {
      var oldPill = document.getElementById(FALLBACK_PILL_ID);
      if (oldPill && oldPill.parentNode) oldPill.parentNode.removeChild(oldPill);

      var existingGroup = document.getElementById(TOPBAR_GROUP_ID);
      if (!existingGroup || !editorStatus.contains(existingGroup)) {
        if (existingGroup && existingGroup.parentNode) existingGroup.parentNode.removeChild(existingGroup);
        var group = buildTopbarButtons();
        var anchor = editorStatus.querySelector('.shareButton') || editorStatus.querySelector('.documentOptionsTrigger');
        if (anchor && anchor.parentNode === editorStatus) {
          editorStatus.insertBefore(group, anchor);
        } else {
          editorStatus.appendChild(group);
        }
      }
    } else {
      var existingTopGroup = document.getElementById(TOPBAR_GROUP_ID);
      if (existingTopGroup && existingTopGroup.parentNode) existingTopGroup.parentNode.removeChild(existingTopGroup);
      if (!document.getElementById(FALLBACK_PILL_ID)) {
        var pill = el('div', { id: FALLBACK_PILL_ID, className: 'wisp-office-fallback-pill' }, [buildTopbarButtons()]);
        document.body.appendChild(pill);
      }
    }
  }

  function syncInlineDatabaseButtons() {
    if (!isDocumentPage()) return;
    var containers = document.querySelectorAll('.idbContainer');
    for (var i = 0; i < containers.length; i++) {
      (function (container, idx) {
        var header = container.querySelector('.idbHeader');
        if (!header) return;
        if (header.querySelector('[data-wisp-office-idb-btn="1"]')) return;

        var actionBar = header.querySelector('.idbActionBar') || header;
        var btn = el('button', {
          type: 'button',
          className: 'idbActionBtn wisp-office-idb-export-btn',
          'data-wisp-office-idb-btn': '1',
          title: 'Export this inline database to Excel (.xlsx)',
          onClick: function (e) {
            e.preventDefault();
            e.stopPropagation();
            void (async function () {
              var ir = await extractDocumentIR();
              var db = extractInlineDatabase(container, idx);
              var matched = null;
              for (var k = 0; k < ir.inlineDatabases.length; k++) {
                if (ir.inlineDatabases[k].id === db.id || ir.inlineDatabases[k].title === db.title) {
                  matched = ir.inlineDatabases[k];
                  break;
                }
              }
              if (!matched) {
                ir.inlineDatabases.push(db);
                matched = db;
              }
              await exportFormat('xlsx', { databaseId: matched.id }, ir);
            })();
          },
        }, [svgIcon('table', 13), ' Export .xlsx']);
        actionBar.appendChild(btn);
      })(containers[i], i);
    }
  }

  function syncDocumentOptionsPopover() {
    var popover = document.querySelector('.documentOptionsPopover');
    if (!popover || popover.getAttribute('data-wisp-office-injected') === '1') return;
    popover.setAttribute('data-wisp-office-injected', '1');

    var targetSection = popover.querySelector('[aria-label="Export"]');
    if (!targetSection) {
      var items = popover.querySelectorAll('.documentOptionsItem');
      for (var i = 0; i < items.length; i++) {
        if ((items[i].textContent || '').indexOf('Export PDF') !== -1) {
          targetSection = items[i].parentElement;
          break;
        }
      }
    }
    if (!targetSection) {
      targetSection = el('div', { className: 'documentOptionsSection', role: 'group', 'aria-label': 'Office Export' });
      popover.appendChild(targetSection);
    }

    var addItem = function (label, iconName, onClick) {
      targetSection.appendChild(el('button', {
        type: 'button',
        className: 'documentOptionsItem',
        'data-wisp-office-popover': '1',
        onClick: onClick,
      }, [svgIcon(iconName, 16), el('span', { textContent: label })]));
    };

    addItem('MS Word (.docx)', 'file-text', function () { void exportFormat('docx'); });
    addItem('PowerPoint (.pptx)', 'presentation', function () { void exportFormat('pptx', { slideSplit: state.slideStrategy }); });
    addItem('Excel Databases (.xlsx)', 'table', function () { void exportFormat('xlsx'); });
  }

  function syncAll() {
    syncTopbarQuickActions();
    syncInlineDatabaseButtons();
    syncDocumentOptionsPopover();
  }

  // --- Listeners & Lifecycle ---

  var syncScheduled = false;
  function scheduleSync() {
    if (syncScheduled) return;
    syncScheduled = true;
    var raf = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame : function (fn) { return setTimeout(fn, 16); };
    raf(function () {
      syncScheduled = false;
      syncAll();
    });
  }

  if (typeof MutationObserver === 'function' && document.body) {
    var observer = new MutationObserver(function () {
      scheduleSync();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  document.addEventListener('click', function (e) {
    if (state.exportMenuOpen) {
      var menu = document.getElementById(EXPORT_MENU_ID);
      var btn = document.querySelector('[data-wisp-office-action="export-menu"]');
      if (menu && !menu.contains(e.target) && (!btn || !btn.contains(e.target))) {
        closeExportMenu();
      }
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (state.exportMenuOpen) closeExportMenu();
      else if (state.modalOpen) closeModal();
    } else if (state.modalOpen && state.activeTab === 'slides' && state.slidesModel && Array.isArray(state.slidesModel.slides)) {
      var maxIdx = state.slidesModel.slides.length - 1;
      if (e.key === 'ArrowLeft' && state.activeSlideIndex > 0) {
        state.activeSlideIndex--;
        renderModal();
      } else if (e.key === 'ArrowRight' && state.activeSlideIndex < maxIdx) {
        state.activeSlideIndex++;
        renderModal();
      }
    }
  });

  setInterval(function () {
    if (window.location.href !== state.lastHref) {
      state.lastHref = window.location.href;
      state.wordPreview = null;
      state.slidesModel = null;
      state.lastIR = null;
    }
    syncAll();
  }, 500);

  syncAll();
})();
`
}
