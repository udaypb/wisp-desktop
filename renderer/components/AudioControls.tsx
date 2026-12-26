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
    <div className="wisp-glass-chrome flex h-[44px] shrink-0 items-center gap-1.5 border-t border-wisp-border px-2.5 text-xs">
      <button
        type="button"
        title={onCurrent ? 'Stop dictation into active tab' : 'Dictate into active tab'}
        aria-label={onCurrent ? 'Stop dictation into active tab' : 'Dictate into active tab'}
        aria-pressed={onCurrent}
        onClick={onToggleCurrent}
        disabled={busy}
        className={`wisp-transition wisp-pressable inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-45 ${
          onCurrent
            ? 'border-sky-500/40 bg-sky-500/15 text-sky-800 dark:text-sky-300'
            : 'border-wisp-border bg-wisp-surface text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text'
        }`}
      >
        {pendingCurrent ? (
          <MicOff size={12} className="animate-spin opacity-60" />
        ) : onCurrent ? (
          <>
            <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-sky-600 dark:bg-sky-300" />
            <Mic size={12} className="text-sky-800 dark:text-sky-300" />
          </>
        ) : (
          <MicOff size={12} />
        )}
        <span>{pendingCurrent ? '...' : onCurrent ? 'Tab Live' : 'Tab'}</span>
      </button>

      <button
        type="button"
        title={on ? 'Stop dictating into all 4 AI tabs (⌥⌘M)' : 'Dictate into all 4 AI tabs (⌥⌘M)'}
        aria-label={on ? 'Stop dictating into all 4 AI tabs' : 'Dictate into all 4 AI tabs'}
        aria-pressed={on}
        onClick={onToggle}
        disabled={busy}
        className={`wisp-transition wisp-pressable inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-45 ${
          on
            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
            : 'border-wisp-border bg-wisp-surface text-wisp-text-secondary hover:bg-wisp-hover hover:text-wisp-text'
        }`}
      >
        {pending ? (
          <Mic size={12} className="animate-spin opacity-60" />
        ) : on ? (
          <>
            <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-600 dark:bg-emerald-300" />
            <Mic size={12} className="text-emerald-800 dark:text-emerald-300" />
          </>
        ) : (
          <Mic size={12} />
        )}
        <span>{pending ? '...' : on ? 'All Live' : 'All'}</span>
      </button>

      <div className="flex min-w-0 flex-1 items-center gap-1.5 px-1.5">
        {transcript ? (
          <>
            <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-500 dark:bg-emerald-400" />
            <span className="min-w-0 truncate text-[11px] text-wisp-text-secondary" title={transcript}>
              {transcript}
            </span>
          </>
        ) : (
          <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] tracking-wider text-wisp-text-muted">
            {on || onCurrent ? (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500 dark:bg-emerald-400" />
            ) : null}
            {on || onCurrent ? 'Listening' : 'Ready'}
          </span>
        )}
      </div>
    </div>
  )
}
