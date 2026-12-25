import { Bot, BrainCircuit, Globe, Plus, Search, Sparkles, TerminalSquare, X } from 'lucide-react'
import type { CustomProvider, ServiceId } from '../types'

const BUILTIN_SERVICES: Array<{ id: ServiceId; label: string; icon: typeof Bot }> = [
  { id: 'chatgpt', label: 'ChatGPT', icon: Bot },
  { id: 'claude', label: 'Claude', icon: BrainCircuit },
  { id: 'gemini', label: 'Gemini', icon: Sparkles },
  { id: 'perplexity', label: 'Perp', icon: Search },
]

type Props = {
  active: ServiceId
  onChange: (service: ServiceId) => void
  customProviders?: CustomProvider[]
  onAddProvider?: () => void
  onRemoveProvider?: (id: string) => void
  codexActive?: boolean
  onOpenCodex?: () => void
}

export function BrowserPane({
  active,
  onChange,
  customProviders = [],
  onAddProvider,
  onRemoveProvider,
  codexActive = false,
  onOpenCodex,
}: Props) {
  return (
    <div className="flex h-[38px] shrink-0 items-center gap-0.5 border-b border-white/10 bg-[#0b0b0e]/95 px-2">
      <div className="no-drag no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
        {BUILTIN_SERVICES.map(({ id, label, icon: Icon }) => {
          const isActive = !codexActive && active === id
          return (
            <button
              key={id}
              title={label}
              onClick={() => onChange(id)}
              className={`inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded px-2.5 text-[11px] font-medium transition ${
                isActive
                  ? 'bg-white/12 text-white shadow-[inset_0_-2px_0_#818cf8]'
                  : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
              }`}
            >
              <Icon size={12} className="shrink-0 opacity-80" />
              <span>{label}</span>
            </button>
          )
        })}

        {customProviders.map((provider) => {
          const isActive = !codexActive && active === provider.id
          return (
            <div
              key={provider.id}
              className={`group inline-flex h-[30px] shrink-0 items-center rounded transition ${
                isActive
                  ? 'bg-white/12 text-white shadow-[inset_0_-2px_0_#2dd4bf]'
                  : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
              }`}
            >
              <button
                title={`${provider.label} (${provider.url})`}
                onClick={() => onChange(provider.id)}
                className="inline-flex h-full items-center gap-1.5 pl-2.5 pr-1.5 text-[11px] font-medium"
              >
                <Globe size={11} className="shrink-0 text-teal-400/80" />
                <span className="max-w-[78px] truncate">{provider.label}</span>
              </button>
              {onRemoveProvider ? (
                <button
                  title={`Remove ${provider.label}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    onRemoveProvider(provider.id)
                  }}
                  className="mr-1 hidden h-4 w-4 place-items-center rounded text-zinc-500 hover:bg-white/10 hover:text-rose-300 group-hover:grid"
                >
                  <X size={10} />
                </button>
              ) : null}
            </div>
          )
        })}

        {onOpenCodex ? (
          <button
            title="Codex CLI"
            onClick={onOpenCodex}
            className={`inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded px-2.5 text-[11px] font-medium transition ${
              codexActive
                ? 'bg-white/12 text-white shadow-[inset_0_-2px_0_#818cf8]'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
            }`}
          >
            <TerminalSquare size={12} className="shrink-0 opacity-80" />
            <span>Codex</span>
          </button>
        ) : null}
      </div>

      {onAddProvider ? (
        <button
          title="Add custom AI provider"
          onClick={onAddProvider}
          className="no-drag ml-1 grid h-7 w-7 shrink-0 place-items-center rounded text-zinc-400 transition hover:bg-white/10 hover:text-white"
        >
          <Plus size={13} />
        </button>
      ) : null}
    </div>
  )
}
