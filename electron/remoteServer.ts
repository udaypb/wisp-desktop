import http from 'node:http'
import os from 'node:os'
import { spawn, type ChildProcess } from 'node:child_process'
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
let cloudflaredProcess: ChildProcess | null = null

function startCloudflaredTunnel(win: BrowserWindow, port: number) {
  if (cloudflaredProcess) return

  const cf = spawn('cloudflared', ['tunnel', '--url', `http://localhost:${port}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  cloudflaredProcess = cf

  const onData = (data: Buffer) => {
    const text = data.toString()
    // cloudflared prints the public URL to stderr in the form:
    // https://xxxx.trycloudflare.com
    const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i)
    if (match) {
      const tunnelUrl = match[0]
      if (remoteInfo && !remoteInfo.urls.includes(tunnelUrl)) {
        remoteInfo.urls.unshift(tunnelUrl)  // put tunnel URL first
        win.webContents.send('remote-status', remoteInfo)
      }
    }
  }

  cf.stdout?.on('data', onData)
  cf.stderr?.on('data', onData)
  cf.on('exit', () => { cloudflaredProcess = null })
}

export function stopCloudflaredTunnel() {
  cloudflaredProcess?.kill()
  cloudflaredProcess = null
}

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
      startCloudflaredTunnel(win, port)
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
  stopCloudflaredTunnel()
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
    :root { color-scheme: dark; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #09090b; color: white; touch-action: manipulation; }
    button { touch-action: manipulation; border-radius: 10px; border: 1px solid rgba(255,255,255,.12); font-size: 15px; font-weight: 700; color: white; background: rgba(255,255,255,.1); cursor: pointer; }

    /* ── Tab bar ── */
    .tabbar { display: flex; position: sticky; top: 0; z-index: 10; background: #09090b; border-bottom: 1px solid rgba(255,255,255,.1); }
    .tabbar button { flex: 1; height: 48px; border-radius: 0; border: none; border-bottom: 3px solid transparent; background: transparent; color: rgba(255,255,255,.5); font-size: 15px; font-weight: 600; cursor: pointer; }
    .tabbar button.active { color: white; border-bottom-color: #0ea5e9; }

    /* ── Tab 1 — Buttons ── */
    #tab1 { display: block; max-width: 520px; margin: 0 auto; padding: 14px 16px 32px; }
    #tab1 .btn { display: block; width: 100%; height: 54px; margin-bottom: 8px; }
    #tab1 .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px; }
    #tab1 .grid2 button { height: 48px; }
    .status { margin-top: 10px; min-height: 20px; color: rgba(255,255,255,.5); font-size: 13px; }

    /* ── Tab 2 — Controls ── */
    #tab2 { display: none; height: calc(100vh - 48px); flex-direction: column; overflow: hidden; }
    #tab2.visible { display: flex; }
    .ctrl-pads { display: flex; flex: 1; min-height: 0; padding: 10px; gap: 10px; }
    .scroll-panel { flex: 7; display: flex; flex-direction: column; gap: 8px; }
    .move-panel { flex: 3; display: flex; flex-direction: column; gap: 8px; }
    #touchpad {
      flex: 1;
      background: rgba(255,255,255,.06);
      border: 1px solid rgba(255,255,255,.15);
      border-radius: 14px;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
      user-select: none; touch-action: none; cursor: ns-resize;
    }
    #touchpad.active { background: rgba(255,255,255,.11); border-color: rgba(255,255,255,.3); }
    #dragpad {
      flex: 1;
      background: rgba(14,165,233,.08);
      border: 1px solid rgba(14,165,233,.25);
      border-radius: 14px;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
      user-select: none; touch-action: none; cursor: move;
    }
    #dragpad.active { background: rgba(14,165,233,.18); border-color: rgba(14,165,233,.5); }
    .scroll-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .scroll-btns button { height: 200px; font-size: 18px; }
    .pad-label { color: rgba(255,255,255,.4); font-size: 13px; pointer-events: none; }
    .pad-icon { font-size: 26px; pointer-events: none; }
  </style>
</head>
<body>
  <div class="tabbar">
    <button class="active" onclick="switchTab(1)" id="t1btn">Buttons</button>
    <button onclick="switchTab(2)" id="t2btn">Controls</button>
  </div>

  <!-- TAB 1: Quick action buttons -->
  <div id="tab1">
    <button id="quickTranscribeBtn" class="btn" onclick="action('quick-transcribe')" style="background:#16a34a;border-color:#22c55e;">⚡ Quick Transcribe + Send</button>
    <button class="btn" onclick="action('take-screenshot')" style="background:#475569;border-color:#64748b;">📷 Screenshot Only</button>
    <button id="transcribeShotBtn" class="btn" onclick="action('quick-transcribe-screenshot')" style="background:#0891b2;border-color:#22d3ee;">🎙📷 Transcribe + Screenshot</button>
    <button id="bgTranscribeBtn" class="btn" onclick="action('background-transcribe-toggle')" style="background:#4338ca;border-color:#6366f1;">🎙 Local Whisper: Off</button>
    <button class="btn" onclick="action('attach-transcript')" style="background:#0f766e;border-color:#14b8a6;">📋 Attach Transcript</button>
    <button class="btn" onclick="action('python-code')" style="background:#2563eb;border-color:#3b82f6;">🐍 Full Python Code + Tests</button>
    <button class="btn" onclick="action('kotlin-code')" style="background:#7c3aed;border-color:#8b5cf6;">⬡ Full Kotlin Code + Tests</button>
    <button class="btn" onclick="action('complexity-dive')" style="background:#0f766e;border-color:#14b8a6;">⏱ Full Complexity Analysis</button>
    <button class="btn" onclick="action('walkthrough')" style="background:#b45309;border-color:#d97706;">🔍 Coding Example Walkthrough</button>
    <button class="btn" onclick="action('explain-now')" style="background:#0369a1;border-color:#0ea5e9;">💡 Quick Explain + Example</button>
    <button class="btn" onclick="action('retry-format')" style="background:#dc2626;border-color:#ef4444;">⚠ Format This Tab NOW</button>
    <button class="btn" onclick="action('retry-all')" style="background:#d97706;border-color:#f59e0b;">⟳ Stop &amp; Retry All Tabs</button>
    <button class="btn" onclick="action('toggle-visibility')" style="background:rgba(255,255,255,.1);">👁 Show / Hide Window</button>
    <div id="status" class="status">Ready.</div>
  </div>

  <!-- TAB 2: Controls -->
  <div id="tab2">
    <div style="display:flex;flex-shrink:0;border-bottom:1px solid rgba(255,255,255,.1);">
      <button id="cycleBtn" onclick="cycleTab()" style="flex:1;height:300px;border-radius:0;border:none;border-right:1px solid rgba(255,255,255,.1);font-size:22px;font-weight:800;background:#0c1a2e;color:#38bdf8;letter-spacing:.5px;">● GPT</button>
      <div style="display:flex;flex-direction:column;width:300px;flex-shrink:0;height:300px;">
        <button onclick="action('toggle-visibility')" style="flex:1;border-radius:0;border:none;border-bottom:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.06);font-size:13px;font-weight:600;">👁 Show/Hide</button>
        <button onclick="action('toggle-click-through')" style="flex:1;border-radius:0;border:none;border-bottom:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.06);font-size:13px;font-weight:600;">Click-thru</button>
        <button onclick="action('opacity-down')" style="flex:1;border-radius:0;border:none;border-bottom:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.06);font-size:13px;font-weight:600;">☀ Dim</button>
        <button onclick="action('opacity-up')" style="flex:1;border-radius:0;border:none;background:rgba(255,255,255,.06);font-size:13px;font-weight:600;">☀ Bright</button>
      </div>
    </div>
    <div class="ctrl-pads">
      <div class="scroll-panel">
        <div id="touchpad">
          <span class="pad-icon">↕</span>
          <span class="pad-label">Scroll (touch or trackpad)</span>
        </div>
        <div class="scroll-btns">
          <button onclick="action('scroll-up')">↑ Scroll Up</button>
          <button onclick="action('scroll-down')">↓ Scroll Down</button>
        </div>
      </div>
      <div class="move-panel">
        <div id="dragpad">
          <span class="pad-icon">✥</span>
          <span class="pad-label">Drag window</span>
        </div>
        <button id="fsBtn" onclick="toggleFullscreen()" style="height:44px;width:100%;font-size:13px;background:rgba(255,255,255,.08);">⛶ Full Screen</button>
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
        const recording = data.result?.recording;
        btn.textContent = recording ? '⏺ Recording… tap to send' : '⚡ Quick Transcribe + Send';
        btn.style.background = recording ? '#dc2626' : '#16a34a';
        btn.style.borderColor = recording ? '#ef4444' : '#22c55e';
      }
      if (name === 'quick-transcribe-screenshot' && data?.ok) {
        const btn = document.getElementById('transcribeShotBtn');
        const recording = data.result?.recording;
        btn.textContent = recording ? '⏺ Recording… tap to send with screenshot' : '🎙📷 Transcribe + Screenshot';
        btn.style.background = recording ? '#dc2626' : '#0891b2';
        btn.style.borderColor = recording ? '#ef4444' : '#22d3ee';
      }
      if (name === 'background-transcribe-toggle' && data?.ok) {
        const btn = document.getElementById('bgTranscribeBtn');
        const listening = data.result?.listening;
        btn.textContent = listening ? '🎙 Local Whisper: On' : '🎙 Local Whisper: Off';
        btn.style.background = listening ? '#16a34a' : '#4338ca';
        btn.style.borderColor = listening ? '#22c55e' : '#6366f1';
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
