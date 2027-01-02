import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  buildBloomDirectoryIndex,
  chunkDocumentContent,
  induceDynamicCategories,
  type BloomDirectoryIndex,
  type CategoryInductionDocInput,
  type DocumentChunkRecord,
  type DynamicCategorySummary,
} from './graphWispBloom.js'

export type GraphSourceType = 'local_folder' | 'local_files' | 'workspace' | 'mixed'

export type GraphNodeType =
  | 'folder'
  | 'document'
  | 'section'
  | 'chunk'
  | 'category'
  | 'concept'
  | 'entity'
  | 'tag'
  | 'external_ref'
  | 'symbol'
  | 'annotation'

export type GraphEdgeType =
  | 'CONTAINS'
  | 'NEXT_CHUNK'
  | 'CATEGORIZED_AS'
  | 'RELATED_CATEGORY'
  | 'MENTIONS'
  | 'LINKS_TO'
  | 'CO_OCCURS_WITH'
  | 'SHARES_CONCEPT'
  | 'IMPORTS'
  | 'DEFINES'
  | 'DEPENDS_ON'
  | 'CONTRADICTS'
  | 'RELATES_TO'

export type ProvenanceSource = 'deterministic' | 'llm' | 'user'

export interface EvidenceAnchor {
  documentId: string
  documentPath: string
  documentTitle: string
  excerpt: string
  lineStart: number
  lineEnd?: number
  sectionHeading?: string
  pageNumber?: number
  provenance?: ProvenanceSource
  confidence?: number
}

export interface GraphNode {
  id: string
  label: string
  canonicalKey: string
  type: GraphNodeType
  weight: number
  degree: number
  clusterId?: string
  metadata?: Record<string, unknown>
  evidence: EvidenceAnchor[]
}

export interface GraphEdge {
  id: string
  source: string
  target: string
  type: GraphEdgeType
  weight: number
  label?: string
  provenance?: ProvenanceSource
  confidence?: number
  evidence: EvidenceAnchor[]
}

export interface GraphCluster {
  id: string
  label: string
  nodeIds: string[]
  topConcepts: string[]
  summary?: string
}

export interface GraphSummary {
  documentCount: number
  folderCount: number
  nodeCount: number
  edgeCount: number
  categoryCount?: number
  chunkCount?: number
  topConcepts: Array<{ id: string; label: string; score: number; documentCount: number }>
  bridgeConcepts: Array<{ id: string; label: string; documentCount: number }>
}

export interface KnowledgeGraph {
  version: string
  graphId: string
  workspaceId: string
  folderId?: string | null
  name: string
  rootPathLabel: string
  sourceType: GraphSourceType
  sourcePaths?: string[]
  sourceDocumentIds: string[]
  createdAt: string
  updatedAt: string
  buildDurationMs?: number
  chunkCount?: number
  summary: GraphSummary
  nodes: GraphNode[]
  edges: GraphEdge[]
  clusters: GraphCluster[]
  categories?: DynamicCategorySummary[]
}

export type GraphBuildArtifacts = {
  chunks: DocumentChunkRecord[]
  bloomIndex: BloomDirectoryIndex
}

const GRAPH_BUILD_ARTIFACTS = new WeakMap<KnowledgeGraph, GraphBuildArtifacts>()

export function getGraphBuildArtifacts(graph: KnowledgeGraph): GraphBuildArtifacts | undefined {
  return GRAPH_BUILD_ARTIFACTS.get(graph)
}

export interface GraphIndexItem {
  version: string
  graphId: string
  workspaceId: string
  folderId?: string | null
  name: string
  rootPathLabel: string
  sourceType: GraphSourceType
  sourcePaths?: string[]
  sourceDocumentIds: string[]
  createdAt: string
  updatedAt: string
  buildDurationMs?: number
  summary: GraphSummary
  storageKey: string
  origin?: 'graph-wisp' | 'insync-docs'
}

export interface GraphSourceInputDoc {
  documentId?: string
  path: string
  title?: string
  content: string
  absolutePath?: string
}

export interface GraphCurationOverlay {
  graphId: string
  updatedAt: string
  hiddenNodeIds: string[]
  pinnedNodeIds: string[]
  nodePositions: Record<string, { x: number; y: number }>
  mergedAliases: Array<{ fromNodeId: string; toNodeId: string; label?: string; createdAt: string }>
  customNodes: GraphNode[]
  customEdges: GraphEdge[]
}

export type QueryMode = 'search' | 'neighbors' | 'path' | 'summary' | 'context_pack'

export interface GraphQueryRequest {
  mode?: QueryMode
  query?: string
  nodeId?: string
  targetNodeId?: string
  nodeIds?: string[]
  depth?: number
  limit?: number
  tokenBudget?: number
  nodeTypes?: GraphNodeType[]
  edgeTypes?: GraphEdgeType[]
}

export interface GraphQueryResult {
  graphId: string
  mode: QueryMode
  matchedNodes: GraphNode[]
  edges: GraphEdge[]
  neighborNodes: GraphNode[]
  pathNodeIds?: string[]
  contextPack?: string
  estimatedTokens?: number
  summary: GraphSummary
}

const MAX_NODE_EVIDENCE = 8
const MAX_EDGE_EVIDENCE = 5
const MAX_EXCERPT_LENGTH = 200
const MAX_CO_OCCURRENCE_EDGES = 150
const MAX_FILE_BYTES = 4 * 1024 * 1024
const MAX_SCAN_FILES = 1500

const SAFE_GRAPH_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const SECRET_FILENAME_TOKENS = ['secret', 'private', '.key', '.pem', '.env', 'id_rsa', 'id_ed25519']
const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'dist-electron',
  'build',
  'out',
  'release',
  '.next',
  '.nuxt',
  'target',
  '__pycache__',
  '.venv',
  'venv',
  '.cache',
  '.DS_Store',
])

const TEXT_EXTENSIONS = new Set([
  '.md',
  '.markdown',
  '.mdx',
  '.txt',
  '.rst',
  '.org',
  '.json',
  '.yaml',
  '.yml',
  '.toml',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.cts',
  '.py',
  '.swift',
  '.rs',
  '.go',
  '.java',
  '.kt',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.css',
  '.html',
  '.sql',
  '.sh',
])

const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.cts',
  '.py',
  '.swift',
  '.rs',
  '.go',
  '.java',
  '.kt',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
])

const STOPWORDS = new Set([
  'a', 'about', 'above', 'across', 'after', 'again', 'against', 'all', 'almost',
  'alone', 'along', 'already', 'also', 'although', 'always', 'am', 'among', 'an',
  'and', 'another', 'any', 'anybody', 'anyone', 'anything', 'anywhere', 'are',
  'aren', 'arent', 'around', 'as', 'ask', 'at', 'away', 'back', 'be', 'became',
  'because', 'become', 'becomes', 'been', 'before', 'began', 'begin', 'beginning',
  'behind', 'being', 'below', 'beside', 'besides', 'between', 'beyond', 'both',
  'but', 'by', 'can', 'cannot', 'cant', 'could', 'couldn', 'couldnt', 'did',
  'didn', 'didnt', 'do', 'does', 'doesn', 'doesnt', 'doing', 'don', 'done',
  'dont', 'down', 'during', 'each', 'either', 'else', 'empty', 'end', 'enough',
  'etc', 'even', 'ever', 'every', 'everyone', 'everything', 'everywhere',
  'example', 'examples', 'except', 'far', 'few', 'first', 'five', 'for', 'former',
  'formerly', 'four', 'from', 'front', 'full', 'further', 'get', 'gets', 'give',
  'given', 'gives', 'go', 'goes', 'going', 'gone', 'good', 'got', 'great', 'had',
  'hadn', 'hadnt', 'has', 'hasn', 'hasnt', 'have', 'haven', 'havent', 'having',
  'he', 'hence', 'her', 'here', 'hereafter', 'hereby', 'herein', 'hereupon',
  'hers', 'herself', 'him', 'himself', 'his', 'how', 'however', 'http', 'https',
  'i', 'ie', 'if', 'in', 'inc', 'indeed', 'into', 'is', 'isn', 'isnt', 'it',
  'its', 'itself', 'just', 'keep', 'keeps', 'kept', 'know', 'known', 'knows',
  'last', 'latter', 'latterly', 'least', 'less', 'let', 'lets', 'like', 'likely',
  'line', 'lines', 'list', 'made', 'make', 'makes', 'many', 'may', 'maybe', 'me',
  'meanwhile', 'might', 'more', 'moreover', 'most', 'mostly', 'move', 'much',
  'must', 'my', 'myself', 'name', 'namely', 'near', 'need', 'needs', 'neither',
  'never', 'nevertheless', 'new', 'next', 'nine', 'no', 'nobody', 'none',
  'noone', 'nor', 'not', 'note', 'notes', 'nothing', 'now', 'nowhere', 'of',
  'off', 'often', 'on', 'once', 'one', 'only', 'onto', 'or', 'other', 'others',
  'otherwise', 'our', 'ours', 'ourselves', 'out', 'over', 'own', 'page', 'part',
  'per', 'perhaps', 'please', 'put', 'quite', 'rather', 're', 'really', 'regarding',
  'right', 'run', 'runs', 'said', 'same', 'say', 'says', 'second', 'section',
  'see', 'seem', 'seemed', 'seeming', 'seems', 'seen', 'self', 'several', 'shall',
  'she', 'should', 'shouldn', 'shouldnt', 'show', 'shown', 'shows', 'side',
  'since', 'six', 'so', 'some', 'somebody', 'somehow', 'someone', 'something',
  'sometime', 'sometimes', 'somewhere', 'still', 'such', 'take', 'taken', 'takes',
  'ten', 'than', 'that', 'the', 'their', 'theirs', 'them', 'themselves', 'then',
  'thence', 'there', 'thereafter', 'thereby', 'therefore', 'therein', 'thereupon',
  'these', 'they', 'thing', 'things', 'third', 'this', 'those', 'though', 'three',
  'through', 'throughout', 'thru', 'thus', 'to', 'together', 'too', 'top',
  'toward', 'towards', 'true', 'false', 'null', 'undefined', 'two', 'under',
  'unless', 'until', 'up', 'upon', 'us', 'use', 'used', 'using', 'uses', 'value',
  'values', 'various', 'very', 'via', 'want', 'wants', 'was', 'wasn', 'wasnt',
  'way', 'ways', 'we', 'well', 'were', 'weren', 'werent', 'what', 'whatever',
  'when', 'whence', 'whenever', 'where', 'whereafter', 'whereas', 'whereby',
  'wherein', 'whereupon', 'wherever', 'whether', 'which', 'while', 'whither',
  'who', 'whoever', 'whole', 'whom', 'whose', 'why', 'will', 'with', 'within',
  'without', 'won', 'wont', 'would', 'wouldn', 'wouldnt', 'yes', 'yet', 'you',
  'your', 'yours', 'yourself', 'yourselves',
  'const', 'let', 'var', 'function', 'return', 'export', 'import', 'from',
  'default', 'interface', 'type', 'class', 'extends', 'implements', 'async',
  'await', 'void', 'string', 'number', 'boolean', 'object', 'array', 'todo',
  'readme', 'summary', 'overview', 'introduction', 'conclusion', 'details',
])

export function validateGraphId(graphId: string): string {
  if (!SAFE_GRAPH_ID_RE.test(graphId)) {
    throw new Error(`Invalid knowledge graph ID: ${graphId}`)
  }
  return graphId
}

export function stableHash(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193) >>> 0
    h2 ^= (code + (i & 0xff)) & 0xff
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 12)
}

function round4(val: number): number {
  const r = Math.round(val * 10000) / 10000
  return Object.is(r, -0) ? 0 : r
}

export function normalizePath(rawPath: string): string {
  const replaced = rawPath.replaceAll('\\', '/').trim()
  const stack: string[] = []
  for (const part of replaced.split('/')) {
    const trimmed = part.trim()
    if (!trimmed || trimmed === '.') continue
    if (trimmed === '..') {
      if (stack.length > 0) stack.pop()
      continue
    }
    stack.push(trimmed)
  }
  return stack.length > 0 ? stack.join('/') : 'untitled.md'
}

function resolveRelativePath(baseDir: string, target: string): string {
  const cleaned = target.split('#')[0]?.split('?')[0]?.trim() ?? ''
  if (!cleaned) return ''
  if (cleaned.startsWith('/')) return normalizePath(cleaned.slice(1))
  return baseDir ? normalizePath(`${baseDir}/${cleaned}`) : normalizePath(cleaned)
}

export function canonicalizeKey(raw: string): string {
  let cleaned = raw.replace(/^[`"'*_~(\[{<#]+/, '').replace(/[`"'*_~)\]}>.,;:!?#]+$/, '')
  cleaned = cleaned.replace(/\s+/g, ' ').trim().toLowerCase()
  return cleaned
}

function slugify(raw: string): string {
  const slug = raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return slug || 'section'
}

function makeExcerpt(line: string): string {
  const trimmed = line.replace(/\s+/g, ' ').trim()
  if (trimmed.length <= MAX_EXCERPT_LENGTH) return trimmed
  return `${trimmed.slice(0, MAX_EXCERPT_LENGTH - 1)}…`
}

function splitPathParts(p: string) {
  const idx = p.lastIndexOf('/')
  const dirPath = idx === -1 ? '' : p.slice(0, idx)
  const basename = idx === -1 ? p : p.slice(idx + 1)
  const dotIdx = basename.lastIndexOf('.')
  const hasExt = dotIdx > 0
  const basenameNoExt = hasExt ? basename.slice(0, dotIdx) : basename
  const extension = hasExt ? basename.slice(dotIdx).toLowerCase() : ''
  return { dirPath, basename, basenameNoExt, extension }
}

export function isSensitiveFilename(name: string): boolean {
  const lower = name.toLowerCase()
  if (lower === 'local-secrets.json' || lower === 'wisp-mesh-secrets.json') return true
  return SECRET_FILENAME_TOKENS.some((tok) => lower.includes(tok))
}

function readIgnorePatterns(rootDir: string): string[] {
  const patterns: string[] = []
  for (const name of ['.gitignore', '.graphwispignore']) {
    const p = path.join(rootDir, name)
    if (!fs.existsSync(p)) continue
    try {
      const lines = fs.readFileSync(p, 'utf-8').split(/\r?\n/)
      for (const raw of lines) {
        const trimmed = raw.trim()
        if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue
        patterns.push(trimmed.replace(/^\//, '').replace(/\/$/, ''))
      }
    } catch {
      // ignore unreadable ignore file
    }
  }
  return patterns
}

function matchesIgnore(relPath: string, name: string, patterns: string[]): boolean {
  if (IGNORED_DIRS.has(name) || isSensitiveFilename(name)) return true
  for (const pat of patterns) {
    if (!pat) continue
    if (pat === name || pat === relPath) return true
    if (pat.startsWith('*.') && name.endsWith(pat.slice(1))) return true
    if (relPath.startsWith(`${pat}/`)) return true
  }
  return false
}

function findPythonForPdf(): string | null {
  const candidates = [
    process.env.INSYNC_PYTHON,
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3',
    '/Users/udaypb/anaconda3/bin/python3',
    'python3',
    '/usr/bin/python3',
  ].filter(Boolean) as string[]

  for (const bin of candidates) {
    try {
      execFileSync(bin, ['-c', 'import pypdf'], { stdio: 'ignore', timeout: 2500 })
      return bin
    } catch {
      // try next
    }
  }
  return null
}

let cachedPdfPython: string | null | undefined

export function extractPdfText(filePath: string): string {
  if (cachedPdfPython === undefined) {
    cachedPdfPython = findPythonForPdf()
  }
  if (cachedPdfPython) {
    try {
      const script = [
        'import sys, pypdf',
        'reader = pypdf.PdfReader(sys.argv[1])',
        'out = []',
        'for idx, page in enumerate(reader.pages, 1):',
        '    txt = (page.extract_text() or "").strip()',
        '    if txt:',
        '        out.append(f"## Page {idx}\\n<!-- Page {idx} -->\\n{txt}")',
        'print("\\n\\n".join(out))',
      ].join('\n')
      const stdout = execFileSync(cachedPdfPython, ['-c', script, filePath], {
        encoding: 'utf-8',
        maxBuffer: 8 * 1024 * 1024,
        timeout: 15000,
      })
      if (stdout.trim()) return stdout
    } catch {
      // fall through to lightweight fallback
    }
  }

  // Fallback: extract readable ASCII/UTF-8 runs inside PDF text streams
  try {
    const buf = fs.readFileSync(filePath)
    const raw = buf.toString('latin1')
    const matches = raw.match(/\(([^()\\]{4,240})\)/g) ?? []
    const cleaned = matches
      .map((m) => m.slice(1, -1).replace(/[^\x20-\x7E\n]/g, ' ').replace(/\s+/g, ' ').trim())
      .filter((s) => /[a-zA-Z]{3,}/.test(s))
    return cleaned.join('\n')
  } catch {
    return ''
  }
}

export function scanLocalPaths(targets: string[]): {
  documents: GraphSourceInputDoc[]
  sourceType: GraphSourceType
  rootPathLabel: string
  skippedCount: number
} {
  const cleanTargets = Array.from(
    new Set(
      targets
        .map((t) => path.resolve(t))
        .filter((t) => fs.existsSync(t)),
    ),
  )

  if (cleanTargets.length === 0) {
    return { documents: [], sourceType: 'local_files', rootPathLabel: 'Empty Source', skippedCount: 0 }
  }

  const documents: GraphSourceInputDoc[] = []
  let skippedCount = 0
  let dirCount = 0
  let fileCount = 0

  for (const target of cleanTargets) {
    const stat = fs.statSync(target)
    if (stat.isDirectory()) {
      dirCount++
      const ignorePatterns = readIgnorePatterns(target)
      const rootName = path.basename(target) || target
      const stack: string[] = [target]

      while (stack.length > 0 && documents.length < MAX_SCAN_FILES) {
        const currentDir = stack.pop()!
        let entries: fs.Dirent[]
        try {
          entries = fs.readdirSync(currentDir, { withFileTypes: true })
        } catch {
          continue
        }
        entries.sort((a, b) => a.name.localeCompare(b.name))

        for (const entry of entries) {
          if (documents.length >= MAX_SCAN_FILES) break
          const full = path.join(currentDir, entry.name)
          const rel = normalizePath(path.relative(target, full))
          if (entry.name.startsWith('.') && entry.name !== '.graphwisp.md') {
            if (IGNORED_DIRS.has(entry.name) || isSensitiveFilename(entry.name)) {
              skippedCount++
              continue
            }
          }
          if (matchesIgnore(rel, entry.name, ignorePatterns)) {
            skippedCount++
            continue
          }
          if (entry.isSymbolicLink()) continue
          if (entry.isDirectory()) {
            stack.push(full)
            continue
          }
          if (!entry.isFile()) continue

          const ext = path.extname(entry.name).toLowerCase()
          if (!TEXT_EXTENSIONS.has(ext) && ext !== '.pdf') {
            skippedCount++
            continue
          }

          try {
            const fstat = fs.statSync(full)
            if (fstat.size > MAX_FILE_BYTES) {
              skippedCount++
              continue
            }
            const content = ext === '.pdf' ? extractPdfText(full) : fs.readFileSync(full, 'utf-8')
            if (!content.trim()) {
              skippedCount++
              continue
            }
            const relWithPrefix = cleanTargets.length > 1 ? `${rootName}/${rel}` : rel
            documents.push({
              documentId: `file:${stableHash(full)}`,
              path: relWithPrefix,
              absolutePath: full,
              content,
            })
          } catch {
            skippedCount++
          }
        }
      }
    } else if (stat.isFile()) {
      fileCount++
      const name = path.basename(target)
      const ext = path.extname(name).toLowerCase()
      if (isSensitiveFilename(name) || (!TEXT_EXTENSIONS.has(ext) && ext !== '.pdf') || stat.size > MAX_FILE_BYTES) {
        skippedCount++
        continue
      }
      try {
        const content = ext === '.pdf' ? extractPdfText(target) : fs.readFileSync(target, 'utf-8')
        if (!content.trim()) {
          skippedCount++
          continue
        }
        documents.push({
          documentId: `file:${stableHash(target)}`,
          path: name,
          absolutePath: target,
          content,
        })
      } catch {
        skippedCount++
      }
    }
  }

  const sourceType: GraphSourceType =
    dirCount > 0 && fileCount > 0 ? 'mixed' : dirCount > 0 ? 'local_folder' : 'local_files'
  const rootPathLabel =
    cleanTargets.length === 1
      ? cleanTargets[0]
      : `${path.basename(cleanTargets[0])} (+${cleanTargets.length - 1} more)`

  return { documents, sourceType, rootPathLabel, skippedCount }
}

function parseInlineYamlList(raw: string): string[] {
  const trimmed = raw.trim()
  if (!trimmed) return []
  const inner = trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed
  return inner
    .split(',')
    .map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
}

function parseFrontmatter(lines: string[]) {
  if (lines.length < 3 || lines[0]?.trim() !== '---') {
    return {
      bodyStartLine: 0,
      tags: [] as string[],
      categories: [] as string[],
      related: [] as string[],
      title: undefined as string | undefined,
      author: undefined as string | undefined,
    }
  }
  let endIdx = -1
  const maxScan = Math.min(lines.length, 100)
  for (let i = 1; i < maxScan; i++) {
    if (lines[i]?.trim() === '---') {
      endIdx = i
      break
    }
  }
  if (endIdx === -1) {
    return { bodyStartLine: 0, tags: [], categories: [], related: [], title: undefined, author: undefined }
  }

  let title: string | undefined
  let author: string | undefined
  const tags: string[] = []
  const categories: string[] = []
  const related: string[] = []
  let activeList: 'tags' | 'categories' | 'related' | null = null

  for (let i = 1; i < endIdx; i++) {
    const trimmed = lines[i]?.trim() ?? ''
    if (!trimmed || trimmed.startsWith('#')) continue
    if (activeList && trimmed.startsWith('- ')) {
      const val = trimmed.slice(2).trim().replace(/^['"]|['"]$/g, '')
      if (val) {
        if (activeList === 'tags') tags.push(val)
        else if (activeList === 'categories') categories.push(val)
        else related.push(val)
      }
      continue
    }
    const colonIdx = trimmed.indexOf(':')
    if (colonIdx === -1) {
      activeList = null
      continue
    }
    const key = trimmed.slice(0, colonIdx).trim().toLowerCase()
    const rawVal = trimmed.slice(colonIdx + 1).trim()
    const unquoted = rawVal.replace(/^['"]|['"]$/g, '')
    if (key === 'title' && unquoted) {
      title = unquoted
      activeList = null
    } else if (key === 'author' && unquoted) {
      author = unquoted
      activeList = null
    } else if (key === 'tags') {
      if (rawVal) {
        tags.push(...parseInlineYamlList(rawVal))
        activeList = null
      } else {
        activeList = 'tags'
      }
    } else if (key === 'category' || key === 'categories' || key === 'domain' || key === 'topic' || key === 'area') {
      if (rawVal) {
        categories.push(...parseInlineYamlList(rawVal))
        activeList = null
      } else {
        activeList = 'categories'
      }
    } else if (key === 'related') {
      if (rawVal) {
        related.push(...parseInlineYamlList(rawVal))
        activeList = null
      } else {
        activeList = 'related'
      }
    } else {
      activeList = null
    }
  }

  return { bodyStartLine: endIdx + 1, tags, categories, related, title, author }
}

function findFirstH1(lines: string[], startIdx: number): string | undefined {
  let inFence = false
  for (let i = startIdx; i < lines.length; i++) {
    const trimmed = lines[i]?.trim() ?? ''
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const m = trimmed.match(/^#\s+(.+?)\s*#*\s*$/)
    if (m?.[1]) return m[1].trim()
  }
  return undefined
}

function isValidCandidateKey(key: string): boolean {
  if (!key || key.length < 2 || key.length > 64) return false
  if (/^\d+(?:\.\d+)*$/.test(key)) return false
  if (!/[a-zA-Z]/.test(key)) return false
  const tokens = key.split(' ')
  if (tokens.length === 1) {
    const single = tokens[0]!
    if (single.length < 3 && !/^[a-z]{2}$/.test(single)) return false
    if (STOPWORDS.has(single)) return false
  } else {
    if (tokens.every((t) => STOPWORDS.has(t))) return false
    if (tokens.length > 5) return false
    if (STOPWORDS.has(tokens[0]!) || STOPWORDS.has(tokens[tokens.length - 1]!)) return false
  }
  return true
}

function stripMarkdownFormatting(line: string): string {
  return line
    .replace(/```[^`]*```/g, ' ')
    .replace(/`([^`]+)`/g, ' $1 ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, ' $1 ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, ' $1 ')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a: string, b?: string) => ` ${b || a} `)
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s+/, '')
}

type OccurrenceBase = {
  docId: string
  docNodeId: string
  docPath: string
  docTitle: string
  paragraphIndex: number
  lineStart: number
  excerpt: string
  sectionNodeId?: string
  sectionHeading?: string
  pageNumber?: number
}

type CandidateAccumulator = {
  canonicalKey: string
  maxSignalWeight: number
  count: number
  entityVotes: number
  conceptVotes: number
  displayCounts: Record<string, number>
  occurrences: Array<OccurrenceBase & { signalWeight: number; isEntityHint: boolean; displayForm: string }>
  sectionCounts: Record<string, { count: number; evidence: EvidenceAnchor }>
}

function addCandidate(
  accMap: Map<string, CandidateAccumulator>,
  rawSurface: string,
  signalWeight: number,
  isEntityHint: boolean,
  occBase: OccurrenceBase,
  allowTwoCharAcronym = false,
): void {
  const cleaned = rawSurface
    .replace(/^[`"'*_~(\[{<]+/, '')
    .replace(/[`"'*_~)\]}>.,;:!?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return
  const key = canonicalizeKey(cleaned)
  if (!key) return
  if (key.length === 2) {
    if (!allowTwoCharAcronym || !/^[A-Z0-9]{2}$/.test(cleaned)) return
  } else if (!isValidCandidateKey(key)) {
    return
  }

  let acc = accMap.get(key)
  if (!acc) {
    acc = {
      canonicalKey: key,
      maxSignalWeight: signalWeight,
      count: 0,
      entityVotes: 0,
      conceptVotes: 0,
      displayCounts: {},
      occurrences: [],
      sectionCounts: {},
    }
    accMap.set(key, acc)
  }

  if (signalWeight > acc.maxSignalWeight) acc.maxSignalWeight = signalWeight
  acc.count += 1
  if (isEntityHint) acc.entityVotes += 1
  else acc.conceptVotes += 1

  acc.displayCounts[cleaned] = (acc.displayCounts[cleaned] ?? 0) + 1
  if (acc.occurrences.length < 24) {
    acc.occurrences.push({
      ...occBase,
      signalWeight,
      isEntityHint,
      displayForm: cleaned,
    })
  }

  if (occBase.sectionNodeId) {
    const existing = acc.sectionCounts[occBase.sectionNodeId]
    if (existing) {
      existing.count += 1
    } else {
      acc.sectionCounts[occBase.sectionNodeId] = {
        count: 1,
        evidence: {
          documentId: occBase.docId,
          documentPath: occBase.docPath,
          documentTitle: occBase.docTitle,
          excerpt: occBase.excerpt,
          lineStart: occBase.lineStart,
          ...(occBase.sectionHeading ? { sectionHeading: occBase.sectionHeading } : {}),
          ...(occBase.pageNumber ? { pageNumber: occBase.pageNumber } : {}),
          provenance: 'deterministic',
          confidence: 1,
        },
      }
    }
  }
}

const BACKTICK_RE = /`([A-Za-z0-9_.:/-]{2,60})`/g
const IDENT_RE = /\b(?:[A-Z][a-z0-9]+(?:[A-Z][A-Za-z0-9]*)+|[a-z]+(?:[A-Z][A-Za-z0-9]*)+|[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+)\b/g
const CAP_PHRASE_RE = /\b([A-Z][A-Za-z0-9-]*(?:\s+(?:[A-Z][A-Za-z0-9-]*|\d+(?:\.\d+)*)){1,3})\b/g
const ACRONYM_RE = /\b([A-Z]{2,8}(?:\s+\d+(?:\.\d+)*)?)\b/g

function extractCandidatesFromText(
  accMap: Map<string, CandidateAccumulator>,
  text: string,
  baseSignalWeight: number,
  occBase: OccurrenceBase,
): void {
  for (const m of text.matchAll(BACKTICK_RE)) {
    const sym = m[1]
    if (sym && !/^\d+$/.test(sym) && !sym.startsWith('http')) {
      addCandidate(accMap, sym, Math.max(baseSignalWeight, 2.2), true, occBase, false)
    }
  }

  const plain = stripMarkdownFormatting(text)

  for (const m of plain.matchAll(IDENT_RE)) {
    addCandidate(accMap, m[0], Math.max(baseSignalWeight, 2.2), true, occBase, false)
  }
  for (const m of plain.matchAll(CAP_PHRASE_RE)) {
    if (m[1]) addCandidate(accMap, m[1], Math.max(baseSignalWeight, 1.8), true, occBase, false)
  }
  for (const m of plain.matchAll(ACRONYM_RE)) {
    if (m[1]) addCandidate(accMap, m[1], Math.max(baseSignalWeight, 1.8), true, occBase, true)
  }

  const words = plain
    .toLowerCase()
    .split(/[^a-z0-9_-]+/)
    .map((w) => w.replace(/^[_-]+|[_-]+$/g, ''))
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w))

  for (let i = 0; i < words.length; i++) {
    const w1 = words[i]!
    if (STOPWORDS.has(w1)) continue
    addCandidate(accMap, w1, Math.max(baseSignalWeight, 1.0), false, occBase)
    if (i + 1 < words.length) {
      const w2 = words[i + 1]!
      if (w2 && !STOPWORDS.has(w2)) {
        addCandidate(accMap, `${w1} ${w2}`, Math.max(baseSignalWeight, 1.15), false, occBase)
      }
    }
  }
}

function chooseBestDisplayForm(displayCounts: Record<string, number>, fallback: string): string {
  let best = fallback
  let bestCount = -1
  for (const [surface, count] of Object.entries(displayCounts).sort((a, b) => a[0].localeCompare(b[0]))) {
    if (count > bestCount) {
      bestCount = count
      best = surface
    }
  }
  return best
}

function pushBoundedEvidence(target: EvidenceAnchor[], item: EvidenceAnchor, limit: number): void {
  if (target.length >= limit) return
  if (
    target.some(
      (e) =>
        e.documentId === item.documentId &&
        e.lineStart === item.lineStart &&
        e.excerpt === item.excerpt,
    )
  ) {
    return
  }
  target.push(item)
}

function extractCodeImportsAndSymbols(
  lines: string[],
  ext: string,
): {
  imports: Array<{ target: string; line: number; excerpt: string }>
  symbols: Array<{ name: string; kind: string; line: number; excerpt: string }>
} {
  const imports: Array<{ target: string; line: number; excerpt: string }> = []
  const symbols: Array<{ name: string; kind: string; line: number; excerpt: string }> = []
  if (!CODE_EXTENSIONS.has(ext)) return { imports, symbols }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i] ?? ''
    const trimmed = raw.trim()
    const lineNum = i + 1
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) continue

    if (['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.cts'].includes(ext)) {
      const imp = trimmed.match(/^(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/)
      if (imp?.[1]) imports.push({ target: imp[1], line: lineNum, excerpt: makeExcerpt(trimmed) })

      const sym = trimmed.match(/^(?:export\s+)?(?:async\s+)?(function|class|interface|type|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/)
      if (sym?.[1] && sym[2]) {
        symbols.push({ kind: sym[1], name: sym[2], line: lineNum, excerpt: makeExcerpt(trimmed) })
      }
    } else if (ext === '.py') {
      const imp = trimmed.match(/^(?:from\s+([A-Za-z0-9_.]+)\s+import|import\s+([A-Za-z0-9_.]+))/)
      const mod = imp?.[1] || imp?.[2]
      if (mod) imports.push({ target: mod, line: lineNum, excerpt: makeExcerpt(trimmed) })

      const sym = trimmed.match(/^(?:async\s+)?(def|class)\s+([A-Za-z_][A-Za-z0-9_]*)/)
      if (sym?.[1] && sym[2]) {
        symbols.push({ kind: sym[1], name: sym[2], line: lineNum, excerpt: makeExcerpt(trimmed) })
      }
    } else if (['.swift', '.rs', '.go', '.java', '.kt'].includes(ext)) {
      const sym = trimmed.match(/^(?:public\s+|private\s+|internal\s+|pub\s+)?(func|fn|class|struct|enum|protocol|interface|trait)\s+([A-Za-z_][A-Za-z0-9_]*)/)
      if (sym?.[1] && sym[2]) {
        symbols.push({ kind: sym[1], name: sym[2], line: lineNum, excerpt: makeExcerpt(trimmed) })
      }
    }
  }
  return { imports, symbols: symbols.slice(0, 24) }
}

export function buildKnowledgeGraph(buildInput: {
  graphId?: string
  workspaceId?: string
  folderId?: string | null
  name?: string
  rootPathLabel?: string
  sourceType?: GraphSourceType
  sourcePaths?: string[]
  documents: GraphSourceInputDoc[]
  maxConceptsPerDoc?: number
  maxTotalConcepts?: number
}): KnowledgeGraph {
  const startedAt = Date.now()
  const maxConceptsPerDoc = Math.max(1, Math.min(50, Math.floor(buildInput.maxConceptsPerDoc ?? 12)))
  const maxTotalConcepts = Math.max(1, Math.min(350, Math.floor(buildInput.maxTotalConcepts ?? 90)))
  const workspaceId = buildInput.workspaceId || 'local-graphwisp'
  const folderId = buildInput.folderId ?? null
  const name = (buildInput.name || 'Knowledge Graph').trim() || 'Knowledge Graph'
  const rootPathLabel = buildInput.rootPathLabel || name
  const sourceType: GraphSourceType = buildInput.sourceType ?? 'local_folder'

  const parsedDocsRaw = (buildInput.documents ?? []).map((doc) => {
    const p = normalizePath(doc.path || 'untitled.md')
    const { dirPath, basename, basenameNoExt, extension } = splitPathParts(p)
    const content = String(doc.content || '')
    const lines = content.replace(/\r\n/g, '\n').split('\n')
    const fm = parseFrontmatter(lines)
    const h1 = findFirstH1(lines, fm.bodyStartLine)
    const docTitleTrimmed = typeof doc.title === 'string' ? doc.title.trim() : ''
    const title = fm.title || docTitleTrimmed || h1 || basenameNoExt || p
    const documentId = doc.documentId?.trim() || `local:${p}`
    return {
      documentId,
      nodeId: `doc:${documentId}`,
      path: p,
      absolutePath: doc.absolutePath,
      dirPath,
      basename,
      basenameNoExt,
      extension,
      title,
      content,
      lines,
      bodyStartLine: fm.bodyStartLine,
      frontmatterTags: fm.tags,
      frontmatterCategories: fm.categories,
      frontmatterAuthor: fm.author,
      frontmatterRelated: fm.related,
    }
  })

  parsedDocsRaw.sort((a, b) => a.path.localeCompare(b.path) || a.documentId.localeCompare(b.documentId))
  const seenIds = new Set<string>()
  const docs = parsedDocsRaw.filter((d) => {
    if (seenIds.has(d.documentId)) return false
    seenIds.add(d.documentId)
    return true
  })

  const graphId = buildInput.graphId?.trim()
    ? validateGraphId(buildInput.graphId.trim())
    : `kg_${stableHash(
        JSON.stringify({
          workspaceId,
          folderId,
          name,
          rootPathLabel,
          sourceType,
          docs: docs.map((d) => ({ id: d.documentId, path: d.path, hash: stableHash(d.content) })),
        }),
      )}`

  const nowIso = new Date().toISOString()
  const nodeMap = new Map<string, GraphNode>()
  const edgeMap = new Map<string, GraphEdge>()

  function upsertNode(node: GraphNode): GraphNode {
    const existing = nodeMap.get(node.id)
    if (!existing) {
      nodeMap.set(node.id, node)
      return node
    }
    if (node.weight > existing.weight) existing.weight = node.weight
    if (node.metadata) existing.metadata = { ...(existing.metadata ?? {}), ...node.metadata }
    for (const ev of node.evidence ?? []) {
      pushBoundedEvidence(existing.evidence, ev, MAX_NODE_EVIDENCE)
    }
    return existing
  }

  function upsertEdge(
    source: string,
    target: string,
    type: GraphEdgeType,
    weight: number,
    evidence?: EvidenceAnchor,
    label?: string,
  ): void {
    const eid = `edge:${type}:${source}->${target}`
    const boundedW = round4(Math.max(0, Math.min(1, weight)))
    const existing = edgeMap.get(eid)
    if (!existing) {
      const edge: GraphEdge = {
        id: eid,
        source,
        target,
        type,
        weight: boundedW,
        provenance: 'deterministic',
        confidence: 1,
        evidence: [],
        ...(label !== undefined ? { label } : {}),
      }
      if (evidence) pushBoundedEvidence(edge.evidence, evidence, MAX_EDGE_EVIDENCE)
      edgeMap.set(eid, edge)
      return
    }
    if (boundedW > existing.weight) existing.weight = boundedW
    if (label && !existing.label) existing.label = label
    if (evidence) pushBoundedEvidence(existing.evidence, evidence, MAX_EDGE_EVIDENCE)
  }

  const docByPath = new Map<string, (typeof docs)[number]>()
  const docByBase = new Map<string, (typeof docs)[number]>()
  const docByTitle = new Map<string, (typeof docs)[number]>()
  for (const d of docs) {
    docByPath.set(d.path.toLowerCase(), d)
    if (!docByBase.has(d.basenameNoExt.toLowerCase())) docByBase.set(d.basenameNoExt.toLowerCase(), d)
    if (!docByTitle.has(d.title.toLowerCase())) docByTitle.set(d.title.toLowerCase(), d)
  }

  function resolveDocTarget(fromDoc: (typeof docs)[number], rawTarget: string) {
    const stripped = rawTarget.split('#')[0]?.split('?')[0]?.trim() ?? ''
    if (!stripped) return undefined
    const rel = resolveRelativePath(fromDoc.dirPath, stripped).toLowerCase()
    const candidates = [
      rel,
      `${rel}.md`,
      `${rel}.markdown`,
      `${rel}.ts`,
      `${rel}.tsx`,
      `${rel}.py`,
      `${rel.replace(/\.js$/, '.ts')}`,
      `${rel.replace(/\.js$/, '.tsx')}`,
      stripped.toLowerCase(),
      `${stripped.toLowerCase()}.md`,
    ]
    for (const c of candidates) {
      const hit = docByPath.get(c)
      if (hit) return hit
    }
    const baseNoExt = splitPathParts(stripped).basenameNoExt.toLowerCase()
    return docByBase.get(baseNoExt) ?? docByTitle.get(stripped.toLowerCase())
  }

  // 1. Folder hierarchy nodes
  const folderDocCounts = new Map<string, number>()
  for (const doc of docs) {
    if (!doc.dirPath) continue
    let accum = ''
    for (const seg of doc.dirPath.split('/')) {
      accum = accum ? `${accum}/${seg}` : seg
      folderDocCounts.set(accum, (folderDocCounts.get(accum) ?? 0) + 1)
    }
  }

  for (const [folderPath, count] of Array.from(folderDocCounts.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    const segments = folderPath.split('/')
    const folderNodeId = `folder:${folderPath}`
    upsertNode({
      id: folderNodeId,
      label: segments[segments.length - 1]!,
      canonicalKey: folderPath.toLowerCase(),
      type: 'folder',
      weight: round4(Math.min(1, 0.5 + count * 0.05)),
      degree: 0,
      metadata: { path: folderPath, documentCount: count },
      evidence: [],
    })
    if (segments.length > 1) {
      const parentPath = segments.slice(0, -1).join('/')
      upsertEdge(`folder:${parentPath}`, folderNodeId, 'CONTAINS', 1.0)
    }
  }

  // 2. Document nodes
  for (const doc of docs) {
    const bodyLine = doc.lines[doc.bodyStartLine] ?? doc.title
    upsertNode({
      id: doc.nodeId,
      label: doc.title,
      canonicalKey: doc.path.toLowerCase(),
      type: 'document',
      weight: 0.85,
      degree: 0,
      metadata: {
        path: doc.path,
        extension: doc.extension,
        ...(doc.absolutePath ? { absolutePath: doc.absolutePath } : {}),
        ...(doc.frontmatterTags.length > 0 ? { tags: doc.frontmatterTags } : {}),
      },
      evidence: [
        {
          documentId: doc.documentId,
          documentPath: doc.path,
          documentTitle: doc.title,
          excerpt: makeExcerpt(bodyLine),
          lineStart: doc.bodyStartLine + 1,
          provenance: 'deterministic',
          confidence: 1,
        },
      ],
    })
    if (doc.dirPath) {
      upsertEdge(`folder:${doc.dirPath}`, doc.nodeId, 'CONTAINS', 1.0, {
        documentId: doc.documentId,
        documentPath: doc.path,
        documentTitle: doc.title,
        excerpt: doc.path,
        lineStart: 1,
        provenance: 'deterministic',
        confidence: 1,
      })
    }
  }

  // 3. Per-doc parsing: frontmatter, headings/sections, links, wikilinks, tags, code symbols, text candidates
  const docCandidates = new Map<string, Map<string, CandidateAccumulator>>()

  for (const doc of docs) {
    const accMap = new Map<string, CandidateAccumulator>()
    docCandidates.set(doc.documentId, accMap)
    const tagSet = new Set<string>()

    for (const rawTag of doc.frontmatterTags) {
      const tagKey = canonicalizeKey(rawTag.replace(/^#/, ''))
      if (!tagKey) continue
      tagSet.add(tagKey)
      const tagNodeId = `tag:${tagKey}`
      const ev: EvidenceAnchor = {
        documentId: doc.documentId,
        documentPath: doc.path,
        documentTitle: doc.title,
        excerpt: `tags: ${rawTag}`,
        lineStart: 1,
        provenance: 'deterministic',
        confidence: 1,
      }
      upsertNode({
        id: tagNodeId,
        label: `#${tagKey}`,
        canonicalKey: tagKey,
        type: 'tag',
        weight: 0.65,
        degree: 0,
        evidence: [ev],
      })
      upsertEdge(doc.nodeId, tagNodeId, 'MENTIONS', 0.8, ev, 'frontmatter tag')
    }

    if (doc.frontmatterAuthor) {
      const authorKey = canonicalizeKey(doc.frontmatterAuthor)
      if (authorKey) {
        const authorNodeId = `entity:${authorKey}`
        const ev: EvidenceAnchor = {
          documentId: doc.documentId,
          documentPath: doc.path,
          documentTitle: doc.title,
          excerpt: `author: ${doc.frontmatterAuthor}`,
          lineStart: 1,
          provenance: 'deterministic',
          confidence: 1,
        }
        upsertNode({
          id: authorNodeId,
          label: doc.frontmatterAuthor,
          canonicalKey: authorKey,
          type: 'entity',
          weight: 0.7,
          degree: 0,
          evidence: [ev],
        })
        upsertEdge(doc.nodeId, authorNodeId, 'MENTIONS', 0.8, ev, 'author')
      }
    }

    for (const relTarget of doc.frontmatterRelated) {
      const resolved = resolveDocTarget(doc, relTarget)
      const ev: EvidenceAnchor = {
        documentId: doc.documentId,
        documentPath: doc.path,
        documentTitle: doc.title,
        excerpt: `related: ${relTarget}`,
        lineStart: 1,
        provenance: 'deterministic',
        confidence: 1,
      }
      if (resolved && resolved.nodeId !== doc.nodeId) {
        upsertEdge(doc.nodeId, resolved.nodeId, 'LINKS_TO', 0.9, ev, 'related')
      } else if (!resolved) {
        const extKey = canonicalizeKey(relTarget)
        if (extKey) {
          const extId = `ext:${stableHash(extKey)}`
          upsertNode({
            id: extId,
            label: relTarget,
            canonicalKey: extKey,
            type: 'external_ref',
            weight: 0.45,
            degree: 0,
            evidence: [ev],
          })
          upsertEdge(doc.nodeId, extId, 'LINKS_TO', 0.6, ev, 'related')
        }
      }
    }

    // Code imports & symbols
    const codeParsed = extractCodeImportsAndSymbols(doc.lines, doc.extension)
    for (const imp of codeParsed.imports) {
      const resolved = resolveDocTarget(doc, imp.target)
      const ev: EvidenceAnchor = {
        documentId: doc.documentId,
        documentPath: doc.path,
        documentTitle: doc.title,
        excerpt: imp.excerpt,
        lineStart: imp.line,
        provenance: 'deterministic',
        confidence: 1,
      }
      if (resolved && resolved.nodeId !== doc.nodeId) {
        upsertEdge(doc.nodeId, resolved.nodeId, 'IMPORTS', 0.92, ev, 'imports')
      }
    }
    for (const sym of codeParsed.symbols) {
      const symKey = canonicalizeKey(sym.name)
      if (!symKey) continue
      const symId = `symbol:${doc.documentId}:${sym.name}`
      const ev: EvidenceAnchor = {
        documentId: doc.documentId,
        documentPath: doc.path,
        documentTitle: doc.title,
        excerpt: sym.excerpt,
        lineStart: sym.line,
        provenance: 'deterministic',
        confidence: 1,
      }
      upsertNode({
        id: symId,
        label: sym.name,
        canonicalKey: symKey,
        type: 'symbol',
        weight: 0.68,
        degree: 0,
        metadata: { kind: sym.kind, path: doc.path, ...(doc.absolutePath ? { absolutePath: doc.absolutePath } : {}) },
        evidence: [ev],
      })
      upsertEdge(doc.nodeId, symId, 'DEFINES', 0.9, ev, sym.kind)
    }

    // Title candidates
    const titleOcc: OccurrenceBase = {
      docId: doc.documentId,
      docNodeId: doc.nodeId,
      docPath: doc.path,
      docTitle: doc.title,
      paragraphIndex: 0,
      lineStart: doc.bodyStartLine + 1,
      excerpt: makeExcerpt(doc.title),
    }
    extractCandidatesFromText(accMap, doc.title, 3.0, titleOcc)
    if (doc.title.split(/\s+/).length >= 2) {
      addCandidate(accMap, doc.title, 3.0, true, titleOcc)
    }

    const seenSectionSlugs = new Map<string, number>()
    let currentSection: { nodeId: string; title: string; level: number } | null = null
    let currentPageNumber: number | undefined
    let inFence = false
    let paragraphIndex = 1
    let prevBlank = true

    for (let i = doc.bodyStartLine; i < doc.lines.length; i++) {
      const rawLine = doc.lines[i] ?? ''
      const lineNum = i + 1
      const trimmed = rawLine.trim()

      const pageMatch = trimmed.match(/^<!--\s*Page\s+(\d+)\s*-->$/)
      if (pageMatch?.[1]) {
        currentPageNumber = Number.parseInt(pageMatch[1], 10)
        continue
      }

      if (/^(```|~~~)/.test(trimmed)) {
        inFence = !inFence
        continue
      }

      if (!trimmed) {
        if (!prevBlank) {
          paragraphIndex += 1
          prevBlank = true
        }
        continue
      }
      prevBlank = false

      if (inFence) {
        for (const m of rawLine.matchAll(IDENT_RE)) {
          const occ: OccurrenceBase = {
            docId: doc.documentId,
            docNodeId: doc.nodeId,
            docPath: doc.path,
            docTitle: doc.title,
            paragraphIndex,
            lineStart: lineNum,
            excerpt: makeExcerpt(rawLine),
            ...(currentSection ? { sectionNodeId: currentSection.nodeId, sectionHeading: currentSection.title } : {}),
            ...(currentPageNumber ? { pageNumber: currentPageNumber } : {}),
          }
          addCandidate(accMap, m[0], 2.2, true, occ)
        }
        continue
      }

      const hMatch = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
      if (hMatch?.[1] && hMatch[2]) {
        const level = hMatch[1].length
        const headingText = hMatch[2].trim()
        paragraphIndex += 1

        if (level <= 2) {
          const baseSlug = slugify(headingText)
          const count = (seenSectionSlugs.get(baseSlug) ?? 0) + 1
          seenSectionSlugs.set(baseSlug, count)
          const uniqueSlug = count === 1 ? baseSlug : `${baseSlug}-${count}`
          const secNodeId = `sec:${doc.documentId}#${uniqueSlug}`
          currentSection = { nodeId: secNodeId, title: headingText, level }
          const secEv: EvidenceAnchor = {
            documentId: doc.documentId,
            documentPath: doc.path,
            documentTitle: doc.title,
            sectionHeading: headingText,
            excerpt: makeExcerpt(trimmed),
            lineStart: lineNum,
            ...(currentPageNumber ? { pageNumber: currentPageNumber } : {}),
            provenance: 'deterministic',
            confidence: 1,
          }
          upsertNode({
            id: secNodeId,
            label: headingText,
            canonicalKey: `${doc.path.toLowerCase()}#${uniqueSlug}`,
            type: 'section',
            weight: level === 1 ? 0.8 : 0.7,
            degree: 0,
            metadata: {
              path: doc.path,
              headingLevel: level,
              ...(doc.absolutePath ? { absolutePath: doc.absolutePath } : {}),
            },
            evidence: [secEv],
          })
          upsertEdge(doc.nodeId, secNodeId, 'CONTAINS', 1.0, secEv)
        }

        const occBase: OccurrenceBase = {
          docId: doc.documentId,
          docNodeId: doc.nodeId,
          docPath: doc.path,
          docTitle: doc.title,
          paragraphIndex,
          lineStart: lineNum,
          excerpt: makeExcerpt(trimmed),
          ...(currentSection ? { sectionNodeId: currentSection.nodeId, sectionHeading: currentSection.title } : {}),
          ...(currentPageNumber ? { pageNumber: currentPageNumber } : {}),
        }
        extractCandidatesFromText(accMap, headingText, 3.0, occBase)
        const words = headingText.split(/\s+/)
        if (words.length >= 2 && words.length <= 5) {
          addCandidate(accMap, headingText, 3.0, false, occBase)
        }
        continue
      }

      // Markdown links
      for (const linkM of rawLine.matchAll(/(?<!!)\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
        const linkLabel = (linkM[1] ?? '').trim()
        const target = (linkM[2] ?? '').trim()
        if (!target || target.startsWith('#')) continue
        const ev: EvidenceAnchor = {
          documentId: doc.documentId,
          documentPath: doc.path,
          documentTitle: doc.title,
          excerpt: makeExcerpt(rawLine),
          lineStart: lineNum,
          ...(currentSection ? { sectionHeading: currentSection.title } : {}),
          ...(currentPageNumber ? { pageNumber: currentPageNumber } : {}),
          provenance: 'deterministic',
          confidence: 1,
        }
        if (/^(?:https?:|mailto:)/i.test(target)) {
          const extKey = canonicalizeKey(target)
          const extId = `ext:${stableHash(extKey)}`
          upsertNode({
            id: extId,
            label: linkLabel || target,
            canonicalKey: extKey,
            type: 'external_ref',
            weight: 0.4,
            degree: 0,
            metadata: { path: target },
            evidence: [ev],
          })
          upsertEdge(doc.nodeId, extId, 'LINKS_TO', 0.7, ev, linkLabel || 'link')
        } else {
          const resolved = resolveDocTarget(doc, target)
          if (resolved && resolved.nodeId !== doc.nodeId) {
            upsertEdge(doc.nodeId, resolved.nodeId, 'LINKS_TO', 0.95, ev, linkLabel || 'link')
          } else if (!resolved) {
            const extKey = canonicalizeKey(target)
            const extId = `ext:${stableHash(extKey)}`
            upsertNode({
              id: extId,
              label: linkLabel || target,
              canonicalKey: extKey,
              type: 'external_ref',
              weight: 0.4,
              degree: 0,
              metadata: { path: target, brokenLocalLink: true },
              evidence: [ev],
            })
            upsertEdge(doc.nodeId, extId, 'LINKS_TO', 0.65, ev, linkLabel || 'link')
          }
        }
      }

      // [[Wikilinks]]
      for (const wikiM of rawLine.matchAll(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g)) {
        const target = (wikiM[1] ?? '').trim()
        const alias = wikiM[2]?.trim()
        if (!target) continue
        const ev: EvidenceAnchor = {
          documentId: doc.documentId,
          documentPath: doc.path,
          documentTitle: doc.title,
          excerpt: makeExcerpt(rawLine),
          lineStart: lineNum,
          ...(currentSection ? { sectionHeading: currentSection.title } : {}),
          ...(currentPageNumber ? { pageNumber: currentPageNumber } : {}),
          provenance: 'deterministic',
          confidence: 1,
        }
        const resolved = resolveDocTarget(doc, target)
        if (resolved && resolved.nodeId !== doc.nodeId) {
          upsertEdge(doc.nodeId, resolved.nodeId, 'LINKS_TO', 0.95, ev, alias || target)
        } else if (!resolved) {
          const extKey = canonicalizeKey(target)
          const extId = `ext:${stableHash(extKey)}`
          upsertNode({
            id: extId,
            label: alias || target,
            canonicalKey: extKey,
            type: 'external_ref',
            weight: 0.45,
            degree: 0,
            metadata: { path: target, brokenLocalLink: true },
            evidence: [ev],
          })
          upsertEdge(doc.nodeId, extId, 'LINKS_TO', 0.7, ev, alias || target)
        }
      }

      // Inline #tags
      const lineWithoutCode = rawLine.replace(/`[^`]*`/g, ' ')
      for (const tagM of lineWithoutCode.matchAll(/(?:^|[\s(])#([A-Za-z][A-Za-z0-9_-]{1,40})\b/g)) {
        const tagKey = tagM[1]!.toLowerCase()
        tagSet.add(tagKey)
        const tagNodeId = `tag:${tagKey}`
        const ev: EvidenceAnchor = {
          documentId: doc.documentId,
          documentPath: doc.path,
          documentTitle: doc.title,
          excerpt: makeExcerpt(rawLine),
          lineStart: lineNum,
          ...(currentSection ? { sectionHeading: currentSection.title } : {}),
          ...(currentPageNumber ? { pageNumber: currentPageNumber } : {}),
          provenance: 'deterministic',
          confidence: 1,
        }
        upsertNode({
          id: tagNodeId,
          label: `#${tagKey}`,
          canonicalKey: tagKey,
          type: 'tag',
          weight: 0.65,
          degree: 0,
          evidence: [ev],
        })
        upsertEdge(doc.nodeId, tagNodeId, 'MENTIONS', 0.75, ev, 'tag')
      }

      const occBody: OccurrenceBase = {
        docId: doc.documentId,
        docNodeId: doc.nodeId,
        docPath: doc.path,
        docTitle: doc.title,
        paragraphIndex,
        lineStart: lineNum,
        excerpt: makeExcerpt(rawLine),
        ...(currentSection ? { sectionNodeId: currentSection.nodeId, sectionHeading: currentSection.title } : {}),
        ...(currentPageNumber ? { pageNumber: currentPageNumber } : {}),
      }
      extractCandidatesFromText(accMap, rawLine, 1.0, occBody)
    }

    const dNode = nodeMap.get(doc.nodeId)
    if (dNode && tagSet.size > 0) {
      dNode.metadata = { ...(dNode.metadata ?? {}), tags: Array.from(tagSet).sort() }
    }
  }

  // 4. Corpus-level TF-IDF scoring
  const totalDocs = Math.max(1, docs.length)
  type GlobalTerm = {
    canonicalKey: string
    df: number
    corpusScore: number
    entityVotes: number
    conceptVotes: number
    displayCounts: Record<string, number>
    docScores: Record<string, number>
  }
  const globalTerms = new Map<string, GlobalTerm>()

  for (const doc of docs) {
    const accMap = docCandidates.get(doc.documentId)!
    for (const [key, acc] of accMap.entries()) {
      let g = globalTerms.get(key)
      if (!g) {
        g = {
          canonicalKey: key,
          df: 0,
          corpusScore: 0,
          entityVotes: 0,
          conceptVotes: 0,
          displayCounts: {},
          docScores: {},
        }
        globalTerms.set(key, g)
      }
      g.df += 1
      g.entityVotes += acc.entityVotes
      g.conceptVotes += acc.conceptVotes
      for (const [surf, cnt] of Object.entries(acc.displayCounts)) {
        g.displayCounts[surf] = (g.displayCounts[surf] ?? 0) + cnt
      }
    }
  }

  for (const doc of docs) {
    const accMap = docCandidates.get(doc.documentId)!
    for (const [key, acc] of accMap.entries()) {
      const g = globalTerms.get(key)!
      const tf = 1.0 + Math.log(acc.count)
      const idf = 1.0 + Math.log((totalDocs + 1.0) / (g.df + 1.0))
      const score = tf * idf * acc.maxSignalWeight
      g.docScores[doc.documentId] = score
      g.corpusScore += score
    }
  }

  // 5. Select top concepts + bridge concepts
  const bridgeKeys = Array.from(globalTerms.values())
    .filter((item) => item.df >= 2)
    .sort((a, b) => b.df - a.df || b.corpusScore - a.corpusScore || a.canonicalKey.localeCompare(b.canonicalKey))
    .map((item) => item.canonicalKey)

  const candidatePool = new Set<string>()
  for (const doc of docs) {
    const accMap = docCandidates.get(doc.documentId)!
    const ranked = Array.from(accMap.keys()).sort(
      (a, b) =>
        (globalTerms.get(b)?.docScores[doc.documentId] ?? 0) -
          (globalTerms.get(a)?.docScores[doc.documentId] ?? 0) || a.localeCompare(b),
    )
    for (const k of ranked.slice(0, maxConceptsPerDoc)) {
      candidatePool.add(k)
    }
  }

  const selectedKeysOrdered: string[] = []
  const selectedKeySet = new Set<string>()

  for (const key of bridgeKeys) {
    if (selectedKeysOrdered.length >= maxTotalConcepts) break
    if (!selectedKeySet.has(key)) {
      selectedKeySet.add(key)
      selectedKeysOrdered.push(key)
    }
  }

  const remainingRanked = Array.from(candidatePool)
    .filter((k) => !selectedKeySet.has(k))
    .sort((a, b) => (globalTerms.get(b)!.corpusScore - globalTerms.get(a)!.corpusScore) || a.localeCompare(b))

  for (const key of remainingRanked) {
    if (selectedKeysOrdered.length >= maxTotalConcepts) break
    selectedKeySet.add(key)
    selectedKeysOrdered.push(key)
  }

  const maxCorpusScore = Math.max(1e-6, ...selectedKeysOrdered.map((k) => globalTerms.get(k)?.corpusScore ?? 0))
  const selectedNodeIdByKey = new Map<string, string>()

  for (const key of selectedKeysOrdered) {
    const g = globalTerms.get(key)!
    const nodeType: GraphNodeType = g.entityVotes > g.conceptVotes ? 'entity' : 'concept'
    const nodeId = `${nodeType}:${key}`
    selectedNodeIdByKey.set(key, nodeId)
    const displayLabel = chooseBestDisplayForm(g.displayCounts, key)
    const normalizedWeight = round4(Math.min(1, Math.max(0.05, g.corpusScore / maxCorpusScore)))

    const evidence: EvidenceAnchor[] = []
    for (const doc of docs) {
      const acc = docCandidates.get(doc.documentId)?.get(key)
      if (!acc) continue
      for (const occ of acc.occurrences) {
        pushBoundedEvidence(
          evidence,
          {
            documentId: occ.docId,
            documentPath: occ.docPath,
            documentTitle: occ.docTitle,
            excerpt: occ.excerpt,
            lineStart: occ.lineStart,
            ...(occ.sectionHeading ? { sectionHeading: occ.sectionHeading } : {}),
            ...(occ.pageNumber ? { pageNumber: occ.pageNumber } : {}),
            provenance: 'deterministic',
            confidence: 1,
          },
          MAX_NODE_EVIDENCE,
        )
      }
    }

    upsertNode({
      id: nodeId,
      label: displayLabel,
      canonicalKey: key,
      type: nodeType,
      weight: normalizedWeight,
      degree: 0,
      metadata: { documentCount: g.df },
      evidence,
    })

    for (const doc of docs) {
      const acc = docCandidates.get(doc.documentId)?.get(key)
      if (!acc) continue
      const docScore = g.docScores[doc.documentId] ?? 0
      const accKeys = Array.from(docCandidates.get(doc.documentId)?.keys() ?? [])
      const maxDocScore = Math.max(1e-6, ...accKeys.map((k) => globalTerms.get(k)?.docScores[doc.documentId] ?? 0))
      const mentionWeight = round4(Math.max(0.15, Math.min(1, docScore / maxDocScore)))

      for (const occ of acc.occurrences.slice(0, MAX_EDGE_EVIDENCE)) {
        upsertEdge(
          doc.nodeId,
          nodeId,
          'MENTIONS',
          mentionWeight,
          {
            documentId: occ.docId,
            documentPath: occ.docPath,
            documentTitle: occ.docTitle,
            excerpt: occ.excerpt,
            lineStart: occ.lineStart,
            ...(occ.sectionHeading ? { sectionHeading: occ.sectionHeading } : {}),
            ...(occ.pageNumber ? { pageNumber: occ.pageNumber } : {}),
            provenance: 'deterministic',
            confidence: 1,
          },
          nodeType,
        )
      }

      for (const [secNodeId, secInfo] of Object.entries(acc.sectionCounts)) {
        upsertEdge(
          secNodeId,
          nodeId,
          'MENTIONS',
          round4(Math.min(1, 0.5 + secInfo.count * 0.15)),
          secInfo.evidence,
          'section mention',
        )
      }
    }
  }

  // 6. CO_OCCURS_WITH edges
  const conceptParaCounts = new Map<string, number>()
  const coOccurMap = new Map<string, { kA: string; kB: string; count: number; evidence: EvidenceAnchor[] }>()

  for (const doc of docs) {
    const accMap = docCandidates.get(doc.documentId)!
    const byParagraph = new Map<number, { keys: Set<string>; sampleOcc: Map<string, CandidateAccumulator['occurrences'][number]> }>()
    for (const key of selectedKeysOrdered) {
      const acc = accMap.get(key)
      if (!acc) continue
      const seenParas = new Set<number>()
      for (const occ of acc.occurrences) {
        if (!seenParas.has(occ.paragraphIndex)) {
          seenParas.add(occ.paragraphIndex)
          conceptParaCounts.set(key, (conceptParaCounts.get(key) ?? 0) + 1)
        }
        let bucket = byParagraph.get(occ.paragraphIndex)
        if (!bucket) {
          bucket = { keys: new Set(), sampleOcc: new Map() }
          byParagraph.set(occ.paragraphIndex, bucket)
        }
        bucket.keys.add(key)
        if (!bucket.sampleOcc.has(key)) bucket.sampleOcc.set(key, occ)
      }
    }

    for (const bucket of byParagraph.values()) {
      const sorted = Array.from(bucket.keys).sort()
      for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
          const kA = sorted[i]!
          const kB = sorted[j]!
          const pairKey = `${kA}\u0000${kB}`
          let rec = coOccurMap.get(pairKey)
          if (!rec) {
            rec = { kA, kB, count: 0, evidence: [] }
            coOccurMap.set(pairKey, rec)
          }
          rec.count += 1
          const occA = bucket.sampleOcc.get(kA)
          if (occA) {
            pushBoundedEvidence(
              rec.evidence,
              {
                documentId: occA.docId,
                documentPath: occA.docPath,
                documentTitle: occA.docTitle,
                excerpt: occA.excerpt,
                lineStart: occA.lineStart,
                ...(occA.sectionHeading ? { sectionHeading: occA.sectionHeading } : {}),
                ...(occA.pageNumber ? { pageNumber: occA.pageNumber } : {}),
                provenance: 'deterministic',
                confidence: 1,
              },
              MAX_EDGE_EVIDENCE,
            )
          }
        }
      }
    }
  }

  const coCandidates: Array<{ nodeA: string; nodeB: string; weight: number; evidence: EvidenceAnchor[] }> = []
  for (const rec of coOccurMap.values()) {
    const nodeA = selectedNodeIdByKey.get(rec.kA)
    const nodeB = selectedNodeIdByKey.get(rec.kB)
    if (!nodeA || !nodeB || rec.count < 1) continue
    const pA = Math.max(1, conceptParaCounts.get(rec.kA) ?? 1)
    const pB = Math.max(1, conceptParaCounts.get(rec.kB) ?? 1)
    const association = rec.count / Math.sqrt(pA * pB)
    const strength = Math.min(1, rec.count / 3)
    const weight = round4(0.5 * association + 0.5 * strength)
    if (weight >= 0.25) {
      coCandidates.push({ nodeA, nodeB, weight, evidence: rec.evidence })
    }
  }

  coCandidates.sort((a, b) => b.weight - a.weight || a.nodeA.localeCompare(b.nodeA) || a.nodeB.localeCompare(b.nodeB))
  for (const item of coCandidates.slice(0, MAX_CO_OCCURRENCE_EDGES)) {
    if (item.evidence.length === 0) {
      upsertEdge(item.nodeA, item.nodeB, 'CO_OCCURS_WITH', item.weight, undefined, 'co-occurs')
    } else {
      for (const ev of item.evidence) {
        upsertEdge(item.nodeA, item.nodeB, 'CO_OCCURS_WITH', item.weight, ev, 'co-occurs')
      }
    }
  }

  // 7. SHARES_CONCEPT edges
  const docSelectedMap = new Map<string, Map<string, number>>()
  for (const doc of docs) {
    const vec = new Map<string, number>()
    const accMap = docCandidates.get(doc.documentId)!
    for (const key of selectedKeysOrdered) {
      if (accMap.has(key)) vec.set(key, globalTerms.get(key)!.docScores[doc.documentId] ?? 1.0)
    }
    docSelectedMap.set(doc.documentId, vec)
  }

  for (let i = 0; i < docs.length; i++) {
    for (let j = i + 1; j < docs.length; j++) {
      const docA = docs[i]!
      const docB = docs[j]!
      const vecA = docSelectedMap.get(docA.documentId)!
      const vecB = docSelectedMap.get(docB.documentId)!
      const sharedKeys: string[] = []
      let dot = 0
      let normA = 0
      let normB = 0
      for (const [k, wA] of vecA.entries()) {
        normA += wA * wA
        const wB = vecB.get(k)
        if (wB !== undefined) {
          sharedKeys.push(k)
          dot += wA * wB
        }
      }
      for (const wB of vecB.values()) normB += wB * wB
      if (sharedKeys.length < 2) continue
      const unionSize = vecA.size + vecB.size - sharedKeys.length
      const jaccard = unionSize > 0 ? sharedKeys.length / unionSize : 0
      const denom = Math.sqrt(normA) * Math.sqrt(normB)
      const cosine = denom > 0 ? dot / denom : 0
      if (Math.max(jaccard, cosine) < 0.15) continue

      sharedKeys.sort((a, b) => (globalTerms.get(b)!.corpusScore - globalTerms.get(a)!.corpusScore) || a.localeCompare(b))
      const sharedLabels = sharedKeys.map((k) => nodeMap.get(selectedNodeIdByKey.get(k) ?? '')?.label ?? k)
      const weight = round4(Math.min(1, Math.max(jaccard, cosine)))
      const label = sharedLabels.slice(0, 3).join(', ')

      upsertEdge(
        docA.nodeId,
        docB.nodeId,
        'SHARES_CONCEPT',
        weight,
        {
          documentId: docA.documentId,
          documentPath: docA.path,
          documentTitle: docA.title,
          excerpt: `Shared concepts with ${docB.title}: ${sharedLabels.slice(0, 5).join(', ')}`,
          lineStart: docA.bodyStartLine + 1,
          provenance: 'deterministic',
          confidence: 1,
        },
        label,
      )
      upsertEdge(
        docA.nodeId,
        docB.nodeId,
        'SHARES_CONCEPT',
        weight,
        {
          documentId: docB.documentId,
          documentPath: docB.path,
          documentTitle: docB.title,
          excerpt: `Shared concepts with ${docA.title}: ${sharedLabels.slice(0, 5).join(', ')}`,
          lineStart: docB.bodyStartLine + 1,
          provenance: 'deterministic',
          confidence: 1,
        },
        label,
      )
    }
  }

  // 8. Chunking & Dynamic On-the-Fly Categories (domain-agnostic) + Bloom Index
  const allChunks: DocumentChunkRecord[] = []
  const chunksById = new Map<string, DocumentChunkRecord>()
  const docToChunkIds = new Map<string, string[]>()
  const docToConceptIds = new Map<string, string[]>()

  for (const doc of docs) {
    const docChunks = chunkDocumentContent({
      documentId: doc.documentId,
      documentPath: doc.path,
      documentTitle: doc.title,
      content: doc.content,
    })
    docToChunkIds.set(doc.documentId, docChunks.map((c) => c.id))
    for (const ch of docChunks) {
      allChunks.push(ch)
      chunksById.set(ch.id, ch)
    }
    const cIds: string[] = []
    const accMap = docCandidates.get(doc.documentId)!
    for (const key of selectedKeysOrdered) {
      if (accMap.has(key)) {
        const nid = selectedNodeIdByKey.get(key)
        if (nid) cIds.push(nid)
      }
    }
    docToConceptIds.set(doc.documentId, cIds)
  }

  const catInputs: CategoryInductionDocInput[] = docs.map((doc) => {
    const accMap = docCandidates.get(doc.documentId)!
    const termWeights: Record<string, number> = {}
    const termDisplay: Record<string, string> = {}
    for (const [k, acc] of accMap.entries()) {
      const score = globalTerms.get(k)?.docScores[doc.documentId] ?? acc.count
      termWeights[k] = score
      termDisplay[k] = chooseBestDisplayForm(acc.displayCounts, k)
    }
    const dirSegments = doc.dirPath.split('/').filter(Boolean)
    return {
      documentId: doc.documentId,
      nodeId: doc.nodeId,
      path: doc.path,
      title: doc.title,
      explicitCategories: doc.frontmatterCategories,
      folderSegment: dirSegments[dirSegments.length - 1],
      termWeights,
      termDisplay,
      chunkIds: docToChunkIds.get(doc.documentId) ?? [],
    }
  })

  const { categories, docCategoryIds } = induceDynamicCategories({
    docs: catInputs,
    conceptNodes: selectedKeysOrdered
      .map((k) => nodeMap.get(selectedNodeIdByKey.get(k) ?? ''))
      .filter((n): n is GraphNode => Boolean(n))
      .map((n) => ({ id: n.id, label: n.label, canonicalKey: n.canonicalKey, weight: n.weight })),
    docToConceptIds,
    chunksById,
  })

  // Emit dynamic category nodes & CATEGORIZED_AS / RELATED_CATEGORY edges
  for (const cat of categories) {
    const catDocSet = new Set(cat.docIds)
    const sampleEv: EvidenceAnchor[] = []
    for (const doc of docs) {
      if (!catDocSet.has(doc.documentId)) continue
      const dNode = nodeMap.get(doc.nodeId)
      if (dNode?.evidence[0]) sampleEv.push(dNode.evidence[0])
      if (sampleEv.length >= MAX_NODE_EVIDENCE) break
    }
    upsertNode({
      id: cat.id,
      label: cat.label,
      canonicalKey: cat.slug,
      type: 'category',
      weight: round4(Math.min(1, 0.58 + cat.docIds.length * 0.04)),
      degree: 0,
      clusterId: undefined,
      metadata: {
        slug: cat.slug,
        source: cat.source,
        documentCount: cat.docIds.length,
        chunkCount: cat.chunkIds.length,
        topTerms: cat.topTerms,
        coherenceScore: cat.coherenceScore,
      },
      evidence: sampleEv,
    })

    for (const did of cat.docIds) {
      const doc = docs.find((d) => d.documentId === did)
      if (!doc) continue
      const dNode = nodeMap.get(doc.nodeId)
      const catNames = docCategoryIds.get(did) ?? []
      if (dNode) {
        dNode.metadata = {
          ...(dNode.metadata ?? {}),
          categoryIds: catNames,
          chunkCount: (docToChunkIds.get(did) ?? []).length,
        }
      }
      // Keep CATEGORIZED_AS lower weight (0.55) than LINKS_TO/IMPORTS (0.9-0.95) so direct code/doc shortest paths win
      upsertEdge(doc.nodeId, cat.id, 'CATEGORIZED_AS', 0.55, dNode?.evidence[0], cat.source)
    }

    for (const peerCatId of cat.relatedCategoryIds) {
      if (cat.id < peerCatId) {
        upsertEdge(cat.id, peerCatId, 'RELATED_CATEGORY', 0.48, undefined, 'related topic')
      }
    }
  }

  // Emit explicit chunk nodes into graph.nodes when bounded (<= 320 chunks);
  // larger corpora (up to 100k–200k docs) keep all chunks in sharded chunks/ + BloomDirectoryIndex.
  const INLINE_CHUNK_NODE_LIMIT = 320
  if (allChunks.length <= INLINE_CHUNK_NODE_LIMIT) {
    for (const ch of allChunks) {
      const docNodeId = `doc:${ch.documentId}`
      const chEv: EvidenceAnchor = {
        documentId: ch.documentId,
        documentPath: ch.documentPath,
        documentTitle: ch.documentTitle,
        excerpt: makeExcerpt(ch.summary || ch.text),
        lineStart: ch.lineStart,
        lineEnd: ch.lineEnd,
        ...(ch.sectionHeading ? { sectionHeading: ch.sectionHeading } : {}),
        provenance: 'deterministic',
        confidence: 1,
      }
      upsertNode({
        id: ch.id,
        label: `${ch.documentTitle} · §${ch.chunkIndex + 1}`,
        canonicalKey: ch.id,
        type: 'chunk',
        weight: round4(Math.min(0.75, 0.4 + ch.tokenCount / 1000)),
        degree: 0,
        metadata: {
          documentId: ch.documentId,
          path: ch.documentPath,
          chunkIndex: ch.chunkIndex,
          lineStart: ch.lineStart,
          lineEnd: ch.lineEnd,
          tokenCount: ch.tokenCount,
          keyTerms: ch.keyTerms,
          categoryIds: ch.categoryIds,
        },
        evidence: [chEv],
      })
      upsertEdge(docNodeId, ch.id, 'CONTAINS', 0.85, chEv, `chunk ${ch.chunkIndex + 1}`)
      if (ch.nextChunkId && chunksById.has(ch.nextChunkId)) {
        upsertEdge(ch.id, ch.nextChunkId, 'NEXT_CHUNK', 0.65, chEv, 'next')
      }
    }
  }

  const bloomIndex = buildBloomDirectoryIndex({
    graphId,
    categories,
    chunks: allChunks,
  })

  const built = finalizeGraphObject({
    version: '1.0',
    graphId,
    workspaceId,
    folderId,
    name,
    rootPathLabel,
    sourceType,
    sourcePaths: buildInput.sourcePaths,
    sourceDocumentIds: docs.map((d) => d.documentId),
    createdAt: nowIso,
    updatedAt: nowIso,
    buildDurationMs: Date.now() - startedAt,
    chunkCount: allChunks.length,
    categories,
    nodes: Array.from(nodeMap.values()),
    edges: Array.from(edgeMap.values()),
    topConceptsInput: selectedKeysOrdered
      .map((key) => {
        const nid = selectedNodeIdByKey.get(key)
        const node = nid ? nodeMap.get(nid) : undefined
        const g = globalTerms.get(key)
        return node && g ? { id: node.id, label: node.label, score: round4(g.corpusScore), documentCount: g.df } : null
      })
      .filter((x): x is { id: string; label: string; score: number; documentCount: number } => Boolean(x)),
  })
  GRAPH_BUILD_ARTIFACTS.set(built, { chunks: allChunks, bloomIndex })
  return built
}

function finalizeGraphObject(params: {
  version: string
  graphId: string
  workspaceId: string
  folderId: string | null
  name: string
  rootPathLabel: string
  sourceType: GraphSourceType
  sourcePaths?: string[]
  sourceDocumentIds: string[]
  createdAt: string
  updatedAt: string
  buildDurationMs?: number
  chunkCount?: number
  categories?: DynamicCategorySummary[]
  nodes: GraphNode[]
  edges: GraphEdge[]
  topConceptsInput?: Array<{ id: string; label: string; score: number; documentCount: number }>
}): KnowledgeGraph {
  const nodeMap = new Map<string, GraphNode>()
  for (const n of params.nodes) {
    nodeMap.set(n.id, { ...n, degree: 0 })
  }

  const edges = params.edges
    .filter((e) => nodeMap.has(e.source) && nodeMap.has(e.target) && e.source !== e.target)
    .sort((a, b) => a.id.localeCompare(b.id))

  for (const e of edges) {
    nodeMap.get(e.source)!.degree += 1
    nodeMap.get(e.target)!.degree += 1
  }

  const nodes = Array.from(nodeMap.values()).sort((a, b) => a.id.localeCompare(b.id))

  // Clusters via connected components (ignoring folder containment and category taxonomy edges
  // so structural clusters and emergent categories stay distinct rather than collapsing).
  const adjacency = new Map<string, Set<string>>()
  for (const n of nodes) adjacency.set(n.id, new Set())
  for (const e of edges) {
    if (e.type === 'CONTAINS' && e.source.startsWith('folder:')) continue
    if (e.type === 'CATEGORIZED_AS' || e.type === 'RELATED_CATEGORY') continue
    adjacency.get(e.source)?.add(e.target)
    adjacency.get(e.target)?.add(e.source)
  }

  const visited = new Set<string>()
  const rawComponents: string[][] = []
  for (const n of nodes) {
    if (n.type === 'folder' || n.type === 'category' || visited.has(n.id)) continue
    const comp: string[] = []
    const queue = [n.id]
    visited.add(n.id)
    while (queue.length > 0) {
      const curr = queue.shift()!
      comp.push(curr)
      for (const nxt of Array.from(adjacency.get(curr) ?? []).sort()) {
        if (!visited.has(nxt)) {
          visited.add(nxt)
          queue.push(nxt)
        }
      }
    }
    rawComponents.push(comp)
  }

  for (const n of nodes) {
    if (n.type !== 'folder') continue
    let attached = false
    for (const e of edges) {
      if (e.type === 'CONTAINS' && e.source === n.id) {
        for (const comp of rawComponents) {
          if (comp.includes(e.target)) {
            comp.push(n.id)
            attached = true
            break
          }
        }
        if (attached) break
      }
    }
    if (!attached) rawComponents.push([n.id])
  }

  const clusters: GraphCluster[] = rawComponents.map((compIds) => {
    const sortedIds = [...compIds].sort()
    const compNodes = sortedIds.map((id) => nodeMap.get(id)!).filter(Boolean)
    const conceptNodes = compNodes
      .filter((n) => n.type === 'concept' || n.type === 'entity')
      .sort((a, b) => b.weight - a.weight || b.degree - a.degree || a.id.localeCompare(b.id))
    const topConceptsComp = conceptNodes.slice(0, 5).map((n) => n.label)
    const fallback =
      compNodes.find((n) => n.type === 'document') ??
      compNodes.find((n) => n.type === 'folder') ??
      compNodes[0]
    const label = topConceptsComp[0] ?? fallback?.label ?? 'Cluster'
    return {
      id: `cluster_${stableHash(sortedIds.join('|'))}`,
      label,
      nodeIds: sortedIds,
      topConcepts: topConceptsComp,
    }
  })

  clusters.sort((a, b) => b.nodeIds.length - a.nodeIds.length || a.id.localeCompare(b.id))
  for (const c of clusters) {
    for (const nid of c.nodeIds) {
      const node = nodeMap.get(nid)
      if (node) node.clusterId = c.id
    }
  }

  const topConcepts = params.topConceptsInput
    ? [...params.topConceptsInput].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, 10)
    : nodes
        .filter((n) => n.type === 'concept' || n.type === 'entity')
        .sort((a, b) => b.weight - a.weight || b.degree - a.degree)
        .slice(0, 10)
        .map((n) => ({
          id: n.id,
          label: n.label,
          score: n.weight,
          documentCount: Number((n.metadata?.documentCount as number) ?? 1),
        }))

  const bridgeConcepts = (
    params.topConceptsInput
      ? params.topConceptsInput
          .filter((c) => c.documentCount >= 2)
          .map(({ id, label, documentCount }) => ({ id, label, documentCount }))
      : nodes
          .filter((n) => (n.type === 'concept' || n.type === 'entity') && Number(n.metadata?.documentCount ?? 0) >= 2)
          .map((n) => ({
            id: n.id,
            label: n.label,
            documentCount: Number(n.metadata?.documentCount ?? 2),
          }))
  )
    .sort((a, b) => b.documentCount - a.documentCount || a.id.localeCompare(b.id))
    .slice(0, 15)

  const categoryNodesCount = nodes.filter((n) => n.type === 'category').length
  const chunkCount = params.chunkCount ?? nodes.filter((n) => n.type === 'chunk').length

  return {
    version: params.version,
    graphId: params.graphId,
    workspaceId: params.workspaceId,
    folderId: params.folderId,
    name: params.name,
    rootPathLabel: params.rootPathLabel,
    sourceType: params.sourceType,
    ...(params.sourcePaths ? { sourcePaths: params.sourcePaths } : {}),
    sourceDocumentIds: params.sourceDocumentIds,
    createdAt: params.createdAt,
    updatedAt: params.updatedAt,
    ...(params.buildDurationMs !== undefined ? { buildDurationMs: params.buildDurationMs } : {}),
    ...(chunkCount > 0 ? { chunkCount } : {}),
    summary: {
      documentCount: nodes.filter((n) => n.type === 'document').length,
      folderCount: nodes.filter((n) => n.type === 'folder').length,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      ...(categoryNodesCount > 0 ? { categoryCount: categoryNodesCount } : {}),
      ...(chunkCount > 0 ? { chunkCount } : {}),
      topConcepts,
      bridgeConcepts,
    },
    nodes,
    edges,
    clusters,
    ...(params.categories?.length ? { categories: params.categories } : {}),
  }
}

export function applyCurationOverlay(graph: KnowledgeGraph, overlay: GraphCurationOverlay | null): KnowledgeGraph {
  if (!overlay) return graph
  const hiddenSet = new Set(overlay.hiddenNodeIds ?? [])
  const pinnedSet = new Set(overlay.pinnedNodeIds ?? [])
  const aliasMap = new Map<string, string>()
  for (const m of overlay.mergedAliases ?? []) {
    if (m.fromNodeId && m.toNodeId && m.fromNodeId !== m.toNodeId) {
      aliasMap.set(m.fromNodeId, m.toNodeId)
    }
  }

  const resolveId = (id: string): string => {
    let curr = id
    const seen = new Set<string>()
    while (aliasMap.has(curr) && !seen.has(curr)) {
      seen.add(curr)
      curr = aliasMap.get(curr)!
    }
    return curr
  }

  const mergedNodes = new Map<string, GraphNode>()
  for (const rawNode of [...graph.nodes, ...(overlay.customNodes ?? [])]) {
    const targetId = resolveId(rawNode.id)
    if (hiddenSet.has(targetId) || hiddenSet.has(rawNode.id)) continue
    const pos = overlay.nodePositions?.[targetId]
    const existing = mergedNodes.get(targetId)
    if (!existing) {
      mergedNodes.set(targetId, {
        ...rawNode,
        id: targetId,
        evidence: [...(rawNode.evidence ?? [])],
        metadata: {
          ...(rawNode.metadata ?? {}),
          ...(pinnedSet.has(targetId) ? { pinned: true } : {}),
          ...(pos ? { x: pos.x, y: pos.y } : {}),
        },
      })
    } else {
      existing.weight = Math.max(existing.weight, rawNode.weight)
      for (const ev of rawNode.evidence ?? []) {
        pushBoundedEvidence(existing.evidence, ev, MAX_NODE_EVIDENCE)
      }
      if (rawNode.id !== targetId) {
        const aliases = Array.isArray(existing.metadata?.aliases) ? [...(existing.metadata.aliases as string[])] : []
        if (!aliases.includes(rawNode.label)) aliases.push(rawNode.label)
        existing.metadata = { ...(existing.metadata ?? {}), aliases }
      }
    }
  }

  const mergedEdges = new Map<string, GraphEdge>()
  for (const rawEdge of [...graph.edges, ...(overlay.customEdges ?? [])]) {
    const src = resolveId(rawEdge.source)
    const tgt = resolveId(rawEdge.target)
    if (src === tgt || !mergedNodes.has(src) || !mergedNodes.has(tgt)) continue
    const eid = `edge:${rawEdge.type}:${src}->${tgt}`
    const existing = mergedEdges.get(eid)
    if (!existing) {
      mergedEdges.set(eid, { ...rawEdge, id: eid, source: src, target: tgt, evidence: [...(rawEdge.evidence ?? [])] })
    } else {
      existing.weight = Math.max(existing.weight, rawEdge.weight)
      for (const ev of rawEdge.evidence ?? []) {
        pushBoundedEvidence(existing.evidence, ev, MAX_EDGE_EVIDENCE)
      }
    }
  }

  const overlaid = finalizeGraphObject({
    version: graph.version,
    graphId: graph.graphId,
    workspaceId: graph.workspaceId,
    folderId: graph.folderId ?? null,
    name: graph.name,
    rootPathLabel: graph.rootPathLabel,
    sourceType: graph.sourceType,
    sourcePaths: graph.sourcePaths,
    sourceDocumentIds: graph.sourceDocumentIds,
    createdAt: graph.createdAt,
    updatedAt: graph.updatedAt,
    buildDurationMs: graph.buildDurationMs,
    chunkCount: graph.chunkCount,
    categories: graph.categories,
    nodes: Array.from(mergedNodes.values()),
    edges: Array.from(mergedEdges.values()),
  })
  const artifacts = GRAPH_BUILD_ARTIFACTS.get(graph)
  if (artifacts) GRAPH_BUILD_ARTIFACTS.set(overlaid, artifacts)
  return overlaid
}

function scoreNodeForQuery(node: GraphNode, queryLower: string, tokens: string[]): number {
  const labelLower = node.label.toLowerCase()
  const keyLower = node.canonicalKey.toLowerCase()
  const pathLower = String(node.metadata?.path ?? '').toLowerCase()
  const tagsLower = Array.isArray(node.metadata?.tags) ? (node.metadata.tags as string[]).map((t) => t.toLowerCase()) : []

  let matchScore = 0
  if (labelLower === queryLower || keyLower === queryLower) matchScore += 100
  else if (labelLower.startsWith(queryLower) || keyLower.startsWith(queryLower)) matchScore += 60
  else if (labelLower.includes(queryLower) || keyLower.includes(queryLower)) matchScore += 40
  else if (pathLower.includes(queryLower)) matchScore += 30
  else if (tagsLower.some((t) => t.includes(queryLower))) matchScore += 28

  if (tokens.length > 0) {
    const hits = tokens.filter(
      (tok) => labelLower.includes(tok) || keyLower.includes(tok) || pathLower.includes(tok) || tagsLower.some((t) => t.includes(tok)),
    ).length
    if (hits > 0) matchScore += (hits / tokens.length) * 24
  }

  if (matchScore === 0) {
    for (const ev of node.evidence ?? []) {
      const ex = ev.excerpt.toLowerCase()
      const dt = ev.documentTitle.toLowerCase()
      if (ex.includes(queryLower) || dt.includes(queryLower) || (tokens.length > 0 && tokens.every((t) => ex.includes(t)))) {
        matchScore += 12
        break
      }
    }
  }

  if (matchScore === 0) return 0
  return matchScore + node.weight * 5 + Math.min(5, node.degree * 0.25)
}

export function queryKnowledgeGraph(graph: KnowledgeGraph, req: GraphQueryRequest = {}): GraphQueryResult {
  const mode: QueryMode =
    req.mode && ['search', 'neighbors', 'path', 'summary', 'context_pack'].includes(req.mode)
      ? req.mode
      : req.nodeId && req.targetNodeId
        ? 'path'
        : req.nodeId
          ? 'neighbors'
          : req.query?.trim()
            ? 'search'
            : 'summary'

  const depth = Math.max(1, Math.min(3, Math.floor(req.depth ?? 1)))
  const limit = Math.max(1, Math.min(120, Math.floor(req.limit ?? 25)))
  const nodeTypeSet = req.nodeTypes?.length ? new Set(req.nodeTypes) : null
  const edgeTypeSet = req.edgeTypes?.length ? new Set(req.edgeTypes) : null

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]))
  const allowedEdges = edgeTypeSet ? graph.edges.filter((e) => edgeTypeSet.has(e.type)) : graph.edges

  const adj = new Map<string, Array<{ neighborId: string; edge: GraphEdge }>>()
  for (const e of allowedEdges) {
    if (!adj.has(e.source)) adj.set(e.source, [])
    if (!adj.has(e.target)) adj.set(e.target, [])
    adj.get(e.source)!.push({ neighborId: e.target, edge: e })
    adj.get(e.target)!.push({ neighborId: e.source, edge: e })
  }
  for (const list of adj.values()) {
    list.sort((a, b) => b.edge.weight - a.edge.weight || a.edge.id.localeCompare(b.edge.id))
  }

  const nodeSort = (a: GraphNode, b: GraphNode) => b.weight - a.weight || b.degree - a.degree || a.id.localeCompare(b.id)
  const edgeSort = (a: GraphEdge, b: GraphEdge) => b.weight - a.weight || a.id.localeCompare(b.id)

  if (mode === 'summary') {
    const matched = graph.nodes.filter((n) => !nodeTypeSet || nodeTypeSet.has(n.type)).sort(nodeSort).slice(0, limit)
    const nids = new Set(matched.map((n) => n.id))
    const edges = allowedEdges.filter((e) => nids.has(e.source) && nids.has(e.target)).sort(edgeSort).slice(0, limit)
    return { graphId: graph.graphId, mode, matchedNodes: matched, edges, neighborNodes: [], summary: graph.summary }
  }

  if (mode === 'path') {
    const startNode = req.nodeId ? nodeById.get(req.nodeId) : undefined
    const targetNode = req.targetNodeId ? nodeById.get(req.targetNodeId) : undefined
    if (!startNode || !targetNode) {
      const present = [startNode, targetNode].filter((n): n is GraphNode => Boolean(n))
      return { graphId: graph.graphId, mode, matchedNodes: present, edges: [], neighborNodes: [], pathNodeIds: [], summary: graph.summary }
    }
    if (startNode.id === targetNode.id) {
      return { graphId: graph.graphId, mode, matchedNodes: [startNode], edges: [], neighborNodes: [], pathNodeIds: [startNode.id], summary: graph.summary }
    }

    const visited = new Set([startNode.id])
    const parent = new Map<string, { prevId: string; edge: GraphEdge }>()
    const queue = [startNode.id]
    let found = false
    while (queue.length > 0 && !found) {
      const curr = queue.shift()!
      for (const { neighborId, edge } of adj.get(curr) ?? []) {
        if (visited.has(neighborId)) continue
        const nObj = nodeById.get(neighborId)
        if (!nObj) continue
        if (nodeTypeSet && neighborId !== targetNode.id && !nodeTypeSet.has(nObj.type)) continue
        visited.add(neighborId)
        parent.set(neighborId, { prevId: curr, edge })
        if (neighborId === targetNode.id) {
          found = true
          break
        }
        queue.push(neighborId)
      }
    }

    if (!found) {
      return { graphId: graph.graphId, mode, matchedNodes: [startNode, targetNode], edges: [], neighborNodes: [], pathNodeIds: [], summary: graph.summary }
    }

    const pathNodeIds: string[] = []
    const pathEdges: GraphEdge[] = []
    let cursor: string | undefined = targetNode.id
    while (cursor) {
      pathNodeIds.push(cursor)
      const step = parent.get(cursor)
      if (!step) break
      pathEdges.push(step.edge)
      cursor = step.prevId
    }
    pathNodeIds.reverse()
    pathEdges.reverse()
    const intermediate = pathNodeIds.slice(1, -1).map((id) => nodeById.get(id)!).filter(Boolean).slice(0, limit)
    return {
      graphId: graph.graphId,
      mode,
      matchedNodes: [startNode, targetNode],
      edges: pathEdges.slice(0, limit),
      neighborNodes: intermediate,
      pathNodeIds,
      summary: graph.summary,
    }
  }

  // neighbors / search / context_pack
  let matchedNodes: GraphNode[] = []
  if (mode === 'neighbors' || (mode === 'context_pack' && req.nodeId && !req.query?.trim())) {
    const seed = req.nodeId ? nodeById.get(req.nodeId) : undefined
    if (seed) matchedNodes = [seed]
  } else if (req.nodeIds?.length) {
    matchedNodes = req.nodeIds.map((id) => nodeById.get(id)).filter((n): n is GraphNode => Boolean(n))
  }

  if (matchedNodes.length === 0) {
    const rawQuery = (req.query ?? '').trim()
    const queryLower = rawQuery.toLowerCase()
    const tokens = queryLower.split(/\s+/).filter(Boolean)
    const candidateNodes = graph.nodes.filter((n) => !nodeTypeSet || nodeTypeSet.has(n.type))
    if (rawQuery) {
      matchedNodes = candidateNodes
        .map((n) => ({ score: scoreNodeForQuery(n, queryLower, tokens), node: n }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score || nodeSort(a.node, b.node))
        .slice(0, limit)
        .map((item) => item.node)
    } else {
      matchedNodes = candidateNodes.sort(nodeSort).slice(0, limit)
    }
  }

  const matchedIds = new Set(matchedNodes.map((n) => n.id))
  const visited = new Set(matchedIds)
  const queue: Array<{ id: string; dist: number }> = matchedNodes.map((n) => ({ id: n.id, dist: 0 }))
  const collectedEdges = new Map<string, GraphEdge>()
  const neighborMap = new Map<string, GraphNode>()

  while (queue.length > 0) {
    const { id: currId, dist } = queue.shift()!
    if (dist >= depth) continue
    for (const { neighborId, edge } of adj.get(currId) ?? []) {
      const nObj = nodeById.get(neighborId)
      if (!nObj) continue
      if (!nodeTypeSet || nodeTypeSet.has(nObj.type)) {
        collectedEdges.set(edge.id, edge)
        if (!matchedIds.has(neighborId)) neighborMap.set(neighborId, nObj)
      }
      if (!visited.has(neighborId) && dist + 1 <= depth) {
        visited.add(neighborId)
        queue.push({ id: neighborId, dist: dist + 1 })
      }
    }
  }

  const neighborNodes = Array.from(neighborMap.values()).sort(nodeSort).slice(0, limit)
  const includedIds = new Set([...matchedIds, ...neighborNodes.map((n) => n.id)])
  const edges = Array.from(collectedEdges.values())
    .filter((e) => includedIds.has(e.source) && includedIds.has(e.target))
    .sort(edgeSort)
    .slice(0, limit)

  if (mode === 'context_pack') {
    const tokenBudget = Math.max(300, Math.min(12000, Math.floor(req.tokenBudget ?? 2400)))
    const charBudget = tokenBudget * 4
    const lines: string[] = [
      `# GraphWisp Context Pack: ${graph.name}`,
      `Source: \`${graph.rootPathLabel}\` (${graph.summary.documentCount} docs · ${graph.summary.nodeCount} nodes · ${graph.summary.edgeCount} edges)`,
      '',
      '## Key Nodes',
    ]

    const allRelevant = [...matchedNodes, ...neighborNodes]
    const seenCitations = new Set<string>()
    const evidenceLines: string[] = []

    for (const node of allRelevant.slice(0, 24)) {
      const pathMeta = node.metadata?.path ? ` (\`${String(node.metadata.path)}\`)` : ''
      lines.push(`- **${node.label}** [${node.type}]${pathMeta} · weight=${node.weight}`)
      for (const ev of node.evidence.slice(0, 3)) {
        const citeKey = `${ev.documentPath}:${ev.lineStart}:${ev.excerpt}`
        if (seenCitations.has(citeKey)) continue
        seenCitations.add(citeKey)
        const pageSuffix = ev.pageNumber ? ` p.${ev.pageNumber}` : ''
        const secSuffix = ev.sectionHeading ? ` § ${ev.sectionHeading}` : ''
        evidenceLines.push(`- **[${ev.documentPath}:${ev.lineStart}${pageSuffix}${secSuffix}]**: "${ev.excerpt}"`)
      }
    }

    if (edges.length > 0) {
      lines.push('', '## Connections')
      for (const edge of edges.slice(0, 24)) {
        const src = nodeById.get(edge.source)?.label ?? edge.source
        const tgt = nodeById.get(edge.target)?.label ?? edge.target
        lines.push(`- ${src} —[${edge.type}${edge.label ? `: ${edge.label}` : ''}]→ ${tgt}`)
      }
    }

    if (evidenceLines.length > 0) {
      lines.push('', '## Grounded Citations', ...evidenceLines)
    }

    let contextPack = ''
    for (const line of lines) {
      if (contextPack.length + line.length + 1 > charBudget) break
      contextPack += (contextPack ? '\n' : '') + line
    }

    return {
      graphId: graph.graphId,
      mode,
      matchedNodes,
      edges,
      neighborNodes,
      contextPack,
      estimatedTokens: Math.ceil(contextPack.length / 4),
      summary: graph.summary,
    }
  }

  return {
    graphId: graph.graphId,
    mode,
    matchedNodes,
    edges,
    neighborNodes,
    summary: graph.summary,
  }
}

export function exportGraphMarkdownMOC(graph: KnowledgeGraph, focusNodeId?: string): string {
  const lines: string[] = [
    `# ${graph.name} — Knowledge Map`,
    `> Source: \`${graph.rootPathLabel}\` · ${graph.summary.documentCount} documents · ${graph.summary.nodeCount} nodes · ${graph.summary.edgeCount} edges`,
    '',
  ]

  if (focusNodeId) {
    const res = queryKnowledgeGraph(graph, { mode: 'context_pack', nodeId: focusNodeId, depth: 2, tokenBudget: 6000 })
    if (res.contextPack) return res.contextPack
  }

  if (graph.summary.bridgeConcepts.length > 0) {
    lines.push('## Bridge Concepts')
    for (const b of graph.summary.bridgeConcepts) {
      lines.push(`- [[${b.label}]] (${b.documentCount} docs)`)
    }
    lines.push('')
  }

  lines.push('## Clusters')
  for (const cluster of graph.clusters.slice(0, 16)) {
    lines.push(`### ${cluster.label} (${cluster.nodeIds.length} nodes)`)
    if (cluster.topConcepts.length > 0) {
      lines.push(`Key terms: ${cluster.topConcepts.join(', ')}`)
    }
    const docs = cluster.nodeIds
      .map((id) => graph.nodes.find((n) => n.id === id))
      .filter((n): n is GraphNode => Boolean(n && n.type === 'document'))
    for (const d of docs.slice(0, 20)) {
      lines.push(`- [[${d.label}]] (\`${String(d.metadata?.path ?? d.canonicalKey)}\`)`)
    }
    lines.push('')
  }

  return lines.join('\n')
}

export function exportGraphMermaid(graph: KnowledgeGraph, focusNodeId?: string): string {
  const subset = focusNodeId
    ? queryKnowledgeGraph(graph, { mode: 'neighbors', nodeId: focusNodeId, depth: 1, limit: 30 })
    : queryKnowledgeGraph(graph, { mode: 'summary', limit: 30 })

  const nodes = [...subset.matchedNodes, ...subset.neighborNodes]
  const idMap = new Map<string, string>()
  nodes.forEach((n, idx) => idMap.set(n.id, `N${idx}`))

  const lines = ['flowchart LR']
  for (const n of nodes) {
    const mid = idMap.get(n.id)!
    const safeLabel = n.label.replace(/["\[\]]/g, '')
    lines.push(`  ${mid}["${safeLabel} (${n.type})"]`)
  }
  for (const e of subset.edges) {
    const s = idMap.get(e.source)
    const t = idMap.get(e.target)
    if (s && t) {
      lines.push(`  ${s} -->|${e.type}| ${t}`)
    }
  }
  return lines.join('\n')
}

export async function enrichGraphWithAi(
  graph: KnowledgeGraph,
  options: { apiKey?: string; baseUrl?: string; model?: string },
): Promise<{ graph: KnowledgeGraph; addedEdges: number; rejectedEdges: number; error?: string }> {
  const baseUrl = (options.baseUrl?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '')
  const model = options.model?.trim() || 'gpt-4o-mini'
  const apiKey = options.apiKey?.trim() || ''
  const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost|::1)(:\d+)?/i.test(baseUrl)

  if (!apiKey && !isLocal) {
    return {
      graph,
      addedEdges: 0,
      rejectedEdges: 0,
      error: 'OpenAI API key is required (or point Base URL to a local OpenAI-compatible server like Ollama).',
    }
  }

  const docNodes = graph.nodes.filter((n) => n.type === 'document').slice(0, 12)
  const conceptLabels = graph.nodes
    .filter((n) => n.type === 'concept' || n.type === 'entity' || n.type === 'symbol')
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 45)
  const nodeByLower = new Map<string, GraphNode>()
  for (const n of [...docNodes, ...conceptLabels]) {
    nodeByLower.set(n.label.toLowerCase(), n)
    nodeByLower.set(n.canonicalKey.toLowerCase(), n)
  }

  const snippets = graph.nodes
    .flatMap((n) => n.evidence.map((ev) => ({ node: n.label, ...ev })))
    .slice(0, 30)

  if (snippets.length === 0) {
    return { graph, addedEdges: 0, rejectedEdges: 0 }
  }

  const prompt = [
    'Identify up to 12 high-value semantic relationships between the known entities/documents below.',
    'ONLY use source/target labels from the Known Labels list, and ONLY propose a relationship if you copy a verbatimQuote directly from one of the Evidence Snippets.',
    'Allowed types: DEPENDS_ON, CONTRADICTS, RELATES_TO.',
    'Return strict JSON: { "edges": [{ "source": "...", "target": "...", "type": "DEPENDS_ON|CONTRADICTS|RELATES_TO", "label": "short verb", "verbatimQuote": "exact quote from snippet" }] }',
    '',
    `Known Labels: ${Array.from(new Set([...docNodes, ...conceptLabels].map((n) => n.label))).join(', ')}`,
    '',
    'Evidence Snippets:',
    ...snippets.map((s, i) => `[${i + 1}] (${s.documentPath}:${s.lineStart}) ${s.excerpt}`),
  ].join('\n')

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You extract citation-grounded knowledge graph edges as strict JSON.' },
          { role: 'user', content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(30000),
    })

    const data = (await res.json()) as {
      error?: { message?: string }
      choices?: Array<{ message?: { content?: string } }>
    }
    if (!res.ok || data.error) {
      return { graph, addedEdges: 0, rejectedEdges: 0, error: data.error?.message || `HTTP ${res.status}` }
    }

    const rawContent = data.choices?.[0]?.message?.content ?? '{}'
    const parsed = JSON.parse(rawContent) as {
      edges?: Array<{ source?: string; target?: string; type?: string; label?: string; verbatimQuote?: string }>
    }

    const newEdges: GraphEdge[] = [...graph.edges]
    let addedEdges = 0
    let rejectedEdges = 0

    for (const item of parsed.edges ?? []) {
      const src = item.source ? nodeByLower.get(item.source.trim().toLowerCase()) : undefined
      const tgt = item.target ? nodeByLower.get(item.target.trim().toLowerCase()) : undefined
      const quote = (item.verbatimQuote ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
      const edgeType: GraphEdgeType =
        item.type === 'DEPENDS_ON' || item.type === 'CONTRADICTS' ? item.type : 'RELATES_TO'

      if (!src || !tgt || src.id === tgt.id || quote.length < 8) {
        rejectedEdges++
        continue
      }

      // Quote verification gate: quote must appear in one of our actual evidence snippets
      const matchedSnippet = snippets.find((s) => s.excerpt.replace(/\s+/g, ' ').toLowerCase().includes(quote))
      if (!matchedSnippet) {
        rejectedEdges++
        continue
      }

      const eid = `edge:${edgeType}:${src.id}->${tgt.id}`
      if (!newEdges.some((e) => e.id === eid)) {
        newEdges.push({
          id: eid,
          source: src.id,
          target: tgt.id,
          type: edgeType,
          weight: 0.82,
          label: item.label?.trim().slice(0, 40) || edgeType.toLowerCase().replace('_', ' '),
          provenance: 'llm',
          confidence: 0.85,
          evidence: [
            {
              documentId: matchedSnippet.documentId,
              documentPath: matchedSnippet.documentPath,
              documentTitle: matchedSnippet.documentTitle,
              excerpt: matchedSnippet.excerpt,
              lineStart: matchedSnippet.lineStart,
              provenance: 'llm',
              confidence: 0.85,
            },
          ],
        })
        addedEdges++
      }
    }

    const updated = finalizeGraphObject({
      version: graph.version,
      graphId: graph.graphId,
      workspaceId: graph.workspaceId,
      folderId: graph.folderId ?? null,
      name: graph.name,
      rootPathLabel: graph.rootPathLabel,
      sourceType: graph.sourceType,
      sourcePaths: graph.sourcePaths,
      sourceDocumentIds: graph.sourceDocumentIds,
      createdAt: graph.createdAt,
      updatedAt: new Date().toISOString(),
      buildDurationMs: graph.buildDurationMs,
      nodes: graph.nodes,
      edges: newEdges,
    })

    return { graph: updated, addedEdges, rejectedEdges }
  } catch (err) {
    return {
      graph,
      addedEdges: 0,
      rejectedEdges: 0,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

export function graphSummaryRecord(graph: KnowledgeGraph, origin: 'graph-wisp' | 'insync-docs' = 'graph-wisp'): GraphIndexItem {
  return {
    version: graph.version || '1.0',
    graphId: graph.graphId,
    workspaceId: graph.workspaceId,
    folderId: graph.folderId ?? null,
    name: graph.name,
    rootPathLabel: graph.rootPathLabel,
    sourceType: graph.sourceType,
    ...(graph.sourcePaths ? { sourcePaths: graph.sourcePaths } : {}),
    sourceDocumentIds: graph.sourceDocumentIds.slice(0, 500),
    createdAt: graph.createdAt,
    updatedAt: graph.updatedAt,
    ...(graph.buildDurationMs !== undefined ? { buildDurationMs: graph.buildDurationMs } : {}),
    summary: graph.summary,
    storageKey: `${graph.graphId}.json`,
    origin,
  }
}

function atomicWriteJson(filePath: string, payload: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf-8')
  fs.renameSync(tmp, filePath)
}

export class GraphWispStorage {
  readonly baseDir: string
  readonly graphsDir: string
  readonly curationsDir: string

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir)
    this.graphsDir = path.join(this.baseDir, 'graphs')
    this.curationsDir = path.join(this.baseDir, 'curations')
    fs.mkdirSync(this.graphsDir, { recursive: true })
    fs.mkdirSync(this.curationsDir, { recursive: true })
  }

  private graphPath(graphId: string): string {
    validateGraphId(graphId)
    return path.join(this.graphsDir, `${graphId}.json`)
  }

  private curationPath(graphId: string): string {
    validateGraphId(graphId)
    return path.join(this.curationsDir, `${graphId}.curation.json`)
  }

  listIndex(extraInsyncGraphsDir?: string): GraphIndexItem[] {
    const items: GraphIndexItem[] = []
    const indexPath = path.join(this.graphsDir, 'index.json')
    if (fs.existsSync(indexPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) as GraphIndexItem[]
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item?.graphId) items.push({ ...item, origin: 'graph-wisp' })
          }
        }
      } catch {
        // ignore corrupt index
      }
    }

    if (extraInsyncGraphsDir && fs.existsSync(extraInsyncGraphsDir)) {
      const insyncIdx = path.join(extraInsyncGraphsDir, 'index.json')
      if (fs.existsSync(insyncIdx)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(insyncIdx, 'utf-8')) as GraphIndexItem[]
          const existingIds = new Set(items.map((i) => i.graphId))
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              if (item?.graphId && !existingIds.has(item.graphId)) {
                items.push({ ...item, origin: 'insync-docs' })
              }
            }
          }
        } catch {
          // ignore
        }
      }
    }

    return items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
  }

  saveGraph(graph: KnowledgeGraph): void {
    validateGraphId(graph.graphId)
    atomicWriteJson(this.graphPath(graph.graphId), graph)
    const summary = graphSummaryRecord(graph, 'graph-wisp')
    const current = this.listIndex().filter((item) => item.origin !== 'insync-docs' && item.graphId !== graph.graphId)
    current.push(summary)
    current.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    atomicWriteJson(path.join(this.graphsDir, 'index.json'), current)
  }

  loadRawGraph(graphId: string, extraInsyncGraphsDir?: string): KnowledgeGraph | null {
    const localPath = this.graphPath(graphId)
    if (fs.existsSync(localPath)) {
      try {
        return JSON.parse(fs.readFileSync(localPath, 'utf-8')) as KnowledgeGraph
      } catch {
        return null
      }
    }
    if (extraInsyncGraphsDir) {
      const insyncPath = path.join(extraInsyncGraphsDir, `${validateGraphId(graphId)}.json`)
      if (fs.existsSync(insyncPath)) {
        try {
          return JSON.parse(fs.readFileSync(insyncPath, 'utf-8')) as KnowledgeGraph
        } catch {
          return null
        }
      }
    }
    return null
  }

  loadGraph(graphId: string, extraInsyncGraphsDir?: string): KnowledgeGraph | null {
    const raw = this.loadRawGraph(graphId, extraInsyncGraphsDir)
    if (!raw) return null
    const curation = this.loadCuration(graphId)
    return applyCurationOverlay(raw, curation)
  }

  deleteGraph(graphId: string): boolean {
    const target = this.graphPath(graphId)
    let deleted = false
    if (fs.existsSync(target)) {
      fs.unlinkSync(target)
      deleted = true
    }
    const cPath = this.curationPath(graphId)
    if (fs.existsSync(cPath)) fs.unlinkSync(cPath)
    const current = this.listIndex().filter((item) => item.origin !== 'insync-docs' && item.graphId !== graphId)
    atomicWriteJson(path.join(this.graphsDir, 'index.json'), current)
    return deleted
  }

  loadCuration(graphId: string): GraphCurationOverlay | null {
    const p = this.curationPath(graphId)
    if (!fs.existsSync(p)) return null
    try {
      return JSON.parse(fs.readFileSync(p, 'utf-8')) as GraphCurationOverlay
    } catch {
      return null
    }
  }

  saveCuration(overlay: GraphCurationOverlay): void {
    validateGraphId(overlay.graphId)
    atomicWriteJson(this.curationPath(overlay.graphId), overlay)
  }
}
