import { app, BrowserWindow, dialog, globalShortcut, ipcMain, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { attachBrowser, attachScreenshotsToServices, clickMicInBrowsers, injectTextToAllTabs, injectToBrowser, injectToServices, openLocalhostTab, quickTranscribeInBrowsers, removeBrowserView, resetBrowserViews, sendPromptWithScreenshotsToServices, sendTextToServices, resizeBrowser, setSplitMode, scrollActiveBrowser, scrollActiveBrowserByDelta, stopServices, syncBrowserBounds, transcribeWithClaudeForCodex } from './browserView.js'
import { startRemoteServer, getRemoteInfo, type RemoteAction } from './remoteServer.js'
import { registerShortcuts } from './shortcuts.js'
import { isCodexTerminalRunning, pasteToCodexTerminal, resizeCodexTerminal, sendPromptToCodexTerminal, startCodexTerminal, stopCodexTerminal, writeCodexTerminal } from './codexCli.js'
import { captureScreen, deleteShotFile } from './screenshot.js'
import { store, type WispSettings, type ServiceId } from './store.js'
import { createFloatingWindow, createLauncherWindow } from './windowManager.js'
import { closeInsyncWindow, getInsyncStatus, launchInsyncWindow, prewarmInsync, stopInsyncServer, type InsyncMode } from './insyncApp.js'
import { getInsyncBackendStatus, setInsyncBackendStatusListener, startInsyncBackend, stopInsyncBackend } from './insyncBackend.js'
import { flushLocalTranscript, getLocalTranscript, getLocalTranscriptionStatus, getRawTranscriptFile, initLocalTranscription, resetLocalTranscript, setTranscriptUpdateCallback, startLocalTranscription, stopLocalTranscription } from './localTranscription.js'

let launcherWindow: BrowserWindow | null = null
let mainWindow: BrowserWindow | null = null
let ipcWired = false
let remoteStarted = false
let clickThrough = false
let shotBusy = false
let codexPaneActive = false
let quickTranscribeOn = false
let transcribeScreenshotOn = false
let transcribeScreenshotShotPath: string | null = null

const isDev = !app.isPackaged

function isWispRunning(): boolean {
  return Boolean(mainWindow && !mainWindow.isDestroyed())
}

function notifyLauncherWispStatus() {
  if (launcherWindow && !launcherWindow.isDestroyed()) {
    launcherWindow.webContents.send('wisp-status-changed', { running: isWispRunning() })
  }
}

function notifyLauncherInsyncStatus(status = getInsyncStatus()) {
  if (launcherWindow && !launcherWindow.isDestroyed()) {
    launcherWindow.webContents.send('insync-status-changed', status)
  }
}

async function loadWindowView(win: BrowserWindow, view: 'launcher' | 'wisp') {
  if (isDev) {
    await win.loadURL(`http://127.0.0.1:5173/?view=${view}`)
  } else {
    await win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'), { query: { view } })
  }
}

async function createLauncher() {
  if (launcherWindow && !launcherWindow.isDestroyed()) {
    launcherWindow.show()
    launcherWindow.focus()
    return
  }

  if (!ipcWired) {
    wireIpc()
    ipcWired = true
  }

  launcherWindow = createLauncherWindow()
  setInsyncBackendStatusListener((status) => {
    if (launcherWindow && !launcherWindow.isDestroyed()) {
      launcherWindow.webContents.send('insync-backend-changed', status)
    }
  })
  launcherWindow.on('closed', () => {
    launcherWindow = null
  })
  await loadWindowView(launcherWindow, 'launcher')
  if (store.get('installedApps')?.['insync-docs'] !== false) {
    void prewarmInsync()
  }
}

async function launchWisp(): Promise<{ running: boolean }> {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show()
    mainWindow.focus()
    notifyLauncherWispStatus()
    return { running: true }
  }

  if (!ipcWired) {
    wireIpc()
    ipcWired = true
  }

  const win = createFloatingWindow()
  mainWindow = win
  win.webContents.setAudioMuted(true)
  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`)
  })
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('Renderer process gone:', details)
  })
  win.webContents.on('did-fail-load', (_event, code, description, url) => {
    console.error(`Renderer failed to load ${url}: ${code} ${description}`)
  })

  win.on('resize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) resizeBrowser(mainWindow)
  })

  win.on('closed', () => {
    globalShortcut.unregisterAll()
    stopCodexTerminal()
    resetBrowserViews()
    if (mainWindow === win) mainWindow = null
    notifyLauncherWispStatus()
  })

  await loadWindowView(win, 'wisp')

  const defaultService = normalizeService(store.get('defaultService'))
  if (defaultService !== store.get('defaultService')) store.set('defaultService', defaultService)
  attachBrowser(win, defaultService)
  initLocalTranscription()
  setTranscriptUpdateCallback((text) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('transcript-update', text)
    }
  })
  registerShortcuts(win)
  if (!remoteStarted) {
    remoteStarted = true
    startRemoteServer(win, createRemoteController(win))
  }

  notifyLauncherWispStatus()
  return { running: true }
}

function wireIpc() {
  ipcMain.handle('launcher:launch-wisp', () => launchWisp())
  ipcMain.handle('launcher:close-wisp', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close()
    return { running: false }
  })
  ipcMain.handle('launcher:wisp-status', () => ({ running: isWispRunning() }))
  ipcMain.handle('launcher:launch-insync', (_event, mode?: InsyncMode) => {
    return launchInsyncWindow(mode, (status) => notifyLauncherInsyncStatus(status))
  })
  ipcMain.handle('launcher:close-insync', () => {
    const status = closeInsyncWindow()
    notifyLauncherInsyncStatus(status)
    return status
  })
  ipcMain.handle('launcher:insync-status', () => getInsyncStatus())
  ipcMain.handle('launcher:install-app', async (_event, appId: 'wisp-desktop' | 'insync-docs') => {
    const installed = { ...(store.get('installedApps') ?? { 'wisp-desktop': true, 'insync-docs': true }) }
    installed[appId] = true
    store.set('installedApps', installed)
    if (appId === 'insync-docs') {
      await startInsyncBackend()
    }
    return store.store
  })
  ipcMain.handle('launcher:uninstall-app', (_event, appId: 'wisp-desktop' | 'insync-docs') => {
    if (appId === 'wisp-desktop' && mainWindow && !mainWindow.isDestroyed()) mainWindow.close()
    if (appId === 'insync-docs') {
      closeInsyncWindow()
      stopInsyncBackend()
    }
    const installed = { ...(store.get('installedApps') ?? { 'wisp-desktop': true, 'insync-docs': true }) }
    installed[appId] = false
    store.set('installedApps', installed)
    return store.store
  })
  ipcMain.handle('insync-backend:start', () => startInsyncBackend())
  ipcMain.handle('insync-backend:stop', () => stopInsyncBackend())
  ipcMain.handle('insync-backend:status', () => getInsyncBackendStatus())
  ipcMain.handle('insync-backend:pick-folder', async () => {
    const targetWin = launcherWindow && !launcherWindow.isDestroyed() ? launcherWindow : undefined
    const opts: Electron.OpenDialogOptions = {
      title: 'Choose InSync Local Workspace Folder',
      properties: ['openDirectory', 'createDirectory'],
    }
    const result = targetWin ? await dialog.showOpenDialog(targetWin, opts) : await dialog.showOpenDialog(opts)
    if (result.canceled || result.filePaths.length === 0) {
      return getInsyncBackendStatus()
    }
    const nextDir = result.filePaths[0]
    const wasRunning = getInsyncBackendStatus().running
    if (wasRunning) stopInsyncBackend()
    store.set('insyncDataDir', nextDir)
    const status = wasRunning ? await startInsyncBackend() : getInsyncBackendStatus()
    notifyLauncherInsyncStatus()
    if (launcherWindow && !launcherWindow.isDestroyed()) {
      launcherWindow.webContents.send('insync-backend-changed', status)
    }
    return status
  })
  ipcMain.handle('shell:open-path', (_event, targetPath: string) => shell.openPath(targetPath))
  ipcMain.handle('launcher:focus', async () => {
    await createLauncher()
  })
  ipcMain.handle('shell:open-external', (_event, url: string) => shell.openExternal(url))

  ipcMain.handle('settings:get', () => store.store)

  ipcMain.handle('settings:update', (_event, patch: Partial<WispSettings>) => {
    store.set(patch)
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
    if (win && typeof patch.opacity === 'number') win.setOpacity(patch.opacity)
    if (patch.defaultService) {
      const service = normalizeService(patch.defaultService)
      store.set('defaultService', service)
      if (win) attachBrowser(win, service)
    }
    return store.store
  })

  ipcMain.handle('browser:open-service', (_event, service: ServiceId) => {
    const next = normalizeService(service)
    store.set('defaultService', next)
    if (mainWindow && !mainWindow.isDestroyed()) attachBrowser(mainWindow, next)
  })

  ipcMain.handle('browser:open-localhost', (_event, url: string) => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    openLocalhostTab(mainWindow, url)
    codexPaneActive = false
    mainWindow.webContents.send('remote-service-changed', 'localhost')
  })

  ipcMain.handle('browser:set-visible', (_event, visible: boolean) => {
    if (mainWindow && !mainWindow.isDestroyed()) resizeBrowser(mainWindow, visible)
  })
  ipcMain.on('browser:sync-bounds', (_event, bounds: { y: number; height: number }) => {
    if (mainWindow && !mainWindow.isDestroyed()) syncBrowserBounds(mainWindow, bounds)
  })
  ipcMain.handle('browser:set-split', (_event, enabled: boolean, providers?: ServiceId[]) => {
    if (mainWindow && !mainWindow.isDestroyed()) setSplitMode(mainWindow, enabled, providers)
  })
  ipcMain.handle('provider:add', (_event, label: string, url: string) => {
    const cleanLabel = label.trim().slice(0, 24) || 'Custom'
    const normalizedUrl = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`
    const id = `custom-${Date.now().toString(36)}`
    const existing = store.get('customProviders') ?? []
    const next = [...existing, { id, label: cleanLabel, url: normalizedUrl }]
    store.set('customProviders', next)
    store.set('defaultService', id)
    if (mainWindow && !mainWindow.isDestroyed()) attachBrowser(mainWindow, id)
    return store.store
  })
  ipcMain.handle('provider:remove', (_event, id: string) => {
    const existing = store.get('customProviders') ?? []
    const next = existing.filter((p) => p.id !== id)
    store.set('customProviders', next)
    const tabUrls = { ...(store.get('tabUrls') ?? {}) }
    delete tabUrls[id]
    store.set('tabUrls', tabUrls)
    const split = (store.get('splitProviders') ?? []).filter((p) => p !== id)
    store.set('splitProviders', split.length >= 2 ? split : ['chatgpt', 'gemini'])
    removeBrowserView(id)
    if (store.get('defaultService') === id) {
      store.set('defaultService', 'chatgpt')
      if (mainWindow && !mainWindow.isDestroyed()) attachBrowser(mainWindow, 'chatgpt')
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      resizeBrowser(mainWindow)
    }
    return store.store
  })
  ipcMain.handle('browser:inject', (_event, text: string) => injectToBrowser(text))

  ipcMain.handle('browser:click-mic', (_event, services?: ServiceId[], starting?: boolean) => {
    if (!mainWindow || mainWindow.isDestroyed()) return {}
    return clickMicInBrowsers(mainWindow, services, starting)
  })

  ipcMain.handle('window:set-click-through', (_event, enabled: boolean) => {
    clickThrough = enabled
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setIgnoreMouseEvents(enabled, { forward: true })
      mainWindow.webContents.send('click-through-changed', clickThrough)
    }
  })

  ipcMain.handle('window:set-opacity', (_event, value: number) => {
    const opacity = Math.min(1, Math.max(0.1, value))
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setOpacity(opacity)
    store.set('opacity', opacity)
  })

  // Take screenshot → paste into all 4 service tabs
  ipcMain.handle('screenshot:take', () => mainWindow && !mainWindow.isDestroyed() ? takeAndSend(mainWindow) : { ok: false })
  // Take screenshot → paste into current active tab only
  ipcMain.handle('screenshot:take-current', () => mainWindow && !mainWindow.isDestroyed() ? takeAndSendCurrent(mainWindow) : { ok: false })

  ipcMain.handle('codex:start', (_event, options: { cwd: string; cols?: number; rows?: number }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: 'Wisp window not open' }
    return startCodexTerminal(mainWindow, options)
  })
  ipcMain.handle('codex:write', (_event, data: string) => writeCodexTerminal(data))
  ipcMain.handle('codex:resize', (_event, cols: number, rows: number) => resizeCodexTerminal(cols, rows))
  ipcMain.handle('codex:stop', () => stopCodexTerminal())
  ipcMain.handle('codex:set-active', (_event, active: boolean) => {
    codexPaneActive = active
  })
  ipcMain.handle('codex:transcribe-toggle', (_event, starting: boolean) => mainWindow && !mainWindow.isDestroyed() ? transcribeForCodex(mainWindow, starting) : { ok: false, error: 'Wisp window not open' })
  ipcMain.handle('codex:screenshot', () => mainWindow && !mainWindow.isDestroyed() ? takeAndSendCodex(mainWindow) : { ok: false, error: 'Wisp window not open' })

  ipcMain.handle('remote:info', () => getRemoteInfo())
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

const ALL_SERVICES: Array<'chatgpt' | 'claude' | 'gemini' | 'perplexity'> = ['chatgpt', 'claude', 'gemini', 'perplexity']
const BROWSER_SERVICES = new Set<ServiceId>([...ALL_SERVICES, 'localhost'])

function normalizeService(service: ServiceId): ServiceId {
  if (BROWSER_SERVICES.has(service)) return service
  const custom = store.get('customProviders')?.some((p) => p.id === service)
  return custom ? service : 'chatgpt'
}

function readSkillFile(): string {
  try {
    const skillPath = path.join(app.getAppPath(), 'standalone-coding-skill.md')
    return fs.readFileSync(skillPath, 'utf-8')
  } catch {
    return ''
  }
}

function withSkill(prompt: string): string {
  const skill = readSkillFile()
  return skill ? `${skill}\n\n---\n\n${prompt}` : prompt
}

const KOTLIN_CODE_PROMPT = `Now give me Section 5 in full — Production-Ready Kotlin Code. Include all imports, helper classes, helper methods, the complete optimized solution with dense inline comments explaining WHY each decision was made (not what), a main() function, and an executable test harness with a minimum of 8 test cases covering: happy path, empty input, single element, duplicates, boundary constraints, worst-case structure, a problem-specific edge case, and a failure case. The code must compile and run. No pseudocode. No partial snippets. No placeholder implementations. No "...omitted...". strictly follow the skill md which has response format outlined without missing any section and properly fleshing out each section with appropriate detail now!!!!`

const PYTHON_CODE_PROMPT = `Now give me Section 5 in full — Production-Ready Python Code. Include all imports, helper classes, helper functions, the complete optimized solution with dense inline comments explaining WHY each decision was made (not what), a main() guarded by if __name__ == "__main__":, and an executable test harness with a minimum of 8 test cases covering: happy path, empty input, single element, duplicates, boundary constraints, worst-case structure, a problem-specific edge case, and a failure case. The code must run as-is. No pseudocode. No partial snippets. No placeholder implementations. No "...omitted...". strictly follow the skill md which has response format outlined without missing any section and properly fleshing out each section with appropriate detail now!!!!`

const COMPLEXITY_PROMPT = `Now give me Section 4 in full — Complexity Analysis Deep Dive. Derive time and space complexity rigorously for both the brute force and optimized solutions. Break down every loop, every recursion, every traversal, every heap/queue/stack/hashmap operation individually. For each: explain what work is performed, how many times it occurs, and whether work repeats. Include worst-case analysis covering skewed trees, dense graphs, hash collisions, long chains, and cycles where applicable. Include amortized analysis wherever relevant (monotonic stack, union find, dynamic arrays, BST iterators, lazy deletion heaps). Explicitly name what repeated work the optimization eliminates and derive exactly why the complexity improves. Never state a complexity without proving it. strictly follow the skill md which has response format outlined without missing any section and properly fleshing out each section with appropriate detail now!!!!`

const EXPLAIN_PROMPT = `Give me a quick, pragmatic explanation of this problem and its optimal solution — the kind you'd give out loud in an interview. Cover: (1) what the problem is really asking in one sentence, (2) the key insight that unlocks the efficient solution, (3) the approach in 3-5 bullet points, (4) one concrete small example walked through step by step showing how the approach works, (5) any critical gotchas or edge cases to mention. Keep it concise and interview-ready — no fluff, no theory dumps.`

const QUICK_CODE_PROMPT = `Give me the accurate and complete code now - that is suitable for this interview and is not too long. Ensure full comments exist and a full main function with adhoc test cases with print statements - no need to create full test suite scaffolding, just main function with all edge cases and other cases.`

const WALKTHROUGH_PROMPT = `# MANDATORY WALKTHROUGHS

Every coding problem MUST include at least 3 full walkthroughs. Do not summarise or skip steps.

---

### Walkthrough #1 — Prompt Example

Use the exact example given in the problem statement.

Show:
- **Input** — the exact input values
- **Initial State** — data structures, variables, pointers at t=0
- **Processing** — step-by-step iteration, every decision made, every state change
- **Intermediate States** — snapshot of all variables/structures after each meaningful step
- **Final Output** — the exact return value or printed result
- **Why Output Is Correct** — explain why this satisfies the problem constraints

---

### Walkthrough #2 — Custom Example

Create your own non-trivial example that exercises the main logic path.

Show:
- **Input** — your chosen input values
- **Initial State** — data structures, variables, pointers at t=0
- **Processing** — step-by-step iteration, every decision made, every state change
- **Intermediate States** — snapshot of all variables/structures after each meaningful step
- **Final Output** — the exact return value or printed result
- **Why Output Is Correct** — explain why this satisfies the problem constraints

---

### Walkthrough #3 — Edge Case Example

Choose a meaningful edge case: empty input, single element, all duplicates, maximum constraints, negative numbers, cycles, etc.

Show:
- **Input** — the edge case input values
- **Initial State** — data structures, variables, pointers at t=0
- **Processing** — step-by-step iteration, every decision made, every state change
- **Intermediate States** — snapshot of all variables/structures after each meaningful step
- **Final Output** — the exact return value or printed result
- **Why Output Is Correct** — explain why the algorithm handles this edge case correctly

---

Be exhaustive. Show every loop iteration. Show every pointer move. Show every map/set/stack/queue state change. No hand-waving.`

const TRANSCRIBE_SCREENSHOT_PROMPT = 'Stop what you were doing. I have updated information — a new screenshot and my latest question above. Please look at both and give me a fresh, complete response based on it. strictly follow the skill md which has response format outlined without missing any section and properly fleshing out each section with appropriate detail now!!!!'

const RETRY_PROMPT = 'Stop what you were doing. I have updated information. Please look at this new screenshot and give me a fresh, complete response based on it. strictly follow the skill md which has response format outlined without missing any section and properly fleshing out each section with appropriate detail now!!!!'
const FORMAT_PROMPT = 'Stop what you were doing. I have updated information. Please look at this new screenshot and give me a fresh, complete response based on it. strictly follow the skill md which has response format outlined without missing any section and properly fleshing out each section with appropriate detail now!!!!'

async function retryFormat(win: BrowserWindow) {
  if (shotBusy) return { busy: true }
  shotBusy = true
  try {
    const service = store.get('defaultService')
    await stopServices(win, [service])
    await sleep(700)
    await injectToServices(win, FORMAT_PROMPT, [service])
    await sleep(300)
    const shot = await captureScreen(win)
    win.webContents.send('screenshot-taken')
    await attachScreenshotsToServices(win, [shot.filePath], [service])
    deleteShotFile(shot)
    return { ok: true }
  } finally {
    shotBusy = false
  }
}

async function retryAll(win: BrowserWindow) {
  if (shotBusy) return { busy: true }
  shotBusy = true
  try {
    await stopServices(win, ALL_SERVICES)
    await sleep(700)
    await injectToServices(win, RETRY_PROMPT, ALL_SERVICES)
    await sleep(300)
    const shot = await captureScreen(win)
    win.webContents.send('screenshot-taken')
    await attachScreenshotsToServices(win, [shot.filePath], ALL_SERVICES)
    deleteShotFile(shot)
    return { ok: true }
  } finally {
    shotBusy = false
  }
}

async function quickTranscribeScreenshot(win: BrowserWindow) {
  const starting = !transcribeScreenshotOn

  if (starting) {
    transcribeScreenshotOn = true
    // Capture the screen and start mic transcription in parallel — the screenshot
    // captures the question on screen the moment the user taps, while transcription
    // starts simultaneously. The screenshot is then attached (no send) to all tabs
    // so it's already queued when the user taps again to send.
    const [, shot] = await Promise.all([
      quickTranscribeInBrowsers(win, ALL_SERVICES, true),
      captureScreen(win),
    ])
    win.webContents.send('screenshot-taken')
    transcribeScreenshotShotPath = shot.filePath
    // Attach screenshot to every tab now — send=false so it just queues the image.
    await attachScreenshotsToServices(win, [shot.filePath], ALL_SERVICES, false)
    return { ok: true, recording: true }
  }

  // Second tap: stop transcription, then send. The screenshot is already
  // attached from the first tap, so do not inject extra prompt text here.
  // The screenshot is already attached from the first tap.
  if (shotBusy) return { busy: true }
  shotBusy = true
  try {
    const { texts } = await quickTranscribeInBrowsers(win, ALL_SERVICES, false, '', true)
    const codex = sendTranscribeScreenshotToCodexIfRunning(texts.claude, transcribeScreenshotShotPath)
    if (transcribeScreenshotShotPath) {
      if (codex.sent) {
        scheduleShotFileCleanup(transcribeScreenshotShotPath)
      } else {
        fs.unlink(transcribeScreenshotShotPath, () => undefined)
      }
      transcribeScreenshotShotPath = null
    }
    return { ok: true, recording: false, codex }
  } finally {
    shotBusy = false
    transcribeScreenshotOn = false
  }
}

async function sendCodePromptWithScreenshot(win: BrowserWindow, prompt: string) {
  if (shotBusy) return { busy: true }
  shotBusy = true
  try {
    if (codexPaneActive) {
      if (!isCodexTerminalRunning()) return { ok: false, error: 'Start Codex before sending this prompt.' }
      const shot = await captureScreen(win)
      win.webContents.send('screenshot-taken')
      const result = sendPromptToCodexTerminal([prompt, `Screenshot file: ${shot.filePath}`].join('\n\n'))
      return { ok: result.ok, error: result.error }
    }
    await injectToServices(win, prompt, ALL_SERVICES)
    await sleep(300)
    const shot = await captureScreen(win)
    win.webContents.send('screenshot-taken')
    await attachScreenshotsToServices(win, [shot.filePath], ALL_SERVICES)
    deleteShotFile(shot)
    return { ok: true }
  } finally {
    shotBusy = false
  }
}

async function takeAndSend(win: BrowserWindow) {
  if (shotBusy) return { busy: true }
  shotBusy = true
  try {
    const shot = await captureScreen(win)
    win.webContents.send('screenshot-taken')
    await attachScreenshotsToServices(win, [shot.filePath], ALL_SERVICES)
    const codex = sendScreenshotToCodexIfRunning(shot.filePath)

    if (codex.sent) {
      scheduleShotFileCleanup(shot.filePath)
    } else {
      deleteShotFile(shot)
    }

    return { ok: true, codex }
  } finally {
    shotBusy = false
  }
}

async function takeAndSendCurrent(win: BrowserWindow) {
  if (shotBusy) return { busy: true }
  shotBusy = true
  try {
    const shot = await captureScreen(win)
    win.webContents.send('screenshot-taken')
    const service = store.get('defaultService')
    await attachScreenshotsToServices(win, [shot.filePath], [service])
    deleteShotFile(shot)
    return { ok: true }
  } finally {
    shotBusy = false
  }
}

async function takeAndSendCodex(win: BrowserWindow) {
  if (shotBusy) return { busy: true }
  if (!isCodexTerminalRunning()) return { ok: false, error: 'Start Codex before sending a screenshot.' }
  shotBusy = true
  try {
    const shot = await captureScreen(win)
    win.webContents.send('screenshot-taken')
    const result = sendPromptToCodexTerminal([
      'Please analyze this screenshot.',
      `Screenshot file: ${shot.filePath}`,
      'If it contains an interview or coding problem, answer using the repo instructions for the current workspace.',
    ].join('\n'))
    return { ok: result.ok, error: result.error, filePath: shot.filePath }
  } finally {
    shotBusy = false
  }
}

function sendScreenshotToCodexIfRunning(filePath: string) {
  if (!isCodexTerminalRunning()) return { sent: false, skipped: 'Codex terminal is not running.' }

  const result = sendPromptToCodexTerminal([
    'Please inspect this local screenshot file and answer based on it.',
    `Screenshot file: ${filePath}`,
    'If it contains an interview or coding problem, answer using the repo instructions for the current workspace.',
  ].join('\n'))

  console.log(`[screenshot] codex send → ${result.ok}`)
  return { sent: result.ok, error: result.error }
}

function sendTranscribeScreenshotToCodexIfRunning(text: string | undefined, filePath: string | null) {
  if (!isCodexTerminalRunning()) return { sent: false, skipped: 'Codex terminal is not running.' }
  if (!filePath) return { sent: false, skipped: 'No screenshot file is available.' }

  const transcript = text?.trim()
  const result = sendPromptToCodexTerminal([
    transcript || 'No transcribed question text was captured.',
    '',
    'Please inspect this local screenshot file together with the transcribed text above.',
    `Screenshot file: ${filePath}`,
  ].join('\n'))

  console.log(`[transcribe-shot] codex send → ${result.ok}`)
  return { sent: result.ok, error: result.error }
}

function scheduleShotFileCleanup(filePath: string) {
  const cleanup = setTimeout(() => fs.unlink(filePath, () => undefined), 10 * 60 * 1000)
  cleanup.unref?.()
}

async function transcribeForCodex(win: BrowserWindow, starting: boolean) {
  if (!isCodexTerminalRunning()) return { ok: false, error: 'Start Codex before transcribing.' }
  const result = await transcribeWithClaudeForCodex(win, starting)
  if (!starting && result.text) {
    const sendResult = sendPromptToCodexTerminal(result.text)
    return { ...result, sent: sendResult.ok, sendError: sendResult.error }
  }
  return result
}

// Pull local Whisper transcript context, then inject it with a fresh screenshot
// into all AI tabs and Codex. Sends even when the local transcription backend is
// unavailable — the screenshot alone is still useful fresh context.
function buildTranscriptPrompt(transcript: string): string {
  const body = transcript.trim()
  if (!body) {
    return [
      'A new screenshot is attached.',
      'No local transcript was captured for this send, so rely on the screenshot and existing chat context.',
    ].join('\n')
  }

  return [
    '=== CONTEXT SO FAR (local transcription) ===',
    body,
    '=== END CONTEXT ===',
    '',
    'The above is local transcription context captured separately — not a new instruction by itself. A new screenshot is attached showing the current state. Use the context and the screenshot together to inform your response.',
  ].join('\n')
}

async function sendTranscriptWithScreenshot(win: BrowserWindow) {
  if (shotBusy) return { busy: true }
  shotBusy = true
  try {
    const transcript = getLocalTranscript()
    const prompt = buildTranscriptPrompt(transcript)
    const shot = await captureScreen(win)
    win.webContents.send('screenshot-taken')
    const serviceResults = await sendPromptWithScreenshotsToServices(win, prompt, [shot.filePath], ALL_SERVICES)

    if (isCodexTerminalRunning()) {
      const sendResult = sendPromptToCodexTerminal([prompt, `Screenshot file: ${shot.filePath}`].join('\n\n'))
      console.log(`[transcript-shot] codex send → ${sendResult.ok}`)
    }

    deleteShotFile(shot)
    resetLocalTranscript()
    return { ok: true, transcriptLength: transcript.length, transcription: getLocalTranscriptionStatus(), services: serviceResults }
  } finally {
    shotBusy = false
  }
}

// Read the raw whisper session file and paste it verbatim into every tab's
// composer wrapped with context headers. No sanitization, no truncation —
// the user gets exactly what Whisper wrote. Accumulates for the full session.
async function attachTranscriptToTabs(win: BrowserWindow) {
  flushLocalTranscript()
  const raw = getRawTranscriptFile()
  if (!raw) return { ok: false, error: 'No transcript captured yet.' }

  const ts = new Date().toLocaleTimeString('en-US', { hour12: false })
  const text = [
    `=== LIVE TRANSCRIPT [${ts}] ===`,
    raw,
    '=== END TRANSCRIPT ===',
  ].join('\n')

  const [results] = await Promise.all([
    injectTextToAllTabs(win, text, ALL_SERVICES),
    Promise.resolve(pasteToCodexTerminal(text)),
  ])
  return { ok: true, transcriptLength: raw.length, services: results }
}

function createRemoteController(win: BrowserWindow) {
  return {
    async runAction(action: RemoteAction) {
      if (action === 'toggle-visibility') {
        win.isVisible() ? win.hide() : win.show()
        return { visible: win.isVisible() }
      }
      if (action === 'quick-transcribe') {
        const starting = !quickTranscribeOn
        const { texts } = await quickTranscribeInBrowsers(win, ALL_SERVICES, starting)
        if (!starting && isCodexTerminalRunning()) {
          const text = texts.claude?.trim()
          if (text) {
            const sendResult = sendPromptToCodexTerminal(text)
            console.log(`[quick-transcribe] codex send → ${sendResult.ok}`)
          }
        }
        quickTranscribeOn = starting
        return { ok: true, recording: quickTranscribeOn }
      }
      if (action === 'quick-transcribe-screenshot') return quickTranscribeScreenshot(win)
      if (action === 'background-transcribe-toggle') {
        const status = getLocalTranscriptionStatus()
        const next = status.running ? stopLocalTranscription() : startLocalTranscription()
        return { ok: next.available, listening: next.running, status: next }
      }
      if (action === 'attach-transcript') return attachTranscriptToTabs(win)
      if (action === 'toggle-click-through') {
        clickThrough = !clickThrough
        win.setIgnoreMouseEvents(clickThrough, { forward: true })
        win.webContents.send('click-through-changed', clickThrough)
        return { clickThrough }
      }
      if (action === 'toggle-mic') {
        win.webContents.send('toggle-mic')
        return { triggered: true }
      }
      if (action === 'toggle-mic-current') {
        win.webContents.send('toggle-mic-current')
        return { triggered: true }
      }
      if (action === 'take-screenshot') return takeAndSend(win)
      if (action === 'retry-all') return retryAll(win)
      if (action === 'retry-format') return retryFormat(win)
      if (action === 'quick-code') {
        const service = store.get('defaultService')
        await stopServices(win, [service])
        await sleep(700)
        await sendTextToServices(win, QUICK_CODE_PROMPT, [service])
        return { ok: true }
      }
      if (action === 'explain-now') return sendCodePromptWithScreenshot(win, EXPLAIN_PROMPT)
      if (action === 'python-code') return sendCodePromptWithScreenshot(win, withSkill(PYTHON_CODE_PROMPT))
      if (action === 'kotlin-code') return sendCodePromptWithScreenshot(win, withSkill(KOTLIN_CODE_PROMPT))
      if (action === 'complexity-dive') return sendCodePromptWithScreenshot(win, withSkill(COMPLEXITY_PROMPT))
      if (action === 'walkthrough') return sendCodePromptWithScreenshot(win, WALKTHROUGH_PROMPT)
      if (action === 'opacity-up') {
        const opacity = Math.min(1, win.getOpacity() + 0.1)
        win.setOpacity(opacity)
        store.set('opacity', opacity)
        win.webContents.send('opacity-changed', opacity)
        return { opacity }
      }
      if (action === 'opacity-down') {
        const opacity = Math.max(0.1, win.getOpacity() - 0.1)
        win.setOpacity(opacity)
        store.set('opacity', opacity)
        win.webContents.send('opacity-changed', opacity)
        return { opacity }
      }
      if (action === 'scroll-up') {
        if (codexPaneActive) { win.webContents.send('codex:scroll', -5); return { ok: true } }
        return { ok: await scrollActiveBrowser('up') }
      }
      if (action === 'scroll-down') {
        if (codexPaneActive) { win.webContents.send('codex:scroll', 5); return { ok: true } }
        return { ok: await scrollActiveBrowser('down') }
      }
      return { error: 'Unknown action.' }
    },
    openService(service: ServiceId) {
      store.set('defaultService', service)
      attachBrowser(win, service)
      win.webContents.send('remote-service-changed', service)
      return { service }
    },
    openCodex() {
      codexPaneActive = true
      win.webContents.send('remote-open-codex')
      return { codex: true }
    },
    scroll(delta: number) {
      if (codexPaneActive) {
        win.webContents.send('codex:scroll', Math.round(delta / 20))
        return { ok: true }
      }
      return scrollActiveBrowserByDelta(delta)
    },
    move(dx: number, dy: number) {
      const [x, y] = win.getPosition()
      win.setPosition(x + dx, y + dy)
      return { x: x + dx, y: y + dy }
    },
    status() {
      return {
        visible: win.isVisible(),
        clickThrough,
        service: store.get('defaultService'),
        codexActive: codexPaneActive,
        transcription: getLocalTranscriptionStatus(),
      }
    },
  }
}

// Keep all BrowserView renderers fully active even when hidden off-screen.
// Without these, Chromium throttles background renderers and Web Speech API
// fails to finalise — forcing us to temporarily reposition views to foreground.
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')

app.whenReady().then(createLauncher)

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) void createLauncher()
})

app.on('window-all-closed', () => {
  globalShortcut.unregisterAll()
  stopCodexTerminal()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  globalShortcut.unregisterAll()
  stopCodexTerminal()
  stopInsyncBackend()
  stopInsyncServer()
})
