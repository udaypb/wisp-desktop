import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { app } from 'electron'

type LocalTranscriptionStatus = {
  running: boolean
  available: boolean
  sessionId: string
  sessionFile: string
  transcriptChars: number
  binaryPath?: string
  modelPath?: string
  lastError?: string
}

let proc: ChildProcessWithoutNullStreams | null = null
let sessionId = ''
let sessionFile = ''
let sessionLines: string[] = []   // refined in-memory lines; file mirrors this
let stdoutRemainder = ''
let lastError = ''
let restartTimer: NodeJS.Timeout | null = null
let intentionallyStopped = false
let onTranscriptUpdate: ((text: string) => void) | null = null

export function setTranscriptUpdateCallback(fn: (text: string) => void) {
  onTranscriptUpdate = fn
}

const NOISE_MARKER_PATTERN = /\[(?:blank_audio|pause|silence|noise|music|applause|inaudible|no audio|sound)\]/gi
const PAREN_NOISE_PATTERN = /\((?:silence|noise|background noise|wind blowing|music|background music|dramatic music|applause|whooshing|keyboard clicking|typing|tapping|clicking|laughter)\)/gi

export function initLocalTranscription() {
  const dir = path.join(app.getPath('userData'), 'transcripts')
  fs.mkdirSync(dir, { recursive: true })
  sessionId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`
  sessionFile = path.join(dir, `${sessionId}.txt`)
  sessionLines = []
  stdoutRemainder = ''
  fs.writeFileSync(sessionFile, '', 'utf-8')
  return startLocalTranscription()
}

export function resetLocalTranscript() {
  sessionLines = []
  stdoutRemainder = ''
  if (sessionFile) fs.writeFile(sessionFile, '', () => undefined)
}

// Flush any partial line still buffered before reading.
export function flushLocalTranscript() {
  const pending = cleanTranscriptLine(stdoutRemainder)
  if (!pending) return
  stdoutRemainder = ''
  addLine(pending)
  persist()
}

// Read the session file — contains only the refined final version of each utterance.
export function getRawTranscriptFile(): string {
  if (!sessionFile) return ''
  try { return fs.readFileSync(sessionFile, 'utf-8').trim() } catch { return '' }
}

export function startLocalTranscription(): LocalTranscriptionStatus {
  if (!sessionFile) initSessionOnly()

  stdoutRemainder = ''

  const binaryPath = resolveWhisperStreamPath()
  const modelPath = resolveWhisperModelPath()
  if (!binaryPath || !modelPath) {
    lastError = [
      !binaryPath ? 'whisper-stream binary not found' : '',
      !modelPath ? 'Whisper ggml model not found' : '',
    ].filter(Boolean).join('; ')
    return getLocalTranscriptionStatus()
  }

  intentionallyStopped = false
  if (proc) return getLocalTranscriptionStatus()

  const threads = String(Math.max(2, Math.min(os.cpus().length - 1, 8)))
  // step=2000, length=5000 → n_new_line=1, whisper emits \n every 2s.
  // --vad-thold 0.6 suppresses non-speech segments from being committed.
  const args = ['-m', modelPath, '-t', threads, '--step', '2000', '--length', '5000', '--vad-thold', '0.6']

  try {
    proc = spawn(binaryPath, args, {
      cwd: path.dirname(binaryPath),
      env: { ...process.env },
    })
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
    proc = null
    return getLocalTranscriptionStatus()
  }

  proc.stdout.on('data', (chunk) => handleTranscriptOutput(chunk.toString()))
  proc.stderr.on('data', (chunk) => {
    const message = cleanOutput(chunk.toString())
    if (message) console.log(`[whisper] ${message}`)
  })
  proc.on('error', (error) => { lastError = error.message })
  proc.on('exit', (code, signal) => {
    proc = null
    if (!intentionallyStopped) {
      lastError = `whisper-stream exited: ${code ?? signal ?? 'unknown'}`
      scheduleRestart()
    }
  })

  return getLocalTranscriptionStatus()
}

export function stopLocalTranscription() {
  intentionallyStopped = true
  if (restartTimer) clearTimeout(restartTimer)
  restartTimer = null
  proc?.kill()
  proc = null
  return getLocalTranscriptionStatus()
}

export function getLocalTranscript() {
  const text = getRawTranscriptFile()
  return text.length > 8000 ? text.slice(-8000).trim() : text
}

export function getLocalTranscriptionStatus(): LocalTranscriptionStatus {
  const binaryPath = resolveWhisperStreamPath()
  const modelPath = resolveWhisperModelPath()
  return {
    running: proc !== null,
    available: Boolean(binaryPath && modelPath),
    sessionId,
    sessionFile,
    transcriptChars: getLocalTranscript().length,
    binaryPath: binaryPath || undefined,
    modelPath: modelPath || undefined,
    lastError: lastError || undefined,
  }
}

function initSessionOnly() {
  const dir = path.join(app.getPath('userData'), 'transcripts')
  fs.mkdirSync(dir, { recursive: true })
  sessionId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`
  sessionFile = path.join(dir, `${sessionId}.txt`)
  fs.writeFileSync(sessionFile, '', 'utf-8')
}

function scheduleRestart() {
  if (restartTimer || intentionallyStopped) return
  restartTimer = setTimeout(() => {
    restartTimer = null
    startLocalTranscription()
  }, 2000)
  restartTimer.unref?.()
}

function handleTranscriptOutput(text: string) {
  stdoutRemainder += text

  // Split on \n only — these are whisper's finalized segments.
  // Do NOT treat \r as a newline: whisper uses \r to overwrite the current
  // line in the terminal as it refines the transcription. Converting \r→\n
  // turns every intermediate refinement into a separate line (the duplicates).
  // Instead, split each \n-segment on \r and take only the last part — that
  // is the final refined version whisper settled on for that segment.
  const parts = stdoutRemainder.split('\n')
  stdoutRemainder = parts.pop() ?? ''

  const lines = parts
    .map(segment => segment.split('\r').at(-1) ?? '')  // keep only final \r version
    .map(cleanTranscriptLine)
    .filter(Boolean)

  if (!lines.length) return

  for (const line of lines) addLine(line)
  persist()
  onTranscriptUpdate?.(sessionLines.at(-1) ?? '')
}

// Add a line to sessionLines, replacing a recent line if this one is a refinement of it.
// whisper's sliding window creates overlapping segments — consecutive \n lines share
// 3s of audio. We detect overlap via prefix match OR significant word overlap
// (≥55% of the shorter line's content words appear in the longer), keeping the longer.
const LOOKBACK = 8
function addLine(line: string) {
  const key = norm(line)
  for (let i = sessionLines.length - 1; i >= Math.max(0, sessionLines.length - LOOKBACK); i--) {
    const prevKey = norm(sessionLines[i])
    const isRefinement = key === prevKey
      || key.startsWith(prevKey)
      || prevKey.startsWith(key)
      || wordOverlap(key, prevKey) >= 0.55
    if (isRefinement) {
      if (key.length >= prevKey.length) sessionLines[i] = line
      return
    }
  }
  sessionLines.push(line)
}

// Fraction of content words (>2 chars) from the shorter string found in the longer.
function wordOverlap(a: string, b: string): number {
  const wa = a.split(' ').filter(w => w.length > 2)
  const wb = b.split(' ').filter(w => w.length > 2)
  if (!wa.length || !wb.length) return 0
  const [shorter, longerSet] = wa.length <= wb.length
    ? [wa, new Set(wb)]
    : [wb, new Set(wa)]
  return shorter.filter(w => longerSet.has(w)).length / shorter.length
}

function persist() {
  fs.writeFile(sessionFile, sessionLines.join('\n') + '\n', () => undefined)
}

function norm(line: string) {
  return line.toLowerCase().replace(/[.,!?;:…\-'"]+/g, '').replace(/\s+/g, ' ').trim()
}

function cleanTranscriptLine(value: string) {
  const line = cleanOutput(value)
    .replace(/\[[^\]]+\]\s*/g, '')
    .replace(/^whisper_[^:]+:\s*/i, '')
    .replace(NOISE_MARKER_PATTERN, '')
    .replace(PAREN_NOISE_PATTERN, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (!line) return ''
  if (/^(whisper_|main:|system_info:|sampling|processing|init:|capture)/i.test(line)) return ''
  if (/^\s*\d+\s*ms\s*$/i.test(line)) return ''
  if (/^\[[^\]]+\]$/i.test(line)) return ''
  if (/^\([^)]*\)$/i.test(line)) return ''
  if (/^[\s.,!?;:()[\]{}'"`~-]+$/i.test(line)) return ''
  if (/^(so+|um+|uh+|hmm+|mmm+)[\s.,!?-]*$/i.test(line)) return ''

  // Collapse repeated/extended phrases on a single stdout line.
  // whisper batches multiple window iterations into one \n chunk, so you get
  // "Foo. Foo extended. Foo extended further." — keep only the longest version.
  const parts = line.split(/(?<=[.!?])\s+/)
  if (parts.length <= 1) return line
  const out: string[] = []
  const outKeys: string[] = []
  for (const part of parts) {
    const key = norm(part)
    if (!key) continue
    let handled = false
    for (let i = 0; i < outKeys.length; i++) {
      if (key === outKeys[i] || outKeys[i].startsWith(key)) {
        handled = true; break           // existing is longer — skip
      }
      if (key.startsWith(outKeys[i])) {
        out[i] = part; outKeys[i] = key  // this is longer — replace
        handled = true; break
      }
    }
    if (!handled) { out.push(part); outKeys.push(key) }
  }
  return out.join(' ')
}

function cleanOutput(value: string) {
  return value
    .replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '')  // strip ANSI escape codes
    .replace(/\r/g, '')                          // discard carriage returns — handled upstream
    .trim()
}

function resolveWhisperStreamPath() {
  const candidates = [
    process.env.WHISPER_STREAM_PATH,
    path.join(process.cwd(), 'Helpers', 'whisper.cpp', 'build', 'bin', 'whisper-stream'),
    path.join(process.cwd(), 'Helpers', 'whisper-stream'),
    path.join(process.resourcesPath || '', 'Helpers', 'whisper-stream'),
    '/opt/homebrew/bin/whisper-stream',
    '/usr/local/bin/whisper-stream',
  ].filter(Boolean) as string[]

  return candidates.find((candidate) => fileIsExecutable(candidate)) || ''
}

function resolveWhisperModelPath() {
  const modelsDir = path.join(process.cwd(), 'Helpers', 'whisper.cpp', 'models')
  const helpersModels = path.join(process.cwd(), 'Helpers', 'models')
  const resourcesModels = path.join(process.resourcesPath || '', 'Helpers', 'models')

  // Preferred order: fine-tuned first, then best base model, fallback to smaller.
  const candidates = [
    process.env.WHISPER_MODEL_PATH,
    path.join(modelsDir, 'ggml-large-v3-turbo-finetuned.bin'),  // fine-tuned version (from finetune pipeline)
    path.join(modelsDir, 'ggml-large-v3-turbo.bin'),
    path.join(modelsDir, 'ggml-large-v3.bin'),
    path.join(modelsDir, 'ggml-medium.en.bin'),
    path.join(modelsDir, 'ggml-small.en.bin'),
    path.join(modelsDir, 'ggml-base.en.bin'),
    path.join(helpersModels, 'ggml-large-v3-turbo.bin'),
    path.join(helpersModels, 'ggml-large-v3.bin'),
    path.join(helpersModels, 'ggml-medium.en.bin'),
    path.join(helpersModels, 'ggml-small.en.bin'),
    path.join(helpersModels, 'ggml-base.en.bin'),
    path.join(resourcesModels, 'ggml-large-v3-turbo.bin'),
    path.join(resourcesModels, 'ggml-small.en.bin'),
    path.join(resourcesModels, 'ggml-base.en.bin'),
  ].filter(Boolean) as string[]

  return candidates.find((candidate) => fs.existsSync(candidate)) || ''
}

function fileIsExecutable(candidate: string) {
  try {
    fs.accessSync(candidate, fs.constants.X_OK)
    return true
  } catch {
    return false
  }
}
