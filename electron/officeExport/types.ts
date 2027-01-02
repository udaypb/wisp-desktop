export type TextAlign = 'left' | 'center' | 'right' | 'justify'

export interface InlineRun {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  code?: boolean
  link?: string
  color?: string
  highlight?: string
  subscript?: boolean
  superscript?: boolean
  textAlign?: TextAlign
}

export interface ListItemNode {
  runs: InlineRun[]
  checked?: boolean
  children?: ListItemNode[]
}

export interface TableCellNode {
  runs: InlineRun[]
  isHeader?: boolean
  backgroundColor?: string
}

export interface TableRowNode {
  cells: TableCellNode[]
  isSeparator?: boolean
}

export type InlineDatabaseColumnType =
  | 'title'
  | 'text'
  | 'number'
  | 'select'
  | 'multi_select'
  | 'date'
  | 'checkbox'
  | 'url'

export interface InlineDatabaseOption {
  id: string
  label: string
  color?: string
}

export interface InlineDatabaseColumn {
  id: string
  name: string
  type: InlineDatabaseColumnType
  options?: InlineDatabaseOption[]
  hidden?: boolean
  width?: number
}

export interface InlineDatabase {
  id: string
  title: string
  columns: InlineDatabaseColumn[]
  rows: Array<Record<string, unknown>>
}

export type DocumentBlock =
  | {
      type: 'heading'
      level: 1 | 2 | 3 | 4
      runs: InlineRun[]
      textAlign?: TextAlign
    }
  | {
      type: 'paragraph'
      runs: InlineRun[]
      textAlign?: TextAlign
    }
  | {
      type: 'bulletList'
      items: ListItemNode[]
    }
  | {
      type: 'orderedList'
      items: ListItemNode[]
      start?: number
    }
  | {
      type: 'taskList'
      items: ListItemNode[]
    }
  | {
      type: 'blockquote'
      runs: InlineRun[]
      blocks?: DocumentBlock[]
    }
  | {
      type: 'codeBlock'
      language?: string
      code: string
    }
  | {
      type: 'table'
      rows: TableRowNode[]
      borderStyle?: 'default' | 'none' | 'outer' | 'dashed' | 'striped'
    }
  | {
      type: 'inlineDatabase'
      databaseId: string
      title?: string
    }
  | {
      type: 'mermaid'
      code: string
    }
  | {
      type: 'image'
      src: string
      alt?: string
      title?: string
      width?: number
      height?: number
    }
  | {
      type: 'horizontalRule'
    }

export interface InsyncDocumentIR {
  title: string
  docId: string
  updatedAt: string
  blocks: DocumentBlock[]
  inlineDatabases: InlineDatabase[]
}

export type SlideSplitStrategy = 'auto' | 'headings' | 'dividers'

export interface ExportOptions {
  slideSplit?: SlideSplitStrategy
  databaseId?: string
  author?: string
}

export interface ExportResult {
  buffer: Buffer
  filename: string
  mimeType: string
  contentDisposition: string
}

export interface OfficeFormatInfo {
  id: string
  label: string
  extension: string
  mimeType: string
}

export interface OfficeExporter {
  readonly id: string
  readonly label: string
  readonly extension: string
  readonly mimeType: string
  supports(ir: InsyncDocumentIR): boolean
  export(ir: InsyncDocumentIR, options?: ExportOptions): Promise<ExportResult>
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
  strategy: SlideSplitStrategy
  slides: SlidesPreviewSlide[]
}

/**
 * Extracts plain text from an array of inline runs.
 */
export function runsToPlainText(runs: ReadonlyArray<InlineRun>): string {
  return runs.map((r) => r.text).join('')
}

/**
 * Formats an inline database cell value into human-readable text for Word, PowerPoint, and HTML preview.
 */
export function formatDatabaseCellDisplay(col: InlineDatabaseColumn, rawValue: unknown): string {
  if (rawValue === null || rawValue === undefined) return ''

  if (col.type === 'checkbox') {
    return rawValue === true || rawValue === 'true' ? '☑ Yes' : '☐ No'
  }

  const optionLabel = (id: string): string => {
    const found = col.options?.find((opt) => opt.id === id || opt.label === id)
    return found ? found.label : id
  }

  if (col.type === 'select') {
    return typeof rawValue === 'string' ? optionLabel(rawValue) : String(rawValue)
  }

  if (col.type === 'multi_select') {
    let items: unknown[] = []
    if (Array.isArray(rawValue)) {
      items = rawValue
    } else if (typeof rawValue === 'string') {
      const trimmed = rawValue.trim()
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed)
          if (Array.isArray(parsed)) items = parsed
        } catch {
          items = [rawValue]
        }
      } else if (trimmed) {
        items = trimmed.split(',').map((s) => s.trim())
      }
    }
    return items.map((item) => optionLabel(String(item))).filter(Boolean).join(', ')
  }

  if (typeof rawValue === 'boolean') return rawValue ? 'Yes' : 'No'
  if (typeof rawValue === 'number') return Number.isFinite(rawValue) ? String(rawValue) : ''
  if (typeof rawValue === 'string') return rawValue
  try {
    return JSON.stringify(rawValue)
  } catch {
    return String(rawValue)
  }
}

