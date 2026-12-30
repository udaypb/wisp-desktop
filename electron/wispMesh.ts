import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

export type AppRunStatus = 'running' | 'stopped' | 'starting' | 'error'

export type WispLocalTool = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  handler: (args: Record<string, unknown>) => Promise<unknown> | unknown
}

export type WispHttpTool = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  path: string
  queryParams?: string[]
}

export type WispDirectApiConfig = {
  baseUrl: string
  headers?: Record<string, string>
  healthPath?: string
}

export type WispMcpUpstreamConfig = {
  url: string
  sseUrl?: string
  headers?: Record<string, string>
  transport?: 'streamable-http' | 'sse'
}

export type WispHostedAppConfig = {
  id: string
  name: string
  version?: string
  description?: string
  status?: AppRunStatus
  directApi?: WispDirectApiConfig
  mcp?: WispMcpUpstreamConfig
  localTools?: WispLocalTool[]
  httpTools?: WispHttpTool[]
  capabilities?: string[]
}

export type WispMeshToolDescriptor = {
  name: string
  originalName: string
  appId: string
  appName: string
  transport: 'local' | 'direct-api' | 'mcp'
  description: string
  inputSchema: Record<string, unknown>
}

export type WispHostedAppSummary = {
  id: string
  name: string
  version: string
  description: string
  status: AppRunStatus
  directApiUrl?: string
  mcpUrl?: string
  sseUrl?: string
  capabilities: string[]
  toolCount: number
  tools: string[]
  lastSyncedAt?: number
  syncError?: string
}

export type WispMeshStatus = {
  running: boolean
  port: number
  baseUrl: string
  mcpUrl: string
  sseUrl: string
  healthUrl: string
  manifestUrl: string
  token: string
  apps: WispHostedAppSummary[]
  toolCount: number
}

export type DirectApiCallRequest = {
  method?: string
  path: string
  query?: Record<string, string | number | boolean>
  headers?: Record<string, string>
  body?: unknown
}

export type DirectApiCallResponse = {
  ok: boolean
  status: number
  headers: Record<string, string>
  data: unknown
}

export type ToolCallExecution = {
  ok: boolean
  appId: string
  tool: string
  transport: 'local' | 'direct-api' | 'mcp'
  durationMs: number
  result?: unknown
  error?: string
}

type UpstreamToolDef = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

type HostedAppRecord = {
  id: string
  name: string
  version: string
  description: string
  status: AppRunStatus
  directApi?: WispDirectApiConfig
  mcp?: WispMcpUpstreamConfig
  localTools: Map<string, WispLocalTool>
  httpTools: Map<string, WispHttpTool>
  upstreamTools: UpstreamToolDef[]
  upstreamSessionId?: string
  capabilities: string[]
  lastSyncedAt?: number
  syncError?: string
}

type MeshSession = {
  id: string
  createdAt: number
  sseRes?: http.ServerResponse
}

type MeshListener = (status: WispMeshStatus) => void

const DEFAULT_MESH_PORT = 4100
const MAX_PORT_TRIES = 12
const PROTOCOL_VERSION = '2025-03-26'

const hostedApps = new Map<string, HostedAppRecord>()
const streamableSessions = new Map<string, MeshSession>()
const sseSessions = new Map<string, MeshSession>()
const statusListeners = new Set<MeshListener>()

let server: http.Server | null = null
let activePort = DEFAULT_MESH_PORT
let meshToken: string | null = null
let statusTimer: NodeJS.Timeout | null = null

function loadOrCreateMeshToken(): string {
  if (meshToken) return meshToken
  try {
    const dir = app.getPath('userData')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'wisp-mesh-secrets.json')
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as { token?: string }
      if (parsed.token && parsed.token.length >= 16) {
        meshToken = parsed.token
        return meshToken
      }
    }
    meshToken = `wisp-mesh-${crypto.randomBytes(16).toString('hex')}`
    fs.writeFileSync(file, JSON.stringify({ token: meshToken }, null, 2), { mode: 0o600 })
    return meshToken
  } catch {
    meshToken = `wisp-mesh-${crypto.randomBytes(16).toString('hex')}`
    return meshToken
  }
}

export function getWispMeshEnv(): Record<string, string> {
  const status = getWispMeshStatus()
  return {
    WISP_MESH_URL: status.baseUrl,
    WISP_MCP_URL: status.mcpUrl,
    WISP_MESH_TOKEN: status.token,
  }
}

export function onWispMeshStatusChanged(listener: MeshListener): () => void {
  statusListeners.add(listener)
  return () => {
    statusListeners.delete(listener)
  }
}

function scheduleStatusEmit() {
  if (statusTimer) return
  statusTimer = setTimeout(() => {
    statusTimer = null
    const snapshot = getWispMeshStatus()
    for (const listener of statusListeners) {
      try {
        listener(snapshot)
      } catch {
        // ignore listener errors
      }
    }
  }, 30)
  statusTimer.unref?.()
}

export function registerHostedApp(config: WispHostedAppConfig): WispHostedAppSummary {
  const existing = hostedApps.get(config.id)
  const localTools = new Map<string, WispLocalTool>()
  for (const t of config.localTools ?? []) {
    localTools.set(t.name, t)
  }
  const httpTools = new Map<string, WispHttpTool>()
  for (const t of config.httpTools ?? []) {
    httpTools.set(t.name, t)
  }

  const mcpChanged =
    existing?.mcp?.url !== config.mcp?.url ||
    existing?.mcp?.headers?.Authorization !== config.mcp?.headers?.Authorization

  const record: HostedAppRecord = {
    id: config.id,
    name: config.name,
    version: config.version ?? existing?.version ?? '1.0.0',
    description: config.description ?? existing?.description ?? '',
    status: config.status ?? existing?.status ?? 'running',
    directApi: config.directApi,
    mcp: config.mcp,
    localTools,
    httpTools,
    upstreamTools: mcpChanged ? [] : (existing?.upstreamTools ?? []),
    upstreamSessionId: mcpChanged ? undefined : existing?.upstreamSessionId,
    capabilities: config.capabilities ?? existing?.capabilities ?? [],
    lastSyncedAt: mcpChanged ? undefined : existing?.lastSyncedAt,
    syncError: undefined,
  }

  hostedApps.set(config.id, record)
  scheduleStatusEmit()
  return summarizeApp(record)
}

export function updateHostedAppStatus(appId: string, status: AppRunStatus, syncError?: string) {
  const record = hostedApps.get(appId)
  if (!record) return
  record.status = status
  if (syncError !== undefined) record.syncError = syncError
  if (status !== 'running') {
    record.upstreamSessionId = undefined
  }
  scheduleStatusEmit()
}

export function unregisterHostedApp(appId: string): boolean {
  const removed = hostedApps.delete(appId)
  if (removed) scheduleStatusEmit()
  return removed
}

function resolveUpstreamToolName(appId: string, rawName: string, claimedNames: Set<string>): string {
  if (!claimedNames.has(rawName)) return rawName
  const prefixed = `${appId}.${rawName}`
  if (!claimedNames.has(prefixed)) return prefixed
  return `${appId}.${rawName}.${claimedNames.size}`
}

function collectAppTools(record: HostedAppRecord, claimedNames: Set<string>): WispMeshToolDescriptor[] {
  const out: WispMeshToolDescriptor[] = []
  for (const tool of record.localTools.values()) {
    const exposedName = resolveUpstreamToolName(record.id, tool.name, claimedNames)
    claimedNames.add(exposedName)
    out.push({
      name: exposedName,
      originalName: tool.name,
      appId: record.id,
      appName: record.name,
      transport: 'local',
      description: tool.description,
      inputSchema: tool.inputSchema,
    })
  }
  for (const tool of record.httpTools.values()) {
    const exposedName = resolveUpstreamToolName(record.id, tool.name, claimedNames)
    claimedNames.add(exposedName)
    out.push({
      name: exposedName,
      originalName: tool.name,
      appId: record.id,
      appName: record.name,
      transport: 'direct-api',
      description: tool.description,
      inputSchema: tool.inputSchema,
    })
  }
  for (const tool of record.upstreamTools) {
    const exposedName = resolveUpstreamToolName(record.id, tool.name, claimedNames)
    claimedNames.add(exposedName)
    out.push({
      name: exposedName,
      originalName: tool.name,
      appId: record.id,
      appName: record.name,
      transport: 'mcp',
      description: tool.description,
      inputSchema: tool.inputSchema,
    })
  }
  return out
}

function getMeshMetaTools(): WispMeshToolDescriptor[] {
  return [
    {
      name: 'wisp.mesh.list_apps',
      originalName: 'wisp.mesh.list_apps',
      appId: 'wisp-mesh',
      appName: 'Wisp Local MCP Hub',
      transport: 'local',
      description: 'List all apps currently hosted in Wisp Desktop, their status, direct API URLs, MCP URLs, and exposed tool names.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'wisp.mesh.list_tools',
      originalName: 'wisp.mesh.list_tools',
      appId: 'wisp-mesh',
      appName: 'Wisp Local MCP Hub',
      transport: 'local',
      description: 'List or search all tools across Wisp-hosted apps, optionally filtered by appId or search query.',
      inputSchema: {
        type: 'object',
        properties: {
          appId: { type: 'string', description: 'Optional hosted app id filter.' },
          query: { type: 'string', description: 'Optional keyword filter on tool name or description.' },
        },
      },
    },
    {
      name: 'wisp.mesh.call_tool',
      originalName: 'wisp.mesh.call_tool',
      appId: 'wisp-mesh',
      appName: 'Wisp Local MCP Hub',
      transport: 'local',
      description: 'Invoke any tool hosted by any Wisp app using its exposed tool name (e.g. insync.documents.list or wisp.status).',
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Exposed tool name to execute.' },
          arguments: { type: 'object', description: 'JSON arguments for the tool.' },
        },
        required: ['tool'],
      },
    },
    {
      name: 'wisp.mesh.call_api',
      originalName: 'wisp.mesh.call_api',
      appId: 'wisp-mesh',
      appName: 'Wisp Local MCP Hub',
      transport: 'local',
      description: 'Make a direct local HTTP API call to any Wisp-hosted app (automatically injects that app local auth headers).',
      inputSchema: {
        type: 'object',
        properties: {
          appId: { type: 'string', description: 'Target hosted app ID (e.g. insync-docs).' },
          method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], description: 'HTTP method (default GET).' },
          path: { type: 'string', description: 'Endpoint path starting with / (e.g. /api/documents).' },
          query: { type: 'object', description: 'Optional query string parameters.' },
          body: { description: 'Optional JSON request body for non-GET requests.' },
        },
        required: ['appId', 'path'],
      },
    },
    {
      name: 'wisp.mesh.sync_apps',
      originalName: 'wisp.mesh.sync_apps',
      appId: 'wisp-mesh',
      appName: 'Wisp Local MCP Hub',
      transport: 'local',
      description: 'Refresh upstream MCP tool discovery across all hosted apps.',
      inputSchema: {
        type: 'object',
        properties: {
          appId: { type: 'string', description: 'Optional specific appId to sync.' },
        },
      },
    },
  ]
}

export function listMeshTools(filter?: { appId?: string; query?: string; includeMeta?: boolean }): WispMeshToolDescriptor[] {
  const claimed = new Set<string>()
  const meta = filter?.includeMeta === false ? [] : getMeshMetaTools()
  for (const m of meta) claimed.add(m.name)

  const appTools: WispMeshToolDescriptor[] = []
  for (const record of hostedApps.values()) {
    const tools = collectAppTools(record, claimed)
    appTools.push(...tools)
  }

  let combined = [...meta, ...appTools]
  if (filter?.appId) {
    combined = combined.filter((t) => t.appId === filter.appId)
  }
  if (filter?.query?.trim()) {
    const q = filter.query.trim().toLowerCase()
    combined = combined.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.appId.toLowerCase().includes(q),
    )
  }
  return combined
}

function summarizeApp(record: HostedAppRecord): WispHostedAppSummary {
  const tools = collectAppTools(record, new Set())
  return {
    id: record.id,
    name: record.name,
    version: record.version,
    description: record.description,
    status: record.status,
    directApiUrl: record.directApi?.baseUrl,
    mcpUrl: record.mcp?.url,
    sseUrl: record.mcp?.sseUrl,
    capabilities: record.capabilities,
    toolCount: tools.length,
    tools: tools.map((t) => t.name),
    lastSyncedAt: record.lastSyncedAt,
    syncError: record.syncError,
  }
}

export function getWispMeshStatus(): WispMeshStatus {
  const token = loadOrCreateMeshToken()
  const baseUrl = `http://127.0.0.1:${activePort}`
  const apps = Array.from(hostedApps.values()).map(summarizeApp)
  const toolCount = listMeshTools().length
  return {
    running: Boolean(server && server.listening),
    port: activePort,
    baseUrl,
    mcpUrl: `${baseUrl}/mcp`,
    sseUrl: `${baseUrl}/mcp/sse`,
    healthUrl: `${baseUrl}/health`,
    manifestUrl: `${baseUrl}/.well-known/mcp.json`,
    token,
    apps,
    toolCount,
  }
}

async function parseMcpHttpResponse(res: Response): Promise<{ json: Record<string, unknown>; sessionId?: string }> {
  const sessionId = res.headers.get('mcp-session-id') ?? undefined
  const contentType = (res.headers.get('content-type') || '').toLowerCase()
  const raw = await res.text()

  if (!raw.trim()) {
    return { json: {}, sessionId }
  }

  if (contentType.includes('text/event-stream') || raw.startsWith('event:') || raw.startsWith('data:')) {
    const blocks = raw.split(/\r?\n\r?\n/)
    let lastPayload: Record<string, unknown> | null = null
    for (const block of blocks) {
      const dataLines = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
      if (dataLines.length === 0) continue
      const joined = dataLines.join('\n')
      try {
        const parsed = JSON.parse(joined) as Record<string, unknown>
        if ('result' in parsed || 'error' in parsed) {
          lastPayload = parsed
        } else if (!lastPayload) {
          lastPayload = parsed
        }
      } catch {
        // ignore non-json SSE comments/events
      }
    }
    if (lastPayload) {
      return { json: lastPayload, sessionId }
    }
    throw new Error(`Unable to parse MCP SSE response: ${raw.slice(0, 200)}`)
  }

  return { json: JSON.parse(raw) as Record<string, unknown>, sessionId }
}

async function sendUpstreamMcpRpc(
  record: HostedAppRecord,
  method: string,
  params: unknown,
  sessionId?: string,
  isNotification = false,
): Promise<{ json: Record<string, unknown>; sessionId?: string; status: number }> {
  if (!record.mcp?.url) {
    throw new Error(`App "${record.id}" does not configure an MCP endpoint.`)
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...(record.mcp.headers ?? {}),
  }
  if (sessionId) {
    headers['mcp-session-id'] = sessionId
  }

  const payload = isNotification
    ? { jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) }
    : { jsonrpc: '2.0', id: crypto.randomUUID(), method, ...(params !== undefined ? { params } : {}) }

  const res = await fetch(record.mcp.url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  })

  if (isNotification) {
    return { json: {}, sessionId: res.headers.get('mcp-session-id') ?? sessionId, status: res.status }
  }

  const parsed = await parseMcpHttpResponse(res)
  return { ...parsed, status: res.status }
}

async function ensureUpstreamSession(record: HostedAppRecord, forceRefresh = false): Promise<string | undefined> {
  if (record.upstreamSessionId && !forceRefresh) return record.upstreamSessionId

  const initRes = await sendUpstreamMcpRpc(record, 'initialize', {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: 'wisp-local-mcp-hub', version: '0.1.0' },
  })

  if (initRes.status >= 400 || initRes.json.error) {
    const errMsg =
      typeof (initRes.json.error as { message?: string } | undefined)?.message === 'string'
        ? (initRes.json.error as { message: string }).message
        : `HTTP ${initRes.status}`
    throw new Error(`Upstream MCP initialize failed for "${record.id}": ${errMsg}`)
  }

  const sid = initRes.sessionId
  record.upstreamSessionId = sid
  await sendUpstreamMcpRpc(record, 'notifications/initialized', undefined, sid, true).catch(() => undefined)
  return sid
}

export async function syncHostedAppMcp(appId: string): Promise<WispHostedAppSummary | null> {
  const record = hostedApps.get(appId)
  if (!record) return null
  if (!record.mcp?.url) return summarizeApp(record)
  if (record.status !== 'running') {
    record.upstreamTools = []
    record.upstreamSessionId = undefined
    return summarizeApp(record)
  }

  try {
    const sid = await ensureUpstreamSession(record, true)
    const listRes = await sendUpstreamMcpRpc(record, 'tools/list', {}, sid)
    if (listRes.status >= 400 || listRes.json.error) {
      const errMsg =
        typeof (listRes.json.error as { message?: string } | undefined)?.message === 'string'
          ? (listRes.json.error as { message: string }).message
          : `HTTP ${listRes.status}`
      throw new Error(errMsg)
    }

    const result = (listRes.json.result ?? {}) as { tools?: UpstreamToolDef[] }
    record.upstreamTools = Array.isArray(result.tools)
      ? result.tools.map((t) => ({
          name: String(t.name),
          description: typeof t.description === 'string' ? t.description : '',
          inputSchema: (t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object', properties: {} }),
        }))
      : []
    record.lastSyncedAt = Date.now()
    record.syncError = undefined
  } catch (error) {
    record.syncError = error instanceof Error ? error.message : String(error)
  }

  scheduleStatusEmit()
  return summarizeApp(record)
}

export async function syncAllHostedApps(targetAppId?: string): Promise<WispMeshStatus> {
  const targets = targetAppId
    ? [hostedApps.get(targetAppId)].filter((a): a is HostedAppRecord => Boolean(a))
    : Array.from(hostedApps.values())

  await Promise.all(
    targets
      .filter((appRecord) => Boolean(appRecord.mcp?.url))
      .map((appRecord) => syncHostedAppMcp(appRecord.id)),
  )
  return getWispMeshStatus()
}

export async function callAppDirectApi(appId: string, request: DirectApiCallRequest): Promise<DirectApiCallResponse> {
  const record = hostedApps.get(appId)
  if (!record) {
    throw new Error(`Hosted app "${appId}" is not registered.`)
  }
  if (!record.directApi?.baseUrl) {
    throw new Error(`Hosted app "${appId}" does not expose a direct API endpoint.`)
  }
  if (record.status !== 'running') {
    throw new Error(`Hosted app "${appId}" is currently ${record.status}.`)
  }

  const reqPath = request.path.startsWith('/') ? request.path : `/${request.path}`
  const targetUrl = new URL(reqPath, record.directApi.baseUrl)
  if (targetUrl.origin !== new URL(record.directApi.baseUrl).origin) {
    throw new Error('Cross-origin direct API path override is not allowed.')
  }

  if (request.query) {
    for (const [k, v] of Object.entries(request.query)) {
      if (v !== undefined && v !== null) {
        targetUrl.searchParams.set(k, String(v))
      }
    }
  }

  const method = (request.method || 'GET').toUpperCase()
  const headers: Record<string, string> = {
    ...(record.directApi.headers ?? {}),
    ...(request.headers ?? {}),
  }

  let body: string | undefined
  if (request.body !== undefined && method !== 'GET' && method !== 'HEAD') {
    if (typeof request.body === 'string') {
      body = request.body
    } else {
      body = JSON.stringify(request.body)
      if (!headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json'
      }
    }
  }

  const res = await fetch(targetUrl.toString(), {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(20000),
  })

  const raw = await res.text()
  let data: unknown = raw
  try {
    data = raw ? JSON.parse(raw) : null
  } catch {
    data = raw
  }

  const responseHeaders: Record<string, string> = {}
  res.headers.forEach((value, key) => {
    responseHeaders[key] = value
  })

  return {
    ok: res.ok,
    status: res.status,
    headers: responseHeaders,
    data,
  }
}

async function executeHttpTool(
  record: HostedAppRecord,
  tool: WispHttpTool,
  args: Record<string, unknown>,
): Promise<unknown> {
  const remaining: Record<string, unknown> = { ...args }
  const resolvedPath = tool.path.replace(/:([A-Za-z0-9_]+)/g, (_m, key: string) => {
    const val = remaining[key]
    delete remaining[key]
    if (val === undefined || val === null) {
      throw new Error(`Missing required path parameter "${key}" for ${tool.name}`)
    }
    return encodeURIComponent(String(val))
  })

  const query: Record<string, string | number | boolean> = {}
  if (tool.method === 'GET' || tool.method === 'DELETE') {
    for (const [k, v] of Object.entries(remaining)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        query[k] = v
      }
    }
  } else if (tool.queryParams) {
    for (const k of tool.queryParams) {
      const v = remaining[k]
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        query[k] = v
        delete remaining[k]
      }
    }
  }

  const response = await callAppDirectApi(record.id, {
    method: tool.method,
    path: resolvedPath,
    query: Object.keys(query).length > 0 ? query : undefined,
    body: tool.method === 'GET' || tool.method === 'DELETE' ? undefined : remaining,
  })

  if (!response.ok) {
    throw new Error(
      `Direct API ${tool.method} ${resolvedPath} failed (${response.status}): ${
        typeof response.data === 'string' ? response.data : JSON.stringify(response.data)
      }`,
    )
  }

  return response.data
}

async function executeUpstreamMcpTool(
  record: HostedAppRecord,
  originalToolName: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  if (record.status !== 'running') {
    throw new Error(`App "${record.id}" is ${record.status}.`)
  }

  const runOnce = async (forceInit: boolean) => {
    const sid = await ensureUpstreamSession(record, forceInit)
    return sendUpstreamMcpRpc(record, 'tools/call', { name: originalToolName, arguments: args }, sid)
  }

  let res = await runOnce(false)
  if (res.status === 404 || res.status === 400) {
    record.upstreamSessionId = undefined
    res = await runOnce(true)
  }

  if (res.json.error) {
    const err = res.json.error as { message?: string; code?: number }
    throw new Error(err.message || `Upstream MCP error ${err.code ?? res.status}`)
  }

  return res.json.result
}

function normalizeMcpResult(raw: unknown): { content: Array<{ type: 'text'; text: string }>; structuredContent?: unknown; isError?: boolean } {
  if (
    raw &&
    typeof raw === 'object' &&
    Array.isArray((raw as { content?: unknown }).content)
  ) {
    return raw as { content: Array<{ type: 'text'; text: string }>; structuredContent?: unknown; isError?: boolean }
  }
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2)
  return {
    content: [{ type: 'text', text }],
    ...(raw && typeof raw === 'object' && !Array.isArray(raw) ? { structuredContent: raw } : {}),
  }
}

export async function callMeshTool(toolName: string, args: Record<string, unknown> = {}): Promise<ToolCallExecution> {
  const startedAt = Date.now()

  try {
    if (toolName === 'wisp.mesh.list_apps') {
      return {
        ok: true,
        appId: 'wisp-mesh',
        tool: toolName,
        transport: 'local',
        durationMs: Date.now() - startedAt,
        result: { apps: getWispMeshStatus().apps },
      }
    }

    if (toolName === 'wisp.mesh.list_tools') {
      const appId = typeof args.appId === 'string' ? args.appId : undefined
      const query = typeof args.query === 'string' ? args.query : undefined
      const tools = listMeshTools({ appId, query }).map((t) => ({
        name: t.name,
        appId: t.appId,
        transport: t.transport,
        description: t.description,
      }))
      return {
        ok: true,
        appId: 'wisp-mesh',
        tool: toolName,
        transport: 'local',
        durationMs: Date.now() - startedAt,
        result: { tools },
      }
    }

    if (toolName === 'wisp.mesh.call_tool') {
      const targetTool = typeof args.tool === 'string' ? args.tool : ''
      if (!targetTool || targetTool === 'wisp.mesh.call_tool') {
        throw new Error('Invalid target tool name.')
      }
      const nestedArgs = (args.arguments && typeof args.arguments === 'object' ? args.arguments : {}) as Record<string, unknown>
      return callMeshTool(targetTool, nestedArgs)
    }

    if (toolName === 'wisp.mesh.call_api') {
      const appId = typeof args.appId === 'string' ? args.appId : ''
      const apiPath = typeof args.path === 'string' ? args.path : ''
      if (!appId || !apiPath) throw new Error('appId and path are required.')
      const apiRes = await callAppDirectApi(appId, {
        method: typeof args.method === 'string' ? args.method : 'GET',
        path: apiPath,
        query: (args.query && typeof args.query === 'object' ? args.query : undefined) as Record<string, string | number | boolean> | undefined,
        body: args.body,
      })
      return {
        ok: apiRes.ok,
        appId,
        tool: toolName,
        transport: 'direct-api',
        durationMs: Date.now() - startedAt,
        result: apiRes,
        ...(apiRes.ok ? {} : { error: `HTTP ${apiRes.status}` }),
      }
    }

    if (toolName === 'wisp.mesh.sync_apps') {
      const appId = typeof args.appId === 'string' ? args.appId : undefined
      const status = await syncAllHostedApps(appId)
      return {
        ok: true,
        appId: 'wisp-mesh',
        tool: toolName,
        transport: 'local',
        durationMs: Date.now() - startedAt,
        result: { apps: status.apps, toolCount: status.toolCount },
      }
    }

    const descriptor = listMeshTools({ includeMeta: false }).find((t) => t.name === toolName)
    if (!descriptor) {
      throw new Error(`Unknown mesh tool: ${toolName}`)
    }

    const record = hostedApps.get(descriptor.appId)
    if (!record) {
      throw new Error(`App "${descriptor.appId}" is no longer registered.`)
    }

    let result: unknown
    if (descriptor.transport === 'local') {
      const localTool = record.localTools.get(descriptor.originalName)
      if (!localTool) throw new Error(`Local tool "${descriptor.originalName}" missing on "${record.id}".`)
      result = await localTool.handler(args)
    } else if (descriptor.transport === 'direct-api') {
      const httpTool = record.httpTools.get(descriptor.originalName)
      if (!httpTool) throw new Error(`HTTP tool "${descriptor.originalName}" missing on "${record.id}".`)
      result = await executeHttpTool(record, httpTool, args)
    } else {
      result = await executeUpstreamMcpTool(record, descriptor.originalName, args)
    }

    return {
      ok: true,
      appId: record.id,
      tool: descriptor.name,
      transport: descriptor.transport,
      durationMs: Date.now() - startedAt,
      result,
    }
  } catch (error) {
    return {
      ok: false,
      appId: 'wisp-mesh',
      tool: toolName,
      transport: 'local',
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

async function handleJsonRpcMessage(body: Record<string, unknown>, session?: MeshSession): Promise<Record<string, unknown> | null> {
  const id = body.id ?? null
  const method = typeof body.method === 'string' ? body.method : ''
  const params = (body.params && typeof body.params === 'object' ? body.params : {}) as Record<string, unknown>

  if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
    return null
  }

  if (method === 'initialize') {
    const requestedVersion = typeof params.protocolVersion === 'string' ? params.protocolVersion : PROTOCOL_VERSION
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: requestedVersion,
        capabilities: {
          tools: { listChanged: true },
          resources: {},
        },
        serverInfo: {
          name: 'wisp-local-mcp-hub',
          version: '0.1.0',
        },
        instructions:
          'Wisp Local MCP Hub federates all locally hosted Wisp Desktop apps. Call tools directly or use wisp.mesh.list_apps / wisp.mesh.call_api to bridge between hosted apps locally.',
        ...(session ? { _meta: { sessionId: session.id } } : {}),
      },
    }
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} }
  }

  if (method === 'tools/list') {
    const tools = listMeshTools().map((t) => ({
      name: t.name,
      description: `[${t.appId} via ${t.transport}] ${t.description}`,
      inputSchema: t.inputSchema,
    }))
    return { jsonrpc: '2.0', id, result: { tools } }
  }

  if (method === 'tools/call') {
    const name = typeof params.name === 'string' ? params.name : ''
    const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>
    if (!name) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: 'Tool name is required.' },
      }
    }
    const exec = await callMeshTool(name, args)
    if (!exec.ok) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ error: exec.error, appId: exec.appId, tool: exec.tool }) }],
          isError: true,
        },
      }
    }
    return {
      jsonrpc: '2.0',
      id,
      result: normalizeMcpResult(exec.result),
    }
  }

  if (method === 'resources/list') {
    const resources = [
      {
        uri: 'wisp://mesh/apps',
        name: 'Wisp Hosted Apps',
        description: 'Live status, direct API URLs, and MCP endpoints for all Wisp-hosted apps.',
        mimeType: 'application/json',
      },
      {
        uri: 'wisp://mesh/tools',
        name: 'Wisp Ensemble Tools',
        description: 'Complete list of tools federated across all Wisp-hosted apps.',
        mimeType: 'application/json',
      },
    ]
    return { jsonrpc: '2.0', id, result: { resources } }
  }

  if (method === 'resources/read') {
    const uri = typeof params.uri === 'string' ? params.uri : ''
    if (uri === 'wisp://mesh/apps') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(getWispMeshStatus().apps, null, 2) }],
        },
      }
    }
    if (uri === 'wisp://mesh/tools') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(listMeshTools(), null, 2) }],
        },
      }
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32602, message: `Unknown resource URI: ${uri}` },
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  }
}

function sameSecret(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

function isAuthorized(req: http.IncomingMessage): boolean {
  const expected = loadOrCreateMeshToken()
  const auth = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : ''
  if (auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim()
    if (sameSecret(token, expected)) return true
  }
  const alt = typeof req.headers['x-wisp-mesh-token'] === 'string' ? req.headers['x-wisp-mesh-token'].trim() : ''
  if (alt && sameSecret(alt, expected)) return true
  return false
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > 4 * 1024 * 1024) {
      throw new Error('Request payload too large')
    }
    chunks.push(buf)
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim()
  if (!raw) return {}
  return JSON.parse(raw)
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown, extraHeaders?: Record<string, string>) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Wisp-Mesh-Token, mcp-session-id',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Cache-Control': 'no-store',
    ...(extraHeaders ?? {}),
  })
  res.end(JSON.stringify(payload))
}

let orchestrateCallback: ((goal: string, opts?: Record<string, unknown>) => Promise<unknown>) | null = null

export function setOrchestratorHandler(handler: (goal: string, opts?: Record<string, unknown>) => Promise<unknown>) {
  orchestrateCallback = handler
}

export async function handleMeshHttpRequest(req: http.IncomingMessage, res: http.ServerResponse) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Wisp-Mesh-Token, mcp-session-id',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    })
    res.end()
    return
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || `127.0.0.1:${activePort}`}`)
  const pathname = url.pathname

  if (req.method === 'GET' && pathname === '/health') {
    const status = getWispMeshStatus()
    sendJson(res, 200, {
      ok: true,
      service: 'wisp-local-mcp-hub',
      name: 'Wisp Local MCP Hub',
      transports: ['streamable-http', 'legacy-sse', 'direct-api'],
      mcpUrl: status.mcpUrl,
      sseUrl: status.sseUrl,
      manifestUrl: status.manifestUrl,
      appsCount: status.apps.length,
      toolCount: status.toolCount,
    })
    return
  }

  if (req.method === 'GET' && pathname === '/.well-known/mcp.json') {
    const status = getWispMeshStatus()
    sendJson(res, 200, {
      name: 'Wisp Local MCP Hub',
      service: 'wisp-local-mcp-hub',
      description: 'Unified local MCP hub and app-to-app direct API mesh for all Wisp Desktop hosted apps.',
      transports: [
        { type: 'streamable-http', url: status.mcpUrl },
        { type: 'sse', url: status.sseUrl },
      ],
      auth: {
        type: 'bearer',
        bearerHeader: 'Authorization: Bearer <token>',
      },
      apps: status.apps,
    })
    return
  }

  if (!isAuthorized(req)) {
    sendJson(res, 401, { error: 'unauthorized', message: 'Valid Wisp Mesh Bearer token required.' })
    return
  }

  // Streamable HTTP MCP Endpoint
  if (pathname === '/mcp') {
    if (req.method === 'DELETE') {
      const sid = typeof req.headers['mcp-session-id'] === 'string' ? req.headers['mcp-session-id'] : ''
      if (sid) streamableSessions.delete(sid)
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*' })
      res.end()
      return
    }

    if (req.method === 'GET') {
      const sid = typeof req.headers['mcp-session-id'] === 'string' ? req.headers['mcp-session-id'] : ''
      if (!sid || !streamableSessions.has(sid)) {
        sendJson(res, 400, { error: 'mcp_session_id_required' })
        return
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      })
      res.write(': connected\n\n')
      const session = streamableSessions.get(sid)!
      session.sseRes = res
      req.on('close', () => {
        if (session.sseRes === res) session.sseRes = undefined
      })
      return
    }

    if (req.method === 'POST') {
      const body = (await readJsonBody(req)) as Record<string, unknown> | Array<Record<string, unknown>>
      const messages = Array.isArray(body) ? body : [body]
      const incomingSid = typeof req.headers['mcp-session-id'] === 'string' ? req.headers['mcp-session-id'] : ''
      let session: MeshSession | undefined

      if (incomingSid) {
        session = streamableSessions.get(incomingSid)
        if (!session) {
          sendJson(res, 404, { error: 'mcp_session_not_found' })
          return
        }
      } else {
        const isInit = messages.some((m) => m?.method === 'initialize')
        if (!isInit) {
          sendJson(res, 400, { error: 'mcp_session_id_required' })
          return
        }
        const newId = crypto.randomUUID()
        session = { id: newId, createdAt: Date.now() }
        streamableSessions.set(newId, session)
      }

      const responses: Record<string, unknown>[] = []
      for (const msg of messages) {
        const reply = await handleJsonRpcMessage(msg, session)
        if (reply) responses.push(reply)
      }

      if (responses.length === 0) {
        res.writeHead(202, {
          'mcp-session-id': session.id,
          'Access-Control-Allow-Origin': '*',
        })
        res.end()
        return
      }

      const payload = Array.isArray(body) ? responses : responses[0]
      sendJson(res, 200, payload, { 'mcp-session-id': session.id })
      return
    }
  }

  // Legacy SSE MCP Endpoint
  if (req.method === 'GET' && pathname === '/mcp/sse') {
    const sid = crypto.randomUUID()
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    })
    const session: MeshSession = { id: sid, createdAt: Date.now(), sseRes: res }
    sseSessions.set(sid, session)
    res.write(`event: endpoint\ndata: /mcp/message?sessionId=${encodeURIComponent(sid)}\n\n`)
    req.on('close', () => {
      sseSessions.delete(sid)
    })
    return
  }

  if (req.method === 'POST' && pathname === '/mcp/message') {
    const sid = url.searchParams.get('sessionId') || ''
    const session = sseSessions.get(sid)
    if (!session) {
      sendJson(res, 404, { error: 'mcp_session_not_found' })
      return
    }
    const body = (await readJsonBody(req)) as Record<string, unknown>
    const reply = await handleJsonRpcMessage(body, session)
    if (reply && session.sseRes && !session.sseRes.writableEnded) {
      session.sseRes.write(`event: message\ndata: ${JSON.stringify(reply)}\n\n`)
    }
    res.writeHead(202, { 'Access-Control-Allow-Origin': '*' })
    res.end('Accepted')
    return
  }

  // Direct Local REST API for App-to-App & External Scripts
  if (req.method === 'GET' && pathname === '/api/apps') {
    sendJson(res, 200, { ok: true, ...getWispMeshStatus() })
    return
  }

  if (req.method === 'POST' && pathname === '/api/apps/register') {
    const body = (await readJsonBody(req)) as Partial<WispHostedAppConfig>
    if (!body.id || !body.name) {
      sendJson(res, 400, { ok: false, error: 'id and name are required' })
      return
    }
    const summary = registerHostedApp({
      id: body.id,
      name: body.name,
      version: body.version,
      description: body.description,
      status: body.status ?? 'running',
      directApi: body.directApi,
      mcp: body.mcp,
      httpTools: Array.isArray(body.httpTools) ? body.httpTools : undefined,
      capabilities: Array.isArray(body.capabilities) ? body.capabilities : undefined,
    })
    if (body.mcp?.url) {
      await syncHostedAppMcp(body.id)
    }
    sendJson(res, 200, { ok: true, app: hostedApps.has(body.id) ? summarizeApp(hostedApps.get(body.id)!) : summary })
    return
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/apps/')) {
    const appId = decodeURIComponent(pathname.slice('/api/apps/'.length))
    const removed = unregisterHostedApp(appId)
    sendJson(res, removed ? 200 : 404, { ok: removed, appId })
    return
  }

  if (req.method === 'POST' && pathname === '/api/apps/sync') {
    const body = (await readJsonBody(req)) as { appId?: string }
    const status = await syncAllHostedApps(body.appId)
    sendJson(res, 200, { ok: true, status })
    return
  }

  if (req.method === 'GET' && pathname === '/api/tools') {
    const appId = url.searchParams.get('appId') || undefined
    const query = url.searchParams.get('query') || undefined
    const compact = url.searchParams.get('compact') === 'true'
    const tools = listMeshTools({ appId, query }).map((t) =>
      compact
        ? { name: t.name, appId: t.appId, transport: t.transport, description: t.description }
        : t,
    )
    sendJson(res, 200, { ok: true, count: tools.length, tools })
    return
  }

  if (req.method === 'POST' && pathname === '/api/tools/call') {
    const body = (await readJsonBody(req)) as { tool?: string; arguments?: Record<string, unknown> }
    if (!body.tool) {
      sendJson(res, 400, { ok: false, error: 'tool is required' })
      return
    }
    const exec = await callMeshTool(body.tool, body.arguments ?? {})
    sendJson(res, exec.ok ? 200 : 502, exec)
    return
  }

  if (req.method === 'POST' && pathname.startsWith('/api/tools/')) {
    const toolName = decodeURIComponent(pathname.slice('/api/tools/'.length))
    const args = (await readJsonBody(req)) as Record<string, unknown>
    const exec = await callMeshTool(toolName, args)
    sendJson(res, exec.ok ? 200 : 502, exec)
    return
  }

  // Direct API App-to-App Bridge: /api/bridge/:appId/...
  if (pathname.startsWith('/api/bridge/')) {
    const rest = pathname.slice('/api/bridge/'.length)
    const slashIdx = rest.indexOf('/')
    const appId = decodeURIComponent(slashIdx === -1 ? rest : rest.slice(0, slashIdx))
    const forwardPath = slashIdx === -1 ? '/' : rest.slice(slashIdx)
    const query: Record<string, string> = {}
    url.searchParams.forEach((v, k) => {
      query[k] = v
    })
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readJsonBody(req)
    try {
      const apiRes = await callAppDirectApi(appId, {
        method: req.method,
        path: forwardPath,
        query: Object.keys(query).length > 0 ? query : undefined,
        body,
      })
      sendJson(res, apiRes.status, apiRes.data)
    } catch (error) {
      sendJson(res, 502, { ok: false, error: error instanceof Error ? error.message : String(error) })
    }
    return
  }

  if (req.method === 'POST' && pathname === '/api/orchestrate') {
    if (!orchestrateCallback) {
      sendJson(res, 503, { ok: false, error: 'Thin orchestrator is not configured.' })
      return
    }
    const body = (await readJsonBody(req)) as { goal?: string; maxSteps?: number; model?: string; baseUrl?: string }
    if (!body.goal?.trim()) {
      sendJson(res, 400, { ok: false, error: 'goal is required' })
      return
    }
    const result = await orchestrateCallback(body.goal, body)
    sendJson(res, 200, result)
    return
  }

  sendJson(res, 404, { ok: false, error: 'Not found' })
}

export async function startWispMeshServer(preferredPort = DEFAULT_MESH_PORT): Promise<WispMeshStatus> {
  if (server && server.listening) {
    return getWispMeshStatus()
  }

  loadOrCreateMeshToken()

  const tryListen = (port: number, attempt: number): Promise<WispMeshStatus> =>
    new Promise((resolve, reject) => {
      const s = http.createServer((req, res) => {
        void handleMeshHttpRequest(req, res).catch((error) => {
          if (!res.headersSent) {
            sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
          }
        })
      })

      s.once('error', (err: NodeJS.ErrnoException) => {
        s.close()
        if ((err.code === 'EADDRINUSE' || err.code === 'EACCES') && attempt < MAX_PORT_TRIES) {
          resolve(tryListen(port + 1, attempt + 1))
        } else {
          reject(err)
        }
      })

      s.listen(port, '127.0.0.1', () => {
        server = s
        activePort = port
        const status = getWispMeshStatus()
        scheduleStatusEmit()
        resolve(status)
      })
    })

  return tryListen(preferredPort, 0)
}

export function stopWispMeshServer(): WispMeshStatus {
  for (const session of sseSessions.values()) {
    try {
      session.sseRes?.end()
    } catch {
      // ignore
    }
  }
  sseSessions.clear()
  streamableSessions.clear()

  if (server) {
    server.close()
    server = null
  }
  const status = getWispMeshStatus()
  scheduleStatusEmit()
  return status
}
