import { useEffect, useMemo, useState } from 'react'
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
  Power,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  X,
} from 'lucide-react'
import type { InsyncBackendStatus } from '../../electron/insyncBackend'

type ProductId = 'wisp-desktop' | 'insync-docs' | 'pdf-wisp' | 'graph-wisp'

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
      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-md border border-indigo-400/30 bg-gradient-to-br from-indigo-500/25 via-zinc-900 to-sky-500/20 shadow-inner">
        <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none">
          <path
            d="M16 4C10.477 4 6 8.477 6 14v11.5c0 .7.8 1.1 1.35.65L10.5 23.5l2.75 2.5a1 1 0 0 0 1.35 0L16 24.7l1.4 1.3a1 1 0 0 0 1.35 0l2.75-2.5 3.15 2.65c.55.45 1.35.05 1.35-.65V14c0-5.523-4.477-10-10-10Z"
            stroke="#A5B4FC"
            strokeWidth="1.75"
            fill="rgba(129, 140, 248, 0.16)"
          />
          <circle cx="12.5" cy="14" r="1.5" fill="#E0E7FF" />
          <circle cx="19.5" cy="14" r="1.5" fill="#E0E7FF" />
        </svg>
      </div>
    )
  }

  if (id === 'insync-docs') {
    return (
      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-md border border-teal-400/30 bg-gradient-to-br from-teal-500/25 via-zinc-900 to-sky-500/20 shadow-inner">
        <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none">
          <rect
            x="6"
            y="6"
            width="13"
            height="16"
            rx="2"
            stroke="#5EEAD4"
            strokeWidth="1.75"
            fill="rgba(45, 212, 191, 0.14)"
          />
          <rect
            x="13"
            y="10"
            width="13"
            height="16"
            rx="2"
            stroke="#7DD3FC"
            strokeWidth="1.75"
            fill="rgba(56, 189, 248, 0.14)"
          />
          <path d="M16.5 16h6M16.5 20h4" stroke="#E0F2FE" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </div>
    )
  }

  if (id === 'pdf-wisp') {
    return (
      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-md border border-sky-400/30 bg-gradient-to-br from-sky-500/25 via-zinc-900 to-cyan-500/15 shadow-inner">
        <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none">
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

  return (
    <div className="grid h-11 w-11 shrink-0 place-items-center rounded-md border border-orange-400/30 bg-gradient-to-br from-orange-500/25 via-zinc-900 to-rose-500/15 shadow-inner">
      <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none">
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
  const [backendStatus, setBackendStatus] = useState<InsyncBackendStatus | null>(null)
  const [backendBusy, setBackendBusy] = useState(false)
  const [mcpModalOpen, setMcpModalOpen] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [launchingId, setLaunchingId] = useState<ProductId | null>(null)
  const [bannerVisible, setBannerVisible] = useState(true)
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState<'featured' | 'name' | 'status'>('featured')
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')
  const [openMenuId, setOpenMenuId] = useState<ProductId | null>(null)
  const [previewProduct, setPreviewProduct] = useState<ProductItem | null>(null)
  const [launchError, setLaunchError] = useState<string | null>(null)
  const [nameInput, setNameInput] = useState('')
  const [savingName, setSavingName] = useState(false)
  const [lastChecked, setLastChecked] = useState('Just now')

  useEffect(() => {
    void window.wisp.getWispStatus().then((s) => setWispRunning(s.running))
    void window.wisp.getInsyncStatus().then((s) => {
      setInsyncRunning(s.running)
      setInsyncMode(s.mode)
    })
    void window.wisp.getInsyncBackendStatus().then(setBackendStatus)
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
    return () => {
      offWisp()
      offInsync()
      offBackend()
    }
  }, [])

  const products = useMemo<ProductItem[]>(() => {
    const items: ProductItem[] = [
      {
        id: 'wisp-desktop',
        prefix: 'Wisp',
        suffix: 'Desktop',
        accentText: 'text-indigo-400',
        subtitle: 'Invisible AI overlay, voice & Codex',
        versionLabel: 'v0.2.0',
        rightLabel: 'GITHUB',
        rightUrl: WISP_GITHUB_URL,
        statusBadge: wispRunning ? 'RUNNING' : 'INSTALLED',
        statusTone: wispRunning ? 'running' : 'ready',
        description:
          'Floating, screen-capture-invisible Mac overlay with ChatGPT, Claude, Gemini, Perplexity, Whisper & Codex CLI.',
        meta: 'Local Electron runtime · macOS',
        installed: true,
      },
      {
        id: 'insync-docs',
        prefix: 'InSync',
        suffix: 'Docs',
        accentText: 'text-teal-400',
        subtitle: 'Collaborative AI document space',
        versionLabel: insyncMode === 'live' ? 'LIVE · WEB' : 'v1.0.0 · LOCAL',
        rightLabel: 'GITHUB',
        rightUrl: INSYNC_GITHUB_URL,
        statusBadge: insyncRunning ? 'RUNNING' : 'INSTALLED',
        statusTone: insyncRunning ? 'running' : 'ready',
        description:
          'Humans and AI agents edit the same live CRDT document together with Rich Text, Markdown, MCP & audit trail.',
        meta: insyncMode === 'live' ? 'Connected to app.insyncdocs.com' : 'Bundled macOS desktop build',
        installed: true,
      },
      {
        id: 'pdf-wisp',
        prefix: 'PDF',
        suffix: 'Wisp',
        accentText: 'text-sky-400',
        subtitle: 'PDF converter & OCR studio',
        versionLabel: 'COMING SOON',
        rightLabel: 'LOCAL',
        statusBadge: 'COMING SOON',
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
        accentText: 'text-orange-400',
        subtitle: 'Document knowledge graph',
        versionLabel: 'COMING SOON',
        rightLabel: 'LOCAL',
        statusBadge: 'COMING SOON',
        statusTone: 'soon',
        description:
          'Turn local folders, PDFs, and notes into an interactive, citation-backed entity and concept graph.',
        meta: 'Status: In development',
        installed: false,
        eta: 'Planned · Local Semantic Index',
        highlights: [
          'Auto-extract concepts, citations, and cross-document links',
          'Interactive visual graph canvas with instant search',
          'Private local index stored on disk',
        ],
      },
    ]

    const q = search.trim().toLowerCase()
    const filtered = q
      ? items.filter(
          (p) =>
            `${p.prefix}${p.suffix}`.toLowerCase().includes(q) ||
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
  }, [search, sortBy, wispRunning, insyncRunning, insyncMode])

  const installedProducts = products.filter((p) => p.installed)
  const upcomingProducts = products.filter((p) => !p.installed)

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
    }
  }

  async function handleRefresh() {
    const [wisp, insync, backend] = await Promise.all([
      window.wisp.getWispStatus(),
      window.wisp.getInsyncStatus(),
      window.wisp.getInsyncBackendStatus(),
    ])
    setWispRunning(wisp.running)
    setInsyncRunning(insync.running)
    setInsyncMode(insync.mode)
    setBackendStatus(backend)
    setLastChecked(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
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

  async function handlePickFolder() {
    const next = await window.wisp.pickInsyncFolder()
    setBackendStatus(next)
  }

  function copyText(key: string, text: string) {
    void navigator.clipboard.writeText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800)
  }

  function renderCard(product: ProductItem, idx: number, total: number) {
    const isRunning =
      (product.id === 'wisp-desktop' && wispRunning) || (product.id === 'insync-docs' && insyncRunning)
    const isLaunching = launchingId === product.id
    const borderClasses =
      viewMode === 'grid'
        ? idx < total - 1
          ? 'border-b border-white/10 md:border-b-0 md:border-r'
          : ''
        : idx < total - 1
          ? 'border-b border-white/10'
          : ''

    return (
      <div
        key={product.id}
        className={`relative flex flex-col justify-between p-5 transition hover:bg-white/[0.02] ${borderClasses}`}
      >
        <div>
          <div className="mb-4 flex items-center justify-between font-mono text-[11px]">
            <span className={product.installed ? 'text-sky-400' : 'text-zinc-500'}>{product.versionLabel}</span>
            {product.rightUrl ? (
              <button
                onClick={() => void window.wisp.openExternal(product.rightUrl!)}
                className="inline-flex items-center gap-1 text-zinc-400 transition hover:text-white"
              >
                {product.rightLabel}
                <ArrowUpRight size={11} />
              </button>
            ) : (
              <span className="text-zinc-600">{product.rightLabel}</span>
            )}
          </div>

          <div className="mb-4 flex items-center gap-3.5">
            <ProductIcon id={product.id} />
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold tracking-tight">
                <span className={product.accentText}>{product.prefix}</span>
                <span className="text-white">{product.suffix}</span>
              </h2>
              <p className="truncate text-xs text-zinc-400">{product.subtitle}</p>
            </div>
          </div>

          <div className="mb-4">
            {product.statusTone === 'running' ? (
              <span className="inline-flex items-center gap-1.5 border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-emerald-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                {product.statusBadge}
              </span>
            ) : product.statusTone === 'ready' ? (
              <span className="inline-flex items-center gap-1.5 border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-amber-300">
                <CheckCircle2 size={10} />
                {product.statusBadge}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 border border-white/15 bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-zinc-400">
                {product.statusBadge}
              </span>
            )}
          </div>

          <p className="mb-3 text-xs leading-relaxed text-zinc-300">{product.description}</p>
          {product.id === 'insync-docs' && insyncMode === 'bundled' && backendStatus?.dataDir ? (
            <div className="mb-4 flex items-center justify-between gap-2 border border-white/10 bg-[#0b0b0e] px-2.5 py-1.5">
              <button
                onClick={() => void window.wisp.openPath(backendStatus.dataDir)}
                title="Open workspace data folder in Finder"
                className="inline-flex min-w-0 items-center gap-1.5 text-left font-mono text-[10px] text-teal-300 underline decoration-teal-400/40 underline-offset-2 transition hover:text-teal-200"
              >
                <FolderOpen size={11} className="shrink-0" />
                <span className="truncate">{backendStatus.dataDir}</span>
              </button>
              <button
                onClick={() => void handlePickFolder()}
                className="shrink-0 border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] text-zinc-300 transition hover:border-white/25 hover:text-white"
              >
                CHANGE
              </button>
            </div>
          ) : (
            <p className="mb-5 font-mono text-[11px] text-zinc-500">{product.meta}</p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {product.installed ? (
            <>
              <button
                onClick={() => void handleLaunch(product.id)}
                disabled={isLaunching}
                className="h-9 flex-1 bg-white px-4 font-mono text-[11px] font-bold tracking-wider text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
              >
                {isLaunching
                  ? 'LAUNCHING...'
                  : isRunning
                    ? `FOCUS ${product.prefix.toUpperCase()}`
                    : `LAUNCH ${product.prefix.toUpperCase()}`}
              </button>
              <div className="relative">
                <button
                  onClick={() => setOpenMenuId((prev) => (prev === product.id ? null : product.id))}
                  title="More actions"
                  className="grid h-9 w-9 place-items-center border border-white/15 bg-[#121216] text-zinc-300 transition hover:border-white/30 hover:text-white"
                >
                  <MoreHorizontal size={15} />
                </button>
                {openMenuId === product.id ? (
                  <div className="absolute bottom-11 right-0 z-20 w-52 border border-white/15 bg-[#141419] py-1 shadow-2xl">
                    <button
                      onClick={() => void handleLaunch(product.id)}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
                    >
                      <Sparkles size={13} className={product.accentText} />
                      {isRunning ? 'Focus Window' : 'Launch App'}
                    </button>
                    {product.id === 'insync-docs' ? (
                      <>
                        <button
                          onClick={() => {
                            setOpenMenuId(null)
                            setMcpModalOpen(true)
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-teal-300 hover:bg-white/10"
                        >
                          <Server size={13} />
                          Local MCP Server Setup
                        </button>
                        <button
                          onClick={() => void handleLaunch('insync-docs', 'bundled')}
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-zinc-300 hover:bg-white/10"
                        >
                          <HardDrive size={13} className="text-teal-400" />
                          Use Bundled Build {insyncMode === 'bundled' ? '✓' : ''}
                        </button>
                        <button
                          onClick={() => void handleLaunch('insync-docs', 'live')}
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-zinc-300 hover:bg-white/10"
                        >
                          <Globe size={13} className="text-sky-400" />
                          Use Live (app.insyncdocs.com) {insyncMode === 'live' ? '✓' : ''}
                        </button>
                      </>
                    ) : null}
                    {isRunning ? (
                      <button
                        onClick={() => void handleCloseApp(product.id)}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-rose-300 hover:bg-white/10"
                      >
                        <Power size={13} />
                        Close Window
                      </button>
                    ) : null}
                    {product.rightUrl ? (
                      <button
                        onClick={() => {
                          setOpenMenuId(null)
                          void window.wisp.openExternal(product.rightUrl!)
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-zinc-300 hover:bg-white/10"
                      >
                        <ExternalLink size={13} />
                        Open GitHub
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <button
              onClick={() => setPreviewProduct(product)}
              className="h-9 w-full border border-white/15 bg-[#121216] px-4 font-mono text-[11px] font-semibold tracking-wider text-zinc-300 transition hover:border-white/30 hover:bg-white/[0.04] hover:text-white"
            >
              COMING SOON · VIEW DETAILS
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full w-full flex-col bg-[#09090b] text-zinc-100 select-none">
      {/* Top macOS Titlebar */}
      <header className="drag-region flex h-12 shrink-0 items-center border-b border-white/10 bg-[#0b0b0e] pl-20 pr-5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-sm bg-indigo-400" />
            <span className="text-sm font-bold tracking-[0.14em] text-white">WISP SUITE</span>
          </div>
          <span className="text-[11px] font-medium tracking-[0.18em] text-zinc-500">LOCAL MAC APPS</span>
        </div>

        <div className="ml-auto flex items-center gap-3">
          <button
            onClick={() => setMcpModalOpen(true)}
            className="no-drag inline-flex items-center gap-1.5 border border-white/10 bg-[#121216] px-2.5 py-1 font-mono text-[11px] text-zinc-300 transition hover:border-white/25 hover:text-white"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                backendStatus?.mcp.running ? 'animate-pulse bg-emerald-400' : 'bg-zinc-500'
              }`}
            />
            MCP {backendStatus?.mcp.running ? ':4002' : 'OFFLINE'}
          </button>
          <span className="font-mono text-[11px] text-zinc-500">MACOS · 2 APPS INSTALLED</span>
          <button
            onClick={() => void window.wisp.openExternal(WISP_GITHUB_URL)}
            className="no-drag inline-flex items-center gap-1 rounded border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] text-zinc-300 transition hover:border-white/25 hover:text-white"
          >
            GITHUB
            <ArrowUpRight size={12} />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5">
        {launchError ? (
          <div className="mb-4 flex items-center justify-between border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
            <span>{launchError}</span>
            <button onClick={() => setLaunchError(null)} className="text-rose-300 hover:text-white">
              <X size={14} />
            </button>
          </div>
        ) : null}

        {bannerVisible ? (
          <div className="mb-5 flex items-center gap-3 border border-white/10 bg-[#101014] px-4 py-2.5">
            <span className="rounded-sm bg-sky-500 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-zinc-950">
              SUITE
            </span>
            <p className="text-xs text-zinc-200">
              Wisp Desktop 0.2.0 and InSync Docs are installed and ready to launch on macOS.
            </p>
            <div className="ml-auto flex items-center gap-3">
              <button
                onClick={() => void handleLaunch('insync-docs')}
                className="border border-white/15 bg-[#15151a] px-3 py-1.5 font-mono text-[11px] font-semibold tracking-wider text-zinc-200 transition hover:border-white/30 hover:text-white"
              >
                {insyncRunning ? 'FOCUS INSYNC' : 'OPEN INSYNC'}
              </button>
              <button
                onClick={() => void handleLaunch('wisp-desktop')}
                className="bg-white px-4 py-1.5 font-mono text-[11px] font-bold tracking-wider text-zinc-950 transition hover:bg-zinc-200"
              >
                {wispRunning ? 'FOCUS WISP' : 'LAUNCH WISP'}
              </button>
              <button
                onClick={() => setBannerVisible(false)}
                title="Dismiss banner"
                className="p-1 text-zinc-500 transition hover:text-zinc-200"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        ) : null}

        {/* Toolbar */}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <button
            onClick={() => void handleRefresh()}
            title="Refresh status"
            className="grid h-8 w-8 place-items-center border border-white/10 bg-[#111115] text-zinc-400 transition hover:border-white/25 hover:text-white"
          >
            <RefreshCw size={14} />
          </button>

          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] tracking-widest text-zinc-500">SORT</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'featured' | 'name' | 'status')}
                className="h-8 border border-white/10 bg-[#111115] px-2.5 text-xs text-zinc-200 outline-none focus:border-white/30"
              >
                <option value="featured">Featured</option>
                <option value="name">Name (A–Z)</option>
                <option value="status">Status</option>
              </select>
            </div>

            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search apps"
                className="h-8 w-44 border border-white/10 bg-[#111115] pl-8 pr-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-white/30"
              />
            </div>

            <div className="flex border border-white/10 bg-[#111115]">
              <button
                onClick={() => setViewMode('grid')}
                title="Grid view"
                className={`grid h-8 w-8 place-items-center transition ${
                  viewMode === 'grid' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <LayoutGrid size={14} />
              </button>
              <button
                onClick={() => setViewMode('list')}
                title="List view"
                className={`grid h-8 w-8 place-items-center transition ${
                  viewMode === 'list' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <List size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Installed Section */}
        {installedProducts.length > 0 ? (
          <section className="mb-6">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold tracking-[0.18em] text-zinc-500">
                INSTALLED APPS
              </span>
              <span className="font-mono text-[10px] text-zinc-600">{installedProducts.length} READY</span>
            </div>
            <div
              className={
                viewMode === 'grid'
                  ? 'grid grid-cols-1 border border-white/10 bg-[#0d0d10] md:grid-cols-2'
                  : 'flex flex-col border border-white/10 bg-[#0d0d10]'
              }
            >
              {installedProducts.map((p, idx) => renderCard(p, idx, installedProducts.length))}
            </div>
          </section>
        ) : null}

        {/* Coming Soon Section */}
        {upcomingProducts.length > 0 ? (
          <section>
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold tracking-[0.18em] text-zinc-500">
                COMING SOON
              </span>
              <span className="font-mono text-[10px] text-zinc-600">{upcomingProducts.length} PLANNED</span>
            </div>
            <div
              className={
                viewMode === 'grid'
                  ? 'grid grid-cols-1 border border-white/10 bg-[#0d0d10] md:grid-cols-2'
                  : 'flex flex-col border border-white/10 bg-[#0d0d10]'
              }
            >
              {upcomingProducts.map((p, idx) => renderCard(p, idx, upcomingProducts.length))}
            </div>
          </section>
        ) : null}
      </main>

      {/* Footer Status Bar */}
      <footer className="flex h-8 shrink-0 items-center justify-between border-t border-white/10 bg-[#0b0b0e] px-6 font-mono text-[10px] tracking-wider text-zinc-500">
        <div className="flex items-center gap-3">
          <span>CHECKED {lastChecked.toUpperCase()}</span>
          <span>·</span>
          <span>WISP SUITE · MACOS</span>
        </div>
        <div className="flex items-center gap-4">
          <button
            onClick={() => void window.wisp.openExternal(INSYNC_GITHUB_URL)}
            className="inline-flex items-center gap-1 text-zinc-400 transition hover:text-white"
          >
            INSYNC <ArrowUpRight size={11} />
          </button>
          <button
            onClick={() => void window.wisp.openExternal(WISP_GITHUB_URL)}
            className="inline-flex items-center gap-1 text-zinc-400 transition hover:text-white"
          >
            WISP-DESKTOP <ArrowUpRight size={11} />
          </button>
        </div>
      </footer>

      {/* Coming Soon Preview Modal */}
      {previewProduct ? (
        <div
          className="fixed inset-0 z-30 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setPreviewProduct(null)}
        >
          <div
            className="w-full max-w-md border border-white/15 bg-[#111115] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <ProductIcon id={previewProduct.id} />
                <div>
                  <h3 className="text-base font-bold">
                    <span className={previewProduct.accentText}>{previewProduct.prefix}</span>
                    <span className="text-white">{previewProduct.suffix}</span>
                  </h3>
                  <p className="font-mono text-[10px] tracking-wider text-zinc-400">
                    {previewProduct.eta ?? 'COMING SOON'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setPreviewProduct(null)}
                className="grid h-7 w-7 place-items-center border border-white/10 text-zinc-400 hover:text-white"
              >
                <X size={14} />
              </button>
            </div>

            <p className="mb-4 text-xs leading-relaxed text-zinc-300">{previewProduct.description}</p>

            {previewProduct.highlights ? (
              <div className="mb-5 space-y-2 border border-white/10 bg-[#0b0b0e] p-3">
                <div className="font-mono text-[10px] tracking-wider text-zinc-500">PLANNED CAPABILITIES</div>
                {previewProduct.highlights.map((item) => (
                  <div key={item} className="flex items-start gap-2 text-xs text-zinc-300">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 bg-zinc-400" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            ) : null}

            <button
              onClick={() => setPreviewProduct(null)}
              className="h-9 w-full bg-white font-mono text-[11px] font-bold tracking-wider text-zinc-950 transition hover:bg-zinc-200"
            >
              CLOSE
            </button>
          </div>
        </div>
      ) : null}

      {/* First-Run Name Prompt (when no app metadata exists yet) */}
      {backendStatus?.needsProfileSetup ? (
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={(e) => void handleSaveName(e)}
            className="w-full max-w-sm border border-white/15 bg-[#111115] p-5 shadow-2xl"
          >
            <div className="mb-1 flex items-center gap-2">
              <span className="h-2 w-2 rounded-sm bg-indigo-400" />
              <h3 className="font-mono text-xs font-bold tracking-[0.14em] text-white">
                WELCOME TO WISP SUITE
              </h3>
            </div>
            <p className="mb-4 text-xs leading-relaxed text-zinc-400">
              No local workspace metadata was found yet. Enter your name to personalize your local InSync workspaces.
            </p>
            <label className="mb-4 block">
              <span className="mb-1.5 block font-mono text-[10px] tracking-wider text-zinc-400">YOUR NAME</span>
              <input
                type="text"
                required
                autoFocus
                placeholder="e.g. Uday"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="h-9 w-full border border-white/15 bg-[#09090b] px-3 text-xs text-white outline-none focus:border-indigo-400"
              />
            </label>
            <button
              type="submit"
              disabled={savingName || !nameInput.trim()}
              className="h-9 w-full bg-white font-mono text-[11px] font-bold tracking-wider text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
            >
              {savingName ? 'SAVING...' : 'CONTINUE'}
            </button>
          </form>
        </div>
      ) : null}

      {/* Local InSync Backend + MCP Server Modal */}
      {mcpModalOpen && backendStatus ? (
        <div
          className="fixed inset-0 z-30 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setMcpModalOpen(false)}
        >
          <div
            className="w-full max-w-lg border border-white/15 bg-[#111115] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <Server size={16} className="text-teal-400" />
                <div>
                  <h3 className="font-mono text-xs font-bold tracking-[0.14em] text-white">
                    INSYNC LOCAL BACKEND & MCP SERVER
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    100% local runtime — no AWS required. Connect Claude, Codex, or Cursor.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setMcpModalOpen(false)}
                className="grid h-7 w-7 place-items-center border border-white/10 text-zinc-400 hover:text-white"
              >
                <X size={14} />
              </button>
            </div>

            {/* Service Status Grid */}
            <div className="mb-4 grid grid-cols-3 gap-2">
              {(
                [
                  { label: 'API (Python)', state: backendStatus.api },
                  { label: 'SYNC (Rust)', state: backendStatus.sync },
                  { label: 'MCP (Node)', state: backendStatus.mcp },
                ] as const
              ).map(({ label, state }) => (
                <div key={label} className="border border-white/10 bg-[#0b0b0e] p-2.5">
                  <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-zinc-400">
                    <span>{label}</span>
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        state.running ? 'bg-emerald-400' : 'bg-zinc-600'
                      }`}
                    />
                  </div>
                  <div className="font-mono text-xs font-semibold text-white">
                    :{state.port} · {state.running ? 'ONLINE' : 'STOPPED'}
                  </div>
                  {state.error ? <div className="mt-1 text-[10px] text-rose-400">{state.error}</div> : null}
                </div>
              ))}
            </div>

            {/* Workspace Data Folder */}
            <div className="mb-4 border border-white/10 bg-[#0b0b0e] p-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-mono text-[10px] tracking-wider text-zinc-400">LOCAL WORKSPACE FOLDER</span>
                <button
                  onClick={() => void handlePickFolder()}
                  className="font-mono text-[10px] text-teal-400 hover:text-teal-300"
                >
                  CHANGE FOLDER
                </button>
              </div>
              <button
                onClick={() => void window.wisp.openPath(backendStatus.dataDir)}
                className="inline-flex w-full items-center gap-1.5 text-left font-mono text-[11px] text-teal-300 underline decoration-teal-400/40 underline-offset-2 hover:text-teal-200"
              >
                <FolderOpen size={12} className="shrink-0" />
                <span className="truncate">{backendStatus.dataDir}</span>
              </button>
            </div>

            {/* MCP Endpoint + Token */}
            <div className="mb-4 space-y-2 border border-white/10 bg-[#0b0b0e] p-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] tracking-wider text-zinc-400">MCP STREAMABLE HTTP URL</span>
                <button
                  onClick={() => copyText('url', backendStatus.mcpUrl)}
                  className="inline-flex items-center gap-1 font-mono text-[10px] text-teal-400 hover:text-teal-300"
                >
                  {copiedKey === 'url' ? <Check size={11} /> : <Copy size={11} />}
                  {copiedKey === 'url' ? 'COPIED' : 'COPY'}
                </button>
              </div>
              <div className="font-mono text-xs text-zinc-200">{backendStatus.mcpUrl}</div>

              <div className="mt-2 flex items-center justify-between pt-2 border-t border-white/5">
                <span className="font-mono text-[10px] tracking-wider text-zinc-400">LOCAL BEARER TOKEN</span>
                <button
                  onClick={() => copyText('token', backendStatus.token)}
                  className="inline-flex items-center gap-1 font-mono text-[10px] text-teal-400 hover:text-teal-300"
                >
                  {copiedKey === 'token' ? <Check size={11} /> : <Copy size={11} />}
                  {copiedKey === 'token' ? 'COPIED' : 'COPY'}
                </button>
              </div>
              <div className="truncate font-mono text-xs text-zinc-300">{backendStatus.token}</div>
            </div>

            {/* Agent Config JSON */}
            <div className="mb-4 border border-white/10 bg-[#0b0b0e] p-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-mono text-[10px] tracking-wider text-zinc-400">
                  CLAUDE / CODEX / CURSOR MCP CONFIG
                </span>
                <button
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
                  className="inline-flex items-center gap-1 font-mono text-[10px] text-teal-400 hover:text-teal-300"
                >
                  {copiedKey === 'json' ? <Check size={11} /> : <Copy size={11} />}
                  {copiedKey === 'json' ? 'COPIED JSON' : 'COPY JSON'}
                </button>
              </div>
              <pre className="overflow-x-auto font-mono text-[10px] leading-relaxed text-zinc-300">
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

            <div className="flex items-center gap-2">
              <button
                onClick={() => void handleToggleBackend()}
                disabled={backendBusy}
                className={`h-9 flex-1 font-mono text-[11px] font-bold tracking-wider transition disabled:opacity-50 ${
                  backendStatus.running
                    ? 'border border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                    : 'bg-white text-zinc-950 hover:bg-zinc-200'
                }`}
              >
                {backendBusy
                  ? 'WORKING...'
                  : backendStatus.running
                    ? 'STOP LOCAL BACKEND & MCP'
                    : 'START LOCAL BACKEND & MCP'}
              </button>
              <button
                onClick={() => setMcpModalOpen(false)}
                className="h-9 border border-white/15 bg-[#15151a] px-4 font-mono text-[11px] font-semibold tracking-wider text-zinc-300 hover:text-white"
              >
                DONE
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
