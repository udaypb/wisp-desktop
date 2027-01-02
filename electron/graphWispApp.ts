import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow } from 'electron'
import { store } from './store.js'
import {
  applyCurationOverlay,
  buildKnowledgeGraph,
  enrichGraphWithAi,
  exportGraphMarkdownMOC,
  exportGraphMermaid,
  GraphWispStorage,
  queryKnowledgeGraph,
  scanLocalPaths,
  type GraphCurationOverlay,
  type GraphIndexItem,
  type GraphQueryRequest,
  type GraphQueryResult,
  type KnowledgeGraph,
} from './graphWispEngine.js'
import {
  appendWikiLog,
  browseGraphWikiIndex,
  compileKarpathyWiki,
  grepWikiPages,
  listWikiPages,
  probeGraphBloom,
  readGraphChunk,
  readWikiPage,
  resolveWikiDir,
  type WikiCompileResult,
  type WikiGrepMatch,
  type WikiPageMeta,
} from './graphWispWiki.js'
import {
  runLocalGraphRagLoop,
  type LocalHarnessOptions,
  type LocalHarnessResult,
} from './graphWispHarness.js'
import type { BloomProbeResult } from './graphWispBloom.js'
import {
  getInsyncBackendStatus,
  getPersistedDemoSessionToken,
  savePersistedDemoSessionToken,
  startInsyncBackend,
} from './insyncBackend.js'
import { registerHostedApp, updateHostedAppStatus } from './wispMesh.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const isDev = !app.isPackaged

let graphWispWindow: BrowserWindow | null = null
let statusListener: ((status: GraphWispStatus) => void) | null = null
const activeWatchers = new Map<string, { watcher: fs.FSWatcher; timer: NodeJS.Timeout | null }>()

export type GraphWispStatus = {
  running: boolean
  dataDir: string
  graphCount: number
  watchedGraphIds: string[]
}

export function getGraphWispDataDir(): string {
  const configured = store.get('graphWispDataDir')?.trim()
  const dir = configured || path.join(app.getPath('userData'), 'graph-wisp')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function getInsyncGraphsDir(): string | undefined {
  const configured = store.get('insyncDataDir')?.trim()
  const insyncDir = configured || path.join(app.getPath('userData'), 'insync-data')
  const kgDir = path.join(insyncDir, 'knowledge-graphs')
  return fs.existsSync(kgDir) ? kgDir : undefined
}

export function getGraphWispStorage(): GraphWispStorage {
  return new GraphWispStorage(getGraphWispDataDir())
}

export function getGraphWispStatus(): GraphWispStatus {
  const storage = getGraphWispStorage()
  const list = storage.listIndex(getInsyncGraphsDir())
  return {
    running: Boolean(graphWispWindow && !graphWispWindow.isDestroyed()),
    dataDir: storage.baseDir,
    graphCount: list.length,
    watchedGraphIds: Array.from(activeWatchers.keys()),
  }
}

export function setGraphWispStatusListener(listener: (status: GraphWispStatus) => void) {
  statusListener = listener
}

function emitStatus() {
  statusListener?.(getGraphWispStatus())
}

export function listAllGraphs(): GraphIndexItem[] {
  return getGraphWispStorage().listIndex(getInsyncGraphsDir())
}

export function loadGraphById(graphId: string): {
  graph: KnowledgeGraph | null
  curation: GraphCurationOverlay | null
  wikiDir: string | null
  wikiPages: WikiPageMeta[]
} {
  const storage = getGraphWispStorage()
  const graph = storage.loadGraph(graphId, getInsyncGraphsDir())
  const curation = storage.loadCuration(graphId)
  if (!graph) {
    return { graph: null, curation, wikiDir: null, wikiPages: [] }
  }
  const wikiDir = resolveWikiDir(storage.baseDir, graphId)
  let wikiPages = listWikiPages(storage.baseDir, graphId)
  if (wikiPages.length === 0) {
    const compiled = compileKarpathyWiki(storage.baseDir, graph)
    wikiPages = compiled.pages
  }
  return { graph, curation, wikiDir, wikiPages }
}

export function getGraphWikiDir(graphId: string): string {
  const storage = getGraphWispStorage()
  const wikiDir = resolveWikiDir(storage.baseDir, graphId)
  if (!fs.existsSync(path.join(wikiDir, 'index.md'))) {
    const graph = storage.loadGraph(graphId, getInsyncGraphsDir())
    if (graph) compileKarpathyWiki(storage.baseDir, graph)
  }
  return wikiDir
}

export function listGraphWikiPages(graphId: string): { wikiDir: string; pages: WikiPageMeta[] } {
  const storage = getGraphWispStorage()
  const wikiDir = resolveWikiDir(storage.baseDir, graphId)
  let pages = listWikiPages(storage.baseDir, graphId)
  if (pages.length === 0) {
    const graph = storage.loadGraph(graphId, getInsyncGraphsDir())
    if (!graph) throw new Error(`Knowledge graph "${graphId}" not found.`)
    pages = compileKarpathyWiki(storage.baseDir, graph).pages
  }
  return { wikiDir, pages }
}

export function readGraphWikiPage(
  graphId: string,
  relPath: string,
): { relPath: string; content: string; nodeId?: string } | null {
  const storage = getGraphWispStorage()
  if (!fs.existsSync(path.join(resolveWikiDir(storage.baseDir, graphId), 'index.md'))) {
    const graph = storage.loadGraph(graphId, getInsyncGraphsDir())
    if (graph) compileKarpathyWiki(storage.baseDir, graph)
  }
  return readWikiPage(storage.baseDir, graphId, relPath)
}

export function grepGraphWiki(graphId: string, query: string, limit = 20): WikiGrepMatch[] {
  const storage = getGraphWispStorage()
  if (!fs.existsSync(path.join(resolveWikiDir(storage.baseDir, graphId), 'index.md'))) {
    const graph = storage.loadGraph(graphId, getInsyncGraphsDir())
    if (graph) compileKarpathyWiki(storage.baseDir, graph)
  }
  return grepWikiPages(storage.baseDir, graphId, query, limit)
}

export function indexPathsIntoGraph(params: {
  targets: string[]
  name?: string
  graphId?: string
  maxConceptsPerDoc?: number
  maxTotalConcepts?: number
  isRebuild?: boolean
}): { graph: KnowledgeGraph; skippedCount: number; wiki: WikiCompileResult } {
  const cleanTargets = params.targets.map((t) => path.resolve(t)).filter((t) => fs.existsSync(t))
  if (cleanTargets.length === 0) {
    throw new Error('No existing folders or files were provided to index.')
  }

  const scanned = scanLocalPaths(cleanTargets)
  if (scanned.documents.length === 0) {
    throw new Error('No readable text, Markdown, code, or PDF files were found in the selected path.')
  }

  const defaultName =
    cleanTargets.length === 1
      ? path.basename(cleanTargets[0]!) || cleanTargets[0]!
      : `${path.basename(cleanTargets[0]!)} + ${cleanTargets.length - 1}`

  const rawGraph = buildKnowledgeGraph({
    graphId: params.graphId,
    workspaceId: 'local-graphwisp',
    name: params.name?.trim() || defaultName,
    rootPathLabel: scanned.rootPathLabel,
    sourceType: scanned.sourceType,
    sourcePaths: cleanTargets,
    documents: scanned.documents,
    maxConceptsPerDoc: params.maxConceptsPerDoc,
    maxTotalConcepts: params.maxTotalConcepts,
  })

  const storage = getGraphWispStorage()
  storage.saveGraph(rawGraph)
  const overlay = storage.loadCuration(rawGraph.graphId)
  const effective = applyCurationOverlay(rawGraph, overlay)
  const wiki = compileKarpathyWiki(storage.baseDir, effective, {
    logAction: params.isRebuild ? 'rebuild' : 'ingest',
    logDetail: `${effective.summary.documentCount} sources → ${effective.summary.nodeCount} nodes, ${effective.summary.edgeCount} edges (${effective.rootPathLabel})`,
  })
  emitStatus()
  return { graph: effective, skippedCount: scanned.skippedCount, wiki }
}

export function rebuildGraph(graphId: string): { graph: KnowledgeGraph; skippedCount: number; wiki: WikiCompileResult } {
  const storage = getGraphWispStorage()
  const existing = storage.loadRawGraph(graphId, getInsyncGraphsDir())
  if (!existing) {
    throw new Error(`Knowledge graph "${graphId}" not found.`)
  }
  const targets =
    existing.sourcePaths && existing.sourcePaths.length > 0
      ? existing.sourcePaths
      : existing.rootPathLabel && fs.existsSync(existing.rootPathLabel)
        ? [existing.rootPathLabel]
        : []

  if (targets.length === 0) {
    throw new Error('This graph has no local source folder/files on disk to rebuild from.')
  }

  return indexPathsIntoGraph({
    targets,
    name: existing.name,
    graphId: existing.graphId,
    isRebuild: true,
  })
}

export function queryGraphById(graphId: string, req: GraphQueryRequest): GraphQueryResult & { wikiMatches?: WikiGrepMatch[] } {
  const storage = getGraphWispStorage()
  const graph = storage.loadGraph(graphId, getInsyncGraphsDir())
  if (!graph) {
    throw new Error(`Knowledge graph "${graphId}" not found.`)
  }
  const base = queryKnowledgeGraph(graph, req)
  if (req.query?.trim()) {
    const wikiMatches = grepGraphWiki(graphId, req.query, 8)
    if (base.mode === 'context_pack' && wikiMatches.length > 0) {
      const wikiSection = [
        '',
        '## Karpathy Markdown Wiki Pages',
        ...wikiMatches.map((m) => `- **[[${m.relPath.replace(/\.md$/, '')}|${m.title}]]** (\`${m.relPath}:${m.lineStart}\`): ${m.excerpt}`),
      ].join('\n')
      const charBudget = Math.max(300, Math.min(12000, Math.floor(req.tokenBudget ?? 2400))) * 4
      const combined = ((base.contextPack ?? '') + wikiSection).slice(0, charBudget)
      return {
        ...base,
        contextPack: combined,
        estimatedTokens: Math.ceil(combined.length / 4),
        wikiMatches,
      }
    }
    return { ...base, wikiMatches }
  }
  return base
}

export async function enrichGraphById(
  graphId: string,
  options?: { apiKey?: string; baseUrl?: string; model?: string },
): Promise<{ graph: KnowledgeGraph; addedEdges: number; rejectedEdges: number; error?: string }> {
  const storage = getGraphWispStorage()
  const raw = storage.loadRawGraph(graphId, getInsyncGraphsDir())
  if (!raw) {
    throw new Error(`Knowledge graph "${graphId}" not found.`)
  }
  const res = await enrichGraphWithAi(raw, {
    apiKey: options?.apiKey ?? store.get('apiKey'),
    baseUrl: options?.baseUrl ?? store.get('orchestratorBaseUrl'),
    model: options?.model ?? store.get('orchestratorModel'),
  })
  if (!res.error && res.addedEdges > 0) {
    storage.saveGraph(res.graph)
    emitStatus()
  }
  const effective = applyCurationOverlay(res.graph, storage.loadCuration(graphId))
  if (!res.error && res.addedEdges > 0) {
    compileKarpathyWiki(storage.baseDir, effective, {
      logAction: 'enrich',
      logDetail: `Added ${res.addedEdges} quote-verified semantic edge(s) (${res.rejectedEdges} unverified rejected)`,
    })
  }
  return { ...res, graph: effective }
}

export type CurationAction =
  | { type: 'hide-node'; nodeId: string }
  | { type: 'unhide-node'; nodeId: string }
  | { type: 'toggle-pin'; nodeId: string }
  | { type: 'merge-nodes'; fromNodeId: string; toNodeId: string }
  | { type: 'add-note'; label: string; linkToNodeId?: string }
  | { type: 'add-edge'; source: string; target: string; label?: string }
  | { type: 'reset' }

export function applyCurationAction(graphId: string, action: CurationAction): { graph: KnowledgeGraph; curation: GraphCurationOverlay } {
  const storage = getGraphWispStorage()
  const raw = storage.loadRawGraph(graphId, getInsyncGraphsDir())
  if (!raw) {
    throw new Error(`Knowledge graph "${graphId}" not found.`)
  }

  let overlay: GraphCurationOverlay = storage.loadCuration(graphId) ?? {
    graphId,
    updatedAt: new Date().toISOString(),
    hiddenNodeIds: [],
    pinnedNodeIds: [],
    nodePositions: {},
    mergedAliases: [],
    customNodes: [],
    customEdges: [],
  }

  if (action.type === 'reset') {
    overlay = {
      graphId,
      updatedAt: new Date().toISOString(),
      hiddenNodeIds: [],
      pinnedNodeIds: [],
      nodePositions: {},
      mergedAliases: [],
      customNodes: [],
      customEdges: [],
    }
  } else if (action.type === 'hide-node') {
    if (!overlay.hiddenNodeIds.includes(action.nodeId)) {
      overlay.hiddenNodeIds.push(action.nodeId)
    }
  } else if (action.type === 'unhide-node') {
    overlay.hiddenNodeIds = overlay.hiddenNodeIds.filter((id) => id !== action.nodeId)
  } else if (action.type === 'toggle-pin') {
    if (overlay.pinnedNodeIds.includes(action.nodeId)) {
      overlay.pinnedNodeIds = overlay.pinnedNodeIds.filter((id) => id !== action.nodeId)
    } else {
      overlay.pinnedNodeIds.push(action.nodeId)
    }
  } else if (action.type === 'merge-nodes') {
    if (action.fromNodeId !== action.toNodeId) {
      overlay.mergedAliases = overlay.mergedAliases.filter((m) => m.fromNodeId !== action.fromNodeId)
      overlay.mergedAliases.push({
        fromNodeId: action.fromNodeId,
        toNodeId: action.toNodeId,
        createdAt: new Date().toISOString(),
      })
    }
  } else if (action.type === 'add-note') {
    const clean = action.label.trim()
    if (clean) {
      const noteId = `note:${Date.now().toString(36)}`
      overlay.customNodes.push({
        id: noteId,
        label: clean.slice(0, 80),
        canonicalKey: clean.toLowerCase().slice(0, 64),
        type: 'annotation',
        weight: 0.75,
        degree: 0,
        evidence: [
          {
            documentId: 'user-note',
            documentPath: 'User Annotation',
            documentTitle: 'User Annotation',
            excerpt: clean,
            lineStart: 1,
            provenance: 'user',
            confidence: 1,
          },
        ],
      })
      if (action.linkToNodeId) {
        overlay.customEdges.push({
          id: `edge:RELATES_TO:${noteId}->${action.linkToNodeId}`,
          source: noteId,
          target: action.linkToNodeId,
          type: 'RELATES_TO',
          weight: 0.9,
          label: 'note',
          provenance: 'user',
          confidence: 1,
          evidence: [],
        })
      }
    }
  } else if (action.type === 'add-edge') {
    if (action.source && action.target && action.source !== action.target) {
      overlay.customEdges.push({
        id: `edge:RELATES_TO:${action.source}->${action.target}`,
        source: action.source,
        target: action.target,
        type: 'RELATES_TO',
        weight: 0.85,
        label: action.label?.trim() || 'relates to',
        provenance: 'user',
        confidence: 1,
        evidence: [],
      })
    }
  }

  overlay.updatedAt = new Date().toISOString()
  storage.saveCuration(overlay)
  const effective = applyCurationOverlay(raw, overlay)
  compileKarpathyWiki(storage.baseDir, effective, {
    logAction: 'curate',
    logDetail: `Applied curation action: ${action.type}`,
  })
  return { graph: effective, curation: overlay }
}

export async function syncGraphToInsync(
  graphId: string,
  options?: { includeWikiDocs?: boolean },
): Promise<{
  ok: boolean
  workspaceId?: string
  graphId: string
  importedDocs?: number
  error?: string
}> {
  const storage = getGraphWispStorage()
  const graph = storage.loadGraph(graphId, getInsyncGraphsDir())
  if (!graph) {
    return { ok: false, graphId, error: `Knowledge graph "${graphId}" not found.` }
  }

  let backend = getInsyncBackendStatus()
  if (!backend.api.running) {
    backend = await startInsyncBackend()
  }
  if (!backend.api.running) {
    return {
      ok: false,
      graphId,
      error: backend.api.error || 'InSync Docs local API (port 4000) is not running.',
    }
  }

  let token = getPersistedDemoSessionToken()
  if (token) {
    const verifyRes = await fetch(`${backend.apiUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    }).catch(() => null)
    if (!verifyRes || !verifyRes.ok) token = null
  }
  if (!token) {
    const mintRes = await fetch(`${backend.apiUrl}/api/auth/demo-session`, {
      method: 'POST',
      signal: AbortSignal.timeout(5000),
    })
    if (!mintRes.ok) {
      return { ok: false, graphId, error: `Failed to authenticate with InSync local API (${mintRes.status}).` }
    }
    const mintData = (await mintRes.json()) as { token?: string }
    if (!mintData.token) {
      return { ok: false, graphId, error: 'InSync demo session token missing.' }
    }
    token = mintData.token
    savePersistedDemoSessionToken(token)
  }

  const wsRes = await fetch(`${backend.apiUrl}/api/workspaces`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5000),
  })
  if (!wsRes.ok) {
    return { ok: false, graphId, error: `Unable to list InSync workspaces (${wsRes.status}).` }
  }
  const wsJson = (await wsRes.json()) as { workspaces?: Array<{ workspaceId?: string; isPersonal?: boolean }> }
  const targetWs = wsJson.workspaces?.find((w) => w.isPersonal) ?? wsJson.workspaces?.[0]
  if (!targetWs?.workspaceId) {
    return { ok: false, graphId, error: 'No InSync workspace found.' }
  }
  const workspaceId = targetWs.workspaceId

  // 1. Push prebuilt graph JSON to InSync Knowledge Graph store (v1.0 compatible)
  const kgPayload = {
    version: '1.0',
    graphId: graph.graphId,
    workspaceId,
    folderId: null,
    name: graph.name,
    rootPathLabel: graph.rootPathLabel,
    sourceType: graph.sourceType,
    sourceDocumentIds: graph.sourceDocumentIds,
    createdAt: graph.createdAt,
    updatedAt: graph.updatedAt,
    summary: graph.summary,
    nodes: graph.nodes,
    edges: graph.edges,
    clusters: graph.clusters,
  }
  const kgRes = await fetch(`${backend.apiUrl}/api/knowledge-graphs`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(kgPayload),
    signal: AbortSignal.timeout(15000),
  })
  if (!kgRes.ok) {
    const errText = await kgRes.text()
    return { ok: false, graphId, workspaceId, error: `Failed to push graph to InSync (${kgRes.status}): ${errText}` }
  }

  // 2. Optionally bulk-import Karpathy Markdown wiki pages into an InSync Docs folder
  let importedDocs = 0
  if (options?.includeWikiDocs !== false) {
    const { wikiDir, pages } = listGraphWikiPages(graphId)
    const selectedPages = pages.slice(0, 200)
    if (selectedPages.length > 0) {
      const documents = selectedPages.map((p) => ({
        path: p.relPath,
        title: p.title,
        content: fs.readFileSync(path.join(wikiDir, p.relPath), 'utf-8'),
      }))
      const importRes = await fetch(`${backend.apiUrl}/api/workspaces/${encodeURIComponent(workspaceId)}/bulk-import`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rootName: `GraphWisp Wiki — ${graph.name}`,
          documents,
          buildKnowledgeGraph: false,
          background: false,
        }),
        signal: AbortSignal.timeout(30000),
      })
      if (importRes.ok) {
        importedDocs = documents.length
      }
    }
  }

  appendWikiLog(storage.baseDir, graphId, 'sync-insync', graph.name, [
    `Synced graph to InSync workspace "${workspaceId}"${importedDocs > 0 ? ` + imported ${importedDocs} Karpathy Markdown wiki pages` : ''}`,
  ])

  return { ok: true, workspaceId, graphId, importedDocs }
}

export function deleteGraphById(graphId: string): boolean {
  stopWatchingGraph(graphId)
  const storage = getGraphWispStorage()
  const wikiDir = resolveWikiDir(storage.baseDir, graphId)
  if (fs.existsSync(wikiDir)) {
    fs.rmSync(wikiDir, { recursive: true, force: true })
  }
  const ok = storage.deleteGraph(graphId)
  emitStatus()
  return ok
}

export function exportGraphById(
  graphId: string,
  format: 'json' | 'markdown' | 'mermaid',
  focusNodeId?: string,
): { content: string; filename: string } {
  const { graph } = loadGraphById(graphId)
  if (!graph) {
    throw new Error(`Knowledge graph "${graphId}" not found.`)
  }
  const slug = graph.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || graph.graphId
  if (format === 'markdown') {
    return { content: exportGraphMarkdownMOC(graph, focusNodeId), filename: `${slug}-knowledge-map.md` }
  }
  if (format === 'mermaid') {
    return { content: exportGraphMermaid(graph, focusNodeId), filename: `${slug}-graph.mmd` }
  }
  return { content: JSON.stringify(graph, null, 2), filename: `${slug}.json` }
}

export function stopWatchingGraph(graphId: string): void {
  const entry = activeWatchers.get(graphId)
  if (!entry) return
  if (entry.timer) clearTimeout(entry.timer)
  try {
    entry.watcher.close()
  } catch {
    // ignore
  }
  activeWatchers.delete(graphId)
  emitStatus()
}

export function toggleWatchGraph(graphId: string, enabled: boolean): GraphWispStatus {
  if (!enabled) {
    stopWatchingGraph(graphId)
    return getGraphWispStatus()
  }

  if (activeWatchers.has(graphId)) {
    return getGraphWispStatus()
  }

  const storage = getGraphWispStorage()
  const raw = storage.loadRawGraph(graphId, getInsyncGraphsDir())
  const watchTarget = raw?.sourcePaths?.find((p) => fs.existsSync(p) && fs.statSync(p).isDirectory())
  if (!watchTarget) {
    throw new Error('Live watching requires a local folder source.')
  }

  const entry: { watcher: fs.FSWatcher; timer: NodeJS.Timeout | null } = {
    timer: null,
    watcher: fs.watch(watchTarget, { recursive: process.platform === 'darwin' }, (_eventType, filename) => {
      if (filename && (filename.includes('node_modules') || filename.includes('.git') || filename.startsWith('.'))) {
        return
      }
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = setTimeout(() => {
        entry.timer = null
        try {
          const rebuilt = rebuildGraph(graphId)
          if (graphWispWindow && !graphWispWindow.isDestroyed()) {
            graphWispWindow.webContents.send('graphwisp:graph-updated', rebuilt.graph)
          }
        } catch {
          // ignore transient rebuild errors while editing
        }
      }, 650)
    }),
  }

  activeWatchers.set(graphId, entry)
  emitStatus()
  return getGraphWispStatus()
}

export function probeGraphBloomById(
  graphId: string,
  params: { queryTerms: string[]; matchMode?: 'any' | 'all'; categoryId?: string; limit?: number },
): BloomProbeResult {
  const storage = getGraphWispStorage()
  getGraphWikiDir(graphId)
  return probeGraphBloom(storage.baseDir, graphId, params)
}

export function readGraphChunkById(
  graphId: string,
  params: {
    chunkId?: string
    documentId?: string
    chunkIndex?: number
    compress?: boolean
    queryTerms?: string[]
    tokenBudget?: number
  },
) {
  const storage = getGraphWispStorage()
  getGraphWikiDir(graphId)
  return readGraphChunk(storage.baseDir, graphId, params)
}

export function browseGraphWikiById(
  graphId: string,
  params?: { relPath?: string; offset?: number; limit?: number; tokenBudget?: number },
) {
  const storage = getGraphWispStorage()
  getGraphWikiDir(graphId)
  return browseGraphWikiIndex(storage.baseDir, graphId, params)
}

export async function askGraphLocal4k(
  graphId: string,
  question: string,
  options?: LocalHarnessOptions,
): Promise<LocalHarnessResult> {
  const storage = getGraphWispStorage()
  const { graph } = loadGraphById(graphId)
  if (!graph) {
    throw new Error(`Knowledge graph "${graphId}" not found.`)
  }
  getGraphWikiDir(graphId)
  return runLocalGraphRagLoop({
    storageDir: storage.baseDir,
    graph,
    question,
    options: {
      baseUrl: options?.baseUrl ?? store.get('orchestratorBaseUrl'),
      model: options?.model ?? store.get('orchestratorModel'),
      apiKey: options?.apiKey ?? store.get('openaiApiKey'),
      ...options,
    },
  })
}

export function registerGraphWispInMesh(): void {
  registerHostedApp({
    id: 'graph-wisp',
    name: 'GraphWisp',
    version: '0.1.0',
    description: 'Turn any local folder, docs, PDFs, or code repo into a citation-backed knowledge graph.',
    status: 'running',
    capabilities: [
      'knowledge-graph',
      'dynamic-categories',
      'bloom-filter-probe',
      'chunk-streaming',
      '4k-local-llm-harness',
      'karpathy-markdown-wiki',
      'local-folder-index',
      'path-finding',
      'context-pack',
      'curation',
      'insync-sync',
    ],
    localTools: [
      {
        name: 'graphwisp.graphs.list',
        description: 'List all locally indexed GraphWisp knowledge graphs (and discovered InSync graphs).',
        inputSchema: { type: 'object', properties: {} },
        handler: () => ({ graphs: listAllGraphs(), dataDir: getGraphWispDataDir() }),
      },
      {
        name: 'graphwisp.graphs.build',
        description: 'Index a local folder or list of files into a citation-backed knowledge graph.',
        inputSchema: {
          type: 'object',
          properties: {
            targets: {
              type: 'array',
              items: { type: 'string' },
              description: 'Absolute local folder or file paths to index.',
            },
            name: { type: 'string', description: 'Optional display name for the graph.' },
          },
          required: ['targets'],
        },
        handler: (args) => {
          const targets = Array.isArray(args.targets) ? args.targets.map(String) : []
          const name = typeof args.name === 'string' ? args.name : undefined
          const { graph, skippedCount } = indexPathsIntoGraph({ targets, name })
          return {
            graphId: graph.graphId,
            name: graph.name,
            summary: graph.summary,
            skippedCount,
          }
        },
      },
      {
        name: 'graphwisp.query',
        description: 'Query a knowledge graph by graphId (summary, search, neighbors, path, or context_pack).',
        inputSchema: {
          type: 'object',
          properties: {
            graphId: { type: 'string', description: 'Target graphId from graphwisp.graphs.list.' },
            mode: { type: 'string', enum: ['summary', 'search', 'neighbors', 'path', 'context_pack'] },
            query: { type: 'string' },
            nodeId: { type: 'string' },
            targetNodeId: { type: 'string' },
            depth: { type: 'number' },
            limit: { type: 'number' },
            tokenBudget: { type: 'number' },
          },
          required: ['graphId'],
        },
        handler: (args) => {
          const graphId = String(args.graphId || '')
          return queryGraphById(graphId, {
            mode: args.mode as GraphQueryRequest['mode'],
            query: typeof args.query === 'string' ? args.query : undefined,
            nodeId: typeof args.nodeId === 'string' ? args.nodeId : undefined,
            targetNodeId: typeof args.targetNodeId === 'string' ? args.targetNodeId : undefined,
            depth: typeof args.depth === 'number' ? args.depth : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            tokenBudget: typeof args.tokenBudget === 'number' ? args.tokenBudget : undefined,
          })
        },
      },
      {
        name: 'graphwisp.context_pack',
        description: 'Build a token-budgeted, [file:line]-cited Markdown brief from a GraphWisp graph for a query or node.',
        inputSchema: {
          type: 'object',
          properties: {
            graphId: { type: 'string' },
            query: { type: 'string' },
            nodeId: { type: 'string' },
            depth: { type: 'number' },
            tokenBudget: { type: 'number' },
          },
          required: ['graphId'],
        },
        handler: (args) => {
          const graphId = String(args.graphId || '')
          return queryGraphById(graphId, {
            mode: 'context_pack',
            query: typeof args.query === 'string' ? args.query : undefined,
            nodeId: typeof args.nodeId === 'string' ? args.nodeId : undefined,
            depth: typeof args.depth === 'number' ? args.depth : 2,
            tokenBudget: typeof args.tokenBudget === 'number' ? args.tokenBudget : 2400,
          })
        },
      },
      {
        name: 'graphwisp.curate',
        description: 'Add a user annotation note or manual link to a GraphWisp graph.',
        inputSchema: {
          type: 'object',
          properties: {
            graphId: { type: 'string' },
            note: { type: 'string', description: 'Annotation text to add as a note node.' },
            linkToNodeId: { type: 'string', description: 'Optional existing nodeId to connect the note to.' },
          },
          required: ['graphId', 'note'],
        },
        handler: (args) => {
          const graphId = String(args.graphId || '')
          const note = String(args.note || '')
          const linkToNodeId = typeof args.linkToNodeId === 'string' ? args.linkToNodeId : undefined
          const res = applyCurationAction(graphId, { type: 'add-note', label: note, linkToNodeId })
          return { ok: true, graphId: res.graph.graphId, nodeCount: res.graph.summary.nodeCount }
        },
      },
      {
        name: 'graphwisp.wiki.list',
        description: 'List all Karpathy-style compiled Markdown wiki pages (index.md, log.md, sources/*.md, concepts/*.md, clusters/*.md) for a graph.',
        inputSchema: {
          type: 'object',
          properties: { graphId: { type: 'string' } },
          required: ['graphId'],
        },
        handler: (args) => listGraphWikiPages(String(args.graphId || '')),
      },
      {
        name: 'graphwisp.wiki.read',
        description: 'Read a Karpathy-style compiled Markdown wiki page by relative path (start with "index.md" to browse the knowledge base).',
        inputSchema: {
          type: 'object',
          properties: {
            graphId: { type: 'string' },
            relPath: { type: 'string', description: 'Wiki-relative Markdown path, e.g. "index.md", "log.md", or "concepts/...md".' },
          },
          required: ['graphId', 'relPath'],
        },
        handler: (args) => {
          const page = readGraphWikiPage(String(args.graphId || ''), String(args.relPath || 'index.md'))
          if (!page) throw new Error(`Wiki page "${String(args.relPath)}" not found.`)
          return page
        },
      },
      {
        name: 'graphwisp.wiki.grep',
        description: 'Lexical BM25/grep search across all compiled Markdown wiki pages for a graph (zero vector store).',
        inputSchema: {
          type: 'object',
          properties: {
            graphId: { type: 'string' },
            query: { type: 'string' },
            limit: { type: 'number' },
          },
          required: ['graphId', 'query'],
        },
        handler: (args) => ({
          matches: grepGraphWiki(
            String(args.graphId || ''),
            String(args.query || ''),
            typeof args.limit === 'number' ? args.limit : 15,
          ),
        }),
      },
      {
        name: 'graphwisp.sync_insync',
        description: 'Publish a GraphWisp knowledge graph and its compiled Karpathy Markdown wiki pages into the local InSync Docs workspace.',
        inputSchema: {
          type: 'object',
          properties: {
            graphId: { type: 'string' },
            includeWikiDocs: { type: 'boolean', description: 'Also import compiled Markdown wiki pages as editable InSync Docs (default true).' },
          },
          required: ['graphId'],
        },
        handler: async (args) =>
          syncGraphToInsync(String(args.graphId || ''), {
            includeWikiDocs: args.includeWikiDocs !== false,
          }),
      },
      {
        name: 'graphwisp.categories.list',
        description: 'List dynamic, domain-agnostic on-the-fly categories induced for a knowledge graph.',
        inputSchema: {
          type: 'object',
          properties: { graphId: { type: 'string' } },
          required: ['graphId'],
        },
        handler: (args) => {
          const { graph } = loadGraphById(String(args.graphId || ''))
          if (!graph) throw new Error('Knowledge graph not found.')
          return { graphId: graph.graphId, categories: graph.categories ?? [] }
        },
      },
      {
        name: 'graphwisp.bloom_probe',
        description:
          'Fast multi-tier Bloom filter tool (Category -> Shard -> Chunk) for 100k–200k doc graphs without ingesting raw files or vector stores.',
        inputSchema: {
          type: 'object',
          properties: {
            graphId: { type: 'string' },
            queryTerms: { type: 'array', items: { type: 'string' } },
            matchMode: { type: 'string', enum: ['any', 'all'] },
            categoryId: { type: 'string' },
            limit: { type: 'number' },
          },
          required: ['graphId', 'queryTerms'],
        },
        handler: (args) =>
          probeGraphBloomById(String(args.graphId || ''), {
            queryTerms: Array.isArray(args.queryTerms) ? args.queryTerms.map(String) : [],
            matchMode: args.matchMode === 'all' ? 'all' : 'any',
            categoryId: typeof args.categoryId === 'string' ? args.categoryId : undefined,
            limit: typeof args.limit === 'number' ? args.limit : 12,
          }),
      },
      {
        name: 'graphwisp.chunk_read',
        description:
          'Read a single sharded document chunk with deterministic token compression and [file:line] provenance (4K-context safe).',
        inputSchema: {
          type: 'object',
          properties: {
            graphId: { type: 'string' },
            chunkId: { type: 'string' },
            documentId: { type: 'string' },
            chunkIndex: { type: 'number' },
            queryTerms: { type: 'array', items: { type: 'string' } },
            tokenBudget: { type: 'number' },
            compress: { type: 'boolean' },
          },
          required: ['graphId'],
        },
        handler: (args) =>
          readGraphChunkById(String(args.graphId || ''), {
            chunkId: typeof args.chunkId === 'string' ? args.chunkId : undefined,
            documentId: typeof args.documentId === 'string' ? args.documentId : undefined,
            chunkIndex: typeof args.chunkIndex === 'number' ? args.chunkIndex : undefined,
            queryTerms: Array.isArray(args.queryTerms) ? args.queryTerms.map(String) : undefined,
            tokenBudget: typeof args.tokenBudget === 'number' ? args.tokenBudget : 260,
            compress: args.compress !== false,
          }),
      },
      {
        name: 'graphwisp.wiki.browse',
        description: 'Paginated reader for index.md or categories/*.md sized for 4K context windows.',
        inputSchema: {
          type: 'object',
          properties: {
            graphId: { type: 'string' },
            relPath: { type: 'string' },
            offset: { type: 'number' },
            tokenBudget: { type: 'number' },
          },
          required: ['graphId'],
        },
        handler: (args) =>
          browseGraphWikiById(String(args.graphId || ''), {
            relPath: typeof args.relPath === 'string' ? args.relPath : 'index.md',
            offset: typeof args.offset === 'number' ? args.offset : 0,
            tokenBudget: typeof args.tokenBudget === 'number' ? args.tokenBudget : 400,
          }),
      },
      {
        name: 'graphwisp.local_llm_ask',
        description:
          'Run the 4K-context-window Bloom traversal + token compression loop against a local LLM (e.g. Ollama) over any graph size.',
        inputSchema: {
          type: 'object',
          properties: {
            graphId: { type: 'string' },
            question: { type: 'string' },
            baseUrl: { type: 'string' },
            model: { type: 'string' },
            contextWindowTokens: { type: 'number' },
            categoryId: { type: 'string' },
          },
          required: ['graphId', 'question'],
        },
        handler: async (args) =>
          askGraphLocal4k(String(args.graphId || ''), String(args.question || ''), {
            baseUrl: typeof args.baseUrl === 'string' ? args.baseUrl : undefined,
            model: typeof args.model === 'string' ? args.model : undefined,
            contextWindowTokens: typeof args.contextWindowTokens === 'number' ? args.contextWindowTokens : 4096,
            categoryId: typeof args.categoryId === 'string' ? args.categoryId : undefined,
          }),
      },
    ],
  })
}

async function loadGraphWispView(win: BrowserWindow) {
  if (isDev) {
    await win.loadURL('http://127.0.0.1:5173/?view=graphwisp')
  } else {
    await win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'), { query: { view: 'graphwisp' } })
  }
}

export async function launchGraphWispWindow(onStatus?: (status: GraphWispStatus) => void): Promise<GraphWispStatus> {
  if (onStatus) setGraphWispStatusListener(onStatus)
  registerGraphWispInMesh()

  if (graphWispWindow && !graphWispWindow.isDestroyed()) {
    graphWispWindow.show()
    graphWispWindow.focus()
    const status = getGraphWispStatus()
    emitStatus()
    return status
  }

  graphWispWindow = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 940,
    minHeight: 600,
    center: true,
    show: true,
    title: 'GraphWisp — Knowledge Graph Studio',
    vibrancy: 'under-window',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 16, y: 17 } : undefined,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  graphWispWindow.on('closed', () => {
    graphWispWindow = null
    emitStatus()
  })

  await loadGraphWispView(graphWispWindow)
  updateHostedAppStatus('graph-wisp', 'running')
  const status = getGraphWispStatus()
  emitStatus()
  return status
}

export function closeGraphWispWindow(): GraphWispStatus {
  if (graphWispWindow && !graphWispWindow.isDestroyed()) {
    graphWispWindow.close()
  }
  graphWispWindow = null
  const status = getGraphWispStatus()
  emitStatus()
  return status
}

export function stopAllGraphWispWatchers(): void {
  for (const graphId of Array.from(activeWatchers.keys())) {
    stopWatchingGraph(graphId)
  }
}
