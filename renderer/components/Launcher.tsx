import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderOpen,
  Globe,
  HardDrive,
  LayoutGrid,
  List,
  MoreHorizontal,
  Network,
  Play,
  Power,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  X,
} from 'lucide-react'
import type { InsyncBackendStatus } from '../../electron/insyncBackend'
import type { GraphWispStatus } from '../../electron/graphWispApp'
import type { WispCheckStatus } from '../../electron/wispCheckApp'
import type { WispMeshStatus } from '../../electron/wispMesh'
import type { OrchestratorResult } from '../../electron/thinOrchestrator'

type ProductId = 'wisp-desktop' | 'insync-docs' | 'pdf-wisp' | 'graph-wisp' | 'wisp-check'

type ProductItem = {
  id: ProductId
  prefix: string
  suffix: string
  accentText: string
  subtitle: string
  versionLabel: string
  rightLabel: string
  rightUrl?: string
  statusBadge: string
  statusTone: 'ready' | 'running' | 'soon'
  description: string
  meta: string
  installed: boolean
  eta?: string
  highlights?: string[]
}

const WISP_GITHUB_URL = 'https://github.com/udaypb/wisp-desktop'
const INSYNC_GITHUB_URL = 'https://github.com/udaypb/InSync-Collaborative-Document-space'

function ProductIcon({ id }: { id: ProductId }) {
  if (id === 'wisp-desktop') {
    return (
      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-indigo-400/35 bg-gradient-to-br from-indigo-950 via-slate-900 to-sky-950 shadow-sm">
        <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none" aria-hidden="true">
          <rect
            x="5"
            y="8"
            width="16"
            height="14"
            rx="3"
            stroke="#818CF8"
            strokeWidth="1.5"
            fill="rgba(129, 140, 248, 0.14)"
          />
          <rect
            x="11"
            y="10"
            width="16"
            height="14"
            rx="3"
            stroke="#BAE6FD"
            strokeWidth="1.7"
            fill="rgba(56, 189, 248, 0.18)"
          />
          <circle cx="15" cy="14" r="1.2" fill="#E0F2FE" />
          <circle cx="19" cy="14" r="1.2" fill="#E0F2FE" />
          <circle cx="23" cy="14" r="1.2" fill="#E0F2FE" />
        </svg>
      </div>
    )
  }

  if (id === 'insync-docs') {
    return (
      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-teal-400/35 bg-[#06101f] shadow-sm">
        <svg viewBox="0 0 96 96" className="h-7 w-7" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="insync-edge-card" x1="24" y1="18" x2="78" y2="76" gradientUnits="userSpaceOnUse">
              <stop stopColor="#2dd4bf" />
              <stop offset="0.5" stopColor="#58a6ff" />
              <stop offset="1" stopColor="#f472b6" />
            </linearGradient>
            <radialGradient id="insync-dot-card" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(48 42) rotate(90) scale(44)">
              <stop stopColor="#ffffff" />
              <stop offset="0.42" stopColor="#a7f3d0" />
              <stop offset="1" stopColor="#58a6ff" />
            </radialGradient>
          </defs>
          <path d="M48 19L78 74H18L48 19Z" stroke="url(#insync-edge-card)" strokeWidth="5" strokeLinejoin="round" />
          <path d="M48 19L48 74M18 74L78 74M48 19L18 74M48 19L78 74" stroke="url(#insync-edge-card)" strokeOpacity="0.28" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="48" cy="19" r="9" fill="url(#insync-dot-card)" />
          <circle cx="18" cy="74" r="9" fill="url(#insync-dot-card)" />
          <circle cx="78" cy="74" r="9" fill="url(#insync-dot-card)" />
          <circle cx="48" cy="19" r="4" fill="#06101f" />
          <circle cx="18" cy="74" r="4" fill="#06101f" />
          <circle cx="78" cy="74" r="4" fill="#06101f" />
        </svg>
      </div>
    )
  }

  if (id === 'pdf-wisp') {
    return (
      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-sky-400/35 bg-gradient-to-br from-sky-950 via-slate-900 to-cyan-950 shadow-sm">
        <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none" aria-hidden="true">
          <path
            d="M8 5.5A1.5 1.5 0 0 1 9.5 4h8.38a1.5 1.5 0 0 1 1.06.44l4.62 4.62A1.5 1.5 0 0 1 24 10.12V26.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 8 26.5v-21Z"
            stroke="#7DD3FC"
            strokeWidth="1.75"
            fill="rgba(56, 189, 248, 0.14)"
          />
          <path d="M18 4v5a1 1 0 0 0 1 1h5" stroke="#7DD3FC" strokeWidth="1.5" />
          <path d="M12 16h8M12 20h5" stroke="#E0F2FE" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      </div>
    )
  }

  if (id === 'wisp-check') {
    return (
      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-emerald-400/35 bg-gradient-to-br from-emerald-950 via-slate-900 to-teal-950 shadow-sm">
        <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none" aria-hidden="true">
          <rect
            x="6"
            y="5"
            width="20"
            height="22"
            rx="3.5"
            stroke="#6EE7B7"
            strokeWidth="1.75"
            fill="rgba(16, 185, 129, 0.14)"
          />
          <path d="M10.5 12h11M10.5 16.5h7" stroke="#A7F3D0" strokeWidth="1.6" strokeLinecap="round" />
          <path d="m11.5 21.5 2.4 2.3 5.2-5" stroke="#34D399" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    )
  }

  return (
    <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-orange-400/35 bg-gradient-to-br from-orange-950 via-slate-900 to-rose-950 shadow-sm">
      <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none" aria-hidden="true">
        <circle cx="16" cy="8" r="2.75" stroke="#FDBA74" strokeWidth="1.75" fill="rgba(251, 146, 60, 0.2)" />
        <circle cx="8.5" cy="22.5" r="2.75" stroke="#FDBA74" strokeWidth="1.75" fill="rgba(251, 146, 60, 0.2)" />
        <circle cx="23.5" cy="22.5" r="2.75" stroke="#FDBA74" strokeWidth="1.75" fill="rgba(251, 146, 60, 0.2)" />
        <path d="M14.4 10.3 9.9 20.1M17.6 10.3l4.5 9.8M11.3 22.5h9.4" stroke="#FED7AA" strokeWidth="1.5" />
      </svg>
    </div>
  )
}

export function Launcher() {
  const [wispRunning, setWispRunning] = useState(false)
  const [insyncRunning, setInsyncRunning] = useState(false)
  const [insyncMode, setInsyncMode] = useState<'bundled' | 'live'>('bundled')
  const [graphWispStatus, setGraphWispStatus] = useState<GraphWispStatus | null>(null)
  const [wispCheckStatus, setWispCheckStatus] = useState<WispCheckStatus | null>(null)
  const [installedApps, setInstalledApps] = useState<Record<'wisp-desktop' | 'insync-docs' | 'graph-wisp' | 'wisp-check', boolean>>({
    'wisp-desktop': true,
    'insync-docs': true,
    'graph-wisp': true,
    'wisp-check': true,
  })
  const [backendStatus, setBackendStatus] = useState<InsyncBackendStatus | null>(null)
  const [backendBusy, setBackendBusy] = useState(false)
  const [mcpModalOpen, setMcpModalOpen] = useState(false)
  const [meshStatus, setMeshStatus] = useState<WispMeshStatus | null>(null)
  const [meshModalOpen, setMeshModalOpen] = useState(false)
  const [meshSyncing, setMeshSyncing] = useState(false)
  const [orchestratorGoal, setOrchestratorGoal] = useState('')
  const [orchestratorRunning, setOrchestratorRunning] = useState(false)
  const [orchestratorResult, setOrchestratorResult] = useState<OrchestratorResult | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [launchingId, setLaunchingId] = useState<ProductId | null>(null)
  const [bannerVisible, setBannerVisible] = useState(true)
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState<'featured' | 'name' | 'status'>('featured')
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')
  const [openMenuId, setOpenMenuId] = useState<ProductId | null>(null)
  const [menuPlacement, setMenuPlacement] = useState<'up' | 'down'>('up')
  const [previewProduct, setPreviewProduct] = useState<ProductItem | null>(null)
  const [launchError, setLaunchError] = useState<string | null>(null)
  const [nameInput, setNameInput] = useState('')
  const [savingName, setSavingName] = useState(false)
  const [lastChecked, setLastChecked] = useState('Just now')
  const [refreshing, setRefreshing] = useState(false)

  const mainRef = useRef<HTMLElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    document.title = 'Wisp Suite'
  }, [])

  useEffect(() => {
    void window.wisp.getWispStatus().then((s) => setWispRunning(s.running))
    void window.wisp.getInsyncStatus().then((s) => {
      setInsyncRunning(s.running)
      setInsyncMode(s.mode)
    })
    void window.wisp.getInsyncBackendStatus().then(setBackendStatus)
    void window.wisp.getGraphWispStatus?.().then(setGraphWispStatus)
    void window.wisp.getWispCheckStatus?.().then(setWispCheckStatus)
    void window.wisp.getMeshStatus?.().then(setMeshStatus)
    void window.wisp.getSettings().then((s) => {
      if (s.installedApps) {
        setInstalledApps({
          'wisp-desktop': s.installedApps['wisp-desktop'] ?? true,
          'insync-docs': s.installedApps['insync-docs'] ?? true,
          'graph-wisp': s.installedApps['graph-wisp'] ?? true,
          'wisp-check': s.installedApps['wisp-check'] ?? true,
        })
      }
    })
    const offWisp = window.wisp.on('wisp-status-changed', (payload) => {
      const data = payload as { running?: boolean }
      setWispRunning(Boolean(data?.running))
    })
    const offInsync = window.wisp.on('insync-status-changed', (payload) => {
      const data = payload as { running?: boolean; mode?: 'bundled' | 'live' }
      setInsyncRunning(Boolean(data?.running))
      if (data?.mode) setInsyncMode(data.mode)
    })
    const offBackend = window.wisp.on('insync-backend-changed', (payload) => {
      setBackendStatus(payload as InsyncBackendStatus)
    })
    const offGraphWisp = window.wisp.on('graphwisp-status-changed', (payload) => {
      setGraphWispStatus(payload as GraphWispStatus)
    })
    const offWispCheck = window.wisp.on('wispcheck-status-changed', (payload) => {
      setWispCheckStatus(payload as WispCheckStatus)
    })
    const offMesh = window.wisp.on('wisp-mesh-changed', (payload) => {
      setMeshStatus(payload as WispMeshStatus)
    })
    return () => {
      offWisp()
      offInsync()
      offBackend()
      offGraphWisp()
      offWispCheck()
      offMesh()
    }
  }, [])

  // Dismiss dropdown menu or modals cleanly on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (openMenuId !== null) {
        e.preventDefault()
        setOpenMenuId(null)
        return
      }
      if (previewProduct !== null) {
        e.preventDefault()
        setPreviewProduct(null)
        return
      }
      if (meshModalOpen) {
        e.preventDefault()
        setMeshModalOpen(false)
        return
      }
      if (mcpModalOpen) {
        e.preventDefault()
        setMcpModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openMenuId, previewProduct, meshModalOpen, mcpModalOpen])

  // Close More actions dropdown when clicking outside
  useEffect(() => {
    if (!openMenuId) return
    const onPointerDown = (e: globalThis.MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target?.closest(`[data-more-menu="${openMenuId}"]`)) {
        setOpenMenuId(null)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [openMenuId])

  const products = useMemo<ProductItem[]>(() => {
    const items: ProductItem[] = [
      {
        id: 'wisp-desktop',
        prefix: 'Wisp',
        suffix: ' OmniGlass',
        accentText: 'text-indigo-700 dark:text-indigo-300',
        subtitle: 'Web AI aggregator on a transparent browser',
        versionLabel: 'v0.2.0',
        rightLabel: 'GitHub',
        rightUrl: WISP_GITHUB_URL,
        statusBadge: wispRunning ? 'Running' : installedApps['wisp-desktop'] ? 'Installed' : 'Available to Install',
        statusTone: wispRunning ? 'running' : installedApps['wisp-desktop'] ? 'ready' : 'soon',
        description:
          'Floating Mac browser that aggregates your web AI workspaces in one split-capable window with adjustable translucency, voice input, and screen capture.',
        meta: 'Local Electron runtime · macOS',
        installed: installedApps['wisp-desktop'],
      },
      {
        id: 'insync-docs',
        prefix: 'InSync',
        suffix: 'Docs',
        accentText: 'text-teal-800 dark:text-teal-300',
        subtitle: 'Collaborative AI document space',
        versionLabel: insyncMode === 'live' ? 'Live · Web' : 'v1.0.0 · Local',
        rightLabel: 'GitHub',
        rightUrl: INSYNC_GITHUB_URL,
        statusBadge: insyncRunning ? 'Running' : installedApps['insync-docs'] ? 'Installed' : 'Available to Install',
        statusTone: insyncRunning ? 'running' : installedApps['insync-docs'] ? 'ready' : 'soon',
        description:
          'Humans and AI agents edit the same live CRDT document together with Rich Text, Markdown, MCP & persistent local storage.',
        meta: insyncMode === 'live' ? 'Connected to app.insyncdocs.com' : 'Standalone local desktop build',
        installed: installedApps['insync-docs'],
      },
      {
        id: 'pdf-wisp',
        prefix: 'PDF',
        suffix: 'Wisp',
        accentText: 'text-sky-800 dark:text-sky-300',
        subtitle: 'PDF converter & OCR studio',
        versionLabel: 'Coming Soon',
        rightLabel: 'Local',
        statusBadge: 'Coming Soon',
        statusTone: 'soon',
        description:
          'Batch convert PDFs, Markdown, DOCX, and scanned pages offline with layout-preserving extraction.',
        meta: 'Status: In development',
        installed: false,
        eta: 'Planned · Local Offline Pipeline',
        highlights: [
          'PDF ↔ Markdown, DOCX, and clean plain text',
          'Local OCR for scanned handouts & slides',
          'Zero cloud uploads — runs 100% on your Mac',
        ],
      },
      {
        id: 'graph-wisp',
        prefix: 'Graph',
        suffix: 'Wisp',
        accentText: 'text-orange-800 dark:text-orange-300',
        subtitle: 'Document knowledge graph',
        versionLabel: 'v0.1.0 · Local',
        rightLabel: 'Local · MCP',
        statusBadge: graphWispStatus?.running
          ? 'Running'
          : installedApps['graph-wisp']
            ? 'Installed'
            : 'Available to Install',
        statusTone: graphWispStatus?.running ? 'running' : installedApps['graph-wisp'] ? 'ready' : 'soon',
        description:
          'Turn any local folder, Markdown notes, PDFs, or codebase into an interactive, citation-backed entity and concept graph.',
        meta: `${graphWispStatus?.graphCount ?? 0} graph(s) indexed · 100% local on disk`,
        installed: installedApps['graph-wisp'],
      },
      {
        id: 'wisp-check',
        prefix: 'Wisp',
        suffix: 'Check',
        accentText: 'text-emerald-800 dark:text-emerald-300',
        subtitle: 'Local English proofreader & InSync add-on',
        versionLabel: 'v1.0.0 · Local',
        rightLabel: 'InSync Add-on · MCP',
        statusBadge: wispCheckStatus?.running
          ? 'Running'
          : installedApps['wisp-check']
            ? 'Installed'
            : 'Available to Install',
        statusTone: wispCheckStatus?.running ? 'running' : installedApps['wisp-check'] ? 'ready' : 'soon',
        description:
          'Offline grammar, spelling, sentence-formation, and clarity engine for large documents — runs standalone and inside InSync Docs.',
        meta: `${(wispCheckStatus?.dictionarySize ?? 235000).toLocaleString()} words · ${wispCheckStatus?.addonEnabledInInsync !== false ? 'InSync Add-on Active' : 'Standalone'}`,
        installed: installedApps['wisp-check'],
      },
    ]

    const q = search.trim().toLowerCase()
    const filtered = q
      ? items.filter(
          (p) =>
            `${p.prefix}${p.suffix}`.toLowerCase().includes(q) ||
            `${p.prefix} ${p.suffix}`.toLowerCase().includes(q) ||
            p.subtitle.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q),
        )
      : items

    if (sortBy === 'name') {
      return [...filtered].sort((a, b) => `${a.prefix}${a.suffix}`.localeCompare(`${b.prefix}${b.suffix}`))
    }
    if (sortBy === 'status') {
      return [...filtered].sort((a, b) => Number(b.installed) - Number(a.installed))
    }
    return filtered
  }, [search, sortBy, wispRunning, insyncRunning, insyncMode, graphWispStatus, wispCheckStatus, installedApps])

  const installedProducts = products.filter((p) => p.installed)
  const upcomingProducts = products.filter((p) => !p.installed)
  const hasMatches = installedProducts.length > 0 || upcomingProducts.length > 0

  async function handleLaunch(id: ProductId, modeOverride?: 'bundled' | 'live') {
    if (launchingId) return
    setLaunchingId(id)
    setOpenMenuId(null)
    setLaunchError(null)
    try {
      if (id === 'wisp-desktop') {
        const res = await window.wisp.launchWisp()
        setWispRunning(res.running)
      } else if (id === 'insync-docs') {
        const res = await window.wisp.launchInsync(modeOverride)
        setInsyncRunning(res.running)
        setInsyncMode(res.mode)
      } else if (id === 'graph-wisp') {
        const res = await window.wisp.launchGraphWisp()
        setGraphWispStatus(res)
      } else if (id === 'wisp-check') {
        const res = await window.wisp.launchWispCheck()
        setWispCheckStatus(res)
      }
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : 'Failed to launch application')
    } finally {
      setLaunchingId(null)
    }
  }

  async function handleCloseApp(id: ProductId) {
    setOpenMenuId(null)
    if (id === 'wisp-desktop') {
      const res = await window.wisp.closeWisp()
      setWispRunning(res.running)
    } else if (id === 'insync-docs') {
      const res = await window.wisp.closeInsync()
      setInsyncRunning(res.running)
    } else if (id === 'graph-wisp') {
      const res = await window.wisp.closeGraphWisp()
      setGraphWispStatus(res)
    } else if (id === 'wisp-check') {
      const res = await window.wisp.closeWispCheck()
      setWispCheckStatus(res)
    }
  }

  async function handleRefresh() {
    if (refreshing) return
    setRefreshing(true)
    try {
      const [wisp, insync, backend, gw, wc, mesh] = await Promise.all([
        window.wisp.getWispStatus(),
        window.wisp.getInsyncStatus(),
        window.wisp.getInsyncBackendStatus(),
        window.wisp.getGraphWispStatus?.() ?? Promise.resolve(null),
        window.wisp.getWispCheckStatus?.() ?? Promise.resolve(null),
        window.wisp.getMeshStatus?.() ?? Promise.resolve(null),
      ])
      setWispRunning(wisp.running)
      setInsyncRunning(insync.running)
      setInsyncMode(insync.mode)
      setBackendStatus(backend)
      if (gw) setGraphWispStatus(gw)
      if (wc) setWispCheckStatus(wc)
      if (mesh) setMeshStatus(mesh)
      setLastChecked(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
    } finally {
      setRefreshing(false)
    }
  }

  async function handleSyncMesh() {
    if (meshSyncing || !window.wisp.syncMeshApps) return
    setMeshSyncing(true)
    try {
      const next = await window.wisp.syncMeshApps()
      setMeshStatus(next)
    } finally {
      setMeshSyncing(false)
    }
  }

  async function handleRunOrchestrator(e: React.FormEvent) {
    e.preventDefault()
    const goal = orchestratorGoal.trim()
    if (!goal || orchestratorRunning || !window.wisp.orchestrateMesh) return
    setOrchestratorRunning(true)
    try {
      const res = await window.wisp.orchestrateMesh(goal)
      setOrchestratorResult(res)
    } finally {
      setOrchestratorRunning(false)
    }
  }

  async function handleToggleBackend() {
    if (backendBusy) return
    setBackendBusy(true)
    try {
      const next = backendStatus?.running
        ? await window.wisp.stopInsyncBackend()
        : await window.wisp.startInsyncBackend()
      setBackendStatus(next)
    } finally {
      setBackendBusy(false)
    }
  }

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault()
    const clean = nameInput.trim()
    if (!clean || savingName) return
    setSavingName(true)
    try {
      await window.wisp.updateSettings({ userName: clean })
      const updated = await window.wisp.getInsyncBackendStatus()
      setBackendStatus(updated)
    } finally {
      setSavingName(false)
    }
  }

  async function handleInstall(id: 'wisp-desktop' | 'insync-docs' | 'graph-wisp' | 'wisp-check') {
    if (launchingId) return
    setLaunchingId(id)
    setLaunchError(null)
    try {
      const updated = await window.wisp.installApp(id)
      if (updated.installedApps) setInstalledApps(updated.installedApps)
      const [backend, gw, wc] = await Promise.all([
        window.wisp.getInsyncBackendStatus(),
        window.wisp.getGraphWispStatus?.() ?? Promise.resolve(null),
        window.wisp.getWispCheckStatus?.() ?? Promise.resolve(null),
      ])
      setBackendStatus(backend)
      if (gw) setGraphWispStatus(gw)
      if (wc) setWispCheckStatus(wc)
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : 'Failed to install application')
    } finally {
      setLaunchingId(null)
    }
  }

  async function handleUninstall(id: 'wisp-desktop' | 'insync-docs' | 'graph-wisp' | 'wisp-check') {
    setOpenMenuId(null)
    const updated = await window.wisp.uninstallApp(id)
    if (updated.installedApps) setInstalledApps(updated.installedApps)
    const [wisp, insync, backend, gw, wc] = await Promise.all([
      window.wisp.getWispStatus(),
      window.wisp.getInsyncStatus(),
      window.wisp.getInsyncBackendStatus(),
      window.wisp.getGraphWispStatus?.() ?? Promise.resolve(null),
      window.wisp.getWispCheckStatus?.() ?? Promise.resolve(null),
    ])
    setWispRunning(wisp.running)
    setInsyncRunning(insync.running)
    setBackendStatus(backend)
    if (gw) setGraphWispStatus(gw)
    if (wc) setWispCheckStatus(wc)
  }

  async function handlePickFolder() {
    const next = await window.wisp.pickInsyncFolder()
    setBackendStatus(next)
  }

  async function handleSyncAgents() {
    const next = await window.wisp.syncInsyncAgents()
    setBackendStatus(next)
  }

  function copyText(key: string, text: string) {
    void navigator.clipboard.writeText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800)
  }

  function toggleProductMenu(productId: ProductId, e: MouseEvent<HTMLButtonElement>) {
    if (openMenuId === productId) {
      setOpenMenuId(null)
      return
    }
    const btnRect = e.currentTarget.getBoundingClientRect()
    const mainRect = mainRef.current?.getBoundingClientRect()
    const topBound = mainRect?.top ?? 48
    const bottomBound = mainRect?.bottom ?? window.innerHeight - 32
    const spaceAbove = btnRect.top - topBound
    const spaceBelow = bottomBound - btnRect.bottom
    const estimatedHeight = productId === 'insync-docs' ? 236 : 148

    if (spaceBelow >= estimatedHeight) {
      setMenuPlacement('down')
    } else if (spaceAbove >= estimatedHeight) {
      setMenuPlacement('up')
    } else {
      setMenuPlacement(spaceBelow >= spaceAbove ? 'down' : 'up')
    }
    setOpenMenuId(productId)
  }

  function renderCard(product: ProductItem) {
    const isRunning =
      (product.id === 'wisp-desktop' && wispRunning) ||
      (product.id === 'insync-docs' && insyncRunning) ||
      (product.id === 'graph-wisp' && Boolean(graphWispStatus?.running)) ||
      (product.id === 'wisp-check' && Boolean(wispCheckStatus?.running))
    const isLaunching = launchingId === product.id
    const isMenuOpen = openMenuId === product.id

    return (
      <div
        key={product.id}
        className={`wisp-glass-card wisp-transition relative flex flex-col justify-between rounded-xl p-5 hover:border-wisp-border-strong ${
          isMenuOpen ? 'z-20' : ''
        }`}
      >
        <div>
          <div className="mb-3.5 flex items-center justify-between gap-2 font-mono text-[11px]">
            <span className={product.installed ? 'text-sky-800 dark:text-sky-300' : 'text-wisp-text-muted'}>
              {product.versionLabel}
            </span>
            {product.rightUrl ? (
              <button
                type="button"
                onClick={() => void window.wisp.openExternal(product.rightUrl!)}
                title={`Open ${product.prefix} ${product.suffix} on GitHub`}
                aria-label={`Open ${product.prefix} ${product.suffix} on GitHub`}
                className="wisp-btn-subtle inline-flex items-center gap-1 px-2 py-0.5 font-sans text-[11px] font-medium text-wisp-text-secondary"
              >
                {product.rightLabel}
                <ArrowUpRight size={12} />
              </button>
            ) : (
              <span className="text-wisp-text-muted">{product.rightLabel}</span>
            )}
          </div>

          <div className="mb-3.5 flex items-center gap-3.5">
            <ProductIcon id={product.id} />
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold tracking-tight">
                <span className={product.accentText}>{product.prefix}</span>
                <span className="text-wisp-text">{product.suffix}</span>
              </h2>
              <p className="truncate text-xs text-wisp-text-secondary">{product.subtitle}</p>
            </div>
          </div>

          <div className="mb-3.5">
            {product.statusTone === 'running' ? (
              <span
                title="Application window is currently open"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-300"
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500 dark:bg-emerald-400" />
                {product.statusBadge}
              </span>
            ) : product.statusTone === 'ready' ? (
              <span
                title="Installed locally and ready to launch"
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-900 dark:text-amber-300"
              >
                <CheckCircle2 size={11} />
                {product.statusBadge}
              </span>
            ) : (
              <span
                title="In development for a future release"
                className="inline-flex items-center gap-1.5 rounded-full border border-wisp-border bg-wisp-hover px-2.5 py-0.5 text-[11px] font-medium text-wisp-text-secondary"
              >
                {product.statusBadge}
              </span>
            )}
          </div>

          <p className="mb-3.5 text-xs leading-relaxed text-wisp-text-secondary">{product.description}</p>

          {product.id === 'insync-docs' && insyncMode === 'bundled' && backendStatus?.dataDir ? (
            <div className="mb-4 space-y-1.5 rounded-lg border border-wisp-border bg-wisp-input px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void window.wisp.openPath(backendStatus.dataDir)}
                  title={`Open workspace & metadata folder in Finder: ${backendStatus.dataDir}`}
                  aria-label="Open InSync local workspace folder in Finder"
                  className="wisp-transition inline-flex min-w-0 items-center gap-1.5 text-left font-mono text-[11px] text-teal-800 underline decoration-teal-500/40 underline-offset-2 hover:text-teal-700 dark:text-teal-300 dark:hover:text-teal-200"
                >
                  <FolderOpen size={12} className="shrink-0" />
                  <span className="truncate">{backendStatus.dataDir}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handlePickFolder()}
                  title="Choose a different local workspace folder"
                  aria-label="Change InSync local workspace folder"
                  className="wisp-btn-subtle shrink-0 border border-wisp-border bg-wisp-surface px-2 py-0.5 text-[11px] font-medium text-wisp-text-secondary"
                >
                  Change
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-wisp-text-muted">
                <button
                  type="button"
                  onClick={() => void window.wisp.openPath(backendStatus.dataDir)}
                  className="hover:text-wisp-text underline decoration-dotted underline-offset-2"
                >
                  metadata-store.json
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => void window.wisp.openPath(backendStatus.snapshotsDir)}
                  className="hover:text-wisp-text underline decoration-dotted underline-offset-2"
                >
                  sync-snapshots/
                </button>
                <span>· persists on restart</span>
              </div>
            </div>
          ) : product.id === 'graph-wisp' && graphWispStatus?.dataDir ? (
            <div className="mb-4 space-y-1.5 rounded-lg border border-wisp-border bg-wisp-input px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void window.wisp.openPath(graphWispStatus.dataDir)}
                  title={`Open GraphWisp index folder in Finder: ${graphWispStatus.dataDir}`}
                  aria-label="Open GraphWisp local index folder in Finder"
                  className="wisp-transition inline-flex min-w-0 items-center gap-1.5 text-left font-mono text-[11px] text-orange-800 underline decoration-orange-500/40 underline-offset-2 hover:text-orange-700 dark:text-orange-300 dark:hover:text-orange-200"
                >
                  <FolderOpen size={12} className="shrink-0" />
                  <span className="truncate">{graphWispStatus.dataDir}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void window.wisp.pickGraphWispDataDir().then(setGraphWispStatus)}
                  title="Choose a different local storage folder"
                  aria-label="Change GraphWisp local index folder"
                  className="wisp-btn-subtle shrink-0 border border-wisp-border bg-wisp-surface px-2 py-0.5 text-[11px] font-medium text-wisp-text-secondary"
                >
                  Change
                </button>
              </div>
              <p className="font-mono text-[10px] text-wisp-text-muted">
                {graphWispStatus.graphCount} graph(s) indexed · {graphWispStatus.watchedGraphIds.length} watched
              </p>
            </div>
          ) : product.id === 'wisp-check' && wispCheckStatus?.dataDir ? (
            <div className="mb-4 space-y-1.5 rounded-lg border border-wisp-border bg-wisp-input px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void window.wisp.openPath(wispCheckStatus.dataDir)}
                  title={`Open WispCheck local dictionary & history folder in Finder: ${wispCheckStatus.dataDir}`}
                  aria-label="Open WispCheck local folder in Finder"
                  className="wisp-transition inline-flex min-w-0 items-center gap-1.5 text-left font-mono text-[11px] text-emerald-800 underline decoration-emerald-500/40 underline-offset-2 hover:text-emerald-700 dark:text-emerald-300 dark:hover:text-emerald-200"
                >
                  <FolderOpen size={12} className="shrink-0" />
                  <span className="truncate">{wispCheckStatus.dataDir}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void window.wisp.pickWispCheckDataDir().then(setWispCheckStatus)}
                  title="Choose a different local storage folder"
                  aria-label="Change WispCheck local folder"
                  className="wisp-btn-subtle shrink-0 border border-wisp-border bg-wisp-surface px-2 py-0.5 text-[11px] font-medium text-wisp-text-secondary"
                >
                  Change
                </button>
              </div>
              <p className="font-mono text-[10px] text-wisp-text-muted">
                {wispCheckStatus.dictionarySize.toLocaleString()} words · {wispCheckStatus.addonEnabledInInsync ? 'InSync Add-on Active' : 'InSync Add-on Off'} · {wispCheckStatus.systemReport?.ready ? 'Sys Req Met' : 'Check Sys'}
              </p>
            </div>
          ) : (
            <p className="mb-4 font-mono text-[11px] text-wisp-text-muted">{product.meta}</p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {product.installed ? (
            <>
              <button
                type="button"
                onClick={() => void handleLaunch(product.id)}
                disabled={isLaunching}
                title={isRunning ? `Bring ${product.prefix} ${product.suffix} window to front` : `Launch ${product.prefix} ${product.suffix}`}
                aria-label={isRunning ? `Focus ${product.prefix} ${product.suffix}` : `Launch ${product.prefix} ${product.suffix}`}
                className="wisp-btn-primary wisp-pressable h-9 flex-1 rounded-lg px-4 text-xs font-semibold"
              >
                {isLaunching
                  ? 'Launching...'
                  : isRunning
                    ? `Focus ${product.id === 'wisp-desktop' || product.id === 'wisp-check' ? `${product.prefix}${product.suffix}` : product.prefix}`
                    : `Launch ${product.id === 'wisp-desktop' || product.id === 'wisp-check' ? `${product.prefix}${product.suffix}` : product.prefix}`}
              </button>
              <div className="relative" data-more-menu={product.id}>
                <button
                  type="button"
                  onClick={(e) => toggleProductMenu(product.id, e)}
                  title="More actions"
                  aria-label={`More actions for ${product.prefix} ${product.suffix}`}
                  aria-haspopup="menu"
                  aria-expanded={isMenuOpen}
                  className="wisp-btn-subtle wisp-pressable grid h-9 w-9 place-items-center rounded-lg border border-wisp-border bg-wisp-surface text-wisp-text-secondary"
                >
                  <MoreHorizontal size={15} />
                </button>
                {isMenuOpen ? (
                  <div
                    role="menu"
                    aria-label={`${product.prefix} ${product.suffix} actions`}
                    className={`wisp-glass-popover absolute right-0 z-30 max-h-60 w-56 overflow-y-auto rounded-lg p-1 ${
                      menuPlacement === 'up' ? 'bottom-11' : 'top-11'
                    }`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleLaunch(product.id)}
                      className="wisp-btn-subtle flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-wisp-text"
                    >
                      <Sparkles size={13} className={product.accentText} />
                      {isRunning ? 'Focus Window' : 'Launch App'}
                    </button>
                    {product.id === 'insync-docs' ? (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null)
                            setMcpModalOpen(true)
                          }}
                          className="wisp-btn-subtle flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-teal-800 dark:text-teal-300"
                        >
                          <Server size={13} />
                          Local MCP Server Setup
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void handleLaunch('insync-docs', 'bundled')}
                          className="wisp-btn-subtle flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-wisp-text-secondary"
                        >
                          <span className="inline-flex items-center gap-2">
                            <HardDrive size={13} className="text-teal-800 dark:text-teal-300" />
                            Use Bundled Build
                          </span>
                          {insyncMode === 'bundled' ? <Check size={12} className="text-teal-800 dark:text-teal-300" /> : null}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void handleLaunch('insync-docs', 'live')}
                          className="wisp-btn-subtle flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-wisp-text-secondary"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Globe size={13} className="text-sky-800 dark:text-sky-300" />
                            Use Live (app.insyncdocs.com)
                          </span>
                          {insyncMode === 'live' ? <Check size={12} className="text-sky-800 dark:text-sky-300" /> : null}
                        </button>
                      </>
                    ) : null}
                    {isRunning ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleCloseApp(product.id)}
                        className="wisp-btn-subtle flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-rose-800 dark:text-rose-300"
                      >
                        <Power size={13} />
                        Close Window
                      </button>
                    ) : null}
                    {(product.id === 'wisp-desktop' || product.id === 'insync-docs' || product.id === 'graph-wisp' || product.id === 'wisp-check') ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleUninstall(product.id as 'wisp-desktop' | 'insync-docs' | 'graph-wisp' | 'wisp-check')}
                        className="wisp-btn-subtle flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-rose-800 dark:text-rose-300"
                      >
                        <Power size={13} />
                        Uninstall from Suite
                      </button>
                    ) : null}
                    {product.rightUrl ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuId(null)
                          void window.wisp.openExternal(product.rightUrl!)
                        }}
                        className="wisp-btn-subtle flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-wisp-text-secondary"
                      >
                        <ExternalLink size={13} />
                        Open GitHub
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </>
          ) : (product.id === 'wisp-desktop' || product.id === 'insync-docs' || product.id === 'graph-wisp' || product.id === 'wisp-check') ? (
            <button
              type="button"
              onClick={() => void handleInstall(product.id as 'wisp-desktop' | 'insync-docs' | 'graph-wisp' | 'wisp-check')}
              disabled={isLaunching}
              title={`Install ${product.prefix} ${product.suffix} locally`}
              className="wisp-btn-primary wisp-pressable h-9 w-full rounded-lg px-4 text-xs font-semibold"
            >
              {isLaunching ? 'Installing...' : `Install ${product.id === 'wisp-desktop' || product.id === 'wisp-check' ? `${product.prefix}${product.suffix}` : product.prefix}`}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPreviewProduct(product)}
              title={`View planned capabilities for ${product.prefix} ${product.suffix}`}
              aria-label={`Coming soon — view details for ${product.prefix} ${product.suffix}`}
              className="wisp-btn-subtle wisp-pressable h-9 w-full rounded-lg border border-wisp-border bg-wisp-surface px-4 text-xs font-medium text-wisp-text-secondary"
            >
              Coming Soon · View Details
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="wisp-window flex h-full w-full flex-col select-none">
      {/* Top macOS Titlebar */}
      <header className="drag-region wisp-glass-chrome flex h-12 shrink-0 items-center gap-3 border-b pl-20 pr-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex shrink-0 items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-sm bg-wisp-accent" />
            <span className="text-sm font-semibold tracking-wide text-wisp-text">Wisp Suite</span>
          </div>
          <span className="truncate text-xs font-medium text-wisp-text-muted">Local Mac Apps</span>
        </div>

        <div className="no-drag ml-auto flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMeshModalOpen(true)}
            title="Inspect Wisp Local MCP Hub, app-to-app mesh, and thin orchestrator"
            aria-label={`Wisp Local MCP Hub: ${meshStatus?.running ? `port ${meshStatus.port} online` : 'offline'}`}
            className="wisp-btn-subtle wisp-pressable inline-flex h-7 items-center gap-1.5 rounded-full border border-wisp-border bg-wisp-surface px-2.5 font-mono text-[11px] font-medium text-wisp-text-secondary"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                meshStatus?.running ? 'bg-indigo-500 dark:bg-indigo-400' : 'bg-wisp-text-muted'
              }`}
            />
            Hub {meshStatus?.running ? `:${meshStatus.port}` : 'Offline'}
          </button>
          <button
            type="button"
            onClick={() => setMcpModalOpen(true)}
            title="Inspect local InSync backend and MCP server settings"
            aria-label={`Local MCP Server status: ${backendStatus?.mcp.running ? 'port 4002 online' : 'offline'}`}
            className="wisp-btn-subtle wisp-pressable inline-flex h-7 items-center gap-1.5 rounded-full border border-wisp-border bg-wisp-surface px-2.5 font-mono text-[11px] font-medium text-wisp-text-secondary"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                backendStatus?.mcp.running ? 'animate-pulse bg-emerald-500 dark:bg-emerald-400' : 'bg-wisp-text-muted'
              }`}
            />
            MCP {backendStatus?.mcp.running ? ':4002' : 'Offline'}
          </button>
          <span className="whitespace-nowrap font-mono text-[11px] text-wisp-text-muted">
            macOS · {installedProducts.length} apps installed
          </span>
          <button
            type="button"
            onClick={() => void window.wisp.openExternal(WISP_GITHUB_URL)}
            title="Open Wisp OmniGlass repository on GitHub"
            aria-label="Open Wisp OmniGlass on GitHub"
            className="wisp-btn-subtle wisp-pressable inline-flex h-7 items-center gap-1 rounded-md border border-wisp-border bg-wisp-surface px-2.5 text-[11px] font-medium text-wisp-text-secondary"
          >
            GitHub
            <ArrowUpRight size={12} />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main ref={mainRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5">
        {launchError ? (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-800 dark:text-rose-200"
          >
            <span className="min-w-0 flex-1">{launchError}</span>
            <button
              type="button"
              onClick={() => setLaunchError(null)}
              title="Dismiss error"
              aria-label="Dismiss launch error"
              className="wisp-btn-subtle grid h-6 w-6 shrink-0 place-items-center rounded-md text-rose-800 dark:text-rose-300"
            >
              <X size={14} />
            </button>
          </div>
        ) : null}

        {bannerVisible ? (
          <div className="wisp-glass-card mb-5 flex flex-wrap items-center gap-3 rounded-xl px-4 py-2.5">
            <span className="shrink-0 rounded-md bg-wisp-accent-soft px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-wisp-accent">
              SUITE
            </span>
            <p className="min-w-0 flex-1 text-xs text-wisp-text-secondary">
              Wisp OmniGlass 0.2.0 and InSync Docs are installed and ready to launch on macOS.
            </p>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleLaunch('insync-docs')}
                title={insyncRunning ? 'Focus InSync Docs window' : 'Launch InSync Docs'}
                aria-label={insyncRunning ? 'Focus InSync' : 'Open InSync'}
                className="wisp-btn-subtle wisp-pressable h-8 rounded-lg border border-wisp-border bg-wisp-surface px-3 text-xs font-medium text-wisp-text"
              >
                {insyncRunning ? 'Focus InSync' : 'Open InSync'}
              </button>
              <button
                type="button"
                onClick={() => void handleLaunch('wisp-desktop')}
                title={wispRunning ? 'Focus Wisp OmniGlass browser' : 'Launch Wisp OmniGlass browser'}
                aria-label={wispRunning ? 'Focus Wisp OmniGlass' : 'Launch Wisp OmniGlass'}
                className="wisp-btn-primary wisp-pressable h-8 rounded-lg px-3.5 text-xs font-semibold"
              >
                {wispRunning ? 'Focus Wisp OmniGlass' : 'Launch Wisp OmniGlass'}
              </button>
              <button
                type="button"
                onClick={() => setBannerVisible(false)}
                title="Dismiss welcome banner"
                aria-label="Dismiss welcome banner"
                className="wisp-btn-subtle grid h-7 w-7 place-items-center rounded-md text-wisp-text-muted"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        ) : null}

        {/* Toolbar */}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            title="Refresh app and local backend status"
            aria-label="Refresh status"
            className="wisp-btn-subtle wisp-pressable grid h-8 w-8 place-items-center rounded-lg border border-wisp-border bg-wisp-surface text-wisp-text-secondary"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          </button>

          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-2">
              <span className="font-mono text-[10px] font-medium tracking-wider text-wisp-text-muted">SORT</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'featured' | 'name' | 'status')}
                title="Sort apps"
                aria-label="Sort apps"
                className="wisp-input h-8 rounded-lg px-2.5 text-xs"
              >
                <option value="featured">Featured</option>
                <option value="name">Name (A–Z)</option>
                <option value="status">Status</option>
              </select>
            </label>

            <div className="relative">
              <Search
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-wisp-text-muted"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search apps"
                aria-label="Search apps"
                title="Filter apps by name or description"
                className="wisp-input h-8 w-48 rounded-lg pl-8 pr-7 text-xs"
              />
              {search.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('')
                    searchInputRef.current?.focus()
                  }}
                  title="Clear search"
                  aria-label="Clear search"
                  className="wisp-btn-subtle absolute right-1 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-wisp-text-muted"
                >
                  <X size={12} />
                </button>
              ) : null}
            </div>

            <div
              role="group"
              aria-label="View layout"
              className="flex rounded-lg border border-wisp-border bg-wisp-surface p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                title="Grid view"
                aria-label="Grid view"
                aria-pressed={viewMode === 'grid'}
                className={`wisp-transition wisp-pressable grid h-7 w-7 place-items-center rounded-md ${
                  viewMode === 'grid'
                    ? 'bg-wisp-accent-solid text-white shadow-sm'
                    : 'text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text'
                }`}
              >
                <LayoutGrid size={14} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                title="List view"
                aria-label="List view"
                aria-pressed={viewMode === 'list'}
                className={`wisp-transition wisp-pressable grid h-7 w-7 place-items-center rounded-md ${
                  viewMode === 'list'
                    ? 'bg-wisp-accent-solid text-white shadow-sm'
                    : 'text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text'
                }`}
              >
                <List size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Empty Search State */}
        {!hasMatches ? (
          <div className="wisp-glass-card my-4 flex flex-col items-center justify-center rounded-xl p-8 text-center">
            <div className="mb-3 grid h-10 w-10 place-items-center rounded-full border border-wisp-border bg-wisp-hover text-wisp-text-muted">
              <Search size={18} />
            </div>
            <h3 className="mb-1 text-sm font-semibold text-wisp-text">No apps match "{search.trim()}"</h3>
            <p className="mb-4 max-w-xs text-xs text-wisp-text-secondary">
              Try searching for Wisp OmniGlass, InSync, PDF, or Graph, or clear your search filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('')
                searchInputRef.current?.focus()
              }}
              title="Reset search filter"
              className="wisp-btn-primary wisp-pressable h-8 rounded-lg px-4 text-xs font-medium"
            >
              Clear search
            </button>
          </div>
        ) : null}

        {/* Installed Section */}
        {installedProducts.length > 0 ? (
          <section className="mb-6">
            <div className="mb-2.5 flex items-center justify-between px-0.5">
              <span className="font-mono text-[11px] font-semibold tracking-wider text-wisp-text-muted">
                INSTALLED APPS
              </span>
              <span className="font-mono text-[11px] text-wisp-text-muted">{installedProducts.length} ready</span>
            </div>
            <div
              className={
                viewMode === 'grid'
                  ? 'grid grid-cols-1 gap-4 md:grid-cols-2'
                  : 'flex flex-col gap-3'
              }
            >
              {installedProducts.map((p) => renderCard(p))}
            </div>
          </section>
        ) : null}

        {/* Coming Soon Section */}
        {upcomingProducts.length > 0 ? (
          <section>
            <div className="mb-2.5 flex items-center justify-between px-0.5">
              <span className="font-mono text-[11px] font-semibold tracking-wider text-wisp-text-muted">
                COMING SOON
              </span>
              <span className="font-mono text-[11px] text-wisp-text-muted">{upcomingProducts.length} planned</span>
            </div>
            <div
              className={
                viewMode === 'grid'
                  ? 'grid grid-cols-1 gap-4 md:grid-cols-2'
                  : 'flex flex-col gap-3'
              }
            >
              {upcomingProducts.map((p) => renderCard(p))}
            </div>
          </section>
        ) : null}
      </main>

      {/* Footer Status Bar */}
      <footer className="wisp-glass-chrome flex h-8 shrink-0 items-center justify-between border-t px-6 font-mono text-[11px] text-wisp-text-muted">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="truncate">Checked {lastChecked}</span>
          <span>·</span>
          <span className="truncate">Wisp Suite · macOS</span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            onClick={() => void window.wisp.openExternal(INSYNC_GITHUB_URL)}
            title="Open InSync Docs repository on GitHub"
            className="wisp-btn-subtle inline-flex items-center gap-1 px-1.5 py-0.5 font-sans text-[11px] font-medium text-wisp-text-secondary"
          >
            InSync <ArrowUpRight size={11} />
          </button>
          <button
            type="button"
            onClick={() => void window.wisp.openExternal(WISP_GITHUB_URL)}
            title="Open Wisp OmniGlass repository on GitHub"
            className="wisp-btn-subtle inline-flex items-center gap-1 px-1.5 py-0.5 font-sans text-[11px] font-medium text-wisp-text-secondary"
          >
            Wisp OmniGlass <ArrowUpRight size={11} />
          </button>
        </div>
      </footer>

      {/* Coming Soon Preview Modal */}
      {previewProduct ? (
        <div
          className="fixed inset-0 z-30 grid place-items-center bg-slate-950/35 p-4 dark:bg-black/55"
          onClick={() => setPreviewProduct(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="preview-modal-title"
            className="wisp-glass-modal max-h-[calc(100vh-2.5rem)] w-full max-w-md overflow-y-auto rounded-xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <ProductIcon id={previewProduct.id} />
                <div className="min-w-0">
                  <h3 id="preview-modal-title" className="truncate text-base font-semibold">
                    <span className={previewProduct.accentText}>{previewProduct.prefix}</span>
                    <span className="text-wisp-text">{previewProduct.suffix}</span>
                  </h3>
                  <p className="truncate font-mono text-[11px] text-wisp-text-muted">
                    {previewProduct.eta ?? 'Coming Soon'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewProduct(null)}
                title="Close modal (Esc)"
                aria-label="Close modal"
                className="wisp-btn-subtle grid h-7 w-7 shrink-0 place-items-center rounded-md border border-wisp-border text-wisp-text-secondary"
              >
                <X size={14} />
              </button>
            </div>

            <p className="mb-4 text-xs leading-relaxed text-wisp-text-secondary">{previewProduct.description}</p>

            {previewProduct.highlights ? (
              <div className="mb-5 space-y-2 rounded-lg border border-wisp-border bg-wisp-surface p-3">
                <div className="font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">
                  PLANNED CAPABILITIES
                </div>
                {previewProduct.highlights.map((item) => (
                  <div key={item} className="flex items-start gap-2 text-xs text-wisp-text-secondary">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-wisp-accent" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => setPreviewProduct(null)}
              className="wisp-btn-primary wisp-pressable h-9 w-full rounded-lg text-xs font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      ) : null}

      {/* First-Run Name Prompt (when no app metadata exists yet) */}
      {backendStatus?.needsProfileSetup ? (
        <div className="fixed inset-0 z-40 grid place-items-center bg-slate-950/35 p-4 dark:bg-black/55">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="first-run-title"
            onSubmit={(e) => void handleSaveName(e)}
            className="wisp-glass-modal max-h-[calc(100vh-2.5rem)] w-full max-w-sm overflow-y-auto rounded-xl p-5"
          >
            <div className="mb-1.5 flex items-center gap-2">
              <span className="h-2 w-2 rounded-sm bg-wisp-accent" />
              <h3 id="first-run-title" className="text-sm font-semibold text-wisp-text">
                Welcome to Wisp Suite
              </h3>
            </div>
            <p className="mb-4 text-xs leading-relaxed text-wisp-text-secondary">
              No local workspace metadata was found yet. Enter your name to personalize your local InSync workspaces.
            </p>
            <label className="mb-4 block">
              <span className="mb-1.5 block font-mono text-[10px] font-medium tracking-wider text-wisp-text-muted">
                YOUR NAME
              </span>
              <input
                type="text"
                required
                autoFocus
                placeholder="e.g. Uday"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                aria-label="Your name"
                className="wisp-input h-9 w-full rounded-lg px-3 text-xs"
              />
            </label>
            <button
              type="submit"
              disabled={savingName || !nameInput.trim()}
              className="wisp-btn-primary wisp-pressable h-9 w-full rounded-lg text-xs font-semibold"
            >
              {savingName ? 'Saving...' : 'Continue'}
            </button>
          </form>
        </div>
      ) : null}

      {/* Local InSync Backend + MCP Server Modal */}
      {mcpModalOpen && backendStatus ? (
        <div
          className="fixed inset-0 z-30 grid place-items-center bg-slate-950/35 p-4 dark:bg-black/55"
          onClick={() => setMcpModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mcp-modal-title"
            className="wisp-glass-modal max-h-[calc(100vh-2.5rem)] w-full max-w-lg overflow-y-auto rounded-xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-wisp-border pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <Server size={16} className="shrink-0 text-teal-800 dark:text-teal-300" />
                <div className="min-w-0">
                  <h3 id="mcp-modal-title" className="truncate text-sm font-semibold text-wisp-text">
                    InSync Local Backend &amp; MCP Server
                  </h3>
                  <p className="text-[11px] text-wisp-text-secondary">
                    100% local runtime — no AWS required. Connect Claude, Codex, or Cursor.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMcpModalOpen(false)}
                title="Close modal (Esc)"
                aria-label="Close MCP Server modal"
                className="wisp-btn-subtle grid h-7 w-7 shrink-0 place-items-center rounded-md border border-wisp-border text-wisp-text-secondary"
              >
                <X size={14} />
              </button>
            </div>

            {/* Service Status Grid */}
            <div className="mb-4 grid grid-cols-3 gap-2.5">
              {(
                [
                  { label: 'API (Python)', state: backendStatus.api },
                  { label: 'SYNC (Rust)', state: backendStatus.sync },
                  { label: 'MCP (Node)', state: backendStatus.mcp },
                ] as const
              ).map(({ label, state }) => (
                <div key={label} className="rounded-lg border border-wisp-border bg-wisp-surface p-2.5">
                  <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-wisp-text-muted">
                    <span>{label}</span>
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        state.running ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-wisp-text-muted'
                      }`}
                    />
                  </div>
                  <div className="font-mono text-xs font-semibold text-wisp-text">
                    :{state.port} · {state.running ? 'Online' : 'Stopped'}
                  </div>
                  {state.error ? <div className="mt-1 text-[10px] text-rose-800 dark:text-rose-300">{state.error}</div> : null}
                </div>
              ))}
            </div>

            {/* Workspace Data Folder & Persistence Paths */}
            <div className="mb-4 space-y-2 rounded-lg border border-wisp-border bg-wisp-surface p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-medium tracking-wider text-wisp-text-muted">
                  LOCAL WORKSPACE & METADATA STORAGE
                </span>
                <button
                  type="button"
                  onClick={() => void handlePickFolder()}
                  title="Choose a different local workspace folder"
                  className="wisp-btn-subtle px-1.5 py-0.5 text-[11px] font-medium text-teal-800 dark:text-teal-300"
                >
                  Change Folder
                </button>
              </div>
              <button
                type="button"
                onClick={() => void window.wisp.openPath(backendStatus.dataDir)}
                title="Open workspace folder in Finder"
                className="wisp-transition inline-flex w-full items-center gap-1.5 text-left font-mono text-[11px] text-teal-800 underline decoration-teal-500/40 underline-offset-2 hover:text-teal-700 dark:text-teal-300 dark:hover:text-teal-200"
              >
                <FolderOpen size={12} className="shrink-0" />
                <span className="truncate">{backendStatus.dataDir}</span>
              </button>
              <div className="space-y-1 border-t border-wisp-border pt-2 font-mono text-[10px] text-wisp-text-muted">
                <div className="flex items-center justify-between gap-2">
                  <span>Metadata & Workspaces:</span>
                  <span className="truncate text-wisp-text-secondary">{backendStatus.metadataFile}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Document Content (CRDT):</span>
                  <span className="truncate text-wisp-text-secondary">{backendStatus.snapshotsDir}</span>
                </div>
              </div>
            </div>

            {/* MCP Endpoint + Token */}
            <div className="mb-4 space-y-2 rounded-lg border border-wisp-border bg-wisp-surface p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-medium tracking-wider text-wisp-text-muted">
                  MCP STREAMABLE HTTP URL
                </span>
                <button
                  type="button"
                  onClick={() => copyText('url', backendStatus.mcpUrl)}
                  title="Copy MCP Streamable HTTP URL"
                  aria-label="Copy MCP URL"
                  className="wisp-btn-subtle inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] font-medium text-teal-800 dark:text-teal-300"
                >
                  {copiedKey === 'url' ? <Check size={11} /> : <Copy size={11} />}
                  {copiedKey === 'url' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div className="font-mono text-xs text-wisp-text">{backendStatus.mcpUrl}</div>

              <div className="mt-2 flex items-center justify-between gap-2 border-t border-wisp-border pt-2">
                <span className="font-mono text-[10px] font-medium tracking-wider text-wisp-text-muted">
                  LOCAL BEARER TOKEN
                </span>
                <button
                  type="button"
                  onClick={() => copyText('token', backendStatus.token)}
                  title="Copy local bearer token"
                  aria-label="Copy bearer token"
                  className="wisp-btn-subtle inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] font-medium text-teal-800 dark:text-teal-300"
                >
                  {copiedKey === 'token' ? <Check size={11} /> : <Copy size={11} />}
                  {copiedKey === 'token' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div className="truncate font-mono text-xs text-wisp-text-secondary">{backendStatus.token}</div>
            </div>

            {/* General Agent Auto-Discovery */}
            <div className="mb-4 space-y-2 rounded-lg border border-wisp-border bg-wisp-surface p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-medium tracking-wider text-wisp-text-muted">
                  GENERAL AGENT DISCOVERY (THIS COMPUTER)
                </span>
                <button
                  type="button"
                  onClick={() => void handleSyncAgents()}
                  title="Register local InSync MCP across all detected agents on this Mac"
                  className="wisp-btn-subtle px-1.5 py-0.5 text-[11px] font-medium text-teal-800 dark:text-teal-300"
                >
                  Sync Agents
                </button>
              </div>
              <div className="font-mono text-[10px] text-wisp-text-muted">
                Discovery file:{' '}
                <span className="text-wisp-text-secondary">
                  {backendStatus.discovery?.manifestPaths?.[0] ?? '~/.insync/discovery.json'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                {(backendStatus.discovery?.agents ?? []).filter((a) => a.detected).map((agent) => (
                  <div
                    key={agent.id}
                    className="flex items-center justify-between gap-2 rounded border border-wisp-border bg-wisp-input px-2 py-1 text-[11px]"
                    title={agent.note || agent.configPath}
                  >
                    <span className="truncate font-medium text-wisp-text">{agent.name}</span>
                    <span
                      className={`shrink-0 font-mono text-[10px] ${
                        agent.configured
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {agent.configured ? 'Synced' : agent.autoSyncSupported ? 'Ready' : 'URL'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Agent Config JSON */}
            <div className="mb-4 rounded-lg border border-wisp-border bg-wisp-surface p-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-medium tracking-wider text-wisp-text-muted">
                  CLAUDE / CODEX / CURSOR MCP CONFIG
                </span>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      'json',
                      JSON.stringify(
                        {
                          mcpServers: {
                            insync: {
                              url: backendStatus.mcpUrl,
                              headers: { Authorization: `Bearer ${backendStatus.token}` },
                            },
                          },
                        },
                        null,
                        2,
                      ),
                    )
                  }
                  title="Copy MCP JSON configuration"
                  aria-label="Copy MCP JSON config"
                  className="wisp-btn-subtle inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] font-medium text-teal-800 dark:text-teal-300"
                >
                  {copiedKey === 'json' ? <Check size={11} /> : <Copy size={11} />}
                  {copiedKey === 'json' ? 'Copied JSON' : 'Copy JSON'}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-md border border-wisp-border bg-wisp-input p-2.5 font-mono text-[11px] leading-relaxed text-wisp-text-secondary">
{JSON.stringify(
  {
    mcpServers: {
      insync: {
        url: backendStatus.mcpUrl,
        headers: { Authorization: `Bearer ${backendStatus.token}` },
      },
    },
  },
  null,
  2,
)}
              </pre>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleToggleBackend()}
                disabled={backendBusy}
                className={`wisp-transition wisp-pressable h-9 flex-1 rounded-lg text-xs font-semibold disabled:opacity-50 ${
                  backendStatus.running
                    ? 'border border-rose-500/40 bg-rose-500/15 text-rose-800 hover:bg-rose-500/25 dark:text-rose-200'
                    : 'wisp-btn-primary'
                }`}
              >
                {backendBusy
                  ? 'Working...'
                  : backendStatus.running
                    ? 'Stop Local Backend & MCP'
                    : 'Start Local Backend & MCP'}
              </button>
              <button
                type="button"
                onClick={() => setMcpModalOpen(false)}
                className="wisp-btn-subtle wisp-pressable h-9 rounded-lg border border-wisp-border bg-wisp-surface px-4 text-xs font-medium text-wisp-text"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Wisp Local MCP Hub & App Mesh Modal */}
      {meshModalOpen && meshStatus ? (
        <div
          className="fixed inset-0 z-30 grid place-items-center bg-slate-950/35 p-4 dark:bg-black/55"
          onClick={() => setMeshModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mesh-modal-title"
            className="wisp-glass-modal max-h-[calc(100vh-2.5rem)] w-full max-w-xl overflow-y-auto rounded-xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-wisp-border pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <Network size={16} className="shrink-0 text-indigo-700 dark:text-indigo-300" />
                <div className="min-w-0">
                  <h3 id="mesh-modal-title" className="truncate text-sm font-semibold text-wisp-text">
                    Wisp Local MCP Hub &amp; App Mesh
                  </h3>
                  <p className="text-[11px] text-wisp-text-secondary">
                    Every Wisp-hosted app connects locally over MCP + Direct API ({meshStatus.toolCount} tools ready).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMeshModalOpen(false)}
                title="Close modal (Esc)"
                aria-label="Close Wisp Mesh Hub modal"
                className="wisp-btn-subtle grid h-7 w-7 shrink-0 place-items-center rounded-md border border-wisp-border text-wisp-text-secondary"
              >
                <X size={14} />
              </button>
            </div>

            {/* Unified Endpoints */}
            <div className="mb-4 space-y-2 rounded-lg border border-wisp-border bg-wisp-surface p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-medium tracking-wider text-wisp-text-muted">
                  UNIFIED WISP MCP ENDPOINT
                </span>
                <button
                  type="button"
                  onClick={() => copyText('mesh-url', meshStatus.mcpUrl)}
                  className="wisp-btn-subtle inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] font-medium text-indigo-700 dark:text-indigo-300"
                >
                  {copiedKey === 'mesh-url' ? <Check size={11} /> : <Copy size={11} />}
                  {copiedKey === 'mesh-url' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div className="font-mono text-xs text-wisp-text">{meshStatus.mcpUrl}</div>

              <div className="flex items-center justify-between gap-2 border-t border-wisp-border pt-2">
                <span className="font-mono text-[10px] font-medium tracking-wider text-wisp-text-muted">
                  DIRECT API BRIDGE BASE
                </span>
                <button
                  type="button"
                  onClick={() => copyText('mesh-api', `${meshStatus.baseUrl}/api/bridge/<appId>`)}
                  className="wisp-btn-subtle inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] font-medium text-indigo-700 dark:text-indigo-300"
                >
                  {copiedKey === 'mesh-api' ? <Check size={11} /> : <Copy size={11} />}
                  {copiedKey === 'mesh-api' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div className="font-mono text-[11px] text-wisp-text-secondary">
                {meshStatus.baseUrl}/api/bridge/&lt;appId&gt;/…
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-wisp-border pt-2">
                <span className="font-mono text-[10px] font-medium tracking-wider text-wisp-text-muted">
                  MESH BEARER TOKEN
                </span>
                <button
                  type="button"
                  onClick={() => copyText('mesh-token', meshStatus.token)}
                  className="wisp-btn-subtle inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] font-medium text-indigo-700 dark:text-indigo-300"
                >
                  {copiedKey === 'mesh-token' ? <Check size={11} /> : <Copy size={11} />}
                  {copiedKey === 'mesh-token' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div className="truncate font-mono text-[11px] text-wisp-text-secondary">{meshStatus.token}</div>
            </div>

            {/* Hosted Apps */}
            <div className="mb-4 rounded-lg border border-wisp-border bg-wisp-surface p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-medium tracking-wider text-wisp-text-muted">
                  HOSTED APPS ON MESH ({meshStatus.apps.length})
                </span>
                <button
                  type="button"
                  onClick={() => void handleSyncMesh()}
                  disabled={meshSyncing}
                  className="wisp-btn-subtle inline-flex items-center gap-1 px-2 py-0.5 font-mono text-[10px] font-medium text-indigo-700 dark:text-indigo-300 disabled:opacity-50"
                >
                  <RefreshCw size={10} className={meshSyncing ? 'animate-spin' : ''} />
                  {meshSyncing ? 'Syncing…' : 'Sync Tools'}
                </button>
              </div>
              <div className="space-y-2">
                {meshStatus.apps.map((hosted) => (
                  <div
                    key={hosted.id}
                    className="rounded-md border border-wisp-border bg-wisp-input px-2.5 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-medium text-wisp-text">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            hosted.status === 'running' ? 'bg-emerald-500' : 'bg-wisp-text-muted'
                          }`}
                        />
                        <span>{hosted.name}</span>
                        <span className="font-mono text-[10px] text-wisp-text-muted">({hosted.id})</span>
                      </div>
                      <span className="font-mono text-[10px] text-wisp-text-secondary">
                        {hosted.toolCount} tools
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-wisp-text-muted">
                      {hosted.directApiUrl ? <span>API: {hosted.directApiUrl}</span> : null}
                      {hosted.mcpUrl ? <span>MCP: {hosted.mcpUrl}</span> : null}
                    </div>
                    {hosted.syncError ? (
                      <div className="mt-1 text-[10px] text-rose-700 dark:text-rose-300">{hosted.syncError}</div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            {/* Thin Model Orchestrator */}
            <form onSubmit={(e) => void handleRunOrchestrator(e)} className="mb-4 rounded-lg border border-wisp-border bg-wisp-surface p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-medium tracking-wider text-wisp-text-muted">
                  THIN MODEL ORCHESTRATOR
                </span>
                <span className="font-mono text-[10px] text-wisp-text-muted">
                  Routes across local, direct API &amp; MCP
                </span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={orchestratorGoal}
                  onChange={(e) => setOrchestratorGoal(e.target.value)}
                  placeholder="e.g. List hosted apps and check InSync documents…"
                  aria-label="Orchestrator goal"
                  className="wisp-input h-8 flex-1 rounded-lg px-2.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={orchestratorRunning || !orchestratorGoal.trim()}
                  className="wisp-btn-primary wisp-pressable inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold disabled:opacity-50"
                >
                  <Play size={11} />
                  {orchestratorRunning ? 'Running…' : 'Run'}
                </button>
              </div>
              {orchestratorResult ? (
                <div className="mt-2.5 space-y-2 rounded-md border border-wisp-border bg-wisp-input p-2.5 text-xs">
                  {orchestratorResult.error ? (
                    <div className="text-rose-700 dark:text-rose-300">{orchestratorResult.error}</div>
                  ) : (
                    <div className="whitespace-pre-wrap leading-relaxed text-wisp-text">
                      {orchestratorResult.answer || '(No final text returned)'}
                    </div>
                  )}
                  {orchestratorResult.steps.length > 0 ? (
                    <div className="space-y-1 border-t border-wisp-border pt-2 font-mono text-[10px] text-wisp-text-muted">
                      {orchestratorResult.steps.map((s, idx) => (
                        <div key={`${s.tool}-${idx}`} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            #{s.step} {s.tool} ({s.appId} · {s.transport})
                          </span>
                          <span>{s.ok ? `${s.durationMs}ms` : 'err'}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </form>

            <div className="flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() =>
                  copyText(
                    'mesh-json',
                    JSON.stringify(
                      {
                        mcpServers: {
                          'wisp-hub': {
                            url: meshStatus.mcpUrl,
                            headers: { Authorization: `Bearer ${meshStatus.token}` },
                          },
                        },
                      },
                      null,
                      2,
                    ),
                  )
                }
                className="wisp-btn-subtle wisp-pressable inline-flex h-9 items-center gap-1.5 rounded-lg border border-wisp-border bg-wisp-surface px-3.5 text-xs font-medium text-wisp-text"
              >
                {copiedKey === 'mesh-json' ? <Check size={12} /> : <Copy size={12} />}
                {copiedKey === 'mesh-json' ? 'Copied Hub JSON' : 'Copy Hub MCP JSON'}
              </button>
              <button
                type="button"
                onClick={() => setMeshModalOpen(false)}
                className="wisp-btn-primary wisp-pressable h-9 rounded-lg px-5 text-xs font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
