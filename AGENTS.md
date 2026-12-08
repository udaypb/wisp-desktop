# Wisp — Codex Build Spec

> A lightweight, invisible, always-on-top Mac desktop app for local use.
> Electron + TypeScript + React + Vite. No auth system, no backend, no paywall.

---

## 1. Overview

Build a floating, transparent, click-through-capable Mac desktop app that:

- Stays on top of all windows (including screen-share apps where possible)
- Is invisible to most screen capture / recording tools
- Embeds a full browser (Chromium via Electron `BrowserView`) so the user can log in to ChatGPT, Claude, Gemini, or any web service normally
- Captures microphone audio in real time
- Captures system/computer audio in real time (dual stream)
- Transcribes both streams via OpenAI Whisper API
- **Takes screenshots on demand** — captures the screen behind the overlay, sends to GPT-4 Vision for analysis, shows result in HUD
- **Screenshot queue** — hold up to 2 screenshots, process together for context (e.g. question + your code)
- **Auto-paste to AI** — optionally inject screenshot analysis as a prompt into the active embedded browser tab
- Provides a minimal floating HUD overlay showing transcription, screenshot queue, and controls
- All state is local. No telemetry. No accounts. No server.

---

## 2. Tech Stack

| Layer | Choice | Reason |
|---|---|---|
| Runtime | Electron 30+ | Cross-window invisibility tricks, full Chromium, Node native addons |
| Language | TypeScript (strict) | Throughout main + renderer |
| UI framework | React 18 + Vite | Fast HMR, small bundle |
| Styling | Tailwind CSS | Utility classes, no CSS files |
| Audio (mic) | `node-record-lpcm16` or Web Audio API via renderer | Simple mic PCM capture |
| Audio (system) | ScreenCaptureKit via Swift helper binary OR `blackhole` loopback detect | See §6 |
| Transcription | OpenAI Whisper API (`whisper-1`) | Streamed chunked audio POST |
| Screenshot capture | Electron `desktopCapturer` + `capturePage` | Built-in, no native addon needed |
| Vision analysis | OpenAI GPT-4o Vision API | Analyze screenshot content |
| AI chat | Embedded `BrowserView` → user's own web session | No API key needed for chat |
| Hotkeys | Electron `globalShortcut` | Undetectable by other apps |
| Persistence | `electron-store` (JSON, local) | API key, window state, prefs |

---

## 3. Project Structure

```
wisp-desktop/
├── electron/
│   ├── main.ts               # App entry, window creation, IPC handlers
│   ├── windowManager.ts      # Floating window setup, invisibility flags
│   ├── audioCapture.ts       # Mic stream manager
│   ├── systemAudio.ts        # System audio stream manager
│   ├── transcription.ts      # Whisper API chunked upload
│   ├── screenshot.ts         # Screen capture + GPT-4 Vision analysis
│   ├── shortcuts.ts          # Global hotkey registration
│   └── store.ts              # electron-store config wrapper
├── renderer/
│   ├── App.tsx               # Root component, view switcher
│   ├── components/
│   │   ├── HUD.tsx           # Minimal floating overlay (transcription, controls)
│   │   ├── BrowserPane.tsx   # WebView switcher (ChatGPT, Claude, etc.)
│   │   ├── AudioControls.tsx # Mic on/off, system audio on/off, visualizer
│   │   ├── ScreenshotQueue.tsx  # Thumbnail queue (max 2), process button
│   │   ├── AnalysisResult.tsx   # GPT-4 Vision response display
│   │   └── Settings.tsx      # API key input, opacity, hotkeys display
│   ├── hooks/
│   │   ├── useAudio.ts       # IPC bridge to mic/system audio
│   │   ├── useTranscription.ts
│   │   └── useScreenshot.ts  # IPC bridge to screenshot/vision pipeline
│   └── main.tsx
├── assets/
│   └── tray-icon.png
├── package.json
├── tsconfig.json
├── vite.config.ts
└── tailwind.config.js
```

---

## 4. Window Configuration (Critical)

### 4.1 Main floating window

```typescript
// electron/windowManager.ts
import { BrowserWindow, screen } from 'electron'

export function createFloatingWindow(): BrowserWindow {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize

  const win = new BrowserWindow({
    width: 420,
    height: 600,
    x: width - 440,
    y: 80,
    frame: false,
    transparent: true,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    movable: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  })

  // Invisibility to screen capture tools
  win.setContentProtection(true)       // invisible to screenshot APIs
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.setAlwaysOnTop(true, 'screen-saver') // above everything incl. full-screen

  return win
}
```

### 4.2 Click-through toggle

```typescript
// IPC handler in main.ts
ipcMain.on('set-click-through', (_e, enabled: boolean) => {
  mainWindow.setIgnoreMouseEvents(enabled, { forward: true })
  // forward: true means mouse events pass through BUT hover still works
})
```

Bind toggle to `Cmd+Shift+C` so the user can quickly switch between
interacting with the overlay and clicking through to whatever's behind it.

### 4.3 Opacity control

```typescript
ipcMain.on('set-opacity', (_e, value: number) => {
  mainWindow.setOpacity(value) // 0.0 – 1.0
})
```

Default opacity: `0.88`. Persist to `electron-store`.

---

## 5. Embedded Browser — ChatGPT & Web Services Login

Use Electron's `WebContentsView` (Electron 30+) or `BrowserView` (legacy):

```typescript
// electron/main.ts  (inside createFloatingWindow or separate handler)
import { WebContentsView } from 'electron'

let browserView: WebContentsView | null = null

function attachBrowser(win: BrowserWindow, url: string) {
  if (browserView) win.contentView.removeChildView(browserView)

  browserView = new WebContentsView({
    webPreferences: {
      partition: 'persist:user-browser', // ← persistent session = stays logged in
      nodeIntegration: false,
      contextIsolation: true,
    },
  })

  win.contentView.addChildView(browserView)
  browserView.setBounds({ x: 0, y: 80, width: 420, height: 520 })
  browserView.webContents.loadURL(url)
}

// IPC: renderer asks to open a URL
ipcMain.on('open-url', (_e, url: string) => {
  attachBrowser(mainWindow, url)
})
```

**Key detail:** `partition: 'persist:user-browser'` stores cookies/sessions in
`~/Library/Application Support/<appName>/Partitions/user-browser/`.
The user logs into ChatGPT once → stays logged in forever across restarts.

### Preset URLs (renderer BrowserPane.tsx)

```typescript
const SERVICES = [
  { label: 'ChatGPT',    url: 'https://chat.openai.com' },
  { label: 'Claude',     url: 'https://claude.ai' },
  { label: 'Gemini',     url: 'https://gemini.google.com' },
  { label: 'Perplexity', url: 'https://perplexity.ai' },
]
```

Show as tab pills at the top of the browser pane.

---

## 6. Dual Audio Capture

### 6.1 Microphone (easy)

Use the renderer's Web Audio API — no native addon needed:

```typescript
// renderer/hooks/useAudio.ts
const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
const mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' })

mediaRecorder.ondataavailable = (e) => {
  if (e.data.size > 0) {
    // Send blob to main process for Whisper upload
    window.electronAPI.sendAudioChunk('mic', await e.data.arrayBuffer())
  }
}
mediaRecorder.start(3000) // chunk every 3 seconds
```

### 6.2 System / Computer Audio (harder — two options, implement both with auto-detect)

**Option A — ScreenCaptureKit (macOS 13+, recommended)**

Write a small Swift CLI helper `Helpers/SCKCapture` that:
1. Uses `SCShareableContent` to get system audio
2. Pipes raw PCM to stdout
3. Electron spawns it as a child process and reads stdout

```swift
// Helpers/SCKCapture/main.swift  (compile separately, bundle in app resources)
import ScreenCaptureKit
import AVFoundation

// Request permission, start SCStream with capturesAudio = true
// Write PCM float32 chunks to stdout as raw bytes
// Electron reads via child_process.spawn stdout pipe
```

```typescript
// electron/systemAudio.ts
import { spawn, ChildProcess } from 'child_process'
import path from 'path'

let scProcess: ChildProcess | null = null

export function startSystemAudio(onChunk: (buf: Buffer) => void) {
  const helperPath = path.join(process.resourcesPath, 'SCKCapture')
  scProcess = spawn(helperPath)
  scProcess.stdout?.on('data', onChunk)
}

export function stopSystemAudio() {
  scProcess?.kill()
  scProcess = null
}
```

**Option B — BlackHole virtual audio device (fallback, macOS 12 and below)**

Detect if BlackHole is installed:
```typescript
import { execSync } from 'child_process'

function isBlackHoleInstalled(): boolean {
  try {
    const out = execSync('system_profiler SPAudioDataType').toString()
    return out.includes('BlackHole')
  } catch { return false }
}
```

If installed, capture via Web Audio API selecting BlackHole as input device.
If not installed, show a one-click install prompt linking to
`https://existential.audio/blackhole/` with brew install instructions.

### 6.3 Auto-detect logic

```typescript
// electron/systemAudio.ts
export async function initSystemAudio(onChunk: (buf: Buffer) => void) {
  if (process.platform !== 'darwin') {
    // Windows: use WASAPI loopback via node-wasapi (future)
    return
  }
  const macVersion = parseInt(os.release().split('.')[0])
  if (macVersion >= 22) { // macOS 13 Ventura = Darwin 22
    startSystemAudio(onChunk)        // ScreenCaptureKit path
  } else if (isBlackHoleInstalled()) {
    startBlackHoleCapture(onChunk)   // BlackHole fallback
  } else {
    notifyRenderer('system-audio-unavailable') // prompt user to install BlackHole
  }
}
```

---

## 7. Screen Capture & GPT-4 Vision Analysis

### 7.1 How invisibility + capture works together

`setContentProtection(true)` makes the Wisp window invisible to
screenshot APIs — including Electron's own `capturePage`. This is the desired
behaviour: when the user takes a screenshot, they capture **what's behind the
overlay**, not the overlay itself.

Flow:
1. User presses `Cmd+Shift+H`
2. Main process **hides** the window for ~150ms
3. Calls `desktopCapturer` to grab the screen
4. **Shows** the window again
5. Crops/saves the image, adds thumbnail to queue in renderer
6. When queue has 1–2 shots and user presses `Cmd+Shift+Enter`, send to Vision API

### 7.2 Capture implementation

```typescript
// electron/screenshot.ts
import { desktopCapturer, screen, BrowserWindow, nativeImage } from 'electron'
import path from 'path'
import fs from 'fs'

export interface Screenshot {
  id: string
  dataUrl: string        // base64 PNG for renderer thumbnail
  filePath: string       // saved to temp dir for Vision API upload
  takenAt: number
}

export async function captureScreen(win: BrowserWindow): Promise<Screenshot> {
  // 1. Hide window so it doesn't appear in capture
  win.hide()
  await sleep(150) // wait for compositor to remove window

  // 2. Get all sources (screens)
  const display = screen.getPrimaryDisplay()
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: display.bounds.width,
      height: display.bounds.height,
    },
  })

  const source = sources[0]
  const image = source.thumbnail // NativeImage

  // 3. Show window again
  win.show()

  // 4. Save to temp file
  const id = `shot_${Date.now()}`
  const filePath = path.join(app.getPath('temp'), `${id}.png`)
  fs.writeFileSync(filePath, image.toPNG())

  return {
    id,
    dataUrl: image.toDataURL(),
    filePath,
    takenAt: Date.now(),
  }
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}
```

### 7.3 Screenshot queue management (main process)

```typescript
// In electron/main.ts
const screenshotQueue: Screenshot[] = []
const MAX_QUEUE = 2

ipcMain.handle('take-screenshot', async () => {
  const shot = await captureScreen(mainWindow)

  if (screenshotQueue.length >= MAX_QUEUE) {
    // Remove oldest, delete its temp file
    const old = screenshotQueue.shift()!
    fs.unlink(old.filePath, () => {})
  }

  screenshotQueue.push(shot)
  // Send updated queue thumbnails to renderer
  mainWindow.webContents.send('queue-updated', screenshotQueue.map(s => ({
    id: s.id,
    dataUrl: s.dataUrl,
    takenAt: s.takenAt,
  })))

  return { id: shot.id, dataUrl: shot.dataUrl }
})

ipcMain.handle('delete-screenshot', (_e, id: string) => {
  const idx = screenshotQueue.findIndex(s => s.id === id)
  if (idx !== -1) {
    fs.unlink(screenshotQueue[idx].filePath, () => {})
    screenshotQueue.splice(idx, 1)
    mainWindow.webContents.send('queue-updated', screenshotQueue.map(s => ({
      id: s.id, dataUrl: s.dataUrl, takenAt: s.takenAt,
    })))
  }
})

ipcMain.handle('process-screenshots', async () => {
  if (screenshotQueue.length === 0) return { error: 'No screenshots in queue' }
  const apiKey = store.get('apiKey')
  if (!apiKey) return { error: 'No API key set' }

  const result = await analyzeScreenshots(screenshotQueue, apiKey)

  // Clear queue after processing
  screenshotQueue.forEach(s => fs.unlink(s.filePath, () => {}))
  screenshotQueue.length = 0
  mainWindow.webContents.send('queue-updated', [])

  return result
})
```

### 7.4 GPT-4 Vision analysis

```typescript
// electron/screenshot.ts  (continued)
export async function analyzeScreenshots(
  shots: Screenshot[],
  apiKey: string,
  customPrompt?: string
): Promise<{ analysis: string; error?: string }> {

  const imageContent = shots.map(shot => ({
    type: 'image_url' as const,
    image_url: {
      url: shot.dataUrl,  // base64 data URL works directly
      detail: 'high',
    },
  }))

  const prompt = customPrompt ??
    `You are a helpful assistant. Analyze the screenshot(s) provided.
     If there is a coding problem, provide: the problem summary, optimal solution
     with time/space complexity, and step-by-step explanation.
     If it's something else, describe what you see and provide relevant assistance.
     Be concise and direct.`

  const body = {
    model: 'gpt-4o',
    max_tokens: 2000,
    messages: [
      {
        role: 'user',
        content: [
          ...imageContent,
          { type: 'text', text: prompt },
        ],
      },
    ],
  }

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  const data = await res.json() as any
  if (data.error) return { analysis: '', error: data.error.message }
  return { analysis: data.choices[0].message.content }
}
```

### 7.5 Auto-paste to embedded browser (optional)

After Vision analysis, optionally inject the result as a prompt into the active
`WebContentsView` tab so the AI in the browser can respond to it:

```typescript
// electron/main.ts
ipcMain.on('inject-to-browser', async (_e, text: string) => {
  if (!browserView) return

  // Works for ChatGPT, Claude, Gemini — they all use a <textarea> or contenteditable
  await browserView.webContents.executeJavaScript(`
    const el = document.querySelector('textarea, [contenteditable="true"]')
    if (el) {
      el.focus()
      document.execCommand('insertText', false, ${JSON.stringify(text)})
    }
  `)
})
```

User can toggle this behaviour in Settings: **Auto-send to AI: ON/OFF**.

### 7.6 ScreenshotQueue UI component

```tsx
// renderer/components/ScreenshotQueue.tsx
import { useScreenshot } from '../hooks/useScreenshot'

export function ScreenshotQueue() {
  const { queue, deleteShot, process, isProcessing } = useScreenshot()

  return (
    <div className="flex items-center gap-2 px-3 py-2 border-t border-white/10">
      {/* Thumbnail slots */}
      {[0, 1].map(i => (
        <div key={i} className="relative w-16 h-10 rounded bg-white/10 overflow-hidden">
          {queue[i] ? (
            <>
              <img src={queue[i].dataUrl} className="w-full h-full object-cover" />
              <button
                onClick={() => deleteShot(queue[i].id)}
                className="absolute top-0 right-0 text-[10px] bg-red-500/80 px-1 rounded-bl"
              >✕</button>
            </>
          ) : (
            <span className="text-white/20 text-[10px] flex items-center justify-center h-full">
              {i + 1}
            </span>
          )}
        </div>
      ))}

      {/* Process button */}
      <button
        onClick={process}
        disabled={queue.length === 0 || isProcessing}
        className="ml-auto text-xs px-3 py-1 rounded bg-blue-500/80 hover:bg-blue-500
                   disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
      >
        {isProcessing ? '⏳ Analyzing...' : '⚡ Analyze'}
      </button>

      {/* Screenshot count badge */}
      <span className="text-white/40 text-[10px]">{queue.length}/2</span>
    </div>
  )
}
```

---

## 8. Transcription Pipeline

```typescript
// electron/transcription.ts
import FormData from 'form-data'
import fetch from 'node-fetch'
import { Readable } from 'stream'

export async function transcribeChunk(
  audioBuffer: Buffer,
  source: 'mic' | 'system',
  apiKey: string
): Promise<string> {
  const form = new FormData()
  form.append('file', Readable.from(audioBuffer), {
    filename: `${source}-chunk.webm`,
    contentType: 'audio/webm',
  })
  form.append('model', 'whisper-1')
  form.append('response_format', 'text')

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, ...form.getHeaders() },
    body: form,
  })

  return res.text()
}
```

Both streams run in parallel. Each transcription result is sent to the renderer
via `mainWindow.webContents.send('transcript', { source, text })` and displayed
in the HUD rolling transcript view.

---

## 8. Global Shortcuts

Register all shortcuts in `electron/shortcuts.ts`:

```typescript
import { globalShortcut, BrowserWindow } from 'electron'

export function registerShortcuts(win: BrowserWindow) {
  // Take screenshot (hides window briefly, captures screen, restores)
  globalShortcut.register('CommandOrControl+Shift+H', async () => {
    const shot = await captureScreen(win)
    // IPC handled inside captureScreen → queue-updated event
  })

  // Delete last screenshot from queue
  globalShortcut.register('CommandOrControl+Shift+L', () => {
    win.webContents.send('delete-last-screenshot')
  })

  // Process screenshot queue → GPT-4 Vision
  globalShortcut.register('CommandOrControl+Shift+Return', () => {
    win.webContents.send('trigger-process-screenshots')
  })

  // Toggle entire window visibility
  globalShortcut.register('CommandOrControl+Shift+G', () => {
    win.isVisible() ? win.hide() : win.show()
  })

  // Toggle click-through
  globalShortcut.register('CommandOrControl+Shift+C', () => {
    const current = win.isIgnoringMouseEvents()
    win.setIgnoreMouseEvents(!current, { forward: true })
    win.webContents.send('click-through-changed', !current)
  })

  // Toggle mic
  globalShortcut.register('CommandOrControl+Shift+M', () => {
    win.webContents.send('toggle-mic')
  })

  // Toggle system audio capture
  globalShortcut.register('CommandOrControl+Shift+S', () => {
    win.webContents.send('toggle-system-audio')
  })

  // Opacity up/down
  globalShortcut.register('CommandOrControl+]', () => {
    const o = Math.min(1.0, win.getOpacity() + 0.1)
    win.setOpacity(o)
  })
  globalShortcut.register('CommandOrControl+[', () => {
    const o = Math.max(0.1, win.getOpacity() - 0.1)
    win.setOpacity(o)
  })
}
```

---

## 9. HUD UI (renderer/components/HUD.tsx)

Minimal floating overlay. Three zones:

```
┌─────────────────────────────────┐
│  [GPT] [Claude] [Gemini] [Perp] │  ← service tab pills (drag region)
├─────────────────────────────────┤
│                                 │
│   < embedded browser here >     │  ← WebContentsView region
│                                 │
├─────────────────────────────────┤
│ [📷1] [📷2]          ⚡Analyze  │  ← screenshot queue (thumbnails + process btn)
├─────────────────────────────────┤
│ ┌──────────────────────────────┐│
│ │ GPT-4 Vision analysis result ││  ← collapsible analysis panel
│ │ (scrollable, markdown-ish)   ││
│ └──────────────────────────────┘│
├─────────────────────────────────┤
│ 🎙 Mic: ON   💻 Sys: ON  ░░▓▓░ │  ← audio status bar
├─────────────────────────────────┤
│ MIC: "can you explain the..."   │  ← rolling transcript (last ~4 lines)
│ SYS: "the question is to find"  │
└─────────────────────────────────┘
```

- Background: `bg-black/60 backdrop-blur-md` (Tailwind)
- Text: white, `text-xs` for transcript, `text-sm` for controls
- Drag region: top 32px is `-webkit-app-region: drag`
- No scrollbar visible on transcript (overflow hidden, auto-scroll to bottom)

---

## 10. Settings Panel

Accessible via tray icon or `Cmd+,`:

- **OpenAI API Key** — for Whisper transcription + GPT-4 Vision (not needed for browser chat)
- **Vision model** — GPT-4o (default) or GPT-4o-mini (cheaper, faster)
- **Custom analysis prompt** — override the default Vision prompt (e.g. "You are a coding interview coach...")
- **Auto-send to AI browser** — toggle: after Vision analysis, inject result as prompt into active browser tab
- **Default opacity** — slider 10–100%
- **Default service** — which URL opens on launch
- **System audio method** — Auto / ScreenCaptureKit / BlackHole
- **Shortcuts reference** — read-only display of all hotkeys

Store everything with `electron-store`:
```typescript
import Store from 'electron-store'
const store = new Store<{
  apiKey: string
  opacity: number
  defaultService: string
  audioMethod: 'auto' | 'sck' | 'blackhole'
  visionModel: 'gpt-4o' | 'gpt-4o-mini'
  customVisionPrompt: string
  autoSendToBrowser: boolean
}>()
```

---

## 11. Build & Run

```json
// package.json scripts
{
  "dev": "concurrently \"vite\" \"electron .\"",
  "build": "vite build && tsc -p tsconfig.electron.json",
  "package-mac": "npm run build && electron-builder --mac --dmg",
  "clean": "rm -rf dist out release"
}
```

```json
// electron-builder config (package.json or electron-builder.yml)
{
  "appId": "com.local.wisp-desktop",
  "productName": "Wisp",
  "mac": {
    "target": "dmg",
    "category": "public.app-category.productivity"
  },
  "extraResources": ["Helpers/SCKCapture"]
}
```

**No code signing required for local use.** First launch: right-click → Open
to bypass Gatekeeper.

---

## 12. macOS Permissions Required

On first launch, prompt for these (macOS will show native dialogs):

| Permission | Why |
|---|---|
| Microphone | Mic audio capture |
| Screen Recording | ScreenCaptureKit system audio AND `desktopCapturer` screenshots |

Both are standard macOS permission flows — no entitlement files needed for
local/unsigned builds. macOS will show the native permission dialog on first use
of each feature. Screen Recording covers both the screenshot feature and the
ScreenCaptureKit system audio — one permission request handles both.

---

## 13. What This App Does NOT Do

- No AI answer injection into the browser by default (opt-in via Auto-send setting)
- No cloud sync, no accounts, no analytics
- No Windows/Linux support in v1 (ScreenCaptureKit is Mac-only)
- Does not capture the Wisp window itself in screenshots (by design — `setContentProtection` prevents it)

---

## 14. Implementation Order (Suggested for Agent)

1. Scaffold Electron + React + Vite + TypeScript project
2. Implement `windowManager.ts` — transparent floating window with `setContentProtection`
3. Implement `shortcuts.ts` — all global hotkeys
4. Implement `BrowserPane.tsx` + IPC to load `WebContentsView` with persist session
5. Test ChatGPT login and session persistence
6. Implement `screenshot.ts` — `desktopCapturer` capture with hide/show trick
7. Implement `ScreenshotQueue.tsx` — thumbnail display, delete, process button
8. Implement `analyzeScreenshots()` — GPT-4 Vision API call
9. Implement `AnalysisResult.tsx` — display Vision response in HUD
10. Implement optional `inject-to-browser` IPC for auto-send
11. Implement mic capture via Web Audio API in renderer
12. Implement Whisper transcription pipeline in main process
13. Implement `HUD.tsx` with rolling transcript display
14. Build Swift `SCKCapture` helper binary, wire to `systemAudio.ts`
15. Add BlackHole fallback detection
16. Implement `Settings.tsx` + `electron-store`
17. Polish: tray icon, opacity controls, drag region
18. Test `electron-builder` DMG packaging

---

## 15. Key Dependencies

```json
{
  "dependencies": {
    "electron-store": "^8.1.0",
    "node-fetch": "^3.3.0",
    "form-data": "^4.0.0"
  },
  "devDependencies": {
    "electron": "^30.0.0",
    "electron-builder": "^24.0.0",
    "vite-plugin-electron": "^0.28.0",
    "react": "^18.2.0",
    "react-dom": "^18.2.0",
    "typescript": "^5.4.0",
    "tailwindcss": "^3.4.0",
    "concurrently": "^8.2.0"
  }
}
```

## 16. Complete Shortcuts Reference

| Shortcut | Action |
|---|---|
| `Cmd+Shift+G` | Toggle window visibility |
| `Cmd+Shift+C` | Toggle click-through |
| `Cmd+Shift+H` | Take screenshot → add to queue |
| `Cmd+Shift+L` | Delete last screenshot from queue |
| `Cmd+Shift+Enter` | Process screenshot queue → GPT-4 Vision |
| `Cmd+Shift+M` | Toggle microphone |
| `Cmd+Shift+S` | Toggle system audio capture |
| `Cmd+]` | Increase opacity |
| `Cmd+[` | Decrease opacity |
| `Cmd+R` | Clear analysis + reset queue |
| `Cmd+,` | Open settings |

---

*End of spec. Pass this file to your Codex agent as the primary build instruction.*
*The agent should ask clarifying questions only for the SCKCapture Swift binary — everything else is fully specified above.*
