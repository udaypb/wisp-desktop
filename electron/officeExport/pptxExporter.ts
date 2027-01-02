import {
  buildContentDisposition,
  escapeXml,
  sanitizeFilename,
} from './security.js'
import {
  DocumentBlock,
  ExportOptions,
  ExportResult,
  InlineDatabase,
  InsyncDocumentIR,
  ListItemNode,
  OfficeExporter,
  SlideSplitStrategy,
  SlidesPreviewModel,
  SlidesPreviewSlide,
  formatDatabaseCellDisplay,
  runsToPlainText,
} from './types.js'
import { buildDocPropsAppXml, buildDocPropsCoreXml, XML_DECL, ZipBuilder } from './zipBuilder.js'

const SLIDE_WIDTH_EMU = 12192000 // 16:9 widescreen (13.333 in)
const SLIDE_HEIGHT_EMU = 6858000 // 7.5 in
const MAX_BULLETS_PER_SLIDE = 6
const MAX_PARAGRAPHS_PER_SLIDE = 4

interface SectionDraft {
  title: string
  bullets: string[]
  paragraphs: string[]
  codeBlocks: Array<{ language?: string; code: string }>
  tables: Array<{ headers: string[]; rows: string[][] }>
}

function flattenListItems(items: ReadonlyArray<ListItemNode>, prefix = '', depth = 0): string[] {
  const out: string[] = []
  const indent = depth > 0 ? '  '.repeat(Math.min(3, depth)) : ''
  for (const item of items) {
    const text = runsToPlainText(item.runs).trim()
    if (text) {
      const marker =
        typeof item.checked === 'boolean' ? (item.checked ? '[x] ' : '[ ] ') : prefix
      out.push(`${indent}${marker}${text}`)
    }
    if (item.children?.length) {
      out.push(...flattenListItems(item.children, prefix, depth + 1))
    }
  }
  return out
}

function dbToTableData(db: InlineDatabase): { headers: string[]; rows: string[][] } {
  const visible = db.columns.filter((c) => !c.hidden)
  const cols = visible.length ? visible : db.columns
  const headers = cols.map((c) => c.name)
  const rows = db.rows.map((row) => cols.map((col) => formatDatabaseCellDisplay(col, row[col.id])))
  return { headers, rows }
}

function blockTableToData(block: Extract<DocumentBlock, { type: 'table' }>): {
  headers: string[]
  rows: string[][]
} {
  if (!block.rows.length) return { headers: [], rows: [] }
  const firstRow = block.rows[0]
  const hasExplicitHeader = firstRow.cells.some((c) => c.isHeader) || block.rows.length > 1
  if (hasExplicitHeader) {
    return {
      headers: firstRow.cells.map((c) => runsToPlainText(c.runs).trim()),
      rows: block.rows.slice(1).map((r) => r.cells.map((c) => runsToPlainText(c.runs).trim())),
    }
  }
  return {
    headers: firstRow.cells.map((_, i) => `Column ${i + 1}`),
    rows: block.rows.map((r) => r.cells.map((c) => runsToPlainText(c.runs).trim())),
  }
}

function paginateSection(section: SectionDraft, startIndex: number): SlidesPreviewSlide[] {
  const slides: SlidesPreviewSlide[] = []
  let idx = startIndex
  let bulletsOffset = 0
  let parasOffset = 0
  let codeOffset = 0
  let tableOffset = 0
  let pageNum = 0

  const hasContent =
    section.bullets.length > 0 ||
    section.paragraphs.length > 0 ||
    section.codeBlocks.length > 0 ||
    section.tables.length > 0

  if (!hasContent) {
    slides.push({
      index: idx++,
      title: section.title,
      kind: 'content',
      bullets: [],
      paragraphs: [],
      codeBlocks: [],
      tables: [],
    })
    return slides
  }

  while (
    bulletsOffset < section.bullets.length ||
    parasOffset < section.paragraphs.length ||
    codeOffset < section.codeBlocks.length ||
    tableOffset < section.tables.length
  ) {
    const slideTitle = pageNum === 0 ? section.title : `${section.title} (cont.)`
    const chunkParas = section.paragraphs.slice(parasOffset, parasOffset + MAX_PARAGRAPHS_PER_SLIDE)
    const chunkBullets = section.bullets.slice(bulletsOffset, bulletsOffset + MAX_BULLETS_PER_SLIDE)
    parasOffset += chunkParas.length
    bulletsOffset += chunkBullets.length

    let chunkTables: Array<{ headers: string[]; rows: string[][] }> = []
    let chunkCodes: Array<{ language?: string; code: string }> = []

    if (chunkParas.length === 0 && chunkBullets.length === 0) {
      if (tableOffset < section.tables.length) {
        chunkTables = [section.tables[tableOffset++]]
      } else if (codeOffset < section.codeBlocks.length) {
        chunkCodes = [section.codeBlocks[codeOffset++]]
      }
    } else if (chunkParas.length + chunkBullets.length <= 2) {
      if (codeOffset < section.codeBlocks.length) {
        chunkCodes = [section.codeBlocks[codeOffset++]]
      } else if (tableOffset < section.tables.length) {
        chunkTables = [section.tables[tableOffset++]]
      }
    }

    const kind: SlidesPreviewSlide['kind'] =
      chunkTables.length > 0 && chunkParas.length === 0 && chunkBullets.length === 0
        ? 'table'
        : 'content'

    slides.push({
      index: idx++,
      title: slideTitle,
      kind,
      bullets: chunkBullets,
      paragraphs: chunkParas,
      codeBlocks: chunkCodes,
      tables: chunkTables,
    })
    pageNum++
  }

  return slides
}

/**
 * Builds a structured presentation deck model from an InsyncDocumentIR using the chosen split strategy.
 */
export function buildSlidesPreviewModel(
  ir: InsyncDocumentIR,
  requestedStrategy: SlideSplitStrategy = 'auto',
): SlidesPreviewModel {
  const hasDividers = ir.blocks.some((b) => b.type === 'horizontalRule')
  const effectiveStrategy: SlideSplitStrategy =
    requestedStrategy === 'auto'
      ? hasDividers
        ? 'dividers'
        : 'headings'
      : requestedStrategy

  const sections: SectionDraft[] = []
  let current: SectionDraft | null = null
  const renderedDbIds = new Set<string>()

  const ensureSection = (fallbackTitle: string): SectionDraft => {
    if (!current) {
      current = { title: fallbackTitle, bullets: [], paragraphs: [], codeBlocks: [], tables: [] }
      sections.push(current)
    }
    return current
  }

  for (const block of ir.blocks) {
    if (effectiveStrategy === 'dividers' && block.type === 'horizontalRule') {
      current = null
      continue
    }
    if (effectiveStrategy === 'headings' && block.type === 'heading' && block.level <= 2) {
      const headingTitle = runsToPlainText(block.runs).trim() || ir.title
      current = { title: headingTitle, bullets: [], paragraphs: [], codeBlocks: [], tables: [] }
      sections.push(current)
      continue
    }

    if (effectiveStrategy === 'dividers' && block.type === 'heading' && !current) {
      const headingTitle = runsToPlainText(block.runs).trim() || ir.title
      current = { title: headingTitle, bullets: [], paragraphs: [], codeBlocks: [], tables: [] }
      sections.push(current)
      continue
    }

    const sec = ensureSection(sections.length === 0 ? 'Overview' : `${ir.title} — Section ${sections.length + 1}`)
    switch (block.type) {
      case 'heading': {
        const text = runsToPlainText(block.runs).trim()
        if (text) sec.bullets.push(text)
        break
      }
      case 'paragraph': {
        const text = runsToPlainText(block.runs).trim()
        if (text) sec.paragraphs.push(text)
        break
      }
      case 'blockquote': {
        const text = runsToPlainText(block.runs).trim()
        if (text) sec.paragraphs.push(`“${text}”`)
        break
      }
      case 'bulletList':
        sec.bullets.push(...flattenListItems(block.items))
        break
      case 'orderedList':
        sec.bullets.push(...flattenListItems(block.items))
        break
      case 'taskList':
        sec.bullets.push(...flattenListItems(block.items))
        break
      case 'codeBlock':
        sec.codeBlocks.push({ language: block.language, code: block.code })
        break
      case 'mermaid':
        sec.codeBlocks.push({ language: 'mermaid', code: block.code })
        break
      case 'table': {
        const tbl = blockTableToData(block)
        if (tbl.headers.length || tbl.rows.length) sec.tables.push(tbl)
        break
      }
      case 'inlineDatabase': {
        renderedDbIds.add(block.databaseId)
        const db = ir.inlineDatabases.find((d) => d.id === block.databaseId)
        if (db) {
          const tbl = dbToTableData(db)
          if (tbl.headers.length > 0 || tbl.rows.length > 0) {
            sec.tables.push(tbl)
          }
        }
        break
      }
      case 'image':
        sec.paragraphs.push(`[Image: ${block.alt || block.title || 'Embedded image'}]`)
        break
      case 'horizontalRule':
        break
    }
  }

  for (const db of ir.inlineDatabases) {
    if (!renderedDbIds.has(db.id)) {
      const tbl = dbToTableData(db)
      sections.push({
        title: db.title || 'Database',
        bullets: [],
        paragraphs: [],
        codeBlocks: [],
        tables: tbl.headers.length > 0 || tbl.rows.length > 0 ? [tbl] : [],
      })
    }
  }

  const slides: SlidesPreviewSlide[] = [
    {
      index: 0,
      title: ir.title,
      subtitle: `Updated ${ir.updatedAt.slice(0, 10)} • ${ir.docId}`,
      kind: 'title',
      bullets: [],
      paragraphs: [],
      codeBlocks: [],
      tables: [],
    },
  ]

  for (const sec of sections) {
    const paginated = paginateSection(sec, slides.length)
    slides.push(...paginated)
  }

  return {
    strategy: requestedStrategy,
    slides,
  }
}

function buildThemeXml(): string {
  return [
    XML_DECL,
    '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Wisp InSync">',
    '  <a:themeElements>',
    '    <a:clrScheme name="Wisp">',
    '      <a:dk1><a:srgbClr val="111827"/></a:dk1>',
    '      <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>',
    '      <a:dk2><a:srgbClr val="1F2937"/></a:dk2>',
    '      <a:lt2><a:srgbClr val="F3F4F6"/></a:lt2>',
    '      <a:accent1><a:srgbClr val="0D9488"/></a:accent1>',
    '      <a:accent2><a:srgbClr val="2563EB"/></a:accent2>',
    '      <a:accent3><a:srgbClr val="4B5563"/></a:accent3>',
    '      <a:accent4><a:srgbClr val="059669"/></a:accent4>',
    '      <a:accent5><a:srgbClr val="D97706"/></a:accent5>',
    '      <a:accent6><a:srgbClr val="7C3AED"/></a:accent6>',
    '      <a:hlink><a:srgbClr val="2563EB"/></a:hlink>',
    '      <a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>',
    '    </a:clrScheme>',
    '    <a:fontScheme name="Wisp">',
    '      <a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>',
    '      <a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>',
    '    </a:fontScheme>',
    '    <a:fmtScheme name="Wisp">',
    '      <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>',
    '      <a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>',
    '      <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>',
    '      <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>',
    '    </a:fmtScheme>',
    '  </a:themeElements>',
    '  <a:objectDefaults/>',
    '  <a:extraClrSchemeLst/>',
    '</a:theme>',
  ].join('\n')
}

function buildPresPropsXml(): string {
  return `${XML_DECL}\n<p:presentationPr xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"/>`
}

function buildViewPropsXml(): string {
  return `${XML_DECL}\n<p:viewPr xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr></p:viewPr>`
}

function buildTableStylesXml(): string {
  return `${XML_DECL}\n<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`
}

function buildSlideMasterXml(): string {
  return [
    XML_DECL,
    '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">',
    '  <p:cSld>',
    '    <p:bg><p:bgRef idx="1001"><a:schemeClr val="lt1"/></p:bgRef></p:bg>',
    '    <p:spTree>',
    '      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>',
    '      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>',
    '    </p:spTree>',
    '  </p:cSld>',
    '  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>',
    '  <p:sldLayoutIdLst>',
    '    <p:sldLayoutId id="2147483649" r:id="rId1"/>',
    '    <p:sldLayoutId id="2147483650" r:id="rId2"/>',
    '  </p:sldLayoutIdLst>',
    '</p:sldMaster>',
  ].join('\n')
}

function buildSlideMasterRelsXml(): string {
  return [
    XML_DECL,
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>',
    '  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout2.xml"/>',
    '  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>',
    '</Relationships>',
  ].join('\n')
}

function buildSlideLayoutXml(name: string, type: 'title' | 'obj'): string {
  return [
    XML_DECL,
    `<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="${type}" preserve="1">`,
    `  <p:cSld name="${escapeXml(name)}">`,
    '    <p:spTree>',
    '      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>',
    '      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>',
    '    </p:spTree>',
    '  </p:cSld>',
    '  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>',
    '</p:sldLayout>',
  ].join('\n')
}

function buildSlideLayoutRelsXml(): string {
  return [
    XML_DECL,
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>',
    '</Relationships>',
  ].join('\n')
}

function buildTextBoxShape(opts: {
  id: number
  name: string
  x: number
  y: number
  cx: number
  cy: number
  fillHex?: string
  paragraphsXml: string
}): string {
  const fillXml = opts.fillHex
    ? `<a:solidFill><a:srgbClr val="${opts.fillHex}"/></a:solidFill>`
    : '<a:noFill/>'
  return [
    '<p:sp>',
    `  <p:nvSpPr><p:cNvPr id="${opts.id}" name="${escapeXml(opts.name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>`,
    '  <p:spPr>',
    `    <a:xfrm><a:off x="${opts.x}" y="${opts.y}"/><a:ext cx="${opts.cx}" cy="${opts.cy}"/></a:xfrm>`,
    '    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>',
    `    ${fillXml}`,
    '  </p:spPr>',
    '  <p:txBody>',
    '    <a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720"/>',
    '    <a:lstStyle/>',
    `    ${opts.paragraphsXml}`,
    '  </p:txBody>',
    '</p:sp>',
  ].join('\n')
}

function buildNativeTableXml(opts: {
  id: number
  x: number
  y: number
  cx: number
  cy: number
  table: { headers: string[]; rows: string[][] }
}): string {
  const cols = Math.max(1, opts.table.headers.length, ...opts.table.rows.map((r) => r.length))
  const colW = Math.floor(opts.cx / cols)
  const gridCols = Array.from({ length: cols }, () => `<a:gridCol w="${colW}"/>`).join('')
  const maxRows = 12
  const allRows: Array<{ cells: string[]; isHeader: boolean }> = []
  if (opts.table.headers.length) {
    allRows.push({ cells: opts.table.headers, isHeader: true })
  }
  for (const r of opts.table.rows.slice(0, maxRows)) {
    allRows.push({ cells: r, isHeader: false })
  }
  if (allRows.length === 0) {
    return ''
  }
  const rowH = Math.max(320000, Math.min(500000, Math.floor(opts.cy / allRows.length)))

  const rowsXml = allRows
    .map((row, rowIdx) => {
      const fill = row.isHeader ? '111827' : rowIdx % 2 === 1 ? 'F9FAFB' : 'FFFFFF'
      const textColor = row.isHeader ? 'FFFFFF' : '111827'
      const boldAttr = row.isHeader ? ' b="1"' : ''
      const cellsXml = Array.from({ length: cols }, (_, cIdx) => {
        const val = row.cells[cIdx] ?? ''
        return [
          '<a:tc>',
          `  <a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1200"${boldAttr}><a:solidFill><a:srgbClr val="${textColor}"/></a:solidFill></a:rPr><a:t>${escapeXml(val)}</a:t></a:r></a:p></a:txBody>`,
          `  <a:tcPr marL="72000" marR="72000" marT="45720" marB="45720"><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill></a:tcPr>`,
          '</a:tc>',
        ].join('')
      }).join('')
      return `<a:tr h="${rowH}">${cellsXml}</a:tr>`
    })
    .join('\n')

  return [
    '<p:graphicFrame>',
    `  <p:nvGraphicFramePr><p:cNvPr id="${opts.id}" name="Table ${opts.id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>`,
    `  <p:xfrm><a:off x="${opts.x}" y="${opts.y}"/><a:ext cx="${opts.cx}" cy="${opts.cy}"/></p:xfrm>`,
    '  <a:graphic>',
    '    <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">',
    '      <a:tbl>',
    '        <a:tblPr firstRow="1" bandRow="1"/>',
    `        <a:tblGrid>${gridCols}</a:tblGrid>`,
    rowsXml,
    '      </a:tbl>',
    '    </a:graphicData>',
    '  </a:graphic>',
    '</p:graphicFrame>',
  ].join('\n')
}

function buildSlideXml(slide: SlidesPreviewSlide): string {
  const shapes: string[] = []
  let nextId = 2

  if (slide.kind === 'title') {
    // Subtle teal accent bar at left
    shapes.push(
      buildTextBoxShape({
        id: nextId++,
        name: 'Accent Bar',
        x: 685800,
        y: 2100000,
        cx: 914400,
        cy: 73152,
        fillHex: '0D9488',
        paragraphsXml: '<a:p><a:endParaRPr lang="en-US"/></a:p>',
      }),
    )
    shapes.push(
      buildTextBoxShape({
        id: nextId++,
        name: 'Title',
        x: 685800,
        y: 2350000,
        cx: 10820400,
        cy: 1600000,
        paragraphsXml: `<a:p><a:r><a:rPr lang="en-US" sz="4000" b="1"><a:solidFill><a:srgbClr val="111827"/></a:solidFill></a:rPr><a:t>${escapeXml(slide.title)}</a:t></a:r></a:p>`,
      }),
    )
    if (slide.subtitle) {
      shapes.push(
        buildTextBoxShape({
          id: nextId++,
          name: 'Subtitle',
          x: 685800,
          y: 4100000,
          cx: 10820400,
          cy: 700000,
          paragraphsXml: `<a:p><a:r><a:rPr lang="en-US" sz="1800"><a:solidFill><a:srgbClr val="6B7280"/></a:solidFill></a:rPr><a:t>${escapeXml(slide.subtitle)}</a:t></a:r></a:p>`,
        }),
      )
    }
  } else {
    // Slide title
    shapes.push(
      buildTextBoxShape({
        id: nextId++,
        name: 'Slide Title',
        x: 685800,
        y: 457200,
        cx: 10820400,
        cy: 731520,
        paragraphsXml: `<a:p><a:r><a:rPr lang="en-US" sz="2800" b="1"><a:solidFill><a:srgbClr val="111827"/></a:solidFill></a:rPr><a:t>${escapeXml(slide.title)}</a:t></a:r></a:p>`,
      }),
    )
    // Header divider bar
    shapes.push(
      buildTextBoxShape({
        id: nextId++,
        name: 'Header Rule',
        x: 685800,
        y: 1219200,
        cx: 10820400,
        cy: 22860,
        fillHex: 'E5E7EB',
        paragraphsXml: '<a:p><a:endParaRPr lang="en-US"/></a:p>',
      }),
    )

    let currentY = 1463040
    const textParagraphs: string[] = []
    for (const p of slide.paragraphs) {
      textParagraphs.push(
        `<a:p><a:pPr spcAft="12000"/><a:r><a:rPr lang="en-US" sz="1800"><a:solidFill><a:srgbClr val="1F2937"/></a:solidFill></a:rPr><a:t>${escapeXml(p)}</a:t></a:r></a:p>`,
      )
    }
    for (const b of slide.bullets) {
      textParagraphs.push(
        `<a:p><a:pPr marL="274320" indent="-274320" spcAft="10000"><a:buChar char="•"/></a:pPr><a:r><a:rPr lang="en-US" sz="1800"><a:solidFill><a:srgbClr val="1F2937"/></a:solidFill></a:rPr><a:t>${escapeXml(b)}</a:t></a:r></a:p>`,
      )
    }

    if (textParagraphs.length > 0) {
      const hasMediaBelow = slide.tables.length > 0 || slide.codeBlocks.length > 0
      const boxHeight = hasMediaBelow ? 1800000 : 4750000
      shapes.push(
        buildTextBoxShape({
          id: nextId++,
          name: 'Body Content',
          x: 685800,
          y: currentY,
          cx: 10820400,
          cy: boxHeight,
          paragraphsXml: textParagraphs.join(''),
        }),
      )
      currentY += boxHeight + 182880
    }

    for (const cb of slide.codeBlocks) {
      const codeLines = cb.code.split('\n').slice(0, 14)
      const codeParas = codeLines
        .map(
          (line) =>
            `<a:p><a:r><a:rPr lang="en-US" sz="1300"><a:solidFill><a:srgbClr val="111827"/></a:solidFill><a:latin typeface="Consolas"/></a:rPr><a:t>${escapeXml(line)}</a:t></a:r></a:p>`,
        )
        .join('')
      const remainingH = Math.max(1200000, SLIDE_HEIGHT_EMU - currentY - 457200)
      shapes.push(
        buildTextBoxShape({
          id: nextId++,
          name: 'Code Block',
          x: 685800,
          y: currentY,
          cx: 10820400,
          cy: remainingH,
          fillHex: 'F3F4F6',
          paragraphsXml: codeParas || '<a:p><a:endParaRPr lang="en-US"/></a:p>',
        }),
      )
      currentY += remainingH + 182880
    }

    for (const tbl of slide.tables) {
      if (tbl.headers.length === 0 && tbl.rows.length === 0) continue
      const remainingH = Math.max(1600000, SLIDE_HEIGHT_EMU - currentY - 457200)
      const tableXml = buildNativeTableXml({
        id: nextId++,
        x: 685800,
        y: currentY,
        cx: 10820400,
        cy: remainingH,
        table: tbl,
      })
      if (tableXml) shapes.push(tableXml)
    }
  }

  return [
    XML_DECL,
    '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">',
    '  <p:cSld>',
    '    <p:spTree>',
    '      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>',
    '      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>',
    ...shapes,
    '    </p:spTree>',
    '  </p:cSld>',
    '  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>',
    '</p:sld>',
  ].join('\n')
}

export class PptxExporter implements OfficeExporter {
  readonly id = 'pptx'
  readonly label = 'PowerPoint Presentation (.pptx)'
  readonly extension = 'pptx'
  readonly mimeType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'

  supports(_ir: InsyncDocumentIR): boolean {
    return true
  }

  async export(ir: InsyncDocumentIR, options: ExportOptions = {}): Promise<ExportResult> {
    const model = buildSlidesPreviewModel(ir, options.slideSplit ?? 'auto')
    const slides = model.slides

    const slideOverrides = slides
      .map(
        (_, i) =>
          `  <Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
      )
      .join('\n')

    const contentTypesXml = [
      XML_DECL,
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
      '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '  <Default Extension="xml" ContentType="application/xml"/>',
      '  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>',
      '  <Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>',
      '  <Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>',
      '  <Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>',
      '  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>',
      '  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>',
      '  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>',
      '  <Override PartName="/ppt/slideLayouts/slideLayout2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>',
      slideOverrides,
      '  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
      '  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
      '</Types>',
    ].join('\n')

    const rootRelsXml = [
      XML_DECL,
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>',
      '  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
      '  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>',
      '</Relationships>',
    ].join('\n')

    const slideRelIds = slides.map((_, i) => ({
      slideNum: i + 1,
      rId: `rId${i + 6}`,
      sldId: 256 + i,
    }))

    const presentationRelsXml = [
      XML_DECL,
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>',
      '  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>',
      '  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>',
      '  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>',
      '  <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>',
      ...slideRelIds.map(
        (s) =>
          `  <Relationship Id="${s.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${s.slideNum}.xml"/>`,
      ),
      '</Relationships>',
    ].join('\n')

    const presentationXml = [
      XML_DECL,
      '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">',
      '  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>',
      '  <p:sldIdLst>',
      ...slideRelIds.map((s) => `    <p:sldId id="${s.sldId}" r:id="${s.rId}"/>`),
      '  </p:sldIdLst>',
      `  <p:sldSz cx="${SLIDE_WIDTH_EMU}" cy="${SLIDE_HEIGHT_EMU}" type="screen16x9"/>`,
      '  <p:notesSz cx="6858000" cy="9144000"/>',
      '</p:presentation>',
    ].join('\n')

    const zip = new ZipBuilder()
    zip.addFile('[Content_Types].xml', contentTypesXml)
    zip.addFile('_rels/.rels', rootRelsXml)
    zip.addFile('docProps/core.xml', buildDocPropsCoreXml({ title: ir.title, creator: options.author, createdAt: ir.updatedAt, modifiedAt: ir.updatedAt }))
    zip.addFile('docProps/app.xml', buildDocPropsAppXml({ application: 'Wisp InSync', slidesCount: slides.length }))
    zip.addFile('ppt/presentation.xml', presentationXml)
    zip.addFile('ppt/_rels/presentation.xml.rels', presentationRelsXml)
    zip.addFile('ppt/presProps.xml', buildPresPropsXml())
    zip.addFile('ppt/viewProps.xml', buildViewPropsXml())
    zip.addFile('ppt/tableStyles.xml', buildTableStylesXml())
    zip.addFile('ppt/theme/theme1.xml', buildThemeXml())
    zip.addFile('ppt/slideMasters/slideMaster1.xml', buildSlideMasterXml())
    zip.addFile('ppt/slideMasters/_rels/slideMaster1.xml.rels', buildSlideMasterRelsXml())
    zip.addFile('ppt/slideLayouts/slideLayout1.xml', buildSlideLayoutXml('Title Slide', 'title'))
    zip.addFile('ppt/slideLayouts/_rels/slideLayout1.xml.rels', buildSlideLayoutRelsXml())
    zip.addFile('ppt/slideLayouts/slideLayout2.xml', buildSlideLayoutXml('Title and Content', 'obj'))
    zip.addFile('ppt/slideLayouts/_rels/slideLayout2.xml.rels', buildSlideLayoutRelsXml())

    for (let i = 0; i < slides.length; i++) {
      const slide = slides[i]
      const layoutTarget = slide.kind === 'title' ? '../slideLayouts/slideLayout1.xml' : '../slideLayouts/slideLayout2.xml'
      zip.addFile(`ppt/slides/slide${i + 1}.xml`, buildSlideXml(slide))
      zip.addFile(
        `ppt/slides/_rels/slide${i + 1}.xml.rels`,
        [
          XML_DECL,
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
          `  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="${layoutTarget}"/>`,
          '</Relationships>',
        ].join('\n'),
      )
    }

    const baseName = sanitizeFilename(ir.title, 'presentation')
    return {
      buffer: zip.build(),
      filename: `${baseName}.pptx`,
      mimeType: this.mimeType,
      contentDisposition: buildContentDisposition(baseName, this.extension),
    }
  }
}

export const pptxExporter = new PptxExporter()
