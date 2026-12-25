import { useEffect, useRef, useState } from 'react'
import { AudioControls } from './components/AudioControls'
import { BrowserPane } from './components/BrowserPane'
import { BrowserHost } from './components/BrowserHost'
import { CodexPanel } from './components/CodexPanel'
import { Settings } from './components/Settings'
import {
  Camera,
  CameraOff,
  Check,
  ChevronDown,
  Columns2,
  Copy,
  LayoutGrid,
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
      <div className="grid h-full place-items-center bg-red-950 p-4 text-center text-sm text-white">
        Wisp preload API is unavailable. Restart Electron with npm run dev.
      </div>
    )
  }

  const { settings, updateSettings } = useSettings()
  const [activePane, setActivePane] = useState<ActivePane>('chatgpt')
  const audio = useAudio(settings?.defaultService, activePane !== 'codex')
  const activePaneRef = useRef<ActivePane>('chatgpt')
  const codexOnRef = useRef(false)
  const codexPendingRef = useRef(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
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

  useEffect(() => {
    activePaneRef.current = activePane
    void window.wisp.setCodexActive(activePane === 'codex')
  }, [activePane])

  useEffect(() => {
    void window.wisp.getRemoteInfo().then(setRemoteInfo)
    const offRemote = window.wisp.on('remote-status', (info) => setRemoteInfo(info as RemoteInfo))
    const offOpen = window.wisp.on('open-settings', () => setSettingsOpen(true))
    const offService = window.wisp.on('remote-service-changed', (service) => {
      setActivePane(service as ServiceId)
      void window.wisp.setBrowserVisible(true)
      void window.wisp.setCodexActive(false)
      void updateSettings({ defaultService: service as ServiceId })
    })
    const offOpenCodex = window.wisp.on('remote-open-codex', () => {
      setActivePane('codex')
      void window.wisp.setCodexActive(true)
      void window.wisp.setBrowserVisible(false)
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
      offShot()
      offShotCurrent()
      offMic()
      offMicCurrent()
      offTranscript()
    }
  }, [updateSettings])

  if (!settings) {
    return <div className="grid h-full place-items-center bg-[#09090b]/80 text-xs text-zinc-400">Loading Wisp</div>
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
    setActivePane(service)
    await window.wisp.setCodexActive(false)
    await window.wisp.setBrowserVisible(true)
    await updateSettings({ defaultService: service })
  }

  async function openCodex() {
    setActivePane('codex')
    await window.wisp.setCodexActive(true)
    await window.wisp.setBrowserVisible(false)
  }

  async function patchSettings(patch: Partial<SettingsType>) {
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
      setActivePane(splitProviders[0])
      await window.wisp.setCodexActive(false)
      await window.wisp.setBrowserVisible(true)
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
    setActivePane(updated.defaultService)
    await window.wisp.setCodexActive(false)
    await window.wisp.setBrowserVisible(true)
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
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-white/15 bg-[#09090b]/90 text-zinc-100 shadow-2xl backdrop-blur-xl">
      {/* Minimalist Studio Header (38px) */}
      <div className="drag-region flex h-[38px] shrink-0 cursor-move items-center gap-2 border-b border-white/10 bg-[#0b0b0e]/95 px-2.5">
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-indigo-400" />
          <span className="font-mono text-[11px] font-bold tracking-[0.14em] text-white">WISP</span>
          {splitActive ? (
            <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-indigo-300">
              {splitProviders.length}× SPLIT
            </span>
          ) : null}
        </div>

        <div className="ml-auto flex items-center gap-1">
          {/* Split Panes Toggle + Selector */}
          <div className="no-drag relative flex items-center">
            <button
              title="Toggle split view"
              onClick={toggleSplit}
              className={`grid h-[26px] w-[26px] place-items-center rounded-l transition ${
                splitActive
                  ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/40'
                  : 'bg-white/[0.06] text-zinc-300 hover:bg-white/12 hover:text-white'
              }`}
            >
              <Columns2 size={12} />
            </button>
            <button
              title="Configure split panes"
              onClick={() => {
                setRemoteMenuOpen(false)
                setSplitMenuOpen((prev) => !prev)
              }}
              className={`grid h-[26px] w-4 place-items-center rounded-r border-l border-white/10 transition ${
                splitMenuOpen
                  ? 'bg-white/20 text-white'
                  : 'bg-white/[0.06] text-zinc-400 hover:bg-white/12 hover:text-white'
              }`}
            >
              <ChevronDown size={10} />
            </button>

            {splitMenuOpen ? (
              <div className="absolute right-0 top-8 z-30 w-48 rounded-md border border-white/15 bg-[#121216] p-2 shadow-2xl">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-mono text-[9px] tracking-wider text-zinc-400">SPLIT PANES (2–3)</span>
                  <button onClick={() => setSplitMenuOpen(false)} className="text-zinc-500 hover:text-white">
                    <X size={11} />
                  </button>
                </div>
                <div className="space-y-1">
                  {allProviders.map((p) => {
                    const selected = splitProviders.includes(p.id)
                    return (
                      <button
                        key={p.id}
                        onClick={() => void toggleSplitProvider(p.id)}
                        className={`flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] transition ${
                          selected ? 'bg-indigo-500/20 text-indigo-200' : 'text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        <span className="truncate">{p.label}</span>
                        {selected ? <Check size={11} className="text-indigo-300" /> : null}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </div>

          {/* Mobile Remote Popover */}
          <div className="no-drag relative">
            <button
              title="Mobile remote control"
              onClick={() => {
                setSplitMenuOpen(false)
                setRemoteMenuOpen((prev) => !prev)
              }}
              className={`grid h-[26px] w-[26px] place-items-center rounded transition ${
                remoteMenuOpen
                  ? 'bg-emerald-500/25 text-emerald-200'
                  : 'bg-white/[0.06] text-zinc-300 hover:bg-white/12 hover:text-white'
              }`}
            >
              <Smartphone size={12} />
            </button>

            {remoteMenuOpen ? (
              <div className="absolute right-0 top-8 z-30 w-64 rounded-md border border-white/15 bg-[#121216] p-2.5 shadow-2xl">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-mono text-[9px] tracking-wider text-emerald-300">MOBILE REMOTE</span>
                  <button onClick={() => setRemoteMenuOpen(false)} className="text-zinc-500 hover:text-white">
                    <X size={11} />
                  </button>
                </div>
                {remoteInfo?.urls?.length ? (
                  <div className="space-y-1.5">
                    {remoteInfo.urls.map((url) => (
                      <button
                        key={url}
                        onClick={() => copyRemoteUrl(url)}
                        className="flex w-full items-center justify-between gap-2 rounded border border-white/10 bg-[#0b0b0e] px-2 py-1.5 text-left text-[10px] text-zinc-200 hover:border-white/25"
                      >
                        <span className="truncate">{url}</span>
                        {copiedRemote === url ? (
                          <Check size={11} className="shrink-0 text-emerald-400" />
                        ) : (
                          <Copy size={11} className="shrink-0 text-zinc-400" />
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-zinc-500">Starting remote tunnel…</div>
                )}
              </div>
            ) : null}
          </div>

          <button
            title="Screenshot → current tab"
            onClick={takeScreenshotCurrent}
            disabled={shotCurrentPending || shotPending}
            className="no-drag grid h-[26px] w-[26px] place-items-center rounded bg-white/[0.06] text-zinc-300 transition hover:bg-white/12 hover:text-white disabled:opacity-40"
          >
            <CameraOff size={12} className={shotCurrentPending ? 'animate-pulse' : ''} />
          </button>

          <button
            title="Screenshot → all tabs (Option+Cmd+H)"
            onClick={takeScreenshot}
            disabled={shotPending}
            className="no-drag grid h-[26px] w-[26px] place-items-center rounded bg-white/[0.06] text-zinc-300 transition hover:bg-white/12 hover:text-white disabled:opacity-40"
          >
            <Camera size={12} className={shotPending ? 'animate-pulse' : ''} />
          </button>

          <button
            title="Wisp Suite Launcher"
            onClick={() => void window.wisp.focusLauncher()}
            className="no-drag grid h-[26px] w-[26px] place-items-center rounded bg-white/[0.06] text-zinc-300 transition hover:bg-white/12 hover:text-white"
          >
            <LayoutGrid size={12} />
          </button>

          <button
            title="Settings (Option+Cmd+,)"
            onClick={() => setSettingsOpen(true)}
            className="no-drag grid h-[26px] w-[26px] place-items-center rounded bg-white/[0.06] text-zinc-300 transition hover:bg-white/12 hover:text-white"
          >
            <SlidersHorizontal size={12} />
          </button>
        </div>
      </div>

      {/* Minimalist Provider Strip (38px) */}
      <BrowserPane
        active={settings.defaultService}
        onChange={changeService}
        customProviders={settings.customProviders}
        onAddProvider={() => setAddProviderOpen(true)}
        onRemoveProvider={(id) => void handleRemoveProvider(id)}
        codexActive={activePane === 'codex'}
        onOpenCodex={openCodex}
      />

      {/* Main Content Area */}
      <div className="relative min-h-0 flex-1">
        <div className={`${activePane === 'codex' ? 'hidden' : 'block'} absolute inset-0`}>
          <BrowserHost />
        </div>
        <div className={`${activePane === 'codex' ? 'flex' : 'hidden'} absolute inset-0`}>
          <CodexPanel visible={activePane === 'codex'} />
        </div>
      </div>

      {/* Streamlined Bottom Dock (44px) */}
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
          className="absolute inset-0 z-30 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setAddProviderOpen(false)}
        >
          <form
            onSubmit={(e) => void handleAddProvider(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-md border border-white/15 bg-[#111115] p-4 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono text-[11px] font-bold tracking-wider text-white">
                ADD CUSTOM PROVIDER
              </span>
              <button
                type="button"
                onClick={() => setAddProviderOpen(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X size={14} />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              <label className="block">
                <span className="mb-1 block font-mono text-[10px] text-zinc-400">NAME</span>
                <input
                  type="text"
                  required
                  placeholder="e.g. Grok, DeepSeek, Ollama"
                  value={newProviderName}
                  onChange={(e) => setNewProviderName(e.target.value)}
                  className="h-8 w-full rounded border border-white/10 bg-[#0b0b0e] px-2.5 text-white outline-none focus:border-indigo-400"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-mono text-[10px] text-zinc-400">URL</span>
                <input
                  type="text"
                  required
                  placeholder="https://grok.com"
                  value={newProviderUrl}
                  onChange={(e) => setNewProviderUrl(e.target.value)}
                  className="h-8 w-full rounded border border-white/10 bg-[#0b0b0e] px-2.5 text-white outline-none focus:border-indigo-400"
                />
              </label>
            </div>
            <button
              type="submit"
              className="mt-4 h-8 w-full rounded bg-white font-mono text-[11px] font-bold tracking-wider text-zinc-950 transition hover:bg-zinc-200"
            >
              ADD PROVIDER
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
