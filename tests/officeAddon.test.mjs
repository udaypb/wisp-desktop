import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')

async function loadOfficeAddonModules() {
  const prebuiltClient = path.join(ROOT_DIR, 'dist-electron', 'electron', 'officeAddonClient.js')
  const prebuiltAddon = path.join(ROOT_DIR, 'dist-electron', 'electron', 'officeAddon.js')

  if (fs.existsSync(prebuiltClient) && fs.existsSync(prebuiltAddon)) {
    const clientMod = await import(pathToFileURL(prebuiltClient).href)
    const addonMod = await import(pathToFileURL(prebuiltAddon).href)
    return { ...clientMod, ...addonMod }
  }

  // Fallback for isolated worktree runs before full `npm run build`
  const tscCandidates = [
    path.join(ROOT_DIR, 'node_modules', '.bin', 'tsc'),
    '/Users/udaypb/Documents/ghost assist/node_modules/.bin/tsc',
  ]
  const tscBin = tscCandidates.find((p) => fs.existsSync(p))
  if (!tscBin) {
    throw new Error('Cannot locate tsc binary or dist-electron build outputs')
  }

  const typesDir = fs.existsSync(path.join(ROOT_DIR, 'node_modules', '@types'))
    ? path.join(ROOT_DIR, 'node_modules', '@types')
    : '/Users/udaypb/Documents/ghost assist/node_modules/@types'

  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'wisp-office-addon-test-'))
  try {
    execFileSync(
      tscBin,
      [
        '--strict',
        '--target',
        'ES2022',
        '--module',
        'NodeNext',
        '--moduleResolution',
        'NodeNext',
        '--esModuleInterop',
        '--skipLibCheck',
        '--typeRoots',
        typesDir,
        '--outDir',
        tmpOut,
        path.join(ROOT_DIR, 'electron', 'officeAddon.ts'),
        path.join(ROOT_DIR, 'electron', 'officeAddonClient.ts'),
      ],
      { stdio: 'pipe' },
    )
  } catch (err) {
    // Expect only TS2307 for ./officeExport/index.js in isolated branch before merge; js files are still emitted.
    const compiledAddon = path.join(tmpOut, 'officeAddon.js')
    const compiledClient = path.join(tmpOut, 'officeAddonClient.js')
    if (!fs.existsSync(compiledAddon) || !fs.existsSync(compiledClient)) {
      throw err
    }
  }

  // Ensure ESM package type in temp dir
  fs.writeFileSync(path.join(tmpOut, 'package.json'), JSON.stringify({ type: 'module' }))
  const clientMod = await import(pathToFileURL(path.join(tmpOut, 'officeAddonClient.js')).href)
  const addonMod = await import(pathToFileURL(path.join(tmpOut, 'officeAddon.js')).href)
  return { ...clientMod, ...addonMod }
}

const { buildOfficeAddonClientScript, createOfficeAddonHandler, handleOfficeAddonRequest } =
  await loadOfficeAddonModules()

function createMockExportModule() {
  return {
    officeExporterRegistry: {
      listFormats() {
        return [
          {
            id: 'docx',
            label: 'Word (.docx)',
            extension: 'docx',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          },
          {
            id: 'pptx',
            label: 'PowerPoint (.pptx)',
            extension: 'pptx',
            mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          },
          {
            id: 'xlsx',
            label: 'Excel (.xlsx)',
            extension: 'xlsx',
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          },
        ]
      },
      async exportDocument(formatId, ir, options) {
        const payload = Buffer.from(`PK_MOCK_${formatId}_${ir.title}_${options?.databaseId || 'all'}`, 'utf8')
        return {
          buffer: payload,
          filename: `Doc.${formatId}`,
          mimeType: `application/mock-${formatId}`,
          contentDisposition: `attachment; filename="Doc.${formatId}"; filename*=UTF-8''Doc.${formatId}`,
        }
      },
    },
    normalizeDocumentIR(raw) {
      const obj = raw && typeof raw === 'object' ? raw : {}
      return {
        title: typeof obj.title === 'string' && obj.title ? obj.title : 'Untitled Document',
        docId: typeof obj.docId === 'string' ? obj.docId : undefined,
        blocks: Array.isArray(obj.blocks) ? obj.blocks : [],
        inlineDatabases: Array.isArray(obj.inlineDatabases) ? obj.inlineDatabases : [],
      }
    },
    renderWordPreviewHtml(ir) {
      return `<!doctype html><html><body><h1>${ir.title}</h1></body></html>`
    },
    buildSlidesPreviewModel(ir, strategy = 'auto') {
      return {
        strategy,
        slides: [
          {
            index: 0,
            title: ir.title,
            kind: 'title',
            bullets: [],
            paragraphs: ['Overview'],
            codeBlocks: [],
            tables: [],
          },
        ],
      }
    },
  }
}

function createMockRes() {
  let statusCode = 0
  let headers = {}
  const chunks = []
  return {
    headersSent: false,
    writeHead(status, hdrs) {
      statusCode = status
      headers = Object.fromEntries(Object.entries(hdrs || {}).map(([k, v]) => [k.toLowerCase(), String(v)]))
      this.headersSent = true
    },
    end(body) {
      if (body !== undefined && body !== null) {
        chunks.push(Buffer.isBuffer(body) ? body : Buffer.from(String(body)))
      }
    },
    get status() {
      return statusCode
    },
    get headers() {
      return headers
    },
    get bodyBuffer() {
      return Buffer.concat(chunks)
    },
    get bodyText() {
      return Buffer.concat(chunks).toString('utf8')
    },
    json() {
      return JSON.parse(this.bodyText)
    },
  }
}

function createMockReq({ method = 'GET', url = '/_office/api/formats', headers = {}, body = null }) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]))
  req.resume = () => {}
  req.pause = () => {}
  queueMicrotask(() => {
    if (body !== null) {
      const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8')
      req.emit('data', buf)
    }
    req.emit('end')
  })
  return req
}

test('buildOfficeAddonClientScript generates valid JS IIFE with strict DOM APIs and closure-only token', () => {
  const weirdToken = `tok'\"\\n</script><img onerror=alert(1)>`
  const script = buildOfficeAddonClientScript(weirdToken)

  // Must parse cleanly as JS without syntax errors
  assert.doesNotThrow(() => new Function(script))

  // Idempotency guard
  assert.match(script, /window\.__wispOfficeAddonMounted/)

  // Security invariants: no innerHTML, no storing office token in localStorage
  assert.equal(script.includes('.innerHTML'), false, 'client script must not use innerHTML')
  assert.equal(script.includes('localStorage.setItem'), false, 'client script must not write to localStorage')

  // Key UI hooks, extraction selectors, and API routes
  for (const needle of [
    'X-Wisp-Office-Token',
    '/_office/api/preview/word',
    '/_office/api/preview/slides',
    '/_office/api/export',
    '.editorTopBar .editorStatus',
    '.shareButton',
    '.documentOptionsTrigger',
    '.documentOptionsPopover',
    '.idbContainer',
    '.idbHeader',
    '.idbTable',
    '.idbPrintTable',
    '.proseMirrorSurface',
    '.cm-theme-wrapper',
    '/markdown',
    'srcdoc',
    'sandbox',
  ]) {
    assert.ok(script.includes(needle), `expected client script to contain ${needle}`)
  }
})

test('officeAddon rejects non-loopback or mismatched Host headers on all /_office/* routes', async () => {
  const handler = createOfficeAddonHandler(async () => createMockExportModule(), 'secret-token')

  for (const badHost of [undefined, '', 'evil.com:43120', '127.0.0.1:9999', '127.0.0.1.evil.com:43120', 'localhost']) {
    const req = createMockReq({
      method: 'GET',
      url: '/_office/addon.js',
      headers: badHost === undefined ? {} : { host: badHost },
    })
    const res = createMockRes()
    await handler(req, res, { webPort: 43120 })
    assert.equal(res.status, 403, `Host=${String(badHost)} should be rejected with 403`)
    assert.equal(res.json().error, 'forbidden_host')
  }

  // Also test default exported handleOfficeAddonRequest directly for Host check
  const req2 = createMockReq({ method: 'GET', url: '/_office/addon.js', headers: { host: 'attacker.local:43120' } })
  const res2 = createMockRes()
  await handleOfficeAddonRequest(req2, res2, { webPort: 43120 })
  assert.equal(res2.status, 403)
})

test('GET /_office/addon.js enforces Sec-Fetch-Site, sets security headers, and embeds token in IIFE', async () => {
  const token = 'per-process-random-token-abc'
  const handler = createOfficeAddonHandler(async () => createMockExportModule(), token)

  // Cross-site fetch blocked
  const crossReq = createMockReq({
    method: 'GET',
    url: '/_office/addon.js',
    headers: { host: '127.0.0.1:43120', 'sec-fetch-site': 'cross-site' },
  })
  const crossRes = createMockRes()
  await handler(crossReq, crossRes, { webPort: 43120 })
  assert.equal(crossRes.status, 403)
  assert.equal(crossRes.json().error, 'forbidden_fetch_site')

  // Same-origin fetch succeeds with hardened headers
  const okReq = createMockReq({
    method: 'GET',
    url: '/_office/addon.js',
    headers: { host: 'localhost:43120', 'sec-fetch-site': 'same-origin' },
  })
  const okRes = createMockRes()
  await handler(okReq, okRes, { webPort: 43120 })
  assert.equal(okRes.status, 200)
  assert.equal(okRes.headers['content-type'], 'application/javascript; charset=utf-8')
  assert.equal(okRes.headers['cross-origin-resource-policy'], 'same-origin')
  assert.equal(okRes.headers['cache-control'], 'no-store')
  assert.equal(okRes.headers['x-content-type-options'], 'nosniff')
  assert.ok(okRes.bodyText.includes(token))
  assert.doesNotThrow(() => new Function(okRes.bodyText))
})

test('/_office/api/* enforces Origin/Referer and constant-time X-Wisp-Office-Token', async () => {
  const token = 'a'.repeat(64)
  const handler = createOfficeAddonHandler(async () => createMockExportModule(), token)

  // 1. POST missing Origin -> 403
  {
    const req = createMockReq({
      method: 'POST',
      url: '/_office/api/preview/word',
      headers: { host: '127.0.0.1:43120', 'x-wisp-office-token': token },
      body: '{}',
    })
    const res = createMockRes()
    await handler(req, res, { webPort: 43120 })
    assert.equal(res.status, 403)
    assert.equal(res.json().error, 'forbidden_origin')
  }

  // 2. POST cross-origin -> 403
  {
    const req = createMockReq({
      method: 'POST',
      url: '/_office/api/preview/word',
      headers: {
        host: '127.0.0.1:43120',
        origin: 'http://127.0.0.1:43120.evil.com',
        'x-wisp-office-token': token,
      },
      body: '{}',
    })
    const res = createMockRes()
    await handler(req, res, { webPort: 43120 })
    assert.equal(res.status, 403)
  }

  // 3. GET missing Origin with valid Referer -> allowed when token matches
  {
    const req = createMockReq({
      method: 'GET',
      url: '/_office/api/formats',
      headers: {
        host: 'localhost:43120',
        referer: 'http://localhost:43120/document?id=doc-1',
        'x-wisp-office-token': token,
      },
    })
    const res = createMockRes()
    await handler(req, res, { webPort: 43120 })
    assert.equal(res.status, 200)
    assert.equal(res.json().formats.length, 3)
  }

  // 4. GET missing both Origin and Referer -> 403
  {
    const req = createMockReq({
      method: 'GET',
      url: '/_office/api/formats',
      headers: { host: '127.0.0.1:43120', 'x-wisp-office-token': token },
    })
    const res = createMockRes()
    await handler(req, res, { webPort: 43120 })
    assert.equal(res.status, 403)
  }

  // 5. Missing, wrong-length, or same-length wrong token -> 401
  for (const badToken of [undefined, 'short', 'b'.repeat(64)]) {
    const headers = {
      host: '127.0.0.1:43120',
      origin: 'http://127.0.0.1:43120',
    }
    if (badToken !== undefined) headers['x-wisp-office-token'] = badToken
    const req = createMockReq({
      method: 'POST',
      url: '/_office/api/preview/word',
      headers,
      body: '{}',
    })
    const res = createMockRes()
    await handler(req, res, { webPort: 43120 })
    assert.equal(res.status, 401)
    assert.equal(res.json().error, 'unauthorized')
  }
})

test('/_office/api/* enforces 10 MB body limit (413) and JSON validation (400)', async () => {
  const token = 'test-token-413-400'
  const handler = createOfficeAddonHandler(async () => createMockExportModule(), token)
  const baseHeaders = {
    host: '127.0.0.1:43120',
    origin: 'http://127.0.0.1:43120',
    'x-wisp-office-token': token,
  }

  // Declared Content-Length > 10 MB -> 413
  {
    const req = createMockReq({
      method: 'POST',
      url: '/_office/api/preview/word',
      headers: { ...baseHeaders, 'content-length': String(10 * 1024 * 1024 + 1) },
      body: '{}',
    })
    const res = createMockRes()
    await handler(req, res, { webPort: 43120 })
    assert.equal(res.status, 413)
  }

  // Streaming body > 10 MB without Content-Length -> 413
  {
    const oversized = Buffer.alloc(10 * 1024 * 1024 + 64, 0x61)
    const req = createMockReq({
      method: 'POST',
      url: '/_office/api/preview/word',
      headers: baseHeaders,
      body: oversized,
    })
    const res = createMockRes()
    await handler(req, res, { webPort: 43120 })
    assert.equal(res.status, 413)
  }

  // Invalid Content-Length -> 400
  {
    const req = createMockReq({
      method: 'POST',
      url: '/_office/api/preview/word',
      headers: { ...baseHeaders, 'content-length': '-5' },
      body: '{}',
    })
    const res = createMockRes()
    await handler(req, res, { webPort: 43120 })
    assert.equal(res.status, 400)
  }

  // Malformed JSON -> 400
  {
    const req = createMockReq({
      method: 'POST',
      url: '/_office/api/preview/word',
      headers: baseHeaders,
      body: '{bad json',
    })
    const res = createMockRes()
    await handler(req, res, { webPort: 43120 })
    assert.equal(res.status, 400)
  }
})

test('/_office/api/preview/* and /_office/api/export return expected payloads over real HTTP', async () => {
  const token = 'live-http-token-xyz'
  const handler = createOfficeAddonHandler(async () => createMockExportModule(), token)

  let serverPort = 0
  const srv = http.createServer((req, res) => {
    void handler(req, res, { webPort: serverPort })
  })

  await new Promise((resolve) => {
    srv.listen(0, '127.0.0.1', () => {
      serverPort = srv.address().port
      resolve()
    })
  })

  try {
    const base = `http://127.0.0.1:${serverPort}`
    const sampleDoc = {
      title: 'Q3 Roadmap',
      blocks: [
        { type: 'heading', level: 1, runs: [{ text: 'Goals' }] },
        { type: 'paragraph', runs: [{ text: 'Ship Office preview and export cleanly.' }] },
      ],
      inlineDatabases: [{ id: 'db-1', title: 'Tasks', columns: [{ id: 'c1', name: 'Task', type: 'title' }], rows: [] }],
    }

    // Word preview
    const wordRes = await fetch(`${base}/_office/api/preview/word`, {
      method: 'POST',
      headers: {
        Origin: base,
        'Content-Type': 'application/json',
        'X-Wisp-Office-Token': token,
      },
      body: JSON.stringify({ document: sampleDoc }),
    })
    assert.equal(wordRes.status, 200)
    const wordJson = await wordRes.json()
    assert.equal(wordJson.title, 'Q3 Roadmap')
    assert.ok(wordJson.wordCount >= 7)
    assert.ok(wordJson.pageEstimate >= 1)
    assert.equal(wordJson.databaseCount, 1)
    assert.match(wordJson.html, /Q3 Roadmap/)

    // Slides preview
    const slidesRes = await fetch(`${base}/_office/api/preview/slides`, {
      method: 'POST',
      headers: {
        Origin: base,
        'Content-Type': 'application/json',
        'X-Wisp-Office-Token': token,
      },
      body: JSON.stringify({ document: sampleDoc, strategy: 'headings' }),
    })
    assert.equal(slidesRes.status, 200)
    const slidesJson = await slidesRes.json()
    assert.equal(slidesJson.strategy, 'headings')
    assert.equal(slidesJson.slides.length, 1)

    // Binary export
    const exportRes = await fetch(`${base}/_office/api/export`, {
      method: 'POST',
      headers: {
        Origin: base,
        'Content-Type': 'application/json',
        'X-Wisp-Office-Token': token,
      },
      body: JSON.stringify({ format: 'xlsx', document: sampleDoc, options: { databaseId: 'db-1' } }),
    })
    assert.equal(exportRes.status, 200)
    assert.equal(exportRes.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(exportRes.headers.get('cache-control'), 'no-store')
    assert.match(exportRes.headers.get('content-disposition') || '', /Doc\.xlsx/)
    const bytes = Buffer.from(await exportRes.arrayBuffer()).toString('utf8')
    assert.equal(bytes, 'PK_MOCK_xlsx_Q3 Roadmap_db-1')

    // Unsupported format -> 400
    const badFmtRes = await fetch(`${base}/_office/api/export`, {
      method: 'POST',
      headers: {
        Origin: base,
        'Content-Type': 'application/json',
        'X-Wisp-Office-Token': token,
      },
      body: JSON.stringify({ format: 'exe', document: sampleDoc }),
    })
    assert.equal(badFmtRes.status, 400)
  } finally {
    await new Promise((resolve) => srv.close(resolve))
  }
})

test('client IIFE mounts Quick Actions, extracts ProseMirror + inline DB IR, and opens sandboxed Word preview', async () => {
  class MiniNode {
    constructor(nodeType, tagName = '') {
      this.nodeType = nodeType
      this.tagName = tagName
      this.childNodes = []
      this.parentNode = null
      this.attributes = {}
      this.style = {}
      this.listeners = {}
      this.className = ''
      this.id = ''
      this.value = ''
      this.nodeValue = ''
      this.srcdoc = ''
    }
    get parentElement() { return this.parentNode }
    get children() { return this.childNodes.filter((n) => n.nodeType === 1) }
    get classList() {
      const self = this
      return {
        contains(c) { return self.className.split(/\s+/).includes(c) },
        add(c) { if (!this.contains(c)) self.className = `${self.className} ${c}`.trim() },
      }
    }
    get textContent() {
      if (this.nodeType === 3) return this.nodeValue
      return this.childNodes.map((c) => c.textContent).join('')
    }
    set textContent(v) {
      if (this.nodeType === 3) { this.nodeValue = String(v); return }
      this.childNodes = []
      if (v !== '' && v !== null && v !== undefined) {
        this.appendChild(new MiniText(String(v)))
      }
    }
    setAttribute(k, v) {
      this.attributes[k] = String(v)
      if (k === 'id') this.id = String(v)
      if (k === 'class') this.className = String(v)
    }
    getAttribute(k) {
      if (k === 'id' && this.id) return this.id
      if (k === 'class' && this.className) return this.className
      return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null
    }
    hasAttribute(k) { return this.getAttribute(k) !== null }
    appendChild(child) {
      child.parentNode = this
      this.childNodes.push(child)
      return child
    }
    insertBefore(child, ref) {
      child.parentNode = this
      const idx = ref ? this.childNodes.indexOf(ref) : -1
      if (idx === -1) this.childNodes.push(child)
      else this.childNodes.splice(idx, 0, child)
      return child
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child)
      if (idx !== -1) this.childNodes.splice(idx, 1)
      child.parentNode = null
      return child
    }
    contains(target) {
      if (target === this) return true
      return this.childNodes.some((c) => c.contains && c.contains(target))
    }
    addEventListener(evt, fn) {
      this.listeners[evt] = this.listeners[evt] || []
      this.listeners[evt].push(fn)
    }
    click() {
      for (const fn of this.listeners.click || []) fn({ target: this, currentTarget: this, stopPropagation() {}, preventDefault() {} })
    }
    getBoundingClientRect() { return { top: 10, bottom: 40, left: 100, right: 200 } }
    matchesSimple(sel) {
      for (const branch of sel.split(',').map((s) => s.trim())) {
        const tokens = branch.split(/(?=[.#[:])/)
        let ok = true
        for (const tok of tokens) {
          if (!tok) continue
          if (tok.startsWith('#')) { if (this.id !== tok.slice(1)) { ok = false; break } }
          else if (tok.startsWith('.')) { if (!this.classList.contains(tok.slice(1))) { ok = false; break } }
          else if (tok.startsWith(':not(') && tok.endsWith(')')) {
            if (this.matchesSimple(tok.slice(5, -1))) { ok = false; break }
          } else if (tok.startsWith('[') && tok.endsWith(']')) {
            const inner = tok.slice(1, -1)
            const eq = inner.indexOf('=')
            if (eq !== -1) {
              const k = inner.slice(0, eq)
              const v = inner.slice(eq + 1).replace(/^"|"$/g, '')
              if (this.getAttribute(k) !== v) { ok = false; break }
            } else if (!this.hasAttribute(inner)) { ok = false; break }
          } else if (this.tagName.toLowerCase() !== tok.toLowerCase()) { ok = false; break }
        }
        if (ok) return true
      }
      return false
    }
    querySelectorAll(selector) {
      const branches = selector.split(',').map((s) => s.trim()).filter(Boolean)
      const allDescendants = []
      const collect = (node) => {
        for (const ch of node.children) {
          allDescendants.push(ch)
          collect(ch)
        }
      }
      collect(this)

      const matchChain = (node, parts) => {
        if (!node.matchesSimple(parts[parts.length - 1])) return false
        let cur = node
        for (let i = parts.length - 2; i >= 0; i--) {
          const part = parts[i]
          if (part === '>') {
            i--
            if (!cur.parentNode || !cur.parentNode.matchesSimple(parts[i])) return false
            cur = cur.parentNode
          } else {
            let p = cur.parentNode
            let found = false
            while (p && p !== this.parentNode) {
              if (p.matchesSimple(part)) { found = true; cur = p; break }
              p = p.parentNode
            }
            if (!found) return false
          }
        }
        return true
      }

      const out = []
      for (const node of allDescendants) {
        for (const b of branches) {
          const parts = b.replace(/\s*>\s*/g, ' > ').trim().split(/\s+/)
          if (matchChain(node, parts)) {
            if (!out.includes(node)) out.push(node)
          }
        }
      }
      return out
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null }
  }
  class MiniText extends MiniNode {
    constructor(text) { super(3, ''); this.nodeValue = text }
  }

  const head = new MiniNode(1, 'head')
  const body = new MiniNode(1, 'body')
  const docEl = new MiniNode(1, 'html')
  docEl.setAttribute('data-theme', 'light')
  docEl.appendChild(head)
  docEl.appendChild(body)

  // Build simulated InSync Document DOM
  const topBar = new MiniNode(1, 'header'); topBar.className = 'editorTopBar'
  const editorStatus = new MiniNode(1, 'div'); editorStatus.className = 'editorStatus'
  const shareBtn = new MiniNode(1, 'button'); shareBtn.className = 'shareButton'
  editorStatus.appendChild(shareBtn)
  topBar.appendChild(editorStatus)
  body.appendChild(topBar)

  const titleInput = new MiniNode(1, 'input'); titleInput.className = 'docTitleInput'; titleInput.value = 'Design Spec'
  body.appendChild(titleInput)

  const pm = new MiniNode(1, 'div'); pm.className = 'proseMirrorSurface'
  const h1 = new MiniNode(1, 'h1'); h1.textContent = 'Architecture'
  const p = new MiniNode(1, 'p')
  const strong = new MiniNode(1, 'strong'); strong.textContent = 'Bold'
  const link = new MiniNode(1, 'a'); link.setAttribute('href', 'https://example.com'); link.textContent = 'Ref'
  const badLink = new MiniNode(1, 'a'); badLink.setAttribute('href', 'javascript:alert(1)'); badLink.textContent = 'Bad'
  p.appendChild(strong); p.appendChild(new MiniText(' text ')); p.appendChild(link); p.appendChild(badLink)
  const mermaid = new MiniNode(1, 'div'); mermaid.setAttribute('data-type', 'mermaid'); mermaid.setAttribute('data-mermaid-code', 'graph TD; A-->B;')

  const idbWrap = new MiniNode(1, 'div'); idbWrap.setAttribute('data-type', 'inline-database'); idbWrap.setAttribute('data-database-id', 'db-roadmap')
  const idb = new MiniNode(1, 'div'); idb.className = 'idbContainer'
  const idbHeader = new MiniNode(1, 'div'); idbHeader.className = 'idbHeader'
  const idbTitle = new MiniNode(1, 'span'); idbTitle.className = 'idbTitleText'; idbTitle.textContent = 'Milestones'
  const idbActionBar = new MiniNode(1, 'div'); idbActionBar.className = 'idbActionBar'
  idbHeader.appendChild(idbTitle); idbHeader.appendChild(idbActionBar)
  const idbTbl = new MiniNode(1, 'table'); idbTbl.className = 'idbTable'
  const thead = new MiniNode(1, 'thead')
  const htr = new MiniNode(1, 'tr')
  const th1 = new MiniNode(1, 'th'); th1.className = 'idbThCell'
  const th1Name = new MiniNode(1, 'span'); th1Name.className = 'idbThName'; th1Name.textContent = 'Item'
  th1.appendChild(th1Name)
  const th2 = new MiniNode(1, 'th'); th2.className = 'idbThCell'
  const th2Name = new MiniNode(1, 'span'); th2Name.className = 'idbThName'; th2Name.textContent = 'Done'
  th2.appendChild(th2Name)
  htr.appendChild(th1); htr.appendChild(th2); thead.appendChild(htr)
  const tbody = new MiniNode(1, 'tbody')
  const btr = new MiniNode(1, 'tr')
  const td1 = new MiniNode(1, 'td'); td1.className = 'idbTdCell'; td1.textContent = '=cmd|calc'
  const td2 = new MiniNode(1, 'td'); td2.className = 'idbTdCell'
  const cb = new MiniNode(1, 'span'); cb.className = 'idbCheckbox checked'
  td2.appendChild(cb)
  btr.appendChild(td1); btr.appendChild(td2); tbody.appendChild(btr)
  idbTbl.appendChild(thead); idbTbl.appendChild(tbody)
  idb.appendChild(idbHeader); idb.appendChild(idbTbl)
  idbWrap.appendChild(idb)

  pm.appendChild(h1); pm.appendChild(p); pm.appendChild(mermaid); pm.appendChild(idbWrap)
  body.appendChild(pm)

  const fetchCalls = []
  const intervals = []
  const windowObj = {
    location: { href: 'http://127.0.0.1:43120/document?id=doc-123', pathname: '/document', search: '?id=doc-123', origin: 'http://127.0.0.1:43120' },
    innerWidth: 1280,
    addEventListener() {},
  }
  const documentObj = {
    documentElement: docEl,
    head,
    body,
    title: 'InSync',
    createElement(tag) { return new MiniNode(1, tag) },
    createElementNS(_ns, tag) { return new MiniNode(1, tag) },
    createTextNode(t) { return new MiniText(t) },
    getElementById(id) {
      const find = (n) => {
        if (n.id === id) return n
        for (const c of n.children) { const r = find(c); if (r) return r }
        return null
      }
      return find(docEl)
    },
    querySelector(sel) {
      return docEl.querySelector(sel)
    },
    querySelectorAll(sel) { return docEl.querySelectorAll(sel) },
    addEventListener() {},
  }

  const sandbox = {
    window: windowObj,
    document: documentObj,
    Node: MiniNode,
    URL,
    URLSearchParams,
    localStorage: { getItem: () => null },
    setInterval: (fn) => { intervals.push(fn); return 1 },
    clearInterval: () => {},
    setTimeout,
    clearTimeout,
    fetch: async (url, opts) => {
      fetchCalls.push({ url, opts })
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        async json() {
          return { html: '<!doctype html><html><body>Preview OK</body></html>', title: 'Design Spec', wordCount: 4, pageEstimate: 1, databaseCount: 1 }
        },
      }
    },
  }
  sandbox.window.window = sandbox.window

  const script = buildOfficeAddonClientScript('vm-secret-token')
  vm.runInNewContext(script, sandbox)

  // Topbar group inserted before .shareButton
  const topGroup = documentObj.getElementById('wisp-office-topbar-group')
  assert.ok(topGroup, 'topbar Quick Actions should mount')
  assert.equal(editorStatus.children[0], topGroup, 'Quick Actions should be inserted before .shareButton')

  // Inline DB Export .xlsx button injected into .idbHeader .idbActionBar
  const idbExportBtn = idbActionBar.querySelector('[data-wisp-office-idb-btn="1"]')
  assert.ok(idbExportBtn, 'inline DB Export .xlsx button should be mounted')

  // Clicking Word Preview extracts full IR and loads sandboxed iframe
  const wordBtn = topGroup.querySelector('[data-wisp-office-action="word"]')
  assert.ok(wordBtn)
  wordBtn.click()

  await new Promise((r) => setTimeout(r, 20))
  assert.equal(fetchCalls.length, 1)
  assert.equal(fetchCalls[0].url, '/_office/api/preview/word')
  assert.equal(fetchCalls[0].opts.headers['X-Wisp-Office-Token'], 'vm-secret-token')

  const sentBody = JSON.parse(fetchCalls[0].opts.body)
  assert.equal(sentBody.document.title, 'Design Spec')
  assert.equal(sentBody.document.docId, 'doc-123')
  assert.equal(sentBody.document.inlineDatabases.length, 1)
  assert.equal(sentBody.document.inlineDatabases[0].title, 'Milestones')
  assert.equal(sentBody.document.inlineDatabases[0].rows[0]['col-1'], '=cmd|calc')
  assert.equal(sentBody.document.inlineDatabases[0].rows[0]['col-2'], true)

  // Verify javascript: link was sanitized out during DOM extraction
  const pBlock = sentBody.document.blocks.find((b) => b.type === 'paragraph')
  assert.ok(pBlock)
  assert.equal(pBlock.runs.some((r) => r.link === 'javascript:alert(1)'), false)
  assert.equal(pBlock.runs.some((r) => r.link === 'https://example.com/'), true)

  // Verify modal rendered sandboxed iframe with srcdoc
  const modalRoot = documentObj.getElementById('wisp-office-modal-root')
  assert.ok(modalRoot)
  const iframe = modalRoot.querySelector('iframe')
  assert.ok(iframe)
  assert.equal(iframe.getAttribute('sandbox'), '')
  assert.match(iframe.srcdoc, /Preview OK/)
})

