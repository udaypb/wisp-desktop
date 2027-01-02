import type http from 'node:http'
import { BrowserWindow, dialog, shell } from 'electron'
import type { GraphQueryRequest } from './graphWispEngine.js'
import {
  askGraphLocal4k,
  deleteGraphById,
  getGraphWikiDir,
  grepGraphWiki,
  indexPathsIntoGraph,
  launchGraphWispWindow,
  listAllGraphs,
  listGraphWikiPages,
  loadGraphById,
  probeGraphBloomById,
  queryGraphById,
  readGraphChunkById,
  readGraphWikiPage,
  syncGraphToInsync,
} from './graphWispApp.js'

const MAX_BODY_BYTES = 2 * 1024 * 1024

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

export async function handleGraphWispAddonRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  const rawUrl = req.url || '/'
  const parsed = new URL(rawUrl, 'http://127.0.0.1')
  const urlPath = parsed.pathname
  if (!urlPath.startsWith('/_graphwisp/')) return false

  if (req.method === 'GET' && urlPath === '/_graphwisp/addon.js') {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
    })
    res.end(INSYNC_GRAPHWISP_ADDON_JS)
    return true
  }

  if (req.method === 'GET' && urlPath === '/_graphwisp/api/graphs') {
    sendJson(res, 200, { graphs: listAllGraphs() })
    return true
  }

  if (req.method === 'GET' && urlPath === '/_graphwisp/api/graph') {
    const graphId = parsed.searchParams.get('graphId') || ''
    if (!graphId) {
      sendJson(res, 400, { error: 'graphId is required' })
      return true
    }
    const loaded = loadGraphById(graphId)
    if (!loaded.graph) {
      sendJson(res, 404, { error: 'knowledge_graph_not_found' })
      return true
    }
    sendJson(res, 200, loaded)
    return true
  }

  if (req.method === 'POST' && urlPath === '/_graphwisp/api/pick-and-index') {
    try {
      const body = await readJsonBody(req)
      const mode = body.mode === 'files' ? 'files' : 'folder'
      const focused = BrowserWindow.getFocusedWindow() ?? undefined
      const opts: Electron.OpenDialogOptions =
        mode === 'folder'
          ? { title: 'Select Folder to Graph', properties: ['openDirectory', 'multiSelections'] }
          : {
              title: 'Select Files or PDFs to Graph',
              properties: ['openFile', 'multiSelections'],
              filters: [
                {
                  name: 'Documents & Code',
                  extensions: ['md', 'markdown', 'mdx', 'txt', 'pdf', 'ts', 'tsx', 'js', 'jsx', 'py', 'swift', 'rs', 'go', 'json', 'yaml', 'yml'],
                },
                { name: 'All Files', extensions: ['*'] },
              ],
            }
      const picked = focused ? await dialog.showOpenDialog(focused, opts) : await dialog.showOpenDialog(opts)
      if (picked.canceled || picked.filePaths.length === 0) {
        sendJson(res, 200, { canceled: true })
        return true
      }
      const result = indexPathsIntoGraph({ targets: picked.filePaths })
      const wikiPages = listGraphWikiPages(result.graph.graphId)
      sendJson(res, 200, {
        canceled: false,
        graph: result.graph,
        skippedCount: result.skippedCount,
        wikiDir: wikiPages.wikiDir,
        wikiPages: wikiPages.pages,
      })
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Failed to index local path' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_graphwisp/api/query') {
    try {
      const body = await readJsonBody(req)
      const graphId = typeof body.graphId === 'string' ? body.graphId : ''
      if (!graphId) {
        sendJson(res, 400, { error: 'graphId is required' })
        return true
      }
      const reqPayload = (body.request && typeof body.request === 'object' ? body.request : body) as GraphQueryRequest
      const result = queryGraphById(graphId, reqPayload)
      sendJson(res, 200, result)
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Query failed' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_graphwisp/api/wiki/read') {
    try {
      const body = await readJsonBody(req)
      const graphId = typeof body.graphId === 'string' ? body.graphId : ''
      const relPath = typeof body.relPath === 'string' ? body.relPath : 'index.md'
      const page = readGraphWikiPage(graphId, relPath)
      if (!page) {
        sendJson(res, 404, { error: 'wiki_page_not_found' })
        return true
      }
      sendJson(res, 200, page)
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Failed to read wiki page' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_graphwisp/api/wiki/grep') {
    try {
      const body = await readJsonBody(req)
      const graphId = typeof body.graphId === 'string' ? body.graphId : ''
      const query = typeof body.query === 'string' ? body.query : ''
      const matches = grepGraphWiki(graphId, query, 20)
      sendJson(res, 200, { matches })
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Wiki grep failed' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_graphwisp/api/bloom-probe') {
    try {
      const body = await readJsonBody(req)
      const graphId = typeof body.graphId === 'string' ? body.graphId : ''
      const queryTerms = Array.isArray(body.queryTerms) ? body.queryTerms.map(String) : []
      if (!graphId) {
        sendJson(res, 400, { error: 'graphId is required' })
        return true
      }
      const probe = probeGraphBloomById(graphId, {
        queryTerms,
        matchMode: body.matchMode === 'all' ? 'all' : 'any',
        categoryId: typeof body.categoryId === 'string' ? body.categoryId : undefined,
        limit: typeof body.limit === 'number' ? body.limit : 12,
      })
      sendJson(res, 200, probe)
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Bloom probe failed' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_graphwisp/api/chunk-read') {
    try {
      const body = await readJsonBody(req)
      const graphId = typeof body.graphId === 'string' ? body.graphId : ''
      if (!graphId) {
        sendJson(res, 400, { error: 'graphId is required' })
        return true
      }
      const out = readGraphChunkById(graphId, {
        chunkId: typeof body.chunkId === 'string' ? body.chunkId : undefined,
        documentId: typeof body.documentId === 'string' ? body.documentId : undefined,
        chunkIndex: typeof body.chunkIndex === 'number' ? body.chunkIndex : undefined,
        compress: body.compress !== false,
        queryTerms: Array.isArray(body.queryTerms) ? body.queryTerms.map(String) : undefined,
        tokenBudget: typeof body.tokenBudget === 'number' ? body.tokenBudget : 260,
      })
      sendJson(res, 200, out)
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Chunk read failed' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_graphwisp/api/local-ask') {
    try {
      const body = await readJsonBody(req)
      const graphId = typeof body.graphId === 'string' ? body.graphId : ''
      const question = typeof body.question === 'string' ? body.question : ''
      if (!graphId || !question.trim()) {
        sendJson(res, 400, { error: 'graphId and question are required' })
        return true
      }
      const out = await askGraphLocal4k(graphId, question, {
        baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
        model: typeof body.model === 'string' ? body.model : undefined,
        contextWindowTokens: typeof body.contextWindowTokens === 'number' ? body.contextWindowTokens : 4096,
        categoryId: typeof body.categoryId === 'string' ? body.categoryId : undefined,
      })
      sendJson(res, 200, out)
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Local 4K harness failed' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_graphwisp/api/delete') {
    try {
      const body = await readJsonBody(req)
      const graphId = typeof body.graphId === 'string' ? body.graphId : ''
      if (!graphId) {
        sendJson(res, 400, { error: 'graphId is required' })
        return true
      }
      const deleted = deleteGraphById(graphId)
      sendJson(res, 200, { ok: deleted })
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Delete failed' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_graphwisp/api/sync-insync') {
    try {
      const body = await readJsonBody(req)
      const graphId = typeof body.graphId === 'string' ? body.graphId : ''
      const result = await syncGraphToInsync(graphId, { includeWikiDocs: body.includeWikiDocs !== false })
      sendJson(res, result.ok ? 200 : 400, result)
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Sync failed' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_graphwisp/api/open-studio') {
    try {
      await launchGraphWispWindow()
      sendJson(res, 200, { ok: true })
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to launch GraphWisp' })
    }
    return true
  }

  if (req.method === 'POST' && urlPath === '/_graphwisp/api/open-path') {
    try {
      const body = await readJsonBody(req)
      if (typeof body.graphId === 'string' && body.graphId) {
        await shell.openPath(getGraphWikiDir(body.graphId))
      } else if (typeof body.path === 'string' && body.path) {
        await shell.openPath(body.path)
      }
      sendJson(res, 200, { ok: true })
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Unable to open path' })
    }
    return true
  }

  sendJson(res, 404, { error: 'not_found' })
  return true
}

export const INSYNC_GRAPHWISP_ADDON_JS = String.raw`(function(){
  if (window.__graphWispInsyncLoaded) return;
  window.__graphWispInsyncLoaded = true;

  var STUDIO_ID = 'gw-insync-studio';
  var STYLE_ID = 'gw-insync-style';
  var NODE_COLORS = {
    document: { fill: '#38bdf8', stroke: '#0284c7', darkText: '#e0f2fe', lightText: '#0c4a6e' },
    folder:   { fill: '#64748b', stroke: '#475569', darkText: '#e2e8f0', lightText: '#1e293b' },
    section:  { fill: '#818cf8', stroke: '#4f46e5', darkText: '#e0e7ff', lightText: '#312e81' },
    chunk:    { fill: '#2dd4bf', stroke: '#0d9488', darkText: '#ccfbf1', lightText: '#115e59' },
    category: { fill: '#ec4899', stroke: '#be185d', darkText: '#fce7f3', lightText: '#831843' },
    concept:  { fill: '#fb923c', stroke: '#ea580c', darkText: '#ffedd5', lightText: '#7c2d12' },
    entity:   { fill: '#fbbf24', stroke: '#d97706', darkText: '#fef3c7', lightText: '#78350f' },
    symbol:   { fill: '#c084fc', stroke: '#9333ea', darkText: '#f3e8ff', lightText: '#581c87' },
    tag:      { fill: '#34d399', stroke: '#059669', darkText: '#d1fae5', lightText: '#064e3b' },
    external_ref: { fill: '#94a3b8', stroke: '#64748b', darkText: '#cbd5e1', lightText: '#334155' },
    annotation:   { fill: '#f472b6', stroke: '#db2777', darkText: '#fce7f3', lightText: '#831843' }
  };
  var NODE_TYPES = ['category','document','concept','entity','symbol','section','chunk','tag','folder','external_ref','annotation'];

  var state = {
    active: false,
    graphs: [],
    activeGraph: null,
    wikiPages: [],
    wikiDir: null,
    activeWikiRel: 'index.md',
    activeWikiContent: '',
    mode: 'graph', // 'graph' | 'wiki'
    layout: 'force', // 'force' | 'hierarchy' | 'radial'
    leftOpen: true,
    rightOpen: true,
    visibleTypes: new Set(['category','document','concept','entity','symbol','section','tag','external_ref','annotation']),
    clusterId: null,
    categoryId: null,
    selectedNodeId: null,
    focusNodeId: null,
    pathOpen: false,
    pathFrom: '',
    pathTo: '',
    pathIds: [],
    pathText: '',
    search: '',
    wikiGrep: '',
    wikiMatches: [],
    bloomQuery: '',
    bloomResult: null,
    localQuestion: '',
    localAnswer: null,
    localLoading: false,
    activeChunk: null,
    statusText: '',
    statusTone: 'info',
    inspectorTab: 'citations', // 'citations' | 'bloom' | 'mcp'
    mcpAgents: [],
    mcpGrants: [],
    mcpLoadedFor: null,
    rafId: 0,
    simNodes: [],
    simMap: new Map(),
    cam: { x: 0, y: 0, scale: 1 },
    hoveredId: null,
    drag: null,
    userMoved: false
  };

  function isDarkTheme() {
    var htmlTheme = document.documentElement.getAttribute('data-theme') || localStorage.getItem('insync_theme');
    if (htmlTheme === 'dark') return true;
    if (htmlTheme === 'light') return false;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      /* Prevent legacy heavy SVG studio from rendering & hanging when GraphWisp Studio takes over */
      'html.gw-active .kgStudioMain { display: none !important; }',
      'html.gw-active .kgStudioShell { height: 100vh !important; display: flex !important; flex-direction: column !important; overflow: hidden !important; }',
      '#gw-insync-studio { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif; background: var(--gw-bg); color: var(--gw-text); }',
      '#gw-insync-studio.gw-light { --gw-bg: #f8fafc; --gw-chrome: #ffffff; --gw-card: #ffffff; --gw-hover: rgba(15,23,42,0.05); --gw-border: rgba(15,23,42,0.11); --gw-text: #0f172a; --gw-muted: #475569; --gw-accent: #ea580c; --gw-accent-soft: rgba(234,88,12,0.12); --gw-primary: #4f46e5; }',
      '#gw-insync-studio.gw-dark { --gw-bg: #0b0d13; --gw-chrome: #11141d; --gw-card: #171b26; --gw-hover: rgba(255,255,255,0.07); --gw-border: rgba(255,255,255,0.12); --gw-text: #f8fafc; --gw-muted: #94a3b8; --gw-accent: #fb923c; --gw-accent-soft: rgba(251,146,60,0.15); --gw-primary: #4f46e5; }',
      '.gw-toolbar { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 14px; background:var(--gw-chrome); border-bottom:1px solid var(--gw-border); flex-wrap:wrap; }',
      '.gw-row { display:flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0; }',
      '.gw-btn { height:28px; padding:0 10px; border-radius:7px; border:1px solid var(--gw-border); background:var(--gw-card); color:var(--gw-text); font-size:12px; font-weight:500; cursor:pointer; display:inline-flex; align-items:center; gap:5px; }',
      '.gw-btn:hover { background:var(--gw-hover); }',
      '.gw-btn.primary { background:var(--gw-primary); border-color:transparent; color:#fff; }',
      '.gw-btn.accent { background:var(--gw-accent-soft); border-color:rgba(251,146,60,0.45); color:var(--gw-accent); }',
      '.gw-btn.active { background:var(--gw-primary); border-color:transparent; color:#fff; }',
      '.gw-input, .gw-select { height:28px; padding:0 8px; border-radius:7px; border:1px solid var(--gw-border); background:var(--gw-card); color:var(--gw-text); font-size:12px; outline:none; }',
      '.gw-select { padding-right:24px; text-overflow:ellipsis; overflow:hidden; white-space:nowrap; }',
      '.gw-seg { display:inline-flex; padding:2px; border-radius:8px; border:1px solid var(--gw-border); background:var(--gw-bg); gap:2px; }',
      '.gw-seg button { height:24px; padding:0 10px; border:0; border-radius:6px; font-size:12px; font-weight:500; cursor:pointer; background:transparent; color:var(--gw-muted); }',
      '.gw-seg button.active { background:var(--gw-primary); color:#fff; }',
      '.gw-body { flex:1 1 auto; min-height:0; display:flex; overflow:hidden; position:relative; }',
      '.gw-rail { width:252px; flex-shrink:0; background:var(--gw-chrome); border-right:1px solid var(--gw-border); overflow-y:auto; padding:12px; display:flex; flex-direction:column; gap:14px; }',
      '.gw-inspector { width:316px; flex-shrink:0; background:var(--gw-chrome); border-left:1px solid var(--gw-border); overflow-y:auto; padding:12px; display:flex; flex-direction:column; gap:12px; }',
      '.gw-stage { flex:1 1 auto; min-width:0; position:relative; overflow:hidden; background:var(--gw-bg); }',
      '.gw-section-title { font-size:10px; font-weight:700; letter-spacing:0.07em; text-transform:uppercase; color:var(--gw-muted); margin-bottom:6px; display:flex; align-items:center; justify-content:space-between; }',
      '.gw-list-btn { width:100%; text-align:left; border:1px solid transparent; border-radius:8px; padding:7px 9px; background:transparent; color:var(--gw-text); cursor:pointer; font-size:12px; display:flex; align-items:center; justify-content:space-between; gap:6px; }',
      '.gw-list-btn:hover { background:var(--gw-hover); }',
      '.gw-list-btn.active { background:var(--gw-accent-soft); border-color:rgba(251,146,60,0.4); }',
      '.gw-card { background:var(--gw-card); border:1px solid var(--gw-border); border-radius:9px; padding:9px 10px; font-size:12px; }',
      '.gw-pill { display:inline-flex; align-items:center; gap:4px; padding:2px 7px; border-radius:999px; font-size:10px; font-weight:600; background:var(--gw-accent-soft); color:var(--gw-accent); }',
      '.gw-floating-stats { position:absolute; left:12px; bottom:12px; display:flex; gap:8px; align-items:center; z-index:5; }',
      '.gw-floating-zoom { position:absolute; right:12px; bottom:12px; display:flex; gap:4px; align-items:center; padding:4px; border-radius:9px; background:var(--gw-chrome); border:1px solid var(--gw-border); z-index:5; }',
      '.gw-tooltip { position:absolute; pointer-events:none; padding:6px 9px; border-radius:8px; background:var(--gw-chrome); border:1px solid var(--gw-border); box-shadow:0 8px 24px rgba(0,0,0,0.22); font-size:11px; z-index:10; }',
      '.gw-wiki-scroll { height:100%; overflow-y:auto; padding:24px 32px; }',
      '.gw-wiki-doc { max-width:760px; margin:0 auto; font-size:13px; line-height:1.65; color:var(--gw-text); }',
      '.gw-wiki-doc h1 { font-size:20px; font-weight:700; margin:0 0 12px; }',
      '.gw-wiki-doc h2 { font-size:15px; font-weight:600; margin:20px 0 8px; padding-bottom:4px; border-bottom:1px solid var(--gw-border); }',
      '.gw-wiki-doc h3 { font-size:13px; font-weight:600; margin:14px 0 6px; }',
      '.gw-wiki-doc blockquote { margin:8px 0; padding:4px 12px; border-left:3px solid var(--gw-accent); color:var(--gw-muted); }',
      '.gw-wikilink { display:inline; padding:1px 6px; margin:0 2px; border-radius:5px; border:0; background:var(--gw-accent-soft); color:var(--gw-accent); font-size:12px; font-weight:500; cursor:pointer; text-decoration:underline; }',
      '.gw-banner { padding:6px 14px; font-size:12px; border-bottom:1px solid var(--gw-border); background:var(--gw-card); color:var(--gw-muted); display:flex; justify-content:space-between; align-items:center; }',
      '.gw-banner.error { color:#f43f5e; background:rgba(244,63,94,0.1); }'
    ].join('\n');
    document.head.appendChild(style);
  }

  function getAuthHeaders() {
    var tok = localStorage.getItem('insync_demo_session_token') || '';
    return tok ? { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' };
  }

  function getWorkspaceId() {
    try {
      var u = new URL(window.location.href);
      return u.searchParams.get('workspaceId') || localStorage.getItem('insync_active_workspace') || 'local-workspace';
    } catch (e) {
      return 'local-workspace';
    }
  }

  async function apiJson(url, opts) {
    var res = await fetch(url, opts);
    var data = await res.json().catch(function(){ return {}; });
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }

  function nodeRadius(n) {
    var base = n.type === 'document' ? 11 : n.type === 'folder' ? 10 : n.type === 'section' ? 8 : (n.type === 'tag' || n.type === 'external_ref') ? 6.5 : 8.5;
    return base + Math.min(8, (n.weight || 0.5) * 5 + Math.sqrt(n.degree || 0) * 0.9);
  }

  function seededAngle(id) {
    var h = 2166136261;
    for (var i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 3600) * (Math.PI / 1800);
  }

  function getFilteredGraph() {
    var g = state.activeGraph;
    if (!g) return { nodes: [], edges: [] };
    var allowedByCat = null;
    if (state.categoryId && g.categories) {
      var foundCat = g.categories.find(function(c){ return c.id === state.categoryId; });
      if (foundCat) allowedByCat = new Set(foundCat.nodeIds || []);
    }
    var nodes = (g.nodes || []).filter(function(n) {
      if (!state.visibleTypes.has(n.type)) return false;
      if (state.clusterId && n.clusterId !== state.clusterId) return false;
      if (allowedByCat && !allowedByCat.has(n.id)) return false;
      return true;
    });
    var nSet = new Set(nodes.map(function(n){ return n.id; }));
    var edges = (g.edges || []).filter(function(e){ return nSet.has(e.source) && nSet.has(e.target); });
    if (state.focusNodeId && nSet.has(state.focusNodeId)) {
      var ego = new Set([state.focusNodeId]);
      edges.forEach(function(e){
        if (e.source === state.focusNodeId) ego.add(e.target);
        if (e.target === state.focusNodeId) ego.add(e.source);
      });
      nodes = nodes.filter(function(n){ return ego.has(n.id); });
      edges = edges.filter(function(e){ return ego.has(e.source) && ego.has(e.target); });
    }
    return { nodes: nodes, edges: edges };
  }

  function buildSimulation() {
    var filtered = getFilteredGraph();
    var nodes = filtered.nodes;
    var edges = filtered.edges;
    var prevMap = state.simMap;
    var nextNodes = [];
    var nextMap = new Map();

    if (state.layout === 'hierarchy') {
      var tierOf = { category: 0, folder: 0, document: 1, section: 2, chunk: 2, symbol: 3, entity: 3, concept: 4, tag: 4, annotation: 4, external_ref: 5 };
      var tiers = new Map();
      nodes.forEach(function(n) {
        var t = tierOf[n.type] !== undefined ? tierOf[n.type] : 3;
        if (!tiers.has(t)) tiers.set(t, []);
        tiers.get(t).push(n);
      });
      var keys = Array.from(tiers.keys()).sort(function(a,b){ return a - b; });
      keys.forEach(function(k, tIdx) {
        var row = tiers.get(k);
        var y = (tIdx - (keys.length - 1) / 2) * 140;
        var spacing = Math.max(76, Math.min(130, 1080 / Math.max(1, row.length)));
        row.forEach(function(n, idx) {
          var x = (idx - (row.length - 1) / 2) * spacing;
          var p = Object.assign({}, n, { x: x, y: y, vx: 0, vy: 0, fx: x, fy: y, radius: nodeRadius(n) });
          nextNodes.push(p);
          nextMap.set(n.id, p);
        });
      });
    } else if (state.layout === 'radial') {
      var centerId = state.focusNodeId || state.selectedNodeId || (nodes[0] && nodes[0].id);
      var center = nodes.find(function(n){ return n.id === centerId; }) || nodes[0];
      var hop1 = new Set();
      edges.forEach(function(e){
        if (center && e.source === center.id) hop1.add(e.target);
        if (center && e.target === center.id) hop1.add(e.source);
      });
      var r1 = nodes.filter(function(n){ return center && n.id !== center.id && hop1.has(n.id); });
      var r2 = nodes.filter(function(n){ return center && n.id !== center.id && !hop1.has(n.id); });
      if (center) {
        var cp = Object.assign({}, center, { x: 0, y: 0, vx: 0, vy: 0, fx: 0, fy: 0, radius: nodeRadius(center) });
        nextNodes.push(cp); nextMap.set(center.id, cp);
      }
      r1.forEach(function(n, idx) {
        var ang = (idx / Math.max(1, r1.length)) * Math.PI * 2;
        var rad = Math.max(165, r1.length * 14);
        var p = Object.assign({}, n, { x: Math.cos(ang)*rad, y: Math.sin(ang)*rad, vx: 0, vy: 0, fx: Math.cos(ang)*rad, fy: Math.sin(ang)*rad, radius: nodeRadius(n) });
        nextNodes.push(p); nextMap.set(n.id, p);
      });
      r2.forEach(function(n, idx) {
        var ang = (idx / Math.max(1, r2.length)) * Math.PI * 2 + 0.25;
        var rad = Math.max(310, r1.length * 14 + 165);
        var p = Object.assign({}, n, { x: Math.cos(ang)*rad, y: Math.sin(ang)*rad, vx: 0, vy: 0, fx: Math.cos(ang)*rad, fy: Math.sin(ang)*rad, radius: nodeRadius(n) });
        nextNodes.push(p); nextMap.set(n.id, p);
      });
    } else {
      var spread = Math.max(170, Math.sqrt(Math.max(1, nodes.length)) * 56);
      nodes.forEach(function(n, idx) {
        var prev = prevMap.get(n.id);
        var ang = seededAngle(n.id) + idx * 0.13;
        var ring = 0.25 + ((idx % 7) / 7) * 0.75;
        var x = prev ? prev.x : Math.cos(ang) * spread * ring;
        var y = prev ? prev.y : Math.sin(ang) * spread * ring;
        var p = Object.assign({}, n, { x: x, y: y, vx: prev ? prev.vx : 0, vy: prev ? prev.vy : 0, radius: nodeRadius(n) });
        nextNodes.push(p); nextMap.set(n.id, p);
      });
    }

    state.simNodes = nextNodes;
    state.simMap = nextMap;
    state.userMoved = false;
  }

  function fitCanvas() {
    var canvas = document.getElementById('gw-canvas');
    var nodes = state.simNodes;
    if (!canvas || !nodes.length) {
      state.cam = { x: 0, y: 0, scale: 1 };
      return;
    }
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    nodes.forEach(function(n) {
      if (n.x - n.radius - 60 < minX) minX = n.x - n.radius - 60;
      if (n.x + n.radius + 60 > maxX) maxX = n.x + n.radius + 60;
      if (n.y - n.radius - 26 < minY) minY = n.y - n.radius - 26;
      if (n.y + n.radius + 38 > maxY) maxY = n.y + n.radius + 38;
    });
    var rect = canvas.getBoundingClientRect();
    var spanX = Math.max(180, maxX - minX + 80);
    var spanY = Math.max(180, maxY - minY + 80);
    var scale = Math.max(0.18, Math.min(1.25, Math.min(rect.width / spanX, rect.height / spanY)));
    state.cam = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, scale: scale };
    var zoomEl = document.getElementById('gw-zoom-pct');
    if (zoomEl) zoomEl.textContent = Math.round(scale * 100) + '%';
  }

  function startCanvasLoop() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    var ticks = 0;

    function tick() {
      var canvas = document.getElementById('gw-canvas');
      var stage = document.getElementById('gw-stage');
      if (!canvas || !stage || state.mode !== 'graph' || !state.active) {
        state.rafId = 0;
        return;
      }

      var dpr = window.devicePixelRatio || 1;
      var w = stage.clientWidth;
      var h = stage.clientHeight;
      if (w > 0 && h > 0 && (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr))) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      var nodes = state.simNodes;
      var nodeMap = state.simMap;
      var filtered = getFilteredGraph();
      var edges = filtered.edges;

      if (state.layout === 'force' && nodes.length > 1 && (ticks < 190 || (state.drag && state.drag.kind === 'node'))) {
        var repulsion = nodes.length > 260 ? 1100 : 1800;
        var step = nodes.length > 140 ? Math.ceil(nodes.length / 140) : 1;
        for (var i = 0; i < nodes.length; i++) {
          var a = nodes[i];
          if (a.fx !== undefined) continue;
          a.vx -= a.x * 0.0022;
          a.vy -= a.y * 0.0022;
          for (var j = i + step; j < nodes.length; j += step) {
            var b = nodes[j];
            var dx = a.x - b.x;
            var dy = a.y - b.y;
            var d2 = dx*dx + dy*dy;
            if (d2 < 1) { dx = 0.7; dy = -0.7; d2 = 1; }
            if (d2 > 240000) continue;
            var f = (repulsion * step) / d2 * 0.08;
            a.vx += dx * f; a.vy += dy * f;
            if (b.fx === undefined) { b.vx -= dx * f; b.vy -= dy * f; }
          }
        }
        for (var eIdx = 0; eIdx < edges.length; eIdx++) {
          var e = edges[eIdx];
          var s = nodeMap.get(e.source), t = nodeMap.get(e.target);
          if (!s || !t) continue;
          var edx = t.x - s.x, edy = t.y - s.y;
          var dist = Math.hypot(edx, edy) || 1;
          var targetLen = e.type === 'CONTAINS' ? 75 : e.type === 'SHARES_CONCEPT' ? 140 : 110;
          var pull = (dist - targetLen) * 0.009 * (0.5 + (e.weight || 0.5) * 0.5);
          var px = (edx / dist) * pull, py = (edy / dist) * pull;
          if (s.fx === undefined) { s.vx += px; s.vy += py; }
          if (t.fx === undefined) { t.vx -= px; t.vy -= py; }
        }
        for (var nIdx = 0; nIdx < nodes.length; nIdx++) {
          var n = nodes[nIdx];
          if (n.fx !== undefined && n.fy !== undefined) {
            n.x = n.fx; n.y = n.fy; n.vx = 0; n.vy = 0; continue;
          }
          n.vx *= 0.82; n.vy *= 0.82;
          var sp = Math.hypot(n.vx, n.vy);
          if (sp > 18) { n.vx = (n.vx / sp) * 18; n.vy = (n.vy / sp) * 18; }
          n.x += n.vx; n.y += n.vy;
        }
        if (ticks === 45 && !state.userMoved) fitCanvas();
        ticks++;
      }

      var ctx = canvas.getContext('2d');
      if (ctx) {
        var dark = isDarkTheme();
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);

        var cam = state.cam;
        var grid = 36 * cam.scale;
        if (grid >= 10) {
          var ox = ((w / 2 - cam.x * cam.scale) % grid + grid) % grid;
          var oy = ((h / 2 - cam.y * cam.scale) % grid + grid) % grid;
          ctx.fillStyle = dark ? 'rgba(255,255,255,0.045)' : 'rgba(15,23,42,0.06)';
          for (var gx = ox; gx < w; gx += grid) {
            for (var gy = oy; gy < h; gy += grid) ctx.fillRect(gx, gy, 1.2, 1.2);
          }
        }

        ctx.translate(w / 2, h / 2);
        ctx.scale(cam.scale, cam.scale);
        ctx.translate(-cam.x, -cam.y);

        var activeId = state.hoveredId || state.selectedNodeId;
        var neighbors = new Set();
        if (activeId) {
          neighbors.add(activeId);
          edges.forEach(function(e){
            if (e.source === activeId) neighbors.add(e.target);
            if (e.target === activeId) neighbors.add(e.source);
          });
        }

        var pathSet = new Set(state.pathIds || []);
        var pathPairs = new Set();
        for (var pi = 0; pi < (state.pathIds || []).length - 1; pi++) {
          pathPairs.add(state.pathIds[pi] + '->' + state.pathIds[pi+1]);
          pathPairs.add(state.pathIds[pi+1] + '->' + state.pathIds[pi]);
        }

        for (var ei = 0; ei < edges.length; ei++) {
          var ed = edges[ei];
          var sn = nodeMap.get(ed.source), tn = nodeMap.get(ed.target);
          if (!sn || !tn) continue;
          var isPath = pathPairs.has(ed.source + '->' + ed.target);
          var isAdj = activeId ? (ed.source === activeId || ed.target === activeId) : false;
          var dim = Boolean(activeId && !isAdj && !isPath);
          ctx.save();
          ctx.lineWidth = (isPath ? 2.6 : isAdj ? 1.5 : 0.9) / Math.sqrt(cam.scale);
          ctx.strokeStyle = isPath ? '#f97316' : (ed.type === 'LINKS_TO' || ed.type === 'IMPORTS')
            ? (dim ? (dark ? 'rgba(56,189,248,0.08)' : 'rgba(2,132,199,0.08)') : (dark ? 'rgba(56,189,248,0.48)' : 'rgba(2,132,199,0.48)'))
            : (dim ? (dark ? 'rgba(148,163,184,0.07)' : 'rgba(71,85,105,0.07)') : (dark ? 'rgba(148,163,184,0.28)' : 'rgba(71,85,105,0.25)'));
          ctx.beginPath();
          ctx.moveTo(sn.x, sn.y);
          ctx.lineTo(tn.x, tn.y);
          ctx.stroke();
          ctx.restore();
        }

        for (var ni = 0; ni < nodes.length; ni++) {
          var nd = nodes[ni];
          var pal = NODE_COLORS[nd.type] || NODE_COLORS.concept;
          var isSel = nd.id === state.selectedNodeId;
          var isHov = nd.id === state.hoveredId;
          var isP = pathSet.has(nd.id);
          var dimN = Boolean(activeId && !neighbors.has(nd.id) && !isP);

          ctx.save();
          ctx.globalAlpha = dimN ? 0.2 : 1;
          if (isSel || isHov || isP) {
            ctx.beginPath();
            ctx.arc(nd.x, nd.y, nd.radius + 4, 0, Math.PI * 2);
            ctx.fillStyle = isP ? 'rgba(249,115,22,0.26)' : 'rgba(56,189,248,0.24)';
            ctx.fill();
          }
          ctx.beginPath();
          if (nd.type === 'document') {
            ctx.roundRect(nd.x - nd.radius, nd.y - nd.radius * 0.85, nd.radius * 2, nd.radius * 1.7, 4);
          } else {
            ctx.arc(nd.x, nd.y, nd.radius, 0, Math.PI * 2);
          }
          ctx.fillStyle = pal.fill;
          ctx.fill();
          ctx.lineWidth = isSel || isP ? 2.2 : 1.2;
          ctx.strokeStyle = isP ? '#f97316' : isSel ? '#ffffff' : pal.stroke;
          ctx.stroke();

          var showLbl = isSel || isHov || isP || neighbors.has(nd.id) || cam.scale >= 0.82 || (cam.scale >= 0.45 && (nd.type === 'document' || nd.weight >= 0.52 || nd.degree >= 4));
          if (showLbl) {
            var fs = Math.max(9.5, Math.min(13, 11 / Math.sqrt(cam.scale)));
            ctx.font = (isSel || nd.type === 'document' ? '600 ' : '500 ') + fs + 'px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            var lbl = nd.label.length > 26 ? nd.label.slice(0, 24) + '…' : nd.label;
            var ty = nd.y + nd.radius + 4;
            var tw = ctx.measureText(lbl).width;
            ctx.fillStyle = dark ? 'rgba(15,17,23,0.78)' : 'rgba(255,255,255,0.86)';
            ctx.fillRect(nd.x - tw / 2 - 4, ty - 1, tw + 8, fs + 3);
            ctx.fillStyle = dark ? pal.darkText : pal.lightText;
            ctx.fillText(lbl, nd.x, ty);
          }
          ctx.restore();
        }
        ctx.restore();
      }
      state.rafId = requestAnimationFrame(tick);
    }
    state.rafId = requestAnimationFrame(tick);
  }

  function screenToWorld(cx, cy) {
    var canvas = document.getElementById('gw-canvas');
    if (!canvas) return { x: 0, y: 0 };
    var rect = canvas.getBoundingClientRect();
    return {
      x: (cx - rect.left - rect.width / 2) / state.cam.scale + state.cam.x,
      y: (cy - rect.top - rect.height / 2) / state.cam.scale + state.cam.y
    };
  }

  function findHitNode(wx, wy) {
    for (var i = state.simNodes.length - 1; i >= 0; i--) {
      var n = state.simNodes[i];
      if (Math.hypot(wx - n.x, wy - n.y) <= n.radius + 5) return n;
    }
    return null;
  }

  function escHtml(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function formatInlineWiki(escaped) {
    return escaped
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, function(_m, target, label) {
        var rel = target.slice(-3) === '.md' ? target : (target + '.md');
        return '<button type="button" class="gw-wikilink" data-wiki-link="' + rel + '">' + (label || target) + '</button>';
      })
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\x60([^\x60]+)\x60/g, '<code style="padding:1px 5px;border-radius:4px;background:var(--gw-hover);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;">$1</code>');
  }

  function renderWikiHtml(md) {
    var src = String(md || '');
    var fmHtml = '';
    if (src.indexOf('---\n') === 0) {
      var endIdx = src.indexOf('\n---\n', 4);
      if (endIdx !== -1) {
        var fmLines = src.slice(4, endIdx).split('\n').filter(Boolean);
        fmHtml = '<div class="gw-card" style="margin-bottom:14px;display:flex;flex-wrap:wrap;gap:6px 14px;font-size:11px;color:var(--gw-muted);">' +
          fmLines.map(function(l) { return '<span>' + escHtml(l) + '</span>'; }).join('') +
          '</div>';
        src = src.slice(endIdx + 5);
      }
    }
    var bodyHtml = src.split('\n').map(function(line) {
      if (line.indexOf('# ') === 0) return '<h1>' + formatInlineWiki(escHtml(line.slice(2))) + '</h1>';
      if (line.indexOf('## ') === 0) return '<h2>' + formatInlineWiki(escHtml(line.slice(3))) + '</h2>';
      if (line.indexOf('### ') === 0) return '<h3>' + formatInlineWiki(escHtml(line.slice(4))) + '</h3>';
      if (line.indexOf('> ') === 0) return '<blockquote>' + formatInlineWiki(escHtml(line.slice(2))) + '</blockquote>';
      if (line === '---') return '<hr style="border:0;border-top:1px solid var(--gw-border);margin:12px 0;" />';
      if (line.indexOf('- ') === 0) return '<div style="margin:3px 0 3px 10px;display:flex;gap:7px;"><span style="color:var(--gw-accent);">•</span><span>' + formatInlineWiki(escHtml(line.slice(2))) + '</span></div>';
      return '<p style="margin:4px 0;min-height:10px;">' + formatInlineWiki(escHtml(line)) + '</p>';
    }).join('');
    return fmHtml + bodyHtml;
  }

  async function refreshGraphs(preferredId) {
    try {
      var res = await apiJson('/_graphwisp/api/graphs');
      state.graphs = res.graphs || [];
      var targetId = preferredId || (state.activeGraph && state.activeGraph.graphId) || (state.graphs[0] && state.graphs[0].graphId);
      if (targetId) {
        await selectGraph(targetId);
      } else {
        state.activeGraph = null;
        renderStudio();
      }
    } catch (e) {
      state.statusText = e.message;
      state.statusTone = 'error';
      renderStudio();
    }
  }

  async function selectGraph(graphId) {
    state.selectedNodeId = null;
    state.focusNodeId = null;
    state.clusterId = null;
    state.categoryId = null;
    state.pathIds = [];
    state.pathText = '';
    state.bloomResult = null;
    state.localAnswer = null;
    state.activeChunk = null;
    state.mcpLoadedFor = null;
    var loaded = await apiJson('/_graphwisp/api/graph?graphId=' + encodeURIComponent(graphId));
    state.activeGraph = loaded.graph;
    state.wikiPages = loaded.wikiPages || [];
    state.wikiDir = loaded.wikiDir || null;
    if (state.activeGraph) {
      await openWikiPage(state.activeGraph.graphId, 'index.md', false);
    }
    buildSimulation();
    renderStudio();
    setTimeout(fitCanvas, 60);
  }

  async function openWikiPage(graphId, relPath, shouldRender) {
    try {
      var page = await apiJson('/_graphwisp/api/wiki/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ graphId: graphId, relPath: relPath })
      });
      state.activeWikiRel = page.relPath;
      state.activeWikiContent = page.content;
      if (page.nodeId) state.selectedNodeId = page.nodeId;
      if (shouldRender !== false) renderStudio();
    } catch (e) {}
  }

  async function generateFromWorkspace() {
    var wsId = getWorkspaceId();
    state.statusText = 'Generating knowledge graph from InSync workspace…';
    state.statusTone = 'info';
    renderStudio();
    try {
      var data = await apiJson('/api/knowledge-graphs', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ generateFromWorkspace: true, workspaceId: wsId })
      });
      var g = data.graph;
      state.statusText = 'Generated "' + g.name + '" (' + g.summary.nodeCount + ' nodes, ' + g.summary.edgeCount + ' edges).';
      await refreshGraphs(g.graphId);
    } catch (e) {
      state.statusText = e.message;
      state.statusTone = 'error';
      renderStudio();
    }
  }

  async function indexLocalFolder(mode) {
    state.statusText = 'Indexing local ' + mode + '…';
    state.statusTone = 'info';
    renderStudio();
    try {
      var res = await apiJson('/_graphwisp/api/pick-and-index', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: mode })
      });
      if (res.canceled) {
        state.statusText = '';
        renderStudio();
        return;
      }
      state.statusText = 'Indexed ' + res.graph.summary.documentCount + ' files → ' + res.graph.summary.nodeCount + ' nodes in ' + (res.graph.buildDurationMs || 0) + 'ms.';
      await refreshGraphs(res.graph.graphId);
    } catch (e) {
      state.statusText = e.message;
      state.statusTone = 'error';
      renderStudio();
    }
  }

  async function loadMcpPanelData(graphId) {
    if (state.mcpLoadedFor === graphId) return;
    state.mcpLoadedFor = graphId;
    try {
      var headers = getAuthHeaders();
      var [conns, grants] = await Promise.all([
        apiJson('/api/connector/v1/connections', { headers: headers }).catch(function(){ return { connections: [] }; }),
        apiJson('/api/connector/v1/grants?nodeType=knowledge_graph&nodeId=' + encodeURIComponent(graphId), { headers: headers }).catch(function(){ return { grants: [] }; })
      ]);
      var wsId = getWorkspaceId();
      state.mcpAgents = (conns.connections || []).filter(function(c){ return !c.workspaceId || c.workspaceId === wsId; });
      state.mcpGrants = grants.grants || [];
      renderStudio();
    } catch (e) {}
  }

  function renderStudio() {
    var root = document.getElementById(STUDIO_ID);
    if (!root) return;
    root.className = isDarkTheme() ? 'gw-dark' : 'gw-light';

    var g = state.activeGraph;
    var filtered = getFilteredGraph();
    var nodeMap = new Map((g ? g.nodes : []).map(function(n){ return [n.id, n]; }));
    var selNode = state.selectedNodeId ? nodeMap.get(state.selectedNodeId) : null;

    var typeCounts = {};
    (g ? g.nodes : []).forEach(function(n){ typeCounts[n.type] = (typeCounts[n.type] || 0) + 1; });

    var searchMatches = [];
    if (g && state.search.trim()) {
      var q = state.search.trim().toLowerCase();
      searchMatches = g.nodes.filter(function(n){
        return n.label.toLowerCase().indexOf(q) !== -1 || n.canonicalKey.toLowerCase().indexOf(q) !== -1;
      }).slice(0, 10);
    }

    var html = [];
    // Toolbar
    html.push('<div class="gw-toolbar">');
    html.push('<div class="gw-row">');
    html.push('<button type="button" class="gw-btn" id="gw-toggle-left">' + (state.leftOpen ? 'Hide Rail' : 'Sources') + '</button>');
    html.push('<span style="font-weight:700;font-size:13px;"><span style="color:var(--gw-accent);">Graph</span>Wisp Studio</span>');
    html.push('<select class="gw-select" id="gw-graph-select" style="max-width:190px;">');
    if (!state.graphs.length) html.push('<option value="">No graphs yet</option>');
    state.graphs.forEach(function(item) {
      html.push('<option value="' + escHtml(item.graphId) + '"' + (g && g.graphId === item.graphId ? ' selected' : '') + '>' + escHtml(item.name) + ' (' + item.summary.nodeCount + ')</option>');
    });
    html.push('</select>');
    html.push('<button type="button" class="gw-btn primary" id="gw-gen-ws">+ Workspace</button>');
    html.push('<button type="button" class="gw-btn" id="gw-pick-folder">+ Local Folder</button>');
    html.push('</div>');

    html.push('<div class="gw-row">');
    if (g) {
      html.push('<div class="gw-seg"><button type="button" id="gw-mode-graph" class="' + (state.mode === 'graph' ? 'active' : '') + '">Graph</button><button type="button" id="gw-mode-wiki" class="' + (state.mode === 'wiki' ? 'active' : '') + '">Wiki</button></div>');
      html.push('<input type="text" class="gw-input" id="gw-search" placeholder="Search nodes…" value="' + escHtml(state.search) + '" style="width:155px;">');
      html.push('<select class="gw-select" id="gw-layout"><option value="force"' + (state.layout==='force'?' selected':'') + '>Force</option><option value="hierarchy"' + (state.layout==='hierarchy'?' selected':'') + '>Hierarchy</option><option value="radial"' + (state.layout==='radial'?' selected':'') + '>Radial</option></select>');
      html.push('<button type="button" class="gw-btn ' + (state.pathOpen ? 'accent' : '') + '" id="gw-toggle-path">Path</button>');
      if (g.workspaceId === 'local-graphwisp') {
        html.push('<button type="button" class="gw-btn" id="gw-sync-insync">Sync to Workspace</button>');
      }
    }
    html.push('<button type="button" class="gw-btn" id="gw-open-standalone">Open GraphWisp ↗</button>');
    html.push('<button type="button" class="gw-btn" id="gw-toggle-right">' + (state.rightOpen ? 'Hide Inspector' : 'Inspector') + '</button>');
    html.push('</div></div>');

    if (state.statusText) {
      html.push('<div class="gw-banner ' + (state.statusTone === 'error' ? 'error' : '') + '"><span>' + escHtml(state.statusText) + '</span><button type="button" class="gw-btn" id="gw-clear-banner" style="height:22px;padding:0 7px;">×</button></div>');
    }

    if (g && state.pathOpen) {
      var opts = g.nodes.slice(0, 150).map(function(n){ return '<option value="' + escHtml(n.id) + '">' + escHtml(n.label) + ' (' + escHtml(n.type) + ')</option>'; }).join('');
      html.push('<div class="gw-toolbar" style="padding:6px 14px;background:var(--gw-bg);"><div class="gw-row">');
      html.push('<span class="gw-pill">PATH FINDER</span>');
      html.push('<select class="gw-select" id="gw-path-from" style="max-width:190px;"><option value="">From…</option>' + opts + '</select>');
      html.push('<span>→</span>');
      html.push('<select class="gw-select" id="gw-path-to" style="max-width:190px;"><option value="">To…</option>' + opts + '</select>');
      html.push('<button type="button" class="gw-btn primary" id="gw-run-path">Trace</button>');
      if (state.pathText) html.push('<span style="font-size:11px;font-family:monospace;">' + escHtml(state.pathText) + '</span>');
      html.push('</div></div>');
    }

    html.push('<div class="gw-body">');

    // Left rail
    if (state.leftOpen) {
      html.push('<aside class="gw-rail">');
      html.push('<div><div class="gw-section-title"><span>Graphs (' + state.graphs.length + ')</span></div>');
      if (!state.graphs.length) {
        html.push('<p style="font-size:11px;color:var(--gw-muted);">Generate from your InSync workspace or pick a local folder.</p>');
      } else {
        state.graphs.forEach(function(item){
          var isAct = g && g.graphId === item.graphId;
          html.push('<button type="button" class="gw-list-btn ' + (isAct ? 'active' : '') + '" data-select-graph="' + escHtml(item.graphId) + '">');
          html.push('<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escHtml(item.name) + '</span>');
          html.push('<span style="font-size:10px;color:var(--gw-muted);flex-shrink:0;">' + (item.origin === 'insync-docs' ? 'InSync' : 'Local') + ' · ' + item.summary.nodeCount + '</span>');
          html.push('</button>');
        });
      }
      html.push('</div>');

      if (g && state.mode === 'wiki') {
        html.push('<div><div class="gw-section-title"><span>Wiki Grep (No Vectors)</span></div>');
        html.push('<input type="text" class="gw-input" id="gw-wiki-grep" placeholder="Grep Markdown wiki…" value="' + escHtml(state.wikiGrep) + '" style="width:100%;margin-bottom:8px;">');
        if (state.wikiGrep.trim()) {
          state.wikiMatches.forEach(function(m) {
            html.push('<button type="button" class="gw-list-btn" data-open-wiki="' + escHtml(m.relPath) + '"><span style="truncate">' + escHtml(m.title) + '</span><span style="font-size:10px;color:var(--gw-muted);">L' + m.lineStart + '</span></button>');
          });
        } else {
          state.wikiPages.slice(0, 45).forEach(function(p) {
            html.push('<button type="button" class="gw-list-btn ' + (state.activeWikiRel === p.relPath ? 'active' : '') + '" data-open-wiki="' + escHtml(p.relPath) + '"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escHtml(p.relPath === 'index.md' || p.relPath === 'log.md' ? p.relPath : p.title) + '</span><span style="font-size:9px;color:var(--gw-muted);text-transform:uppercase;">' + escHtml(p.kind) + '</span></button>');
          });
        }
        html.push('</div>');
      } else if (g) {
        html.push('<div><div class="gw-section-title"><span>Node Lenses</span></div>');
        NODE_TYPES.forEach(function(nt) {
          var cnt = typeCounts[nt] || 0;
          if (!cnt) return;
          var checked = state.visibleTypes.has(nt);
          html.push('<label style="display:flex;align-items:center;justify-content:space-between;padding:3px 4px;font-size:12px;cursor:pointer;">');
          html.push('<span style="display:inline-flex;align-items:center;gap:6px;"><input type="checkbox" data-toggle-type="' + nt + '"' + (checked ? ' checked' : '') + '><span style="width:8px;height:8px;border-radius:99px;background:' + NODE_COLORS[nt].fill + ';"></span>' + nt + '</span>');
          html.push('<span style="font-family:monospace;font-size:10px;color:var(--gw-muted);">' + cnt + '</span></label>');
        });
        html.push('</div>');

        if (g.categories && g.categories.length) {
          html.push('<div><div class="gw-section-title"><span>Dynamic Categories (' + g.categories.length + ')</span>' + (state.categoryId ? '<button type="button" class="gw-btn" id="gw-clear-cat" style="height:20px;padding:0 6px;font-size:10px;">All</button>' : '') + '</div>');
          g.categories.slice(0, 14).forEach(function(cat) {
            html.push('<button type="button" class="gw-list-btn ' + (state.categoryId === cat.id ? 'active' : '') + '" data-select-cat="' + escHtml(cat.id) + '" title="' + escHtml((cat.topTerms || []).join(', ')) + '"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escHtml(cat.label) + '</span><span style="font-size:10px;color:var(--gw-muted);flex-shrink:0;">' + cat.docIds.length + 'd/' + cat.chunkIds.length + 'c</span></button>');
          });
          html.push('</div>');
        }
        if (g.clusters && g.clusters.length) {
          html.push('<div><div class="gw-section-title"><span>Clusters (' + g.clusters.length + ')</span>' + (state.clusterId ? '<button type="button" class="gw-btn" id="gw-clear-cluster" style="height:20px;padding:0 6px;font-size:10px;">All</button>' : '') + '</div>');
          g.clusters.slice(0, 12).forEach(function(c) {
            html.push('<button type="button" class="gw-list-btn ' + (state.clusterId === c.id ? 'active' : '') + '" data-select-cluster="' + escHtml(c.id) + '"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escHtml(c.label) + '</span><span style="font-size:10px;color:var(--gw-muted);">' + c.nodeIds.length + '</span></button>');
          });
          html.push('</div>');
        }
      }
      html.push('</aside>');
    }

    // Center Stage
    html.push('<div class="gw-stage" id="gw-stage">');
    if (searchMatches.length) {
      html.push('<div class="gw-card" style="position:absolute;top:8px;left:50%;transform:translateX(-50%);width:300px;z-index:20;max-height:260px;overflow-y:auto;box-shadow:0 12px 32px rgba(0,0,0,0.28);">');
      searchMatches.forEach(function(m){
        html.push('<button type="button" class="gw-list-btn" data-pick-node="' + escHtml(m.id) + '"><span>' + escHtml(m.label) + '</span><span style="font-size:10px;color:var(--gw-muted);">' + escHtml(m.type) + '</span></button>');
      });
      html.push('</div>');
    }
    if (!g) {
      html.push('<div style="height:100%;display:grid;place-items:center;padding:24px;"><div class="gw-card" style="max-width:440px;padding:28px;text-align:center;">');
      html.push('<div class="gw-pill" style="margin-bottom:10px;">Fluid HTML5 Canvas · Karpathy Markdown Wiki</div>');
      html.push('<h2 style="margin:0 0 8px;font-size:18px;">Knowledge Graph Studio</h2>');
      html.push('<p style="margin:0 0 18px;font-size:12px;color:var(--gw-muted);line-height:1.55;">Generate a graph from your InSync workspace or pick any local folder. Renders at 60fps on canvas with zero DOM freeze.</p>');
      html.push('<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;"><button type="button" class="gw-btn primary" id="gw-empty-ws">+ Generate Workspace Graph</button><button type="button" class="gw-btn" id="gw-empty-folder">+ Index Local Folder</button></div>');
      html.push('</div></div>');
    } else if (state.mode === 'wiki') {
      html.push('<div class="gw-wiki-scroll"><div style="max-width:760px;margin:0 auto 12px;display:flex;justify-content:space-between;align-items:center;gap:8px;"><span style="font-family:monospace;font-size:11px;color:var(--gw-muted);">' + escHtml(state.activeWikiRel) + '</span><div class="gw-row"><button type="button" class="gw-btn" data-open-wiki="index.md">index.md</button><button type="button" class="gw-btn" data-open-wiki="log.md">log.md</button><button type="button" class="gw-btn" id="gw-open-vault">Open Vault</button></div></div><div class="gw-wiki-doc">' + renderWikiHtml(state.activeWikiContent) + '</div></div>');
    } else {
      html.push('<canvas id="gw-canvas" style="width:100%;height:100%;display:block;cursor:grab;"></canvas>');
      html.push('<div id="gw-tooltip" class="gw-tooltip" style="display:none;"></div>');
      html.push('<div class="gw-floating-stats"><span class="gw-card" style="padding:4px 9px;font-family:monospace;font-size:11px;">' + filtered.nodes.length + ' nodes · ' + filtered.edges.length + ' edges</span>');
      if (state.focusNodeId) html.push('<button type="button" class="gw-btn primary" id="gw-exit-focus" style="height:26px;font-size:11px;">1-Hop Focus · Exit</button>');
      html.push('</div>');
      html.push('<div class="gw-floating-zoom"><button type="button" class="gw-btn" id="gw-zoom-out" style="height:24px;padding:0 8px;">-</button><span id="gw-zoom-pct" style="font-family:monospace;font-size:11px;min-width:38px;text-align:center;">' + Math.round(state.cam.scale*100) + '%</span><button type="button" class="gw-btn" id="gw-zoom-in" style="height:24px;padding:0 8px;">+</button><button type="button" class="gw-btn" id="gw-zoom-fit" style="height:24px;padding:0 8px;">Fit</button></div>');
    }
    html.push('</div>');

    // Right Inspector
    if (state.rightOpen) {
      html.push('<aside class="gw-inspector">');
      if (g) {
        html.push('<div class="gw-seg" style="align-self:flex-start;"><button type="button" id="gw-tab-cite" class="' + (state.inspectorTab==='citations'?'active':'') + '">Citations</button><button type="button" id="gw-tab-bloom" class="' + (state.inspectorTab==='bloom'?'active':'') + '">Bloom · 4K LLM</button><button type="button" id="gw-tab-mcp" class="' + (state.inspectorTab==='mcp'?'active':'') + '">MCP</button></div>');
      }
      if (g && state.inspectorTab === 'bloom') {
        html.push('<div class="gw-card"><div class="gw-section-title"><span>Bloom Filter Probe (No Vectors)</span></div>');
        html.push('<div style="display:flex;gap:5px;"><input type="text" class="gw-input" id="gw-bloom-q" placeholder="Terms to probe shards…" value="' + escHtml(state.bloomQuery) + '" style="flex:1;"><button type="button" class="gw-btn primary" id="gw-run-bloom">Probe</button></div>');
        if (state.bloomResult) {
          var bm = state.bloomResult.metrics || {};
          html.push('<div style="margin-top:8px;font-family:monospace;font-size:10px;color:var(--gw-accent);">Pruned ' + Math.round((bm.pruneRatio || 0)*100) + '% · ' + (bm.chunksEvaluated || 0) + '/' + (bm.totalChunks || 0) + ' chunks · ' + (bm.latencyMs || 0) + 'ms</div>');
          if ((state.bloomResult.hits || []).length) {
            html.push('<div style="margin-top:6px;display:flex;flex-direction:column;gap:4px;">');
            state.bloomResult.hits.slice(0, 6).forEach(function(h) {
              html.push('<button type="button" class="gw-list-btn" data-read-chunk="' + escHtml(h.chunkId) + '" style="border:1px solid var(--gw-border);background:var(--gw-bg);flex-direction:column;align-items:flex-start;gap:2px;"><span style="font-weight:600;font-size:11px;">' + escHtml(h.documentTitle) + ' (L' + h.lineStart + '-' + h.lineEnd + ')</span><span style="font-size:10px;color:var(--gw-muted);white-space:normal;">' + escHtml(h.summary) + '</span></button>');
            });
            html.push('</div>');
          }
        }
        html.push('</div>');

        if (state.activeChunk) {
          var ch = state.activeChunk;
          html.push('<div class="gw-card"><div class="gw-section-title"><span>Compressed Chunk (' + ch.returnedTokens + '/' + ch.originalTokens + ' tok)</span></div>');
          html.push('<div style="font-family:monospace;font-size:10px;color:var(--gw-muted);margin-bottom:4px;">' + escHtml(ch.documentPath) + ':L' + ch.lineStart + '-' + ch.lineEnd + '</div>');
          html.push('<pre style="margin:0;white-space:pre-wrap;font-size:11px;line-height:1.45;font-family:inherit;">' + escHtml(ch.content) + '</pre></div>');
        }

        html.push('<div class="gw-card"><div class="gw-section-title"><span>Ask 4K Local LLM</span></div>');
        html.push('<textarea class="gw-input" id="gw-local-q" rows="2" placeholder="Traverse graph + chunks within 4K tokens…" style="width:100%;height:54px;padding:6px 8px;resize:vertical;">' + escHtml(state.localQuestion) + '</textarea>');
        html.push('<button type="button" class="gw-btn primary" id="gw-run-local" style="margin-top:6px;width:100%;justify-content:center;">' + (state.localLoading ? 'Traversing shards…' : 'Traverse with 4K Harness') + '</button>');
        if (state.localAnswer) {
          var la = state.localAnswer;
          html.push('<div style="margin-top:8px;font-family:monospace;font-size:10px;color:var(--gw-muted);">Peak ' + la.maxPromptTokensObserved + '/' + la.contextWindowTokens + ' tok · ' + (la.steps || []).length + ' step(s)' + (la.fallbackUsed ? ' (deterministic Bloom)' : '') + '</div>');
          html.push('<div style="margin-top:6px;font-size:11px;line-height:1.5;white-space:pre-wrap;">' + escHtml(la.answer) + '</div>');
        }
        html.push('</div>');
      } else if (g && state.inspectorTab === 'mcp') {
        void loadMcpPanelData(g.graphId);
        html.push('<div class="gw-card"><strong>Share with AI Agents (MCP)</strong><p style="color:var(--gw-muted);font-size:11px;margin:6px 0 0;">Authorized agents can call <code>insync.knowledge_graph.query</code> or <code>graphwisp.wiki.grep</code>.</p></div>');
        if (!state.mcpAgents.length) {
          html.push('<p style="font-size:11px;color:var(--gw-muted);">No external agent connections in this workspace yet. GraphWisp tools are automatically live on Wisp Hub (:4100).</p>');
        } else {
          state.mcpAgents.forEach(function(agent){
            var grant = state.mcpGrants.find(function(gr){ return gr.connectionId === agent.connectionId; });
            html.push('<div class="gw-card" style="display:flex;justify-content:space-between;align-items:center;gap:8px;"><div><div style="font-weight:600;">' + escHtml(agent.agentName || 'Agent') + '</div><div style="font-size:10px;color:var(--gw-muted);">' + escHtml(agent.provider || 'MCP') + '</div></div>' + (grant ? '<button type="button" class="gw-btn" data-revoke-grant="' + escHtml(grant.grantId) + '">Revoke</button>' : '<button type="button" class="gw-btn primary" data-auth-agent="' + escHtml(agent.connectionId) + '">Authorize</button>') + '</div>');
          });
        }
      } else if (selNode) {
        html.push('<div><div style="display:flex;justify-content:space-between;align-items:center;"><span class="gw-pill">' + escHtml(selNode.type) + '</span><button type="button" class="gw-btn" id="gw-focus-sel" style="height:22px;padding:0 8px;font-size:11px;">1-Hop Focus</button></div>');
        html.push('<h3 style="margin:6px 0 2px;font-size:14px;">' + escHtml(selNode.label) + '</h3>');
        html.push('<div style="font-family:monospace;font-size:10px;color:var(--gw-muted);">weight ' + selNode.weight + ' · degree ' + selNode.degree + '</div>');
        if (selNode.metadata && selNode.metadata.absolutePath) {
          html.push('<button type="button" class="gw-btn" data-open-file="' + escHtml(selNode.metadata.absolutePath) + '" style="margin-top:6px;height:24px;font-size:11px;">Open Source File</button>');
        }
        html.push('</div>');
        html.push('<div><div class="gw-section-title"><span>Citations (' + (selNode.evidence || []).length + ')</span></div>');
        (selNode.evidence || []).forEach(function(ev) {
          html.push('<div class="gw-card" style="margin-bottom:6px;"><div style="font-family:monospace;font-size:10px;color:var(--gw-muted);margin-bottom:4px;">' + escHtml(ev.documentPath) + ':' + ev.lineStart + (ev.pageNumber ? ' p.' + ev.pageNumber : '') + '</div><div style="font-size:11px;line-height:1.45;">' + escHtml(ev.excerpt) + '</div></div>');
        });
        html.push('</div>');
        var neighbors = (g.edges || []).filter(function(e){ return e.source === selNode.id || e.target === selNode.id; }).slice(0, 20);
        if (neighbors.length) {
          html.push('<div><div class="gw-section-title"><span>Connections (' + neighbors.length + ')</span></div>');
          neighbors.forEach(function(e){
            var peerId = e.source === selNode.id ? e.target : e.source;
            var peer = nodeMap.get(peerId);
            if (!peer) return;
            html.push('<button type="button" class="gw-list-btn" data-pick-node="' + escHtml(peer.id) + '"><span>' + escHtml(peer.label) + '</span><span style="font-size:10px;color:var(--gw-muted);">' + escHtml(e.type) + '</span></button>');
          });
          html.push('</div>');
        }
      } else if (g) {
        html.push('<div class="gw-card"><strong>' + escHtml(g.name) + '</strong><p style="font-size:11px;color:var(--gw-muted);margin:4px 0 0;word-break:break-all;">' + escHtml(g.rootPathLabel) + '</p></div>');
        if (g.summary && g.summary.bridgeConcepts && g.summary.bridgeConcepts.length) {
          html.push('<div><div class="gw-section-title"><span>Bridge Concepts</span></div><div style="display:flex;flex-wrap:wrap;gap:5px;">');
          g.summary.bridgeConcepts.forEach(function(b){
            html.push('<button type="button" class="gw-btn" data-pick-node="' + escHtml(b.id) + '" style="height:24px;font-size:11px;">' + escHtml(b.label) + ' (' + b.documentCount + ')</button>');
          });
          html.push('</div></div>');
        }
      } else {
        html.push('<p style="font-size:12px;color:var(--gw-muted);">Click any node to inspect citations, connections, and MCP grants.</p>');
      }
      html.push('</aside>');
    }

    html.push('</div>');
    root.innerHTML = html.join('');
    bindDomEvents();
    if (g && state.mode === 'graph') startCanvasLoop();
  }

  function bindDomEvents() {
    var root = document.getElementById(STUDIO_ID);
    if (!root) return;

    var on = function(id, ev, fn) { var el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    on('gw-toggle-left', 'click', function(){ state.leftOpen = !state.leftOpen; renderStudio(); });
    on('gw-toggle-right', 'click', function(){ state.rightOpen = !state.rightOpen; renderStudio(); });
    on('gw-clear-banner', 'click', function(){ state.statusText = ''; renderStudio(); });
    on('gw-graph-select', 'change', function(e){ if (e.target.value) void selectGraph(e.target.value); });
    on('gw-gen-ws', 'click', function(){ void generateFromWorkspace(); });
    on('gw-empty-ws', 'click', function(){ void generateFromWorkspace(); });
    on('gw-pick-folder', 'click', function(){ void indexLocalFolder('folder'); });
    on('gw-empty-folder', 'click', function(){ void indexLocalFolder('folder'); });
    on('gw-mode-graph', 'click', function(){ state.mode = 'graph'; renderStudio(); setTimeout(fitCanvas, 40); });
    on('gw-mode-wiki', 'click', function(){ state.mode = 'wiki'; renderStudio(); });
    on('gw-tab-cite', 'click', function(){ state.inspectorTab = 'citations'; renderStudio(); });
    on('gw-tab-bloom', 'click', function(){ state.inspectorTab = 'bloom'; renderStudio(); });
    on('gw-tab-mcp', 'click', function(){ state.inspectorTab = 'mcp'; renderStudio(); });
    on('gw-bloom-q', 'input', function(e){ state.bloomQuery = e.target.value; });
    on('gw-run-bloom', 'click', function(){
      if (!state.activeGraph) return;
      var qTerms = (state.bloomQuery || '').split(/\s+/).filter(Boolean);
      void apiJson('/_graphwisp/api/bloom-probe', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ graphId: state.activeGraph.graphId, queryTerms: qTerms, categoryId: state.categoryId || undefined, limit: 10 })
      }).then(function(res){ state.bloomResult = res; state.inspectorTab = 'bloom'; renderStudio(); })
        .catch(function(e){ state.statusText = e.message; state.statusTone = 'error'; renderStudio(); });
    });
    on('gw-local-q', 'input', function(e){ state.localQuestion = e.target.value; });
    on('gw-run-local', 'click', function(){
      if (!state.activeGraph || !state.localQuestion.trim()) return;
      state.localLoading = true; renderStudio();
      void apiJson('/_graphwisp/api/local-ask', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ graphId: state.activeGraph.graphId, question: state.localQuestion, categoryId: state.categoryId || undefined })
      }).then(function(res){ state.localLoading = false; state.localAnswer = res; state.inspectorTab = 'bloom'; renderStudio(); })
        .catch(function(e){ state.localLoading = false; state.statusText = e.message; state.statusTone = 'error'; renderStudio(); });
    });
    on('gw-clear-cat', 'click', function(){ state.categoryId = null; buildSimulation(); renderStudio(); setTimeout(fitCanvas, 40); });
    on('gw-open-standalone', 'click', function(){ void apiJson('/_graphwisp/api/open-studio', { method: 'POST', headers: {'Content-Type':'application/json'}, body: '{}' }); });
    on('gw-open-vault', 'click', function(){ if (state.activeGraph) void apiJson('/_graphwisp/api/open-path', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ graphId: state.activeGraph.graphId }) }); });
    on('gw-sync-insync', 'click', function(){
      if (!state.activeGraph) return;
      state.statusText = 'Syncing graph & Markdown wiki into InSync workspace…'; state.statusTone = 'info'; renderStudio();
      void apiJson('/_graphwisp/api/sync-insync', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ graphId: state.activeGraph.graphId }) })
        .then(function(r){ state.statusText = 'Synced to InSync workspace (' + r.workspaceId + ') + ' + (r.importedDocs || 0) + ' wiki pages.'; void refreshGraphs(state.activeGraph.graphId); })
        .catch(function(e){ state.statusText = e.message; state.statusTone = 'error'; renderStudio(); });
    });
    on('gw-layout', 'change', function(e){ state.layout = e.target.value; buildSimulation(); renderStudio(); setTimeout(fitCanvas, 40); });
    on('gw-toggle-path', 'click', function(){ state.pathOpen = !state.pathOpen; renderStudio(); });
    on('gw-run-path', 'click', function(){
      var fromId = (document.getElementById('gw-path-from') || {}).value;
      var toId = (document.getElementById('gw-path-to') || {}).value;
      if (!state.activeGraph || !fromId || !toId) return;
      void apiJson('/_graphwisp/api/query', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ graphId: state.activeGraph.graphId, request: { mode: 'path', nodeId: fromId, targetNodeId: toId } })
      }).then(function(res){
        state.pathIds = res.pathNodeIds || [];
        state.pathText = state.pathIds.length ? ((state.pathIds.length - 1) + ' hop(s) found') : 'No connecting path found';
        renderStudio();
      });
    });
    on('gw-search', 'input', function(e){ state.search = e.target.value; renderStudio(); var el = document.getElementById('gw-search'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
    on('gw-wiki-grep', 'input', function(e){
      state.wikiGrep = e.target.value;
      if (!state.activeGraph || !state.wikiGrep.trim()) { state.wikiMatches = []; renderStudio(); var el = document.getElementById('gw-wiki-grep'); if (el) el.focus(); return; }
      void apiJson('/_graphwisp/api/wiki/grep', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ graphId: state.activeGraph.graphId, query: state.wikiGrep })
      }).then(function(res){
        state.wikiMatches = res.matches || [];
        renderStudio();
        var el = document.getElementById('gw-wiki-grep');
        if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
      });
    });
    on('gw-clear-cluster', 'click', function(){ state.clusterId = null; buildSimulation(); renderStudio(); setTimeout(fitCanvas, 40); });
    on('gw-exit-focus', 'click', function(){ state.focusNodeId = null; buildSimulation(); renderStudio(); setTimeout(fitCanvas, 40); });
    on('gw-focus-sel', 'click', function(){ state.focusNodeId = state.focusNodeId === state.selectedNodeId ? null : state.selectedNodeId; buildSimulation(); renderStudio(); setTimeout(fitCanvas, 40); });
    on('gw-zoom-in', 'click', function(){ state.userMoved = true; state.cam.scale = Math.min(3.5, state.cam.scale * 1.18); var z = document.getElementById('gw-zoom-pct'); if (z) z.textContent = Math.round(state.cam.scale*100) + '%'; });
    on('gw-zoom-out', 'click', function(){ state.userMoved = true; state.cam.scale = Math.max(0.15, state.cam.scale * 0.85); var z = document.getElementById('gw-zoom-pct'); if (z) z.textContent = Math.round(state.cam.scale*100) + '%'; });
    on('gw-zoom-fit', 'click', function(){ state.userMoved = false; fitCanvas(); });

    root.querySelectorAll('[data-select-graph]').forEach(function(btn){ btn.addEventListener('click', function(){ void selectGraph(btn.getAttribute('data-select-graph')); }); });
    root.querySelectorAll('[data-select-cat]').forEach(function(btn){ btn.addEventListener('click', function(){ var cid = btn.getAttribute('data-select-cat'); state.categoryId = state.categoryId === cid ? null : cid; buildSimulation(); renderStudio(); setTimeout(fitCanvas, 40); }); });
    root.querySelectorAll('[data-read-chunk]').forEach(function(btn){ btn.addEventListener('click', function(){
      if (!state.activeGraph) return;
      var cid = btn.getAttribute('data-read-chunk');
      void apiJson('/_graphwisp/api/chunk-read', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ graphId: state.activeGraph.graphId, chunkId: cid, queryTerms: (state.bloomQuery || '').split(/\s+/).filter(Boolean), tokenBudget: 240 })
      }).then(function(res){ if (res && res.chunk) { state.activeChunk = res.chunk; renderStudio(); } });
    }); });
    root.querySelectorAll('[data-select-cluster]').forEach(function(btn){ btn.addEventListener('click', function(){ var cid = btn.getAttribute('data-select-cluster'); state.clusterId = state.clusterId === cid ? null : cid; buildSimulation(); renderStudio(); setTimeout(fitCanvas, 40); }); });
    root.querySelectorAll('[data-toggle-type]').forEach(function(cb){ cb.addEventListener('change', function(){ var t = cb.getAttribute('data-toggle-type'); if (state.visibleTypes.has(t)) state.visibleTypes.delete(t); else state.visibleTypes.add(t); buildSimulation(); renderStudio(); }); });
    root.querySelectorAll('[data-pick-node]').forEach(function(btn){ btn.addEventListener('click', function(){ state.selectedNodeId = btn.getAttribute('data-pick-node'); state.search = ''; state.rightOpen = true; renderStudio(); }); });
    root.querySelectorAll('[data-open-wiki]').forEach(function(btn){ btn.addEventListener('click', function(){ if (state.activeGraph) void openWikiPage(state.activeGraph.graphId, btn.getAttribute('data-open-wiki'), true); }); });
    root.querySelectorAll('[data-wiki-link]').forEach(function(btn){ btn.addEventListener('click', function(){ if (state.activeGraph) void openWikiPage(state.activeGraph.graphId, btn.getAttribute('data-wiki-link'), true); }); });
    root.querySelectorAll('[data-open-file]').forEach(function(btn){ btn.addEventListener('click', function(){ void apiJson('/_graphwisp/api/open-path', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path: btn.getAttribute('data-open-file') }) }); }); });
    root.querySelectorAll('[data-auth-agent]').forEach(function(btn){ btn.addEventListener('click', function(){
      if (!state.activeGraph) return;
      void apiJson('/api/connector/v1/grants', {
        method: 'POST', headers: getAuthHeaders(),
        body: JSON.stringify({ connectionId: btn.getAttribute('data-auth-agent'), nodeType: 'knowledge_graph', nodeId: state.activeGraph.graphId, expiresInSeconds: 28800 })
      }).then(function(){ state.mcpLoadedFor = null; void loadMcpPanelData(state.activeGraph.graphId); });
    }); });
    root.querySelectorAll('[data-revoke-grant]').forEach(function(btn){ btn.addEventListener('click', function(){
      if (!state.activeGraph) return;
      void apiJson('/api/connector/v1/grants/' + encodeURIComponent(btn.getAttribute('data-revoke-grant')) + '/revoke', {
        method: 'POST', headers: getAuthHeaders()
      }).then(function(){ state.mcpLoadedFor = null; void loadMcpPanelData(state.activeGraph.graphId); });
    }); });

    var canvas = document.getElementById('gw-canvas');
    if (canvas) {
      canvas.addEventListener('mousedown', function(e) {
        var w = screenToWorld(e.clientX, e.clientY);
        var hit = findHitNode(w.x, w.y);
        if (hit) state.drag = { kind: 'node', node: hit, sx: e.clientX, sy: e.clientY, ox: hit.x, oy: hit.y, moved: false };
        else state.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: state.cam.x, oy: state.cam.y, moved: false };
      });
      canvas.addEventListener('mousemove', function(e) {
        if (state.drag) {
          var dx = e.clientX - state.drag.sx, dy = e.clientY - state.drag.sy;
          if (Math.hypot(dx, dy) > 3) state.drag.moved = true;
          if (state.drag.kind === 'pan') {
            if (state.drag.moved) state.userMoved = true;
            state.cam.x = state.drag.ox - dx / state.cam.scale;
            state.cam.y = state.drag.oy - dy / state.cam.scale;
          } else if (state.drag.node) {
            state.drag.node.x = state.drag.ox + dx / state.cam.scale;
            state.drag.node.y = state.drag.oy + dy / state.cam.scale;
            state.drag.node.fx = state.drag.node.x;
            state.drag.node.fy = state.drag.node.y;
          }
          return;
        }
        var w = screenToWorld(e.clientX, e.clientY);
        var hit = findHitNode(w.x, w.y);
        state.hoveredId = hit ? hit.id : null;
        var tip = document.getElementById('gw-tooltip');
        if (tip) {
          if (hit) {
            var rect = canvas.getBoundingClientRect();
            tip.style.display = 'block';
            tip.style.left = Math.min(e.clientX - rect.left + 12, rect.width - 170) + 'px';
            tip.style.top = Math.max(8, e.clientY - rect.top - 32) + 'px';
            tip.innerHTML = '<strong>' + escHtml(hit.label) + '</strong><div style="color:var(--gw-muted);">' + escHtml(hit.type) + ' · ' + hit.degree + ' links</div>';
          } else {
            tip.style.display = 'none';
          }
        }
      });
      canvas.addEventListener('mouseup', function(e) {
        var d = state.drag; state.drag = null;
        if (d && !d.moved) {
          var w = screenToWorld(e.clientX, e.clientY);
          var hit = findHitNode(w.x, w.y);
          state.selectedNodeId = hit ? hit.id : null;
          if (hit) state.rightOpen = true;
          renderStudio();
        }
      });
      canvas.addEventListener('dblclick', function(e) {
        var w = screenToWorld(e.clientX, e.clientY);
        var hit = findHitNode(w.x, w.y);
        if (hit) {
          state.focusNodeId = state.focusNodeId === hit.id ? null : hit.id;
          buildSimulation();
          renderStudio();
          setTimeout(fitCanvas, 40);
        }
      });
      canvas.addEventListener('wheel', function(e) {
        e.preventDefault();
        state.userMoved = true;
        var rect = canvas.getBoundingClientRect();
        var before = screenToWorld(e.clientX, e.clientY);
        var next = Math.max(0.15, Math.min(3.5, state.cam.scale * (e.deltaY < 0 ? 1.12 : 0.89)));
        state.cam.scale = next;
        state.cam.x = before.x - (e.clientX - rect.left - rect.width / 2) / next;
        state.cam.y = before.y - (e.clientY - rect.top - rect.height / 2) / next;
        var z = document.getElementById('gw-zoom-pct');
        if (z) z.textContent = Math.round(next * 100) + '%';
      }, { passive: false });
    }
  }

  function syncRoute() {
    injectStyles();
    var onKgRoute = window.location.pathname.indexOf('/dashboard/knowledge-graph') !== -1;
    if (onKgRoute) {
      document.documentElement.classList.add('gw-active');
    } else {
      document.documentElement.classList.remove('gw-active');
    }
    var shell = document.querySelector('.kgStudioShell');
    if (onKgRoute && shell) {
      if (!document.getElementById(STUDIO_ID)) {
        var host = document.createElement('div');
        host.id = STUDIO_ID;
        shell.appendChild(host);
        state.active = true;
        renderStudio();
        void refreshGraphs();
      } else if (!state.active) {
        state.active = true;
        renderStudio();
      }
    } else {
      state.active = false;
      if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = 0; }
      var existing = document.getElementById(STUDIO_ID);
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    }
  }

  var origPush = history.pushState;
  history.pushState = function() {
    var ret = origPush.apply(this, arguments);
    setTimeout(syncRoute, 20);
    return ret;
  };
  var origReplace = history.replaceState;
  history.replaceState = function() {
    var ret = origReplace.apply(this, arguments);
    setTimeout(syncRoute, 20);
    return ret;
  };
  window.addEventListener('popstate', function(){ setTimeout(syncRoute, 20); });

  var obs = new MutationObserver(function(){ syncRoute(); });
  if (document.body) obs.observe(document.body, { childList: true, subtree: true });
  else document.addEventListener('DOMContentLoaded', function(){ obs.observe(document.body, { childList: true, subtree: true }); syncRoute(); });
  syncRoute();
})();
`;
