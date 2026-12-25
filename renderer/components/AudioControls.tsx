import { Mic, MicOff } from 'lucide-react'

type Props = {
  on: boolean
  pending: boolean
  onToggle: () => void
  onCurrent: boolean
  pendingCurrent: boolean
  onToggleCurrent: () => void
  transcript?: string
}

export function AudioControls({
  on,
  pending,
  onToggle,
  onCurrent,
  pendingCurrent,
  onToggleCurrent,
  transcript,
}: Props) {
  const busy = pending || pendingCurrent
  return (
    <div className="flex h-[44px] shrink-0 items-center gap-1.5 border-t border-white/10 bg-[#0b0b0e]/95 px-2.5 text-xs">
      <button
        title={onCurrent ? 'Stop transcription (current tab)' : 'Transcribe to current tab'}
        onClick={onToggleCurrent}
        disabled={busy}
        className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded px-2.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
          onCurrent
            ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/40'
            : 'bg-white/[0.06] text-zinc-300 hover:bg-white/12 hover:text-white'
        }`}
      >
        {pendingCurrent ? (
          <MicOff size={12} className="animate-spin opacity-60" />
        ) : onCurrent ? (
          <Mic size={12} className="animate-pulse text-sky-300" />
        ) : (
          <MicOff size={12} />
        )}
        <span>{pendingCurrent ? '...' : onCurrent ? 'Tab Live' : 'Tab'}</span>
      </button>

      <button
        title={on ? 'Stop transcription (Option+Cmd+M)' : 'Transcribe to all tabs (Option+Cmd+M)'}
        onClick={onToggle}
        disabled={busy}
        className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded px-2.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
          on
            ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40'
            : 'bg-white/[0.06] text-zinc-300 hover:bg-white/12 hover:text-white'
        }`}
      >
        {pending ? (
          <Mic size={12} className="animate-spin opacity-60" />
        ) : on ? (
          <Mic size={12} className="animate-pulse text-emerald-300" />
        ) : (
          <Mic size={12} />
        )}
        <span>{pending ? '...' : on ? 'All Live' : 'All'}</span>
      </button>

      <div className="flex min-w-0 flex-1 items-center gap-1.5 px-1.5">
        {transcript ? (
          <>
            <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-400" />
            <span className="truncate text-[11px] text-zinc-300">{transcript}</span>
          </>
        ) : (
          <span className="ml-auto font-mono text-[10px] tracking-wider text-zinc-500">
            {on || onCurrent ? 'LISTENING' : 'READY'}
          </span>
        )}
      </div>
    </div>
  )
}
