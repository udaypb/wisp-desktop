import fs from 'node:fs'
import path from 'node:path'

export type DynamicCategorySummary = {
  id: string
  slug: string
  label: string
  source: 'explicit' | 'folder' | 'emergent'
  docIds: string[]
  chunkIds: string[]
  nodeIds: string[]
  topTerms: string[]
  relatedCategoryIds: string[]
  coherenceScore: number
  bloom: string
}

export type DocumentChunkRecord = {
  id: string
  documentId: string
  documentPath: string
  documentTitle: string
  chunkIndex: number
  lineStart: number
  lineEnd: number
  sectionHeading?: string
  tokenCount: number
  summary: string
  text: string
  keyTerms: string[]
  categoryIds: string[]
  bloom: string
  prevChunkId?: string
  nextChunkId?: string
}

export type BloomShardRecord = {
  shardId: string
  categoryId?: string
  bitWidth: number
  k: number
  bloom: string
  chunkIds: string[]
  docIds: string[]
}

export type BloomDirectoryIndex = {
  version: string
  graphId: string
  bitWidth: number
  chunkBitWidth: number
  k: number
  totalDocs: number
  totalChunks: number
  categoryFilters: Record<string, { label: string; docCount: number; chunkCount: number; bloom: string }>
  shards: BloomShardRecord[]
  chunkMeta: Record<
    string,
    {
      documentId: string
      documentPath: string
      documentTitle: string
      chunkIndex: number
      lineStart: number
      lineEnd: number
      sectionHeading?: string
      tokenCount: number
      summary: string
      keyTerms: string[]
      categoryIds: string[]
      shardId: string
      bloom: string
    }
  >
}

export type BloomProbeHit = {
  chunkId: string
  documentId: string
  documentPath: string
  documentTitle: string
  chunkIndex: number
  lineStart: number
  lineEnd: number
  sectionHeading?: string
  tokenCount: number
  summary: string
  keyTerms: string[]
  categoryIds: string[]
  score: number
  matchedTerms: string[]
  shardId: string
}

export type BloomProbeResult = {
  graphId: string
  queryTerms: string[]
  matchMode: 'any' | 'all'
  matchedCategories: Array<{
    categoryId: string
    label: string
    docCount: number
    chunkCount: number
    hitTerms: number
  }>
  hits: BloomProbeHit[]
  metrics: {
    totalDocs: number
    totalChunks: number
    shardsTotal: number
    shardsScanned: number
    shardsPruned: number
    chunksEvaluated: number
    chunksMatched: number
    pruneRatio: number
    latencyMs: number
  }
}

const BLOOM_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'you', 'your', 'can', 'will', 'all',
  'any', 'use', 'used', 'using', 'into', 'over', 'when', 'where', 'what',
  'which', 'who', 'why', 'how', 'more', 'most', 'such', 'than', 'then',
  'them', 'they', 'their', 'there', 'these', 'those', 'about', 'also',
  'been', 'being', 'between', 'both', 'each', 'other', 'some', 'only',
  'could', 'would', 'should', 'may', 'might', 'must', 'does', 'did',
  'doing', 'done', 'make', 'made', 'like', 'just', 'very', 'here', 'note',
  'notes', 'page', 'section', 'summary', 'overview', 'true', 'false', 'null',
])

const GENERIC_FOLDER_SEGMENTS = new Set([
  'docs', 'doc', 'documents', 'notes', 'src', 'lib', 'app', 'apps', 'files',
  'data', 'tmp', 'temp', 'public', 'private', 'workspace', 'wiki', 'content',
  'markdown', 'md', 'pages', 'items', 'misc', 'general',
])

function fnv1a32(str: string, seed = 2166136261): number {
  let hash = seed >>> 0
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return hash >>> 0
}

function mixHash32(h: number): number {
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35) >>> 0
  h ^= h >>> 16
  return h >>> 0
}

/**
 * Light morphological stemmer (domain-agnostic suffix folding) so Bloom probes
 * match inflections without storing full inverse indices in tiny LLM prompts.
 */
export function normalizeStem(token: string): string {
  const t = token.toLowerCase().replace(/[^a-z0-9_.-]/g, '').replace(/^[-_.]+|[-_.]+$/g, '')
  if (t.length <= 4) return t
  if (t.endsWith('ies') && t.length > 5) return `${t.slice(0, -3)}y`
  if (t.endsWith('ing') && t.length > 6) return t.slice(0, -3)
  if (t.endsWith('ers') && t.length > 6) return t.slice(0, -3)
  if (t.endsWith('ed') && t.length > 5) return t.slice(0, -2)
  if (t.endsWith('s') && !t.endsWith('ss') && t.length > 4) return t.slice(0, -1)
  return t
}

/**
 * Extract normalized unigrams, camelCase/snake_case sub-tokens, and bigrams
 * for Bloom insertion or querying across any domain (science, biotech, PM, code).
 */
export function extractBloomTokens(input: string): string[] {
  const expanded = input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[/_.:\\|\-]+/g, ' ')
  const rawWords = expanded.toLowerCase().match(/[a-z0-9]{2,48}/g) ?? []
  const filtered = rawWords.filter((w) => w.length >= 2 && !BLOOM_STOPWORDS.has(w))
  const out = new Set<string>()
  for (let i = 0; i < filtered.length; i++) {
    const w = filtered[i]!
    out.add(w)
    const stem = normalizeStem(w)
    if (stem.length >= 2) out.add(stem)
    if (i + 1 < filtered.length) {
      out.add(`${w} ${filtered[i + 1]!}`)
    }
  }
  // Preserve exact dotted/hyphenated compound tokens like "gpt-4o", "il-6", "crispr-cas9"
  for (const compound of input.toLowerCase().match(/[a-z0-9]+[-_/.][a-z0-9-]+/g) ?? []) {
    if (compound.length >= 3 && compound.length <= 60) out.add(compound)
  }
  return Array.from(out)
}

export function createBloomBytes(bitWidth = 256): Uint8Array {
  const width = Math.max(64, Math.ceil(bitWidth / 8) * 8)
  return new Uint8Array(width / 8)
}

export function addTermToBloom(bits: Uint8Array, term: string, k = 4): void {
  const totalBits = bits.length * 8
  if (totalBits === 0 || !term) return
  const h1 = fnv1a32(term, 2166136261)
  const h2 = mixHash32(h1 ^ 0x9e3779b9) || 1
  for (let i = 0; i < k; i++) {
    const bitPos = ((h1 + Math.imul(i, h2)) >>> 0) % totalBits
    bits[bitPos >>> 3] |= 1 << (bitPos & 7)
  }
}

export function addTextToBloom(bits: Uint8Array, text: string, k = 4): void {
  for (const tok of extractBloomTokens(text)) {
    addTermToBloom(bits, tok, k)
  }
}

export function bloomHasTerm(bits: Uint8Array, term: string, k = 4): boolean {
  const totalBits = bits.length * 8
  if (totalBits === 0 || !term) return false
  const h1 = fnv1a32(term, 2166136261)
  const h2 = mixHash32(h1 ^ 0x9e3779b9) || 1
  for (let i = 0; i < k; i++) {
    const bitPos = ((h1 + Math.imul(i, h2)) >>> 0) % totalBits
    if ((bits[bitPos >>> 3]! & (1 << (bitPos & 7))) === 0) return false
  }
  return true
}

export function encodeBloomBase64(bits: Uint8Array): string {
  return Buffer.from(bits).toString('base64')
}

export function decodeBloomBase64(encoded: string): Uint8Array {
  if (!encoded) return new Uint8Array(0)
  return new Uint8Array(Buffer.from(encoded, 'base64'))
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil((text ?? '').length / 4))
}

/**
 * Deterministic token compressor built for tiny 4K-context local LLMs.
 * Keeps headings, high-signal technical/domain sentences, numeric facts, and citations
 * while shedding filler lines and redundant wording.
 */
export function compressMarkdownChunk(
  text: string,
  options?: { tokenBudget?: number; queryTerms?: string[]; citationPrefix?: string },
): { compressed: string; originalTokens: number; compressedTokens: number; ratio: number } {
  const clean = (text ?? '').trim()
  const originalTokens = estimateTokens(clean)
  const tokenBudget = Math.max(40, Math.floor(options?.tokenBudget ?? 220))
  const charBudget = tokenBudget * 4
  const prefix = options?.citationPrefix ? `${options.citationPrefix}\n` : ''

  if (clean.length + prefix.length <= charBudget) {
    const out = `${prefix}${clean}`
    const compressedTokens = estimateTokens(out)
    return {
      compressed: out,
      originalTokens,
      compressedTokens,
      ratio: Number((compressedTokens / Math.max(1, originalTokens)).toFixed(3)),
    }
  }

  const querySet = new Set(
    (options?.queryTerms ?? []).flatMap((q) => extractBloomTokens(q)),
  )
  const rawLines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  type ScoredLine = { idx: number; line: string; score: number }
  const scored: ScoredLine[] = []
  const seenSig = new Set<string>()

  for (let i = 0; i < rawLines.length; i++) {
    let line = rawLines[i]!
    // Strip repetitive Markdown decoration without dropping meaning
    line = line.replace(/\s+/g, ' ')
    const sig = line.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 80)
    if (!sig || seenSig.has(sig)) continue
    seenSig.add(sig)

    let score = 0
    if (/^#{1,4}\s+/.test(line)) score += 12
    if (/\d/.test(line)) score += 4
    if (/\[\[[^\]]+\]\]|`[^`]+`|\b(TODO|DECISION|RESULT|CONCLUSION|TARGET|PROTOCOL|METRIC|KPI|ASSAY|GENE|API)\b/i.test(line)) {
      score += 5
    }
    if (querySet.size > 0) {
      const toks = extractBloomTokens(line)
      const qHits = toks.filter((t) => querySet.has(t)).length
      score += qHits * 10
    }
    if (i === 0) score += 6
    if (line.startsWith('- ') || line.startsWith('* ')) score += 2
    // Compact filler phrases
    line = line
      .replace(/\b(in order to|it is important to note that|please note that|essentially|basically|obviously|actually)\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
    scored.push({ idx: i, line, score })
  }

  const chosen = new Set<number>()
  let usedChars = prefix.length
  const ranked = [...scored].sort((a, b) => b.score - a.score || a.idx - b.idx)

  for (const item of ranked) {
    const nextLen = item.line.length + 1
    if (usedChars + nextLen > charBudget) {
      if (chosen.size === 0) {
        chosen.add(item.idx)
      }
      continue
    }
    chosen.add(item.idx)
    usedChars += nextLen
  }

  const ordered = scored
    .filter((s) => chosen.has(s.idx))
    .sort((a, b) => a.idx - b.idx)
    .map((s) => s.line)

  let compressed = `${prefix}${ordered.join('\n')}`
  if (compressed.length > charBudget) {
    compressed = `${compressed.slice(0, Math.max(24, charBudget - 1)).trimEnd()}…`
  }
  const compressedTokens = estimateTokens(compressed)
  return {
    compressed,
    originalTokens,
    compressedTokens,
    ratio: Number((compressedTokens / Math.max(1, originalTokens)).toFixed(3)),
  }
}

export function chunkDocumentContent(params: {
  documentId: string
  documentPath: string
  documentTitle: string
  content: string
  targetTokens?: number
  maxTokens?: number
  bloomBits?: number
}): DocumentChunkRecord[] {
  const targetTokens = Math.max(80, Math.floor(params.targetTokens ?? 220))
  const maxTokens = Math.max(targetTokens + 40, Math.floor(params.maxTokens ?? 380))
  const bloomBits = params.bloomBits ?? 256
  const allLines = (params.content ?? '').split(/\r?\n/)

  // Skip YAML frontmatter block for chunk line numbers while preserving offsets
  let bodyStartIdx = 0
  if (allLines[0]?.trim() === '---') {
    for (let i = 1; i < Math.min(allLines.length, 40); i++) {
      if (allLines[i]?.trim() === '---') {
        bodyStartIdx = i + 1
        break
      }
    }
  }

  type Segment = { lineStart: number; lineEnd: number; sectionHeading?: string; lines: string[]; tokens: number }
  const segments: Segment[] = []
  let activeHeading: string | undefined
  let currLines: string[] = []
  let currStart = bodyStartIdx + 1
  let currTokens = 0

  const flush = (endLineNum: number) => {
    const joined = currLines.join('\n').trim()
    if (!joined) {
      currLines = []
      currTokens = 0
      return
    }
    segments.push({
      lineStart: currStart,
      lineEnd: Math.max(currStart, endLineNum),
      ...(activeHeading ? { sectionHeading: activeHeading } : {}),
      lines: [...currLines],
      tokens: estimateTokens(joined),
    })
    currLines = []
    currTokens = 0
  }

  for (let i = bodyStartIdx; i < allLines.length; i++) {
    const raw = allLines[i] ?? ''
    const lineNum = i + 1
    const hMatch = /^\s{0,3}(#{1,4})\s+(.+?)\s*$/.exec(raw)

    if (hMatch) {
      if (currTokens >= Math.floor(targetTokens * 0.45)) {
        flush(lineNum - 1)
        currStart = lineNum
      } else if (currLines.length === 0) {
        currStart = lineNum
      }
      activeHeading = hMatch[2]!.replace(/#+\s*$/, '').trim()
    }

    const lineToks = estimateTokens(raw + '\n')
    if (currLines.length > 0 && currTokens + lineToks > maxTokens) {
      flush(lineNum - 1)
      currStart = lineNum
    }

    if (currLines.length === 0) currStart = lineNum
    currLines.push(raw)
    currTokens += lineToks

    // Split cleanly at paragraph break once target size reached
    if (raw.trim() === '' && currTokens >= targetTokens) {
      flush(lineNum)
      currStart = lineNum + 1
    }
  }
  flush(allLines.length)

  if (segments.length === 0) {
    segments.push({
      lineStart: 1,
      lineEnd: Math.max(1, allLines.length),
      lines: [params.documentTitle],
      tokens: estimateTokens(params.documentTitle),
    })
  }

  const chunkIds = segments.map((_, idx) => `chunk:${params.documentId}:${idx}`)
  return segments.map((seg, idx) => {
    const text = seg.lines.join('\n').trim()
    const terms = extractBloomTokens(`${params.documentTitle} ${seg.sectionHeading ?? ''} ${text}`)
    const termFreq = new Map<string, number>()
    for (const t of terms) {
      if (!t.includes(' ') && t.length >= 3) {
        termFreq.set(t, (termFreq.get(t) ?? 0) + 1)
      }
    }
    const keyTerms = Array.from(termFreq.entries())
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || a[0].localeCompare(b[0]))
      .slice(0, 8)
      .map(([t]) => t)

    const bits = createBloomBytes(bloomBits)
    for (const t of terms) addTermToBloom(bits, t)
    addTextToBloom(bits, params.documentPath)

    const summary = compressMarkdownChunk(text, { tokenBudget: 42 }).compressed.replace(/\n+/g, ' ').trim()
    return {
      id: chunkIds[idx]!,
      documentId: params.documentId,
      documentPath: params.documentPath,
      documentTitle: params.documentTitle,
      chunkIndex: idx,
      lineStart: seg.lineStart,
      lineEnd: seg.lineEnd,
      ...(seg.sectionHeading ? { sectionHeading: seg.sectionHeading } : {}),
      tokenCount: seg.tokens,
      summary: summary.length > 220 ? `${summary.slice(0, 217)}…` : summary,
      text,
      keyTerms,
      categoryIds: [],
      bloom: encodeBloomBase64(bits),
      ...(idx > 0 ? { prevChunkId: chunkIds[idx - 1]! } : {}),
      ...(idx + 1 < chunkIds.length ? { nextChunkId: chunkIds[idx + 1]! } : {}),
    }
  })
}

export function categorySlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'general'
  )
}

function titleCaseCategory(raw: string): string {
  return raw
    .split(/[-_\s/]+/)
    .filter(Boolean)
    .map((w) => (w.length <= 3 && w === w.toUpperCase() ? w : w[0]!.toUpperCase() + w.slice(1)))
    .join(' ')
}

export interface CategoryInductionDocInput {
  documentId: string
  nodeId: string
  path: string
  title: string
  explicitCategories: string[]
  folderSegment?: string
  termWeights: Record<string, number>
  termDisplay: Record<string, string>
  chunkIds: string[]
}

/**
 * Domain-agnostic dynamic category induction.
 * Works on ANY domain (biotech, genomics, PM/OKRs, finance, legal, engineering)
 * with zero predefined category tables.
 * Combines:
 *  1) Explicit author/frontmatter category metadata when declared
 *  2) Emergent spherical TF-IDF centroid clustering over document term vectors
 *  3) Meaningful non-generic folder signals for otherwise single-doc namespaces
 */
export function induceDynamicCategories(params: {
  docs: CategoryInductionDocInput[]
  conceptNodes: Array<{ id: string; label: string; canonicalKey: string; weight: number }>
  docToConceptIds: Map<string, string[]>
  chunksById: Map<string, DocumentChunkRecord>
}): {
  categories: DynamicCategorySummary[]
  docCategoryIds: Map<string, string[]>
} {
  const { docs, chunksById, docToConceptIds } = params
  if (docs.length === 0) {
    return { categories: [], docCategoryIds: new Map() }
  }

  // Normalized TF-IDF vector per document
  const docVectors = new Map<string, Map<string, number>>()
  for (const doc of docs) {
    const vec = new Map<string, number>()
    let normSq = 0
    for (const [k, w] of Object.entries(doc.termWeights)) {
      if (w <= 0) continue
      vec.set(k, w)
      normSq += w * w
    }
    const norm = Math.sqrt(normSq) || 1
    for (const [k, w] of vec.entries()) {
      vec.set(k, w / norm)
    }
    docVectors.set(doc.documentId, vec)
  }

  const cosineSim = (a: Map<string, number>, b: Map<string, number>): number => {
    let dot = 0
    for (const [k, wa] of a.entries()) {
      const wb = b.get(k)
      if (wb !== undefined) dot += wa * wb
    }
    return dot
  }

  // Partition docs that have explicit categories vs docs requiring emergent induction
  type Bucket = {
    seedLabel: string
    source: 'explicit' | 'folder' | 'emergent'
    docIds: string[]
    centroid: Map<string, number>
  }
  const explicitBuckets = new Map<string, Bucket>()
  const uncategorizedDocs: CategoryInductionDocInput[] = []

  for (const doc of docs) {
    const explicit = doc.explicitCategories.map((c) => c.trim()).filter(Boolean)
    if (explicit.length > 0) {
      for (const catLabel of explicit) {
        const key = categorySlug(catLabel)
        let bucket = explicitBuckets.get(key)
        if (!bucket) {
          bucket = {
            seedLabel: titleCaseCategory(catLabel),
            source: 'explicit',
            docIds: [],
            centroid: new Map(),
          }
          explicitBuckets.set(key, bucket)
        }
        bucket.docIds.push(doc.documentId)
        for (const [t, w] of (docVectors.get(doc.documentId) ?? new Map()).entries()) {
          bucket.centroid.set(t, (bucket.centroid.get(t) ?? 0) + w)
        }
      }
    } else {
      uncategorizedDocs.push(doc)
    }
  }

  // Sequential single-pass leader clustering (scales cleanly to huge corpora without O(N^2) matrix)
  // Threshold tuned so distinct topical realms separate while cohesive subtopics merge.
  const SIMILARITY_THRESHOLD = 0.22
  const MAX_EMERGENT_CENTROID_TERMS = 48
  const emergentBuckets: Bucket[] = []

  const updateCentroid = (bucket: Bucket, vec: Map<string, number>) => {
    for (const [t, w] of vec.entries()) {
      bucket.centroid.set(t, (bucket.centroid.get(t) ?? 0) + w)
    }
    // Keep centroid sparse so centroid matching stays O(48) even at 200k docs
    if (bucket.centroid.size > MAX_EMERGENT_CENTROID_TERMS * 2) {
      const top = Array.from(bucket.centroid.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, MAX_EMERGENT_CENTROID_TERMS)
      bucket.centroid = new Map(top)
    }
  }

  const normalizedCentroid = (centroid: Map<string, number>): Map<string, number> => {
    let normSq = 0
    for (const w of centroid.values()) normSq += w * w
    const norm = Math.sqrt(normSq) || 1
    const out = new Map<string, number>()
    for (const [t, w] of centroid.entries()) out.set(t, w / norm)
    return out
  }

  for (const doc of uncategorizedDocs) {
    const vec = docVectors.get(doc.documentId) ?? new Map<string, number>()
    let bestBucket: Bucket | null = null
    let bestScore = -1

    for (const bucket of emergentBuckets) {
      const cVec = normalizedCentroid(bucket.centroid)
      let score = cosineSim(vec, cVec)
      // Mild affinity boost when sharing a meaningful non-generic domain folder
      if (
        doc.folderSegment &&
        !GENERIC_FOLDER_SEGMENTS.has(doc.folderSegment.toLowerCase()) &&
        bucket.seedLabel.toLowerCase() === titleCaseCategory(doc.folderSegment).toLowerCase()
      ) {
        score += 0.14
      }
      if (score > bestScore) {
        bestScore = score
        bestBucket = bucket
      }
    }

    if (bestBucket && bestScore >= SIMILARITY_THRESHOLD) {
      bestBucket.docIds.push(doc.documentId)
      updateCentroid(bestBucket, vec)
    } else {
      const folderOk =
        doc.folderSegment && !GENERIC_FOLDER_SEGMENTS.has(doc.folderSegment.toLowerCase())
      const topTerms = Array.from(vec.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([k]) => doc.termDisplay[k] ?? titleCaseCategory(k))
      const fallbackName = folderOk
        ? titleCaseCategory(doc.folderSegment!)
        : topTerms.join(' & ') || doc.title
      const newBucket: Bucket = {
        seedLabel: fallbackName,
        source: folderOk ? 'folder' : 'emergent',
        docIds: [doc.documentId],
        centroid: new Map(vec),
      }
      emergentBuckets.push(newBucket)
    }
  }

  const allBuckets = [...explicitBuckets.values(), ...emergentBuckets]
  const docById = new Map(docs.map((d) => [d.documentId, d]))
  const displayLookup: Record<string, string> = {}
  for (const d of docs) {
    for (const [k, disp] of Object.entries(d.termDisplay)) {
      if (!displayLookup[k]) displayLookup[k] = disp
    }
  }

  // Synthesize crisp human labels & Bloom signatures for each category
  const usedSlugs = new Set<string>()
  const categories: DynamicCategorySummary[] = []
  const docCategoryIds = new Map<string, string[]>()

  for (const bucket of allBuckets) {
    const uniqueDocIds = Array.from(new Set(bucket.docIds))
    const rankedTerms = Array.from(bucket.centroid.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 12)
      .map(([k]) => displayLookup[k] ?? titleCaseCategory(k))

    const synthesizedLabel =
      bucket.source === 'explicit' || bucket.source === 'folder'
        ? bucket.seedLabel
        : rankedTerms.slice(0, 2).join(' · ') || bucket.seedLabel

    let slug = categorySlug(synthesizedLabel)
    let suffix = 2
    while (usedSlugs.has(slug)) {
      slug = `${categorySlug(synthesizedLabel).slice(0, 42)}-${suffix++}`
    }
    usedSlugs.add(slug)
    const id = `category:${slug}`

    const chunkIds: string[] = []
    const nodeIdsSet = new Set<string>([id])
    const catBits = createBloomBytes(2048)
    addTextToBloom(catBits, synthesizedLabel)
    for (const term of rankedTerms) addTextToBloom(catBits, term)

    let totalPairSim = 0
    let pairCount = 0
    for (let i = 0; i < uniqueDocIds.length; i++) {
      const did = uniqueDocIds[i]!
      const d = docById.get(did)
      if (!d) continue
      nodeIdsSet.add(d.nodeId)
      for (const cid of docToConceptIds.get(did) ?? []) nodeIdsSet.add(cid)
      if (!docCategoryIds.has(did)) docCategoryIds.set(did, [])
      docCategoryIds.get(did)!.push(id)

      addTextToBloom(catBits, d.title)
      for (const chunkId of d.chunkIds) {
        chunkIds.push(chunkId)
        const ch = chunksById.get(chunkId)
        if (ch) {
          if (!ch.categoryIds.includes(id)) ch.categoryIds.push(id)
          addTextToBloom(catBits, `${ch.sectionHeading ?? ''} ${ch.keyTerms.join(' ')} ${ch.summary}`)
        }
      }
      if (i < 16) {
        for (let j = i + 1; j < Math.min(uniqueDocIds.length, 16); j++) {
          const vA = docVectors.get(did)
          const vB = docVectors.get(uniqueDocIds[j]!)
          if (vA && vB) {
            totalPairSim += cosineSim(vA, vB)
            pairCount += 1
          }
        }
      }
    }

    categories.push({
      id,
      slug,
      label: synthesizedLabel,
      source: bucket.source,
      docIds: uniqueDocIds,
      chunkIds,
      nodeIds: Array.from(nodeIdsSet).sort(),
      topTerms: rankedTerms.slice(0, 8),
      relatedCategoryIds: [],
      coherenceScore: pairCount > 0 ? Number((totalPairSim / pairCount).toFixed(3)) : 1,
      bloom: encodeBloomBase64(catBits),
    })
  }

  // Compute cross-category relationships (categories that share concepts or docs)
  const catConceptSets = new Map<string, Set<string>>()
  for (const cat of categories) {
    catConceptSets.set(cat.id, new Set(cat.topTerms.map((t) => normalizeStem(t))))
  }
  for (let i = 0; i < categories.length; i++) {
    for (let j = i + 1; j < categories.length; j++) {
      const a = categories[i]!
      const b = categories[j]!
      const setA = catConceptSets.get(a.id)!
      const setB = catConceptSets.get(b.id)!
      let overlap = 0
      for (const t of setA) if (setB.has(t)) overlap++
      if (overlap >= 1) {
        a.relatedCategoryIds.push(b.id)
        b.relatedCategoryIds.push(a.id)
      }
    }
  }

  categories.sort((a, b) => b.docIds.length - a.docIds.length || a.label.localeCompare(b.label))
  return { categories, docCategoryIds }
}

/**
 * Build a sharded Bloom directory index so 100k–200k+ chunks can be pruned
 * at the Category -> Shard -> Chunk levels in microseconds without scanning bodies.
 */
export function buildBloomDirectoryIndex(params: {
  graphId: string
  categories: DynamicCategorySummary[]
  chunks: DocumentChunkRecord[]
  shardSize?: number
}): BloomDirectoryIndex {
  const shardSize = Math.max(16, Math.floor(params.shardSize ?? 64))
  const bitWidth = 2048
  const chunkBitWidth = 256
  const k = 4

  const categoryFilters: BloomDirectoryIndex['categoryFilters'] = {}
  for (const cat of params.categories) {
    categoryFilters[cat.id] = {
      label: cat.label,
      docCount: cat.docIds.length,
      chunkCount: cat.chunkIds.length,
      bloom: cat.bloom,
    }
  }

  const shards: BloomShardRecord[] = []
  const chunkMeta: BloomDirectoryIndex['chunkMeta'] = {}
  const docSet = new Set<string>()

  // Group chunks by primary category so shard filters stay tight and selective
  const byCategory = new Map<string, DocumentChunkRecord[]>()
  for (const ch of params.chunks) {
    docSet.add(ch.documentId)
    const primaryCat = ch.categoryIds[0] ?? 'category:uncategorized'
    if (!byCategory.has(primaryCat)) byCategory.set(primaryCat, [])
    byCategory.get(primaryCat)!.push(ch)
  }

  let shardNum = 0
  for (const [catId, catChunks] of byCategory.entries()) {
    catChunks.sort((a, b) => a.documentId.localeCompare(b.documentId) || a.chunkIndex - b.chunkIndex)
    for (let offset = 0; offset < catChunks.length; offset += shardSize) {
      const slice = catChunks.slice(offset, offset + shardSize)
      const shardId = `shard_${String(shardNum++).padStart(4, '0')}`
      const shardBits = createBloomBytes(bitWidth)
      const shardDocs = new Set<string>()
      const shardChunkIds: string[] = []

      for (const ch of slice) {
        shardDocs.add(ch.documentId)
        shardChunkIds.push(ch.id)
        addTextToBloom(shardBits, `${ch.documentTitle} ${ch.sectionHeading ?? ''} ${ch.keyTerms.join(' ')} ${ch.text}`, k)
        addTextToBloom(shardBits, ch.documentPath, k)
        chunkMeta[ch.id] = {
          documentId: ch.documentId,
          documentPath: ch.documentPath,
          documentTitle: ch.documentTitle,
          chunkIndex: ch.chunkIndex,
          lineStart: ch.lineStart,
          lineEnd: ch.lineEnd,
          ...(ch.sectionHeading ? { sectionHeading: ch.sectionHeading } : {}),
          tokenCount: ch.tokenCount,
          summary: ch.summary,
          keyTerms: ch.keyTerms,
          categoryIds: ch.categoryIds,
          shardId,
          bloom: ch.bloom,
        }
      }

      shards.push({
        shardId,
        categoryId: catId,
        bitWidth,
        k,
        bloom: encodeBloomBase64(shardBits),
        chunkIds: shardChunkIds,
        docIds: Array.from(shardDocs),
      })
    }
  }

  return {
    version: '1.0',
    graphId: params.graphId,
    bitWidth,
    chunkBitWidth,
    k,
    totalDocs: docSet.size,
    totalChunks: params.chunks.length,
    categoryFilters,
    shards,
    chunkMeta,
  }
}

export function saveBloomDirectory(wikiDir: string, index: BloomDirectoryIndex, chunks: DocumentChunkRecord[]): void {
  fs.mkdirSync(wikiDir, { recursive: true })
  const chunksDir = path.join(wikiDir, 'chunks')
  if (fs.existsSync(chunksDir)) fs.rmSync(chunksDir, { recursive: true, force: true })
  fs.mkdirSync(chunksDir, { recursive: true })

  // Persist sharded chunk payloads so large 100k–200k corpora never load all text into memory
  const chunkById = new Map(chunks.map((c) => [c.id, c]))
  for (const shard of index.shards) {
    const payload: Record<string, DocumentChunkRecord> = {}
    for (const cid of shard.chunkIds) {
      const ch = chunkById.get(cid)
      if (ch) payload[cid] = ch
    }
    fs.writeFileSync(path.join(chunksDir, `${shard.shardId}.json`), JSON.stringify(payload), 'utf-8')
  }
  fs.writeFileSync(path.join(wikiDir, 'bloom-index.json'), JSON.stringify(index), 'utf-8')
}

export function loadBloomDirectory(wikiDir: string): BloomDirectoryIndex | null {
  const indexPath = path.join(wikiDir, 'bloom-index.json')
  if (!fs.existsSync(indexPath)) return null
  try {
    return JSON.parse(fs.readFileSync(indexPath, 'utf-8')) as BloomDirectoryIndex
  } catch {
    return null
  }
}

export function readShardedChunk(wikiDir: string, chunkId: string): DocumentChunkRecord | null {
  const index = loadBloomDirectory(wikiDir)
  const meta = index?.chunkMeta?.[chunkId]
  if (!meta) return null
  const shardPath = path.join(wikiDir, 'chunks', `${meta.shardId}.json`)
  if (!fs.existsSync(shardPath)) return null
  try {
    const shardMap = JSON.parse(fs.readFileSync(shardPath, 'utf-8')) as Record<string, DocumentChunkRecord>
    return shardMap[chunkId] ?? null
  } catch {
    return null
  }
}

/**
 * Multi-tier Bloom Filter Probe:
 *   1) Probe Category Bloom Filters
 *   2) Probe Shard Block Bloom Filters (pruning non-matching blocks completely)
 *   3) Probe Chunk Bloom Signatures in surviving shards
 * Zero full-document scans, zero vector embeddings.
 */
export function probeBloomIndex(
  index: BloomDirectoryIndex,
  params: { queryTerms: string[]; matchMode?: 'any' | 'all'; categoryId?: string; limit?: number },
): BloomProbeResult {
  const t0 = performance.now()
  type QueryPredicate = { display: string; variants: string[] }
  const predMap = new Map<string, QueryPredicate>()
  for (const rawQ of params.queryTerms) {
    const expanded = String(rawQ || '')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[/_.:\\|\-]+/g, ' ')
      .toLowerCase()
    const words = (expanded.match(/[a-z0-9]{2,48}/g) ?? []).filter((w) => !BLOOM_STOPWORDS.has(w))
    for (const w of words) {
      const stem = normalizeStem(w)
      const variants = stem !== w && stem.length >= 2 ? [w, stem] : [w]
      if (!predMap.has(w)) predMap.set(w, { display: w, variants })
    }
  }
  const predicates = Array.from(predMap.values()).slice(0, 16)
  const uniqueTerms = predicates.map((p) => p.display)
  const matchMode: 'any' | 'all' = params.matchMode === 'all' ? 'all' : 'any'
  const limit = Math.max(1, Math.min(40, Math.floor(params.limit ?? 12)))
  const k = index.k || 4

  const matchesPredicate = (bits: Uint8Array, pred: QueryPredicate): boolean =>
    pred.variants.some((v) => bloomHasTerm(bits, v, k))

  if (predicates.length === 0) {
    return {
      graphId: index.graphId,
      queryTerms: [],
      matchMode,
      matchedCategories: [],
      hits: [],
      metrics: {
        totalDocs: index.totalDocs,
        totalChunks: index.totalChunks,
        shardsTotal: index.shards.length,
        shardsScanned: 0,
        shardsPruned: index.shards.length,
        chunksEvaluated: 0,
        chunksMatched: 0,
        pruneRatio: 1,
        latencyMs: 0,
      },
    }
  }

  // 1. Category Bloom pruning
  const matchedCategories: BloomProbeResult['matchedCategories'] = []
  const survivingCatIds = new Set<string>()
  for (const [catId, catMeta] of Object.entries(index.categoryFilters)) {
    if (params.categoryId && catId !== params.categoryId) continue
    const catBits = decodeBloomBase64(catMeta.bloom)
    let hitTerms = 0
    for (const pred of predicates) {
      if (matchesPredicate(catBits, pred)) hitTerms++
    }
    const ok = matchMode === 'all' ? hitTerms === predicates.length : hitTerms > 0
    if (ok) {
      survivingCatIds.add(catId)
      matchedCategories.push({
        categoryId: catId,
        label: catMeta.label,
        docCount: catMeta.docCount,
        chunkCount: catMeta.chunkCount,
        hitTerms,
      })
    }
  }
  matchedCategories.sort((a, b) => b.hitTerms - a.hitTerms || b.docCount - a.docCount)

  // 2. Shard Bloom pruning
  let shardsScanned = 0
  let chunksEvaluated = 0
  const hits: BloomProbeHit[] = []

  for (const shard of index.shards) {
    if (params.categoryId && shard.categoryId !== params.categoryId) continue
    if (shard.categoryId && survivingCatIds.size > 0 && !survivingCatIds.has(shard.categoryId)) {
      continue
    }
    const shardBits = decodeBloomBase64(shard.bloom)
    let shardHits = 0
    for (const pred of predicates) {
      if (matchesPredicate(shardBits, pred)) shardHits++
    }
    const shardOk = matchMode === 'all' ? shardHits === predicates.length : shardHits > 0
    if (!shardOk) continue

    shardsScanned++
    for (const cid of shard.chunkIds) {
      const meta = index.chunkMeta[cid]
      if (!meta) continue
      chunksEvaluated++
      const chBits = decodeBloomBase64(meta.bloom)
      const matchedTerms: string[] = []
      for (const pred of predicates) {
        if (matchesPredicate(chBits, pred)) matchedTerms.push(pred.display)
      }
      const chOk = matchMode === 'all' ? matchedTerms.length === predicates.length : matchedTerms.length > 0
      if (!chOk) continue

      // Lexical boost over tiny indexed keyTerms + summary to suppress Bloom false positives
      const lexSurface = `${meta.documentTitle} ${meta.sectionHeading ?? ''} ${meta.keyTerms.join(' ')} ${meta.summary}`.toLowerCase()
      let lexBoost = 0
      for (const term of matchedTerms) {
        if (lexSurface.includes(term)) lexBoost += 2
      }
      const score = Number((matchedTerms.length / predicates.length + lexBoost * 0.25).toFixed(3))
      hits.push({
        chunkId: cid,
        documentId: meta.documentId,
        documentPath: meta.documentPath,
        documentTitle: meta.documentTitle,
        chunkIndex: meta.chunkIndex,
        lineStart: meta.lineStart,
        lineEnd: meta.lineEnd,
        ...(meta.sectionHeading ? { sectionHeading: meta.sectionHeading } : {}),
        tokenCount: meta.tokenCount,
        summary: meta.summary,
        keyTerms: meta.keyTerms,
        categoryIds: meta.categoryIds,
        score,
        matchedTerms,
        shardId: shard.shardId,
      })
    }
  }

  hits.sort((a, b) => b.score - a.score || a.documentPath.localeCompare(b.documentPath) || a.chunkIndex - b.chunkIndex)
  const shardsPruned = Math.max(0, index.shards.length - shardsScanned)
  const totalChunks = Math.max(1, index.totalChunks)
  const pruneRatio = Number((1 - chunksEvaluated / totalChunks).toFixed(4))
  const latencyMs = Number((performance.now() - t0).toFixed(2))

  return {
    graphId: index.graphId,
    queryTerms: uniqueTerms,
    matchMode,
    matchedCategories: matchedCategories.slice(0, 12),
    hits: hits.slice(0, limit),
    metrics: {
      totalDocs: index.totalDocs,
      totalChunks: index.totalChunks,
      shardsTotal: index.shards.length,
      shardsScanned,
      shardsPruned,
      chunksEvaluated,
      chunksMatched: hits.length,
      pruneRatio: Math.max(0, Math.min(1, pruneRatio)),
      latencyMs,
    },
  }
}
