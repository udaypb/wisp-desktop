import { Layers, Sparkles, X } from 'lucide-react'

type Props = {
  opacity: number
  onChange: (nextOpacity: number) => void
  onClose: () => void
}

const PRESETS: Array<{ label: string; value: number }> = [
  { label: 'Translucent', value: 0.45 },
  { label: 'Balanced', value: 0.75 },
  { label: 'Opaque', value: 1.0 },
]

export function IntensityOverlay({ opacity, onChange, onClose }: Props) {
  const clamped = Math.min(1, Math.max(0.1, Number.isFinite(opacity) ? opacity : 1))
  const percent = Math.round(clamped * 100)
  const modeLabel = clamped >= 0.99 ? 'Opaque' : clamped <= 0.55 ? 'Translucent' : 'Balanced'
  const sliderProgress = Math.round(((clamped - 0.1) / 0.9) * 100)

  return (
    <div
      className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/25 p-3 dark:bg-black/45"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Window Intensity"
        onClick={(e) => e.stopPropagation()}
        className="wisp-glass-modal omni-center-enter flex max-h-full w-full max-w-[348px] flex-col overflow-y-auto rounded-2xl p-4"
      >
        {/* Header */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-wisp-accent-soft text-wisp-accent">
              <Layers size={14} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-xs font-semibold tracking-tight text-wisp-text">
                Surface Intensity
              </h2>
              <p className="truncate text-[11px] text-wisp-text-secondary">
                {percent}% · {modeLabel}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="Close intensity slider (Esc)"
            aria-label="Close intensity slider"
            className="wisp-btn-subtle wisp-pressable grid h-7 w-7 shrink-0 place-items-center rounded-md border border-wisp-border text-wisp-text-secondary hover:text-wisp-text"
          >
            <X size={13} />
          </button>
        </div>

        {/* Centered Animated Glass Stage */}
        <div
          aria-hidden="true"
          className="relative mb-3.5 flex h-24 w-full items-center justify-center overflow-hidden rounded-xl border border-wisp-border bg-wisp-input"
        >
          {/* Stylized desktop backdrop behind the simulated browser */}
          <div className="absolute inset-0 grid grid-cols-6 gap-1.5 p-2.5 opacity-75">
            <div className="col-span-2 rounded-md bg-indigo-500/30" />
            <div className="col-span-4 rounded-md bg-sky-500/25" />
            <div className="col-span-3 rounded-md bg-emerald-500/25" />
            <div className="col-span-3 rounded-md bg-amber-500/25" />
          </div>

          {/* Pulsing ambient halo */}
          <div
            className="omni-pulse-ring pointer-events-none absolute h-20 w-44 rounded-2xl border border-indigo-400/50"
            style={{ opacity: 0.35 + (1 - clamped) * 0.45 }}
          />

          {/* Floating foreground browser card reflecting live intensity */}
          <div
            className="omni-float relative flex h-14 w-36 flex-col justify-between overflow-hidden rounded-xl border border-white/25 px-2.5 py-2 shadow-lg transition-colors duration-150"
            style={{
              backgroundColor: `rgba(24, 27, 36, ${clamped.toFixed(2)})`,
            }}
          >
            <div className="omni-shimmer pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-transparent via-white/25 to-transparent" />
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
                <span className="h-1.5 w-6 rounded-full bg-white/75" />
              </div>
              <Sparkles size={10} className="text-indigo-300" />
            </div>
            <div className="space-y-1">
              <div className="h-1.5 w-24 rounded-full bg-white/70" />
              <div className="h-1.5 w-16 rounded-full bg-white/45" />
            </div>
          </div>
        </div>

        {/* Intensity Slider */}
        <div className="mb-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-medium text-wisp-text-secondary">
            <span>Translucent</span>
            <span>Opaque</span>
          </div>
          <input
            type="range"
            min="0.1"
            max="1"
            step="0.01"
            value={clamped}
            onChange={(e) => onChange(Number(e.target.value))}
            aria-label="Window intensity slider"
            className="omni-intensity-slider w-full cursor-pointer"
            style={{
              background: `linear-gradient(to right, var(--wisp-accent-solid) ${sliderProgress}%, var(--wisp-border-strong) ${sliderProgress}%)`,
            }}
          />
        </div>

        {/* Quick Presets */}
        <div className="mb-3.5 grid grid-cols-3 gap-1.5">
          {PRESETS.map((preset) => {
            const active = Math.abs(clamped - preset.value) < 0.04
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => onChange(preset.value)}
                className={`wisp-transition wisp-pressable rounded-lg border px-2 py-1.5 text-[11px] font-medium ${
                  active
                    ? 'border-wisp-accent bg-wisp-accent-soft font-semibold text-wisp-text'
                    : 'border-wisp-border bg-wisp-surface text-wisp-text-secondary hover:border-wisp-border-strong hover:text-wisp-text'
                }`}
              >
                {preset.label}
              </button>
            )
          })}
        </div>

        {/* Primary CTA */}
        <button
          type="button"
          onClick={onClose}
          className="wisp-btn-primary wisp-pressable h-8 w-full rounded-lg text-xs font-semibold"
        >
          Continue to AI Browser
        </button>
      </div>
    </div>
  )
}
