import http from 'node:http'
import os from 'node:os'
import type { BrowserWindow } from 'electron'
import type { ServiceId } from './store.js'

export type RemoteAction =
  | 'toggle-visibility'
  | 'toggle-click-through'
  | 'quick-transcribe'
  | 'quick-transcribe-screenshot'
  | 'background-transcribe-toggle'
  | 'attach-transcript'
  | 'toggle-mic'
  | 'toggle-mic-current'
  | 'toggle-system-audio'
  | 'take-screenshot'
  | 'delete-last-screenshot'
  | 'process-screenshots'
  | 'scroll-up'
  | 'scroll-down'
  | 'retry-all'
  | 'retry-format'
  | 'python-code'
  | 'kotlin-code'
  | 'complexity-dive'
  | 'quick-code'
  | 'walkthrough'
  | 'explain-now'
  | 'opacity-up'
  | 'opacity-down'

export type RemoteController = {
  runAction: (action: RemoteAction) => Promise<unknown> | unknown
  openService: (service: ServiceId) => Promise<unknown> | unknown
  openCodex: () => Promise<unknown> | unknown
  scroll: (delta: number) => Promise<unknown> | unknown
  move: (dx: number, dy: number) => Promise<unknown> | unknown
  status: () => Record<string, unknown>
}

export type RemoteInfo = {
  enabled: boolean
  port: number
  urls: string[]
}

let server: http.Server | null = null
let remoteInfo: RemoteInfo | null = null

export function startRemoteServer(win: BrowserWindow, controller: RemoteController): RemoteInfo {
  if (remoteInfo) return remoteInfo

  const BASE_PORT = 8787
  const MAX_TRIES = 10

  function tryListen(port: number, attempt: number) {
    const s = http.createServer(async (req, res) => {
      try {
        await handleRequest(req, res, controller)
      } catch (error) {
        sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
      }
    })

    s.on('error', (error: NodeJS.ErrnoException) => {
      s.close()
      if ((error.code === 'EADDRINUSE' || error.code === 'EACCES') && attempt < MAX_TRIES) {
        // Port taken — silently try the next one
        tryListen(port + 1, attempt + 1)
      } else {
        remoteInfo = null
        win.webContents.send('remote-status', { enabled: false, port, urls: [], error: error.message })
      }
    })

    s.listen(port, '0.0.0.0', () => {
      server = s
      remoteInfo = { enabled: true, port, urls: getLanUrls(port) }
      win.webContents.send('remote-status', remoteInfo)
    })

    // Restart automatically if the server closes unexpectedly (not via stopRemoteServer)
    s.on('close', () => {
      if (server === s) {
        server = null
        remoteInfo = null
        setTimeout(() => {
          if (!remoteInfo) tryListen(BASE_PORT, 0)
        }, 2000)
      }
    })
  }

  tryListen(BASE_PORT, 0)

  return { enabled: true, port: BASE_PORT, urls: getLanUrls(BASE_PORT) }
}

export function stopRemoteServer() {
  server?.close()
  server = null
  remoteInfo = null
}

export function getRemoteInfo() {
  return remoteInfo ?? {
    enabled: false,
    port: 8787,
    urls: getLanUrls(8787),
  }
}

async function handleRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  controller: RemoteController,
) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)

  if (req.method === 'GET' && url.pathname === '/') {
    sendHtml(res, remoteHtml())
    return
  }

  if (req.method === 'GET' && url.pathname === '/status') {
    sendJson(res, 200, { ok: true, status: controller.status() })
    return
  }

  if (req.method === 'POST' && url.pathname === '/action') {
    const action = url.searchParams.get('name') as RemoteAction | null
    if (!action) return sendJson(res, 400, { ok: false, error: 'Missing action.' })
    const result = await controller.runAction(action)
    sendJson(res, 200, { ok: true, result, status: controller.status() })
    return
  }

  if (req.method === 'POST' && url.pathname === '/move') {
    const dx = parseInt(url.searchParams.get('dx') ?? '0', 10)
    const dy = parseInt(url.searchParams.get('dy') ?? '0', 10)
    if (isNaN(dx) || isNaN(dy)) return sendJson(res, 400, { ok: false, error: 'Invalid dx/dy.' })
    const result = await controller.move(dx, dy)
    sendJson(res, 200, { ok: true, result })
    return
  }

  if (req.method === 'POST' && url.pathname === '/scroll') {
    const delta = parseInt(url.searchParams.get('delta') ?? '0', 10)
    if (isNaN(delta)) return sendJson(res, 400, { ok: false, error: 'Invalid delta.' })
    const result = await controller.scroll(delta)
    sendJson(res, 200, { ok: true, result })
    return
  }

  if (req.method === 'POST' && url.pathname === '/service') {
    const service = url.searchParams.get('name')
    if (service === 'codex') {
      const result = await controller.openCodex()
      sendJson(res, 200, { ok: true, result, status: controller.status() })
      return
    }
    if (!service || !['chatgpt', 'claude', 'gemini', 'perplexity', 'localhost'].includes(service)) {
      return sendJson(res, 400, { ok: false, error: 'Invalid service.' })
    }
    const result = await controller.openService(service as ServiceId)
    sendJson(res, 200, { ok: true, result, status: controller.status() })
    return
  }

  sendJson(res, 404, { ok: false, error: 'Not found.' })
}

function getLanUrls(port: number) {
  const urls: string[] = []

  // mDNS hostname first — works on any Apple device / modern browser on the same
  // network regardless of which IP the Mac is reachable on. Most reliable option.
  try {
    const hostname = os.hostname().replace(/\.local$/, '')
    urls.push(`http://${hostname}.local:${port}`)
  } catch {}

  // All non-loopback IPv4 addresses as fallbacks (phone / laptop may reach via different interface).
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        urls.push(`http://${entry.address}:${port}`)
      }
    }
  }

  return urls
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  })
  res.end(JSON.stringify(body))
}

function sendHtml(res: http.ServerResponse, html: string) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(html)
}

function remoteHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <title>Wisp Remote</title>
  <style>
    :root {
      color-scheme: light dark;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", Inter, system-ui, sans-serif;

      /* Smoked Glass (Dark default) */
      --bg: #0f1117;
      --bg-glow-1: rgba(99, 102, 241, 0.16);
      --bg-glow-2: rgba(14, 165, 233, 0.14);
      --chrome: rgba(24, 26, 33, 0.82);
      --surface: rgba(32, 35, 43, 0.78);
      --surface-hover: rgba(255, 255, 255, 0.11);
      --surface-active: rgba(255, 255, 255, 0.16);
      --border: rgba(255, 255, 255, 0.14);
      --border-strong: rgba(255, 255, 255, 0.26);
      --text: rgba(246, 247, 249, 0.96);
      --text-secondary: rgba(212, 217, 226, 0.90);
      --text-muted: rgba(168, 175, 190, 0.90);
      --accent: #818cf8;
      --accent-soft: rgba(129, 140, 248, 0.20);
      --cycle-bg: rgba(14, 165, 233, 0.14);
      --cycle-fg: #38bdf8;
      --pad-bg: rgba(255, 255, 255, 0.06);
      --pad-bg-active: rgba(255, 255, 255, 0.12);
      --drag-bg: rgba(14, 165, 233, 0.10);
      --drag-border: rgba(56, 189, 248, 0.30);
      --drag-bg-active: rgba(14, 165, 233, 0.20);
      --drag-border-active: rgba(56, 189, 248, 0.55);
      --shadow: 0 8px 24px rgba(0, 0, 0, 0.32);
    }

    @media (prefers-color-scheme: light) {
      :root {
        /* Frosted Mist (Light) */
        --bg: #eef2f7;
        --bg-glow-1: rgba(79, 70, 229, 0.10);
        --bg-glow-2: rgba(14, 165, 233, 0.10);
        --chrome: rgba(255, 255, 255, 0.80);
        --surface: rgba(255, 255, 255, 0.78);
        --surface-hover: rgba(15, 23, 42, 0.07);
        --surface-active: rgba(15, 23, 42, 0.12);
        --border: rgba(15, 23, 42, 0.12);
        --border-strong: rgba(15, 23, 42, 0.24);
        --text: rgba(15, 23, 42, 0.95);
        --text-secondary: rgba(30, 41, 59, 0.88);
        --text-muted: rgba(51, 65, 85, 0.86);
        --accent: #4f46e5;
        --accent-soft: rgba(79, 70, 229, 0.13);
        --cycle-bg: rgba(14, 165, 233, 0.12);
        --cycle-fg: #0369a1;
        --pad-bg: rgba(255, 255, 255, 0.74);
        --pad-bg-active: rgba(255, 255, 255, 0.95);
        --drag-bg: rgba(14, 165, 233, 0.10);
        --drag-border: rgba(2, 132, 199, 0.28);
        --drag-bg-active: rgba(14, 165, 233, 0.20);
        --drag-border-active: rgba(2, 132, 199, 0.50);
        --shadow: 0 6px 20px rgba(15, 23, 42, 0.08);
      }
    }

    * { box-sizing: border-box; }
    html, body { height: 100%; }
    body {
      margin: 0;
      background:
        radial-gradient(circle at 12% 8%, var(--bg-glow-1), transparent 46%),
        radial-gradient(circle at 88% 18%, var(--bg-glow-2), transparent 48%),
        var(--bg);
      color: var(--text);
      touch-action: manipulation;
      -webkit-font-smoothing: antialiased;
    }

    button {
      touch-action: manipulation;
      border-radius: 12px;
      border: 1px solid var(--border);
      font-family: inherit;
      font-size: 14px;
      font-weight: 600;
      color: var(--text);
      background: var(--surface);
      cursor: pointer;
      transition: background-color 100ms ease-out, border-color 100ms ease-out, transform 100ms ease-out, opacity 100ms ease-out;
    }
    button:hover { border-color: var(--border-strong); }
    button:active { transform: scale(0.98); }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

    /* ── Tab bar ── */
    .tabbar {
      display: flex;
      position: sticky;
      top: 0;
      z-index: 10;
      background: var(--chrome);
      backdrop-filter: blur(18px) saturate(1.4);
      -webkit-backdrop-filter: blur(18px) saturate(1.4);
      border-bottom: 1px solid var(--border);
    }
    .tabbar button {
      flex: 1;
      height: 48px;
      border-radius: 0;
      border: none;
      border-bottom: 2.5px solid transparent;
      background: transparent;
      color: var(--text-muted);
      font-size: 14px;
      font-weight: 600;
    }
    .tabbar button:hover { color: var(--text); background: var(--surface-hover); }
    .tabbar button.active { color: var(--text); border-bottom-color: var(--accent); }

    /* ── Tab 1 — Buttons ── */
    #tab1 { display: block; max-width: 520px; margin: 0 auto; padding: 14px 16px 32px; }
    #tab1 .btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      width: 100%;
      height: 52px;
      margin-bottom: 8px;
      box-shadow: var(--shadow);
      color: #ffffff;
    }
    #tab1 .btn:hover { opacity: 0.94; }
    #tab1 .btn.btn-neutral {
      background: var(--surface);
      border-color: var(--border);
      color: var(--text);
    }
    #tab1 .btn.btn-neutral:hover {
      background: var(--surface-hover);
      border-color: var(--border-strong);
      opacity: 1;
    }

    /* Action button color themes + active toggles */
    .btn-emerald { background: linear-gradient(180deg, #16a34a, #15803d); border-color: rgba(34, 197, 94, 0.75); }
    .btn-slate   { background: linear-gradient(180deg, #475569, #334155); border-color: rgba(100, 116, 139, 0.75); }
    .btn-cyan    { background: linear-gradient(180deg, #0891b2, #0e7490); border-color: rgba(34, 211, 238, 0.70); }
    .btn-indigo  { background: linear-gradient(180deg, #4f46e5, #4338ca); border-color: rgba(129, 140, 248, 0.75); }
    .btn-teal    { background: linear-gradient(180deg, #0d9488, #0f766e); border-color: rgba(45, 212, 191, 0.70); }
    .btn-blue    { background: linear-gradient(180deg, #2563eb, #1d4ed8); border-color: rgba(96, 165, 250, 0.75); }
    .btn-violet  { background: linear-gradient(180deg, #7c3aed, #6d28d9); border-color: rgba(167, 139, 250, 0.75); }
    .btn-amber   { background: linear-gradient(180deg, #d97706, #b45309); border-color: rgba(251, 191, 36, 0.70); }
    .btn-sky     { background: linear-gradient(180deg, #0284c7, #0369a1); border-color: rgba(56, 189, 248, 0.75); }
    .btn-red     { background: linear-gradient(180deg, #dc2626, #b91c1c); border-color: rgba(248, 113, 113, 0.75); }
    .btn-orange  { background: linear-gradient(180deg, #ea580c, #c2410c); border-color: rgba(251, 146, 60, 0.75); }

    #quickTranscribeBtn.is-recording,
    #transcribeShotBtn.is-recording {
      background: linear-gradient(180deg, #dc2626, #b91c1c);
      border-color: #ef4444;
      box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.25), var(--shadow);
    }
    #bgTranscribeBtn.is-active {
      background: linear-gradient(180deg, #16a34a, #15803d);
      border-color: #22c55e;
      box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.22), var(--shadow);
    }

    .status {
      margin-top: 10px;
      min-height: 20px;
      padding: 6px 10px;
      border-radius: 8px;
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--text-secondary);
      font-size: 12px;
      font-weight: 500;
    }

    /* ── Tab 2 — Controls ── */
    #tab2 { display: none; height: calc(100vh - 48px); flex-direction: column; overflow: hidden; }
    #tab2.visible { display: flex; }
    .ctrl-top {
      display: flex;
      flex-shrink: 0;
      height: clamp(168px, 32vh, 240px);
      border-bottom: 1px solid var(--border);
      background: var(--chrome);
    }
    #cycleBtn {
      flex: 1;
      height: 100%;
      border-radius: 0;
      border: none;
      border-right: 1px solid var(--border);
      font-size: 20px;
      font-weight: 700;
      background: var(--cycle-bg);
      color: var(--cycle-fg);
      letter-spacing: 0.4px;
    }
    #cycleBtn:hover { filter: brightness(1.06); }
    .ctrl-quick-stack {
      display: flex;
      flex-direction: column;
      width: clamp(118px, 36%, 220px);
      flex-shrink: 0;
      height: 100%;
    }
    .ctrl-quick-stack button {
      flex: 1;
      border-radius: 0;
      border: none;
      border-bottom: 1px solid var(--border);
      background: transparent;
      color: var(--text);
      font-size: 13px;
      font-weight: 600;
    }
    .ctrl-quick-stack button:last-child { border-bottom: none; }
    .ctrl-quick-stack button:hover { background: var(--surface-hover); }
    .ctrl-quick-stack button:active { background: var(--surface-active); transform: none; }

    .ctrl-pads { display: flex; flex: 1; min-height: 0; padding: 10px; gap: 10px; }
    .scroll-panel { flex: 7; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
    .move-panel { flex: 3; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
    #touchpad {
      flex: 1;
      background: var(--pad-bg);
      border: 1px solid var(--border);
      border-radius: 14px;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
      user-select: none; touch-action: none; cursor: ns-resize;
      transition: background-color 100ms ease-out, border-color 100ms ease-out;
    }
    #touchpad.active { background: var(--pad-bg-active); border-color: var(--border-strong); }
    #dragpad {
      flex: 1;
      background: var(--drag-bg);
      border: 1px solid var(--drag-border);
      border-radius: 14px;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
      user-select: none; touch-action: none; cursor: move;
      transition: background-color 100ms ease-out, border-color 100ms ease-out;
    }
    #dragpad.active { background: var(--drag-bg-active); border-color: var(--drag-border-active); }
    .scroll-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .scroll-btns button { height: clamp(88px, 22vh, 170px); font-size: 16px; }
    .scroll-btns button:hover { background: var(--surface-hover); }
    #fsBtn { height: 44px; width: 100%; font-size: 13px; }
    #fsBtn:hover { background: var(--surface-hover); }
    .pad-label { color: var(--text-muted); font-size: 12px; text-align: center; padding: 0 8px; pointer-events: none; }
    .pad-icon { font-size: 24px; color: var(--text-secondary); pointer-events: none; }
  </style>
</head>
<body>
  <div class="tabbar">
    <button class="active" onclick="switchTab(1)" id="t1btn" title="Quick action buttons">Buttons</button>
    <button onclick="switchTab(2)" id="t2btn" title="Window and scroll controls">Controls</button>
  </div>

  <!-- TAB 1: Quick action buttons -->
  <div id="tab1">
    <button id="quickTranscribeBtn" class="btn btn-emerald" onclick="action('quick-transcribe')" title="Record voice and send to active tab">⚡ Quick Transcribe + Send</button>
    <button class="btn btn-slate" onclick="action('take-screenshot')" title="Capture screenshot behind Wisp">📷 Screenshot Only</button>
    <button id="transcribeShotBtn" class="btn btn-cyan" onclick="action('quick-transcribe-screenshot')" title="Record voice and send with screenshot">🎙📷 Transcribe + Screenshot</button>
    <button id="bgTranscribeBtn" class="btn btn-indigo" onclick="action('background-transcribe-toggle')" title="Toggle background Whisper transcription">🎙 Local Whisper: Off</button>
    <button class="btn btn-teal" onclick="action('attach-transcript')" title="Attach latest transcript">📋 Attach Transcript</button>
    <button class="btn btn-blue" onclick="action('python-code')" title="Generate Python solution and tests">🐍 Full Python Code + Tests</button>
    <button class="btn btn-violet" onclick="action('kotlin-code')" title="Generate Kotlin solution and tests">⬡ Full Kotlin Code + Tests</button>
    <button class="btn btn-teal" onclick="action('complexity-dive')" title="Analyze time and space complexity">⏱ Full Complexity Analysis</button>
    <button class="btn btn-amber" onclick="action('walkthrough')" title="Walk through coding example">🔍 Coding Example Walkthrough</button>
    <button class="btn btn-sky" onclick="action('explain-now')" title="Quick explanation with example">💡 Quick Explain + Example</button>
    <button class="btn btn-red" onclick="action('retry-format')" title="Format current tab output">⚠ Format This Tab NOW</button>
    <button class="btn btn-orange" onclick="action('retry-all')" title="Stop and retry all AI tabs">⟳ Stop &amp; Retry All Tabs</button>
    <button class="btn btn-neutral" onclick="action('toggle-visibility')" title="Show or hide Wisp window">👁 Show / Hide Window</button>
    <div id="status" class="status">Ready.</div>
  </div>

  <!-- TAB 2: Controls -->
  <div id="tab2">
    <div class="ctrl-top">
      <button id="cycleBtn" onclick="cycleTab()" title="Cycle active AI provider tab">● GPT</button>
      <div class="ctrl-quick-stack">
        <button onclick="action('toggle-visibility')" title="Show or hide Wisp window">👁 Show/Hide</button>
        <button onclick="action('toggle-click-through')" title="Toggle click-through mode">Click-thru</button>
        <button onclick="action('opacity-down')" title="Decrease window opacity">☀ Dim</button>
        <button onclick="action('opacity-up')" title="Increase window opacity">☀ Bright</button>
      </div>
    </div>
    <div class="ctrl-pads">
      <div class="scroll-panel">
        <div id="touchpad" title="Drag vertically or scroll to scroll Wisp">
          <span class="pad-icon">↕</span>
          <span class="pad-label">Scroll (touch or trackpad)</span>
        </div>
        <div class="scroll-btns">
          <button onclick="action('scroll-up')" title="Scroll up">↑ Scroll Up</button>
          <button onclick="action('scroll-down')" title="Scroll down">↓ Scroll Down</button>
        </div>
      </div>
      <div class="move-panel">
        <div id="dragpad" title="Drag to move the Wisp window">
          <span class="pad-icon">✥</span>
          <span class="pad-label">Drag window</span>
        </div>
        <button id="fsBtn" onclick="toggleFullscreen()" title="Toggle fullscreen remote">⛶ Full Screen</button>
      </div>
    </div>
  </div>

  <script>
    const statusEl = document.getElementById('status');

    function switchTab(n) {
      document.getElementById('tab1').style.display = n === 1 ? 'block' : 'none';
      document.getElementById('tab2').className = n === 2 ? 'visible' : '';
      document.getElementById('t1btn').className = n === 1 ? 'active' : '';
      document.getElementById('t2btn').className = n === 2 ? 'active' : '';
    }

    async function action(name) {
      const data = await call('/action?name=' + encodeURIComponent(name));
      if (name === 'quick-transcribe' && data?.ok) {
        const btn = document.getElementById('quickTranscribeBtn');
        const recording = Boolean(data.result?.recording);
        btn.textContent = recording ? '⏺ Recording… tap to send' : '⚡ Quick Transcribe + Send';
        btn.classList.toggle('is-recording', recording);
      }
      if (name === 'quick-transcribe-screenshot' && data?.ok) {
        const btn = document.getElementById('transcribeShotBtn');
        const recording = Boolean(data.result?.recording);
        btn.textContent = recording ? '⏺ Recording… tap to send with screenshot' : '🎙📷 Transcribe + Screenshot';
        btn.classList.toggle('is-recording', recording);
      }
      if (name === 'background-transcribe-toggle' && data?.ok) {
        const btn = document.getElementById('bgTranscribeBtn');
        const listening = Boolean(data.result?.listening);
        btn.textContent = listening ? '🎙 Local Whisper: On' : '🎙 Local Whisper: Off';
        btn.classList.toggle('is-active', listening);
      }
    }

    async function service(name) {
      await call('/service?name=' + encodeURIComponent(name));
    }

    async function call(path) {
      if (statusEl) statusEl.textContent = 'Sending...';
      try {
        const res = await fetch(path, { method: 'POST' });
        const data = await res.json();
        if (statusEl) statusEl.textContent = data.ok ? 'Done.' : (data.error || 'Error');
        return data;
      } catch (error) {
        if (statusEl) statusEl.textContent = String(error);
      }
    }

    // Tab cycle (AI service switcher)
    const TABS = ['chatgpt', 'claude', 'gemini', 'perplexity', 'codex', 'localhost'];
    const TAB_LABELS = { chatgpt: 'GPT', claude: 'Claude', gemini: 'Gemini', perplexity: 'Perp', codex: 'Codex', localhost: 'Local' };
    let tabIndex = 0;
    const cycleBtn = document.getElementById('cycleBtn');
    function setCycleLabel(tab) { cycleBtn.textContent = '● ' + TAB_LABELS[tab]; }
    async function cycleTab() {
      tabIndex = (tabIndex + 1) % TABS.length;
      setCycleLabel(TABS[tabIndex]);
      await service(TABS[tabIndex]);
    }
    (async () => {
      try {
        const res = await fetch('/status');
        const data = await res.json();
        if (data.ok && data.status?.codexActive) { tabIndex = TABS.indexOf('codex'); setCycleLabel('codex'); }
        else if (data.ok && data.status?.service) { const i = TABS.indexOf(data.status.service); if (i !== -1) { tabIndex = i; setCycleLabel(TABS[i]); } }
      } catch {}
    })();

    // ── Touchpad: scroll via touch drag, mouse drag, or trackpad wheel ──
    let lastTouchY = null, lastMouseY = null, lastScrollSent = 0;
    const pad = document.getElementById('touchpad');

    function sendScroll(raw) {
      if (Math.abs(raw) < 1) return;
      const now = Date.now();
      if (now - lastScrollSent < 30) return;
      lastScrollSent = now;
      fetch('/scroll?delta=' + Math.round(raw), { method: 'POST' }).catch(() => {});
    }

    // Touch drag
    pad.addEventListener('touchstart', e => { e.preventDefault(); lastTouchY = e.touches[0].clientY; pad.classList.add('active'); }, { passive: false });
    pad.addEventListener('touchmove', e => {
      e.preventDefault();
      if (lastTouchY === null) return;
      const y = e.touches[0].clientY;
      sendScroll((lastTouchY - y) * 3);
      lastTouchY = y;
    }, { passive: false });
    pad.addEventListener('touchend', () => { lastTouchY = null; pad.classList.remove('active'); });
    pad.addEventListener('touchcancel', () => { lastTouchY = null; pad.classList.remove('active'); });

    // Mouse drag (laptop)
    pad.addEventListener('mousedown', e => { e.preventDefault(); lastMouseY = e.clientY; pad.classList.add('active'); });
    document.addEventListener('mousemove', e => {
      if (lastMouseY === null) return;
      sendScroll((lastMouseY - e.clientY) * 3);
      lastMouseY = e.clientY;
    });
    document.addEventListener('mouseup', () => { lastMouseY = null; pad.classList.remove('active'); });

    // Trackpad / scroll wheel (laptop) — most natural on a MacBook
    pad.addEventListener('wheel', e => {
      e.preventDefault();
      sendScroll(e.deltaY);
    }, { passive: false });

    // ── Dragpad: move window via touch drag or mouse drag ──
    let lastDragX = null, lastDragY = null, lastMouseDragX = null, lastMouseDragY = null, lastMoveSent = 0;
    const dragpad = document.getElementById('dragpad');

    function sendMove(dx, dy) {
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      const now = Date.now();
      if (now - lastMoveSent < 30) return;
      lastMoveSent = now;
      fetch('/move?dx=' + Math.round(dx * 2) + '&dy=' + Math.round(dy * 2), { method: 'POST' }).catch(() => {});
    }

    // Touch drag
    dragpad.addEventListener('touchstart', e => { e.preventDefault(); lastDragX = e.touches[0].clientX; lastDragY = e.touches[0].clientY; dragpad.classList.add('active'); }, { passive: false });
    dragpad.addEventListener('touchmove', e => {
      e.preventDefault();
      if (lastDragX === null) return;
      const x = e.touches[0].clientX, y = e.touches[0].clientY;
      sendMove(x - lastDragX, y - lastDragY);
      lastDragX = x; lastDragY = y;
    }, { passive: false });
    dragpad.addEventListener('touchend', () => { lastDragX = null; lastDragY = null; dragpad.classList.remove('active'); });
    dragpad.addEventListener('touchcancel', () => { lastDragX = null; lastDragY = null; dragpad.classList.remove('active'); });

    // Mouse drag (laptop)
    dragpad.addEventListener('mousedown', e => { e.preventDefault(); lastMouseDragX = e.clientX; lastMouseDragY = e.clientY; dragpad.classList.add('active'); });
    document.addEventListener('mousemove', e => {
      if (lastMouseDragX === null) return;
      sendMove(e.clientX - lastMouseDragX, e.clientY - lastMouseDragY);
      lastMouseDragX = e.clientX; lastMouseDragY = e.clientY;
    });
    document.addEventListener('mouseup', () => { lastMouseDragX = null; lastMouseDragY = null; dragpad.classList.remove('active'); });

    // ── Auto-reconnect ──
    // Poll /status every 4 s. If it fails twice in a row show a banner and keep
    // retrying every 2 s. Dismiss the banner as soon as the server responds again.
    let offlineStreak = 0;
    const banner = document.createElement('div');
    banner.style.cssText = 'display:none;position:fixed;top:0;left:0;right:0;z-index:999;background:#dc2626;color:#fff;text-align:center;font-size:14px;font-weight:700;padding:10px;';
    banner.textContent = '⚠ Reconnecting…';
    document.body.prepend(banner);

    async function heartbeat() {
      try {
        const r = await fetch('/status', { signal: AbortSignal.timeout(3000) });
        if (r.ok) {
          offlineStreak = 0;
          banner.style.display = 'none';
        } else { throw new Error('non-ok'); }
      } catch {
        offlineStreak++;
        if (offlineStreak >= 2) banner.style.display = 'block';
      }
    }
    setInterval(heartbeat, 4000);

    // Fullscreen
    function toggleFullscreen() {
      const btn = document.getElementById('fsBtn');
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().then(() => {
          btn.textContent = '✕ Full';
        }).catch(() => {});
      } else {
        document.exitFullscreen().then(() => {
          btn.textContent = '⛶ Full';
        }).catch(() => {});
      }
    }
    document.addEventListener('fullscreenchange', () => {
      const btn = document.getElementById('fsBtn');
      if (btn) btn.textContent = document.fullscreenElement ? '✕ Full' : '⛶ Full';
    });
  </script>
</body>
</html>`
}
