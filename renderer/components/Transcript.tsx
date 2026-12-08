import type { TranscriptLine } from '../types'

type Props = {
  lines: TranscriptLine[]
}

export function Transcript({ lines }: Props) {
  return (
    <div className="no-scrollbar h-14 shrink-0 overflow-hidden border-t border-white/10 bg-black/70 px-3 py-1.5">
      {lines.length === 0 ? (
        <div className="text-xs text-white/30">Transcription appears here when mic audio is on.</div>
      ) : (
        <div className="space-y-1">
          {lines.slice(-2).map((line) => (
            <div key={`${line.at}-${line.source}`} className="truncate text-xs leading-5 text-white/75">
              <span className={line.source === 'mic' ? 'text-emerald-300' : 'text-sky-300'}>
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
