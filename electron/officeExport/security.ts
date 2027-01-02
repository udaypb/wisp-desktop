/**
 * AppSec & OOXML sanitization helpers:
 * - XML 1.0 character filtering and strict entity escaping
 * - HTML escaping (including single quotes)
 * - Strict URL scheme allowlisting (http/https + safe raster data URLs)
 * - Excel CSV/XLSX formula injection neutralization
 * - Safe Content-Disposition & Excel worksheet name sanitization
 */

const ILLEGAL_XML_CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]/g
const DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=\s]+)$/i
const MAX_DATA_IMAGE_LENGTH = 14_000_000 // ~10MB binary ceiling

/**
 * Removes illegal XML 1.0 control characters and unpaired UTF-16 surrogates.
 */
export function stripIllegalXmlChars(input: string): string {
  const cleaned = input.replace(ILLEGAL_XML_CONTROL_RE, '')
  let out = ''
  for (let i = 0; i < cleaned.length; i++) {
    const code = cleaned.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < cleaned.length ? cleaned.charCodeAt(i + 1) : 0
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += cleaned[i] + cleaned[i + 1]
        i++
      }
      // Drop unpaired high surrogate
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // Drop unpaired low surrogate
    } else {
      out += cleaned[i]
    }
  }
  return out
}

/**
 * Strictly escapes XML 1.0 text and attribute values after stripping illegal characters.
 */
export function escapeXml(value: unknown): string {
  const str = stripIllegalXmlChars(value == null ? '' : String(value))
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/**
 * Strictly escapes HTML text and attribute values (including single quotes).
 */
export function escapeHtml(value: unknown): string {
  const str = stripIllegalXmlChars(value == null ? '' : String(value))
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Validates URLs against an explicit allowlist:
 * - http: and https:
 * - data:image/(png|jpeg|jpg|gif|webp);base64,... when allowDataImage is true
 * Rejects javascript:, vbscript:, file:, data:text/html, data:image/svg+xml, etc.
 */
export function sanitizeUrl(
  raw: unknown,
  options: { allowDataImage?: boolean } = {},
): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined

  if (options.allowDataImage && /^data:/i.test(trimmed)) {
    if (trimmed.length > MAX_DATA_IMAGE_LENGTH) return undefined
    const match = DATA_IMAGE_RE.exec(trimmed)
    if (!match) return undefined
    const subtype = match[1].toLowerCase()
    const payload = match[2].replace(/\s+/g, '')
    if (!payload) return undefined
    return `data:image/${subtype};base64,${payload}`
  }

  // Reject any ASCII control characters (prevents java\tscript: / newline bypasses)
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return undefined

  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href
    }
    return undefined
  } catch {
    return undefined
  }
}

/**
 * Normalizes a CSS color (hex or rgb/rgba) into uppercase 6-char hex without '#',
 * or returns undefined if unsafe/unrecognized.
 */
export function sanitizeHexColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined

  const hex6 = /^#?([0-9a-fA-F]{6})$/.exec(trimmed)
  if (hex6) return hex6[1].toUpperCase()

  const hex3 = /^#?([0-9a-fA-F]{3})$/.exec(trimmed)
  if (hex3) {
    const [r, g, b] = hex3[1].split('')
    return `${r}${r}${g}${g}${b}${b}`.toUpperCase()
  }

  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.exec(
    trimmed,
  )
  if (rgb) {
    const clamp = (n: string) => Math.max(0, Math.min(255, Number.parseInt(n, 10)))
    const toHex = (n: number) => n.toString(16).padStart(2, '0').toUpperCase()
    return `${toHex(clamp(rgb[1]))}${toHex(clamp(rgb[2]))}${toHex(clamp(rgb[3]))}`
  }

  return undefined
}

const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/

/**
 * Neutralizes spreadsheet formula injection on string cells.
 * Checks both raw and leading-whitespace-trimmed values against =, +, -, @, \t, \r.
 */
export function neutralizeFormulaText(raw: string): string {
  const cleaned = stripIllegalXmlChars(raw)
  if (!cleaned) return ''
  const trimmedStart = cleaned.replace(/^[ \t\r\n]+/, '')
  if (FORMULA_TRIGGER_RE.test(cleaned) || FORMULA_TRIGGER_RE.test(trimmedStart)) {
    return `'${cleaned}`
  }
  return cleaned
}

/**
 * Neutralizes and RFC-4180 formats a single CSV cell.
 */
export function escapeCsvCell(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }
  if (typeof value === 'boolean') {
    return value ? 'TRUE' : 'FALSE'
  }
  const safe = neutralizeFormulaText(String(value))
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`
  }
  return safe
}

export type ClassifiedExcelCell =
  | { type: 'n'; value: number }
  | { type: 'b'; value: boolean }
  | { type: 's'; value: string }

/**
 * Classifies a cell value strictly for XLSX generation:
 * - Finite JS numbers -> numeric (<c t="n">)
 * - JS booleans -> boolean (<c t="b">)
 * - Everything else -> formula-neutralized string (<c t="s"> / sharedStrings)
 */
export function classifyExcelCell(value: unknown): ClassifiedExcelCell {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { type: 'n', value }
  }
  if (typeof value === 'boolean') {
    return { type: 'b', value }
  }
  if (value == null) {
    return { type: 's', value: '' }
  }
  return { type: 's', value: neutralizeFormulaText(String(value)) }
}

/**
 * Produces a safe base filename without path separators, control chars, or quotes.
 */
export function sanitizeFilename(raw: unknown, fallback = 'document'): string {
  const str = stripIllegalXmlChars(typeof raw === 'string' ? raw : '')
    .replace(/[/\\:*?"<>|;]/g, ' ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s-]+|[.\s-]+$/g, '')

  const clamped = str.slice(0, 120).trim()
  return clamped || fallback
}

/**
 * Builds an RFC 5987 Content-Disposition header value with both ASCII fallback and UTF-8 filename*.
 */
export function buildContentDisposition(baseName: string, extension: string): string {
  const safeBase = sanitizeFilename(baseName, 'document')
  const safeExt =
    extension
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12) || 'bin'

  const asciiBase =
    safeBase
      .replace(/[^\x20-\x7E]/g, '_')
      .replace(/["\\;]/g, '_')
      .trim() || 'document'

  const fullUtf8 = `${safeBase}.${safeExt}`
  const encoded = encodeURIComponent(fullUtf8).replace(
    /['()*!]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  )

  return `attachment; filename="${asciiBase}.${safeExt}"; filename*=UTF-8''${encoded}`
}

/**
 * Sanitizes an Excel worksheet name (<=31 chars, forbidden chars removed, case-insensitively deduplicated).
 */
export function sanitizeSheetName(
  raw: unknown,
  usedNamesLower?: Set<string>,
  fallback = 'Sheet',
): string {
  let base = stripIllegalXmlChars(typeof raw === 'string' ? raw : '')
    .replace(/[\\/?*\[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^'+|'+$/g, '')

  if (!base) base = fallback
  base = base.slice(0, 31).trim().replace(/^'+|'+$/g, '') || fallback

  if (!usedNamesLower) return base

  let candidate = base
  let counter = 2
  while (usedNamesLower.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`
    const maxBase = Math.max(1, 31 - suffix.length)
    candidate = `${base.slice(0, maxBase).trimEnd()}${suffix}`
    counter++
  }
  usedNamesLower.add(candidate.toLowerCase())
  return candidate
}
