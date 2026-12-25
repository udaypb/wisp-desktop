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
    <div className="absolute inset-0 z-20 overflow-y-auto bg-[#09090b]/95 p-3.5 backdrop-blur-xl">
      <div className="flex items-center gap-2 border-b border-white/10 pb-3">
        <KeyRound size={15} className="text-indigo-400" />
        <div className="font-mono text-xs font-bold tracking-[0.14em] text-white">WISP SETTINGS</div>
        <button
          title="Close settings"
          onClick={onClose}
          className="ml-auto grid h-7 w-7 place-items-center border border-white/10 bg-[#131318] text-zinc-300 hover:border-white/25 hover:text-white"
        >
          <X size={14} />
        </button>
      </div>

      <div className="mt-3.5 space-y-3 text-xs">
        <label className="block">
          <span className="mb-1 block font-mono text-[10px] tracking-wider text-zinc-400">OPENAI API KEY</span>
          <input
            type="password"
            value={settings.apiKey}
            onChange={(event) => onUpdate({ apiKey: event.target.value })}
            className="h-9 w-full border border-white/10 bg-[#111115] px-2.5 text-white outline-none focus:border-indigo-400"
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="mb-1 block font-mono text-[10px] tracking-wider text-zinc-400">VISION MODEL</span>
            <select
              value={settings.visionModel}
              onChange={(event) => onUpdate({ visionModel: event.target.value as SettingsType['visionModel'] })}
              className="h-9 w-full border border-white/10 bg-[#111115] px-2 text-white outline-none focus:border-indigo-400"
            >
              <option value="gpt-4o">GPT-4o</option>
              <option value="gpt-4o-mini">GPT-4o mini</option>
            </select>
          </label>

          <label>
            <span className="mb-1 block font-mono text-[10px] tracking-wider text-zinc-400">DEFAULT SERVICE</span>
            <select
              value={settings.defaultService}
              onChange={(event) => onUpdate({ defaultService: event.target.value as ServiceId })}
              className="h-9 w-full border border-white/10 bg-[#111115] px-2 text-white outline-none focus:border-indigo-400"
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
        </div>

        <label className="block">
          <span className="mb-1 flex items-center justify-between font-mono text-[10px] tracking-wider text-zinc-400">
            <span>OPACITY</span>
            <span>{Math.round(settings.opacity * 100)}%</span>
          </span>
          <input
            type="range"
            min="0.1"
            max="1"
            step="0.01"
            value={settings.opacity}
            onChange={(event) => onUpdate({ opacity: Number(event.target.value) })}
            className="w-full accent-indigo-400"
          />
        </label>

        <label className="flex items-center gap-2 text-zinc-300">
          <input
            type="checkbox"
            checked={settings.autoSendToBrowser}
            onChange={(event) => onUpdate({ autoSendToBrowser: event.target.checked })}
            className="accent-indigo-400"
          />
          Auto-send Vision result into active AI tab
        </label>

        <label className="block">
          <span className="mb-1 block font-mono text-[10px] tracking-wider text-zinc-400">CUSTOM VISION PROMPT</span>
          <textarea
            value={settings.customVisionPrompt}
            onChange={(event) => onUpdate({ customVisionPrompt: event.target.value })}
            className="h-24 w-full resize-none border border-white/10 bg-[#111115] p-2.5 text-white outline-none focus:border-indigo-400"
          />
        </label>

        <div className="border border-white/10 bg-[#111115] p-2.5 text-[11px] leading-5 text-zinc-400">
          System audio helper uses native ScreenCaptureKit. Build it with <code className="text-zinc-200">npm run build:sck</code>.
        </div>

        <div className="border border-indigo-400/25 bg-indigo-500/10 p-2.5 text-[11px] leading-5 text-zinc-300">
          <div className="mb-1 font-mono text-[10px] font-semibold tracking-wider text-indigo-300">
            REMOTE CONTROL
          </div>
          {remote?.urls?.length ? (
            remote.urls.map((url, i) => {
              const isTunnel = url.includes('trycloudflare.com')
              const isFirst = i === 0
              return (
                <div key={url} className={`break-all ${isTunnel ? 'font-semibold text-emerald-300' : 'text-zinc-300'}`}>
                  {isTunnel ? '🌐 ' : isFirst ? '★ ' : '  '}
                  {url}
                </div>
              )
            })
          ) : (
            <div className="text-zinc-500">Starting server…</div>
          )}
          {remote?.error ? <div className="mt-1 text-rose-300">{remote.error}</div> : null}
        </div>

        <div className="border border-white/10 bg-[#111115] p-2.5 font-mono text-[10px] leading-5 text-zinc-400">
          Option+Cmd+H all tabs · Option+Cmd+J current tab · Option+Cmd+C click-through · Option+Cmd+S hide · Option+Cmd+M mic · Option+Cmd+R reset · Option+Cmd+[ / ] opacity
        </div>
      </div>
    </div>
  )
}
