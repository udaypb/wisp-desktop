import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export type AgentClientId =
  | 'claude-code'
  | 'codex'
  | 'cursor'
  | 'gemini-cli'
  | 'antigravity'
  | 'windsurf'
  | 'vscode'
  | 'claude-desktop'

export type DiscoveredAgent = {
  id: AgentClientId
  name: string
  configPath: string
  detected: boolean
  configured: boolean
  autoSyncSupported: boolean
  currentUrl?: string
  note?: string
}

export type InsyncDiscoverySummary = {
  manifestPaths: string[]
  mcpUrl: string
  sseUrl: string
  wellKnownUrl: string
  mcpManifestUrl: string
  webUrl?: string
  agents: DiscoveredAgent[]
}

export type DiscoveryParams = {
  running: boolean
  mcpUrl: string
  sseUrl: string
  apiUrl: string
  webUrl?: string
  token: string
  dataDir: string
}

type JsonAgentSpec = {
  id: Exclude<AgentClientId, 'codex' | 'claude-desktop'>
  name: string
  relPath: string
  detectDir: string
  rootKey: 'mcpServers' | 'servers'
  buildEntry: (mcpUrl: string, token: string) => Record<string, unknown>
}

function resolvePlatformConfigPath(homeDir: string, relPath: string): string {
  return path.join(homeDir, ...relPath.split('/'))
}

function getJsonAgentSpecs(): JsonAgentSpec[] {
  const isMac = process.platform === 'darwin'
  const vscodeRel = isMac
    ? 'Library/Application Support/Code/User/mcp.json'
    : process.platform === 'win32'
      ? 'AppData/Roaming/Code/User/mcp.json'
      : '.config/Code/User/mcp.json'
  const vscodeDetect = path.dirname(vscodeRel)

  return [
    {
      id: 'claude-code',
      name: 'Claude Code',
      relPath: '.claude.json',
      detectDir: '.claude',
      rootKey: 'mcpServers',
      buildEntry: (mcpUrl, token) => ({
        type: 'http',
        url: mcpUrl,
        headers: { Authorization: `Bearer ${token}` },
      }),
    },
    {
      id: 'cursor',
      name: 'Cursor',
      relPath: '.cursor/mcp.json',
      detectDir: '.cursor',
      rootKey: 'mcpServers',
      buildEntry: (mcpUrl, token) => ({
        url: mcpUrl,
        headers: { Authorization: `Bearer ${token}` },
      }),
    },
    {
      id: 'gemini-cli',
      name: 'Gemini CLI',
      relPath: '.gemini/settings.json',
      detectDir: '.gemini',
      rootKey: 'mcpServers',
      buildEntry: (mcpUrl, token) => ({
        httpUrl: mcpUrl,
        headers: { Authorization: `Bearer ${token}` },
      }),
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      relPath: '.gemini/antigravity/mcp_config.json',
      detectDir: '.gemini/antigravity',
      rootKey: 'mcpServers',
      buildEntry: (mcpUrl, token) => ({
        serverUrl: mcpUrl,
        headers: { Authorization: `Bearer ${token}` },
      }),
    },
    {
      id: 'windsurf',
      name: 'Windsurf',
      relPath: '.codeium/windsurf/mcp_config.json',
      detectDir: '.codeium/windsurf',
      rootKey: 'mcpServers',
      buildEntry: (mcpUrl, token) => ({
        serverUrl: mcpUrl,
        headers: { Authorization: `Bearer ${token}` },
      }),
    },
    {
      id: 'vscode',
      name: 'VS Code',
      relPath: vscodeRel,
      detectDir: vscodeDetect,
      rootKey: 'servers',
      buildEntry: (mcpUrl, token) => ({
        type: 'http',
        url: mcpUrl,
        headers: { Authorization: `Bearer ${token}` },
      }),
    },
  ]
}

function getCodexConfigPath(homeDir: string): string {
  return path.join(homeDir, '.codex', 'config.toml')
}

function getClaudeDesktopConfigPath(homeDir: string): string {
  if (process.platform === 'darwin') {
    return path.join(homeDir, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
  }
  if (process.platform === 'win32') {
    return path.join(homeDir, 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json')
  }
  return path.join(homeDir, '.config', 'Claude', 'claude_desktop_config.json')
}

function readJsonSafe(filePath: string): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  if (!fs.existsSync(filePath)) return { ok: true, data: {} }
  const raw = fs.readFileSync(filePath, 'utf-8')
  if (!raw.trim()) return { ok: true, data: {} }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Config root is not a JSON object' }
    }
    return { ok: true, data: parsed as Record<string, unknown> }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' }
  }
}

function extractEntryUrl(entry: unknown): string | undefined {
  if (!entry || typeof entry !== 'object') return undefined
  const rec = entry as Record<string, unknown>
  for (const key of ['url', 'httpUrl', 'serverUrl']) {
    if (typeof rec[key] === 'string' && rec[key]) return rec[key] as string
  }
  return undefined
}

function urlsMatch(actual: string | undefined, expectedMcpUrl: string): boolean {
  if (!actual) return false
  return actual.replace(/\/+$/, '') === expectedMcpUrl.replace(/\/+$/, '')
}

function parseCodexInsyncUrl(tomlRaw: string): string | undefined {
  const lines = tomlRaw.split(/\r?\n/)
  let inInsyncSection = false
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('[')) {
      inInsyncSection = trimmed === '[mcp_servers.insync]'
      continue
    }
    if (inInsyncSection) {
      const m = /^url\s*=\s*"([^"]*)"/.exec(trimmed)
      if (m) return m[1]
    }
  }
  return undefined
}

export function upsertCodexTomlInsync(tomlRaw: string, mcpUrl: string, token: string): string {
  const lines = tomlRaw ? tomlRaw.split(/\r?\n/) : []
  const kept: string[] = []
  let skipping = false

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('[')) {
      skipping = trimmed === '[mcp_servers.insync]' || trimmed.startsWith('[mcp_servers.insync.')
    }
    if (!skipping) kept.push(line)
  }

  while (kept.length > 0 && kept[kept.length - 1]?.trim() === '') {
    kept.pop()
  }

  const block = [
    '[mcp_servers.insync]',
    'enabled = true',
    `url = ${JSON.stringify(mcpUrl)}`,
    '',
    '[mcp_servers.insync.http_headers]',
    `Authorization = ${JSON.stringify(`Bearer ${token}`)}`,
  ]

  const prefix = kept.length > 0 ? `${kept.join('\n')}\n\n` : ''
  return `${prefix}${block.join('\n')}\n`
}

/**
 * Write standard machine-readable discovery manifests so any general CLI agent
 * or script on the computer can locate the running InSync Docs server.
 */
export function writeDiscoveryManifests(params: DiscoveryParams, homeDir = os.homedir()): string[] {
  const targets = [
    path.join(homeDir, '.insync', 'discovery.json'),
    path.join(homeDir, '.config', 'insync', 'discovery.json'),
  ]
  const mcpBase = params.mcpUrl.replace(/\/mcp\/?$/, '')
  const manifest = {
    service: 'insync-docs',
    name: 'InSync Docs',
    running: params.running,
    mode: 'local',
    updatedAt: new Date().toISOString(),
    endpoints: {
      mcp: params.mcpUrl,
      sse: params.sseUrl,
      wellKnownProtectedResource: `${mcpBase}/.well-known/oauth-protected-resource`,
      wellKnownAuthorizationServer: `${mcpBase}/.well-known/oauth-authorization-server`,
      mcpManifest: `${mcpBase}/.well-known/mcp.json`,
      api: params.apiUrl,
      ...(params.webUrl ? { web: params.webUrl } : {}),
    },
    auth: {
      oauthSupported: true,
      bearerTokenHeader: `Authorization: Bearer ${params.token}`,
      token: params.token,
      dataDir: params.dataDir,
    },
    cli: {
      claudeCode: `claude mcp add --transport http insync ${params.mcpUrl}`,
      codex: `codex mcp add insync --url ${params.mcpUrl}`,
    },
  }

  const serialized = `${JSON.stringify(manifest, null, 2)}\n`
  const written: string[] = []
  for (const target of targets) {
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 })
      fs.writeFileSync(target, serialized, { mode: 0o600 })
      written.push(target)
    } catch {
      // ignore unwritable optional discovery paths
    }
  }
  return written
}

export function inspectGeneralAgents(mcpUrl: string, homeDir = os.homedir()): DiscoveredAgent[] {
  const agents: DiscoveredAgent[] = []

  for (const spec of getJsonAgentSpecs()) {
    const configPath = resolvePlatformConfigPath(homeDir, spec.relPath)
    const detectPath = resolvePlatformConfigPath(homeDir, spec.detectDir)
    const detected = fs.existsSync(configPath) || fs.existsSync(detectPath)
    let currentUrl: string | undefined
    let note: string | undefined

    if (fs.existsSync(configPath)) {
      const parsed = readJsonSafe(configPath)
      if (!parsed.ok) {
        note = parsed.error
      } else {
        const container = parsed.data[spec.rootKey]
        if (container && typeof container === 'object') {
          currentUrl = extractEntryUrl((container as Record<string, unknown>).insync)
        }
      }
    }

    agents.push({
      id: spec.id,
      name: spec.name,
      configPath,
      detected,
      configured: urlsMatch(currentUrl, mcpUrl),
      autoSyncSupported: true,
      currentUrl,
      note,
    })
  }

  const codexPath = getCodexConfigPath(homeDir)
  const codexDetected = fs.existsSync(codexPath) || fs.existsSync(path.dirname(codexPath))
  const codexUrl = fs.existsSync(codexPath) ? parseCodexInsyncUrl(fs.readFileSync(codexPath, 'utf-8')) : undefined
  agents.push({
    id: 'codex',
    name: 'Codex CLI',
    configPath: codexPath,
    detected: codexDetected,
    configured: urlsMatch(codexUrl, mcpUrl),
    autoSyncSupported: true,
    currentUrl: codexUrl,
  })

  const claudeDesktopPath = getClaudeDesktopConfigPath(homeDir)
  const claudeDesktopDetected =
    fs.existsSync(claudeDesktopPath) || fs.existsSync(path.dirname(claudeDesktopPath))
  agents.push({
    id: 'claude-desktop',
    name: 'Claude Desktop',
    configPath: claudeDesktopPath,
    detected: claudeDesktopDetected,
    configured: false,
    autoSyncSupported: false,
    note: 'Add URL in Claude Desktop → Settings → Connectors',
  })

  return agents
}

export function buildDiscoverySummary(
  params: Pick<DiscoveryParams, 'mcpUrl' | 'sseUrl' | 'webUrl'>,
  homeDir = os.homedir(),
): InsyncDiscoverySummary {
  const mcpBase = params.mcpUrl.replace(/\/mcp\/?$/, '')
  return {
    manifestPaths: [
      path.join(homeDir, '.insync', 'discovery.json'),
      path.join(homeDir, '.config', 'insync', 'discovery.json'),
    ],
    mcpUrl: params.mcpUrl,
    sseUrl: params.sseUrl,
    wellKnownUrl: `${mcpBase}/.well-known/oauth-protected-resource`,
    mcpManifestUrl: `${mcpBase}/.well-known/mcp.json`,
    webUrl: params.webUrl,
    agents: inspectGeneralAgents(params.mcpUrl, homeDir),
  }
}

/**
 * Write discovery manifests and automatically register the running local InSync Docs
 * MCP server with all detected, HTTP-capable AI agents installed on this computer.
 */
export function syncGeneralAgents(
  params: DiscoveryParams,
  options: { homeDir?: string; forceAll?: boolean } = {},
): InsyncDiscoverySummary {
  const homeDir = options.homeDir ?? os.homedir()
  writeDiscoveryManifests(params, homeDir)

  for (const spec of getJsonAgentSpecs()) {
    const configPath = resolvePlatformConfigPath(homeDir, spec.relPath)
    const detectPath = resolvePlatformConfigPath(homeDir, spec.detectDir)
    const detected = fs.existsSync(configPath) || fs.existsSync(detectPath)
    if (!detected && !options.forceAll) continue

    const parsed = readJsonSafe(configPath)
    if (!parsed.ok) continue

    const existingSection =
      parsed.data[spec.rootKey] && typeof parsed.data[spec.rootKey] === 'object' && !Array.isArray(parsed.data[spec.rootKey])
        ? { ...(parsed.data[spec.rootKey] as Record<string, unknown>) }
        : {}

    existingSection.insync = spec.buildEntry(params.mcpUrl, params.token)
    const nextRoot = {
      ...parsed.data,
      [spec.rootKey]: existingSection,
    }

    try {
      fs.mkdirSync(path.dirname(configPath), { recursive: true })
      fs.writeFileSync(configPath, `${JSON.stringify(nextRoot, null, 2)}\n`, { mode: 0o600 })
    } catch {
      // skip if user config is read-only
    }
  }

  const codexPath = getCodexConfigPath(homeDir)
  const codexDetected = fs.existsSync(codexPath) || fs.existsSync(path.dirname(codexPath))
  if (codexDetected || options.forceAll) {
    try {
      fs.mkdirSync(path.dirname(codexPath), { recursive: true })
      const current = fs.existsSync(codexPath) ? fs.readFileSync(codexPath, 'utf-8') : ''
      const updated = upsertCodexTomlInsync(current, params.mcpUrl, params.token)
      fs.writeFileSync(codexPath, updated, { mode: 0o600 })
    } catch {
      // skip if codex config is read-only
    }
  }

  return buildDiscoverySummary(params, homeDir)
}
