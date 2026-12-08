import { useEffect, useState } from 'react'
import { KeyRound, X } from 'lucide-react'
import type { RemoteInfo, Settings as SettingsType, ServiceId } from '../types'

type Props = {
  settings: SettingsType
  onUpdate: (patch: Partial<SettingsType>) => void
  onClose: () => void
}

export function Settings({ settings, onUpdate, onClose }: Props) {
  const [remote, setRemote] = useState<RemoteInfo | null>(null)

  useEffect(() => {
    void window.wisp.getRemoteInfo().then(setRemote)
    return window.wisp.on('remote-status', (info) => setRemote(info as RemoteInfo))
  }, [])

  return (
    <div className="absolute inset-0 z-20 bg-black/70 p-3 backdrop-blur-md">
      <div className="flex items-center gap-2 border-b border-white/10 pb-3">
        <KeyRound size={16} className="text-sky-300" />
        <div className="text-sm font-semibold">Settings</div>
        <button title="Close settings" onClick={onClose} className="ml-auto grid h-8 w-8 place-items-center rounded-md bg-white/10">
          <X size={16} />
        </button>
      </div>

      <div className="mt-3 space-y-3 text-xs">
        <label className="block">
          <span className="mb-1 block text-white/60">OpenAI API Key</span>
          <input
            type="password"
            value={settings.apiKey}
            onChange={(event) => onUpdate({ apiKey: event.target.value })}
            className="h-9 w-full rounded-md border border-white/10 bg-black/40 px-2 text-white outline-none focus:border-sky-400"
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="mb-1 block text-white/60">Vision model</span>
            <select
              value={settings.visionModel}
              onChange={(event) => onUpdate({ visionModel: event.target.value as SettingsType['visionModel'] })}
              className="h-9 w-full rounded-md border border-white/10 bg-black/40 px-2 text-white"
            >
              <option value="gpt-4o">GPT-4o</option>
              <option value="gpt-4o-mini">GPT-4o mini</option>
            </select>
          </label>

          <label>
            <span className="mb-1 block text-white/60">Default service</span>
            <select
              value={settings.defaultService}
              onChange={(event) => onUpdate({ defaultService: event.target.value as ServiceId })}
              className="h-9 w-full rounded-md border border-white/10 bg-black/40 px-2 text-white"
            >
              <option value="chatgpt">ChatGPT</option>
              <option value="claude">Claude</option>
              <option value="gemini">Gemini</option>
              <option value="perplexity">Perplexity</option>
            </select>
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-white/60">Opacity</span>
          <input
            type="range"
            min="0.1"
            max="1"
            step="0.01"
            value={settings.opacity}
            onChange={(event) => onUpdate({ opacity: Number(event.target.value) })}
            className="w-full accent-sky-400"
          />
        </label>

        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.autoSendToBrowser}
            onChange={(event) => onUpdate({ autoSendToBrowser: event.target.checked })}
            className="accent-sky-400"
          />
          Auto-send Vision result into active AI tab
        </label>

        <label className="block">
          <span className="mb-1 block text-white/60">Custom Vision prompt</span>
          <textarea
            value={settings.customVisionPrompt}
            onChange={(event) => onUpdate({ customVisionPrompt: event.target.value })}
            className="h-24 w-full resize-none rounded-md border border-white/10 bg-black/40 p-2 text-white outline-none focus:border-sky-400"
          />
        </label>

        <div className="rounded-md border border-white/10 bg-white/5 p-2 text-[11px] leading-5 text-white/55">
          System audio helper uses native ScreenCaptureKit. Build it with npm run build:sck; app controls for system audio are still in progress.
        </div>

        <div className="rounded-md border border-sky-400/25 bg-sky-400/10 p-2 text-[11px] leading-5 text-white/70">
          <div className="mb-1 font-semibold text-sky-200">Remote — open on any device</div>
          {remote?.urls?.length ? (
            remote.urls.map((url, i) => {
              const isTunnel = url.includes('trycloudflare.com')
              const isFirst = i === 0
              return (
                <div key={url} className={`break-all ${isTunnel ? 'text-emerald-300 font-semibold' : 'text-white/80'}`}>
                  {isTunnel ? '🌐 ' : isFirst ? '★ ' : '  '}
                  {url}
                  {isTunnel ? ' ← use this' : ''}
                </div>
              )
            })
          ) : (
            <div className="text-white/50">Starting tunnel…</div>
          )}
          {remote?.error ? <div className="mt-1 text-red-300">{remote.error}</div> : null}
        </div>

        <div className="rounded-md border border-white/10 bg-white/5 p-2 text-[11px] leading-5 text-white/55">
          Option+Cmd+H screenshot to all tabs, Option+Cmd+J to current tab, Option+Cmd+C click-through, Option+Cmd+S hide, Option+Cmd+M mic, Option+Cmd+R reset, Option+Cmd+[ / Option+Cmd+] opacity.
        </div>
      </div>
    </div>
  )
}
