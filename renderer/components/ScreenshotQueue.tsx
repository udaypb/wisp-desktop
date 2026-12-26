import { Camera, Send, Trash2, X } from 'lucide-react'
import type { ScreenshotPreview } from '../types'

type Props = {
  queue: ScreenshotPreview[]
  isProcessing: boolean
  onTake: () => void
  onDelete: (id: string) => void
  onDeleteLast: () => void
  onProcess: () => void
}

export function ScreenshotQueue({ queue, isProcessing, onTake, onDelete, onDeleteLast, onProcess }: Props) {
  return (
    <div className="wisp-glass-chrome flex shrink-0 items-center gap-2 border-t border-wisp-border px-3 py-1.5">
      {[0, 1].map((index) => (
        <div
          key={index}
          className="wisp-glass-card relative h-9 w-14 overflow-hidden rounded-md"
        >
          {queue[index] ? (
            <>
              <img src={queue[index].dataUrl} alt={`Screenshot ${index + 1}`} className="h-full w-full object-cover" />
              <button
                type="button"
                title={`Remove screenshot ${index + 1}`}
                aria-label={`Remove screenshot ${index + 1}`}
                onClick={() => onDelete(queue[index].id)}
                className="wisp-transition absolute right-0 top-0 grid h-5 w-5 place-items-center rounded-bl-md bg-rose-500/90 text-white hover:bg-rose-500"
              >
                <X size={12} />
              </button>
            </>
          ) : (
            <div className="grid h-full place-items-center text-[11px] font-medium text-wisp-text-muted">
              {index + 1}
            </div>
          )}
        </div>
      ))}

      <button
        type="button"
        title="Take screenshot"
        aria-label="Take screenshot"
        onClick={onTake}
        className="wisp-btn-subtle wisp-transition wisp-pressable grid h-9 w-9 place-items-center rounded-md border border-wisp-border bg-wisp-surface"
      >
        <Camera size={16} />
      </button>
      <button
        type="button"
        title="Delete last screenshot"
        aria-label="Delete last screenshot"
        onClick={onDeleteLast}
        disabled={queue.length === 0}
        className="wisp-btn-subtle wisp-transition wisp-pressable grid h-9 w-9 place-items-center rounded-md border border-wisp-border bg-wisp-surface"
      >
        <Trash2 size={15} />
      </button>
      <button
        type="button"
        title="Analyze queued screenshots"
        aria-label="Analyze queued screenshots"
        onClick={onProcess}
        disabled={queue.length === 0 || isProcessing}
        className="wisp-btn-primary ml-auto inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-xs"
      >
        <Send size={14} />
        {isProcessing ? 'Analyzing…' : 'Analyze'}
      </button>
      <span className="w-7 text-right font-mono text-[10px] text-wisp-text-muted">{queue.length}/2</span>
    </div>
  )
}
