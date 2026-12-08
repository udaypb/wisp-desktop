import { useEffect, useRef, useState } from 'react'
import { AudioControls } from './components/AudioControls'
import { BrowserPane } from './components/BrowserPane'
import { BrowserHost } from './components/BrowserHost'
import { CodexPanel } from './components/CodexPanel'
import { Settings } from './components/Settings'
import { Camera, CameraOff, Columns2, GripHorizontal, Settings as SettingsIcon } from 'lucide-react'
import { useAudio } from './hooks/useAudio'
import { useSettings } from './hooks/useSettings'
import type { ServiceId, Settings as SettingsType } from './types'

type ActivePane = ServiceId | 'codex'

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
  const [codexOn, setCodexOn] = useState(false)
  const [codexPending, setCodexPending] = useState(false)
  const [whisperTranscript, setWhisperTranscript] = useState('')

  useEffect(() => {
    activePaneRef.current = activePane
    void window.wisp.setCodexActive(activePane === 'codex')
  }, [activePane])

  useEffect(() => {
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
      // Show only the last line so the strip stays compact.
      const lastLine = t.split('\n').filter(Boolean).at(-1) ?? ''
      setWhisperTranscript(lastLine)
    })
    return () => {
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
    return <div className="grid h-full place-items-center bg-black/60 text-xs text-white/50">Loading Wisp</div>
  }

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
    } finally { setShotPending(false) }
  }

  async function toggleSplit() {
    const next = !splitActive
    setSplitActive(next)
    await window.wisp.setSplitMode(next)
  }

  async function takeScreenshotCurrent() {
    if (shotCurrentPending || shotPending) return
    setShotCurrentPending(true)
    try {
      if (activePaneRef.current === 'codex') await window.wisp.screenshotCodex()
      else await window.wisp.takeScreenshotCurrent()
    } finally { setShotCurrentPending(false) }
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

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-white/10 bg-black/55 text-white shadow-2xl backdrop-blur-md">
      <div className="drag-region flex h-9 shrink-0 cursor-move items-center gap-2 border-b border-white/10 bg-sky-950/95 px-3">
        <GripHorizontal size={16} className="text-sky-200" />
        <span className="text-xs font-semibold text-white/80">Wisp</span>
        <span className="ml-auto text-[10px] text-white/45">drag here</span>
        <button
          title="Split view: ChatGPT + Gemini"
          onClick={toggleSplit}
          className={`no-drag grid h-7 w-7 place-items-center rounded-md text-white/75 hover:bg-white/20 ${splitActive ? 'bg-sky-500/70' : 'bg-white/10'}`}
        >
          <Columns2 size={14} />
        </button>
        <button
          title="Screenshot → current tab only"
          onClick={takeScreenshotCurrent}
          disabled={shotCurrentPending || shotPending}
          className="no-drag grid h-7 w-7 place-items-center rounded-md bg-white/10 text-white/75 hover:bg-white/20 disabled:opacity-40"
        >
          <CameraOff size={14} className={shotCurrentPending ? 'animate-pulse' : ''} />
        </button>
        <button
          title="Screenshot → send to all tabs (Option+Cmd+H)"
          onClick={takeScreenshot}
          disabled={shotPending}
          className="no-drag grid h-7 w-7 place-items-center rounded-md bg-white/10 text-white/75 hover:bg-white/20 disabled:opacity-40"
        >
          <Camera size={14} className={shotPending ? 'animate-pulse' : ''} />
        </button>
        <button
          title="Settings"
          onClick={() => setSettingsOpen(true)}
          className="no-drag grid h-7 w-7 place-items-center rounded-md bg-white/10 text-white/75 hover:bg-white/20"
        >
          <SettingsIcon size={14} />
        </button>
      </div>
      <BrowserPane active={settings.defaultService} onChange={changeService} codexActive={activePane === 'codex'} onOpenCodex={openCodex} compact />
      <div className="relative min-h-0 flex-1">
        <div className={`${activePane === 'codex' ? 'hidden' : 'block'} absolute inset-0`}>
          <BrowserHost />
        </div>
        <div className={`${activePane === 'codex' ? 'flex' : 'hidden'} absolute inset-0`}>
          <CodexPanel visible={activePane === 'codex'} />
        </div>
      </div>
      {whisperTranscript ? (
        <div className="flex shrink-0 items-center gap-1.5 border-t border-white/10 bg-black/60 px-3 py-1">
          <span className="shrink-0 text-[9px] font-semibold uppercase tracking-wide text-emerald-400">Whisper</span>
          <span className="truncate text-[10px] leading-4 text-white/60">{whisperTranscript}</span>
        </div>
      ) : null}
      {activePane === 'codex' ? (
        <AudioControls on={codexOn} pending={codexPending} onToggle={toggleCodexTranscribe} onCurrent={codexOn} pendingCurrent={codexPending} onToggleCurrent={toggleCodexTranscribe} />
      ) : (
        <AudioControls on={audio.on} pending={audio.pending} onToggle={audio.toggle} onCurrent={audio.onCurrent} pendingCurrent={audio.pendingCurrent} onToggleCurrent={audio.toggleCurrent} />
      )}
      {settingsOpen ? <Settings settings={settings} onUpdate={patchSettings} onClose={() => setSettingsOpen(false)} /> : null}
    </div>
  )
}
