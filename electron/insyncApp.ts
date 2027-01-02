import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, nativeImage, shell } from 'electron'
import { getPersistedDemoSessionToken, savePersistedDemoSessionToken, startInsyncBackend } from './insyncBackend.js'
import { store } from './store.js'
import { isWispCheckInstalled } from './wispCheckApp.js'
import { handleWispCheckAddonRequest } from './wispCheckAddon.js'
import { handleGraphWispAddonRequest } from './graphWispInsyncAddon.js'
import { handleOfficeAddonRequest } from './officeAddon.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export type InsyncMode = 'bundled' | 'live'

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
}

let server: http.Server | null = null
let serverPort: number | null = null
let insyncWindow: BrowserWindow | null = null
let currentMode: InsyncMode = 'bundled'
let cachedDemoToken: string | null = null
let demoTokenVerified = false
let prewarmPromise: Promise<void> | null = null
const apiProxyAgent = new http.Agent({ keepAlive: true, maxSockets: 24 })
const staticCache = new Map<string, { body: Buffer; contentType: string; immutable: boolean }>()

async function ensureDemoSessionToken(): Promise<string | null> {
  if (!cachedDemoToken) {
    cachedDemoToken = getPersistedDemoSessionToken()
  }
  if (cachedDemoToken && demoTokenVerified) {
    return cachedDemoToken
  }
  if (cachedDemoToken) {
    try {
      const ok = await new Promise<boolean>((resolve) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: 4000,
            path: '/api/auth/me',
            method: 'GET',
            agent: apiProxyAgent,
            headers: { Authorization: `Bearer ${cachedDemoToken}` },
          },
          (res) => {
            res.resume()
            resolve(res.statusCode === 200)
          },
        )
        req.on('error', () => resolve(false))
        req.end()
      })
      if (ok) {
        demoTokenVerified = true
        return cachedDemoToken
      }
    } catch {
      // mint a fresh token below
    }
    cachedDemoToken = null
  }

  try {
    const token = await new Promise<string | null>((resolve) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: 4000,
          path: '/api/auth/demo-session',
          method: 'POST',
        },
        (res) => {
          let body = ''
          res.on('data', (chunk) => {
            body += chunk
          })
          res.on('end', () => {
            try {
              const parsed = JSON.parse(body) as { token?: string }
              resolve(parsed.token ?? null)
            } catch {
              resolve(null)
            }
          })
        },
      )
      req.on('error', () => resolve(null))
      req.end()
    })
    if (token) {
      cachedDemoToken = token
      demoTokenVerified = true
      savePersistedDemoSessionToken(token)
    }
    return cachedDemoToken
  } catch {
    return null
  }
}

function resolveInsyncDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'insync-app')
  }
  const candidates = [
    path.resolve(__dirname, '../..', 'insync-app'),
    path.join(app.getAppPath(), 'insync-app'),
    path.join(process.cwd(), 'insync-app'),
  ]
  return candidates.find((p) => fs.existsSync(p)) ?? candidates[0]
}

const INSYNC_HTML_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https: http:",
  "font-src 'self' data: https:",
  "connect-src 'self' ws://127.0.0.1:4001 ws://localhost:4001 http://127.0.0.1:4000 http://localhost:4000 http://127.0.0.1:4001 http://localhost:4001 http://127.0.0.1:4002 http://localhost:4002 https:",
  "frame-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ')

function isAllowedLoopbackHost(hostHeader: string | undefined, expectedPort: number | null): boolean {
  if (typeof hostHeader !== 'string') return false
  const trimmed = hostHeader.trim().toLowerCase()
  const match = /^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(trimmed)
  if (!match) return false
  const port = Number(match[2])
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false
  if (expectedPort !== null) {
    return port === expectedPort
  }
  return true
}

function isAllowedLoopbackOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  expectedPort: number | null,
): boolean {
  if (typeof originHeader !== 'string' || !originHeader) return false
  let parsed: URL
  try {
    parsed = new URL(originHeader)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:') return false
  const hostname = parsed.hostname.toLowerCase()
  if (hostname !== '127.0.0.1' && hostname !== 'localhost') return false
  const originPort = Number(parsed.port)
  if (!Number.isInteger(originPort) || originPort < 1 || originPort > 65535) return false
  if (expectedPort !== null) {
    return originPort === expectedPort
  }
  if (typeof hostHeader === 'string') {
    const hostMatch = /^(?:127\.0\.0\.1|localhost):(\d{1,5})$/i.exec(hostHeader.trim())
    if (hostMatch) return originPort === Number(hostMatch[1])
  }
  return true
}

function resolveFilePath(rootDir: string, urlPath: string): string | null {
  let cleanPath: string
  try {
    cleanPath = decodeURIComponent(urlPath.split('?')[0] || '/')
  } catch {
    return null
  }
  if (cleanPath.includes('\0')) return null

  const normalized = path.posix.normalize(cleanPath)
  const rel = normalized.replace(/^\/+/, '')
  const rootResolved = path.resolve(rootDir)
  const resolved = path.resolve(rootResolved, rel)

  if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) {
    return null
  }

  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    return resolved
  }

  const indexCandidate = path.join(resolved, 'index.html')
  if (fs.existsSync(indexCandidate) && fs.statSync(indexCandidate).isFile()) {
    return indexCandidate
  }

  const htmlCandidate = `${resolved}.html`
  if (fs.existsSync(htmlCandidate) && fs.statSync(htmlCandidate).isFile()) {
    return htmlCandidate
  }

  const fallback404 = path.join(rootResolved, '404.html')
  if (fs.existsSync(fallback404)) return fallback404
  const rootIndex = path.join(rootResolved, 'index.html')
  return fs.existsSync(rootIndex) ? rootIndex : null
}

export function handleInsyncHttpRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
  if (!isAllowedLoopbackHost(req.headers.host, serverPort)) {
    res.writeHead(403, {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(JSON.stringify({ error: 'forbidden_host' }))
    return
  }

  const rootDir = resolveInsyncDir()
  const reqUrl = req.url || '/'
  const urlPath = reqUrl.split('?')[0] || '/'

  if (urlPath === '/_office' || urlPath.startsWith('/_office/')) {
    void handleOfficeAddonRequest(req, res, { webPort: serverPort }).catch((err: unknown) => {
      if (!res.headersSent) {
        res.writeHead(500, {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
        })
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'office_addon_error' }))
      }
    })
    return
  }

  if (urlPath.startsWith('/_graphwisp/')) {
    const method = (req.method || 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
      if (!isAllowedLoopbackOrigin(originHeader, req.headers.host, serverPort)) {
        res.writeHead(403, {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
        })
        res.end(JSON.stringify({ error: 'forbidden_origin' }))
        return
      }
    }
    if (store.get('installedApps')?.['graph-wisp'] === false) {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'graphwisp_addon_disabled' }))
      return
    }
    void handleGraphWispAddonRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'graphwisp_error' }))
      }
    })
    return
  }

  if (urlPath.startsWith('/_wispcheck/')) {
    const method = (req.method || 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
      if (!isAllowedLoopbackOrigin(originHeader, req.headers.host, serverPort)) {
        res.writeHead(403, {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
        })
        res.end(JSON.stringify({ error: 'forbidden_origin' }))
        return
      }
    }
    if (!isWispCheckInstalled() || store.get('wispCheckInsyncAddon') === false) {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'wispcheck_addon_disabled' }))
      return
    }
    void handleWispCheckAddonRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'wispcheck_error' }))
      }
    })
    return
  }

  if (reqUrl.startsWith('/api/')) {
    const proxyReq = http.request(
      {
        hostname: '127.0.0.1',
        port: 4000,
        path: reqUrl,
        method: req.method,
        agent: apiProxyAgent,
        headers: { ...req.headers, host: '127.0.0.1:4000' },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers)
        proxyRes.pipe(res)
      },
    )
    proxyReq.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'local_api_unavailable' }))
      }
    })
    req.pipe(proxyReq)
    return
  }

  const filePath = resolveFilePath(rootDir, reqUrl)
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Not found')
    return
  }
  const ext = path.extname(filePath).toLowerCase()
  const contentType = MIME_TYPES[ext] || 'application/octet-stream'
  const addonEnabled = isWispCheckInstalled() && store.get('wispCheckInsyncAddon') !== false
  const graphWispAddonEnabled = store.get('installedApps')?.['graph-wisp'] !== false

  if (ext === '.html') {
    const html = fs.readFileSync(filePath, 'utf-8')
    const seedScript = cachedDemoToken
      ? `<script>(function(){try{if(localStorage.getItem('insync_demo_session_token')!==${JSON.stringify(cachedDemoToken)}||localStorage.getItem('insync_auth_mode')!=='demo'){localStorage.setItem('insync_auth_mode','demo');localStorage.setItem('insync_demo_session_token',${JSON.stringify(cachedDemoToken)});}}catch(e){}})();</script>`
      : ''
    const addonScript = addonEnabled ? '<script src="/_wispcheck/addon.js" defer></script>' : ''
    const graphWispScript = graphWispAddonEnabled ? '<script src="/_graphwisp/addon.js" defer></script>' : ''
    const officeScript = '<script src="/_office/addon.js" defer></script>'
    const headTags = `${seedScript}${addonScript}${graphWispScript}${officeScript}`
    const injected = html.includes('<head>')
      ? html.replace('<head>', `<head>${headTags}`)
      : `${headTags}${html}`
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Content-Security-Policy': INSYNC_HTML_CSP,
    })
    res.end(injected)
    return
  }

  let cached = staticCache.get(filePath)
  if (!cached) {
    const body = fs.readFileSync(filePath)
    const immutable = reqUrl.startsWith('/_next/static/')
    cached = { body, contentType, immutable }
    staticCache.set(filePath, cached)
  }
  res.writeHead(200, {
    'Content-Type': cached.contentType,
    'Cache-Control': cached.immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(cached.body)
}

async function ensureStaticServer(): Promise<number> {
  if (server && serverPort !== null) return serverPort

  const rootDir = resolveInsyncDir()
  if (!fs.existsSync(rootDir)) {
    throw new Error(`Bundled InSync directory not found at ${rootDir}`)
  }

  server = http.createServer(handleInsyncHttpRequest)

  const preferredPort = Number(process.env.INSYNC_WEB_PORT || 43120)
  await new Promise<void>((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE' && preferredPort !== 0) {
        server!.once('error', reject)
        server!.listen(0, '127.0.0.1', () => {
          const addr = server!.address()
          if (addr && typeof addr !== 'string') serverPort = addr.port
          resolve()
        })
        return
      }
      reject(err)
    }
    server!.once('error', onError)
    server!.listen(preferredPort, '127.0.0.1', () => {
      server!.removeListener('error', onError)
      const addr = server!.address()
      if (addr && typeof addr !== 'string') {
        serverPort = addr.port
      }
      resolve()
    })
  })

  if (serverPort === null) throw new Error('Failed to bind local InSync server port')
  return serverPort
}

export async function ensureInsyncWebServer(): Promise<number> {
  const port = await ensureStaticServer()
  await ensureDemoSessionToken().catch(() => null)
  return port
}

export function isInsyncRunning(): boolean {
  return Boolean(insyncWindow && !insyncWindow.isDestroyed())
}

export function getInsyncStatus(): { running: boolean; mode: InsyncMode } {
  return { running: isInsyncRunning(), mode: currentMode }
}

export async function launchInsyncWindow(
  mode?: InsyncMode,
  onStatusChange?: (status: { running: boolean; mode: InsyncMode }) => void,
): Promise<{ running: boolean; mode: InsyncMode }> {
  if (mode) currentMode = mode

  let targetUrl: string
  if (currentMode === 'live') {
    targetUrl = 'https://app.insyncdocs.com'
  } else {
    const webPort = await ensureStaticServer()
    await startInsyncBackend(webPort)
    await ensureDemoSessionToken()
    targetUrl = `http://127.0.0.1:${webPort}/dashboard/`
  }

  if (insyncWindow && !insyncWindow.isDestroyed()) {
    if (mode) {
      await insyncWindow.loadURL(targetUrl)
    }
    insyncWindow.show()
    insyncWindow.focus()
    const status = getInsyncStatus()
    onStatusChange?.(status)
    return status
  }

  const logoPath = path.join(resolveInsyncDir(), 'logo.svg')
  const icon = fs.existsSync(logoPath)
    ? nativeImage.createFromDataURL(
        `data:image/svg+xml;base64,${fs.readFileSync(logoPath).toString('base64')}`,
      )
    : undefined

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    center: true,
    title: 'InSync — Collaborative Document Space',
    icon,
    backgroundColor: '#09090b',
    webPreferences: {
      partition: 'persist:insync-desktop',
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  })

  insyncWindow = win

  win.webContents.setWindowOpenHandler(({ url }) => {
    // Allow auth popups inside Electron; open external http/https docs/repos in system browser.
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return { action: 'deny' }
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { action: 'deny' }
    }
    const hostname = parsed.hostname.toLowerCase()
    const isAllowedAuthHost =
      parsed.protocol === 'https:' &&
      (hostname === 'auth0.com' ||
        hostname.endsWith('.auth0.com') ||
        hostname === 'insyncdocs.com' ||
        hostname.endsWith('.insyncdocs.com'))
    const isLocalLoopback = parsed.protocol === 'http:' && hostname === '127.0.0.1'
    if (isAllowedAuthHost || isLocalLoopback) {
      return { action: 'allow' }
    }
    void shell.openExternal(parsed.toString())
    return { action: 'deny' }
  })

  win.on('closed', () => {
    if (insyncWindow === win) insyncWindow = null
    onStatusChange?.(getInsyncStatus())
  })

  await win.loadURL(targetUrl)
  const status = getInsyncStatus()
  onStatusChange?.(status)
  return status
}

export function closeInsyncWindow(): { running: boolean; mode: InsyncMode } {
  if (insyncWindow && !insyncWindow.isDestroyed()) {
    insyncWindow.close()
  }
  return getInsyncStatus()
}

export function prewarmInsync(): Promise<void> {
  if (!prewarmPromise) {
    prewarmPromise = (async () => {
      try {
        const webPort = await ensureStaticServer()
        await startInsyncBackend(webPort)
        await ensureDemoSessionToken()
      } catch {
        prewarmPromise = null
      }
    })()
  }
  return prewarmPromise
}

export function stopInsyncServer() {
  if (server) {
    server.close()
    server = null
    serverPort = null
  }
}
