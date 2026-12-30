import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  buildDiscoverySummary,
  syncGeneralAgents,
  upsertCodexTomlInsync,
} from '../dist-electron/electron/insyncDiscovery.js'

test('syncGeneralAgents writes discovery manifests and configures installed general agents without clobbering existing config', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'insync-discovery-'))
  try {
    // 1. Existing Claude Code config pointing at old cloud URL + other server preserved
    fs.writeFileSync(
      path.join(home, '.claude.json'),
      JSON.stringify({
        numStartups: 42,
        mcpServers: {
          otherTool: { type: 'http', url: 'https://other.example/mcp' },
          insync: { type: 'http', url: 'https://insyncdocs.com/mcp/' },
        },
      }),
    )

    // 2. Existing Codex config with old dead EC2 URL and unrelated plugins
    fs.mkdirSync(path.join(home, '.codex'), { recursive: true })
    fs.writeFileSync(
      path.join(home, '.codex', 'config.toml'),
      [
        '[features]',
        'fast_mode = true',
        '',
        '[mcp_servers.insync]',
        'enabled = true',
        'url = "http://ec2-44-222-222-163.compute-1.amazonaws.com/mcp/doc/doc-1?cap=edit"',
        'bearer_token_env_var = "NONE"',
        '',
        '[mcp_servers.github]',
        'url = "https://github.example/mcp"',
        '',
      ].join('\n'),
    )

    // 3. Empty 0-byte Antigravity config + Gemini CLI settings
    fs.mkdirSync(path.join(home, '.gemini', 'antigravity'), { recursive: true })
    fs.writeFileSync(path.join(home, '.gemini', 'settings.json'), JSON.stringify({ theme: 'dark' }))
    fs.writeFileSync(path.join(home, '.gemini', 'antigravity', 'mcp_config.json'), '')

    // 4. Cursor NOT installed (should not create .cursor/mcp.json unnecessarily)
    const summary = syncGeneralAgents(
      {
        running: true,
        mcpUrl: 'http://127.0.0.1:4002/mcp',
        sseUrl: 'http://127.0.0.1:4002/mcp/sse',
        apiUrl: 'http://127.0.0.1:4000',
        webUrl: 'http://127.0.0.1:43120',
        token: 'insync-local-secret',
        dataDir: '/tmp/insync-data',
      },
      { homeDir: home },
    )

    // Discovery manifest checks
    const manifest = JSON.parse(fs.readFileSync(path.join(home, '.insync', 'discovery.json'), 'utf8'))
    assert.equal(manifest.running, true)
    assert.equal(manifest.endpoints.mcp, 'http://127.0.0.1:4002/mcp')
    assert.equal(manifest.endpoints.wellKnownProtectedResource, 'http://127.0.0.1:4002/.well-known/oauth-protected-resource')
    assert.equal(manifest.endpoints.web, 'http://127.0.0.1:43120')
    assert.equal(manifest.auth.token, 'insync-local-secret')

    // Claude Code updated cleanly while preserving otherTool & numStartups
    const claude = JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8'))
    assert.equal(claude.numStartups, 42)
    assert.equal(claude.mcpServers.otherTool.url, 'https://other.example/mcp')
    assert.equal(claude.mcpServers.insync.url, 'http://127.0.0.1:4002/mcp')
    assert.equal(claude.mcpServers.insync.headers.Authorization, 'Bearer insync-local-secret')

    // Codex updated cleanly while preserving [features] and [mcp_servers.github]
    const codex = fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8')
    assert.match(codex, /fast_mode = true/)
    assert.match(codex, /\[mcp_servers\.github\]/)
    assert.match(codex, /url = "http:\/\/127\.0\.0\.1:4002\/mcp"/)
    assert.match(codex, /Authorization = "Bearer insync-local-secret"/)
    assert.doesNotMatch(codex, /ec2-44-222-222-163/)

    // Empty Antigravity config & Gemini CLI config populated cleanly
    const ag = JSON.parse(fs.readFileSync(path.join(home, '.gemini', 'antigravity', 'mcp_config.json'), 'utf8'))
    assert.equal(ag.mcpServers.insync.serverUrl, 'http://127.0.0.1:4002/mcp')
    const gemini = JSON.parse(fs.readFileSync(path.join(home, '.gemini', 'settings.json'), 'utf8'))
    assert.equal(gemini.theme, 'dark')
    assert.equal(gemini.mcpServers.insync.httpUrl, 'http://127.0.0.1:4002/mcp')

    // Cursor not touched since uninstalled
    assert.equal(fs.existsSync(path.join(home, '.cursor', 'mcp.json')), false)

    // Summary reflects detected & configured states accurately
    const claudeStatus = summary.agents.find((a) => a.id === 'claude-code')
    const codexStatus = summary.agents.find((a) => a.id === 'codex')
    const cursorStatus = summary.agents.find((a) => a.id === 'cursor')
    assert.equal(claudeStatus?.detected, true)
    assert.equal(claudeStatus?.configured, true)
    assert.equal(codexStatus?.detected, true)
    assert.equal(codexStatus?.configured, true)
    assert.equal(cursorStatus?.detected, false)
    assert.equal(cursorStatus?.configured, false)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('upsertCodexTomlInsync is idempotent across repeated runs', () => {
  const once = upsertCodexTomlInsync('[tui]\nnotifications = false\n', 'http://127.0.0.1:4002/mcp', 'tok-1')
  const twice = upsertCodexTomlInsync(once, 'http://127.0.0.1:4002/mcp', 'tok-2')
  assert.equal((twice.match(/\[mcp_servers\.insync\]/g) ?? []).length, 1)
  assert.match(twice, /Authorization = "Bearer tok-2"/)
  assert.match(twice, /notifications = false/)
})

test('buildDiscoverySummary reports malformed JSON safely without throwing', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'insync-discovery-bad-'))
  try {
    fs.writeFileSync(path.join(home, '.claude.json'), '{not valid json')
    const summary = buildDiscoverySummary({
      mcpUrl: 'http://127.0.0.1:4002/mcp',
      sseUrl: 'http://127.0.0.1:4002/mcp/sse',
    }, home)
    const claude = summary.agents.find((a) => a.id === 'claude-code')
    assert.equal(claude?.detected, true)
    assert.equal(claude?.configured, false)
    assert.ok(claude?.note)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})
