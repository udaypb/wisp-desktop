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
    <nav
      aria-label="AI providers"
      className="wisp-glass-chrome flex h-[38px] shrink-0 items-center gap-1 border-b border-wisp-border px-2"
    >
      <div className="no-drag no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
        {BUILTIN_SERVICES.map(({ id, label, icon: Icon }) => {
          const isActive = !codexActive && active === id
          return (
            <button
              type="button"
              key={id}
              title={`Switch to ${label}`}
              aria-label={`Switch to ${label}`}
              aria-pressed={isActive}
              onClick={() => onChange(id)}
              className={`wisp-transition wisp-pressable inline-flex h-[30px] shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 text-[11.5px] font-medium min-[460px]:px-2 ${
                isActive
                  ? 'border-wisp-border-strong bg-wisp-active text-wisp-text shadow-[inset_0_-2px_0_var(--wisp-accent)]'
                  : 'border-transparent text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text'
              }`}
            >
              <Icon size={11} className={`shrink-0 ${isActive ? 'text-wisp-accent' : 'opacity-80'}`} />
              <span>{label}</span>
            </button>
          )
        })}

        {customProviders.map((provider) => {
          const isActive = !codexActive && active === provider.id
          return (
            <div
              key={provider.id}
              className={`group wisp-transition inline-flex h-[30px] shrink-0 items-center rounded-md border ${
                isActive
                  ? 'border-wisp-border-strong bg-wisp-active text-wisp-text shadow-[inset_0_-2px_0_var(--wisp-accent)]'
                  : 'border-transparent text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text'
              }`}
            >
              <button
                type="button"
                title={`${provider.label} (${provider.url})`}
                aria-label={`Switch to ${provider.label}`}
                aria-pressed={isActive}
                onClick={() => onChange(provider.id)}
                className="wisp-pressable inline-flex h-full items-center gap-1 pl-2 pr-1 text-[11.5px] font-medium"
              >
                <Globe size={11} className="shrink-0 text-teal-700 dark:text-teal-400" />
                <span className="max-w-[100px] truncate">{provider.label}</span>
              </button>
              {onRemoveProvider ? (
                <button
                  type="button"
                  title={`Remove ${provider.label}`}
                  aria-label={`Remove ${provider.label}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    onRemoveProvider(provider.id)
                  }}
                  className="wisp-transition mr-1 grid h-4 w-4 shrink-0 place-items-center rounded text-wisp-text-muted opacity-0 hover:bg-wisp-hover hover:text-rose-600 focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 dark:hover:text-rose-300"
                >
                  <X size={10} />
                </button>
              ) : null}
            </div>
          )
        })}

        {onOpenCodex ? (
          <button
            type="button"
            title="Codex CLI terminal"
            aria-label="Open Codex CLI terminal"
            aria-pressed={codexActive}
            onClick={onOpenCodex}
            className={`wisp-transition wisp-pressable inline-flex h-[30px] shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 text-[11.5px] font-medium min-[460px]:px-2 ${
              codexActive
                ? 'border-wisp-border-strong bg-wisp-active text-wisp-text shadow-[inset_0_-2px_0_var(--wisp-accent)]'
                : 'border-transparent text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text'
            }`}
          >
            <TerminalSquare size={11} className={`shrink-0 ${codexActive ? 'text-wisp-accent' : 'opacity-80'}`} />
            <span>Codex</span>
          </button>
        ) : null}
      </div>

      {onAddProvider ? (
        <button
          type="button"
          title="Add custom AI provider"
          aria-label="Add custom AI provider"
          onClick={onAddProvider}
          className="no-drag wisp-btn-subtle wisp-pressable grid h-7 w-7 shrink-0 place-items-center rounded-md"
        >
          <Plus size={13} />
        </button>
      ) : null}
    </nav>
  )
}
