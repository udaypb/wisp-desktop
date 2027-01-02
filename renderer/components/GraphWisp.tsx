import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Layers,
  LocateFixed,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  RefreshCw,
  RotateCcw,
  Route,
  Search,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react'
import type {
  GraphCurationOverlay,
  GraphEdge,
  GraphEdgeType,
  GraphIndexItem,
  GraphNode,
  GraphNodeType,
  KnowledgeGraph,
} from '../../electron/graphWispEngine'
import type { GraphWispStatus } from '../../electron/graphWispApp'
import type { WikiGrepMatch, WikiPageMeta } from '../../electron/graphWispWiki'
import { GraphCanvas, type GraphLayoutMode } from './GraphCanvas'

const ALL_NODE_TYPES: Array<{ type: GraphNodeType; label: string; dotClass: string }> = [
  { type: 'category', label: 'Categories', dotClass: 'bg-pink-500' },
  { type: 'document', label: 'Documents', dotClass: 'bg-sky-400' },
  { type: 'concept', label: 'Concepts', dotClass: 'bg-orange-400' },
  { type: 'entity', label: 'Entities', dotClass: 'bg-amber-400' },
  { type: 'symbol', label: 'Code Symbols', dotClass: 'bg-purple-400' },
  { type: 'section', label: 'Sections', dotClass: 'bg-indigo-400' },
  { type: 'chunk', label: 'Chunks', dotClass: 'bg-teal-400' },
  { type: 'tag', label: 'Tags', dotClass: 'bg-emerald-400' },
  { type: 'folder', label: 'Folders', dotClass: 'bg-slate-400' },
  { type: 'external_ref', label: 'Links / Refs', dotClass: 'bg-slate-500' },
  { type: 'annotation', label: 'Notes', dotClass: 'bg-pink-400' },
]

const ALL_EDGE_TYPES: GraphEdgeType[] = [
  'CONTAINS',
  'NEXT_CHUNK',
  'CATEGORIZED_AS',
  'RELATED_CATEGORY',
  'MENTIONS',
  'LINKS_TO',
  'IMPORTS',
  'DEFINES',
  'CO_OCCURS_WITH',
  'SHARES_CONCEPT',
  'DEPENDS_ON',
  'CONTRADICTS',
  'RELATES_TO',
]

export function GraphWisp() {
  const [status, setStatus] = useState<GraphWispStatus | null>(null)
  const [graphIndex, setGraphIndex] = useState<GraphIndexItem[]>([])
  const [activeGraph, setActiveGraph] = useState<KnowledgeGraph | null>(null)
  const [curation, setCuration] = useState<GraphCurationOverlay | null>(null)
  const [busyMessage, setBusyMessage] = useState<string | null>(null)
  const [bannerMsg, setBannerMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null)

  const [leftOpen, setLeftOpen] = useState(true)
  const [rightOpen, setRightOpen] = useState(true)
  const [studioMode, setStudioMode] = useState<'graph' | 'wiki'>('graph')
  const [layoutMode, setLayoutMode] = useState<GraphLayoutMode>('force')
  const [wikiPages, setWikiPages] = useState<WikiPageMeta[]>([])
  const [wikiDir, setWikiDir] = useState<string | null>(null)
  const [activeWikiRelPath, setActiveWikiRelPath] = useState<string>('index.md')
  const [activeWikiContent, setActiveWikiContent] = useState<string>('')
  const [wikiGrepQuery, setWikiGrepQuery] = useState('')
  const [wikiGrepResults, setWikiGrepResults] = useState<WikiGrepMatch[]>([])
  const [visibleNodeTypes, setVisibleNodeTypes] = useState<Set<GraphNodeType>>(
    () => new Set(['category', 'document', 'concept', 'entity', 'symbol', 'section', 'tag', 'annotation', 'external_ref']),
  )
  const [visibleEdgeTypes] = useState<Set<string>>(() => new Set(ALL_EDGE_TYPES))
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null)
  const [bloomQuery, setBloomQuery] = useState('')
  const [bloomSummary, setBloomSummary] = useState<string | null>(null)
  const [localQuestion, setLocalQuestion] = useState('')
  const [localAnswerText, setLocalAnswerText] = useState<string | null>(null)
  const [localAskBusy, setLocalAskBusy] = useState(false)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [pathFinderOpen, setPathFinderOpen] = useState(false)
  const [pathFromId, setPathFromId] = useState('')
  const [pathToId, setPathToId] = useState('')
  const [highlightedPathIds, setHighlightedPathIds] = useState<string[]>([])
  const [pathSummary, setPathSummary] = useState<string | null>(null)

  const [exportOpen, setExportOpen] = useState(false)
  const [noteInput, setNoteInput] = useState('')
  const [mergeTargetId, setMergeTargetId] = useState('')
  const [contextPackText, setContextPackText] = useState<string>('')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [dragHover, setDragHover] = useState(false)

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const exportMenuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    document.title = 'GraphWisp — Knowledge Graph Studio'
  }, [])

  async function refreshAll(preferredGraphId?: string) {
    const [st, list] = await Promise.all([
      window.wisp.getGraphWispStatus(),
      window.wisp.listGraphWispGraphs(),
    ])
    setStatus(st)
    setGraphIndex(list)
    const targetId = preferredGraphId ?? activeGraph?.graphId ?? list[0]?.graphId
    if (targetId) {
      const loaded = await window.wisp.loadGraphWispGraph(targetId)
      if (loaded.graph) {
        setActiveGraph(loaded.graph)
        setCuration(loaded.curation)
        setWikiDir(loaded.wikiDir ?? null)
        setWikiPages(loaded.wikiPages ?? [])
        void openWikiPage(loaded.graph.graphId, 'index.md')
      }
    } else {
      setActiveGraph(null)
      setCuration(null)
      setWikiDir(null)
      setWikiPages([])
      setActiveWikiContent('')
    }
  }

  async function openWikiPage(graphId: string, relPath: string) {
    const page = await window.wisp.readGraphWispWikiPage(graphId, relPath)
    if (page) {
      setActiveWikiRelPath(page.relPath)
      setActiveWikiContent(page.content)
      if (page.nodeId) setSelectedNodeId(page.nodeId)
    }
  }

  async function refreshWikiList(graphId: string, relPathToOpen = activeWikiRelPath) {
    const res = await window.wisp.listGraphWispWiki(graphId)
    setWikiDir(res.wikiDir)
    setWikiPages(res.pages)
    await openWikiPage(graphId, relPathToOpen || 'index.md')
  }

  useEffect(() => {
    void refreshAll()
    const offStatus = window.wisp.on('graphwisp-status-changed', (payload) => {
      setStatus(payload as GraphWispStatus)
    })
    const offUpdated = window.wisp.on('graphwisp:graph-updated', (payload) => {
      const g = payload as KnowledgeGraph
      setActiveGraph((prev) => {
        if (prev && prev.graphId === g.graphId) {
          void refreshWikiList(g.graphId)
          return g
        }
        return prev
      })
      void window.wisp.listGraphWispGraphs().then(setGraphIndex)
    })
    return () => {
      offStatus()
      offUpdated()
    }
  }, [])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      } else if (e.key === 'Escape') {
        if (exportOpen) setExportOpen(false)
        else if (focusNodeId) setFocusNodeId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [exportOpen, focusNodeId])

  useEffect(() => {
    if (!exportOpen) return
    const onDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [exportOpen])

  // Keep context pack synced with selected node or active graph
  useEffect(() => {
    if (!activeGraph) {
      setContextPackText('')
      return
    }
    let cancelled = false
    void window.wisp
      .queryGraphWisp(activeGraph.graphId, {
        mode: 'context_pack',
        ...(selectedNodeId ? { nodeId: selectedNodeId } : { query: searchQuery || undefined }),
        depth: 2,
        tokenBudget: 2400,
      })
      .then((res) => {
        if (!cancelled) setContextPackText(res.contextPack ?? '')
      })
      .catch(() => {
        if (!cancelled) setContextPackText('')
      })
    return () => {
      cancelled = true
    }
  }, [activeGraph, selectedNodeId, searchQuery])

  const nodeMap = useMemo(() => {
    const map = new Map<string, GraphNode>()
    for (const n of activeGraph?.nodes ?? []) map.set(n.id, n)
    return map
  }, [activeGraph])

  const nodeTypeCounts = useMemo(() => {
    const counts: Partial<Record<GraphNodeType, number>> = {}
    for (const n of activeGraph?.nodes ?? []) {
      counts[n.type] = (counts[n.type] ?? 0) + 1
    }
    return counts
  }, [activeGraph])

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q || !activeGraph) return []
    return activeGraph.nodes
      .filter(
        (n) =>
          n.label.toLowerCase().includes(q) ||
          n.canonicalKey.toLowerCase().includes(q) ||
          String(n.metadata?.path ?? '').toLowerCase().includes(q),
      )
      .sort((a, b) => b.weight - a.weight || b.degree - a.degree)
      .slice(0, 12)
  }, [activeGraph, searchQuery])

  const selectedNode: GraphNode | null = selectedNodeId ? nodeMap.get(selectedNodeId) ?? null : null
  const selectedEdge: GraphEdge | null = useMemo(() => {
    if (!selectedEdgeId || !activeGraph) return null
    return activeGraph.edges.find((e) => e.id === selectedEdgeId) ?? null
  }, [activeGraph, selectedEdgeId])

  const selectedNeighbors = useMemo(() => {
    if (!selectedNode || !activeGraph) return []
    const out: Array<{ node: GraphNode; edge: GraphEdge }> = []
    for (const e of activeGraph.edges) {
      if (e.source === selectedNode.id) {
        const tgt = nodeMap.get(e.target)
        if (tgt) out.push({ node: tgt, edge: e })
      } else if (e.target === selectedNode.id) {
        const src = nodeMap.get(e.source)
        if (src) out.push({ node: src, edge: e })
      }
    }
    return out.sort((a, b) => b.edge.weight - a.edge.weight)
  }, [selectedNode, activeGraph, nodeMap])

  async function indexTargets(targets: string[]) {
    if (targets.length === 0) return
    setBusyMessage('Indexing files & extracting graph…')
    setBannerMsg(null)
    try {
      const res = await window.wisp.indexGraphWispTargets({ targets })
      setActiveGraph(res.graph)
      setSelectedNodeId(null)
      setSelectedEdgeId(null)
      setFocusNodeId(null)
      setSelectedClusterId(null)
      setHighlightedPathIds([])
      await refreshAll(res.graph.graphId)
      setBannerMsg({
        tone: 'info',
        text: `Indexed ${res.graph.summary.documentCount} files → ${res.graph.summary.nodeCount} nodes, ${res.graph.summary.edgeCount} edges in ${res.graph.buildDurationMs ?? 0}ms${res.skippedCount > 0 ? ` (${res.skippedCount} skipped)` : ''}.`,
      })
    } catch (err) {
      setBannerMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Indexing failed.' })
    } finally {
      setBusyMessage(null)
    }
  }

  async function handlePickTargets(mode: 'folder' | 'files') {
    const picked = await window.wisp.pickGraphWispTargets(mode)
    if (picked.length > 0) await indexTargets(picked)
  }

  async function handleSelectGraph(graphId: string) {
    setSelectedNodeId(null)
    setSelectedEdgeId(null)
    setFocusNodeId(null)
    setSelectedClusterId(null)
    setHighlightedPathIds([])
    const loaded = await window.wisp.loadGraphWispGraph(graphId)
    if (loaded.graph) {
      setActiveGraph(loaded.graph)
      setCuration(loaded.curation)
      setWikiDir(loaded.wikiDir ?? null)
      setWikiPages(loaded.wikiPages ?? [])
      void openWikiPage(loaded.graph.graphId, 'index.md')
    }
  }

  async function handleSyncInsync() {
    if (!activeGraph) return
    setBusyMessage('Syncing knowledge graph & Markdown wiki to InSync Docs…')
    setBannerMsg(null)
    try {
      const res = await window.wisp.syncGraphWispToInsync(activeGraph.graphId, true)
      if (res.ok) {
        setBannerMsg({
          tone: 'info',
          text: `Synced "${activeGraph.name}" to InSync workspace (${res.workspaceId})${res.importedDocs ? ` + imported ${res.importedDocs} Markdown wiki pages` : ''}.`,
        })
      } else {
        setBannerMsg({ tone: 'error', text: res.error || 'Sync to InSync failed.' })
      }
    } catch (err) {
      setBannerMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Sync to InSync failed.' })
    } finally {
      setBusyMessage(null)
    }
  }

  async function handleRebuild() {
    if (!activeGraph) return
    setBusyMessage('Rebuilding graph…')
    setBannerMsg(null)
    try {
      const res = await window.wisp.rebuildGraphWispGraph(activeGraph.graphId)
      setActiveGraph(res.graph)
      await refreshAll(res.graph.graphId)
      setBannerMsg({
        tone: 'info',
        text: `Rebuilt "${res.graph.name}" (${res.graph.summary.nodeCount} nodes · ${res.graph.buildDurationMs ?? 0}ms).`,
      })
    } catch (err) {
      setBannerMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Rebuild failed.' })
    } finally {
      setBusyMessage(null)
    }
  }

  async function handleEnrichAi() {
    if (!activeGraph) return
    setBusyMessage('Running AI semantic enrichment (quote-verified)…')
    setBannerMsg(null)
    try {
      const res = await window.wisp.enrichGraphWisp(activeGraph.graphId)
      if (res.error) {
        setBannerMsg({ tone: 'error', text: res.error })
      } else {
        setActiveGraph(res.graph)
        void refreshWikiList(res.graph.graphId)
        setBannerMsg({
          tone: 'info',
          text: `AI enrichment added ${res.addedEdges} verified semantic edge(s)${res.rejectedEdges ? ` (${res.rejectedEdges} unverified rejected)` : ''}.`,
        })
      }
    } catch (err) {
      setBannerMsg({ tone: 'error', text: err instanceof Error ? err.message : 'AI enrichment failed.' })
    } finally {
      setBusyMessage(null)
    }
  }

  async function handleFindPath() {
    if (!activeGraph || !pathFromId || !pathToId) return
    const res = await window.wisp.queryGraphWisp(activeGraph.graphId, {
      mode: 'path',
      nodeId: pathFromId,
      targetNodeId: pathToId,
    })
    const ids = res.pathNodeIds ?? []
    setHighlightedPathIds(ids)
    if (ids.length === 0) {
      setPathSummary('No connecting path found between those two nodes.')
    } else {
      const labels = ids.map((id) => nodeMap.get(id)?.label ?? id)
      setPathSummary(`${ids.length - 1} hop(s): ${labels.join(' → ')}`)
    }
  }

  async function handleCurate(action: Parameters<typeof window.wisp.curateGraphWisp>[1]) {
    if (!activeGraph) return
    const res = await window.wisp.curateGraphWisp(activeGraph.graphId, action)
    setActiveGraph(res.graph)
    setCuration(res.curation)
    void refreshWikiList(res.graph.graphId)
    if (action.type === 'hide-node' && selectedNodeId === action.nodeId) {
      setSelectedNodeId(null)
    }
  }

  async function handleSendToWisp(target?: 'browser' | 'codex') {
    if (!contextPackText.trim()) return
    const res = await window.wisp.sendGraphWispToAi(contextPackText, target)
    if (res.ok) {
      setBannerMsg({ tone: 'info', text: `Sent citation-backed context pack to ${target === 'codex' ? 'Codex' : 'Wisp OmniGlass'}.` })
    } else {
      setBannerMsg({ tone: 'error', text: res.error || 'Could not send to Wisp.' })
    }
  }

  async function handleExport(format: 'json' | 'markdown' | 'mermaid') {
    if (!activeGraph) return
    setExportOpen(false)
    const res = await window.wisp.exportGraphWisp(activeGraph.graphId, format, focusNodeId ?? selectedNodeId ?? undefined)
    if (res.saved) {
      setBannerMsg({ tone: 'info', text: `Exported ${format.toUpperCase()} to ${res.filePath}` })
    }
  }

  async function handleToggleWatch() {
    if (!activeGraph) return
    const watched = Boolean(status?.watchedGraphIds.includes(activeGraph.graphId))
    try {
      const next = await window.wisp.toggleGraphWispWatch(activeGraph.graphId, !watched)
      setStatus(next)
    } catch (err) {
      setBannerMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Unable to toggle watch.' })
    }
  }

  function copyText(key: string, text: string) {
    void navigator.clipboard.writeText(text)
    setCopiedKey(key)
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500)
  }

  const isWatched = Boolean(activeGraph && status?.watchedGraphIds.includes(activeGraph.graphId))

  return (
    <div
      className="wisp-window flex h-full w-full flex-col select-none"
      onDragOver={(e) => {
        e.preventDefault()
        setDragHover(true)
      }}
      onDragLeave={() => setDragHover(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragHover(false)
        const files = Array.from(e.dataTransfer.files)
          .map((f) => (f as File & { path?: string }).path)
          .filter((p): p is string => Boolean(p))
        if (files.length > 0) void indexTargets(files)
      }}
    >
      {/* Top Titlebar */}
      <header className="drag-region wisp-glass-chrome flex h-12 shrink-0 items-center justify-between gap-2 border-b pl-20 pr-3">
        <div className="no-drag flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setLeftOpen((v) => !v)}
            title={leftOpen ? 'Hide sources & filters' : 'Show sources & filters'}
            aria-label="Toggle left sidebar"
            className="wisp-btn-subtle grid h-7 w-7 shrink-0 place-items-center rounded-md"
          >
            {leftOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
          </button>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold tracking-tight">
            <Network size={15} className="text-orange-600 dark:text-orange-400" />
            <span className="text-orange-700 dark:text-orange-300">Graph</span>
            <span className="text-wisp-text">Wisp</span>
          </span>

          <select
            value={activeGraph?.graphId ?? ''}
            onChange={(e) => void handleSelectGraph(e.target.value)}
            aria-label="Select knowledge graph"
            title="Switch active knowledge graph"
            className="wisp-input h-7 max-w-[180px] truncate rounded-md px-2 text-xs"
          >
            {graphIndex.length === 0 ? <option value="">No graphs yet</option> : null}
            {graphIndex.map((g) => (
              <option key={g.graphId} value={g.graphId}>
                {g.name} ({g.summary.nodeCount})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void handlePickTargets('folder')}
            title="Index any local folder into a knowledge graph"
            className="wisp-btn-primary wisp-pressable inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2.5 text-xs font-medium"
          >
            <FolderPlus size={13} />
            Folder
          </button>
          <button
            type="button"
            onClick={() => void handlePickTargets('files')}
            title="Index selected files or PDFs into a knowledge graph"
            className="wisp-btn-subtle inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-wisp-border bg-wisp-surface px-2.5 text-xs font-medium text-wisp-text"
          >
            <FilePlus2 size={13} />
            Files
          </button>
        </div>

        <div className="no-drag flex shrink-0 items-center gap-1.5">
          {activeGraph ? (
            <>
              <div
                role="group"
                aria-label="Studio mode"
                className="flex rounded-md border border-wisp-border bg-wisp-surface p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setStudioMode('graph')}
                  aria-pressed={studioMode === 'graph'}
                  className={`inline-flex h-6 items-center gap-1 rounded px-2 text-xs font-medium ${
                    studioMode === 'graph' ? 'bg-wisp-accent-solid text-white' : 'text-wisp-text-secondary hover:text-wisp-text'
                  }`}
                >
                  <Network size={12} />
                  Graph
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStudioMode('wiki')
                    if (selectedNodeId) {
                      const matched = wikiPages.find((p) => p.nodeId === selectedNodeId)
                      if (matched) void openWikiPage(activeGraph.graphId, matched.relPath)
                    }
                  }}
                  aria-pressed={studioMode === 'wiki'}
                  className={`inline-flex h-6 items-center gap-1 rounded px-2 text-xs font-medium ${
                    studioMode === 'wiki' ? 'bg-wisp-accent-solid text-white' : 'text-wisp-text-secondary hover:text-wisp-text'
                  }`}
                >
                  <BookOpen size={12} />
                  Wiki
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleSyncInsync()}
                disabled={Boolean(busyMessage)}
                title="Publish graph and Karpathy Markdown wiki pages into InSync Docs"
                className="wisp-btn-subtle inline-flex h-7 items-center gap-1 rounded-md border border-wisp-border bg-wisp-surface px-2.5 text-xs font-medium text-teal-800 dark:text-teal-300"
              >
                <UploadCloud size={13} />
                Sync InSync
              </button>

              <button
                type="button"
                onClick={() => void handleSendToWisp('browser')}
                disabled={!contextPackText}
                title="Send citation-backed context pack to Wisp OmniGlass active AI tab"
                className="wisp-btn-primary inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium"
              >
                <Send size={12} />
                Send to Wisp
              </button>
            </>
          ) : null}

          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            title={rightOpen ? 'Hide inspector' : 'Show inspector'}
            aria-label="Toggle right inspector"
            className="wisp-btn-subtle grid h-7 w-7 place-items-center rounded-md"
          >
            {rightOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
          </button>
        </div>
      </header>

      {/* Studio Sub-Toolbar (Search, Layout, Path, Watch, Rebuild, AI, Export) */}
      {activeGraph ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-wisp-border bg-wisp-chrome px-3 py-1.5">
          <div className="relative min-w-[200px] max-w-[320px] flex-1">
            <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-wisp-text-muted" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search nodes… (⌘K)"
              aria-label="Search graph nodes"
              className="wisp-input h-7 w-full rounded-md pl-7 pr-6 text-xs"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear node search"
                className="wisp-btn-subtle absolute right-1 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded"
              >
                <X size={11} />
              </button>
            ) : null}

            {searchResults.length > 0 ? (
              <div className="wisp-glass-popover absolute left-0 right-0 top-8 z-40 max-h-72 overflow-y-auto rounded-lg p-1">
                {searchResults.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      setSelectedNodeId(n.id)
                      setSelectedEdgeId(null)
                      setRightOpen(true)
                      setSearchQuery('')
                    }}
                    className="wisp-btn-subtle flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs"
                  >
                    <span className="truncate font-medium text-wisp-text">{n.label}</span>
                    <span className="shrink-0 font-mono text-[10px] text-wisp-text-muted">{n.type}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={layoutMode}
              onChange={(e) => setLayoutMode(e.target.value as GraphLayoutMode)}
              aria-label="Graph layout"
              title="Switch graph layout"
              className="wisp-input h-7 rounded-md px-2 text-xs"
            >
              <option value="force">Force</option>
              <option value="hierarchy">Hierarchy</option>
              <option value="radial">Radial</option>
            </select>

            <button
              type="button"
              onClick={() => {
                setPathFinderOpen((v) => !v)
                if (!pathFromId && selectedNodeId) setPathFromId(selectedNodeId)
              }}
              title="Find shortest path between two nodes"
              className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-medium ${
                pathFinderOpen
                  ? 'border-orange-500/50 bg-orange-500/15 text-orange-800 dark:text-orange-200'
                  : 'wisp-btn-subtle border-wisp-border bg-wisp-surface text-wisp-text-secondary'
              }`}
            >
              <Route size={13} />
              Path
            </button>

            <button
              type="button"
              onClick={() => void handleToggleWatch()}
              title={isWatched ? 'Stop watching local folder' : 'Auto-update graph when files change'}
              className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-medium ${
                isWatched
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                  : 'wisp-btn-subtle border-wisp-border bg-wisp-surface text-wisp-text-secondary'
              }`}
            >
              {isWatched ? <Eye size={13} /> : <EyeOff size={13} />}
              Watch
            </button>

            <button
              type="button"
              onClick={() => void handleRebuild()}
              disabled={Boolean(busyMessage)}
              title="Re-scan folder and rebuild graph"
              aria-label="Rebuild graph"
              className="wisp-btn-subtle inline-flex h-7 items-center gap-1 rounded-md border border-wisp-border bg-wisp-surface px-2 text-xs text-wisp-text-secondary"
            >
              <RefreshCw size={13} className={busyMessage ? 'animate-spin' : ''} />
              Rebuild
            </button>

            <button
              type="button"
              onClick={() => void handleEnrichAi()}
              disabled={Boolean(busyMessage)}
              title="Run optional AI semantic relation extraction (quote-verified)"
              className="wisp-btn-subtle inline-flex h-7 items-center gap-1 rounded-md border border-wisp-border bg-wisp-surface px-2.5 text-xs font-medium text-wisp-text-secondary"
            >
              <Sparkles size={13} className="text-amber-600 dark:text-amber-400" />
              AI Enrich
            </button>

            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                onClick={() => setExportOpen((v) => !v)}
                title="Export graph"
                aria-label="Export graph"
                className="wisp-btn-subtle inline-flex h-7 items-center gap-1 rounded-md border border-wisp-border bg-wisp-surface px-2 text-xs text-wisp-text-secondary"
              >
                <Download size={13} />
                Export
              </button>
              {exportOpen ? (
                <div role="menu" aria-label="Export graph" className="wisp-glass-popover absolute right-0 top-8 z-40 w-44 rounded-lg p-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExport('markdown')}
                    className="wisp-btn-subtle flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-wisp-text"
                  >
                    Markdown Knowledge Map
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExport('mermaid')}
                    className="wisp-btn-subtle flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-wisp-text"
                  >
                    Mermaid Diagram
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExport('json')}
                    className="wisp-btn-subtle flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-wisp-text"
                  >
                    Graph JSON (v1.0)
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Banner / Busy Strip */}
      {busyMessage || bannerMsg ? (
        <div
          className={`flex items-center justify-between gap-3 border-b px-4 py-1.5 text-xs ${
            bannerMsg?.tone === 'error'
              ? 'border-rose-500/30 bg-rose-500/15 text-rose-800 dark:text-rose-200'
              : 'border-wisp-border bg-wisp-surface text-wisp-text-secondary'
          }`}
        >
          <span className="truncate">{busyMessage ?? bannerMsg?.text}</span>
          {!busyMessage && bannerMsg ? (
            <button
              type="button"
              onClick={() => setBannerMsg(null)}
              aria-label="Dismiss notification"
              className="wisp-btn-subtle grid h-5 w-5 shrink-0 place-items-center rounded"
            >
              <X size={12} />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Path Finder Strip */}
      {pathFinderOpen && activeGraph ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-wisp-border bg-wisp-chrome px-4 py-2 text-xs">
          <span className="font-mono text-[11px] font-semibold text-orange-700 dark:text-orange-300">PATH FINDER</span>
          <select
            value={pathFromId}
            onChange={(e) => setPathFromId(e.target.value)}
            aria-label="Path start node"
            className="wisp-input h-7 max-w-[200px] truncate rounded-md pl-2 pr-6 text-xs"
          >
            <option value="">From node…</option>
            {activeGraph.nodes.slice(0, 200).map((n) => (
              <option key={n.id} value={n.id}>
                {n.label} ({n.type})
              </option>
            ))}
          </select>
          <span className="text-wisp-text-muted">→</span>
          <select
            value={pathToId}
            onChange={(e) => setPathToId(e.target.value)}
            aria-label="Path target node"
            className="wisp-input h-7 max-w-[200px] truncate rounded-md pl-2 pr-6 text-xs"
          >
            <option value="">To node…</option>
            {activeGraph.nodes.slice(0, 200).map((n) => (
              <option key={n.id} value={n.id}>
                {n.label} ({n.type})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleFindPath()}
            disabled={!pathFromId || !pathToId}
            className="wisp-btn-primary h-7 rounded-md px-3 text-xs font-medium"
          >
            Trace Path
          </button>
          {highlightedPathIds.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setHighlightedPathIds([])
                setPathSummary(null)
              }}
              className="wisp-btn-subtle h-7 rounded-md border border-wisp-border px-2 text-xs"
            >
              Clear
            </button>
          ) : null}
          {pathSummary ? <span className="ml-2 truncate font-mono text-[11px] text-wisp-text">{pathSummary}</span> : null}
        </div>
      ) : null}

      {/* Main 3-Pane Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left Sidebar */}
        {leftOpen ? (
          <aside className="flex w-64 shrink-0 flex-col overflow-y-auto border-r border-wisp-border bg-wisp-chrome p-3">
            <div className="mb-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">GRAPHS</span>
                {status?.dataDir ? (
                  <button
                    type="button"
                    onClick={() => void window.wisp.openPath(status.dataDir)}
                    title={`Open GraphWisp storage: ${status.dataDir}`}
                    className="wisp-btn-subtle inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] text-wisp-text-secondary"
                  >
                    <FolderOpen size={11} />
                    Store
                  </button>
                ) : null}
              </div>
              {graphIndex.length === 0 ? (
                <p className="rounded-lg border border-dashed border-wisp-border p-2.5 text-[11px] text-wisp-text-muted">
                  Index any folder or file to create your first local graph.
                </p>
              ) : (
                <div className="space-y-1">
                  {graphIndex.map((item) => {
                    const isActive = activeGraph?.graphId === item.graphId
                    return (
                      <div
                        key={item.graphId}
                        className={`group flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs ${
                          isActive
                            ? 'border-orange-500/45 bg-orange-500/12 text-wisp-text'
                            : 'border-transparent hover:border-wisp-border hover:bg-wisp-hover text-wisp-text-secondary'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => void handleSelectGraph(item.graphId)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate font-medium text-wisp-text">{item.name}</div>
                          <div className="truncate font-mono text-[10px] text-wisp-text-muted">
                            {item.summary.documentCount} docs · {item.summary.nodeCount} nodes
                            {item.origin === 'insync-docs' ? ' · InSync' : ''}
                          </div>
                        </button>
                        {item.origin !== 'insync-docs' ? (
                          <button
                            type="button"
                            onClick={() => {
                              void window.wisp.deleteGraphWisp(item.graphId).then(() => refreshAll())
                            }}
                            title="Delete graph"
                            aria-label={`Delete ${item.name}`}
                            className="wisp-btn-subtle grid h-6 w-6 shrink-0 place-items-center rounded text-rose-700 opacity-0 group-hover:opacity-100 dark:text-rose-300"
                          >
                            <Trash2 size={12} />
                          </button>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {activeGraph && studioMode === 'wiki' ? (
              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">
                      WIKI GREP (NO VECTORS)
                    </span>
                    {wikiDir ? (
                      <button
                        type="button"
                        onClick={() => void window.wisp.openGraphWispWikiDir(activeGraph.graphId)}
                        title={`Open Markdown wiki folder: ${wikiDir}`}
                        className="wisp-btn-subtle inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] text-orange-700 dark:text-orange-300"
                      >
                        <FolderOpen size={11} />
                        Vault
                      </button>
                    ) : null}
                  </div>
                  <input
                    type="text"
                    value={wikiGrepQuery}
                    onChange={(e) => {
                      const val = e.target.value
                      setWikiGrepQuery(val)
                      if (!val.trim()) {
                        setWikiGrepResults([])
                      } else {
                        void window.wisp.grepGraphWispWiki(activeGraph.graphId, val).then(setWikiGrepResults)
                      }
                    }}
                    placeholder="Grep Markdown wiki…"
                    aria-label="Grep Markdown wiki"
                    className="wisp-input h-7 w-full rounded-md px-2 text-xs"
                  />
                </div>

                {wikiGrepQuery.trim() ? (
                  <div className="space-y-1">
                    <div className="font-mono text-[10px] text-wisp-text-muted">
                      {wikiGrepResults.length} match(es)
                    </div>
                    {wikiGrepResults.map((m) => (
                      <button
                        key={`${m.relPath}-${m.lineStart}`}
                        type="button"
                        onClick={() => void openWikiPage(activeGraph.graphId, m.relPath)}
                        className="wisp-glass-card w-full rounded-md p-2 text-left text-xs hover:border-wisp-border-strong"
                      >
                        <div className="truncate font-medium text-wisp-text">{m.title}</div>
                        <div className="truncate font-mono text-[10px] text-wisp-text-muted">
                          {m.relPath}:{m.lineStart}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-[10px] text-wisp-text-secondary">{m.excerpt}</div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-1">
                    {wikiPages.map((p) => {
                      const isSel = activeWikiRelPath === p.relPath
                      return (
                        <button
                          key={p.relPath}
                          type="button"
                          onClick={() => void openWikiPage(activeGraph.graphId, p.relPath)}
                          className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs ${
                            isSel
                              ? 'bg-orange-500/15 font-medium text-orange-800 dark:text-orange-200'
                              : 'text-wisp-text-secondary hover:bg-wisp-hover'
                          }`}
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5">
                            <FileText size={11} className="shrink-0 opacity-75" />
                            <span className="truncate">{p.relPath === 'index.md' || p.relPath === 'log.md' ? p.relPath : p.title}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[9px] uppercase text-wisp-text-muted">{p.kind}</span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            ) : activeGraph ? (
              <>
                <div className="mb-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">
                      NODE LENSES
                    </span>
                    <Layers size={12} className="text-wisp-text-muted" />
                  </div>
                  <div className="space-y-1">
                    {ALL_NODE_TYPES.map((nt) => {
                      const count = nodeTypeCounts[nt.type] ?? 0
                      if (count === 0 && nt.type !== 'document' && nt.type !== 'concept') return null
                      const checked = visibleNodeTypes.has(nt.type)
                      return (
                        <label
                          key={nt.type}
                          className="flex cursor-pointer items-center justify-between rounded-md px-1.5 py-1 text-xs hover:bg-wisp-hover"
                        >
                          <span className="flex items-center gap-2 text-wisp-text-secondary">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setVisibleNodeTypes((prev) => {
                                  const next = new Set(prev)
                                  if (next.has(nt.type)) next.delete(nt.type)
                                  else next.add(nt.type)
                                  return next
                                })
                              }}
                              className="rounded border-wisp-border"
                            />
                            <span className={`h-2 w-2 rounded-full ${nt.dotClass}`} />
                            {nt.label}
                          </span>
                          <span className="font-mono text-[10px] text-wisp-text-muted">{count}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>

                {activeGraph.categories && activeGraph.categories.length > 0 ? (
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">
                        DYNAMIC CATEGORIES ({activeGraph.categories.length})
                      </span>
                    </div>
                    <div className="space-y-1">
                      {activeGraph.categories.slice(0, 12).map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setSelectedNodeId(cat.id)}
                          className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs ${
                            selectedNodeId === cat.id
                              ? 'bg-pink-500/15 font-medium text-pink-800 dark:text-pink-200'
                              : 'text-wisp-text-secondary hover:bg-wisp-hover'
                          }`}
                        >
                          <span className="truncate">{cat.label}</span>
                          <span className="ml-2 shrink-0 font-mono text-[10px] text-wisp-text-muted">
                            {cat.docIds.length}d/{cat.chunkIds.length}c
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">
                      CLUSTERS ({activeGraph.clusters.length})
                    </span>
                    {selectedClusterId ? (
                      <button
                        type="button"
                        onClick={() => setSelectedClusterId(null)}
                        className="font-mono text-[10px] text-orange-700 underline dark:text-orange-300"
                      >
                        Show all
                      </button>
                    ) : null}
                  </div>
                  <div className="space-y-1">
                    {activeGraph.clusters.slice(0, 14).map((cluster) => {
                      const isSel = selectedClusterId === cluster.id
                      return (
                        <button
                          key={cluster.id}
                          type="button"
                          onClick={() => setSelectedClusterId((prev) => (prev === cluster.id ? null : cluster.id))}
                          className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs ${
                            isSel
                              ? 'bg-orange-500/15 font-medium text-orange-800 dark:text-orange-200'
                              : 'text-wisp-text-secondary hover:bg-wisp-hover'
                          }`}
                        >
                          <span className="truncate">{cluster.label}</span>
                          <span className="ml-2 shrink-0 font-mono text-[10px] text-wisp-text-muted">
                            {cluster.nodeIds.length}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </>
            ) : null}
          </aside>
        ) : null}

        {/* Center Canvas, Markdown Wiki Reader, or Empty State */}
        <main className="relative min-w-0 flex-1 bg-wisp-window">
          {activeGraph && studioMode === 'wiki' ? (
            <div className="flex h-full flex-col overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-wisp-border bg-wisp-chrome px-5 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2 font-mono text-[11px] text-wisp-text-secondary">
                  <BookOpen size={13} className="shrink-0 text-orange-600 dark:text-orange-400" />
                  <span className="truncate">{activeWikiRelPath}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openWikiPage(activeGraph.graphId, 'index.md')}
                    className="wisp-btn-subtle rounded-md border border-wisp-border bg-wisp-surface px-2 py-1 text-[11px]"
                  >
                    index.md
                  </button>
                  <button
                    type="button"
                    onClick={() => void openWikiPage(activeGraph.graphId, 'log.md')}
                    className="wisp-btn-subtle rounded-md border border-wisp-border bg-wisp-surface px-2 py-1 text-[11px]"
                  >
                    log.md
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText('wiki-md', activeWikiContent)}
                    className="wisp-btn-subtle inline-flex items-center gap-1 rounded-md border border-wisp-border bg-wisp-surface px-2 py-1 text-[11px]"
                  >
                    {copiedKey === 'wiki-md' ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                    Copy MD
                  </button>
                  {wikiDir ? (
                    <button
                      type="button"
                      onClick={() => void window.wisp.openGraphWispWikiDir(activeGraph.graphId)}
                      className="wisp-btn-subtle inline-flex items-center gap-1 rounded-md border border-wisp-border bg-wisp-surface px-2 py-1 text-[11px]"
                    >
                      <FolderOpen size={11} />
                      Open Vault
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="flex-1 overflow-y-auto px-8 py-6">
                <div className="mx-auto max-w-3xl space-y-2 text-xs leading-relaxed text-wisp-text-secondary">
                  {activeWikiContent.split('\n').map((line, i) => {
                    if (line.startsWith('# ')) {
                      return (
                        <h1 key={i} className="pb-1 pt-2 text-lg font-semibold text-wisp-text">
                          {line.slice(2)}
                        </h1>
                      )
                    }
                    if (line.startsWith('## ')) {
                      return (
                        <h2 key={i} className="border-b border-wisp-border pb-1 pt-4 text-sm font-semibold text-wisp-text">
                          {line.slice(3)}
                        </h2>
                      )
                    }
                    if (line.startsWith('### ')) {
                      return (
                        <h3 key={i} className="pt-3 text-xs font-semibold text-wisp-text">
                          {line.slice(4)}
                        </h3>
                      )
                    }
                    if (line.startsWith('> ')) {
                      return (
                        <blockquote key={i} className="border-l-2 border-orange-500/60 pl-3 text-[11px] italic text-wisp-text-secondary">
                          {line.slice(2)}
                        </blockquote>
                      )
                    }
                    if (line === '---') {
                      return <hr key={i} className="my-2 border-wisp-border" />
                    }
                    // Render [[target|label]] wikilinks as clickable buttons
                    const parts = line.split(/(\[\[[^\]]+\]\])/g)
                    return (
                      <p key={i} className="min-h-[0.75rem] whitespace-pre-wrap break-words font-sans text-xs">
                        {parts.map((part, idx) => {
                          const m = part.match(/^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/)
                          if (!m) return <span key={idx}>{part}</span>
                          const targetPath = m[1]!.endsWith('.md') ? m[1]! : `${m[1]!}.md`
                          const display = m[2] || m[1]!
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => void openWikiPage(activeGraph.graphId, targetPath)}
                              className="mx-0.5 inline rounded bg-orange-500/15 px-1.5 py-0.5 font-medium text-orange-800 underline decoration-orange-500/40 underline-offset-2 hover:bg-orange-500/25 dark:text-orange-200"
                            >
                              {display}
                            </button>
                          )
                        })}
                      </p>
                    )
                  })}
                </div>
              </div>
            </div>
          ) : activeGraph ? (
            <GraphCanvas
              graph={activeGraph}
              visibleNodeTypes={visibleNodeTypes}
              visibleEdgeTypes={visibleEdgeTypes}
              selectedClusterId={selectedClusterId}
              selectedNodeId={selectedNodeId}
              selectedEdgeId={selectedEdgeId}
              focusNodeId={focusNodeId}
              highlightedPathIds={highlightedPathIds}
              layoutMode={layoutMode}
              onSelectNode={(id) => {
                setSelectedNodeId(id)
                if (id) setRightOpen(true)
              }}
              onSelectEdge={(id) => {
                setSelectedEdgeId(id)
                if (id) setRightOpen(true)
              }}
              onToggleFocus={(id) => setFocusNodeId((prev) => (prev === id ? null : id))}
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
              <div className="wisp-glass-card max-w-md rounded-2xl p-7">
                <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl border border-orange-400/35 bg-gradient-to-br from-orange-950 via-slate-900 to-rose-950">
                  <Network size={26} className="text-orange-300" />
                </div>
                <h1 className="mb-2 text-lg font-semibold text-wisp-text">Turn Any Folder or Docs Into a Graph</h1>
                <p className="mb-5 text-xs leading-relaxed text-wisp-text-secondary">
                  Drop a folder, Markdown vault, codebase, or PDFs here—or pick a source below. GraphWisp extracts
                  concepts, code symbols, cross-links, and exact line-level citations 100% locally.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handlePickTargets('folder')}
                    className="wisp-btn-primary inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold"
                  >
                    <FolderPlus size={14} />
                    Index Local Folder
                  </button>
                  <button
                    type="button"
                    onClick={() => void handlePickTargets('files')}
                    className="wisp-btn-subtle inline-flex h-9 items-center gap-2 rounded-lg border border-wisp-border bg-wisp-surface px-4 text-xs font-medium text-wisp-text"
                  >
                    <FilePlus2 size={14} />
                    Index Files / PDFs
                  </button>
                </div>
              </div>
            </div>
          )}

          {dragHover ? (
            <div className="pointer-events-none absolute inset-3 z-30 grid place-items-center rounded-xl border-2 border-dashed border-orange-500 bg-orange-500/10">
              <div className="wisp-glass-modal rounded-xl px-5 py-3 text-sm font-semibold text-wisp-text">
                Drop folders or files to build knowledge graph
              </div>
            </div>
          ) : null}
        </main>

        {/* Right Inspector */}
        {rightOpen ? (
          <aside className="flex w-80 shrink-0 flex-col overflow-y-auto border-l border-wisp-border bg-wisp-chrome p-3">
            {selectedNode ? (
              <div className="space-y-4">
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="rounded bg-wisp-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-wisp-accent">
                      {selectedNode.type}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setFocusNodeId((prev) => (prev === selectedNode.id ? null : selectedNode.id))}
                        title="Focus 1-hop neighborhood"
                        className="wisp-btn-subtle grid h-6 w-6 place-items-center rounded"
                      >
                        <LocateFixed size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCurate({ type: 'toggle-pin', nodeId: selectedNode.id })}
                        title="Pin node"
                        className="wisp-btn-subtle grid h-6 w-6 place-items-center rounded"
                      >
                        <Pin size={12} className={selectedNode.metadata?.pinned ? 'text-orange-500' : ''} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCurate({ type: 'hide-node', nodeId: selectedNode.id })}
                        title="Hide noisy node from graph"
                        className="wisp-btn-subtle grid h-6 w-6 place-items-center rounded text-rose-700 dark:text-rose-300"
                      >
                        <EyeOff size={12} />
                      </button>
                    </div>
                  </div>
                  <h2 className="break-words text-sm font-semibold text-wisp-text">{selectedNode.label}</h2>
                  <p className="mt-0.5 font-mono text-[10px] text-wisp-text-muted">
                    weight {selectedNode.weight} · degree {selectedNode.degree}
                    {typeof selectedNode.metadata?.path === 'string' ? ` · ${selectedNode.metadata.path}` : ''}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {typeof selectedNode.metadata?.absolutePath === 'string' ? (
                      <button
                        type="button"
                        onClick={() => void window.wisp.openPath(String(selectedNode.metadata!.absolutePath))}
                        className="wisp-btn-subtle inline-flex items-center gap-1 border border-wisp-border bg-wisp-surface px-2 py-0.5 text-[11px] text-wisp-text-secondary"
                      >
                        <ExternalLink size={11} />
                        Open Source File
                      </button>
                    ) : null}
                    {activeGraph && wikiPages.some((p) => p.nodeId === selectedNode.id) ? (
                      <button
                        type="button"
                        onClick={() => {
                          const page = wikiPages.find((p) => p.nodeId === selectedNode.id)
                          if (page) {
                            setStudioMode('wiki')
                            void openWikiPage(activeGraph.graphId, page.relPath)
                          }
                        }}
                        className="wisp-btn-subtle inline-flex items-center gap-1 border border-wisp-border bg-wisp-surface px-2 py-0.5 text-[11px] text-orange-800 dark:text-orange-300"
                      >
                        <BookOpen size={11} />
                        Wiki Page
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Citations / Evidence */}
                <div>
                  <h3 className="mb-1.5 font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">
                    CITATIONS ({selectedNode.evidence.length})
                  </h3>
                  {selectedNode.evidence.length === 0 ? (
                    <p className="text-[11px] text-wisp-text-muted">Structural node (no text excerpt).</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedNode.evidence.map((ev, idx) => (
                        <div key={`${ev.documentId}-${ev.lineStart}-${idx}`} className="wisp-glass-card rounded-lg p-2.5 text-xs">
                          <div className="mb-1 flex items-center justify-between gap-2 font-mono text-[10px] text-wisp-text-muted">
                            <span className="truncate font-semibold text-wisp-text-secondary">
                              {ev.documentPath}:{ev.lineStart}
                              {ev.pageNumber ? ` (p.${ev.pageNumber})` : ''}
                            </span>
                            <button
                              type="button"
                              onClick={() => copyText(`ev-${idx}`, `[${ev.documentPath}:${ev.lineStart}] "${ev.excerpt}"`)}
                              title="Copy citation"
                              className="wisp-btn-subtle grid h-5 w-5 shrink-0 place-items-center rounded"
                            >
                              {copiedKey === `ev-${idx}` ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                            </button>
                          </div>
                          {ev.sectionHeading ? (
                            <div className="mb-1 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                              § {ev.sectionHeading}
                            </div>
                          ) : null}
                          <p className="text-[11px] leading-relaxed text-wisp-text-secondary">{ev.excerpt}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Connected Neighbors */}
                <div>
                  <h3 className="mb-1.5 font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">
                    CONNECTIONS ({selectedNeighbors.length})
                  </h3>
                  <div className="max-h-44 space-y-1 overflow-y-auto">
                    {selectedNeighbors.slice(0, 24).map(({ node, edge }) => (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => setSelectedNodeId(node.id)}
                        className="wisp-btn-subtle flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs"
                      >
                        <span className="truncate font-medium text-wisp-text">{node.label}</span>
                        <span className="shrink-0 font-mono text-[10px] text-wisp-text-muted">{edge.type}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Curation: Add Note & Merge */}
                <div className="space-y-2.5 border-t border-wisp-border pt-3">
                  <h3 className="font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">CURATE</h3>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (!noteInput.trim()) return
                      void handleCurate({ type: 'add-note', label: noteInput.trim(), linkToNodeId: selectedNode.id })
                      setNoteInput('')
                    }}
                    className="flex gap-1.5"
                  >
                    <input
                      type="text"
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Attach custom note…"
                      className="wisp-input h-7 flex-1 rounded-md px-2 text-xs"
                    />
                    <button type="submit" className="wisp-btn-subtle grid h-7 w-7 place-items-center rounded-md border border-wisp-border bg-wisp-surface">
                      <StickyNote size={12} />
                    </button>
                  </form>

                  {activeGraph && activeGraph.nodes.length > 1 ? (
                    <div className="flex gap-1.5">
                      <select
                        value={mergeTargetId}
                        onChange={(e) => setMergeTargetId(e.target.value)}
                        aria-label="Merge node into target"
                        className="wisp-input h-7 flex-1 rounded-md px-2 text-xs"
                      >
                        <option value="">Merge into…</option>
                        {activeGraph.nodes
                          .filter((n) => n.id !== selectedNode.id)
                          .slice(0, 120)
                          .map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.label} ({n.type})
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={!mergeTargetId}
                        onClick={() => {
                          if (!mergeTargetId) return
                          void handleCurate({ type: 'merge-nodes', fromNodeId: selectedNode.id, toNodeId: mergeTargetId })
                          setSelectedNodeId(mergeTargetId)
                          setMergeTargetId('')
                        }}
                        className="wisp-btn-subtle rounded-md border border-wisp-border bg-wisp-surface px-2 text-[11px] font-medium"
                      >
                        Merge
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : selectedEdge ? (
              <div className="space-y-3">
                <span className="rounded bg-wisp-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-wisp-accent">
                  {selectedEdge.type}
                </span>
                <h2 className="text-sm font-semibold text-wisp-text">
                  {nodeMap.get(selectedEdge.source)?.label ?? selectedEdge.source} →{' '}
                  {nodeMap.get(selectedEdge.target)?.label ?? selectedEdge.target}
                </h2>
                <p className="font-mono text-[10px] text-wisp-text-muted">
                  weight {selectedEdge.weight} · provenance: {selectedEdge.provenance ?? 'deterministic'}
                </p>
                <div className="space-y-2">
                  {selectedEdge.evidence.map((ev, idx) => (
                    <div key={idx} className="wisp-glass-card rounded-lg p-2.5 text-xs">
                      <div className="mb-1 font-mono text-[10px] font-semibold text-wisp-text-secondary">
                        {ev.documentPath}:{ev.lineStart}
                      </div>
                      <p className="text-[11px] text-wisp-text-secondary">{ev.excerpt}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : activeGraph ? (
              <div className="space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-wisp-text">{activeGraph.name}</h2>
                  <p className="mt-0.5 break-all font-mono text-[10px] text-wisp-text-muted">{activeGraph.rootPathLabel}</p>
                </div>

                {activeGraph.summary.bridgeConcepts.length > 0 ? (
                  <div>
                    <h3 className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">
                      <GitBranch size={11} />
                      BRIDGE CONCEPTS
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {activeGraph.summary.bridgeConcepts.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => setSelectedNodeId(b.id)}
                          className="wisp-btn-subtle rounded-full border border-wisp-border bg-wisp-surface px-2 py-0.5 text-[11px] text-wisp-text-secondary"
                        >
                          {b.label} <span className="font-mono text-[10px] text-wisp-text-muted">({b.documentCount})</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {curation && (curation.hiddenNodeIds.length > 0 || curation.mergedAliases.length > 0 || curation.customNodes.length > 0) ? (
                  <div className="wisp-glass-card flex items-center justify-between rounded-lg p-2.5 text-xs">
                    <span className="text-wisp-text-secondary">
                      {curation.hiddenNodeIds.length} hidden · {curation.mergedAliases.length} merged ·{' '}
                      {curation.customNodes.length} notes
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCurate({ type: 'reset' })}
                      className="wisp-btn-subtle inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-rose-700 dark:text-rose-300"
                    >
                      <RotateCcw size={11} />
                      Reset
                    </button>
                  </div>
                ) : null}

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">
                      BLOOM PROBE & 4K LOCAL LLM
                    </span>
                  </div>
                  <div className="wisp-glass-card space-y-2 rounded-lg p-2.5 text-xs">
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={bloomQuery}
                        onChange={(e) => setBloomQuery(e.target.value)}
                        placeholder="Bloom shard probe terms…"
                        className="wisp-input flex-1 px-2 py-1 text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!activeGraph || !bloomQuery.trim()) return
                          const res = await window.wisp.probeGraphWispBloom(activeGraph.graphId, {
                            queryTerms: bloomQuery.trim().split(/\s+/),
                            limit: 6,
                          })
                          setBloomSummary(
                            `Pruned ${Math.round(res.metrics.pruneRatio * 100)}% (${res.metrics.chunksEvaluated}/${res.metrics.totalChunks} chunks in ${res.metrics.latencyMs}ms) · ${res.hits.length} hit(s)` +
                              (res.hits[0] ? `\nTop: [${res.hits[0].documentPath}:L${res.hits[0].lineStart}] ${res.hits[0].summary}` : ''),
                          )
                        }}
                        className="wisp-btn-subtle rounded border border-wisp-border bg-wisp-surface px-2 py-1 text-[11px] font-medium"
                      >
                        Probe
                      </button>
                    </div>
                    {bloomSummary ? (
                      <pre className="whitespace-pre-wrap font-mono text-[10px] text-orange-700 dark:text-orange-300">
                        {bloomSummary}
                      </pre>
                    ) : null}
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={localQuestion}
                        onChange={(e) => setLocalQuestion(e.target.value)}
                        placeholder="Ask 4K LLM across graph…"
                        className="wisp-input flex-1 px-2 py-1 text-[11px]"
                      />
                      <button
                        type="button"
                        disabled={localAskBusy}
                        onClick={async () => {
                          if (!activeGraph || !localQuestion.trim()) return
                          setLocalAskBusy(true)
                          try {
                            const res = await window.wisp.askGraphWispLocal(activeGraph.graphId, localQuestion, {
                              contextWindowTokens: 4096,
                            })
                            setLocalAnswerText(
                              `[${res.maxPromptTokensObserved}/${res.contextWindowTokens} tok · ${res.steps.length} step(s)]\n${res.answer}`,
                            )
                          } finally {
                            setLocalAskBusy(false)
                          }
                        }}
                        className="wisp-btn-primary rounded px-2 py-1 text-[11px] font-medium"
                      >
                        {localAskBusy ? '…' : 'Ask 4K'}
                      </button>
                    </div>
                    {localAnswerText ? (
                      <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap font-mono text-[10px] text-wisp-text-secondary">
                        {localAnswerText}
                      </pre>
                    ) : null}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">
                      AI CONTEXT PACK
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('ctx', contextPackText)}
                      disabled={!contextPackText}
                      className="wisp-btn-subtle inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] text-wisp-text-secondary"
                    >
                      {copiedKey === 'ctx' ? <Check size={10} className="text-emerald-500" /> : <Copy size={10} />}
                      Copy Brief
                    </button>
                  </div>
                  <pre className="wisp-glass-card max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg p-2.5 font-mono text-[10px] leading-relaxed text-wisp-text-secondary">
                    {contextPackText || 'Select any node or search to generate a citation-backed context brief.'}
                  </pre>
                </div>
              </div>
            ) : (
              <p className="text-xs text-wisp-text-muted">
                Click any node or edge to inspect citations, neighbors, and AI context packs.
              </p>
            )}
          </aside>
        ) : null}
      </div>
    </div>
  )
}
