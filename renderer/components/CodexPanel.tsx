import { useEffect, useRef, useState } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { Circle, Focus, Folder, Info, Play, Send, Square, TerminalSquare } from 'lucide-react'

const DEFAULT_CWD = '/Users/udaypb/Documents/tech_interviews_2026'
const TRANSCRIBE_HINT = 'Transcribe uses Claude, then sends to Codex'

type Props = {
  visible: boolean
}

export function CodexPanel({ visible }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const runningRef = useRef(false)
  const [cwd, setCwd] = useState(DEFAULT_CWD)
  const [prompt, setPrompt] = useState('')
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState('Idle')

  useEffect(() => {
    if (!containerRef.current) return

    const terminal = new Terminal({
      cursorBlink: true,
      convertEol: true,
      fontFamily: 'Menlo, Monaco, Consolas, monospace',
      fontSize: 12,
      lineHeight: 1.15,
      theme: {
        background: '#0d0f14',
        foreground: '#e5e7eb',
        cursor: '#38bdf8',
        selectionBackground: '#0ea5e955',
      },
    })
    const fit = new FitAddon()
    terminal.loadAddon(fit)

    // Intercept link clicks — localhost URLs open as an in-app tab, external URLs via system browser.
    const links = new WebLinksAddon((_event, url) => {
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(url)) {
        void window.wisp.openLocalhost(url)
      } else {
        void window.wisp.openExternal(url)
      }
    })
    terminal.loadAddon(links)

    terminal.open(containerRef.current)
    terminal.writeln('Codex terminal ready.')
    terminal.writeln('Start a session, then use the terminal normally.')

    const dataDisposable = terminal.onData((data) => {
      void window.wisp.writeCodex(data)
    })
    terminalRef.current = terminal
    fitRef.current = fit

    const offChunk = window.wisp.on('codex:chunk', (chunk) => {
      terminal.write(String(chunk))
    })
    const offExit = window.wisp.on('codex:exit', (payload) => {
      const value = payload as { exitCode?: number; signal?: number }
      runningRef.current = false
      setRunning(false)
      setStatus(`Exited ${value.exitCode ?? value.signal ?? ''}`.trim())
    })
    const offScroll = window.wisp.on('codex:scroll', (lines) => {
      terminal.scrollLines(Number(lines))
    })

    const observer = new ResizeObserver(() => {
      fitTerminal()
    })
    observer.observe(containerRef.current)
    window.setTimeout(fitTerminal, 0)

    return () => {
      observer.disconnect()
      offChunk()
      offExit()
      offScroll()
      dataDisposable.dispose()
      terminal.dispose()
      terminalRef.current = null
      fitRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!visible) return
    const rafId = window.requestAnimationFrame(() => {
      try {
        if (containerRef.current && containerRef.current.offsetWidth > 0) {
          fitRef.current?.fit()
        }
      } catch {
        // Ignore transient layout errors during mount/open.
      }
      fitTerminal()
    })
    const timerId = window.setTimeout(() => {
      fitTerminal()
      terminalRef.current?.focus()
    }, 0)
    return () => {
      window.cancelAnimationFrame(rafId)
      window.clearTimeout(timerId)
    }
  }, [visible])

  async function start() {
    const terminal = terminalRef.current
    if (!terminal || runningRef.current) return

    try {
      terminal.clear()
      terminal.writeln(`Starting Codex in ${cwd}`)
      fitTerminal()
      const result = await window.wisp.startCodex({
        cwd,
        cols: terminal.cols,
        rows: terminal.rows,
      })
      if (!result.ok) {
        setStatus(result.error || 'Failed to start')
        terminal.writeln(result.error || 'Failed to start Codex.')
        return
      }
      runningRef.current = true
      setRunning(true)
      setStatus('Running')
      terminal.focus()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setStatus(message)
      terminal.writeln(message)
    }
  }

  async function stop() {
    await window.wisp.stopCodex()
    runningRef.current = false
    setRunning(false)
    setStatus('Stopped')
  }

  async function sendPrompt() {
    const value = prompt.trim()
    if (!value) return
    await window.wisp.writeCodex(`${value}\r`)
    setPrompt('')
    terminalRef.current?.focus()
  }

  function fitTerminal() {
    const terminal = terminalRef.current
    const fit = fitRef.current
    if (!terminal || !fit || !containerRef.current || containerRef.current.offsetWidth === 0) return
    try {
      fit.fit()
      if (runningRef.current) {
        void window.wisp.resizeCodex(terminal.cols, terminal.rows)
      }
    } catch {
      // xterm can throw while the container is detached or hidden during React layout.
    }
  }

  return (
    <div className={`${visible ? 'flex' : 'hidden'} min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden bg-wisp-window`}>
      {/* Top Toolbar */}
      <div className="wisp-glass-chrome flex min-h-[38px] shrink-0 items-center gap-1.5 border-b border-wisp-border px-2.5 py-1">
        <TerminalSquare
          size={15}
          className="shrink-0 text-wisp-accent"
          aria-hidden="true"
        />
        <div className="relative flex min-w-0 flex-1 items-center">
          <Folder
            size={13}
            className="pointer-events-none absolute left-2 shrink-0 text-wisp-text-muted"
            aria-hidden="true"
          />
          <input
            type="text"
            value={cwd}
            onChange={(event) => setCwd(event.target.value)}
            disabled={running}
            placeholder="Working directory"
            aria-label="Codex working directory"
            title={cwd}
            className="wisp-input h-7 w-full min-w-0 pl-7 pr-2 font-mono text-[11px] disabled:cursor-not-allowed disabled:opacity-55"
          />
        </div>
        <button
          type="button"
          title="Start Codex session"
          aria-label="Start Codex session"
          onClick={() => void start()}
          disabled={running}
          className="wisp-transition wisp-pressable grid h-7 w-7 shrink-0 place-items-center rounded-md bg-emerald-600 text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Play size={13} />
        </button>
        <button
          type="button"
          title="Stop Codex session"
          aria-label="Stop Codex session"
          onClick={() => void stop()}
          disabled={!running}
          className="wisp-transition wisp-pressable grid h-7 w-7 shrink-0 place-items-center rounded-md bg-rose-600 text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Square size={12} />
        </button>
        <button
          type="button"
          title="Focus Codex terminal"
          aria-label="Focus Codex terminal"
          onClick={() => terminalRef.current?.focus()}
          className="wisp-btn-subtle wisp-transition wisp-pressable grid h-7 w-7 shrink-0 place-items-center border border-wisp-border bg-wisp-surface text-wisp-text-secondary hover:text-wisp-text"
        >
          <Focus size={13} />
        </button>
      </div>

      {/* Smoked-Dark Terminal Canvas inside Adaptive Frosted Container */}
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden bg-wisp-window p-2">
        <div className="h-full w-full min-w-0 overflow-hidden rounded-lg border border-wisp-border bg-[#0d0f14] p-1.5 shadow-inner">
          <div ref={containerRef} className="h-full w-full min-w-0 overflow-hidden" />
        </div>
      </div>

      {/* Bottom Prompt Bar */}
      <div className="wisp-glass-chrome flex shrink-0 items-center gap-2 border-t border-wisp-border px-2.5 py-1.5">
        <div
          title={`${status} · ${TRANSCRIBE_HINT}`}
          aria-label={`Codex status: ${status}. ${TRANSCRIBE_HINT}`}
          className="flex max-w-[84px] shrink-0 items-center gap-1.5 rounded-full border border-wisp-border bg-wisp-surface px-2 py-0.5 text-[10px] font-medium text-wisp-text-secondary"
        >
          <Circle
            size={7}
            className={
              running
                ? 'shrink-0 fill-emerald-500 text-emerald-500'
                : 'shrink-0 fill-wisp-text-muted text-wisp-text-muted'
            }
          />
          <span className="truncate">{status}</span>
        </div>

        <span
          title={TRANSCRIBE_HINT}
          aria-label={TRANSCRIBE_HINT}
          className="inline-flex shrink-0 items-center text-[10px] text-wisp-text-muted"
        >
          <Info size={13} className="shrink-0 text-wisp-accent min-[560px]:hidden" />
          <span className="hidden whitespace-nowrap min-[560px]:inline">{TRANSCRIBE_HINT}</span>
        </span>

        <input
          type="text"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void sendPrompt()
          }}
          placeholder="Paste prompt"
          aria-label="Paste prompt to send to Codex"
          className="wisp-input h-7 min-w-0 flex-1 px-2.5 text-xs"
        />

        <button
          type="button"
          title="Send prompt to Codex (Enter)"
          aria-label="Send prompt to Codex"
          onClick={() => void sendPrompt()}
          disabled={!running || !prompt.trim()}
          className="wisp-btn-primary wisp-transition wisp-pressable grid h-7 w-7 shrink-0 place-items-center"
        >
          <Send size={13} />
        </button>
      </div>
    </div>
  )
}
