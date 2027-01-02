import {
  ClassifiedExcelCell,
  buildContentDisposition,
  classifyExcelCell,
  escapeXml,
  sanitizeFilename,
  sanitizeSheetName,
} from './security.js'
import {
  ExportOptions,
  ExportResult,
  InlineDatabase,
  InlineDatabaseColumn,
  InsyncDocumentIR,
  OfficeExporter,
  formatDatabaseCellDisplay,
  runsToPlainText,
} from './types.js'
import { buildDocPropsAppXml, buildDocPropsCoreXml, XML_DECL, ZipBuilder } from './zipBuilder.js'

interface SheetModel {
  name: string
  headers: string[]
  rows: ClassifiedExcelCell[][]
}

function columnIndexToLetters(indexZeroBased: number): string {
  let n = indexZeroBased + 1
  let result = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    result = String.fromCharCode(65 + rem) + result
    n = Math.floor((n - 1) / 26)
  }
  return result
}

function resolveDatabaseCell(col: InlineDatabaseColumn, rawValue: unknown): ClassifiedExcelCell {
  if (rawValue === null || rawValue === undefined) {
    return { type: 's', value: '' }
  }
  if (valueIsBoolean(rawValue)) {
    return { type: 'b', value: rawValue }
  }
  if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
    return { type: 'n', value: rawValue }
  }
  if (col.type === 'select' || col.type === 'multi_select') {
    return classifyExcelCell(formatDatabaseCellDisplay(col, rawValue))
  }
  return classifyExcelCell(rawValue)
}

function valueIsBoolean(v: unknown): v is boolean {
  return typeof v === 'boolean'
}

function buildStylesXml(): string {
  return [
    XML_DECL,
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '  <fonts count="2">',
    '    <font><sz val="11"/><color rgb="FF111827"/><name val="Calibri"/></font>',
    '    <font><b/><sz val="11"/><color rgb="FF111827"/><name val="Calibri"/></font>',
    '  </fonts>',
    '  <fills count="3">',
    '    <fill><patternFill patternType="none"/></fill>',
    '    <fill><patternFill patternType="gray125"/></fill>',
    '    <fill><patternFill patternType="solid"><fgColor rgb="FFF3F4F6"/></patternFill></fill>',
    '  </fills>',
    '  <borders count="2">',
    '    <border><left/><right/><top/><bottom/><diagonal/></border>',
    '    <border><left/><right/><top/><bottom style="thin"><color rgb="FFD1D5DB"/></bottom><diagonal/></border>',
    '  </borders>',
    '  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    '  <cellXfs count="2">',
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>',
    '  </cellXfs>',
    '  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
    '</styleSheet>',
  ].join('\n')
}

export class XlsxExporter implements OfficeExporter {
  readonly id = 'xlsx'
  readonly label = 'Excel Workbook (.xlsx)'
  readonly extension = 'xlsx'
  readonly mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

  supports(_ir: InsyncDocumentIR): boolean {
    return true
  }

  async export(ir: InsyncDocumentIR, options: ExportOptions = {}): Promise<ExportResult> {
    const usedNames = new Set<string>()
    const sheets: SheetModel[] = []

    const addDatabaseSheet = (db: InlineDatabase) => {
      const visible = db.columns.filter((c) => !c.hidden)
      const cols = visible.length ? visible : db.columns
      const headers = cols.length ? cols.map((c) => c.name) : ['Value']
      const rows = db.rows.map((row) =>
        cols.length ? cols.map((col) => resolveDatabaseCell(col, row[col.id])) : [classifyExcelCell('')],
      )
      sheets.push({
        name: sanitizeSheetName(db.title, usedNames, `Database ${sheets.length + 1}`),
        headers,
        rows,
      })
    }

    if (options.databaseId) {
      const target = ir.inlineDatabases.find((db) => db.id === options.databaseId)
      if (!target) {
        throw new Error(`Inline database not found: ${options.databaseId}`)
      }
      addDatabaseSheet(target)
    } else if (ir.inlineDatabases.length > 0) {
      for (const db of ir.inlineDatabases) {
        addDatabaseSheet(db)
      }
    } else {
      // Fallback to document tables
      let tableIndex = 1
      for (const block of ir.blocks) {
        if (block.type !== 'table' || block.rows.length === 0) continue
        const firstRow = block.rows[0]
        const hasHeader = firstRow.cells.some((c) => c.isHeader) || block.rows.length > 1
        const headers = hasHeader
          ? firstRow.cells.map((c) => runsToPlainText(c.runs))
          : firstRow.cells.map((_, i) => `Column ${i + 1}`)
        const dataRows = (hasHeader ? block.rows.slice(1) : block.rows).map((r) =>
          r.cells.map((c) => classifyExcelCell(runsToPlainText(c.runs))),
        )
        sheets.push({
          name: sanitizeSheetName(`Table ${tableIndex++}`, usedNames, 'Table'),
          headers,
          rows: dataRows,
        })
      }
    }

    if (sheets.length === 0) {
      sheets.push({
        name: sanitizeSheetName(ir.title, usedNames, 'Summary'),
        headers: ['Document Title', 'Document ID', 'Updated At', 'Status'],
        rows: [
          [
            classifyExcelCell(ir.title),
            classifyExcelCell(ir.docId),
            classifyExcelCell(ir.updatedAt),
            classifyExcelCell('No inline databases or tables found in document'),
          ],
        ],
      })
    }

    const sharedStrings: string[] = []
    const sharedStringIndex = new Map<string, number>()
    let totalStringRefs = 0

    const internString = (text: string): number => {
      totalStringRefs++
      const existing = sharedStringIndex.get(text)
      if (existing !== undefined) return existing
      const idx = sharedStrings.length
      sharedStrings.push(text)
      sharedStringIndex.set(text, idx)
      return idx
    }

    const buildWorksheetXml = (sheet: SheetModel, isFirst: boolean): string => {
      const colCount = Math.max(1, sheet.headers.length, ...sheet.rows.map((r) => r.length))
      const totalRows = 1 + sheet.rows.length
      const lastCol = columnIndexToLetters(colCount - 1)
      const dimensionRef = `A1:${lastCol}${totalRows}`

      const colWidths = Array.from({ length: colCount }, (_, cIdx) => {
        let maxLen = (sheet.headers[cIdx] ?? '').length
        for (const row of sheet.rows) {
          const cell = row[cIdx]
          if (!cell) continue
          const len = cell.type === 's' ? cell.value.length : String(cell.value).length
          if (len > maxLen) maxLen = len
        }
        return Math.max(10, Math.min(50, maxLen + 4))
      })

      const colsXml = colWidths
        .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
        .join('')

      const headerCells = Array.from({ length: colCount }, (_, cIdx) => {
        const ref = `${columnIndexToLetters(cIdx)}1`
        const safeHeader = classifyExcelCell(sheet.headers[cIdx] ?? `Column ${cIdx + 1}`)
        const sIdx = internString(safeHeader.type === 's' ? safeHeader.value : String(safeHeader.value))
        return `<c r="${ref}" t="s" s="1"><v>${sIdx}</v></c>`
      }).join('')

      const dataRowsXml = sheet.rows
        .map((row, rOffset) => {
          const rNum = rOffset + 2
          const cellsXml = Array.from({ length: colCount }, (_, cIdx) => {
            const cell = row[cIdx]
            if (!cell) return ''
            const ref = `${columnIndexToLetters(cIdx)}${rNum}`
            if (cell.type === 'n') {
              return `<c r="${ref}" t="n" s="0"><v>${cell.value}</v></c>`
            }
            if (cell.type === 'b') {
              return `<c r="${ref}" t="b" s="0"><v>${cell.value ? 1 : 0}</v></c>`
            }
            if (cell.value === '') return ''
            const sIdx = internString(cell.value)
            return `<c r="${ref}" t="s" s="0"><v>${sIdx}</v></c>`
          })
            .filter(Boolean)
            .join('')
          return `<row r="${rNum}">${cellsXml}</row>`
        })
        .join('\n')

      return [
        XML_DECL,
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
        `  <dimension ref="${dimensionRef}"/>`,
        '  <sheetViews>',
        `    <sheetView${isFirst ? ' tabSelected="1"' : ''} workbookViewId="0">`,
        '      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>',
        '    </sheetView>',
        '  </sheetViews>',
        '  <sheetFormatPr defaultRowHeight="15"/>',
        `  <cols>${colsXml}</cols>`,
        '  <sheetData>',
        `    <row r="1">${headerCells}</row>`,
        dataRowsXml,
        '  </sheetData>',
        `  <autoFilter ref="${dimensionRef}"/>`,
        '</worksheet>',
      ].join('\n')
    }

    const worksheetXmls = sheets.map((s, idx) => buildWorksheetXml(s, idx === 0))

    const sharedStringsXml = [
      XML_DECL,
      `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${totalStringRefs}" uniqueCount="${sharedStrings.length}">`,
      ...sharedStrings.map((text) => {
        const needsPreserve = /^\s|\s$|\n/.test(text)
        const attr = needsPreserve ? ' xml:space="preserve"' : ''
        return `  <si><t${attr}>${escapeXml(text)}</t></si>`
      }),
      '</sst>',
    ].join('\n')

    const workbookXml = [
      XML_DECL,
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
      '  <sheets>',
      ...sheets.map(
        (s, idx) =>
          `    <sheet name="${escapeXml(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`,
      ),
      '  </sheets>',
      '</workbook>',
    ].join('\n')

    const workbookRelsXml = [
      XML_DECL,
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      ...sheets.map(
        (_, idx) =>
          `  <Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`,
      ),
      `  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
      `  <Relationship Id="rId${sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`,
      '</Relationships>',
    ].join('\n')

    const contentTypesXml = [
      XML_DECL,
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
      '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '  <Default Extension="xml" ContentType="application/xml"/>',
      '  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
      '  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
      '  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>',
      ...sheets.map(
        (_, idx) =>
          `  <Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      ),
      '  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
      '  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
      '</Types>',
    ].join('\n')

    const rootRelsXml = [
      XML_DECL,
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
      '  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
      '  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>',
      '</Relationships>',
    ].join('\n')

    const zip = new ZipBuilder()
    zip.addFile('[Content_Types].xml', contentTypesXml)
    zip.addFile('_rels/.rels', rootRelsXml)
    zip.addFile('docProps/core.xml', buildDocPropsCoreXml({ title: ir.title, creator: options.author, createdAt: ir.updatedAt, modifiedAt: ir.updatedAt }))
    zip.addFile('docProps/app.xml', buildDocPropsAppXml({ application: 'Wisp InSync' }))
    zip.addFile('xl/workbook.xml', workbookXml)
    zip.addFile('xl/_rels/workbook.xml.rels', workbookRelsXml)
    zip.addFile('xl/styles.xml', buildStylesXml())
    zip.addFile('xl/sharedStrings.xml', sharedStringsXml)
    for (let i = 0; i < worksheetXmls.length; i++) {
      zip.addFile(`xl/worksheets/sheet${i + 1}.xml`, worksheetXmls[i])
    }

    const baseName = sanitizeFilename(
      options.databaseId && sheets.length === 1 ? `${ir.title}-${sheets[0].name}` : ir.title,
      'workbook',
    )
    return {
      buffer: zip.build(),
      filename: `${baseName}.xlsx`,
      mimeType: this.mimeType,
      contentDisposition: buildContentDisposition(baseName, this.extension),
    }
  }
}

export const xlsxExporter = new XlsxExporter()
