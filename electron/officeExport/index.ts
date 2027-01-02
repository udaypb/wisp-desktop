import { docxExporter } from './docxExporter.js'
import { buildSlidesPreviewModel, pptxExporter } from './pptxExporter.js'
import {
  sanitizeHexColor,
  sanitizeUrl,
  stripIllegalXmlChars,
} from './security.js'
import {
  DocumentBlock,
  ExportOptions,
  ExportResult,
  InlineDatabase,
  InlineDatabaseColumn,
  InlineDatabaseColumnType,
  InlineDatabaseOption,
  InlineRun,
  InsyncDocumentIR,
  ListItemNode,
  OfficeExporter,
  OfficeFormatInfo,
  TableCellNode,
  TableRowNode,
  TextAlign,
} from './types.js'
import { renderWordPreviewHtml } from './wordPreview.js'
import { xlsxExporter } from './xlsxExporter.js'

const MAX_TITLE_LEN = 300
const MAX_DOC_ID_LEN = 128
const MAX_BLOCKS = 2000
const MAX_RUNS_PER_BLOCK = 500
const MAX_TEXT_LEN = 200_000
const MAX_LIST_ITEMS = 500
const MAX_LIST_DEPTH = 6
const MAX_TABLE_ROWS = 1000
const MAX_TABLE_COLS = 100
const MAX_INLINE_DATABASES = 50
const MAX_DB_COLS = 100
const MAX_DB_ROWS = 5000
const MAX_DB_OPTIONS = 200

const VALID_ALIGNS = new Set<TextAlign>(['left', 'center', 'right', 'justify'])
const VALID_COL_TYPES = new Set<InlineDatabaseColumnType>([
  'title',
  'text',
  'number',
  'select',
  'multi_select',
  'date',
  'checkbox',
  'url',
])
const VALID_BORDER_STYLES = new Set(['default', 'none', 'outer', 'dashed', 'striped'])

function asRecord(val: unknown): Record<string, unknown> | null {
  return val !== null && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null
}

function cleanString(val: unknown, maxLen = MAX_TEXT_LEN, fallback = ''): string {
  if (typeof val !== 'string') return fallback
  const cleaned = stripIllegalXmlChars(val)
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned
}

function normalizeAlign(val: unknown): TextAlign | undefined {
  return typeof val === 'string' && VALID_ALIGNS.has(val as TextAlign)
    ? (val as TextAlign)
    : undefined
}

function normalizeRuns(rawRuns: unknown, fallbackText?: unknown): InlineRun[] {
  if (!Array.isArray(rawRuns)) {
    const text = cleanString(fallbackText)
    return text ? [{ text }] : []
  }
  const out: InlineRun[] = []
  for (const item of rawRuns.slice(0, MAX_RUNS_PER_BLOCK)) {
    if (typeof item === 'string') {
      const text = cleanString(item)
      if (text) out.push({ text })
      continue
    }
    const rec = asRecord(item)
    if (!rec) continue
    const text = cleanString(rec.text)
    if (text === '' && !rec.link) continue
    const run: InlineRun = { text }
    if (rec.bold) run.bold = true
    if (rec.italic) run.italic = true
    if (rec.underline) run.underline = true
    if (rec.strike) run.strike = true
    if (rec.code) run.code = true
    if (rec.subscript) run.subscript = true
    else if (rec.superscript) run.superscript = true
    const link = sanitizeUrl(rec.link, { allowDataImage: false })
    if (link) run.link = link
    const color = sanitizeHexColor(rec.color)
    if (color) run.color = `#${color}`
    const highlight = sanitizeHexColor(rec.highlight)
    if (highlight) run.highlight = `#${highlight}`
    const align = normalizeAlign(rec.textAlign)
    if (align) run.textAlign = align
    out.push(run)
  }
  return out
}

function normalizeListItems(rawItems: unknown, depth = 0): ListItemNode[] {
  if (!Array.isArray(rawItems) || depth > MAX_LIST_DEPTH) return []
  const out: ListItemNode[] = []
  for (const rawItem of rawItems.slice(0, MAX_LIST_ITEMS)) {
    if (typeof rawItem === 'string') {
      out.push({ runs: [{ text: cleanString(rawItem) }] })
      continue
    }
    const rec = asRecord(rawItem)
    if (!rec) continue
    const node: ListItemNode = {
      runs: normalizeRuns(rec.runs, rec.text),
    }
    if (typeof rec.checked === 'boolean') node.checked = rec.checked
    if (Array.isArray(rec.children) && depth < MAX_LIST_DEPTH) {
      const children = normalizeListItems(rec.children, depth + 1)
      if (children.length) node.children = children
    }
    out.push(node)
  }
  return out
}

function normalizeTableRows(rawRows: unknown): TableRowNode[] {
  if (!Array.isArray(rawRows)) return []
  const out: TableRowNode[] = []
  for (const rawRow of rawRows.slice(0, MAX_TABLE_ROWS)) {
    const rec = asRecord(rawRow)
    const rawCells = Array.isArray(rawRow) ? rawRow : rec && Array.isArray(rec.cells) ? rec.cells : null
    if (!rawCells) continue
    const cells: TableCellNode[] = []
    for (const rawCell of rawCells.slice(0, MAX_TABLE_COLS)) {
      if (typeof rawCell === 'string') {
        cells.push({ runs: [{ text: cleanString(rawCell) }] })
        continue
      }
      const cellRec = asRecord(rawCell)
      if (!cellRec) {
        cells.push({ runs: [] })
        continue
      }
      const cell: TableCellNode = {
        runs: normalizeRuns(cellRec.runs, cellRec.text),
      }
      if (typeof cellRec.isHeader === 'boolean') cell.isHeader = cellRec.isHeader
      const bg = sanitizeHexColor(cellRec.backgroundColor)
      if (bg) cell.backgroundColor = `#${bg}`
      cells.push(cell)
    }
    const rowNode: TableRowNode = { cells }
    if (rec && typeof rec.isSeparator === 'boolean') rowNode.isSeparator = rec.isSeparator
    out.push(rowNode)
  }
  return out
}

function normalizeBlock(raw: unknown, depth = 0): DocumentBlock | null {
  const rec = asRecord(raw)
  if (!rec || typeof rec.type !== 'string') return null

  switch (rec.type) {
    case 'heading': {
      const rawLevel = typeof rec.level === 'number' ? Math.round(rec.level) : 1
      const level = (rawLevel >= 1 && rawLevel <= 4 ? rawLevel : Math.max(1, Math.min(4, rawLevel))) as
        | 1
        | 2
        | 3
        | 4
      return {
        type: 'heading',
        level,
        runs: normalizeRuns(rec.runs, rec.text),
        textAlign: normalizeAlign(rec.textAlign),
      }
    }
    case 'paragraph':
      return {
        type: 'paragraph',
        runs: normalizeRuns(rec.runs, rec.text),
        textAlign: normalizeAlign(rec.textAlign),
      }
    case 'bulletList':
      return {
        type: 'bulletList',
        items: normalizeListItems(rec.items),
      }
    case 'orderedList':
      return {
        type: 'orderedList',
        items: normalizeListItems(rec.items),
        start: typeof rec.start === 'number' && Number.isFinite(rec.start) ? Math.max(1, Math.floor(rec.start)) : 1,
      }
    case 'taskList':
      return {
        type: 'taskList',
        items: normalizeListItems(rec.items),
      }
    case 'blockquote': {
      const nestedBlocks =
        Array.isArray(rec.blocks) && depth < 2
          ? rec.blocks
              .slice(0, 50)
              .map((b) => normalizeBlock(b, depth + 1))
              .filter((b): b is DocumentBlock => b !== null)
          : undefined
      return {
        type: 'blockquote',
        runs: normalizeRuns(rec.runs, rec.text),
        ...(nestedBlocks && nestedBlocks.length ? { blocks: nestedBlocks } : {}),
      }
    }
    case 'codeBlock':
      return {
        type: 'codeBlock',
        language: rec.language ? cleanString(rec.language, 64) : undefined,
        code: cleanString(rec.code ?? rec.text),
      }
    case 'mermaid':
      return {
        type: 'mermaid',
        code: cleanString(rec.code ?? rec.text),
      }
    case 'table':
      return {
        type: 'table',
        rows: normalizeTableRows(rec.rows),
        borderStyle:
          typeof rec.borderStyle === 'string' && VALID_BORDER_STYLES.has(rec.borderStyle)
            ? (rec.borderStyle as Extract<DocumentBlock, { type: 'table' }>['borderStyle'])
            : 'default',
      }
    case 'inlineDatabase':
      return {
        type: 'inlineDatabase',
        databaseId: cleanString(rec.databaseId, 128, 'db'),
        title: rec.title ? cleanString(rec.title, 200) : undefined,
      }
    case 'image': {
      const src = sanitizeUrl(rec.src, { allowDataImage: true }) ?? ''
      const width =
        typeof rec.width === 'number' && Number.isFinite(rec.width) && rec.width > 0
          ? Math.min(4000, Math.round(rec.width))
          : undefined
      const height =
        typeof rec.height === 'number' && Number.isFinite(rec.height) && rec.height > 0
          ? Math.min(4000, Math.round(rec.height))
          : undefined
      return {
        type: 'image',
        src,
        alt: rec.alt ? cleanString(rec.alt, 500) : undefined,
        title: rec.title ? cleanString(rec.title, 500) : undefined,
        width,
        height,
      }
    }
    case 'horizontalRule':
      return { type: 'horizontalRule' }
    default:
      return null
  }
}

function normalizeInlineDatabase(raw: unknown, index: number): InlineDatabase | null {
  const rec = asRecord(raw)
  if (!rec) return null
  const id = cleanString(rec.id, 128, `db-${index + 1}`) || `db-${index + 1}`
  const title = cleanString(rec.title, 200, 'Untitled database') || 'Untitled database'
  const rawCols = Array.isArray(rec.columns) ? rec.columns : []
  const columns: InlineDatabaseColumn[] = []

  for (let i = 0; i < Math.min(rawCols.length, MAX_DB_COLS); i++) {
    const colRec = asRecord(rawCols[i])
    if (!colRec) continue
    const colId = cleanString(colRec.id, 128, `col-${i + 1}`) || `col-${i + 1}`
    const colName = cleanString(colRec.name, 200, `Column ${i + 1}`) || `Column ${i + 1}`
    const colType: InlineDatabaseColumnType =
      typeof colRec.type === 'string' && VALID_COL_TYPES.has(colRec.type as InlineDatabaseColumnType)
        ? (colRec.type as InlineDatabaseColumnType)
        : 'text'

    let options: InlineDatabaseOption[] | undefined
    if (Array.isArray(colRec.options)) {
      options = colRec.options
        .slice(0, MAX_DB_OPTIONS)
        .map((opt, optIdx) => {
          const optRec = asRecord(opt)
          if (!optRec) return null
          const color = sanitizeHexColor(optRec.color)
          return {
            id: cleanString(optRec.id, 128, `opt-${optIdx + 1}`) || `opt-${optIdx + 1}`,
            label: cleanString(optRec.label, 200, '') || cleanString(optRec.id, 200, ''),
            ...(color ? { color: `#${color}` } : {}),
          }
        })
        .filter((o): o is InlineDatabaseOption => o !== null)
    }

    const col: InlineDatabaseColumn = {
      id: colId,
      name: colName,
      type: colType,
      ...(options ? { options } : {}),
      ...(typeof colRec.hidden === 'boolean' ? { hidden: colRec.hidden } : {}),
      ...(typeof colRec.width === 'number' && Number.isFinite(colRec.width)
        ? { width: Math.max(40, Math.min(2000, Math.round(colRec.width))) }
        : {}),
    }
    columns.push(col)
  }

  const rawRows = Array.isArray(rec.rows) ? rec.rows : []
  const rows: Array<Record<string, unknown>> = []
  for (const rawRow of rawRows.slice(0, MAX_DB_ROWS)) {
    const rowRec = asRecord(rawRow)
    if (!rowRec) continue
    const cleanRow: Record<string, unknown> = {}
    if (rowRec.id !== undefined) cleanRow.id = cleanString(rowRec.id, 128)
    for (const col of columns) {
      const val = rowRec[col.id]
      if (val === undefined) continue
      if (typeof val === 'boolean') cleanRow[col.id] = val
      else if (typeof val === 'number') cleanRow[col.id] = Number.isFinite(val) ? val : ''
      else if (Array.isArray(val)) {
        cleanRow[col.id] = val.slice(0, 100).map((v) => cleanString(String(v), 500))
      } else if (val === null) {
        cleanRow[col.id] = null
      } else {
        cleanRow[col.id] = cleanString(String(val), 20_000)
      }
    }
    rows.push(cleanRow)
  }

  return { id, title, columns, rows }
}

function normalizeTimestamp(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw)
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString()
    }
  }
  return new Date().toISOString()
}

/**
 * Normalizes and validates untrusted raw IR input into a bounded InsyncDocumentIR.
 */
export function normalizeDocumentIR(raw: unknown): InsyncDocumentIR {
  const rec = asRecord(raw) ?? {}
  const title = cleanString(rec.title, MAX_TITLE_LEN, 'Untitled Document').trim() || 'Untitled Document'
  const docId = cleanString(rec.docId, MAX_DOC_ID_LEN, 'local-doc').trim() || 'local-doc'
  const updatedAt = normalizeTimestamp(rec.updatedAt)

  const rawBlocks = Array.isArray(rec.blocks) ? rec.blocks : []
  const blocks: DocumentBlock[] = []
  for (const b of rawBlocks.slice(0, MAX_BLOCKS)) {
    const normalized = normalizeBlock(b)
    if (normalized) blocks.push(normalized)
  }

  const rawDbs = Array.isArray(rec.inlineDatabases) ? rec.inlineDatabases : []
  const inlineDatabases: InlineDatabase[] = []
  for (let i = 0; i < Math.min(rawDbs.length, MAX_INLINE_DATABASES); i++) {
    const db = normalizeInlineDatabase(rawDbs[i], i)
    if (db) inlineDatabases.push(db)
  }

  return {
    title,
    docId,
    updatedAt,
    blocks,
    inlineDatabases,
  }
}

/**
 * Registry for extensible document exporters (.docx, .pptx, .xlsx, and custom formats).
 */
export class OfficeExporterRegistry {
  private readonly exporters = new Map<string, OfficeExporter>()

  register(exporter: OfficeExporter): void {
    const key = exporter.id.trim().toLowerCase()
    if (!key) throw new Error('Exporter id must be non-empty')
    this.exporters.set(key, exporter)
  }

  get(formatId: string): OfficeExporter | undefined {
    return this.exporters.get(formatId.trim().toLowerCase())
  }

  listFormats(): OfficeFormatInfo[] {
    return Array.from(this.exporters.values()).map((e) => ({
      id: e.id,
      label: e.label,
      extension: e.extension,
      mimeType: e.mimeType,
    }))
  }

  async exportDocument(
    formatId: string,
    ir: InsyncDocumentIR,
    options?: ExportOptions,
  ): Promise<ExportResult> {
    const exporter = this.get(formatId)
    if (!exporter) {
      throw new Error(`Unsupported office export format: ${formatId}`)
    }
    const normalized = normalizeDocumentIR(ir)
    if (!exporter.supports(normalized)) {
      throw new Error(`Exporter '${exporter.id}' does not support this document`)
    }
    return exporter.export(normalized, options)
  }
}

export const officeExporterRegistry = new OfficeExporterRegistry()
officeExporterRegistry.register(docxExporter)
officeExporterRegistry.register(pptxExporter)
officeExporterRegistry.register(xlsxExporter)

export {
  buildSlidesPreviewModel,
  docxExporter,
  pptxExporter,
  renderWordPreviewHtml,
  xlsxExporter,
}
export * from './security.js'
export * from './types.js'
export * from './zipBuilder.js'
