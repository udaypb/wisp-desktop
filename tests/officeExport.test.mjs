import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { inflateRawSync } from 'node:zlib'
import {
  OfficeExporterRegistry,
  ZipBuilder,
  buildContentDisposition,
  buildSlidesPreviewModel,
  classifyExcelCell,
  crc32,
  escapeCsvCell,
  escapeHtml,
  escapeXml,
  neutralizeFormulaText,
  normalizeDocumentIR,
  officeExporterRegistry,
  renderWordPreviewHtml,
  sanitizeFilename,
  sanitizeSheetName,
  sanitizeUrl,
  stripIllegalXmlChars,
} from '../dist-electron/electron/officeExport/index.js'

// 1x1 transparent PNG
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
const SAMPLE_PNG_DATA_URL = `data:image/png;base64,${SAMPLE_PNG_BASE64}`

/**
 * Minimal PKZIP parser that verifies signatures, CRC32, and decompresses entries.
 */
function parseZipArchive(zipBuffer) {
  let eocdOffset = -1
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65557); i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  assert.ok(eocdOffset >= 0, 'ZIP End of Central Directory record missing')

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10)
  const cdSize = zipBuffer.readUInt32LE(eocdOffset + 12)
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16)
  assert.ok(cdOffset + cdSize <= eocdOffset, 'Central directory exceeds EOCD boundary')

  const entries = new Map()
  let pos = cdOffset
  for (let i = 0; i < totalEntries; i++) {
    assert.equal(zipBuffer.readUInt32LE(pos), 0x02014b50, 'Central directory header signature mismatch')
    const method = zipBuffer.readUInt16LE(pos + 10)
    const expectedCrc = zipBuffer.readUInt32LE(pos + 16)
    const compSize = zipBuffer.readUInt32LE(pos + 20)
    const uncompSize = zipBuffer.readUInt32LE(pos + 24)
    const nameLen = zipBuffer.readUInt16LE(pos + 28)
    const extraLen = zipBuffer.readUInt16LE(pos + 30)
    const commentLen = zipBuffer.readUInt16LE(pos + 32)
    const localOffset = zipBuffer.readUInt32LE(pos + 42)
    const name = zipBuffer.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')
    pos += 46 + nameLen + extraLen + commentLen

    assert.equal(zipBuffer.readUInt32LE(localOffset), 0x04034b50, `Local header mismatch for ${name}`)
    const lNameLen = zipBuffer.readUInt16LE(localOffset + 26)
    const lExtraLen = zipBuffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + lNameLen + lExtraLen
    const compData = zipBuffer.subarray(dataStart, dataStart + compSize)

    let data
    if (method === 0) {
      data = Buffer.from(compData)
    } else if (method === 8) {
      data = inflateRawSync(compData)
    } else {
      assert.fail(`Unsupported compression method ${method} for ${name}`)
    }
    assert.equal(data.length, uncompSize, `Uncompressed size mismatch for ${name}`)
    assert.equal(crc32(data), expectedCrc, `CRC32 mismatch for ${name}`)
    entries.set(name, data)
  }

  return entries
}

/**
 * Validates every .xml / .rels entry inside a ZIP archive using Python's stdlib zipfile + ElementTree.
 */
function assertPythonZipAndXmlValid(zipBuffer) {
  const pyScript = `
import io, posixpath, sys, zipfile, xml.etree.ElementTree as ET
raw = sys.stdin.buffer.read()
with zipfile.ZipFile(io.BytesIO(raw), 'r') as zf:
    bad = zf.testzip()
    assert bad is None, f"Corrupt zip member: {bad}"
    names = set(zf.namelist())
    for name in names:
        if name.endswith('.xml') or name.endswith('.rels'):
            root = ET.fromstring(zf.read(name))
            if name.endswith('.rels'):
                rels_dir = posixpath.dirname(name)
                base_dir = '' if rels_dir == '_rels' else posixpath.dirname(rels_dir)
                seen_ids = set()
                for rel in root:
                    rid = rel.attrib.get('Id', '')
                    assert rid and rid not in seen_ids, f"Duplicate/empty rId {rid} in {name}"
                    seen_ids.add(rid)
                    if rel.attrib.get('TargetMode') != 'External':
                        target = rel.attrib['Target']
                        resolved = posixpath.normpath(posixpath.join(base_dir, target)) if base_dir else posixpath.normpath(target)
                        assert resolved in names, f"Dangling rel {resolved} in {name}"
`
  execFileSync('python3', ['-c', pyScript], { input: zipBuffer })
}

function makeRichSampleIR() {
  return normalizeDocumentIR({
    title: 'Q3 Roadmap & "Security" <Review>',
    docId: 'doc-roadmap-01',
    updatedAt: '2026-12-30T18:00:00.000Z',
    blocks: [
      { type: 'heading', level: 1, runs: [{ text: 'Executive Summary' }] },
      {
        type: 'paragraph',
        runs: [
          { text: 'Deliverables with ' },
          { text: 'bold', bold: true },
          { text: ', ' },
          { text: 'italic', italic: true },
          { text: ', ' },
          { text: 'code()', code: true },
          { text: ', and ' },
          { text: 'safe link', link: 'https://example.com/spec?a=1&b=2' },
          { text: ' plus ' },
          { text: 'xss link', link: 'javascript:alert(1)' },
        ],
      },
      {
        type: 'bulletList',
        items: [
          { runs: [{ text: 'Item alpha' }], children: [{ runs: [{ text: 'Nested beta' }] }] },
          { runs: [{ text: 'Item gamma' }] },
        ],
      },
      {
        type: 'orderedList',
        items: [{ runs: [{ text: 'Step one' }] }, { runs: [{ text: 'Step two' }] }],
      },
      {
        type: 'taskList',
        items: [
          { checked: true, runs: [{ text: 'Done task' }] },
          { checked: false, runs: [{ text: 'Pending task' }] },
        ],
      },
      { type: 'blockquote', runs: [{ text: 'Security is a non-negotiable invariant.' }] },
      { type: 'codeBlock', language: 'ts', code: 'const x = "<script>alert(1)</script>";\nconsole.log(x);' },
      { type: 'mermaid', code: 'graph TD\n  A[Client] --> B[Export]' },
      {
        type: 'table',
        borderStyle: 'striped',
        rows: [
          { cells: [{ isHeader: true, runs: [{ text: 'Metric' }] }, { isHeader: true, runs: [{ text: 'Target' }] }] },
          { cells: [{ runs: [{ text: 'Latency' }] }, { runs: [{ text: '< 50ms' }] }] },
        ],
      },
      { type: 'image', src: SAMPLE_PNG_DATA_URL, alt: 'Pixel diagram', width: 64, height: 64 },
      { type: 'image', src: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIi8+', alt: 'Evil SVG' },
      { type: 'horizontalRule' },
      { type: 'heading', level: 2, runs: [{ text: 'Milestone Tracking' }] },
      { type: 'inlineDatabase', databaseId: 'db-tasks', title: 'Sprint Tasks' },
    ],
    inlineDatabases: [
      {
        id: 'db-tasks',
        title: 'Sprint Tasks: [Q3/Q4]*?',
        columns: [
          { id: 'col-title', name: 'Task', type: 'title' },
          { id: 'col-points', name: 'Points', type: 'number' },
          { id: 'col-done', name: 'Done', type: 'checkbox' },
          {
            id: 'col-status',
            name: 'Status',
            type: 'select',
            options: [
              { id: 'opt-1', label: 'In Progress' },
              { id: 'opt-2', label: 'Shipped' },
            ],
          },
          {
            id: 'col-tags',
            name: 'Tags',
            type: 'multi_select',
            options: [
              { id: 't-sec', label: 'Security' },
              { id: 't-core', label: 'Core' },
            ],
          },
        ],
        rows: [
          {
            id: 'row-1',
            'col-title': "=cmd|'/C calc'!A0",
            'col-points': 5,
            'col-done': true,
            'col-status': 'opt-2',
            'col-tags': JSON.stringify(['t-sec', 't-core']),
          },
          {
            id: 'row-2',
            'col-title': '+1',
            'col-points': 8,
            'col-done': false,
            'col-status': 'opt-1',
            'col-tags': ['t-core'],
          },
          {
            id: 'row-3',
            'col-title': '-1',
            'col-points': 3,
            'col-done': false,
            'col-status': '@SUM(A1:A2)',
            'col-tags': [],
          },
          {
            id: 'row-4',
            'col-title': '\t=HYPERLINK("http://evil")',
            'col-points': 2,
            'col-done': true,
            'col-status': '  +cmd',
            'col-tags': [],
          },
        ],
      },
    ],
  })
}

test('AppSec XML/HTML/URL/Formula/Filename/SheetName sanitization', () => {
  assert.equal(stripIllegalXmlChars('a\x00b\x07c\x1Fd\uD800e\uDC00f🚀'), 'abcdef🚀')
  assert.equal(escapeXml(`a & b < c > "d" 'e'`), 'a &amp; b &lt; c &gt; &quot;d&quot; &apos;e&apos;')
  assert.equal(escapeHtml(`<script>alert('xss')</script>`), '&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;')

  // URL allowlist
  assert.equal(sanitizeUrl('https://insyncdocs.com/doc?id=1'), 'https://insyncdocs.com/doc?id=1')
  assert.equal(sanitizeUrl('http://127.0.0.1:43120/'), 'http://127.0.0.1:43120/')
  assert.equal(sanitizeUrl('javascript:alert(1)'), undefined)
  assert.equal(sanitizeUrl('java\tscript:alert(1)'), undefined)
  assert.equal(sanitizeUrl('vbscript:msgbox(1)'), undefined)
  assert.equal(sanitizeUrl('file:///etc/passwd'), undefined)
  assert.equal(sanitizeUrl('data:text/html,<script>alert(1)</script>', { allowDataImage: true }), undefined)
  assert.equal(
    sanitizeUrl('data:image/svg+xml;base64,PHN2Zy8+', { allowDataImage: true }),
    undefined,
  )
  assert.equal(sanitizeUrl(SAMPLE_PNG_DATA_URL, { allowDataImage: true }), SAMPLE_PNG_DATA_URL)
  assert.equal(
    sanitizeUrl(`data:image/jpg;base64,${SAMPLE_PNG_BASE64.slice(0, 16)}\n  ${SAMPLE_PNG_BASE64.slice(16)}`, {
      allowDataImage: true,
    }),
    `data:image/jpg;base64,${SAMPLE_PNG_BASE64}`,
  )
  assert.equal(sanitizeUrl('data:image/jpg;base64,   ', { allowDataImage: true }), undefined)

  // Formula injection neutralization
  assert.equal(neutralizeFormulaText("=cmd|'/C calc'!A0"), "'=cmd|'/C calc'!A0")
  assert.equal(neutralizeFormulaText('+1'), "'+1")
  assert.equal(neutralizeFormulaText('-1'), "'-1")
  assert.equal(neutralizeFormulaText('@SUM(A1:A2)'), "'@SUM(A1:A2)")
  assert.equal(neutralizeFormulaText('\t=1+1'), "'\t=1+1")
  assert.equal(neutralizeFormulaText('\r+1'), "'\r+1")
  assert.equal(neutralizeFormulaText('  =1+1'), "'  =1+1")
  assert.equal(neutralizeFormulaText('Normal text'), 'Normal text')

  assert.deepEqual(classifyExcelCell(42), { type: 'n', value: 42 })
  assert.deepEqual(classifyExcelCell(true), { type: 'b', value: true })
  assert.deepEqual(classifyExcelCell('-1'), { type: 's', value: "'-1" })
  assert.deepEqual(classifyExcelCell('+1'), { type: 's', value: "'+1" })
  assert.equal(escapeCsvCell('=1+1'), "'=1+1")
  assert.equal(escapeCsvCell('=SUM(A1,B1)'), `"'=SUM(A1,B1)"`)

  // Content-Disposition & sheet names
  assert.equal(sanitizeFilename('../../etc/passwd\r\n"evil";.txt'), 'etc passwd evil .txt')
  const cd = buildContentDisposition('Q3 "Report"\r\n/../../evil', 'docx')
  assert.match(cd, /^attachment; filename="[^"\r\n]+"; filename\*=UTF-8''/)
  assert.ok(!cd.includes('\r') && !cd.includes('\n'))

  const used = new Set()
  const s1 = sanitizeSheetName("'Very/Long:Sheet*Name?[1] Exceeding Thirty One'", used)
  const s2 = sanitizeSheetName("'Very/Long:Sheet*Name?[1] Exceeding Thirty One'", used)
  assert.ok(s1.length <= 31 && !/[\\/?*\[\]:]/.test(s1))
  assert.ok(s2.length <= 31 && s2 !== s1)
})

test('ZipBuilder rejects path traversal, backslashes, NUL bytes, and duplicates', () => {
  const badPaths = [
    '',
    '/etc/passwd',
    '../evil.xml',
    'word/../../evil.xml',
    'word\\document.xml',
    'C:word/document.xml',
    'word/doc\0.xml',
    'word/',
    'word//document.xml',
    './word/document.xml',
  ]
  for (const p of badPaths) {
    const zb = new ZipBuilder()
    assert.throws(() => zb.addFile(p, 'x'), /ZIP entry path/)
  }

  const dup = new ZipBuilder()
  dup.addFile('word/document.xml', '<a/>')
  assert.throws(() => dup.addFile('word/document.xml', '<b/>'), /Duplicate ZIP entry path/)
  assert.throws(() => dup.addFile('WORD/DOCUMENT.XML', '<b/>'), /Duplicate ZIP entry path/)
})

test('OfficeExporterRegistry supports default formats + custom extension + IR normalization caps', async () => {
  const formats = officeExporterRegistry.listFormats().map((f) => f.id)
  assert.deepEqual(formats, ['docx', 'pptx', 'xlsx'])

  const customRegistry = new OfficeExporterRegistry()
  customRegistry.register({
    id: 'txt',
    label: 'Plain Text',
    extension: 'txt',
    mimeType: 'text/plain',
    supports: () => true,
    export: async (ir) => ({
      buffer: Buffer.from(ir.title, 'utf8'),
      filename: 'out.txt',
      mimeType: 'text/plain',
      contentDisposition: buildContentDisposition(ir.title, 'txt'),
    }),
  })
  const res = await customRegistry.exportDocument('txt', normalizeDocumentIR({ title: 'Hello' }))
  assert.equal(res.buffer.toString('utf8'), 'Hello')

  const oversized = normalizeDocumentIR({
    title: 'A'.repeat(500),
    blocks: Array.from({ length: 2500 }, (_, i) => ({ type: 'paragraph', text: `p${i}` })),
  })
  assert.equal(oversized.title.length, 300)
  assert.equal(oversized.blocks.length, 2000)
})

test('DocxExporter builds valid SharePoint-ready ECMA-376 package with embedded media, links, and escaped XML', async () => {
  const ir = makeRichSampleIR()
  const result = await officeExporterRegistry.exportDocument('docx', ir)
  assert.equal(result.mimeType, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  assert.match(result.filename, /\.docx$/)

  const entries = parseZipArchive(result.buffer)
  assertPythonZipAndXmlValid(result.buffer)

  for (const required of [
    '[Content_Types].xml',
    '_rels/.rels',
    'docProps/core.xml',
    'docProps/app.xml',
    'word/document.xml',
    'word/styles.xml',
    'word/numbering.xml',
    'word/_rels/document.xml.rels',
    'word/media/image1.png',
  ]) {
    assert.ok(entries.has(required), `Missing required docx part: ${required}`)
  }

  const docXml = entries.get('word/document.xml').toString('utf8')
  const relsXml = entries.get('word/_rels/document.xml.rels').toString('utf8')
  assert.match(docXml, /<w:hyperlink r:id="rId\d+"/)
  assert.match(docXml, /<a:blip r:embed="rId\d+"/)
  assert.match(docXml, /Heading1/)
  assert.match(docXml, /Heading2/)
  assert.match(docXml, /☑/)
  assert.match(docXml, /Sprint Tasks/)
  assert.match(relsXml, /Target="https:\/\/example\.com\/spec\?a=1&amp;b=2"/)
  assert.ok(!docXml.includes('<script>alert(1)</script>'), 'Raw script tag leaked into XML')
  assert.ok(!relsXml.includes('javascript:'), 'Unsafe javascript: link leaked into rels')
})

test('PptxExporter builds valid PresentationML package and honors split strategies & overflow pagination', async () => {
  const ir = makeRichSampleIR()
  const result = await officeExporterRegistry.exportDocument('pptx', ir, { slideSplit: 'auto' })
  assert.equal(result.mimeType, 'application/vnd.openxmlformats-officedocument.presentationml.presentation')
  assert.match(result.filename, /\.pptx$/)

  const entries = parseZipArchive(result.buffer)
  assertPythonZipAndXmlValid(result.buffer)

  for (const required of [
    '[Content_Types].xml',
    '_rels/.rels',
    'docProps/core.xml',
    'docProps/app.xml',
    'ppt/presentation.xml',
    'ppt/_rels/presentation.xml.rels',
    'ppt/presProps.xml',
    'ppt/viewProps.xml',
    'ppt/tableStyles.xml',
    'ppt/theme/theme1.xml',
    'ppt/slideMasters/slideMaster1.xml',
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    'ppt/slideLayouts/slideLayout1.xml',
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    'ppt/slideLayouts/slideLayout2.xml',
    'ppt/slideLayouts/_rels/slideLayout2.xml.rels',
    'ppt/slides/slide1.xml',
    'ppt/slides/_rels/slide1.xml.rels',
  ]) {
    assert.ok(entries.has(required), `Missing required pptx part: ${required}`)
  }

  // Verify native <a:tbl> emitted for tables/inline DB
  const slideXmls = Array.from(entries.entries())
    .filter(([k]) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .map(([, v]) => v.toString('utf8'))
    .join('\n')
  assert.match(slideXmls, /<a:tbl>/)

  // Verify SlideSplitStrategy behavior + pagination
  const splitIR = normalizeDocumentIR({
    title: 'Split Test',
    docId: 'doc-split',
    blocks: [
      { type: 'heading', level: 1, runs: [{ text: 'Section A' }] },
      {
        type: 'bulletList',
        items: Array.from({ length: 9 }, (_, i) => ({ runs: [{ text: `Bullet ${i + 1}` }] })),
      },
      { type: 'horizontalRule' },
      { type: 'heading', level: 2, runs: [{ text: 'Section B' }] },
      { type: 'paragraph', runs: [{ text: 'Body B' }] },
    ],
  })

  const autoModel = buildSlidesPreviewModel(splitIR, 'auto')
  // Has horizontalRule -> splits into Title + Section A (paginated 2 slides) + Section B = 4 slides
  assert.equal(autoModel.slides[0].kind, 'title')
  assert.ok(autoModel.slides.some((s) => s.title.includes('(cont.)')), 'Expected overflow continuation slide')

  const headingsModel = buildSlidesPreviewModel(splitIR, 'headings')
  assert.equal(headingsModel.slides.filter((s) => s.title.startsWith('Section')).length, 3) // Section A, Section A (cont.), Section B

  const dividersModel = buildSlidesPreviewModel(splitIR, 'dividers')
  assert.equal(dividersModel.slides[1].title, 'Section A')
  assert.equal(dividersModel.slides[3].title, 'Section B')

  // Empty inlineDatabase (columns: [], rows: []) must not emit an empty <a:tbl>
  const emptyDbIR = normalizeDocumentIR({
    title: 'Empty DB Deck',
    docId: 'doc-empty-db',
    blocks: [
      { type: 'heading', level: 1, runs: [{ text: 'Empty Referenced DB' }] },
      { type: 'inlineDatabase', databaseId: 'db-empty-ref', title: 'Empty Ref' },
    ],
    inlineDatabases: [
      { id: 'db-empty-ref', title: 'Empty Ref', columns: [], rows: [] },
      { id: 'db-empty-unref', title: 'Empty Unref', columns: [], rows: [] },
    ],
  })
  const emptyDbResult = await officeExporterRegistry.exportDocument('pptx', emptyDbIR)
  assertPythonZipAndXmlValid(emptyDbResult.buffer)
  const emptyDbEntries = parseZipArchive(emptyDbResult.buffer)
  const emptyDbSlideXmls = Array.from(emptyDbEntries.entries())
    .filter(([k]) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .map(([, v]) => v.toString('utf8'))
    .join('\n')
  assert.ok(!emptyDbSlideXmls.includes('<a:tbl>'), 'Empty inlineDatabase must not emit <a:tbl>')
})

test('XlsxExporter builds valid SpreadsheetML package with formula neutralization, types, freeze panes, and fallback', async () => {
  const ir = makeRichSampleIR()
  const result = await officeExporterRegistry.exportDocument('xlsx', ir)
  assert.equal(result.mimeType, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.match(result.filename, /\.xlsx$/)

  const entries = parseZipArchive(result.buffer)
  assertPythonZipAndXmlValid(result.buffer)

  for (const required of [
    '[Content_Types].xml',
    '_rels/.rels',
    'docProps/core.xml',
    'docProps/app.xml',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
    'xl/styles.xml',
    'xl/sharedStrings.xml',
    'xl/worksheets/sheet1.xml',
  ]) {
    assert.ok(entries.has(required), `Missing required xlsx part: ${required}`)
  }

  const sheetXml = entries.get('xl/worksheets/sheet1.xml').toString('utf8')
  const sstXml = entries.get('xl/sharedStrings.xml').toString('utf8')
  assert.ok(!sheetXml.includes('<f>'), 'XLSX must never emit <f> formula nodes')
  assert.match(sheetXml, /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/)
  assert.match(sheetXml, /<autoFilter ref="A1:E5"\/>/)
  assert.match(sheetXml, /<c r="B2" t="n" s="0"><v>5<\/v><\/c>/)
  assert.match(sheetXml, /<c r="C2" t="b" s="0"><v>1<\/v><\/c>/)
  assert.match(sstXml, /&apos;=cmd\|&apos;\/C calc&apos;!A0/)
  assert.match(sstXml, /&apos;\+1/)
  assert.match(sstXml, /&apos;-1/)
  assert.match(sstXml, /&apos;@SUM\(A1:A2\)/)
  assert.match(sstXml, /&apos;\t=HYPERLINK/)
  assert.match(sstXml, /&apos;  \+cmd/)

  // Fallback to doc table when no inlineDatabases exist
  const tableOnlyIR = normalizeDocumentIR({
    title: 'Table Fallback',
    docId: 'doc-tbl',
    blocks: [
      {
        type: 'table',
        rows: [
          { cells: [{ isHeader: true, runs: [{ text: 'ColA' }] }] },
          { cells: [{ runs: [{ text: '=1+1' }] }] },
        ],
      },
    ],
  })
  const fallbackRes = await officeExporterRegistry.exportDocument('xlsx', tableOnlyIR)
  assertPythonZipAndXmlValid(fallbackRes.buffer)
  const fallbackSst = parseZipArchive(fallbackRes.buffer).get('xl/sharedStrings.xml').toString('utf8')
  assert.match(fallbackSst, /&apos;=1\+1/)

  // Multi-database sheet deduplication & databaseId filtering
  const multiDbIR = normalizeDocumentIR({
    title: 'Multi DB',
    docId: 'doc-multi',
    inlineDatabases: [
      { id: 'db-1', title: 'Same Name', columns: [{ id: 'c1', name: 'A', type: 'text' }], rows: [{ c1: 'v1' }] },
      { id: 'db-2', title: 'Same Name', columns: [{ id: 'c1', name: 'B', type: 'text' }], rows: [{ c1: 'v2' }] },
    ],
  })
  const allDbRes = await officeExporterRegistry.exportDocument('xlsx', multiDbIR)
  assertPythonZipAndXmlValid(allDbRes.buffer)
  const wbXml = parseZipArchive(allDbRes.buffer).get('xl/workbook.xml').toString('utf8')
  assert.match(wbXml, /name="Same Name"/)
  assert.match(wbXml, /name="Same Name \(2\)"/)

  const singleDbRes = await officeExporterRegistry.exportDocument('xlsx', multiDbIR, { databaseId: 'db-2' })
  assertPythonZipAndXmlValid(singleDbRes.buffer)
  const singleEntries = parseZipArchive(singleDbRes.buffer)
  assert.ok(singleEntries.has('xl/worksheets/sheet1.xml'))
  assert.ok(!singleEntries.has('xl/worksheets/sheet2.xml'))
})

test('renderWordPreviewHtml emits CSP-locked zero-script escaped Print-Layout HTML', () => {
  const ir = makeRichSampleIR()
  const html = renderWordPreviewHtml(ir)

  assert.match(
    html,
    /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https: http:;"\/>/,
  )
  assert.ok(!/<script\b/i.test(html), 'Preview HTML must contain zero <script> tags')
  assert.ok(!/javascript:/i.test(html), 'Preview HTML must strip javascript: URLs')
  assert.ok(!/data:image\/svg\+xml/i.test(html), 'Preview HTML must block data:image/svg+xml')
  assert.match(html, /Blocked unsafe image/)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(html, /rel="noopener noreferrer"/)
  assert.match(html, /class="word-sheet"/)
  assert.match(html, /Sprint Tasks/)

  const xssAttrIR = normalizeDocumentIR({
    title: '"><img src=x onerror=alert(1)>',
    docId: 'doc-xss',
    blocks: [{ type: 'image', src: 'https://example.com/a.png', alt: '" onload="alert(1)' }],
  })
  const xssHtml = renderWordPreviewHtml(xssAttrIR)
  assert.ok(!xssHtml.includes('<img src=x onerror='), 'Unescaped tag injection in title')
  assert.ok(!xssHtml.includes('" onload="alert(1)'), 'Unescaped attribute injection in alt')
})
