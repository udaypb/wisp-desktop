import type { TranscriptLine } from '../types'

type Props = {
  lines: TranscriptLine[]
}

export function Transcript({ lines }: Props) {
  return (
    <div className="wisp-glass-chrome no-scrollbar h-14 shrink-0 overflow-hidden border-t border-wisp-border px-3 py-1.5">
      {lines.length === 0 ? (
        <div className="text-xs text-wisp-text-muted">Transcription appears here when mic audio is on.</div>
      ) : (
        <div className="space-y-1">
          {lines.slice(-2).map((line) => (
            <div key={`${line.at}-${line.source}`} className="truncate text-xs leading-5 text-wisp-text-secondary">
              <span
                className={
                  line.source === 'mic'
                    ? 'font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-300'
                    : 'font-mono text-[10px] font-semibold text-sky-600 dark:text-sky-300'
                }
              >
                {line.source.toUpperCase()}:
              </span>{' '}
              {line.text}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
