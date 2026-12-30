import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { BrowserWindow } from 'electron'
import * as pty from '@homebridge/node-pty-prebuilt-multiarch'
import { getWispMeshEnv } from './wispMesh.js'

type CodexStartOptions = {
  cwd: string
  cols?: number
  rows?: number
}

let codexProcess: pty.IPty | null = null

export function startCodexTerminal(win: BrowserWindow, options: CodexStartOptions) {
  stopCodexTerminal()

  const cwd = resolveCwd(options.cwd)
  const codexPath = resolveCodexPath()
  const cols = clamp(options.cols ?? 100, 20, 240)
  const rows = clamp(options.rows ?? 30, 8, 80)

  codexProcess = pty.spawn(codexPath, ['--cd', cwd, '--no-alt-screen', '-s', 'danger-full-access'], {
    name: 'xterm-256color',
    cols,
    rows,
    cwd,
    env: {
      ...process.env,
      ...getWispMeshEnv(),
      PATH: buildPath(),
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
    },
  })

  codexProcess.onData((data) => {
    win.webContents.send('codex:chunk', data)
  })

  codexProcess.onExit(({ exitCode, signal }) => {
    win.webContents.send('codex:exit', { exitCode, signal })
    codexProcess = null
  })

  return { ok: true, cwd, codexPath }
}

export function writeCodexTerminal(data: string) {
  if (!codexProcess) return { ok: false, error: 'Codex terminal is not running.' }
  codexProcess.write(data)
  return { ok: true }
}

// Paste text into Codex without submitting — user can review/edit before pressing Enter.
export function pasteToCodexTerminal(text: string) {
  const value = text.trim()
  if (!value) return { ok: false, error: 'No text to paste to Codex.' }
  if (!codexProcess) return { ok: false, error: 'Codex terminal is not running.' }

  codexProcess.write(`\x1b[200~${value}\x1b[201~`)
  return { ok: true }
}

export function sendPromptToCodexTerminal(text: string) {
  const value = text.trim()
  if (!value) return { ok: false, error: 'No text to send to Codex.' }
  if (!codexProcess) return { ok: false, error: 'Codex terminal is not running.' }

  // Send prompt text as bracketed paste so multiline content lands in the
  // composer as text, then submit as a separate key event after Codex digests it.
  codexProcess.write(`\x1b[200~${value}\x1b[201~`)
  setTimeout(() => {
    codexProcess?.write('\r')
  }, 180)

  return { ok: true }
}

export function isCodexTerminalRunning() {
  return codexProcess !== null
}

export function resizeCodexTerminal(cols: number, rows: number) {
  if (!codexProcess) return { ok: false, error: 'Codex terminal is not running.' }
  codexProcess.resize(clamp(cols, 20, 240), clamp(rows, 8, 80))
  return { ok: true }
}

export function stopCodexTerminal() {
  if (!codexProcess) return { ok: true }
  codexProcess.kill()
  codexProcess = null
  return { ok: true }
}

function resolveCodexPath() {
  const candidates = [
    process.env.CODEX_PATH,
    '/Users/udaypb/.local/bin/codex',
    '/opt/homebrew/bin/codex',
    '/usr/local/bin/codex',
  ].filter(Boolean) as string[]

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate
  }

  const result = spawnSync('/bin/zsh', ['-lc', 'command -v codex'], {
    encoding: 'utf-8',
    env: { ...process.env, PATH: buildPath() },
  })
  const resolved = result.stdout.trim()
  if (result.status === 0 && resolved) return resolved

  throw new Error('Codex CLI was not found. Set CODEX_PATH or install codex in your shell PATH.')
}

function resolveCwd(value: string) {
  const fallback = '/Users/udaypb/Documents/tech_interviews_2026'
  const expanded = expandHome(value.trim() || fallback)
  const resolved = path.resolve(expanded)
  if (!fs.existsSync(resolved)) throw new Error(`Working directory does not exist: ${resolved}`)
  const stat = fs.statSync(resolved)
  if (!stat.isDirectory()) throw new Error(`Working directory is not a directory: ${resolved}`)
  return resolved
}

function expandHome(value: string) {
  if (value === '~') return os.homedir()
  if (value.startsWith('~/')) return path.join(os.homedir(), value.slice(2))
  return value
}

function buildPath() {
  const parts = [
    process.env.PATH,
    '/Users/udaypb/.local/bin',
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
  ].filter(Boolean)
  return [...new Set(parts.join(':').split(':').filter(Boolean))].join(':')
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.floor(value)))
}
