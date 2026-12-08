import { Mic, MicOff } from 'lucide-react'

type Props = {
  on: boolean
  pending: boolean
  onToggle: () => void
  onCurrent: boolean
  pendingCurrent: boolean
  onToggleCurrent: () => void
}

export function AudioControls({ on, pending, onToggle, onCurrent, pendingCurrent, onToggleCurrent }: Props) {
  const busy = pending || pendingCurrent
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-white/10 bg-zinc-950/75 px-3 py-1.5 text-xs">
      <button
        title={onCurrent ? 'Stop transcription (current tab)' : 'Start transcription (current tab only)'}
        onClick={onToggleCurrent}
        disabled={busy}
        className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${onCurrent ? 'bg-sky-500/90 text-white' : 'bg-white/10 text-white/65 hover:bg-white/20'}`}
      >
        {pendingCurrent ? <MicOff size={14} className="animate-spin opacity-60" /> : onCurrent ? <Mic size={14} className="animate-pulse" /> : <MicOff size={14} />}
        {pendingCurrent ? '…' : onCurrent ? 'Listening' : 'Tab'}
      </button>
      <button
        title={on ? 'Stop transcription (Cmd+Shift+M)' : 'Start transcription — all tabs (Cmd+Shift+M)'}
        onClick={onToggle}
        disabled={busy}
        className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${on ? 'bg-emerald-500/90 text-white' : 'bg-white/10 text-white/65 hover:bg-white/20'}`}
      >
        {pending ? <Mic size={14} className="animate-spin opacity-60" /> : on ? <Mic size={14} className="animate-pulse" /> : <Mic size={14} />}
        {pending ? '…' : on ? 'Listening' : 'Transcribe'}
      </button>
    </div>
  )
}
