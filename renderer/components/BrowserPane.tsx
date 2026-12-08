import { Bot, BrainCircuit, Search, Settings, Sparkles, TerminalSquare } from 'lucide-react'
import type { ServiceId } from '../types'

const SERVICES: Array<{ id: ServiceId; label: string; icon: typeof Bot }> = [
  { id: 'chatgpt', label: 'ChatGPT', icon: Bot },
  { id: 'claude', label: 'Claude', icon: BrainCircuit },
  { id: 'gemini', label: 'Gemini', icon: Sparkles },
  { id: 'perplexity', label: 'Perp', icon: Search },
]

type Props = {
  active: ServiceId
  onChange: (service: ServiceId) => void
  onOpenSettings?: () => void
  codexActive?: boolean
  onOpenCodex?: () => void
  compact?: boolean
}

export function BrowserPane({ active, onChange, onOpenSettings, codexActive = false, onOpenCodex, compact = false }: Props) {
  return (
    <div className={`${compact ? 'h-12 border-b bg-zinc-950/95 px-2' : 'h-[38px] border-b bg-zinc-950/80 px-1.5'} flex shrink-0 items-center gap-1 border-white/10`}>
      {SERVICES.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          title={label}
          onClick={() => onChange(id)}
          className={`no-drag inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-md px-1.5 font-semibold transition ${
            compact ? 'h-9 text-[12px]' : 'h-7 text-[11px]'
          } ${!codexActive && active === id ? 'bg-white text-zinc-950' : 'bg-white/8 text-white/80 hover:bg-white/15 hover:text-white'
          }`}
        >
          <Icon size={13} className="shrink-0" />
          <span className="truncate">{label}</span>
        </button>
      ))}
      {onOpenCodex ? (
        <button
          title="Codex"
          onClick={onOpenCodex}
          className={`no-drag inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-md px-1.5 font-semibold transition ${
            compact ? 'h-9 text-[12px]' : 'h-7 text-[11px]'
          } ${codexActive ? 'bg-white text-zinc-950' : 'bg-white/8 text-white/80 hover:bg-white/15 hover:text-white'}`}
        >
          <TerminalSquare size={13} className="shrink-0" />
          <span className="truncate">Codex</span>
        </button>
      ) : null}
      {onOpenSettings ? (
        <button
          title="Settings"
          onClick={onOpenSettings}
          className="no-drag grid h-7 w-7 shrink-0 place-items-center rounded-md bg-white/8 text-white/70 transition hover:bg-white/15 hover:text-white"
        >
          <Settings size={14} />
        </button>
      ) : null}
    </div>
  )
}
