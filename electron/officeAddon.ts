import crypto from 'node:crypto'
import type http from 'node:http'
import { buildOfficeAddonClientScript } from './officeAddonClient.js'

const MAX_JSON_BODY_BYTES = 10 * 1024 * 1024 // 10 MB
const OFFICE_ADDON_TOKEN = crypto.randomBytes(32).toString('hex')

export type SlideSplitStrategy = 'auto' | 'headings' | 'dividers'

export interface OfficeExportOptions {
  slideSplit?: SlideSplitStrategy
  databaseId?: string
}

export interface OfficeFormatInfo {
  id: string
  label: string
  extension: string
  mimeType: string
}

export interface OfficeExportResult {
  buffer: Buffer
  filename: string
  mimeType: string
  contentDisposition: string
}

export interface SlidesPreviewSlide {
  index: number
  title: string
  subtitle?: string
  kind: 'title' | 'content' | 'table'
  bullets: string[]
  paragraphs: string[]
  codeBlocks: Array<{ language?: string; code: string }>
  tables: Array<{ headers: string[]; rows: string[][] }>
}

export interface SlidesPreviewModel {
  strategy: string
  slides: SlidesPreviewSlide[]
}

export interface OfficeExportModule {
  officeExporterRegistry: {
    listFormats(): OfficeFormatInfo[]
    exportDocument(formatId: string, ir: unknown, options?: OfficeExportOptions): Promise<OfficeExportResult>
  }
  normalizeDocumentIR(raw: unknown): {
    title: string
    docId?: string
    updatedAt?: string
    blocks: Array<Record<string, unknown>>
    inlineDatabases: Array<Record<string, unknown>>
  }
  renderWordPreviewHtml(ir: unknown): string
  buildSlidesPreviewModel(ir: unknown, strategy?: SlideSplitStrategy): SlidesPreviewModel
}

let cachedOfficeExportModule: OfficeExportModule | null = null

async function loadOfficeExportModule(): Promise<OfficeExportModule> {
  if (!cachedOfficeExportModule) {
    cachedOfficeExportModule = (await import('./officeExport/index.js')) as unknown as OfficeExportModule
  }
  return cachedOfficeExportModule
}

class PayloadTooLargeError extends Error {
  constructor(message = 'Request body exceeds 10 MB limit') {
    super(message)
    this.name = 'PayloadTooLargeError'
  }
}

class InvalidJsonError extends Error {
  constructor(message = 'Invalid JSON request body') {
    super(message)
    this.name = 'InvalidJsonError'
  }
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(body)
}

function validateLoopbackHost(
  hostHeader: string | string[] | undefined,
  expectedPort: number | null,
): number | null {
  if (typeof hostHeader !== 'string') return null
  const trimmed = hostHeader.trim()
  const match = /^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(trimmed)
  if (!match) return null
  const port = Number(match[2])
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  if (expectedPort !== null && expectedPort !== undefined && port !== expectedPort) return null
  return port
}

function isAllowedLoopbackOrigin(origin: string, port: number): boolean {
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`
}

function validateApiOrigin(req: http.IncomingMessage, port: number): boolean {
  const originHeader = req.headers.origin
  if (originHeader !== undefined) {
    if (typeof originHeader !== 'string') return false
    return isAllowedLoopbackOrigin(originHeader.trim(), port)
  }

  // Referer fallback only allowed on GET when Origin is omitted
  if (req.method !== 'GET') return false
  const refererHeader = req.headers.referer
  if (typeof refererHeader !== 'string' || !refererHeader.trim()) return false
  try {
    const parsed = new URL(refererHeader.trim())
    return isAllowedLoopbackOrigin(parsed.origin, port)
  } catch {
    return false
  }
}

function isValidOfficeToken(provided: string | string[] | undefined, expected: string): boolean {
  if (typeof provided !== 'string' || provided.length === 0 || expected.length === 0) return false
  const providedBuf = Buffer.from(provided, 'utf8')
  const expectedBuf = Buffer.from(expected, 'utf8')
  if (providedBuf.length !== expectedBuf.length) return false
  return crypto.timingSafeEqual(providedBuf, expectedBuf)
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const clHeader = req.headers['content-length']
  if (clHeader !== undefined) {
    if (typeof clHeader !== 'string' || !/^\d+$/.test(clHeader.trim())) {
      throw new InvalidJsonError('Invalid Content-Length header')
    }
    const declared = Number(clHeader.trim())
    if (!Number.isSafeInteger(declared) || declared < 0) {
      throw new InvalidJsonError('Invalid Content-Length header')
    }
    if (declared > MAX_JSON_BODY_BYTES) {
      req.resume()
      throw new PayloadTooLargeError()
    }
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let finished = false

    const fail = (err: Error) => {
      if (finished) return
      finished = true
      reject(err)
    }

    req.on('data', (chunk: Buffer) => {
      if (finished) return
      total += chunk.length
      if (total > MAX_JSON_BODY_BYTES) {
        req.pause()
        fail(new PayloadTooLargeError())
        return
      }
      chunks.push(chunk)
    })

    req.on('end', () => {
      if (finished) return
      finished = true
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim()
        if (!raw) {
          resolve({})
          return
        }
        const parsed = JSON.parse(raw) as unknown
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new InvalidJsonError('JSON body must be an object'))
          return
        }
        resolve(parsed as Record<string, unknown>)
      } catch {
        reject(new InvalidJsonError())
      }
    })

    req.on('error', (err) => fail(err))
  })
}

function extractTextFromRuns(runs: unknown): string {
  if (!Array.isArray(runs)) return ''
  return runs
    .map((r) => (r && typeof r === 'object' && typeof (r as { text?: unknown }).text === 'string' ? (r as { text: string }).text : ''))
    .join('')
}

function computeDocumentStats(ir: {
  title: string
  blocks: Array<Record<string, unknown>>
  inlineDatabases: Array<Record<string, unknown>>
}): { wordCount: number; pageEstimate: number; databaseCount: number } {
  const parts: string[] = []
  if (ir.title) parts.push(ir.title)

  for (const blk of ir.blocks || []) {
    if (!blk || typeof blk !== 'object') continue
    if (Array.isArray(blk.runs)) parts.push(extractTextFromRuns(blk.runs))
    if (typeof blk.code === 'string') parts.push(blk.code)
    if (Array.isArray(blk.items)) {
      for (const item of blk.items) {
        if (item && typeof item === 'object') {
          if (Array.isArray((item as { runs?: unknown }).runs)) {
            parts.push(extractTextFromRuns((item as { runs?: unknown }).runs))
          } else if (typeof (item as { text?: unknown }).text === 'string') {
            parts.push((item as { text: string }).text)
          }
        }
      }
    }
    if (Array.isArray(blk.headers)) {
      parts.push(blk.headers.map((h) => String(h ?? '')).join(' '))
    }
    if (Array.isArray(blk.rows)) {
      for (const row of blk.rows) {
        if (Array.isArray(row)) parts.push(row.map((c) => String(c ?? '')).join(' '))
      }
    }
  }

  const combined = parts.join(' ').trim()
  const wordCount = combined ? combined.split(/\s+/).filter(Boolean).length : 0
  const dbCount = Array.isArray(ir.inlineDatabases) ? ir.inlineDatabases.length : 0
  const pageEstimate = Math.max(1, Math.ceil((wordCount + dbCount * 80) / 380))
  return { wordCount, pageEstimate, databaseCount: dbCount }
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim()
}

export function createOfficeAddonHandler(
  getExportModule: () => Promise<OfficeExportModule> = loadOfficeExportModule,
  token: string = OFFICE_ADDON_TOKEN,
) {
  return async function handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    opts: { webPort: number | null },
  ): Promise<void> {
    const rawUrl = req.url || '/'
    const urlPath = rawUrl.split('?')[0] || '/'

    if (urlPath !== '/_office' && !urlPath.startsWith('/_office/')) {
      sendJson(res, 404, { error: 'not_found' })
      return
    }

    // 1. Validate Host header on EVERY /_office/* request (anti-DNS-rebinding)
    const validatedPort = validateLoopbackHost(req.headers.host, opts.webPort)
    if (validatedPort === null) {
      sendJson(res, 403, { error: 'forbidden_host' })
      return
    }

    // 2. Serve hardened client script on GET /_office/addon.js
    if (urlPath === '/_office/addon.js') {
      if (req.method !== 'GET') {
        sendJson(res, 405, { error: 'method_not_allowed' })
        return
      }
      const secFetchSite = req.headers['sec-fetch-site']
      if (secFetchSite !== undefined) {
        if (typeof secFetchSite !== 'string' || secFetchSite.trim() !== 'same-origin') {
          sendJson(res, 403, { error: 'forbidden_fetch_site' })
          return
        }
      }
      const originHeader = req.headers.origin
      if (originHeader !== undefined) {
        if (typeof originHeader !== 'string' || !isAllowedLoopbackOrigin(originHeader.trim(), validatedPort)) {
          sendJson(res, 403, { error: 'forbidden_origin' })
          return
        }
      }

      const script = buildOfficeAddonClientScript(token)
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(script)
      return
    }

    // 3. Enforce Origin/Referer and constant-time X-Wisp-Office-Token on /_office/api/*
    if (urlPath.startsWith('/_office/api/')) {
      if (!validateApiOrigin(req, validatedPort)) {
        sendJson(res, 403, { error: 'forbidden_origin' })
        return
      }

      if (!isValidOfficeToken(req.headers['x-wisp-office-token'], token)) {
        sendJson(res, 401, { error: 'unauthorized' })
        return
      }

      if (urlPath === '/_office/api/formats') {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'method_not_allowed' })
          return
        }
        const mod = await getExportModule()
        sendJson(res, 200, { formats: mod.officeExporterRegistry.listFormats() })
        return
      }

      if (
        urlPath === '/_office/api/preview/word' ||
        urlPath === '/_office/api/preview/slides' ||
        urlPath === '/_office/api/export'
      ) {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method_not_allowed' })
          return
        }

        let body: Record<string, unknown>
        try {
          body = await readJsonBody(req)
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            sendJson(res, 413, { error: 'payload_too_large' })
            return
          }
          sendJson(res, 400, { error: err instanceof Error ? err.message : 'invalid_json' })
          return
        }

        const mod = await getExportModule()
        const rawIr = body.document ?? body.ir ?? body

        if (urlPath === '/_office/api/preview/word') {
          const ir = mod.normalizeDocumentIR(rawIr)
          const html = mod.renderWordPreviewHtml(ir)
          const stats = computeDocumentStats(ir)
          sendJson(res, 200, {
            html,
            title: ir.title,
            wordCount: stats.wordCount,
            pageEstimate: stats.pageEstimate,
            databaseCount: stats.databaseCount,
          })
          return
        }

        if (urlPath === '/_office/api/preview/slides') {
          const strategy: SlideSplitStrategy =
            body.strategy === 'headings' || body.strategy === 'dividers' || body.strategy === 'auto'
              ? body.strategy
              : 'auto'
          const ir = mod.normalizeDocumentIR(rawIr)
          const model = mod.buildSlidesPreviewModel(ir, strategy)
          sendJson(res, 200, {
            strategy: model.strategy,
            slides: model.slides,
          })
          return
        }

        // POST /_office/api/export
        const formatRaw =
          typeof body.format === 'string'
            ? body.format
            : typeof body.formatId === 'string'
              ? body.formatId
              : ''
        const formatId = formatRaw.trim().toLowerCase()
        const supported = new Set(mod.officeExporterRegistry.listFormats().map((f) => f.id.toLowerCase()))
        if (!formatId || !supported.has(formatId)) {
          sendJson(res, 400, { error: 'unsupported_format' })
          return
        }

        const rawOpts =
          body.options && typeof body.options === 'object' && !Array.isArray(body.options)
            ? (body.options as Record<string, unknown>)
            : {}
        const exportOpts: OfficeExportOptions = {}
        if (
          rawOpts.slideSplit === 'auto' ||
          rawOpts.slideSplit === 'headings' ||
          rawOpts.slideSplit === 'dividers'
        ) {
          exportOpts.slideSplit = rawOpts.slideSplit
        }
        if (typeof rawOpts.databaseId === 'string' && rawOpts.databaseId.trim()) {
          exportOpts.databaseId = rawOpts.databaseId.trim()
        }

        const ir = mod.normalizeDocumentIR(rawIr)
        const exported = await mod.officeExporterRegistry.exportDocument(formatId, ir, exportOpts)

        res.writeHead(200, {
          'Content-Type': sanitizeHeaderValue(exported.mimeType),
          'Content-Disposition': sanitizeHeaderValue(exported.contentDisposition),
          'Content-Length': String(exported.buffer.length),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        })
        res.end(exported.buffer)
        return
      }
    }

    sendJson(res, 404, { error: 'not_found' })
  }
}

const defaultHandleOfficeAddonRequest = createOfficeAddonHandler()

export async function handleOfficeAddonRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: { webPort: number | null },
): Promise<void> {
  return defaultHandleOfficeAddonRequest(req, res, opts)
}
