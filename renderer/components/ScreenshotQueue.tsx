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
    <div className="flex shrink-0 items-center gap-2 border-t border-white/10 bg-zinc-950/70 px-3 py-1.5">
      {[0, 1].map((index) => (
        <div key={index} className="relative h-9 w-14 overflow-hidden rounded-md border border-white/10 bg-white/8">
          {queue[index] ? (
            <>
              <img src={queue[index].dataUrl} className="h-full w-full object-cover" />
              <button
                title="Remove screenshot"
                onClick={() => onDelete(queue[index].id)}
                className="absolute right-0 top-0 grid h-5 w-5 place-items-center bg-red-500/85 text-white"
              >
                <X size={12} />
              </button>
            </>
          ) : (
            <div className="grid h-full place-items-center text-[11px] text-white/30">{index + 1}</div>
          )}
        </div>
      ))}

      <button
        title="Take screenshot"
        onClick={onTake}
        className="grid h-9 w-9 place-items-center rounded-md bg-white/10 text-white/80 hover:bg-white/20"
      >
        <Camera size={16} />
      </button>
      <button
        title="Delete last screenshot"
        onClick={onDeleteLast}
        disabled={queue.length === 0}
        className="grid h-9 w-9 place-items-center rounded-md bg-white/10 text-white/80 hover:bg-white/20 disabled:opacity-30"
      >
        <Trash2 size={15} />
      </button>
      <button
        onClick={onProcess}
        disabled={queue.length === 0 || isProcessing}
        className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-md bg-sky-500 px-3 text-xs font-semibold text-white hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Send size={14} />
        {isProcessing ? 'Analyzing' : 'Analyze'}
      </button>
      <span className="w-7 text-right text-[10px] text-white/40">{queue.length}/2</span>
    </div>
  )
}
