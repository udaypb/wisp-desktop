import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Eye, EyeOff, Globe, KeyRound, Radio, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import type { RemoteInfo, Settings as SettingsType, ServiceId } from '../types'

type Props = {
  settings: SettingsType
  onUpdate: (patch: Partial<SettingsType>) => void
  onClose: () => void
}

const SHORTCUTS: Array<{ keys: string; label: string }> = [
  { keys: '⌥⌘S', label: 'Show / hide Wisp OmniGlass' },
  { keys: '⌥⌘C', label: 'Toggle click-through' },
  { keys: '⌥⌘H', label: 'Screenshot → all tabs' },
  { keys: '⌥⌘J', label: 'Screenshot → active tab' },
  { keys: '⌥⌘M', label: 'Toggle mic dictation' },
  { keys: '⌥⌘R', label: 'Reset Wisp OmniGlass state' },
  { keys: '⌥⌘,', label: 'Open Settings' },
  { keys: '⌥⌘] / ⌥⌘[', label: 'Intensity up / down' },
]

export function Settings({ settings, onUpdate, onClose }: Props) {
  const [remote, setRemote] = useState<RemoteInfo | null>(null)
  const [showApiKey, setShowApiKey] = useState(false)
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    void window.wisp.getRemoteInfo().then(setRemote)
    const offRemote = window.wisp.on('remote-status', (info) => setRemote(info as RemoteInfo))
    return () => {
      offRemote()
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  function handleCopyUrl(url: string) {
    void navigator.clipboard.writeText(url)
    setCopiedUrl(url)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedUrl((prev) => (prev === url ? null : prev))
    }, 1600)
  }

  return (
    <div
      role="dialog"
      aria-label="Wisp OmniGlass Settings"
      className="absolute inset-0 z-20 flex flex-col overflow-hidden bg-wisp-elevated text-wisp-text"
    >
      {/* Sticky Draggable Header */}
      <div className="drag-region flex h-[38px] shrink-0 items-center gap-2 border-b border-wisp-border bg-wisp-elevated px-3">
        <KeyRound size={14} className="shrink-0 text-wisp-accent" aria-hidden="true" />
        <h2 className="truncate font-mono text-xs font-semibold tracking-[0.12em] text-wisp-text">
          WISP OMNIGLASS SETTINGS
        </h2>
        <button
          type="button"
          title="Close Settings (Esc)"
          aria-label="Close Settings"
          onClick={onClose}
          className="no-drag wisp-btn-subtle wisp-transition wisp-pressable ml-auto grid h-7 w-7 shrink-0 place-items-center text-wisp-text-secondary hover:text-wisp-text"
        >
          <X size={14} />
        </button>
      </div>

      {/* Scrollable Preferences Body */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {/* 1. API & Vision */}
        <section className="wisp-glass-card space-y-3 rounded-xl p-3">
          <div className="flex items-center gap-1.5">
            <Sparkles size={13} className="shrink-0 text-wisp-accent" aria-hidden="true" />
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-wisp-text-secondary">
              API &amp; Vision
            </h3>
          </div>

          <p className="text-[11px] leading-relaxed text-wisp-text-muted">
            Web AI tabs use your own browser login. Your OpenAI API key is only needed for Whisper voice transcription and GPT Vision screenshot analysis.
          </p>

          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-wisp-text-secondary">OpenAI API Key</span>
            <div className="relative flex items-center">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={settings.apiKey}
                onChange={(event) => onUpdate({ apiKey: event.target.value })}
                placeholder="sk-..."
                aria-label="OpenAI API Key"
                className="wisp-input h-8 w-full pl-2.5 pr-8 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => setShowApiKey((prev) => !prev)}
                title={showApiKey ? 'Hide OpenAI API key' : 'Show OpenAI API key'}
                aria-label={showApiKey ? 'Hide OpenAI API key' : 'Show OpenAI API key'}
                className="wisp-btn-subtle wisp-transition wisp-pressable absolute right-1 grid h-6 w-6 place-items-center text-wisp-text-muted hover:text-wisp-text"
              >
                {showApiKey ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-wisp-text-secondary">Vision Model</span>
            <select
              value={settings.visionModel}
              onChange={(event) => onUpdate({ visionModel: event.target.value as SettingsType['visionModel'] })}
              aria-label="Vision Model"
              className="wisp-input h-8 w-full px-2 text-xs"
            >
              <option value="gpt-4o">GPT-4o (High accuracy)</option>
              <option value="gpt-4o-mini">GPT-4o mini (Faster, lower cost)</option>
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-wisp-text-secondary">
              Custom Vision Prompt
            </span>
            <textarea
              value={settings.customVisionPrompt}
              onChange={(event) => onUpdate({ customVisionPrompt: event.target.value })}
              placeholder="Optional instructions used when analyzing captured screenshots…"
              aria-label="Custom Vision Prompt"
              className="wisp-input h-20 w-full resize-y p-2.5 text-xs leading-relaxed"
            />
          </label>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-wisp-text-secondary">
                Orchestrator Model
              </span>
              <input
                type="text"
                value={settings.orchestratorModel ?? 'gpt-4o-mini'}
                onChange={(event) => onUpdate({ orchestratorModel: event.target.value })}
                placeholder="gpt-4o-mini"
                aria-label="Orchestrator Model"
                className="wisp-input h-8 w-full px-2.5 font-mono text-xs"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-wisp-text-secondary">
                Orchestrator Base URL
              </span>
              <input
                type="text"
                value={settings.orchestratorBaseUrl ?? 'https://api.openai.com/v1'}
                onChange={(event) => onUpdate({ orchestratorBaseUrl: event.target.value })}
                placeholder="https://api.openai.com/v1"
                aria-label="Orchestrator Base URL"
                className="wisp-input h-8 w-full px-2.5 font-mono text-xs"
              />
            </label>
          </div>
        </section>

        {/* 2. Window & Behavior */}
        <section className="wisp-glass-card space-y-3 rounded-xl p-3">
          <div className="flex items-center gap-1.5">
            <SlidersHorizontal size={13} className="shrink-0 text-wisp-accent" aria-hidden="true" />
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-wisp-text-secondary">
              Window &amp; Behavior
            </h3>
          </div>

          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-wisp-text-secondary">Default Service</span>
            <select
              value={settings.defaultService}
              onChange={(event) => onUpdate({ defaultService: event.target.value as ServiceId })}
              aria-label="Default Service"
              className="wisp-input h-8 w-full px-2 text-xs"
            >
              <option value="chatgpt">ChatGPT</option>
              <option value="claude">Claude</option>
              <option value="gemini">Gemini</option>
              <option value="perplexity">Perplexity</option>
              {(settings.customProviders ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-wisp-text-secondary">
              <span>Window Intensity</span>
              <span className="wisp-kbd font-mono text-[10px]">
                {Math.round(settings.opacity * 100)}% · {settings.opacity >= 0.99 ? 'Opaque' : 'Translucent'}
              </span>
            </span>
            <input
              type="range"
              min="0.1"
              max="1"
              step="0.01"
              value={settings.opacity}
              onChange={(event) => onUpdate({ opacity: Number(event.target.value) })}
              aria-label="Window Intensity"
              className="w-full cursor-pointer accent-indigo-500"
            />
            <span className="mt-1 flex items-center justify-between text-[10px] text-wisp-text-muted">
              <span>Translucent</span>
              <span>Opaque</span>
            </span>
          </label>

          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-wisp-border bg-wisp-input px-2.5 py-2 text-xs text-wisp-text-secondary hover:border-wisp-border-strong wisp-transition">
            <input
              type="checkbox"
              checked={settings.autoSendToBrowser}
              onChange={(event) => onUpdate({ autoSendToBrowser: event.target.checked })}
              className="h-3.5 w-3.5 cursor-pointer rounded accent-indigo-500"
            />
            <span>Auto-send Vision result into active AI tab</span>
          </label>
        </section>

        {/* 3. Audio & Remote Control */}
        <section className="wisp-glass-card space-y-2.5 rounded-xl p-3">
          <div className="flex items-center gap-1.5">
            <Radio size={13} className="shrink-0 text-wisp-accent" aria-hidden="true" />
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-wisp-text-secondary">
              Audio &amp; Remote Control
            </h3>
          </div>

          <div className="rounded-lg border border-wisp-border bg-wisp-input px-2.5 py-2 text-[11px] leading-relaxed text-wisp-text-secondary">
            System audio helper uses native ScreenCaptureKit. Build it with{' '}
            <code className="wisp-kbd">npm run build:sck</code>.
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-medium text-wisp-text-secondary">
              <span>Remote Control URLs</span>
              <span className="text-[10px] text-wisp-text-muted">Click to copy</span>
            </div>

            {remote?.urls?.length ? (
              <div className="space-y-1.5">
                {remote.urls.map((url, i) => {
                  const isTunnel = url.includes('trycloudflare.com')
                  const isFirst = i === 0
                  const isCopied = copiedUrl === url
                  return (
                    <button
                      key={url}
                      type="button"
                      onClick={() => handleCopyUrl(url)}
                      title={`Copy ${url}`}
                      aria-label={`Copy remote URL ${url}`}
                      className="wisp-transition wisp-pressable flex w-full items-center justify-between gap-2 rounded-lg border border-wisp-border bg-wisp-input px-2.5 py-1.5 text-left text-[11px] hover:border-wisp-border-strong hover:bg-wisp-hover"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        {isTunnel ? (
                          <Globe size={12} className="shrink-0 text-emerald-500" aria-hidden="true" />
                        ) : (
                          <span
                            className="shrink-0 font-mono text-[10px] text-wisp-accent"
                            aria-hidden="true"
                          >
                            {isFirst ? '★' : '•'}
                          </span>
                        )}
                        <span
                          className={`truncate font-mono ${
                            isTunnel ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'text-wisp-text'
                          }`}
                        >
                          {url}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-[10px] text-wisp-text-muted">
                        {isCopied ? (
                          <>
                            <Check size={11} className="text-emerald-500" />
                            <span className="font-medium text-emerald-600 dark:text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <Copy size={11} />
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="rounded-lg border border-wisp-border bg-wisp-input px-2.5 py-2 text-[11px] text-wisp-text-muted">
                Starting server…
              </div>
            )}
            {remote?.error ? (
              <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-500 dark:text-rose-300">
                {remote.error}
              </div>
            ) : null}
          </div>
        </section>

        {/* 4. Keyboard Shortcuts */}
        <section className="wisp-glass-card space-y-2 rounded-xl p-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-wisp-text-secondary">
            Keyboard Shortcuts
          </h3>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {SHORTCUTS.map((item) => (
              <div
                key={item.keys}
                className="flex items-center justify-between gap-2 rounded-lg border border-wisp-border bg-wisp-input px-2.5 py-1.5"
              >
                <span className="truncate text-[11px] text-wisp-text-secondary">{item.label}</span>
                <kbd className="wisp-kbd shrink-0">{item.keys}</kbd>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
