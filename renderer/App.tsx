import { useEffect, useRef, useState } from 'react'
import { AudioControls } from './components/AudioControls'
import { BrowserPane } from './components/BrowserPane'
import { BrowserHost } from './components/BrowserHost'
import { CodexPanel } from './components/CodexPanel'
import { IntensityOverlay } from './components/IntensityOverlay'
import { Settings } from './components/Settings'
import {
  Camera,
  CameraOff,
  Check,
  ChevronDown,
  Columns2,
  Copy,
  Layers,
  LayoutGrid,
  MousePointerClick,
  SlidersHorizontal,
  Smartphone,
  X,
} from 'lucide-react'
import { useAudio } from './hooks/useAudio'
import { useSettings } from './hooks/useSettings'
import type { RemoteInfo, ServiceId, Settings as SettingsType } from './types'

type ActivePane = ServiceId | 'codex'

const DEFAULT_PROVIDERS: Array<{ id: ServiceId; label: string }> = [
  { id: 'chatgpt', label: 'ChatGPT' },
  { id: 'claude', label: 'Claude' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'perplexity', label: 'Perplexity' },
]

export default function App() {
  if (!window.wisp) {
    return (
      <div className="wisp-window wisp-window-opaque grid h-full place-items-center rounded-xl border border-wisp-border p-4 text-center text-sm text-wisp-text">
        Wisp OmniGlass preload API is unavailable. Restart Electron with npm run dev.
      </div>
    )
  }

  const { settings, updateSettings } = useSettings()
  const [activePane, setActivePane] = useState<ActivePane>('chatgpt')
  const hasInitializedPaneRef = useRef(false)
  const optimisticService = activePane === 'codex' ? settings?.defaultService : activePane
  const audio = useAudio(optimisticService, activePane !== 'codex')
  const activePaneRef = useRef<ActivePane>('chatgpt')
  const codexOnRef = useRef(false)
  const codexPendingRef = useRef(false)
  const captureTimerRef = useRef<number | null>(null)
  const splitMenuRef = useRef<HTMLDivElement | null>(null)
  const remoteMenuRef = useRef<HTMLDivElement | null>(null)

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [intensityOpen, setIntensityOpen] = useState(true)
  const [liveOpacity, setLiveOpacity] = useState<number | null>(null)
  const [shotPending, setShotPending] = useState(false)
  const [shotCurrentPending, setShotCurrentPending] = useState(false)
  const [splitActive, setSplitActive] = useState(false)
  const [splitMenuOpen, setSplitMenuOpen] = useState(false)
  const [remoteMenuOpen, setRemoteMenuOpen] = useState(false)
  const [remoteInfo, setRemoteInfo] = useState<RemoteInfo | null>(null)
  const [copiedRemote, setCopiedRemote] = useState<string | null>(null)
  const [addProviderOpen, setAddProviderOpen] = useState(false)
  const [newProviderName, setNewProviderName] = useState('')
  const [newProviderUrl, setNewProviderUrl] = useState('')
  const [codexOn, setCodexOn] = useState(false)
  const [codexPending, setCodexPending] = useState(false)
  const [whisperTranscript, setWhisperTranscript] = useState('')
  const [clickThrough, setClickThrough] = useState(false)
  const [capturePulse, setCapturePulse] = useState(false)

  useEffect(() => {
    document.title = 'Wisp OmniGlass'
  }, [])

  useEffect(() => {
    if (typeof settings?.opacity === 'number') {
      setLiveOpacity(settings.opacity)
    }
  }, [settings?.opacity])

  useEffect(() => {
    if (settings?.defaultService && !hasInitializedPaneRef.current) {
      hasInitializedPaneRef.current = true
      setActivePane(settings.defaultService === 'codex' ? 'chatgpt' : settings.defaultService)
    }
  }, [settings?.defaultService])

  useEffect(() => {
    activePaneRef.current = activePane
    void window.wisp.setCodexActive(activePane === 'codex')
  }, [activePane])

  const overlayCoversBrowser =
    activePane === 'codex' ||
    intensityOpen ||
    settingsOpen ||
    addProviderOpen ||
    splitMenuOpen ||
    remoteMenuOpen

  useEffect(() => {
    if (!settings) return
    void window.wisp.setBrowserVisible(!overlayCoversBrowser)
  }, [overlayCoversBrowser, settings])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      if (settingsOpen) {
        e.preventDefault()
        setSettingsOpen(false)
      } else if (addProviderOpen) {
        e.preventDefault()
        setAddProviderOpen(false)
      } else if (splitMenuOpen) {
        e.preventDefault()
        setSplitMenuOpen(false)
      } else if (remoteMenuOpen) {
        e.preventDefault()
        setRemoteMenuOpen(false)
      } else if (intensityOpen) {
        e.preventDefault()
        setIntensityOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [settingsOpen, addProviderOpen, splitMenuOpen, remoteMenuOpen, intensityOpen])

  useEffect(() => {
    if (!splitMenuOpen && !remoteMenuOpen) return
    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node | null
      if (!target) return
      if (splitMenuOpen && splitMenuRef.current && !splitMenuRef.current.contains(target)) {
        setSplitMenuOpen(false)
      }
      if (remoteMenuOpen && remoteMenuRef.current && !remoteMenuRef.current.contains(target)) {
        setRemoteMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', onPointerDown)
    return () => window.removeEventListener('mousedown', onPointerDown)
  }, [splitMenuOpen, remoteMenuOpen])

  useEffect(() => {
    void window.wisp.getRemoteInfo().then(setRemoteInfo)
    const offRemote = window.wisp.on('remote-status', (info) => setRemoteInfo(info as RemoteInfo))
    const offOpen = window.wisp.on('open-settings', () => setSettingsOpen(true))
    const offService = window.wisp.on('remote-service-changed', (service) => {
      hasInitializedPaneRef.current = true
      setActivePane(service as ServiceId)
      void window.wisp.setCodexActive(false)
      void updateSettings({ defaultService: service as ServiceId })
    })
    const offOpenCodex = window.wisp.on('remote-open-codex', () => {
      hasInitializedPaneRef.current = true
      setActivePane('codex')
      void window.wisp.setCodexActive(true)
    })
    const offClickThrough = window.wisp.on('click-through-changed', (enabled) => {
      setClickThrough(Boolean(enabled))
    })
    const offScreenshotTaken = window.wisp.onScreenshotTaken(() => {
      setCapturePulse(true)
      if (captureTimerRef.current !== null) {
        window.clearTimeout(captureTimerRef.current)
      }
      captureTimerRef.current = window.setTimeout(() => {
        setCapturePulse(false)
        captureTimerRef.current = null
      }, 900)
    })
    const offShot = window.wisp.on('trigger-take-screenshot', () => void takeScreenshot())
    const offShotCurrent = window.wisp.on('trigger-take-screenshot-current', () => void takeScreenshotCurrent())
    const offMic = window.wisp.on('toggle-mic', () => {
      if (activePaneRef.current === 'codex') void toggleCodexTranscribe()
    })
    const offMicCurrent = window.wisp.on('toggle-mic-current', () => {
      if (activePaneRef.current === 'codex') void toggleCodexTranscribe()
    })
    const offTranscript = window.wisp.on('transcript-update', (text) => {
      const t = text as string
      const lastLine = t.split('\n').filter(Boolean).at(-1) ?? ''
      setWhisperTranscript(lastLine)
    })
    return () => {
      offRemote()
      offOpen()
      offService()
      offOpenCodex()
      offClickThrough()
      offScreenshotTaken()
      offShot()
      offShotCurrent()
      offMic()
      offMicCurrent()
      offTranscript()
      if (captureTimerRef.current !== null) {
        window.clearTimeout(captureTimerRef.current)
      }
    }
  }, [updateSettings])

  if (!settings) {
    return (
      <div className="wisp-window wisp-window-opaque grid h-full w-full place-items-center rounded-xl border border-wisp-border text-xs text-wisp-text-muted">
        Loading Wisp OmniGlass…
      </div>
    )
  }

  const effectiveOpacity = liveOpacity ?? settings.opacity
  const isOpaque = effectiveOpacity >= 0.99

  function handleIntensityChange(nextOpacity: number) {
    const clamped = Math.min(1, Math.max(0.1, nextOpacity))
    setLiveOpacity(clamped)
    void patchSettings({ opacity: clamped })
  }

  const allProviders = [
    ...DEFAULT_PROVIDERS,
    ...(settings.customProviders ?? []).map((p) => ({ id: p.id as ServiceId, label: p.label })),
  ]
  const splitProviders =
    settings.splitProviders && settings.splitProviders.length >= 2
      ? settings.splitProviders
      : (['chatgpt', 'gemini'] as ServiceId[])

  async function changeService(service: ServiceId) {
    hasInitializedPaneRef.current = true
    setIntensityOpen(false)
    setActivePane(service)
    await window.wisp.setCodexActive(false)
    await updateSettings({ defaultService: service })
  }

  async function openCodex() {
    hasInitializedPaneRef.current = true
    setActivePane('codex')
    await window.wisp.setCodexActive(true)
  }

  async function patchSettings(patch: Partial<SettingsType>) {
    if (patch.defaultService !== undefined) {
      hasInitializedPaneRef.current = true
      setActivePane(patch.defaultService === 'codex' ? 'chatgpt' : patch.defaultService)
    }
    await updateSettings(patch)
  }

  async function takeScreenshot() {
    if (shotPending) return
    setShotPending(true)
    try {
      if (activePaneRef.current === 'codex') await window.wisp.screenshotCodex()
      else await window.wisp.takeScreenshot()
    } finally {
      setShotPending(false)
    }
  }

  async function toggleSplit() {
    const next = !splitActive
    setSplitActive(next)
    if (next && activePane === 'codex') {
      hasInitializedPaneRef.current = true
      setActivePane(splitProviders[0])
      await window.wisp.setCodexActive(false)
    }
    await window.wisp.setSplitMode(next, splitProviders)
  }

  async function toggleSplitProvider(id: ServiceId) {
    const exists = splitProviders.includes(id)
    let next: ServiceId[]
    if (exists) {
      if (splitProviders.length <= 2) return
      next = splitProviders.filter((p) => p !== id)
    } else {
      next = [...splitProviders.slice(-2), id]
    }
    await updateSettings({ splitProviders: next })
    if (splitActive) {
      await window.wisp.setSplitMode(true, next)
    }
  }

  async function handleAddProvider(e: React.FormEvent) {
    e.preventDefault()
    if (!newProviderName.trim() || !newProviderUrl.trim()) return
    const updated = await window.wisp.addCustomProvider(newProviderName, newProviderUrl)
    await updateSettings({
      customProviders: updated.customProviders,
      defaultService: updated.defaultService,
    })
    hasInitializedPaneRef.current = true
    setActivePane(updated.defaultService)
    await window.wisp.setCodexActive(false)
    setNewProviderName('')
    setNewProviderUrl('')
    setAddProviderOpen(false)
  }

  async function handleRemoveProvider(id: string) {
    const updated = await window.wisp.removeCustomProvider(id)
    await updateSettings({
      customProviders: updated.customProviders,
      defaultService: updated.defaultService,
      splitProviders: updated.splitProviders,
    })
    if (activePane === id) setActivePane(updated.defaultService)
  }

  async function takeScreenshotCurrent() {
    if (shotCurrentPending || shotPending) return
    setShotCurrentPending(true)
    try {
      if (activePaneRef.current === 'codex') await window.wisp.screenshotCodex()
      else await window.wisp.takeScreenshotCurrent()
    } finally {
      setShotCurrentPending(false)
    }
  }

  async function toggleCodexTranscribe() {
    if (codexPendingRef.current) return
    const starting = !codexOnRef.current
    codexPendingRef.current = true
    setCodexPending(true)
    try {
      const result = await window.wisp.transcribeCodex(starting)
      if (result.ok) {
        codexOnRef.current = starting
        setCodexOn(starting)
      }
    } finally {
      codexPendingRef.current = false
      setCodexPending(false)
    }
  }

  function copyRemoteUrl(url: string) {
    void navigator.clipboard.writeText(url)
    setCopiedRemote(url)
    setTimeout(() => setCopiedRemote((prev) => (prev === url ? null : prev)), 1600)
  }

  return (
    <div
      className={`wisp-window ${isOpaque ? 'wisp-window-opaque' : ''} relative flex h-full min-h-0 w-full flex-col overflow-hidden rounded-xl border border-wisp-border`}
    >
      {/* Native Frosted Header (38px) */}
      <header className="wisp-glass-chrome drag-region flex h-[38px] shrink-0 cursor-move items-center gap-1 border-b border-wisp-border px-1.5 min-[460px]:px-2">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden min-[460px]:gap-1">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-wisp-accent" aria-hidden="true" />
          <span className="shrink-0 font-mono text-[8.5px] font-bold tracking-[0.02em] text-wisp-text min-[460px]:text-[10px] min-[460px]:tracking-[0.08em]">
            WISP OMNIGLASS
          </span>
          {splitActive ? (
            <span
              title={`${splitProviders.length}× Split view active`}
              className="shrink-0 rounded-full bg-wisp-accent-soft px-1 py-0.5 font-mono text-[9px] font-semibold text-wisp-accent min-[460px]:px-1.5 min-[460px]:text-[9.5px]"
            >
              {splitProviders.length}×<span className="hidden min-[480px]:inline"> SPLIT</span>
            </span>
          ) : null}
          {clickThrough ? (
            <span
              title="Click-through active · Press ⌥⌘C to interact"
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-amber-500/35 bg-amber-500/15 px-1 py-0.5 text-[9px] font-medium text-amber-900 dark:text-amber-300 min-[460px]:px-1.5 min-[460px]:text-[9.5px]"
            >
              <MousePointerClick size={9} className="hidden shrink-0 min-[460px]:block" />
              <span>Click-Thru</span>
            </span>
          ) : null}
          {capturePulse ? (
            <span
              title="Screenshot captured"
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-1 py-0.5 text-[9px] font-medium text-emerald-800 dark:text-emerald-300 min-[460px]:px-1.5 min-[460px]:text-[9.5px]"
            >
              <Check size={9} className="hidden shrink-0 min-[460px]:block" />
              <span>Captured</span>
            </span>
          ) : null}
        </div>

        <div className="no-drag flex shrink-0 items-center gap-0.5">
          {/* Split Panes Toggle + Selector */}
          <div ref={splitMenuRef} className="relative flex items-center">
            <button
              type="button"
              title={splitActive ? 'Disable split panes' : 'Enable split panes'}
              aria-label={splitActive ? 'Disable split panes' : 'Enable split panes'}
              aria-pressed={splitActive}
              onClick={() => void toggleSplit()}
              className={`wisp-transition wisp-pressable grid h-[26px] w-6 place-items-center rounded-l-md border min-[460px]:h-7 min-[460px]:w-7 ${
                splitActive
                  ? 'border-wisp-accent/40 bg-wisp-accent-soft text-wisp-accent'
                  : 'border-wisp-border bg-wisp-surface text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text'
              }`}
            >
              <Columns2 size={13} />
            </button>
            <button
              type="button"
              title="Configure split panes"
              aria-label="Configure split panes"
              aria-expanded={splitMenuOpen}
              onClick={() => {
                setRemoteMenuOpen(false)
                setIntensityOpen(false)
                setSplitMenuOpen((prev) => !prev)
              }}
              className={`wisp-transition wisp-pressable grid h-[26px] w-4 place-items-center rounded-r-md border border-l-0 min-[460px]:h-7 ${
                splitMenuOpen
                  ? 'border-wisp-border-strong bg-wisp-active text-wisp-text'
                  : 'border-wisp-border bg-wisp-surface text-wisp-text-muted hover:bg-wisp-hover hover:text-wisp-text'
              }`}
            >
              <ChevronDown size={10} />
            </button>

            {splitMenuOpen ? (
              <div className="wisp-glass-popover absolute right-0 top-8 z-30 max-h-[calc(100vh-96px)] w-52 overflow-y-auto rounded-lg p-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-wisp-text-muted">
                    SPLIT PANES (2–3)
                  </span>
                  <button
                    type="button"
                    title="Close split panes menu"
                    aria-label="Close split panes menu"
                    onClick={() => setSplitMenuOpen(false)}
                    className="wisp-btn-subtle grid h-5 w-5 place-items-center rounded"
                  >
                    <X size={11} />
                  </button>
                </div>
                <div className="space-y-1">
                  {allProviders.map((p) => {
                    const selected = splitProviders.includes(p.id)
                    return (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => void toggleSplitProvider(p.id)}
                        className={`wisp-transition wisp-pressable flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs ${
                          selected
                            ? 'bg-wisp-accent-soft font-medium text-wisp-accent'
                            : 'text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text'
                        }`}
                      >
                        <span className="truncate">{p.label}</span>
                        {selected ? <Check size={12} className="shrink-0 text-wisp-accent" /> : null}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </div>

          {/* Mobile Remote Popover */}
          <div ref={remoteMenuRef} className="relative">
            <button
              type="button"
              title="Mobile remote control"
              aria-label="Mobile remote control"
              aria-expanded={remoteMenuOpen}
              onClick={() => {
                setSplitMenuOpen(false)
                setIntensityOpen(false)
                setRemoteMenuOpen((prev) => !prev)
              }}
              className={`wisp-transition wisp-pressable grid h-[26px] w-6 place-items-center rounded-md border min-[460px]:h-7 min-[460px]:w-7 ${
                remoteMenuOpen
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                  : 'border-wisp-border bg-wisp-surface text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text'
              }`}
            >
              <Smartphone size={13} />
            </button>

            {remoteMenuOpen ? (
              <div className="wisp-glass-popover absolute right-0 top-8 z-30 max-h-[calc(100vh-96px)] w-64 overflow-y-auto rounded-lg p-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-emerald-800 dark:text-emerald-300">
                    MOBILE REMOTE
                  </span>
                  <button
                    type="button"
                    title="Close mobile remote menu"
                    aria-label="Close mobile remote menu"
                    onClick={() => setRemoteMenuOpen(false)}
                    className="wisp-btn-subtle grid h-5 w-5 place-items-center rounded"
                  >
                    <X size={11} />
                  </button>
                </div>
                {remoteInfo?.urls?.length ? (
                  <div className="space-y-1.5">
                    {remoteInfo.urls.map((url) => (
                      <button
                        type="button"
                        key={url}
                        title={copiedRemote === url ? 'Copied remote URL' : `Copy ${url}`}
                        aria-label={`Copy remote URL ${url}`}
                        onClick={() => copyRemoteUrl(url)}
                        className="wisp-input wisp-transition wisp-pressable flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-[11px] text-wisp-text hover:border-wisp-border-strong"
                      >
                        <span className="truncate font-mono text-[10px]">{url}</span>
                        {copiedRemote === url ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-emerald-800 dark:text-emerald-300">
                            <Check size={11} />
                            Copied
                          </span>
                        ) : (
                          <Copy size={11} className="shrink-0 text-wisp-text-muted" />
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-wisp-text-muted">Starting remote tunnel…</div>
                )}
              </div>
            ) : null}
          </div>

          <button
            type="button"
            title="Surface intensity (translucent ↔ opaque)"
            aria-label="Surface intensity"
            aria-expanded={intensityOpen}
            onClick={() => {
              setSplitMenuOpen(false)
              setRemoteMenuOpen(false)
              setIntensityOpen((prev) => !prev)
            }}
            className={`wisp-transition wisp-pressable grid h-[26px] w-6 place-items-center rounded-md border min-[460px]:h-7 min-[460px]:w-7 ${
              intensityOpen || !isOpaque
                ? 'border-wisp-accent/40 bg-wisp-accent-soft text-wisp-accent'
                : 'border-wisp-border bg-wisp-surface text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text'
            }`}
          >
            <Layers size={13} />
          </button>

          <button
            type="button"
            title="Screenshot → current tab (⌥⌘J)"
            aria-label="Screenshot to current tab"
            onClick={() => void takeScreenshotCurrent()}
            disabled={shotCurrentPending || shotPending}
            className="wisp-transition wisp-pressable grid h-[26px] w-6 place-items-center rounded-md border border-wisp-border bg-wisp-surface text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text disabled:cursor-not-allowed disabled:opacity-40 min-[460px]:h-7 min-[460px]:w-7"
          >
            <CameraOff size={13} className={shotCurrentPending ? 'animate-pulse text-wisp-accent' : ''} />
          </button>

          <button
            type="button"
            title="Screenshot → all tabs (⌥⌘H)"
            aria-label="Screenshot to all tabs"
            onClick={() => void takeScreenshot()}
            disabled={shotPending}
            className="wisp-transition wisp-pressable grid h-[26px] w-6 place-items-center rounded-md border border-wisp-border bg-wisp-surface text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text disabled:cursor-not-allowed disabled:opacity-40 min-[460px]:h-7 min-[460px]:w-7"
          >
            <Camera size={13} className={shotPending ? 'animate-pulse text-wisp-accent' : ''} />
          </button>

          <button
            type="button"
            title="Wisp Suite Launcher"
            aria-label="Open Wisp Suite Launcher"
            onClick={() => void window.wisp.focusLauncher()}
            className="wisp-transition wisp-pressable grid h-[26px] w-6 place-items-center rounded-md border border-wisp-border bg-wisp-surface text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text min-[460px]:h-7 min-[460px]:w-7"
          >
            <LayoutGrid size={13} />
          </button>

          <button
            type="button"
            title="Settings (⌥⌘,)"
            aria-label="Open settings"
            aria-expanded={settingsOpen}
            onClick={() => {
              setIntensityOpen(false)
              setSettingsOpen(true)
            }}
            className={`wisp-transition wisp-pressable grid h-[26px] w-6 place-items-center rounded-md border min-[460px]:h-7 min-[460px]:w-7 ${
              settingsOpen
                ? 'border-wisp-accent/40 bg-wisp-accent-soft text-wisp-accent'
                : 'border-wisp-border bg-wisp-surface text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text'
            }`}
          >
            <SlidersHorizontal size={13} />
          </button>
        </div>
      </header>

      {/* Provider Tab Strip (38px) */}
      <BrowserPane
        active={activePane === 'codex' ? settings.defaultService : activePane}
        onChange={changeService}
        customProviders={settings.customProviders}
        onAddProvider={() => {
          setIntensityOpen(false)
          setAddProviderOpen(true)
        }}
        onRemoveProvider={(id) => void handleRemoveProvider(id)}
      />

      {/* Main Content Area */}
      <div className="relative min-h-0 flex-1">
        <div className={`${activePane === 'codex' ? 'hidden' : 'block'} absolute inset-0`}>
          <BrowserHost />
        </div>
        <div className={`${activePane === 'codex' ? 'flex' : 'hidden'} absolute inset-0`}>
          <CodexPanel visible={activePane === 'codex'} />
        </div>
        {intensityOpen ? (
          <IntensityOverlay
            opacity={effectiveOpacity}
            onChange={handleIntensityChange}
            onClose={() => setIntensityOpen(false)}
          />
        ) : null}
      </div>

      {/* Bottom Audio / Transcript Dock (44px) */}
      {activePane === 'codex' ? (
        <AudioControls
          on={codexOn}
          pending={codexPending}
          onToggle={toggleCodexTranscribe}
          onCurrent={codexOn}
          pendingCurrent={codexPending}
          onToggleCurrent={toggleCodexTranscribe}
          transcript={whisperTranscript}
        />
      ) : (
        <AudioControls
          on={audio.on}
          pending={audio.pending}
          onToggle={audio.toggle}
          onCurrent={audio.onCurrent}
          pendingCurrent={audio.pendingCurrent}
          onToggleCurrent={audio.toggleCurrent}
          transcript={whisperTranscript}
        />
      )}

      {/* Add Custom Provider Modal */}
      {addProviderOpen ? (
        <div
          className="absolute inset-0 z-30 grid place-items-center bg-black/30 p-4 dark:bg-black/55"
          onClick={() => setAddProviderOpen(false)}
        >
          <form
            onSubmit={(e) => void handleAddProvider(e)}
            onClick={(e) => e.stopPropagation()}
            className="wisp-glass-modal w-full max-w-xs rounded-xl p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold tracking-tight text-wisp-text">Add Custom Provider</span>
              <button
                type="button"
                title="Close modal"
                aria-label="Close add custom provider modal"
                onClick={() => setAddProviderOpen(false)}
                className="wisp-btn-subtle grid h-6 w-6 place-items-center rounded-md"
              >
                <X size={13} />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-wisp-text-secondary">Name</span>
                <input
                  type="text"
                  required
                  placeholder="e.g. Grok, DeepSeek, Ollama"
                  value={newProviderName}
                  onChange={(e) => setNewProviderName(e.target.value)}
                  className="wisp-input h-8 w-full px-2.5 text-xs"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-wisp-text-secondary">URL</span>
                <input
                  type="text"
                  required
                  placeholder="https://grok.com"
                  value={newProviderUrl}
                  onChange={(e) => setNewProviderUrl(e.target.value)}
                  className="wisp-input h-8 w-full px-2.5 text-xs"
                />
              </label>
            </div>
            <button type="submit" className="wisp-btn-primary mt-4 h-8 w-full text-xs">
              Add Provider
            </button>
          </form>
        </div>
      ) : null}

      {settingsOpen ? (
        <Settings settings={settings} onUpdate={patchSettings} onClose={() => setSettingsOpen(false)} />
      ) : null}
    </div>
  )
}
