import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { app } from 'electron'

let scProcess: ChildProcessWithoutNullStreams | null = null
let pcmBuffers: Buffer[] = []
let flushTimer: NodeJS.Timeout | null = null

export type SystemAudioStatus =
  | { ok: true; method: 'native'; message: string }
  | { ok: false; method: 'none'; message: string }

export function getSystemAudioStatus(): SystemAudioStatus {
  if (process.platform !== 'darwin') {
    return { ok: false, method: 'none', message: 'Native system audio capture is Mac-only in this v1.' }
  }

  const darwinMajor = Number.parseInt(os.release().split('.')[0] || '0', 10)
  if (darwinMajor < 22) {
    return { ok: false, method: 'none', message: 'Native system audio requires macOS 13 Ventura or newer.' }
  }

  if (!fs.existsSync(getSckHelperPath())) {
    return { ok: false, method: 'none', message: 'Build Helpers/SCKCapture to enable native system audio.' }
  }

  return { ok: true, method: 'native', message: 'Native ScreenCaptureKit system audio is available.' }
}

export function startSystemAudio(
  onWavChunk: (buf: Buffer) => void,
  onError?: (message: string) => void,
): SystemAudioStatus {
  const status = getSystemAudioStatus()
  if (!status.ok) return status

  stopSystemAudio()
  pcmBuffers = []
  scProcess = spawn(getSckHelperPath())

  scProcess.stdout.on('data', (chunk) => {
    pcmBuffers.push(chunk)
  })
  scProcess.stderr.on('data', (chunk) => {
    const message = chunk.toString().trim()
    if (message) onError?.(message)
  })
  scProcess.on('exit', () => {
    scProcess = null
  })

  flushTimer = setInterval(() => {
    if (pcmBuffers.length === 0) return
    const pcm = Buffer.concat(pcmBuffers)
    pcmBuffers = []
    onWavChunk(wrapPcmAsWav(pcm))
  }, 3000)

  return status
}

export function stopSystemAudio(onFinalChunk?: (buf: Buffer) => void) {
  if (flushTimer) clearInterval(flushTimer)
  flushTimer = null
  if (onFinalChunk && pcmBuffers.length > 0) {
    const pcm = Buffer.concat(pcmBuffers)
    onFinalChunk(wrapPcmAsWav(pcm))
  }
  pcmBuffers = []
  scProcess?.kill()
  scProcess = null
}

function getSckHelperPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'Helpers', 'SCKCapture')
    : path.join(process.cwd(), 'Helpers', 'SCKCapture')
}

function wrapPcmAsWav(pcm: Buffer) {
  const sampleRate = 16000
  const channels = 1
  const bitsPerSample = 16
  const byteRate = sampleRate * channels * (bitsPerSample / 8)
  const blockAlign = channels * (bitsPerSample / 8)
  const header = Buffer.alloc(44)

  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(channels, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(byteRate, 28)
  header.writeUInt16LE(blockAlign, 32)
  header.writeUInt16LE(bitsPerSample, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)

  return Buffer.concat([header, pcm])
}
