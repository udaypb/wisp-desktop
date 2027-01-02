import { deflateRawSync } from 'node:zlib'
import { escapeXml } from './security.js'

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

export function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

/**
 * Validates that a ZIP entry path is a clean relative POSIX path:
 * - No NUL bytes
 * - No backslashes or Windows drive prefixes
 * - No leading or trailing slashes
 * - No empty segments, '.', or '..' segments
 */
export function validateZipEntryPath(entryPath: string): string {
  if (typeof entryPath !== 'string' || entryPath.length === 0) {
    throw new Error('ZIP entry path must be a non-empty string')
  }
  if (entryPath.includes('\0')) {
    throw new Error(`ZIP entry path contains NUL byte: ${entryPath}`)
  }
  if (entryPath.includes('\\')) {
    throw new Error(`ZIP entry path must use POSIX '/' separators: ${entryPath}`)
  }
  if (/^[A-Za-z]:/.test(entryPath)) {
    throw new Error(`ZIP entry path must not contain a drive letter: ${entryPath}`)
  }
  if (entryPath.startsWith('/') || entryPath.endsWith('/')) {
    throw new Error(`ZIP entry path must be relative without leading/trailing '/': ${entryPath}`)
  }
  const segments = entryPath.split('/')
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new Error(`ZIP entry path contains invalid segment '${seg}': ${entryPath}`)
    }
  }
  return entryPath
}

interface ZipEntry {
  path: string
  pathBuf: Buffer
  uncompressed: Buffer
  compressed: Buffer
  method: 0 | 8
  crc: number
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getUTCFullYear()))
  const month = date.getUTCMonth() + 1
  const day = date.getUTCDate()
  const hours = date.getUTCHours()
  const minutes = date.getUTCMinutes()
  const seconds = Math.floor(date.getUTCSeconds() / 2)

  const dosTime = (hours << 11) | (minutes << 5) | seconds
  const dosDate = ((year - 1980) << 9) | (month << 5) | day
  return { dosTime, dosDate }
}

/**
 * Pure TypeScript zero-dependency PKZIP builder using node:zlib deflateRawSync + CRC32.
 * Emits standard STORED (0) / DEFLATED (8) entries with UTF-8 flag (0x0800) and no data-descriptor quirks.
 */
export class ZipBuilder {
  private readonly entries: ZipEntry[] = []
  private readonly seenPaths = new Set<string>()
  private readonly seenPathsLower = new Set<string>()

  addFile(entryPath: string, content: Buffer | string): this {
    const validPath = validateZipEntryPath(entryPath)
    if (this.seenPaths.has(validPath) || this.seenPathsLower.has(validPath.toLowerCase())) {
      throw new Error(`Duplicate ZIP entry path: ${validPath}`)
    }
    this.seenPaths.add(validPath)
    this.seenPathsLower.add(validPath.toLowerCase())

    const uncompressed = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')
    const crc = crc32(uncompressed)
    const deflated = uncompressed.length > 0 ? deflateRawSync(uncompressed) : uncompressed
    const useDeflate = uncompressed.length > 0 && deflated.length < uncompressed.length
    const compressed = useDeflate ? deflated : uncompressed
    const method: 0 | 8 = useDeflate ? 8 : 0

    this.entries.push({
      path: validPath,
      pathBuf: Buffer.from(validPath, 'utf8'),
      uncompressed,
      compressed,
      method,
      crc,
    })
    return this
  }

  build(timestamp: Date = new Date()): Buffer {
    const { dosTime, dosDate } = toDosTimeDate(timestamp)
    const localChunks: Buffer[] = []
    const centralChunks: Buffer[] = []
    let offset = 0

    for (const entry of this.entries) {
      const localHeader = Buffer.alloc(30)
      localHeader.writeUInt32LE(0x04034b50, 0) // Local file header signature
      localHeader.writeUInt16LE(20, 4) // Version needed to extract (2.0)
      localHeader.writeUInt16LE(0x0800, 6) // UTF-8 filename flag
      localHeader.writeUInt16LE(entry.method, 8)
      localHeader.writeUInt16LE(dosTime, 10)
      localHeader.writeUInt16LE(dosDate, 12)
      localHeader.writeUInt32LE(entry.crc >>> 0, 14)
      localHeader.writeUInt32LE(entry.compressed.length >>> 0, 18)
      localHeader.writeUInt32LE(entry.uncompressed.length >>> 0, 22)
      localHeader.writeUInt16LE(entry.pathBuf.length, 26)
      localHeader.writeUInt16LE(0, 28) // Extra field length

      localChunks.push(localHeader, entry.pathBuf, entry.compressed)

      const centralHeader = Buffer.alloc(46)
      centralHeader.writeUInt32LE(0x02014b50, 0) // Central directory header signature
      centralHeader.writeUInt16LE(0x0314, 4) // Version made by (Unix, 2.0)
      centralHeader.writeUInt16LE(20, 6) // Version needed
      centralHeader.writeUInt16LE(0x0800, 8) // UTF-8 flag
      centralHeader.writeUInt16LE(entry.method, 10)
      centralHeader.writeUInt16LE(dosTime, 12)
      centralHeader.writeUInt16LE(dosDate, 14)
      centralHeader.writeUInt32LE(entry.crc >>> 0, 16)
      centralHeader.writeUInt32LE(entry.compressed.length >>> 0, 20)
      centralHeader.writeUInt32LE(entry.uncompressed.length >>> 0, 24)
      centralHeader.writeUInt16LE(entry.pathBuf.length, 28)
      centralHeader.writeUInt16LE(0, 30) // Extra length
      centralHeader.writeUInt16LE(0, 32) // Comment length
      centralHeader.writeUInt16LE(0, 34) // Disk number start
      centralHeader.writeUInt16LE(0, 36) // Internal file attributes
      centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38) // External file attributes
      centralHeader.writeUInt32LE(offset >>> 0, 42) // Relative offset of local header

      centralChunks.push(centralHeader, entry.pathBuf)
      offset += localHeader.length + entry.pathBuf.length + entry.compressed.length
    }

    const centralDirBuf = Buffer.concat(centralChunks)
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0) // End of central directory signature
    eocd.writeUInt16LE(0, 4) // Number of this disk
    eocd.writeUInt16LE(0, 6) // Disk where central directory starts
    eocd.writeUInt16LE(this.entries.length, 8)
    eocd.writeUInt16LE(this.entries.length, 10)
    eocd.writeUInt32LE(centralDirBuf.length >>> 0, 12)
    eocd.writeUInt32LE(offset >>> 0, 16)
    eocd.writeUInt16LE(0, 20) // Comment length

    return Buffer.concat([...localChunks, centralDirBuf, eocd])
  }
}

export const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

/**
 * Generates ECMA-376 docProps/core.xml required by MS Office & SharePoint Online.
 */
export function buildDocPropsCoreXml(opts: {
  title: string
  creator?: string
  createdAt?: string
  modifiedAt?: string
}): string {
  const nowIso = new Date().toISOString()
  const created = opts.createdAt || nowIso
  const modified = opts.modifiedAt || created
  const creator = opts.creator || 'Wisp InSync'
  return [
    XML_DECL,
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    `<dc:title>${escapeXml(opts.title)}</dc:title>`,
    `<dc:creator>${escapeXml(creator)}</dc:creator>`,
    `<cp:lastModifiedBy>${escapeXml(creator)}</cp:lastModifiedBy>`,
    `<dcterms:created xsi:type="dcterms:W3CDTF">${escapeXml(created)}</dcterms:created>`,
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${escapeXml(modified)}</dcterms:modified>`,
    '</cp:coreProperties>',
  ].join('\n')
}

/**
 * Generates ECMA-376 docProps/app.xml required by MS Office & SharePoint Online.
 */
export function buildDocPropsAppXml(opts: {
  application?: string
  slidesCount?: number
}): string {
  const app = opts.application || 'Wisp InSync'
  const slidesNode =
    typeof opts.slidesCount === 'number' ? `<Slides>${Math.max(0, Math.floor(opts.slidesCount))}</Slides>` : ''
  return [
    XML_DECL,
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">',
    `<Application>${escapeXml(app)}</Application>`,
    '<DocSecurity>0</DocSecurity>',
    slidesNode,
    '<ScaleCrop>false</ScaleCrop>',
    '<LinksUpToDate>false</LinksUpToDate>',
    '<SharedDoc>false</SharedDoc>',
    '<HyperlinksChanged>false</HyperlinksChanged>',
    '<AppVersion>16.0000</AppVersion>',
    '</Properties>',
  ].join('\n')
}

