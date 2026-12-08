import { useEffect, useRef, useState } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { Circle, Focus, Folder, Play, Square, Send, TerminalSquare } from 'lucide-react'

const DEFAULT_CWD = '/Users/udaypb/Documents/tech_interviews_2026'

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
        background: '#09090b',
        foreground: '#e5e7eb',
        cursor: '#38bdf8',
        selectionBackground: '#0ea5e955',
      },
    })
    const fit = new FitAddon()
    terminal.loadAddon(fit)

    // Intercept link clicks — localhost URLs open as an in-app tab, others open normally.
    const links = new WebLinksAddon((_event, url) => {
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(url)) {
        void window.wisp.openLocalhost(url)
      } else {
        window.open(url, '_blank')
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
    window.setTimeout(() => {
      fitTerminal()
      terminalRef.current?.focus()
    }, 0)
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
    <div className={`${visible ? 'flex' : 'hidden'} min-h-0 flex-1 flex-col bg-zinc-950`}>
      <div className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-black/70 px-2 py-1.5">
        <TerminalSquare size={15} className="shrink-0 text-sky-300" />
        <div className="flex min-w-0 flex-1 items-center gap-1 rounded-md border border-white/10 bg-black/35 px-2">
          <Folder size={13} className="shrink-0 text-white/45" />
          <input
            value={cwd}
            onChange={(event) => setCwd(event.target.value)}
            disabled={running}
            className="h-8 min-w-0 flex-1 bg-transparent text-[11px] text-white/80 outline-none disabled:opacity-55"
          />
        </div>
        <button
          title="Start Codex"
          onClick={start}
          disabled={running}
          className="grid h-8 w-8 place-items-center rounded-md bg-emerald-500/80 text-white hover:bg-emerald-500 disabled:opacity-35"
        >
          <Play size={14} />
        </button>
        <button
          title="Stop Codex"
          onClick={stop}
          disabled={!running}
          className="grid h-8 w-8 place-items-center rounded-md bg-red-500/80 text-white hover:bg-red-500 disabled:opacity-35"
        >
          <Square size={13} />
        </button>
        <button
          title="Focus Codex terminal"
          onClick={() => terminalRef.current?.focus()}
          className="grid h-8 w-8 place-items-center rounded-md bg-white/10 text-white/75 hover:bg-white/20"
        >
          <Focus size={13} />
        </button>
      </div>

      <div ref={containerRef} className="min-h-0 flex-1 overflow-hidden bg-zinc-950 p-1" />

      <div className="flex shrink-0 items-center gap-2 border-t border-white/10 bg-black/75 px-2 py-1.5">
        <div className="flex items-center gap-1 text-[10px] text-white/45">
          <Circle size={8} className={running ? 'fill-emerald-400 text-emerald-400' : 'fill-zinc-500 text-zinc-500'} />
          <span className="max-w-[82px] truncate">{status}</span>
        </div>
        <div className="hidden text-[10px] text-white/40 min-[560px]:block">Transcribe uses Claude, then sends to Codex</div>
        <input
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void sendPrompt()
          }}
          placeholder="Paste prompt"
          className="h-8 min-w-0 flex-1 rounded-md border border-white/10 bg-white/5 px-2 text-xs text-white outline-none focus:border-sky-400"
        />
        <button
          title="Send prompt"
          onClick={sendPrompt}
          disabled={!running || !prompt.trim()}
          className="grid h-8 w-8 place-items-center rounded-md bg-sky-500/80 text-white hover:bg-sky-500 disabled:opacity-35"
        >
          <Send size={13} />
        </button>
      </div>
    </div>
  )
}
