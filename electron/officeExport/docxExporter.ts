import {
  buildContentDisposition,
  escapeXml,
  sanitizeFilename,
  sanitizeHexColor,
  sanitizeUrl,
} from './security.js'
import {
  DocumentBlock,
  ExportOptions,
  ExportResult,
  InlineDatabase,
  InlineRun,
  InsyncDocumentIR,
  ListItemNode,
  OfficeExporter,
  TableRowNode,
  TextAlign,
  formatDatabaseCellDisplay,
} from './types.js'
import { buildDocPropsAppXml, buildDocPropsCoreXml, XML_DECL, ZipBuilder } from './zipBuilder.js'

const MAX_DOC_CONTENT_WIDTH_TWIPS = 9360 // 6.5 inches (8.5in - 2 * 1in)
const MAX_IMAGE_WIDTH_EMU = 5943600 // 6.5 inches in EMU
const EMU_PER_PX = 9525

interface RelEntry {
  id: string
  type: string
  target: string
  targetMode?: 'External'
}

interface MediaAsset {
  entryPath: string
  relTarget: string
  relId: string
  buffer: Buffer
  ext: 'png' | 'jpg' | 'gif'
  widthEmu: number
  heightEmu: number
}

function parseImageDimensions(
  buf: Buffer,
  ext: 'png' | 'jpg' | 'gif',
): { width: number; height: number } | null {
  try {
    if (ext === 'png' && buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50) {
      const width = buf.readUInt32BE(16)
      const height = buf.readUInt32BE(20)
      if (width > 0 && height > 0) return { width, height }
    }
    if (ext === 'gif' && buf.length >= 10 && buf.subarray(0, 3).toString('ascii') === 'GIF') {
      const width = buf.readUInt16LE(6)
      const height = buf.readUInt16LE(8)
      if (width > 0 && height > 0) return { width, height }
    }
    if (ext === 'jpg' && buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let pos = 2
      while (pos + 9 < buf.length) {
        if (buf[pos] !== 0xff) {
          pos++
          continue
        }
        const marker = buf[pos + 1]
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
          const height = buf.readUInt16BE(pos + 5)
          const width = buf.readUInt16BE(pos + 7)
          if (width > 0 && height > 0) return { width, height }
          break
        }
        if (marker === 0xd9 || marker === 0xda) break
        const segLen = buf.readUInt16BE(pos + 2)
        if (segLen < 2) break
        pos += 2 + segLen
      }
    }
  } catch {
    // Fallback to default dimensions below
  }
  return null
}

function mapAlignment(align?: TextAlign): string | undefined {
  if (!align) return undefined
  if (align === 'justify') return 'both'
  if (align === 'left' || align === 'center' || align === 'right') return align
  return undefined
}

function mapWordHighlight(hexNoHash: string): string | undefined {
  // Word w:highlight accepts named values; for arbitrary colors we use w:shd fill
  const upper = hexNoHash.toUpperCase()
  if (upper === 'FFFF00' || upper === 'FEF08A') return 'yellow'
  if (upper === '00FF00' || upper === 'BBF7D0') return 'green'
  if (upper === '00FFFF' || upper === 'A5F3FC') return 'cyan'
  return undefined
}

function buildStylesXml(): string {
  return [
    XML_DECL,
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    '  <w:docDefaults>',
    '    <w:rPrDefault><w:rPr>',
    '      <w:rFonts w:ascii="Calibri" w:eastAsia="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>',
    '      <w:sz w:val="22"/><w:szCs w:val="22"/><w:color w:val="111827"/>',
    '    </w:rPr></w:rPrDefault>',
    '    <w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>',
    '  </w:docDefaults>',
    '  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">',
    '    <w:name w:val="Normal"/>',
    '    <w:qFormat/>',
    '  </w:style>',
    '  <w:style w:type="paragraph" w:styleId="Title">',
    '    <w:name w:val="Title"/>',
    '    <w:basedOn w:val="Normal"/>',
    '    <w:next w:val="Normal"/>',
    '    <w:pPr><w:spacing w:before="0" w:after="120"/></w:pPr>',
    '    <w:rPr><w:b/><w:sz w:val="52"/><w:szCs w:val="52"/><w:color w:val="111827"/></w:rPr>',
    '  </w:style>',
    '  <w:style w:type="paragraph" w:styleId="Subtitle">',
    '    <w:name w:val="Subtitle"/>',
    '    <w:basedOn w:val="Normal"/>',
    '    <w:pPr><w:spacing w:before="0" w:after="240"/></w:pPr>',
    '    <w:rPr><w:sz w:val="19"/><w:szCs w:val="19"/><w:color w:val="6B7280"/></w:rPr>',
    '  </w:style>',
    '  <w:style w:type="paragraph" w:styleId="Heading1">',
    '    <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>',
    '    <w:pPr><w:keepNext/><w:spacing w:before="320" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr>',
    '    <w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/><w:color w:val="111827"/></w:rPr>',
    '  </w:style>',
    '  <w:style w:type="paragraph" w:styleId="Heading2">',
    '    <w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>',
    '    <w:pPr><w:keepNext/><w:spacing w:before="260" w:after="100"/><w:outlineLvl w:val="1"/></w:pPr>',
    '    <w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/><w:color w:val="1F2937"/></w:rPr>',
    '  </w:style>',
    '  <w:style w:type="paragraph" w:styleId="Heading3">',
    '    <w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>',
    '    <w:pPr><w:keepNext/><w:spacing w:before="220" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr>',
    '    <w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/><w:color w:val="374151"/></w:rPr>',
    '  </w:style>',
    '  <w:style w:type="paragraph" w:styleId="Heading4">',
    '    <w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>',
    '    <w:pPr><w:keepNext/><w:spacing w:before="180" w:after="60"/><w:outlineLvl w:val="3"/></w:pPr>',
    '    <w:rPr><w:b/><w:sz w:val="22"/><w:szCs w:val="22"/><w:color w:val="4B5563"/></w:rPr>',
    '  </w:style>',
    '  <w:style w:type="paragraph" w:styleId="ListParagraph">',
    '    <w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/>',
    '    <w:pPr><w:ind w:left="720"/><w:spacing w:after="80"/></w:pPr>',
    '  </w:style>',
    '  <w:style w:type="paragraph" w:styleId="Quote">',
    '    <w:name w:val="Quote"/><w:basedOn w:val="Normal"/>',
    '    <w:pPr><w:ind w:left="360"/><w:pBdr><w:left w:val="single" w:sz="18" w:space="12" w:color="9CA3AF"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="F9FAFB"/><w:spacing w:before="120" w:after="140"/></w:pPr>',
    '    <w:rPr><w:i/><w:color w:val="374151"/></w:rPr>',
    '  </w:style>',
    '  <w:style w:type="character" w:styleId="Hyperlink">',
    '    <w:name w:val="Hyperlink"/>',
    '    <w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr>',
    '  </w:style>',
    '</w:styles>',
  ].join('\n')
}

function buildNumberingXml(): string {
  const bulletGlyphs = ['•', '◦', '▪', '•', '◦', '▪']
  const bulletLvls = bulletGlyphs
    .map(
      (glyph, idx) =>
        `<w:lvl w:ilvl="${idx}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${escapeXml(glyph)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + idx * 360}" w:hanging="360"/></w:pPr></w:lvl>`,
    )
    .join('')

  const orderedFormats = ['decimal', 'lowerLetter', 'lowerRoman', 'decimal', 'lowerLetter', 'lowerRoman']
  const orderedLvls = orderedFormats
    .map(
      (fmt, idx) =>
        `<w:lvl w:ilvl="${idx}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="%${idx + 1}."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + idx * 360}" w:hanging="360"/></w:pPr></w:lvl>`,
    )
    .join('')

  return [
    XML_DECL,
    '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    `  <w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${bulletLvls}</w:abstractNum>`,
    `  <w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="hybridMultilevel"/>${orderedLvls}</w:abstractNum>`,
    '  <w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>',
    '  <w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num>',
    '</w:numbering>',
  ].join('\n')
}

export class DocxExporter implements OfficeExporter {
  readonly id = 'docx'
  readonly label = 'Microsoft Word (.docx)'
  readonly extension = 'docx'
  readonly mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

  supports(_ir: InsyncDocumentIR): boolean {
    return true
  }

  async export(ir: InsyncDocumentIR, options: ExportOptions = {}): Promise<ExportResult> {
    const rels: RelEntry[] = [
      {
        id: 'rId1',
        type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles',
        target: 'styles.xml',
      },
      {
        id: 'rId2',
        type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering',
        target: 'numbering.xml',
      },
    ]
    let nextRelNum = 3
    let nextDocPrId = 1
    let nextMediaIndex = 1
    const hyperlinkMap = new Map<string, string>()
    const mediaAssets: MediaAsset[] = []
    const mediaExts = new Set<'png' | 'jpg' | 'gif'>()

    const registerHyperlink = (url: string): string => {
      const existing = hyperlinkMap.get(url)
      if (existing) return existing
      const rId = `rId${nextRelNum++}`
      hyperlinkMap.set(url, rId)
      rels.push({
        id: rId,
        type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
        target: url,
        targetMode: 'External',
      })
      return rId
    }

    const renderRuns = (runs: ReadonlyArray<InlineRun>, defaultBold = false): string => {
      if (!runs.length) return ''
      return runs
        .map((run) => {
          const rPrParts: string[] = []
          const safeLink = run.link ? sanitizeUrl(run.link, { allowDataImage: false }) : undefined
          if (safeLink) {
            rPrParts.push('<w:rStyle w:val="Hyperlink"/>')
          }
          if (run.bold || defaultBold) rPrParts.push('<w:b/>')
          if (run.italic) rPrParts.push('<w:i/>')
          if (run.underline) rPrParts.push('<w:u w:val="single"/>')
          if (run.strike) rPrParts.push('<w:strike/>')
          if (run.subscript) rPrParts.push('<w:vertAlign w:val="subscript"/>')
          else if (run.superscript) rPrParts.push('<w:vertAlign w:val="superscript"/>')
          if (run.code) {
            rPrParts.push('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>')
            rPrParts.push('<w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/>')
          }
          const colorHex = sanitizeHexColor(run.color)
          if (colorHex) {
            rPrParts.push(`<w:color w:val="${colorHex}"/>`)
          }
          const hiHex = sanitizeHexColor(run.highlight)
          if (hiHex) {
            const named = mapWordHighlight(hiHex)
            if (named) rPrParts.push(`<w:highlight w:val="${named}"/>`)
            else if (!run.code) rPrParts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${hiHex}"/>`)
          }

          const rPr = rPrParts.length ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : ''
          const lines = run.text.split('\n')
          const textXml = lines
            .map((part, idx) => {
              const tNode = `<w:t xml:space="preserve">${escapeXml(part)}</w:t>`
              return idx === 0 ? tNode : `<w:br/>${tNode}`
            })
            .join('')
          const runXml = `<w:r>${rPr}${textXml}</w:r>`
          if (safeLink) {
            const rId = registerHyperlink(safeLink)
            return `<w:hyperlink r:id="${rId}" w:history="1">${runXml}</w:hyperlink>`
          }
          return runXml
        })
        .join('')
    }

    const renderParagraph = (
      runs: ReadonlyArray<InlineRun>,
      opts: { style?: string; align?: TextAlign; numId?: number; ilvl?: number; bold?: boolean } = {},
    ): string => {
      const pPr: string[] = []
      if (opts.style) pPr.push(`<w:pStyle w:val="${escapeXml(opts.style)}"/>`)
      if (typeof opts.numId === 'number') {
        const lvl = Math.max(0, Math.min(5, opts.ilvl ?? 0))
        pPr.push(`<w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${opts.numId}"/></w:numPr>`)
      } else if (typeof opts.ilvl === 'number' && opts.ilvl > 0) {
        pPr.push(`<w:ind w:left="${720 + Math.min(5, opts.ilvl) * 360}"/>`)
      }
      const jc = mapAlignment(opts.align)
      if (jc) pPr.push(`<w:jc w:val="${jc}"/>`)

      const pPrXml = pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : ''
      return `<w:p>${pPrXml}${renderRuns(runs, Boolean(opts.bold))}</w:p>`
    }

    const renderCodeBlock = (code: string, label?: string): string => {
      const headerRun = label
        ? `<w:p><w:pPr><w:spacing w:before="40" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="18"/><w:color w:val="4B5563"/></w:rPr><w:t>${escapeXml(label)}</w:t></w:r></w:p>`
        : ''
      const lines = code.split('\n')
      const codeRuns = lines
        .map((line, idx) => {
          const t = `<w:t xml:space="preserve">${escapeXml(line)}</w:t>`
          return idx === 0 ? t : `<w:br/>${t}`
        })
        .join('')
      return [
        '<w:tbl>',
        '  <w:tblPr>',
        `    <w:tblW w:w="${MAX_DOC_CONTENT_WIDTH_TWIPS}" w:type="dxa"/>`,
        '    <w:tblBorders>',
        '      <w:top w:val="single" w:sz="4" w:space="0" w:color="E5E7EB"/>',
        '      <w:left w:val="single" w:sz="12" w:space="0" w:color="9CA3AF"/>',
        '      <w:bottom w:val="single" w:sz="4" w:space="0" w:color="E5E7EB"/>',
        '      <w:right w:val="single" w:sz="4" w:space="0" w:color="E5E7EB"/>',
        '    </w:tblBorders>',
        '    <w:tblCellMar><w:top w:w="120" w:type="dxa"/><w:left w:w="160" w:type="dxa"/><w:bottom w:w="120" w:type="dxa"/><w:right w:w="160" w:type="dxa"/></w:tblCellMar>',
        '  </w:tblPr>',
        `  <w:tblGrid><w:gridCol w:w="${MAX_DOC_CONTENT_WIDTH_TWIPS}"/></w:tblGrid>`,
        '  <w:tr><w:tc>',
        '    <w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/></w:tcPr>',
        `    ${headerRun}`,
        `    <w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/><w:color w:val="111827"/></w:rPr>${codeRuns}</w:r></w:p>`,
        '  </w:tc></w:tr>',
        '</w:tbl>',
        '<w:p><w:pPr><w:spacing w:before="0" w:after="120"/></w:pPr></w:p>',
      ].join('\n')
    }

    const renderTable = (rows: ReadonlyArray<TableRowNode>, borderStyle?: string): string => {
      if (!rows.length) return ''
      const colCount = Math.max(1, ...rows.map((r) => r.cells.length))
      const colWidth = Math.max(720, Math.floor(MAX_DOC_CONTENT_WIDTH_TWIPS / colCount))
      const borderVal = borderStyle === 'none' ? 'none' : borderStyle === 'dashed' ? 'dashed' : 'single'
      const innerBorder = borderStyle === 'outer' || borderStyle === 'none' ? 'none' : borderVal

      const gridCols = Array.from({ length: colCount }, () => `<w:gridCol w:w="${colWidth}"/>`).join('')
      const rowsXml = rows
        .map((row, rowIdx) => {
          const cellsXml = Array.from({ length: colCount }, (_, colIdx) => {
            const cell = row.cells[colIdx] ?? { runs: [] }
            const isHeader = Boolean(cell.isHeader || (rowIdx === 0 && rows.length > 1 && row.cells.some((c) => c.isHeader)))
            const bgHex =
              sanitizeHexColor(cell.backgroundColor) ??
              (isHeader ? 'F3F4F6' : borderStyle === 'striped' && rowIdx % 2 === 1 ? 'F9FAFB' : undefined)
            const shdXml = bgHex ? `<w:shd w:val="clear" w:color="auto" w:fill="${bgHex}"/>` : ''
            const pXml = renderParagraph(cell.runs.length ? cell.runs : [{ text: '' }], {
              bold: isHeader,
            })
            return `<w:tc><w:tcPr><w:tcW w:w="${colWidth}" w:type="dxa"/>${shdXml}</w:tcPr>${pXml}</w:tc>`
          }).join('')
          const tblHeader = rowIdx === 0 && row.cells.some((c) => c.isHeader) ? '<w:trPr><w:tblHeader/></w:trPr>' : ''
          return `<w:tr>${tblHeader}${cellsXml}</w:tr>`
        })
        .join('\n')

      return [
        '<w:tbl>',
        '  <w:tblPr>',
        `    <w:tblW w:w="${MAX_DOC_CONTENT_WIDTH_TWIPS}" w:type="dxa"/>`,
        '    <w:tblBorders>',
        `      <w:top w:val="${borderVal}" w:sz="4" w:space="0" w:color="D1D5DB"/>`,
        `      <w:left w:val="${borderVal}" w:sz="4" w:space="0" w:color="D1D5DB"/>`,
        `      <w:bottom w:val="${borderVal}" w:sz="4" w:space="0" w:color="D1D5DB"/>`,
        `      <w:right w:val="${borderVal}" w:sz="4" w:space="0" w:color="D1D5DB"/>`,
        `      <w:insideH w:val="${innerBorder}" w:sz="4" w:space="0" w:color="E5E7EB"/>`,
        `      <w:insideV w:val="${innerBorder}" w:sz="4" w:space="0" w:color="E5E7EB"/>`,
        '    </w:tblBorders>',
        '    <w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar>',
        '  </w:tblPr>',
        `  <w:tblGrid>${gridCols}</w:tblGrid>`,
        rowsXml,
        '</w:tbl>',
        '<w:p><w:pPr><w:spacing w:before="0" w:after="120"/></w:pPr></w:p>',
      ].join('\n')
    }

    const renderInlineDatabase = (db: InlineDatabase): string => {
      const visibleCols = db.columns.filter((c) => !c.hidden)
      const cols = visibleCols.length ? visibleCols : db.columns
      if (!cols.length) {
        return renderParagraph([{ text: `Database: ${db.title}`, bold: true }])
      }
      const headerRow: TableRowNode = {
        cells: cols.map((col) => ({
          isHeader: true,
          backgroundColor: 'EEF2FF',
          runs: [{ text: col.name, bold: true }],
        })),
      }
      const dataRows: TableRowNode[] = db.rows.map((row) => ({
        cells: cols.map((col) => ({
          runs: [{ text: formatDatabaseCellDisplay(col, row[col.id]) }],
        })),
      }))
      return [
        renderParagraph([{ text: db.title || 'Inline Database', bold: true }], { style: 'Heading3' }),
        renderTable([headerRow, ...dataRows], 'striped'),
      ].join('\n')
    }

    const renderListItems = (
      items: ReadonlyArray<ListItemNode>,
      kind: 'bullet' | 'ordered' | 'task',
      level = 0,
    ): string => {
      return items
        .map((item) => {
          const clampedLevel = Math.min(5, level)
          let lineXml: string
          if (kind === 'task') {
            const prefix = item.checked ? '☑ ' : '☐ '
            lineXml = renderParagraph([{ text: prefix, bold: true }, ...item.runs], {
              style: 'ListParagraph',
              ilvl: clampedLevel,
            })
          } else {
            lineXml = renderParagraph(item.runs, {
              style: 'ListParagraph',
              numId: kind === 'bullet' ? 1 : 2,
              ilvl: clampedLevel,
            })
          }
          const childrenXml = item.children?.length
            ? renderListItems(item.children, kind, clampedLevel + 1)
            : ''
          return lineXml + childrenXml
        })
        .join('\n')
    }

    const renderImage = (block: Extract<DocumentBlock, { type: 'image' }>): string => {
      const safeSrc = sanitizeUrl(block.src, { allowDataImage: true })
      if (!safeSrc) {
        return renderParagraph([{ text: `[Image omitted: ${block.alt || 'unsafe URL'}]`, italic: true, color: '#6B7280' }])
      }
      const dataMatch = /^data:image\/(png|jpeg|jpg|gif);base64,([A-Za-z0-9+/=]+)$/i.exec(safeSrc)
      if (dataMatch) {
        const rawSubtype = dataMatch[1].toLowerCase()
        const ext: 'png' | 'jpg' | 'gif' =
          rawSubtype === 'jpeg' || rawSubtype === 'jpg' ? 'jpg' : (rawSubtype as 'png' | 'gif')
        const buf = Buffer.from(dataMatch[2], 'base64')
        if (buf.length > 0) {
          const parsed = parseImageDimensions(buf, ext)
          const pxW = block.width && block.width > 0 ? Math.min(4000, block.width) : parsed?.width ?? 480
          const pxH = block.height && block.height > 0 ? Math.min(4000, block.height) : parsed?.height ?? 300
          let cx = Math.round(pxW * EMU_PER_PX)
          let cy = Math.round(pxH * EMU_PER_PX)
          if (cx > MAX_IMAGE_WIDTH_EMU) {
            const scale = MAX_IMAGE_WIDTH_EMU / cx
            cx = MAX_IMAGE_WIDTH_EMU
            cy = Math.max(9525, Math.round(cy * scale))
          }
          const relId = `rId${nextRelNum++}`
          const docPrId = nextDocPrId++
          const fileName = `image${nextMediaIndex++}.${ext}`
          mediaExts.add(ext)
          rels.push({
            id: relId,
            type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
            target: `media/${fileName}`,
          })
          mediaAssets.push({
            entryPath: `word/media/${fileName}`,
            relTarget: `media/${fileName}`,
            relId,
            buffer: buf,
            ext,
            widthEmu: cx,
            heightEmu: cy,
          })

          const descr = escapeXml(block.alt || block.title || fileName)
          return [
            '<w:p><w:r><w:drawing>',
            '<wp:inline distT="0" distB="0" distL="0" distR="0">',
            `<wp:extent cx="${cx}" cy="${cy}"/>`,
            '<wp:effectExtent l="0" t="0" r="0" b="0"/>',
            `<wp:docPr id="${docPrId}" name="${escapeXml(fileName)}" descr="${descr}"/>`,
            '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>',
            '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">',
            '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">',
            '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">',
            `<pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${escapeXml(fileName)}"/><pic:cNvPicPr/></pic:nvPicPr>`,
            `<pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`,
            `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`,
            '</pic:pic>',
            '</a:graphicData></a:graphic>',
            '</wp:inline></w:drawing></w:r></w:p>',
          ].join('')
        }
      }
      // Remote http(s) or webp image: render clickable figure reference without SSRF fetch
      const caption = block.alt || block.title || 'Linked Image'
      if (safeSrc.startsWith('http://') || safeSrc.startsWith('https://')) {
        return renderParagraph([
          { text: `[Image: ${caption}] `, italic: true, color: '#4B5563' },
          { text: safeSrc, link: safeSrc },
        ])
      }
      return renderParagraph([{ text: `[Embedded image: ${caption}]`, italic: true, color: '#4B5563' }])
    }

    const renderedDbIds = new Set<string>()
    const bodyParts: string[] = []

    bodyParts.push(renderParagraph([{ text: ir.title }], { style: 'Title' }))
    bodyParts.push(
      renderParagraph([{ text: `Document ID: ${ir.docId} • Updated: ${ir.updatedAt}` }], {
        style: 'Subtitle',
      }),
    )

    const renderBlock = (block: DocumentBlock): string => {
      switch (block.type) {
        case 'heading':
          return renderParagraph(block.runs, {
            style: `Heading${block.level}`,
            align: block.textAlign,
          })
        case 'paragraph':
          return renderParagraph(block.runs, { style: 'Normal', align: block.textAlign })
        case 'bulletList':
          return renderListItems(block.items, 'bullet')
        case 'orderedList':
          return renderListItems(block.items, 'ordered')
        case 'taskList':
          return renderListItems(block.items, 'task')
        case 'blockquote':
          if (block.blocks?.length) {
            return block.blocks
              .map((inner) =>
                inner.type === 'paragraph'
                  ? renderParagraph(inner.runs, { style: 'Quote', align: inner.textAlign })
                  : renderBlock(inner),
              )
              .join('\n')
          }
          return renderParagraph(block.runs, { style: 'Quote' })
        case 'codeBlock':
          return renderCodeBlock(block.code, block.language ? `Code (${block.language})` : 'Code')
        case 'mermaid':
          return renderCodeBlock(block.code, 'Mermaid Diagram')
        case 'table':
          return renderTable(block.rows, block.borderStyle)
        case 'inlineDatabase': {
          renderedDbIds.add(block.databaseId)
          const db = ir.inlineDatabases.find((d) => d.id === block.databaseId)
          if (db) return renderInlineDatabase(db)
          return renderParagraph([{ text: `[Inline Database: ${block.title || block.databaseId}]`, italic: true }])
        }
        case 'image':
          return renderImage(block)
        case 'horizontalRule':
          return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D1D5DB"/></w:pBdr><w:spacing w:before="120" w:after="160"/></w:pPr></w:p>'
      }
    }

    for (const block of ir.blocks) {
      bodyParts.push(renderBlock(block))
    }

    for (const db of ir.inlineDatabases) {
      if (!renderedDbIds.has(db.id)) {
        bodyParts.push(renderInlineDatabase(db))
      }
    }

    const documentXml = [
      XML_DECL,
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">',
      '  <w:body>',
      ...bodyParts,
      '    <w:sectPr>',
      '      <w:pgSz w:w="12240" w:h="15840"/>',
      '      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>',
      '    </w:sectPr>',
      '  </w:body>',
      '</w:document>',
    ].join('\n')

    const documentRelsXml = [
      XML_DECL,
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      ...rels.map((r) => {
        const mode = r.targetMode ? ` TargetMode="${r.targetMode}"` : ''
        return `  <Relationship Id="${escapeXml(r.id)}" Type="${escapeXml(r.type)}" Target="${escapeXml(r.target)}"${mode}/>`
      }),
      '</Relationships>',
    ].join('\n')

    const mediaDefaults: string[] = []
    if (mediaExts.has('png')) mediaDefaults.push('  <Default Extension="png" ContentType="image/png"/>')
    if (mediaExts.has('jpg')) mediaDefaults.push('  <Default Extension="jpg" ContentType="image/jpeg"/>')
    if (mediaExts.has('gif')) mediaDefaults.push('  <Default Extension="gif" ContentType="image/gif"/>')

    const contentTypesXml = [
      XML_DECL,
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
      '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '  <Default Extension="xml" ContentType="application/xml"/>',
      ...mediaDefaults,
      '  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
      '  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>',
      '  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>',
      '  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
      '  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
      '</Types>',
    ].join('\n')

    const rootRelsXml = [
      XML_DECL,
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
      '  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
      '  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>',
      '</Relationships>',
    ].join('\n')

    const zip = new ZipBuilder()
    zip.addFile('[Content_Types].xml', contentTypesXml)
    zip.addFile('_rels/.rels', rootRelsXml)
    zip.addFile('docProps/core.xml', buildDocPropsCoreXml({ title: ir.title, creator: options.author, createdAt: ir.updatedAt, modifiedAt: ir.updatedAt }))
    zip.addFile('docProps/app.xml', buildDocPropsAppXml({ application: 'Wisp InSync' }))
    zip.addFile('word/document.xml', documentXml)
    zip.addFile('word/styles.xml', buildStylesXml())
    zip.addFile('word/numbering.xml', buildNumberingXml())
    zip.addFile('word/_rels/document.xml.rels', documentRelsXml)
    for (const asset of mediaAssets) {
      zip.addFile(asset.entryPath, asset.buffer)
    }

    const baseName = sanitizeFilename(ir.title, 'document')
    return {
      buffer: zip.build(),
      filename: `${baseName}.docx`,
      mimeType: this.mimeType,
      contentDisposition: buildContentDisposition(baseName, this.extension),
    }
  }
}

export const docxExporter = new DocxExporter()
