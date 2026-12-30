import type http from 'node:http'
import { applyFixes, type ProofreadIssue, type ProofreadOptions } from './wispCheckEngine.js'
import {
  addCustomDictionaryWord,
  getWispCheckStatus,
  launchWispCheckWindow,
  runAskWispCheck,
  runProofread,
  toggleIgnoredRule,
} from './wispCheckApp.js'
import { getWispMeshStatus } from './wispMesh.js'

const MAX_BODY_BYTES = 15 * 1024 * 1024 // 15 MB to support large documents

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf-8').trim()
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {})
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', reject)
  })
}

export async function handleWispCheckAddonRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  const urlPath = (req.url || '/').split('?')[0] || '/'
  if (!urlPath.startsWith('/_wispcheck/')) return false

  if (req.method === 'GET' && urlPath === '/_wispcheck/addon.js') {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
    })
    res.end(INSYNC_ADDON_CLIENT_JS)
    return true
  }

  if (req.method === 'GET' && urlPath === '/_wispcheck/api/status') {
    const status = getWispCheckStatus()
    const mesh = getWispMeshStatus()
    sendJson(res, 200, {
      ...status,
      mesh: { running: mesh.running, port: mesh.port, mcpUrl: mesh.mcpUrl },
    })
    return true
  }

  if (req.method === 'POST' && urlPath === '/_wispcheck/api/check') {
    try {
      const body = await readJsonBody(req)
      const text = typeof body.text === 'string' ? body.text : ''
      const title = typeof body.title === 'string' ? body.title : 'InSync Document'
      const options = (body.options && typeof body.options === 'object' ? body.options : {}) as ProofreadOptions
      const result = await runProofread(text, { markdownAware: true, ...options }, {
        title,
        source: 'addon',
        recordHistory: Boolean(body.recordHistory),
      })
      sendJson(res, 200, result)
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid proofread request' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_wispcheck/api/apply') {
    try {
      const body = await readJsonBody(req)
      const text = typeof body.text === 'string' ? body.text : ''
      const issues = Array.isArray(body.issues) ? (body.issues as ProofreadIssue[]) : []
      const safeOnly = body.safeOnly !== false
      const issueIds = Array.isArray(body.issueIds) ? new Set(body.issueIds.map(String)) : undefined
      const applied = applyFixes(text, issues, { safeOnly, issueIds })
      sendJson(res, 200, applied)
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid apply request' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_wispcheck/api/ask') {
    try {
      const body = await readJsonBody(req)
      const prompt = typeof body.prompt === 'string' ? body.prompt : ''
      const documentText = typeof body.documentText === 'string' ? body.documentText : undefined
      const documentTitle = typeof body.documentTitle === 'string' ? body.documentTitle : undefined
      const response = runAskWispCheck(prompt, { documentText, documentTitle })
      sendJson(res, 200, response)
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid ask request' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_wispcheck/api/dictionary/add') {
    try {
      const body = await readJsonBody(req)
      const word = typeof body.word === 'string' ? body.word : ''
      const status = addCustomDictionaryWord(word)
      sendJson(res, 200, status)
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid dictionary request' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_wispcheck/api/rule/ignore') {
    try {
      const body = await readJsonBody(req)
      const ruleId = typeof body.ruleId === 'string' ? body.ruleId : ''
      const ignored = body.ignored !== false
      const status = toggleIgnoredRule(ruleId, ignored)
      sendJson(res, 200, status)
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid rule ignore request' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_wispcheck/api/open-studio') {
    try {
      const status = await launchWispCheckWindow()
      sendJson(res, 200, { ok: true, status })
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Failed to open WispCheck' })
    }
    return true
  }

  sendJson(res, 404, { error: 'not_found' })
  return true
}

const INSYNC_ADDON_CLIENT_JS = `
(function () {
  if (window.__wispCheckAddonMounted) return;
  window.__wispCheckAddonMounted = true;

  var state = {
    open: false,
    inlineEnabled: true,
    tab: 'proofread',
    goal: 'general',
    filter: 'all',
    busy: false,
    docId: null,
    docTitle: '',
    docText: '',
    docHash: null,
    docsList: [],
    result: null,
    inlineResult: null,
    inlineSegments: [],
    inlineText: '',
    inlineRects: [],
    activePopoverIssue: null,
    activePopoverAnchor: null,
    askInput: '',
    askHistory: [],
    statusInfo: null,
    error: null,
    notice: null,
  };

  function getAuthToken() {
    try {
      return localStorage.getItem('insync_demo_session_token') || '';
    } catch (e) {
      return '';
    }
  }

  function detectActiveDocId() {
    try {
      var params = new URLSearchParams(window.location.search);
      return params.get('id') || params.get('docId') || params.get('documentId') || null;
    } catch (e) {
      return null;
    }
  }

  function getProseMirrorEl() {
    return document.querySelector('.ProseMirror');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderSimpleMarkdown(md) {
    return escapeHtml(md)
      .replace(/^### (.+)$/gm, '<div style="font-weight:700;font-size:13px;margin:6px 0 4px;">$1</div>')
      .replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>')
      .replace(/\\\`([^\\\`]+)\\\`/g, '<code style="font-family:monospace;padding:1px 4px;border-radius:4px;background:rgba(128,128,128,0.16);">$1</code>')
      .replace(/^- (.+)$/gm, '<div style="padding-left:10px;margin:2px 0;">• $1</div>')
      .replace(/\\n/g, '<br/>');
  }

  async function insyncFetch(url, opts) {
    var headers = Object.assign({}, (opts && opts.headers) || {});
    var tok = getAuthToken();
    if (tok) headers['Authorization'] = 'Bearer ' + tok;
    return fetch(url, Object.assign({}, opts || {}, { headers: headers }));
  }

  function isDark() {
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }

  function badgeColor(cat) {
    if (cat === 'spelling') return '#ef4444';
    if (cat === 'grammar') return '#f59e0b';
    if (cat === 'sentence') return '#8b5cf6';
    if (cat === 'punctuation') return '#ec4899';
    return '#3b82f6';
  }

  function badgeTint(cat) {
    if (cat === 'spelling') return 'rgba(239, 68, 68, 0.14)';
    if (cat === 'grammar') return 'rgba(245, 158, 11, 0.14)';
    if (cat === 'sentence') return 'rgba(139, 92, 246, 0.14)';
    if (cat === 'punctuation') return 'rgba(236, 72, 153, 0.14)';
    return 'rgba(59, 130, 246, 0.14)';
  }

  // --- Non-destructive ProseMirror DOM extraction & Range mapping ---
  function extractProseMirrorTextAndMap(pm) {
    if (!pm) return { text: '', segments: [] };
    var walker = document.createTreeWalker(pm, NodeFilter.SHOW_TEXT, null);
    var segments = [];
    var parts = [];
    var offset = 0;
    var prevBlock = null;
    var node;
    while ((node = walker.nextNode())) {
      var parent = node.parentElement;
      if (!parent) continue;
      if (parent.closest('pre, code, script, style')) continue;
      var val = node.nodeValue || '';
      if (!val) continue;
      var block = parent.closest('p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th') || parent;
      if (prevBlock && block !== prevBlock) {
        parts.push('\\n\\n');
        offset += 2;
      }
      prevBlock = block;
      var start = offset;
      parts.push(val);
      offset += val.length;
      segments.push({ node: node, start: start, end: offset });
    }
    return { text: parts.join(''), segments: segments };
  }

  function findDomPoint(segments, targetOffset, preferEnd) {
    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i];
      if (preferEnd ? (targetOffset >= seg.start && targetOffset <= seg.end) : (targetOffset >= seg.start && targetOffset < seg.end)) {
        return { node: seg.node, offset: Math.max(0, Math.min(seg.node.nodeValue.length, targetOffset - seg.start)) };
      }
    }
    if (segments.length > 0 && targetOffset >= segments[segments.length - 1].end) {
      var last = segments[segments.length - 1];
      return { node: last.node, offset: last.node.nodeValue.length };
    }
    return null;
  }

  function createRangeForIssue(segments, startOff, endOff) {
    var startPt = findDomPoint(segments, startOff, false);
    var endPt = findDomPoint(segments, endOff, true);
    if (!startPt || !endPt) return null;
    try {
      var range = document.createRange();
      range.setStart(startPt.node, startPt.offset);
      range.setEnd(endPt.node, endPt.offset);
      return range;
    } catch (e) {
      return null;
    }
  }

  function getEditorScrollContainer(pm) {
    var el = pm ? pm.parentElement : null;
    while (el && el !== document.body) {
      var style = window.getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflowY || '') && el.scrollHeight > el.clientHeight + 2) {
        return el;
      }
      el = el.parentElement;
    }
    return pm;
  }

  // --- Overlay & Inline Grammarly Popover Containers ---
  var overlayEl = document.createElement('div');
  overlayEl.id = 'wispcheck-editor-overlay';
  overlayEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147482000;overflow:hidden;';

  var popoverEl = document.createElement('div');
  popoverEl.id = 'wispcheck-inline-popover';
  popoverEl.style.cssText = 'position:fixed;z-index:2147482500;display:none;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,sans-serif;';

  var host = document.createElement('div');
  host.id = 'wispcheck-insync-addon-root';
  host.style.cssText = 'position:fixed;bottom:18px;right:18px;z-index:2147483000;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,sans-serif;';

  function ensureMounted() {
    if (!document.body) return;
    if (!document.getElementById(overlayEl.id)) document.body.appendChild(overlayEl);
    if (!document.getElementById(popoverEl.id)) document.body.appendChild(popoverEl);
    if (!document.getElementById(host.id)) document.body.appendChild(host);
  }
  document.addEventListener('DOMContentLoaded', ensureMounted);
  ensureMounted();

  function renderInlineUnderlines() {
    ensureMounted();
    var pm = getProseMirrorEl();
    if (!state.inlineEnabled || !pm || !state.inlineResult || !state.inlineResult.issues) {
      overlayEl.innerHTML = '';
      state.inlineRects = [];
      return;
    }

    var clipNode = getEditorScrollContainer(pm) || pm;
    var clipRect = clipNode.getBoundingClientRect();
    var pmRect = pm.getBoundingClientRect();
    var minTop = Math.max(0, clipRect.top);
    var maxBottom = Math.min(window.innerHeight, clipRect.bottom);
    var minLeft = Math.max(0, Math.min(clipRect.left, pmRect.left));
    var maxRight = Math.min(window.innerWidth, Math.max(clipRect.right, pmRect.right));

    var issues = state.inlineResult.issues.slice(0, 200);
    var rectsMeta = [];
    var htmlParts = [];

    for (var i = 0; i < issues.length; i++) {
      var iss = issues[i];
      var range = createRangeForIssue(state.inlineSegments, iss.offsetStart, iss.offsetEnd);
      if (!range) continue;
      if (range.toString() !== iss.matchedText) continue;

      var clientRects = range.getClientRects();
      var color = badgeColor(iss.category);
      var tint = badgeTint(iss.category);
      var isSelected = state.activePopoverIssue && state.activePopoverIssue.id === iss.id;

      for (var r = 0; r < clientRects.length; r++) {
        var rect = clientRects[r];
        if (rect.width < 2 || rect.height < 4) continue;
        if (rect.bottom < minTop || rect.top > maxBottom || rect.right < minLeft || rect.left > maxRight) continue;

        rectsMeta.push({
          issue: iss,
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        });

        var waveBg = 'repeating-linear-gradient(-45deg, ' + color + ' 0 2px, transparent 2px 4px)';
        htmlParts.push(
          '<div style="position:fixed;left:' + rect.left + 'px;top:' + rect.top + 'px;width:' + rect.width + 'px;height:' + rect.height + 'px;background:' + (isSelected ? tint : 'transparent') + ';border-radius:2px;pointer-events:none;">' +
            '<div style="position:absolute;left:0;right:0;bottom:0;height:2.5px;background:' + (iss.category === 'spelling' ? waveBg : color) + ';opacity:0.95;border-radius:1px;"></div>' +
          '</div>' +
          '<div class="wc-underline-hit" data-issue-id="' + escapeHtml(iss.id) + '" style="position:fixed;left:' + rect.left + 'px;top:' + Math.max(0, rect.bottom - 5) + 'px;width:' + rect.width + 'px;height:8px;pointer-events:auto;cursor:pointer;"></div>'
        );
      }
    }

    state.inlineRects = rectsMeta;
    overlayEl.innerHTML = htmlParts.join('');

    overlayEl.querySelectorAll('.wc-underline-hit').forEach(function (el) {
      el.onclick = function (e) {
        e.stopPropagation();
        var id = el.getAttribute('data-issue-id');
        var found = rectsMeta.find(function (m) { return m.issue.id === id; });
        if (found) showInlinePopover(found.issue, found);
      };
    });
  }

  function showInlinePopover(issue, anchorRect) {
    state.activePopoverIssue = issue;
    state.activePopoverAnchor = anchorRect;
    renderInlineUnderlines();

    var dark = isDark();
    var bg = dark ? 'rgba(20, 23, 30, 0.98)' : 'rgba(255, 255, 255, 0.99)';
    var surface = dark ? 'rgba(34, 38, 48, 0.95)' : 'rgba(248, 250, 252, 0.96)';
    var border = dark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.14)';
    var text = dark ? '#f8fafc' : '#0f172a';
    var muted = dark ? '#94a3b8' : '#475569';
    var color = badgeColor(issue.category);

    var popWidth = 300;
    var left = Math.max(12, Math.min(window.innerWidth - popWidth - 12, anchorRect.left));
    var placeAbove = anchorRect.bottom + 185 > window.innerHeight && anchorRect.top > 190;
    var top = placeAbove ? Math.max(12, anchorRect.top - 175) : Math.min(window.innerHeight - 180, anchorRect.bottom + 6);

    popoverEl.style.left = left + 'px';
    popoverEl.style.top = top + 'px';
    popoverEl.style.width = popWidth + 'px';
    popoverEl.style.display = 'block';

    popoverEl.innerHTML = '' +
      '<div style="border-radius:11px;border:1px solid ' + border + ';background:' + bg + ';color:' + text + ';box-shadow:0 16px 38px rgba(0,0,0,0.28);padding:10px 11px;backdrop-filter:blur(16px);">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px;">' +
          '<span style="font-size:10px;font-weight:700;text-transform:uppercase;color:' + color + ';">WispCheck · ' + escapeHtml(issue.category) + '</span>' +
          '<button id="wc-pop-close" type="button" style="border:none;background:transparent;color:' + muted + ';cursor:pointer;font-size:13px;line-height:1;">✕</button>' +
        '</div>' +
        '<div style="font-size:12px;font-weight:700;margin-bottom:3px;">' + escapeHtml(issue.title) + '</div>' +
        '<div style="font-size:11px;color:' + muted + ';line-height:1.45;margin-bottom:8px;">' + escapeHtml(issue.explanation) + '</div>' +
        (issue.replacements && issue.replacements.length > 0
          ? '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:7px;">' + issue.replacements.slice(0, 3).map(function (rep) {
              return '<button class="wc-pop-apply" data-rep="' + escapeHtml(rep) + '" type="button" style="padding:4px 10px;border-radius:6px;border:none;background:#047857;color:#fff;font-size:11px;font-weight:600;cursor:pointer;">' + escapeHtml(rep) + '</button>';
            }).join('') + '</div>'
          : '') +
        '<div style="display:flex;align-items:center;gap:6px;padding-top:6px;border-top:1px solid ' + border + ';">' +
          (issue.category === 'spelling'
            ? '<button id="wc-pop-dict" type="button" style="padding:3px 7px;border-radius:5px;border:1px solid ' + border + ';background:' + surface + ';color:' + text + ';font-size:10px;cursor:pointer;">+ Dictionary</button>'
            : '') +
          '<button id="wc-pop-ignore" type="button" style="padding:3px 7px;border-radius:5px;border:1px solid ' + border + ';background:' + surface + ';color:' + muted + ';font-size:10px;cursor:pointer;">Ignore</button>' +
          (state.docId
            ? '<button id="wc-pop-comment" type="button" style="margin-left:auto;padding:3px 7px;border-radius:5px;border:1px solid ' + border + ';background:' + surface + ';color:' + text + ';font-size:10px;cursor:pointer;">Comment</button>'
            : '') +
        '</div>' +
      '</div>';

    var closePop = document.getElementById('wc-pop-close');
    if (closePop) closePop.onclick = function () { hideInlinePopover(); };

    popoverEl.querySelectorAll('.wc-pop-apply').forEach(function (btn) {
      btn.onclick = function () {
        var rep = btn.getAttribute('data-rep');
        void applySingleIssue(issue.id, rep);
        hideInlinePopover();
      };
    });

    var dictBtn = document.getElementById('wc-pop-dict');
    if (dictBtn) {
      dictBtn.onclick = function () {
        hideInlinePopover();
        void addDictWord(issue.matchedText);
      };
    }

    var ignoreBtn = document.getElementById('wc-pop-ignore');
    if (ignoreBtn) {
      ignoreBtn.onclick = async function () {
        hideInlinePopover();
        await fetch('/_wispcheck/api/rule/ignore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ruleId: issue.ruleId, ignored: true }),
        });
        void runInlineEditorCheck();
      };
    }

    var commentBtn = document.getElementById('wc-pop-comment');
    if (commentBtn) {
      commentBtn.onclick = function () {
        hideInlinePopover();
        void postReviewComment(issue.title + ': ' + issue.explanation, issue.matchedText);
      };
    }
  }

  function hideInlinePopover() {
    if (!state.activePopoverIssue) return;
    state.activePopoverIssue = null;
    state.activePopoverAnchor = null;
    popoverEl.style.display = 'none';
    renderInlineUnderlines();
  }

  // Apply fix directly into live ProseMirror CRDT editor using Selection + execCommand('insertText')
  function applyReplacementsInProseMirror(replacementsList) {
    var pm = getProseMirrorEl();
    if (!pm) return 0;
    var extracted = extractProseMirrorTextAndMap(pm);
    var sorted = replacementsList
      .slice()
      .sort(function (a, b) { return b.offsetStart - a.offsetStart; });

    var applied = 0;
    var lastStart = Number.MAX_SAFE_INTEGER;
    pm.focus();
    var sel = window.getSelection();
    if (!sel) return 0;

    for (var i = 0; i < sorted.length; i++) {
      var item = sorted[i];
      if (item.offsetEnd > lastStart) continue;
      var range = createRangeForIssue(extracted.segments, item.offsetStart, item.offsetEnd);
      if (!range || range.toString() !== item.matchedText) continue;
      sel.removeAllRanges();
      sel.addRange(range);
      var ok = document.execCommand('insertText', false, item.replacement);
      if (ok) {
        lastStart = item.offsetStart;
        applied++;
      }
    }
    return applied;
  }

  // --- API & Check Flows ---
  async function refreshStatus() {
    try {
      var r = await fetch('/_wispcheck/api/status');
      if (r.ok) state.statusInfo = await r.json();
    } catch (e) {}
  }

  async function loadWorkspaceDocs() {
    try {
      var r = await insyncFetch('/api/documents');
      if (r.ok) {
        var data = await r.json();
        state.docsList = (data.documents || []).map(function (d) {
          return { documentId: d.documentId || d.id, title: d.title || 'Untitled' };
        });
      }
    } catch (e) {}
  }

  var inlineCheckSeq = 0;
  async function runInlineEditorCheck() {
    var pm = getProseMirrorEl();
    state.docId = detectActiveDocId();
    if (!pm) {
      state.inlineResult = null;
      state.inlineSegments = [];
      state.inlineText = '';
      renderInlineUnderlines();
      render();
      return;
    }

    var extracted = extractProseMirrorTextAndMap(pm);
    state.inlineSegments = extracted.segments;
    state.inlineText = extracted.text;
    state.docText = extracted.text;
    if (!extracted.text.trim()) {
      state.inlineResult = null;
      renderInlineUnderlines();
      render();
      return;
    }

    var seq = ++inlineCheckSeq;
    try {
      var res = await fetch('/_wispcheck/api/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: extracted.text,
          title: state.docTitle || document.title || 'InSync Document',
          recordHistory: false,
          options: { goal: state.goal, markdownAware: false },
        }),
      });
      if (!res.ok || seq !== inlineCheckSeq) return;
      var data = await res.json();
      state.inlineResult = data;
      state.result = data;
      // Re-map against fresh DOM in case nothing changed during fetch
      var fresh = extractProseMirrorTextAndMap(getProseMirrorEl());
      if (fresh.text === extracted.text) {
        state.inlineSegments = fresh.segments;
      }
      renderInlineUnderlines();
      render();
    } catch (e) {}
  }

  async function loadActiveDocumentText(overrideDocId) {
    var targetId = overrideDocId || detectActiveDocId();
    state.docId = targetId;
    var pm = getProseMirrorEl();
    if (pm && (!overrideDocId || overrideDocId === detectActiveDocId())) {
      var extracted = extractProseMirrorTextAndMap(pm);
      if (extracted.text.trim()) {
        state.docText = extracted.text;
        state.inlineSegments = extracted.segments;
        state.inlineText = extracted.text;
        return extracted.text;
      }
    }
    if (!targetId) return state.docText || '';
    try {
      var [metaRes, mdRes] = await Promise.all([
        insyncFetch('/api/documents/' + encodeURIComponent(targetId)),
        insyncFetch('/api/documents/' + encodeURIComponent(targetId) + '/markdown'),
      ]);
      if (metaRes.ok) {
        var meta = await metaRes.json();
        state.docTitle = (meta.document && meta.document.title) || meta.title || targetId;
      }
      if (mdRes.ok) {
        var md = await mdRes.json();
        state.docText = md.markdown || '';
        state.docHash = md.markdownHash || null;
        return state.docText;
      }
    } catch (e) {}
    return state.docText || '';
  }

  async function runCheck(customText) {
    state.busy = true;
    state.error = null;
    state.notice = null;
    render();
    try {
      var pm = getProseMirrorEl();
      var usingLiveEditor = typeof customText !== 'string' && Boolean(pm) && (!state.docId || state.docId === detectActiveDocId());
      var text = typeof customText === 'string' ? customText : await loadActiveDocumentText(state.docId);
      if (!text || !text.trim()) {
        state.result = null;
        state.error = state.docId
          ? 'This document is empty. Type something or select another document.'
          : 'Open a document or paste text to proofread.';
        state.busy = false;
        render();
        return;
      }
      var res = await fetch('/_wispcheck/api/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: text,
          title: state.docTitle || 'InSync Document',
          recordHistory: true,
          options: { goal: state.goal, markdownAware: !usingLiveEditor },
        }),
      });
      if (!res.ok) throw new Error('Proofread failed (' + res.status + ')');
      state.result = await res.json();
      if (usingLiveEditor) {
        state.inlineResult = state.result;
        renderInlineUnderlines();
      }
    } catch (err) {
      state.error = err && err.message ? err.message : 'Proofread failed';
    } finally {
      state.busy = false;
      render();
    }
  }

  async function commitUpdatedMarkdown(nextText, noticeLabel) {
    if (!state.docId) {
      state.docText = nextText;
      await runCheck(nextText);
      state.notice = noticeLabel || 'Updated draft text.';
      render();
      return;
    }
    try {
      var res = await insyncFetch('/api/documents/' + encodeURIComponent(state.docId) + '/markdown', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nextMarkdown: nextText,
          baseMarkdownHash: state.docHash || undefined,
        }),
      });
      if (!res.ok) {
        var errJson = await res.json().catch(function () { return {}; });
        throw new Error(errJson.error || 'Could not update InSync document (' + res.status + ')');
      }
      var saved = await res.json();
      state.docText = nextText;
      state.docHash = saved.resultMarkdownHash || saved.markdownHash || state.docHash;
      state.notice = noticeLabel || 'Applied fix to InSync document (synced via CRDT).';
      await runCheck(nextText);
    } catch (err) {
      state.error = err && err.message ? err.message : 'Failed to update document';
      render();
    }
  }

  async function applySingleIssue(issueId, replacement) {
    var sourceResult = state.inlineResult || state.result;
    if (!sourceResult) return;
    var issue = (sourceResult.issues || []).find(function (i) { return i.id === issueId; });
    if (!issue) return;

    // 1. Try instant non-destructive ProseMirror edit first (syncs live via Yjs CRDT!)
    var pm = getProseMirrorEl();
    if (pm && state.inlineResult && state.inlineText === state.docText) {
      var count = applyReplacementsInProseMirror([{
        offsetStart: issue.offsetStart,
        offsetEnd: issue.offsetEnd,
        matchedText: issue.matchedText,
        replacement: replacement,
      }]);
      if (count > 0) {
        state.notice = 'Applied "' + replacement + '" in editor.';
        setTimeout(function () { void runInlineEditorCheck(); }, 80);
        return;
      }
    }

    // 2. Fallback to backend Markdown commit API
    var modifiedIssue = Object.assign({}, issue, { replacements: [replacement] });
    var res = await fetch('/_wispcheck/api/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: state.docText,
        issues: [modifiedIssue],
        safeOnly: false,
        issueIds: [issueId],
      }),
    });
    var data = await res.json();
    if (data.appliedCount > 0) {
      await commitUpdatedMarkdown(data.text, 'Applied "' + replacement + '" to document.');
    } else {
      state.error = 'Could not locate exact span; re-checking document.';
      await runCheck();
    }
  }

  async function applyAllSafe() {
    var sourceResult = state.inlineResult || state.result;
    if (!sourceResult) return;
    var pm = getProseMirrorEl();
    if (pm && state.inlineResult && state.inlineText === state.docText) {
      var safeList = (sourceResult.issues || [])
        .filter(function (i) { return i.safeAutoFix && i.replacements && i.replacements.length > 0; })
        .map(function (i) {
          return {
            offsetStart: i.offsetStart,
            offsetEnd: i.offsetEnd,
            matchedText: i.matchedText,
            replacement: i.replacements[0],
          };
        });
      if (safeList.length > 0) {
        var applied = applyReplacementsInProseMirror(safeList);
        if (applied > 0) {
          state.notice = 'Fixed ' + applied + ' safe issue(s) live in InSync editor.';
          setTimeout(function () { void runInlineEditorCheck(); }, 100);
          return;
        }
      }
    }

    var res = await fetch('/_wispcheck/api/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: state.docText,
        issues: sourceResult.issues || [],
        safeOnly: true,
      }),
    });
    var data = await res.json();
    if (data.appliedCount > 0) {
      await commitUpdatedMarkdown(data.text, 'Fixed ' + data.appliedCount + ' safe issue(s) in InSync document.');
    } else {
      state.notice = 'No safe auto-fixes remaining.';
      render();
    }
  }

  async function postReviewComment(text, quotedText) {
    if (!state.docId) {
      state.error = 'Open an InSync document to post a review comment.';
      render();
      return;
    }
    var res = await insyncFetch('/api/documents/' + encodeURIComponent(state.docId) + '/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        body: '[WispCheck] ' + text,
        quotedText: quotedText || undefined,
      }),
    });
    if (res.ok) {
      state.notice = 'Posted WispCheck review comment to InSync sidebar.';
    } else {
      state.error = 'Failed to post comment (' + res.status + ')';
    }
    render();
  }

  async function addDictWord(word) {
    if (!word) return;
    await fetch('/_wispcheck/api/dictionary/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ word: word }),
    });
    await refreshStatus();
    state.notice = 'Added "' + word + '" to local WispCheck dictionary.';
    if (getProseMirrorEl()) await runInlineEditorCheck();
    else await runCheck(state.docText);
  }

  async function submitAsk(promptText) {
    var clean = (promptText || state.askInput || '').trim();
    if (!clean) return;
    state.askInput = '';
    state.askHistory.push({ role: 'user', text: clean });
    state.busy = true;
    render();
    try {
      var docText = state.docText || (await loadActiveDocumentText(state.docId));
      var res = await fetch('/_wispcheck/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: clean,
          documentText: docText,
          documentTitle: state.docTitle || 'InSync Document',
        }),
      });
      var data = await res.json();
      state.askHistory.push({
        role: 'assistant',
        text: data.reply || 'Done.',
        suggestedFixedText: data.suggestedFixedText || null,
      });
      if (data.proofread) state.result = data.proofread;
    } catch (err) {
      state.askHistory.push({ role: 'assistant', text: 'Error: ' + (err && err.message ? err.message : 'failed') });
    } finally {
      state.busy = false;
      render();
    }
  }

  function render() {
    ensureMounted();
    var dark = isDark();
    var bg = dark ? 'rgba(18, 20, 26, 0.96)' : 'rgba(255, 255, 255, 0.97)';
    var surface = dark ? 'rgba(30, 34, 44, 0.92)' : 'rgba(248, 250, 252, 0.95)';
    var border = dark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.13)';
    var text = dark ? '#f8fafc' : '#0f172a';
    var muted = dark ? '#94a3b8' : '#475569';
    var accent = '#047857';

    if (!state.open) {
      var activeRes = state.inlineResult || state.result;
      var count = activeRes ? activeRes.totalIssuesDetected : null;
      var dotColor = count === null ? '#10b981' : (count > 0 ? '#f59e0b' : '#10b981');
      host.innerHTML = '' +
        '<button id="wc-pill-btn" type="button" style="display:flex;align-items:center;gap:8px;padding:9px 14px;border-radius:999px;border:1px solid ' + border + ';background:' + bg + ';color:' + text + ';box-shadow:0 10px 30px rgba(0,0,0,0.22);cursor:pointer;font-size:12px;font-weight:600;backdrop-filter:blur(14px);">' +
          '<span style="width:9px;height:9px;border-radius:999px;background:' + dotColor + ';display:inline-block;"></span>' +
          '<span>WispCheck</span>' +
          (count !== null
            ? '<span style="padding:1px 7px;border-radius:999px;background:' + (count > 0 ? 'rgba(245,158,11,0.18)' : 'rgba(16,185,129,0.16)') + ';color:' + (count > 0 ? '#d97706' : '#10b981') + ';font-size:11px;">' + count + '</span>'
            : '<span style="font-size:11px;color:' + muted + ';font-weight:500;">Add-on</span>') +
        '</button>';
      var pill = document.getElementById('wc-pill-btn');
      if (pill) {
        pill.onclick = async function () {
          state.open = true;
          render();
          await Promise.all([refreshStatus(), loadWorkspaceDocs()]);
          if (getProseMirrorEl()) await runInlineEditorCheck();
          else if (detectActiveDocId()) await runCheck();
          else render();
        };
      }
      return;
    }

    var issues = (state.result && state.result.issues) || [];
    var filtered = state.filter === 'all' ? issues : issues.filter(function (i) { return i.category === state.filter; });
    var visibleIssues = filtered.slice(0, 80);
    var scores = state.result && state.result.scores;
    var metrics = state.result && state.result.metrics;

    var tabStyle = function (name) {
      var active = state.tab === name;
      return 'flex:1;padding:6px 8px;border:none;border-radius:7px;cursor:pointer;font-size:11px;font-weight:600;' +
        (active ? 'background:#047857;color:#fff;' : 'background:transparent;color:' + muted + ';');
    };

    var bodyHtml = '';
    if (state.tab === 'proofread') {
      bodyHtml += '<div style="display:flex;gap:6px;align-items:center;margin-bottom:8px;">';
      if (!state.docId && state.docsList.length > 0) {
        bodyHtml += '<select id="wc-doc-select" style="flex:1;height:30px;border-radius:7px;border:1px solid ' + border + ';background:' + surface + ';color:' + text + ';padding:0 8px;font-size:11px;">' +
          '<option value="">Select InSync Document…</option>' +
          state.docsList.map(function (d) {
            return '<option value="' + escapeHtml(d.documentId) + '">' + escapeHtml(d.title) + '</option>';
          }).join('') +
        '</select>';
      } else {
        bodyHtml += '<div style="flex:1;min-width:0;font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' +
          escapeHtml(state.docTitle || (state.docId ? 'Active InSync Doc' : 'Paste or Pick a Doc')) +
        '</div>';
      }
      bodyHtml += '<select id="wc-goal-select" style="height:30px;border-radius:7px;border:1px solid ' + border + ';background:' + surface + ';color:' + text + ';padding:0 6px;font-size:11px;">' +
        ['general', 'academic', 'business', 'technical', 'casual'].map(function (g) {
          return '<option value="' + g + '"' + (state.goal === g ? ' selected' : '') + '>' + g[0].toUpperCase() + g.slice(1) + '</option>';
        }).join('') +
      '</select>';
      bodyHtml += '<button id="wc-run-btn" type="button" style="height:30px;padding:0 11px;border-radius:7px;border:none;background:#047857;color:#fff;font-size:11px;font-weight:600;cursor:pointer;">' +
        (state.busy ? 'Checking…' : 'Check') +
      '</button></div>';

      bodyHtml += '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;padding:5px 8px;border-radius:7px;border:1px solid ' + border + ';background:' + surface + ';font-size:11px;">' +
        '<span>Inline Editor Underlines</span>' +
        '<label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-weight:600;">' +
          '<input id="wc-inline-toggle" type="checkbox"' + (state.inlineEnabled ? ' checked' : '') + ' />' +
          '<span>' + (state.inlineEnabled ? 'ON' : 'OFF') + '</span>' +
        '</label>' +
      '</div>';

      if (!state.docId && !getProseMirrorEl()) {
        bodyHtml += '<textarea id="wc-scratch-text" placeholder="Paste any text here to proofread, or open a document in InSync..." style="width:100%;box-sizing:border-box;height:78px;border-radius:8px;border:1px solid ' + border + ';background:' + surface + ';color:' + text + ';padding:8px;font-size:11px;resize:vertical;margin-bottom:8px;">' + escapeHtml(state.docText) + '</textarea>';
      }

      if (scores && metrics) {
        bodyHtml += '<div style="border:1px solid ' + border + ';background:' + surface + ';border-radius:10px;padding:10px;margin-bottom:8px;">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">' +
            '<div><span style="font-size:20px;font-weight:800;color:#10b981;">' + scores.overall + '</span><span style="font-size:11px;color:' + muted + ';">/100 score</span></div>' +
            '<div style="text-align:right;font-size:10px;color:' + muted + ';">' + metrics.wordCount + ' words · ' + state.result.elapsedMs + 'ms<br/>' + escapeHtml(metrics.detectedTone) + ' · Grade ' + metrics.fleschKincaidGrade + '</div>' +
          '</div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">' +
            [['all', 'All (' + state.result.totalIssuesDetected + ')'], ['spelling', 'Spell (' + state.result.counts.spelling + ')'], ['grammar', 'Gram (' + state.result.counts.grammar + ')'], ['sentence', 'Sent (' + state.result.counts.sentence + ')'], ['punctuation', 'Punct (' + state.result.counts.punctuation + ')'], ['clarity', 'Clarity (' + state.result.counts.clarity + ')']].map(function (pair) {
              var active = state.filter === pair[0];
              return '<button class="wc-filter-btn" data-filter="' + pair[0] + '" type="button" style="padding:3px 7px;border-radius:999px;border:1px solid ' + border + ';font-size:10px;cursor:pointer;' + (active ? 'background:#047857;color:#fff;border-color:#047857;' : 'background:transparent;color:' + muted + ';') + '">' + pair[1] + '</button>';
            }).join('') +
          '</div>' +
          '<div style="display:flex;gap:6px;">' +
            '<button id="wc-fix-all-btn" type="button" style="flex:1;height:28px;border-radius:7px;border:none;background:rgba(16,185,129,0.16);color:#10b981;font-size:11px;font-weight:600;cursor:pointer;">Fix All Safe</button>' +
            (state.docId ? '<button id="wc-comment-summary-btn" type="button" style="flex:1;height:28px;border-radius:7px;border:1px solid ' + border + ';background:transparent;color:' + text + ';font-size:11px;font-weight:600;cursor:pointer;">Comment Summary</button>' : '') +
          '</div>' +
        '</div>';
      }

      if (visibleIssues.length === 0 && state.result) {
        bodyHtml += '<div style="padding:18px;text-align:center;font-size:12px;color:' + muted + ';">No issues in this category!</div>';
      } else {
        bodyHtml += '<div style="display:flex;flex-direction:column;gap:7px;">' +
          visibleIssues.map(function (iss) {
            var color = badgeColor(iss.category);
            return '<div style="border:1px solid ' + border + ';background:' + surface + ';border-radius:9px;padding:9px;">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">' +
                '<span style="font-size:10px;font-weight:700;text-transform:uppercase;color:' + color + ';">' + escapeHtml(iss.category) + ' · L' + iss.line + '</span>' +
                '<div style="display:flex;gap:4px;">' +
                  (iss.category === 'spelling' ? '<button class="wc-dict-btn" data-word="' + escapeHtml(iss.matchedText) + '" type="button" style="border:1px solid ' + border + ';background:transparent;color:' + muted + ';border-radius:5px;padding:1px 6px;font-size:10px;cursor:pointer;">+ Dict</button>' : '') +
                  (state.docId ? '<button class="wc-comment-iss-btn" data-msg="' + escapeHtml(iss.title + ': ' + iss.explanation) + '" data-quote="' + escapeHtml(iss.matchedText) + '" type="button" style="border:1px solid ' + border + ';background:transparent;color:' + muted + ';border-radius:5px;padding:1px 6px;font-size:10px;cursor:pointer;">Comment</button>' : '') +
                '</div>' +
              '</div>' +
              '<div style="font-size:12px;font-weight:600;margin-bottom:2px;">' + escapeHtml(iss.title) + '</div>' +
              '<div style="font-size:11px;color:' + muted + ';margin-bottom:5px;">' + escapeHtml(iss.explanation) + '</div>' +
              '<div style="font-family:monospace;font-size:10px;padding:4px 6px;border-radius:5px;background:rgba(128,128,128,0.1);margin-bottom:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(iss.contextSnippet) + '</div>' +
              (iss.replacements && iss.replacements.length > 0
                ? '<div style="display:flex;flex-wrap:wrap;gap:5px;">' + iss.replacements.slice(0, 3).map(function (rep) {
                    return '<button class="wc-apply-btn" data-id="' + escapeHtml(iss.id) + '" data-rep="' + escapeHtml(rep) + '" type="button" style="padding:3px 9px;border-radius:6px;border:none;background:#047857;color:#fff;font-size:11px;font-weight:600;cursor:pointer;">Apply "' + escapeHtml(rep) + '"</button>';
                  }).join('') + '</div>'
                : '') +
            '</div>';
          }).join('') +
        '</div>';
      }
    } else if (state.tab === 'ask') {
      bodyHtml += '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;">' +
        ['Proofread this document', 'Check sentence formation & passive voice', 'How is everything managed?'].map(function (q) {
          return '<button class="wc-ask-chip" data-q="' + escapeHtml(q) + '" type="button" style="padding:4px 8px;border-radius:999px;border:1px solid ' + border + ';background:' + surface + ';color:' + text + ';font-size:10px;cursor:pointer;">' + escapeHtml(q) + '</button>';
        }).join('') +
      '</div>';
      bodyHtml += '<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:8px;max-height:290px;overflow-y:auto;">' +
        (state.askHistory.length === 0
          ? '<div style="padding:14px;border-radius:9px;border:1px solid ' + border + ';background:' + surface + ';font-size:11px;color:' + muted + ';">Ask WispCheck to proofread a passage, check this InSync document, or explain how WispCheck &amp; InSync add-on management works.</div>'
          : state.askHistory.map(function (m, idx) {
              return '<div style="padding:9px;border-radius:9px;border:1px solid ' + border + ';background:' + (m.role === 'user' ? 'rgba(16,185,129,0.12)' : surface) + ';font-size:11px;line-height:1.5;">' +
                '<div style="font-size:10px;font-weight:700;color:' + muted + ';margin-bottom:3px;">' + (m.role === 'user' ? 'YOU' : 'WISPCHECK') + '</div>' +
                (m.role === 'user' ? escapeHtml(m.text) : renderSimpleMarkdown(m.text)) +
                (m.suggestedFixedText
                  ? '<div style="margin-top:6px;"><button class="wc-apply-ask-fix" data-idx="' + idx + '" type="button" style="padding:4px 9px;border-radius:6px;border:none;background:#047857;color:#fff;font-size:11px;font-weight:600;cursor:pointer;">Apply Suggested Fixes to Doc</button></div>'
                  : '') +
              '</div>';
            }).join('')) +
      '</div>';
      bodyHtml += '<form id="wc-ask-form" style="display:flex;gap:6px;">' +
        '<input id="wc-ask-input" type="text" value="' + escapeHtml(state.askInput) + '" placeholder="Ask WispCheck to proofread or explain..." style="flex:1;height:32px;border-radius:8px;border:1px solid ' + border + ';background:' + surface + ';color:' + text + ';padding:0 10px;font-size:11px;" />' +
        '<button type="submit" style="height:32px;padding:0 12px;border-radius:8px;border:none;background:#047857;color:#fff;font-size:11px;font-weight:600;cursor:pointer;">Ask</button>' +
      '</form>';
    } else {
      var sys = state.statusInfo && state.statusInfo.systemReport;
      bodyHtml += '<div style="display:flex;flex-direction:column;gap:8px;font-size:11px;">' +
        '<div style="border:1px solid ' + border + ';background:' + surface + ';border-radius:9px;padding:10px;">' +
          '<div style="font-weight:700;margin-bottom:4px;">WispCheck InSync Add-on Architecture</div>' +
          '<div style="color:' + muted + ';line-height:1.5;">Runs 100% locally inside Wisp Desktop, draws Grammarly-style underlines directly over the InSync editor via DOM Range mapping, syncs edits live through Yjs CRDT, and registers tools on WispMesh MCP.</div>' +
        '</div>' +
        (state.statusInfo ? '<div style="border:1px solid ' + border + ';background:' + surface + ';border-radius:9px;padding:10px;">' +
          '<div style="font-weight:700;margin-bottom:4px;">Storage &amp; MCP Management</div>' +
          '<div style="color:' + muted + ';font-family:monospace;font-size:10px;line-height:1.6;">' +
            'Data Dir: ' + escapeHtml(state.statusInfo.dataDir) + '<br/>' +
            'Dictionary: ' + Number(state.statusInfo.dictionarySize || 0).toLocaleString() + ' words (' + (state.statusInfo.customWords || []).length + ' custom)<br/>' +
            'WispMesh MCP: ' + escapeHtml((state.statusInfo.mesh && state.statusInfo.mesh.mcpUrl) || 'http://127.0.0.1:4100/mcp') +
          '</div>' +
        '</div>' : '') +
        (sys ? '<div style="border:1px solid ' + border + ';background:' + surface + ';border-radius:9px;padding:10px;">' +
          '<div style="font-weight:700;margin-bottom:5px;">System Requirements: ' + (sys.ready ? '<span style="color:#10b981;">All Met</span>' : 'Check') + '</div>' +
          sys.checks.map(function (c) {
            return '<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-top:1px solid ' + border + ';">' +
              '<span>' + escapeHtml(c.name) + '</span>' +
              '<span style="color:' + (c.passed ? '#10b981' : '#ef4444') + ';font-weight:600;">' + escapeHtml(c.actual) + '</span>' +
            '</div>';
          }).join('') +
        '</div>' : '') +
        '<button id="wc-open-studio-btn" type="button" style="height:34px;border-radius:8px;border:none;background:#047857;color:#fff;font-size:12px;font-weight:600;cursor:pointer;">Open Standalone WispCheck Studio</button>' +
      '</div>';
    }

    host.innerHTML = '' +
      '<div style="width:390px;max-height:560px;display:flex;flex-direction:column;border-radius:14px;border:1px solid ' + border + ';background:' + bg + ';color:' + text + ';box-shadow:0 20px 48px rgba(0,0,0,0.34);backdrop-filter:blur(20px);overflow:hidden;">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-bottom:1px solid ' + border + ';">' +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            '<span style="width:9px;height:9px;border-radius:999px;background:' + accent + ';display:inline-block;"></span>' +
            '<span style="font-size:13px;font-weight:700;">WispCheck</span>' +
            '<span style="font-size:10px;padding:2px 6px;border-radius:999px;background:rgba(16,185,129,0.14);color:#10b981;font-weight:600;">InSync Add-on</span>' +
          '</div>' +
          '<button id="wc-close-btn" type="button" style="width:24px;height:24px;border-radius:6px;border:none;background:transparent;color:' + muted + ';cursor:pointer;font-size:15px;">✕</button>' +
        '</div>' +
        '<div style="display:flex;gap:4px;padding:6px 10px;border-bottom:1px solid ' + border + ';background:' + surface + ';">' +
          '<button class="wc-tab-btn" data-tab="proofread" type="button" style="' + tabStyle('proofread') + '">Proofread</button>' +
          '<button class="wc-tab-btn" data-tab="ask" type="button" style="' + tabStyle('ask') + '">Ask WispCheck</button>' +
          '<button class="wc-tab-btn" data-tab="manage" type="button" style="' + tabStyle('manage') + '">Manage</button>' +
        '</div>' +
        (state.error ? '<div style="margin:8px 10px 0;padding:7px 9px;border-radius:7px;background:rgba(239,68,68,0.14);color:#ef4444;font-size:11px;">' + escapeHtml(state.error) + '</div>' : '') +
        (state.notice ? '<div style="margin:8px 10px 0;padding:7px 9px;border-radius:7px;background:rgba(16,185,129,0.14);color:#10b981;font-size:11px;">' + escapeHtml(state.notice) + '</div>' : '') +
        '<div style="padding:10px;overflow-y:auto;flex:1;">' + bodyHtml + '</div>' +
      '</div>';

    var closeBtn = document.getElementById('wc-close-btn');
    if (closeBtn) closeBtn.onclick = function () { state.open = false; render(); };

    host.querySelectorAll('.wc-tab-btn').forEach(function (btn) {
      btn.onclick = function () {
        state.tab = btn.getAttribute('data-tab') || 'proofread';
        if (state.tab === 'manage') void refreshStatus().then(render);
        else render();
      };
    });

    var inlineToggle = document.getElementById('wc-inline-toggle');
    if (inlineToggle) {
      inlineToggle.onchange = function () {
        state.inlineEnabled = inlineToggle.checked;
        if (state.inlineEnabled) void runInlineEditorCheck();
        else {
          hideInlinePopover();
          renderInlineUnderlines();
          render();
        }
      };
    }

    var docSel = document.getElementById('wc-doc-select');
    if (docSel) {
      docSel.onchange = async function () {
        state.docId = docSel.value || null;
        if (state.docId) await runCheck();
      };
    }

    var goalSel = document.getElementById('wc-goal-select');
    if (goalSel) {
      goalSel.onchange = function () {
        state.goal = goalSel.value || 'general';
        if (getProseMirrorEl()) void runInlineEditorCheck();
        else void runCheck(state.docText);
      };
    }

    var runBtn = document.getElementById('wc-run-btn');
    if (runBtn) {
      runBtn.onclick = function () {
        var scratch = document.getElementById('wc-scratch-text');
        if (scratch) state.docText = scratch.value;
        void runCheck(scratch ? scratch.value : undefined);
      };
    }

    var fixAllBtn = document.getElementById('wc-fix-all-btn');
    if (fixAllBtn) fixAllBtn.onclick = function () { void applyAllSafe(); };

    var commentSumBtn = document.getElementById('wc-comment-summary-btn');
    if (commentSumBtn && state.result) {
      commentSumBtn.onclick = function () {
        var msg = 'Proofread Score: ' + state.result.scores.overall + '/100 (' + state.result.totalIssuesDetected + ' issues: ' +
          state.result.counts.spelling + ' spelling, ' + state.result.counts.grammar + ' grammar, ' + state.result.counts.sentence + ' sentence formation, ' + state.result.counts.clarity + ' clarity).';
        void postReviewComment(msg);
      };
    }

    host.querySelectorAll('.wc-filter-btn').forEach(function (btn) {
      btn.onclick = function () {
        state.filter = btn.getAttribute('data-filter') || 'all';
        render();
      };
    });

    host.querySelectorAll('.wc-apply-btn').forEach(function (btn) {
      btn.onclick = function () {
        void applySingleIssue(btn.getAttribute('data-id'), btn.getAttribute('data-rep'));
      };
    });

    host.querySelectorAll('.wc-dict-btn').forEach(function (btn) {
      btn.onclick = function () {
        void addDictWord(btn.getAttribute('data-word'));
      };
    });

    host.querySelectorAll('.wc-comment-iss-btn').forEach(function (btn) {
      btn.onclick = function () {
        void postReviewComment(btn.getAttribute('data-msg'), btn.getAttribute('data-quote'));
      };
    });

    host.querySelectorAll('.wc-ask-chip').forEach(function (btn) {
      btn.onclick = function () {
        void submitAsk(btn.getAttribute('data-q'));
      };
    });

    var askForm = document.getElementById('wc-ask-form');
    if (askForm) {
      askForm.onsubmit = function (e) {
        e.preventDefault();
        var inp = document.getElementById('wc-ask-input');
        void submitAsk(inp ? inp.value : '');
      };
    }

    host.querySelectorAll('.wc-apply-ask-fix').forEach(function (btn) {
      btn.onclick = function () {
        var idx = Number(btn.getAttribute('data-idx'));
        var msg = state.askHistory[idx];
        if (msg && msg.suggestedFixedText) {
          void commitUpdatedMarkdown(msg.suggestedFixedText, 'Applied WispCheck suggested fixes to document.');
        }
      };
    });

    var studioBtn = document.getElementById('wc-open-studio-btn');
    if (studioBtn) {
      studioBtn.onclick = function () {
        void fetch('/_wispcheck/api/open-studio', { method: 'POST' });
      };
    }
  }

  // --- Live Editor Observers (MutationObserver, Hover, Scroll, Resize, Navigation) ---
  var observedPm = null;
  var pmObserver = null;
  var checkDebounce = null;
  var hoverTimer = null;
  var rafPending = false;

  function scheduleUnderlineReposition() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(function () {
      rafPending = false;
      renderInlineUnderlines();
    });
  }

  function scheduleInlineCheck(delayMs) {
    if (checkDebounce) clearTimeout(checkDebounce);
    checkDebounce = setTimeout(function () {
      checkDebounce = null;
      void runInlineEditorCheck();
    }, delayMs || 380);
  }

  function attachProseMirrorListeners() {
    var pm = getProseMirrorEl();
    if (pm === observedPm) return;
    if (pmObserver) {
      pmObserver.disconnect();
      pmObserver = null;
    }
    observedPm = pm;
    hideInlinePopover();

    if (!pm) {
      renderInlineUnderlines();
      return;
    }

    pmObserver = new MutationObserver(function () {
      scheduleUnderlineReposition();
      scheduleInlineCheck(420);
    });
    pmObserver.observe(pm, { childList: true, subtree: true, characterData: true });

    pm.addEventListener('mousemove', function (e) {
      if (!state.inlineEnabled || state.inlineRects.length === 0) return;
      if (hoverTimer) clearTimeout(hoverTimer);
      var x = e.clientX;
      var y = e.clientY;
      hoverTimer = setTimeout(function () {
        for (var i = 0; i < state.inlineRects.length; i++) {
          var r = state.inlineRects[i];
          if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom + 4) {
            showInlinePopover(r.issue, r);
            return;
          }
        }
      }, 140);
    });

    scheduleInlineCheck(180);
  }

  document.addEventListener('mousedown', function (e) {
    if (popoverEl.style.display === 'block' && !popoverEl.contains(e.target) && !overlayEl.contains(e.target)) {
      hideInlinePopover();
    }
  });

  window.addEventListener('scroll', scheduleUnderlineReposition, true);
  window.addEventListener('resize', scheduleUnderlineReposition);

  var lastHref = window.location.href;
  setInterval(function () {
    attachProseMirrorListeners();
    if (window.location.href !== lastHref) {
      lastHref = window.location.href;
      state.docId = detectActiveDocId();
      hideInlinePopover();
      scheduleInlineCheck(250);
    }
  }, 500);

  attachProseMirrorListeners();
  render();
})();
`
