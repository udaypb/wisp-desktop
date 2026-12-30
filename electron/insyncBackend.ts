import { app } from 'electron'
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { store } from './store.js'
import {
  buildDiscoverySummary,
  syncGeneralAgents,
  writeDiscoveryManifests,
  type InsyncDiscoverySummary,
} from './insyncDiscovery.js'
import { getWispMeshEnv, registerHostedApp, syncHostedAppMcp, updateHostedAppStatus } from './wispMesh.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export type ServiceState = {
  running: boolean
  pid?: number
  port: number
  error?: string
}

export type InsyncBackendStatus = {
  running: boolean
  api: ServiceState
  sync: ServiceState
  mcp: ServiceState
  mcpUrl: string
  sseUrl: string
  apiUrl: string
  syncUrl: string
  token: string
  dataDir: string
  metadataFile: string
  snapshotsDir: string
  secretsFile: string
  userName: string
  needsProfileSetup: boolean
  discovery: InsyncDiscoverySummary
  logs: string[]
}

let ensureWebServerPortFn: (() => Promise<number>) | null = null
let activeWebPort: number | undefined

export function setEnsureWebServerPortFn(fn: () => Promise<number>) {
  ensureWebServerPortFn = fn
}

const API_PORT = 4000
const SYNC_PORT = 4001
const MCP_PORT = 4002

let apiProc: ChildProcess | null = null
let syncProc: ChildProcess | null = null
let mcpProc: ChildProcess | null = null
let apiError: string | undefined
let syncError: string | undefined
let mcpError: string | undefined
const logs: string[] = []
let statusListener: ((status: InsyncBackendStatus) => void) | null = null

function pushLog(line: string) {
  const entry = `[${new Date().toLocaleTimeString()}] ${line}`
  logs.push(entry)
  if (logs.length > 80) logs.shift()
}

function resolveRuntimePath(...parts: string[]): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'insync-runtime', ...parts)
  }
  const candidates = [
    path.resolve(__dirname, '../..', 'insync-runtime'),
    path.join(app.getAppPath(), 'insync-runtime'),
    path.join(process.cwd(), 'insync-runtime'),
  ]
  const base = candidates.find((p) => fs.existsSync(p)) ?? candidates[0]
  return path.join(base, ...parts)
}

function getDataDir(): string {
  const configured = store.get('insyncDataDir')?.trim()
  const dir = configured || path.join(app.getPath('userData'), 'insync-data')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

type LocalSecrets = {
  internalServiceToken: string
  mcpPairingToken: string
  demoMcpToken: string
  demoSessionToken?: string
}

function loadOrCreateSecrets(dataDir: string): LocalSecrets {
  const file = path.join(dataDir, 'local-secrets.json')
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<LocalSecrets>
      if (parsed.internalServiceToken && parsed.mcpPairingToken && parsed.demoMcpToken) {
        return parsed as LocalSecrets
      }
    }
  } catch {
    // regenerate if corrupt
  }

  const secrets: LocalSecrets = {
    internalServiceToken: crypto.randomBytes(24).toString('hex'),
    mcpPairingToken: crypto.randomBytes(24).toString('hex'),
    demoMcpToken: `insync-local-${crypto.randomBytes(12).toString('hex')}`,
  }
  fs.writeFileSync(file, JSON.stringify(secrets, null, 2), { mode: 0o600 })
  return secrets
}

export function getPersistedDemoSessionToken(): string | null {
  const secrets = loadOrCreateSecrets(getDataDir())
  return secrets.demoSessionToken || null
}

export function savePersistedDemoSessionToken(token: string) {
  const dataDir = getDataDir()
  const file = path.join(dataDir, 'local-secrets.json')
  const secrets = loadOrCreateSecrets(dataDir)
  secrets.demoSessionToken = token
  fs.writeFileSync(file, JSON.stringify(secrets, null, 2), { mode: 0o600 })
  registerInsyncInMesh(secrets)
}

function registerInsyncInMesh(secrets: LocalSecrets, status?: 'running' | 'stopped' | 'error') {
  const apiRunning = Boolean(apiProc && apiProc.exitCode === null && !apiProc.killed)
  const mcpRunning = Boolean(mcpProc && mcpProc.exitCode === null && !mcpProc.killed)
  const resolvedStatus = status ?? (mcpRunning || apiRunning ? 'running' : 'stopped')

  registerHostedApp({
    id: 'insync-docs',
    name: 'InSync Docs',
    version: '1.0.0',
    description: 'Local collaborative CRDT document workspace, comments, proposals, and knowledge graphs.',
    status: resolvedStatus,
    capabilities: ['documents', 'comments', 'proposals', 'knowledge-graph', 'crdt-sync'],
    directApi: {
      baseUrl: `http://127.0.0.1:${API_PORT}`,
      healthPath: '/health',
      headers: {
        ...(secrets.demoSessionToken ? { Authorization: `Bearer ${secrets.demoSessionToken}` } : {}),
        'X-Internal-Service-Token': secrets.internalServiceToken,
      },
    },
    mcp: {
      url: `http://127.0.0.1:${MCP_PORT}/mcp`,
      sseUrl: `http://127.0.0.1:${MCP_PORT}/mcp/sse`,
      headers: { Authorization: `Bearer ${secrets.demoMcpToken}` },
      transport: 'streamable-http',
    },
  })
}

function findPythonBinary(): string | null {
  const candidates = [
    process.env.INSYNC_PYTHON,
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3',
    '/Users/udaypb/anaconda3/bin/python3',
    'python3',
    '/usr/bin/python3',
  ].filter(Boolean) as string[]

  for (const bin of candidates) {
    try {
      execFileSync(bin, ['-c', 'import jwt'], { stdio: 'ignore' })
      return bin
    } catch {
      // try next candidate
    }
  }

  for (const bin of candidates) {
    try {
      execFileSync(bin, ['--version'], { stdio: 'ignore' })
      return bin
    } catch {
      // try next candidate
    }
  }
  return null
}

function waitForPort(port: number, timeoutMs = 8000): Promise<boolean> {
  const start = Date.now()
  return new Promise((resolve) => {
    const attempt = () => {
      const socket = net.createConnection({ host: '127.0.0.1', port })
      socket.once('connect', () => {
        socket.destroy()
        resolve(true)
      })
      socket.once('error', () => {
        socket.destroy()
        if (Date.now() - start >= timeoutMs) resolve(false)
        else setTimeout(attempt, 150)
      })
    }
    attempt()
  })
}

export function setInsyncBackendStatusListener(listener: (status: InsyncBackendStatus) => void) {
  statusListener = listener
}

function emitStatus() {
  statusListener?.(getInsyncBackendStatus())
}

export function getInsyncBackendStatus(): InsyncBackendStatus {
  const dataDir = getDataDir()
  const secrets = loadOrCreateSecrets(dataDir)
  const metadataFile = path.join(dataDir, 'metadata-store.json')
  const snapshotsDir = path.join(dataDir, 'sync-snapshots')
  const secretsFile = path.join(dataDir, 'local-secrets.json')
  const metadataExists = fs.existsSync(metadataFile)
  const userName = store.get('userName')?.trim() || ''
  const apiRunning = Boolean(apiProc && apiProc.exitCode === null && !apiProc.killed)
  const syncRunning = Boolean(syncProc && syncProc.exitCode === null && !syncProc.killed)
  const mcpRunning = Boolean(mcpProc && mcpProc.exitCode === null && !mcpProc.killed)

  return {
    running: apiRunning && syncRunning && mcpRunning,
    api: { running: apiRunning, pid: apiProc?.pid, port: API_PORT, error: apiError },
    sync: { running: syncRunning, pid: syncProc?.pid, port: SYNC_PORT, error: syncError },
    mcp: { running: mcpRunning, pid: mcpProc?.pid, port: MCP_PORT, error: mcpError },
    mcpUrl: `http://127.0.0.1:${MCP_PORT}/mcp`,
    sseUrl: `http://127.0.0.1:${MCP_PORT}/mcp/sse`,
    apiUrl: `http://127.0.0.1:${API_PORT}`,
    syncUrl: `ws://127.0.0.1:${SYNC_PORT}/ws`,
    token: secrets.demoMcpToken,
    dataDir,
    metadataFile,
    snapshotsDir,
    secretsFile,
    userName,
    needsProfileSetup: !userName && !metadataExists,
    discovery: buildDiscoverySummary({
      mcpUrl: `http://127.0.0.1:${MCP_PORT}/mcp`,
      sseUrl: `http://127.0.0.1:${MCP_PORT}/mcp/sse`,
      webUrl: activeWebPort ? `http://127.0.0.1:${activeWebPort}` : undefined,
    }),
    logs: [...logs],
  }
}

export async function startInsyncBackend(webPort?: number): Promise<InsyncBackendStatus> {
  if (webPort) activeWebPort = webPort
  if (!activeWebPort && ensureWebServerPortFn) {
    try {
      activeWebPort = await ensureWebServerPortFn()
    } catch {
      // ignore if static web dir is unavailable
    }
  }
  const resolvedWebPort = webPort ?? activeWebPort
  const dataDir = getDataDir()
  const secrets = loadOrCreateSecrets(dataDir)
  const snapshotDir = path.join(dataDir, 'sync-snapshots')
  const knowledgeGraphDir = path.join(dataDir, 'knowledge-graphs')
  fs.mkdirSync(snapshotDir, { recursive: true })
  fs.mkdirSync(knowledgeGraphDir, { recursive: true })

  const webUrl = resolvedWebPort ? `http://127.0.0.1:${resolvedWebPort}` : `http://127.0.0.1:${API_PORT}`
  const allowedOrigins = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    ...(resolvedWebPort ? [`http://127.0.0.1:${resolvedWebPort}`, `http://localhost:${resolvedWebPort}`] : []),
  ].join(',')

  const sharedEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ...getWispMeshEnv(),
    NODE_ENV: 'production',
    AUTH_PROVIDER: 'dev',
    INSYNC_ENABLE_DEV_AUTH: 'true',
    INSYNC_ALLOWED_ORIGINS: allowedOrigins,
    INSYNC_METADATA_STORE: 'local',
    INSYNC_METADATA_FILE: path.join(dataDir, 'metadata-store.json'),
    INSYNC_SYNC_SNAPSHOT_DIR: snapshotDir,
    INSYNC_KNOWLEDGE_GRAPH_DIR: knowledgeGraphDir,
    INSYNC_PRESENCE_BACKPLANE: 'memory',
    INSYNC_API_URL: `http://127.0.0.1:${API_PORT}`,
    API_URL: `http://127.0.0.1:${API_PORT}`,
    API_BASE_URL: `http://127.0.0.1:${API_PORT}`,
    BASE_URL: `http://127.0.0.1:${API_PORT}`,
    WEB_URL: webUrl,
    APP_URL: webUrl,
    INSYNC_SYNC_URL: `ws://127.0.0.1:${SYNC_PORT}`,
    SYNC_URL: `http://127.0.0.1:${SYNC_PORT}`,
    INSYNC_MCP_URL: `http://127.0.0.1:${MCP_PORT}`,
    MCP_URL: `http://127.0.0.1:${MCP_PORT}/mcp`,
    MCP_PUBLIC_URL: `http://127.0.0.1:${MCP_PORT}/mcp`,
    OAUTH_METADATA_URL: `http://127.0.0.1:${MCP_PORT}/.well-known/oauth-protected-resource`,
    INTERNAL_SERVICE_TOKEN: secrets.internalServiceToken,
    SYNC_SYSTEM_TOKEN: secrets.internalServiceToken,
    MCP_PAIRING_SERVICE_TOKEN: secrets.mcpPairingToken,
    INSYNC_DEMO_USER_ID: 'local-owner',
    INSYNC_DEMO_USER_EMAIL: 'owner@local.insync',
    INSYNC_DEMO_USER_NAME: store.get('userName')?.trim() || 'Local Owner',
    INSYNC_DEMO_WORKSPACE_ID: 'local-workspace',
    INSYNC_DEMO_MCP_TOKEN: secrets.demoMcpToken,
    INSYNC_DEMO_MCP_SCOPES: 'documents:list,documents:read,documents:comment,documents:propose_edit,documents:write',
    INSYNC_ENABLE_LEGACY_AGENT_AUTH: 'false',
    INSYNC_ENABLE_LEGACY_SYNC_MCP: 'false',
  }

  // 1. Start Python API server (port 4000)
  if (!apiProc || apiProc.exitCode !== null) {
    apiError = undefined
    const apiDir = resolveRuntimePath('api')
    const apiEntry = path.join(apiDir, 'main.py')
    const pythonBin = findPythonBinary()

    if (!fs.existsSync(apiEntry)) {
      apiError = `Missing API entrypoint at ${apiEntry}`
      pushLog(`[api] ${apiError}`)
    } else if (!pythonBin) {
      apiError = 'Python 3 runtime not found'
      pushLog(`[api] ${apiError}`)
    } else {
      apiProc = spawn(pythonBin, [apiEntry], {
        cwd: dataDir,
        env: {
          ...sharedEnv,
          PORT: String(API_PORT),
          PYTHONPATH: apiDir,
          PYTHONUNBUFFERED: '1',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      apiProc.stdout?.on('data', (d) => pushLog(`[api] ${d.toString().trim()}`))
      apiProc.stderr?.on('data', (d) => pushLog(`[api:err] ${d.toString().trim()}`))
      apiProc.on('exit', (code) => {
        pushLog(`[api] exited (${code ?? 'null'})`)
        apiProc = null
        emitStatus()
      })
      const ok = await waitForPort(API_PORT, 8000)
      if (!ok) apiError = 'Timed out waiting for API port 4000'
    }
  }

  // 2. Start Rust Sync server (port 4001)
  if (!syncProc || syncProc.exitCode !== null) {
    syncError = undefined
    const syncBin = resolveRuntimePath('sync', 'insync-sync')
    if (!fs.existsSync(syncBin)) {
      syncError = `Missing sync binary at ${syncBin}`
      pushLog(`[sync] ${syncError}`)
    } else {
      syncProc = spawn(syncBin, [], {
        cwd: dataDir,
        env: {
          ...sharedEnv,
          PORT: String(SYNC_PORT),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      syncProc.stdout?.on('data', (d) => pushLog(`[sync] ${d.toString().trim()}`))
      syncProc.stderr?.on('data', (d) => pushLog(`[sync:err] ${d.toString().trim()}`))
      syncProc.on('exit', (code) => {
        pushLog(`[sync] exited (${code ?? 'null'})`)
        syncProc = null
        emitStatus()
      })
      const ok = await waitForPort(SYNC_PORT, 8000)
      if (!ok) syncError = 'Timed out waiting for Sync port 4001'
    }
  }

  // 3. Start standalone MCP server (port 4002) using Electron's embedded Node runtime
  if (!mcpProc || mcpProc.exitCode !== null) {
    mcpError = undefined
    const mcpEntry = resolveRuntimePath('mcp', 'insync-mcp.cjs')
    if (!fs.existsSync(mcpEntry)) {
      mcpError = `Missing MCP bundle at ${mcpEntry}`
      pushLog(`[mcp] ${mcpError}`)
    } else {
      mcpProc = spawn(process.execPath, [mcpEntry], {
        cwd: dataDir,
        env: {
          ...sharedEnv,
          ELECTRON_RUN_AS_NODE: '1',
          PORT: String(MCP_PORT),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      mcpProc.stdout?.on('data', (d) => pushLog(`[mcp] ${d.toString().trim()}`))
      mcpProc.stderr?.on('data', (d) => pushLog(`[mcp:err] ${d.toString().trim()}`))
      mcpProc.on('exit', (code) => {
        pushLog(`[mcp] exited (${code ?? 'null'})`)
        mcpProc = null
        emitStatus()
      })
      const ok = await waitForPort(MCP_PORT, 8000)
      if (!ok) mcpError = 'Timed out waiting for MCP port 4002'
    }
  }

  syncGeneralAgents({
    running: Boolean(apiProc && syncProc && mcpProc),
    mcpUrl: `http://127.0.0.1:${MCP_PORT}/mcp`,
    sseUrl: `http://127.0.0.1:${MCP_PORT}/mcp/sse`,
    apiUrl: `http://127.0.0.1:${API_PORT}`,
    webUrl: resolvedWebPort ? `http://127.0.0.1:${resolvedWebPort}` : undefined,
    token: secrets.demoMcpToken,
    dataDir,
  })

  const status = getInsyncBackendStatus()
  registerInsyncInMesh(secrets, status.mcp.running || status.api.running ? 'running' : 'error')
  if (status.mcp.running) {
    await syncHostedAppMcp('insync-docs')
  }
  emitStatus()
  return status
}

export function syncInsyncAgentDiscovery(): InsyncBackendStatus {
  const dataDir = getDataDir()
  const secrets = loadOrCreateSecrets(dataDir)
  const current = getInsyncBackendStatus()
  syncGeneralAgents({
    running: current.running,
    mcpUrl: current.mcpUrl,
    sseUrl: current.sseUrl,
    apiUrl: current.apiUrl,
    webUrl: activeWebPort ? `http://127.0.0.1:${activeWebPort}` : undefined,
    token: secrets.demoMcpToken,
    dataDir,
  })
  const updated = getInsyncBackendStatus()
  emitStatus()
  return updated
}

export function stopInsyncBackend(): InsyncBackendStatus {
  for (const proc of [mcpProc, syncProc, apiProc]) {
    if (proc && proc.exitCode === null) {
      try {
        proc.kill('SIGTERM')
      } catch {
        // ignore
      }
    }
  }
  mcpProc = null
  syncProc = null
  apiProc = null
  const dataDir = getDataDir()
  const secrets = loadOrCreateSecrets(dataDir)
  writeDiscoveryManifests({
    running: false,
    mcpUrl: `http://127.0.0.1:${MCP_PORT}/mcp`,
    sseUrl: `http://127.0.0.1:${MCP_PORT}/mcp/sse`,
    apiUrl: `http://127.0.0.1:${API_PORT}`,
    webUrl: activeWebPort ? `http://127.0.0.1:${activeWebPort}` : undefined,
    token: secrets.demoMcpToken,
    dataDir,
  })
  updateHostedAppStatus('insync-docs', 'stopped')
  const status = getInsyncBackendStatus()
  emitStatus()
  return status
}
