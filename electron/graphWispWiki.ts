import fs from 'node:fs'
import path from 'node:path'
import {
  getGraphBuildArtifacts,
  stableHash,
  validateGraphId,
  type GraphCluster,
  type GraphEdge,
  type GraphNode,
  type KnowledgeGraph,
} from './graphWispEngine.js'
import {
  buildBloomDirectoryIndex,
  compressMarkdownChunk,
  estimateTokens,
  loadBloomDirectory,
  probeBloomIndex,
  readShardedChunk,
  saveBloomDirectory,
  type BloomProbeResult,
  type DocumentChunkRecord,
} from './graphWispBloom.js'

export type WikiPageKind = 'index' | 'log' | 'category' | 'source' | 'concept' | 'cluster'

export interface WikiPageMeta {
  relPath: string
  title: string
  kind: WikiPageKind
  nodeId?: string
  clusterId?: string
  categoryId?: string
  summary: string
  byteSize: number
}

export interface WikiGrepMatch {
  relPath: string
  title: string
  kind: WikiPageKind
  nodeId?: string
  score: number
  lineStart: number
  excerpt: string
}

export interface WikiCompileResult {
  wikiDir: string
  pageCount: number
  pages: WikiPageMeta[]
}

function slugifyFile(raw: string, fallbackId: string): string {
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return base ? `${base}-${stableHash(fallbackId).slice(0, 6)}` : stableHash(fallbackId)
}

function escapeYaml(val: string): string {
  return JSON.stringify(val)
}

function oneLineSummary(text: string | undefined, fallback: string): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim()
  if (!clean) return fallback
  return clean.length > 130 ? `${clean.slice(0, 127)}...` : clean
}

export function resolveWikiDir(baseStorageDir: string, graphId: string): string {
  validateGraphId(graphId)
  return path.join(path.resolve(baseStorageDir), 'wikis', graphId)
}

export function buildNodeToWikiPathMap(graph: KnowledgeGraph): Map<string, string> {
  const map = new Map<string, string>()
  for (const node of graph.nodes) {
    if (node.type === 'document') {
      map.set(node.id, `sources/${slugifyFile(node.label, node.id)}.md`)
    } else if (node.type === 'category') {
      const slug = typeof node.metadata?.slug === 'string' && node.metadata.slug ? node.metadata.slug : slugifyFile(node.label, node.id)
      map.set(node.id, `categories/${slug}.md`)
    } else if (
      node.type === 'concept' ||
      node.type === 'entity' ||
      node.type === 'symbol' ||
      node.type === 'tag' ||
      node.type === 'annotation'
    ) {
      map.set(node.id, `concepts/${slugifyFile(node.label, node.id)}.md`)
    }
  }
  return map
}

function buildClusterToWikiPathMap(graph: KnowledgeGraph): Map<string, string> {
  const map = new Map<string, string>()
  for (const cluster of graph.clusters) {
    map.set(cluster.id, `clusters/${slugifyFile(cluster.label, cluster.id)}.md`)
  }
  return map
}

function wikiLinkFor(label: string, relPath: string | undefined): string {
  if (!relPath) return `**${label}**`
  const noExt = relPath.replace(/\.md$/, '')
  return `[[${noExt}|${label}]]`
}

export function appendWikiLog(
  baseStorageDir: string,
  graphId: string,
  action: 'ingest' | 'rebuild' | 'curate' | 'enrich' | 'sync-insync',
  title: string,
  details: string[],
): void {
  const wikiDir = resolveWikiDir(baseStorageDir, graphId)
  fs.mkdirSync(wikiDir, { recursive: true })
  const logPath = path.join(wikiDir, 'log.md')
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16)
  const entry = [
    `## [${stamp} UTC] ${action} | ${title}`,
    ...details.map((d) => `- ${d}`),
    '',
  ].join('\n')

  if (!fs.existsSync(logPath)) {
    const header = [
      '# GraphWisp Wiki Log',
      '',
      '> Chronological append-only log of source ingestions, curations, enrichments, and InSync syncs.',
      '',
    ].join('\n')
    fs.writeFileSync(logPath, `${header}${entry}`, 'utf-8')
  } else {
    fs.appendFileSync(logPath, `\n${entry}`, 'utf-8')
  }
}

export function compileKarpathyWiki(
  baseStorageDir: string,
  graph: KnowledgeGraph,
  options?: { logAction?: 'ingest' | 'rebuild' | 'curate' | 'enrich'; logDetail?: string },
): WikiCompileResult {
  const wikiDir = resolveWikiDir(baseStorageDir, graph.graphId)
  const sourcesDir = path.join(wikiDir, 'sources')
  const conceptsDir = path.join(wikiDir, 'concepts')
  const clustersDir = path.join(wikiDir, 'clusters')
  const categoriesDir = path.join(wikiDir, 'categories')

  // Clean generated subdirs while preserving append-only log.md
  for (const dir of [sourcesDir, conceptsDir, clustersDir, categoriesDir]) {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    fs.mkdirSync(dir, { recursive: true })
  }

  const nodeMap = new Map<string, GraphNode>(graph.nodes.map((n) => [n.id, n]))
  const nodeWikiMap = buildNodeToWikiPathMap(graph)
  const clusterWikiMap = buildClusterToWikiPathMap(graph)

  // Adjacency by nodeId
  const edgesByNode = new Map<string, GraphEdge[]>()
  for (const e of graph.edges) {
    if (!edgesByNode.has(e.source)) edgesByNode.set(e.source, [])
    if (!edgesByNode.has(e.target)) edgesByNode.set(e.target, [])
    edgesByNode.get(e.source)!.push(e)
    edgesByNode.get(e.target)!.push(e)
  }

  const pages: WikiPageMeta[] = []

  const writeWikiFile = (relPath: string, content: string, meta: Omit<WikiPageMeta, 'relPath' | 'byteSize'>) => {
    const abs = path.join(wikiDir, relPath)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, content, 'utf-8')
    pages.push({
      ...meta,
      relPath,
      byteSize: Buffer.byteLength(content, 'utf-8'),
    })
  }

  // 1. Compile source document pages (sources/*.md)
  const docNodes = graph.nodes
    .filter((n) => n.type === 'document')
    .sort((a, b) => a.label.localeCompare(b.label))

  for (const doc of docNodes) {
    const relPath = nodeWikiMap.get(doc.id)!
    const connected = edgesByNode.get(doc.id) ?? []
    const sections = connected
      .filter((e) => e.type === 'CONTAINS' && e.source === doc.id)
      .map((e) => nodeMap.get(e.target))
      .filter((n): n is GraphNode => Boolean(n && n.type === 'section'))

    const conceptLinks = connected
      .map((e) => ({ edge: e, peer: nodeMap.get(e.source === doc.id ? e.target : e.source) }))
      .filter(
        (x): x is { edge: GraphEdge; peer: GraphNode } =>
          Boolean(x.peer && ['concept', 'entity', 'symbol', 'tag', 'annotation'].includes(x.peer.type)),
      )
      .sort((a, b) => b.edge.weight - a.edge.weight)

    const relatedDocs = connected
      .filter((e) => e.type === 'LINKS_TO' || e.type === 'IMPORTS' || e.type === 'SHARES_CONCEPT')
      .map((e) => ({ edge: e, peer: nodeMap.get(e.source === doc.id ? e.target : e.source) }))
      .filter((x): x is { edge: GraphEdge; peer: GraphNode } => Boolean(x.peer && x.peer.type === 'document'))

    const externalRefs = connected
      .filter((e) => e.type === 'LINKS_TO')
      .map((e) => ({ edge: e, peer: nodeMap.get(e.target) }))
      .filter((x): x is { edge: GraphEdge; peer: GraphNode } => Boolean(x.peer && x.peer.type === 'external_ref'))

    const docTags = Array.isArray(doc.metadata?.tags) ? (doc.metadata.tags as string[]) : []
    const docCluster = doc.clusterId ? graph.clusters.find((c) => c.id === doc.clusterId) : undefined

    const lines: string[] = [
      '---',
      `title: ${escapeYaml(doc.label)}`,
      `kind: source`,
      `nodeId: ${escapeYaml(doc.id)}`,
      `sourcePath: ${escapeYaml(String(doc.metadata?.path ?? doc.canonicalKey))}`,
      ...(docTags.length > 0 ? [`tags: [${docTags.map(escapeYaml).join(', ')}]`] : []),
      `updatedAt: ${escapeYaml(graph.updatedAt)}`,
      '---',
      '',
      `# ${doc.label}`,
      '',
      `- **Source file:** \`${String(doc.metadata?.path ?? doc.canonicalKey)}\``,
      ...(docCluster
        ? [`- **Topic Cluster:** ${wikiLinkFor(docCluster.label, clusterWikiMap.get(docCluster.id))}`]
        : []),
      `- **Connections:** ${doc.degree} graph edges`,
      '',
    ]

    if (sections.length > 0) {
      lines.push('## Document Outline')
      for (const sec of sections) {
        const lineNum = sec.evidence[0]?.lineStart
        lines.push(`- ${sec.label}${lineNum ? ` (\`L${lineNum}\`)` : ''}`)
      }
      lines.push('')
    }

    if (conceptLinks.length > 0) {
      lines.push('## Key Concepts, Entities & Symbols')
      const seenPeer = new Set<string>()
      for (const { edge, peer } of conceptLinks) {
        if (seenPeer.has(peer.id)) continue
        seenPeer.add(peer.id)
        const cite = edge.evidence[0]
        const citeTag = cite ? ` — \`${cite.documentPath}:${cite.lineStart}\`` : ''
        lines.push(`- ${wikiLinkFor(peer.label, nodeWikiMap.get(peer.id))} \`[${peer.type}]\`${citeTag}`)
      }
      lines.push('')
    }

    if (relatedDocs.length > 0) {
      lines.push('## Related Sources')
      const seenDoc = new Set<string>()
      for (const { edge, peer } of relatedDocs) {
        if (seenDoc.has(peer.id)) continue
        seenDoc.add(peer.id)
        const why = edge.label ? ` (${edge.label})` : ''
        lines.push(`- ${wikiLinkFor(peer.label, nodeWikiMap.get(peer.id))} — \`${edge.type}\`${why}`)
      }
      lines.push('')
    }

    if (externalRefs.length > 0) {
      lines.push('## Outgoing & Unresolved References')
      for (const { peer } of externalRefs) {
        const broken = peer.metadata?.brokenLocalLink ? ' *(unresolved local link)*' : ''
        lines.push(`- \`${String(peer.metadata?.path ?? peer.label)}\`${broken}`)
      }
      lines.push('')
    }

    if (doc.evidence.length > 0) {
      lines.push('## Grounded Excerpts')
      for (const ev of doc.evidence) {
        const pageStr = ev.pageNumber ? ` p.${ev.pageNumber}` : ''
        lines.push(`- **\`${ev.documentPath}:${ev.lineStart}${pageStr}\`**`)
        lines.push(`  > ${ev.excerpt}`)
      }
      lines.push('')
    }

    lines.push('---', `Back to [[index|Wiki Index]]`)

    writeWikiFile(relPath, lines.join('\n'), {
      title: doc.label,
      kind: 'source',
      nodeId: doc.id,
      summary: oneLineSummary(doc.evidence[0]?.excerpt, String(doc.metadata?.path ?? doc.label)),
    })
  }

  // 2. Compile concept / entity / symbol / tag / annotation pages (concepts/*.md)
  const conceptNodes = graph.nodes
    .filter((n) => ['concept', 'entity', 'symbol', 'tag', 'annotation'].includes(n.type))
    .sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label))

  for (const node of conceptNodes) {
    const relPath = nodeWikiMap.get(node.id)!
    const connected = edgesByNode.get(node.id) ?? []

    const sourceDocs = connected
      .map((e) => ({ edge: e, peer: nodeMap.get(e.source === node.id ? e.target : e.source) }))
      .filter((x): x is { edge: GraphEdge; peer: GraphNode } => Boolean(x.peer && x.peer.type === 'document'))

    const peerConcepts = connected
      .map((e) => ({ edge: e, peer: nodeMap.get(e.source === node.id ? e.target : e.source) }))
      .filter(
        (x): x is { edge: GraphEdge; peer: GraphNode } =>
          Boolean(x.peer && ['concept', 'entity', 'symbol', 'tag', 'annotation'].includes(x.peer.type)),
      )
      .sort((a, b) => b.edge.weight - a.edge.weight)

    const contradictions = peerConcepts.filter((x) => x.edge.type === 'CONTRADICTS')
    const aliases = Array.isArray(node.metadata?.aliases) ? (node.metadata.aliases as string[]) : []
    const docCount = new Set(node.evidence.map((e) => e.documentPath)).size || sourceDocs.length

    const lines: string[] = [
      '---',
      `title: ${escapeYaml(node.label)}`,
      `kind: concept`,
      `nodeType: ${escapeYaml(node.type)}`,
      `nodeId: ${escapeYaml(node.id)}`,
      `canonicalKey: ${escapeYaml(node.canonicalKey)}`,
      `weight: ${node.weight}`,
      `documentCount: ${docCount}`,
      ...(aliases.length > 0 ? [`aliases: [${aliases.map(escapeYaml).join(', ')}]`] : []),
      '---',
      '',
      `# ${node.label}`,
      '',
      `> **${node.type.toUpperCase()}** · Appears across **${docCount}** source(s) · Graph weight \`${node.weight}\` · ${node.degree} total connections.${aliases.length > 0 ? ` Merged aliases: ${aliases.join(', ')}.` : ''}`,
      '',
    ]

    if (contradictions.length > 0) {
      lines.push('## Flagged Tensions / Contradictions')
      for (const { edge, peer } of contradictions) {
        const ev = edge.evidence[0]
        lines.push(
          `- **Contradicts** ${wikiLinkFor(peer.label, nodeWikiMap.get(peer.id))}${ev ? ` (\`${ev.documentPath}:${ev.lineStart}\`: "${ev.excerpt}")` : ''}`,
        )
      }
      lines.push('')
    }

    if (node.evidence.length > 0) {
      lines.push('## Evidence & Citations')
      const byDoc = new Map<string, typeof node.evidence>()
      for (const ev of node.evidence) {
        if (!byDoc.has(ev.documentPath)) byDoc.set(ev.documentPath, [])
        byDoc.get(ev.documentPath)!.push(ev)
      }
      for (const [docPath, evList] of byDoc.entries()) {
        const docNode = docNodes.find((d) => String(d.metadata?.path ?? d.canonicalKey) === docPath)
        const docHeader = docNode ? wikiLinkFor(docNode.label, nodeWikiMap.get(docNode.id)) : `\`${docPath}\``
        lines.push(`### ${docHeader}`)
        for (const ev of evList) {
          const sec = ev.sectionHeading ? ` · § ${ev.sectionHeading}` : ''
          const pg = ev.pageNumber ? ` · p.${ev.pageNumber}` : ''
          lines.push(`- \`${ev.documentPath}:${ev.lineStart}${pg}\`${sec}`)
          lines.push(`  > ${ev.excerpt}`)
        }
      }
      lines.push('')
    }

    if (peerConcepts.length > 0) {
      lines.push('## Related Concepts & Backlinks')
      const seen = new Set<string>()
      for (const { edge, peer } of peerConcepts.slice(0, 24)) {
        if (seen.has(peer.id)) continue
        seen.add(peer.id)
        const prov = edge.provenance === 'llm' ? ' *(AI quote-verified)*' : edge.provenance === 'user' ? ' *(user curated)*' : ''
        lines.push(
          `- ${wikiLinkFor(peer.label, nodeWikiMap.get(peer.id))} — \`${edge.type}\`${edge.label ? ` (${edge.label})` : ''}${prov}`,
        )
      }
      lines.push('')
    }

    lines.push('---', `Back to [[index|Wiki Index]]`)

    writeWikiFile(relPath, lines.join('\n'), {
      title: node.label,
      kind: 'concept',
      nodeId: node.id,
      summary: oneLineSummary(node.evidence[0]?.excerpt, `${node.type} across ${docCount} source(s)`),
    })
  }

  // 3. Compile cluster hub pages (clusters/*.md)
  for (const cluster of graph.clusters) {
    const relPath = clusterWikiMap.get(cluster.id)!
    const cNodes = cluster.nodeIds.map((id) => nodeMap.get(id)).filter((n): n is GraphNode => Boolean(n))
    const cDocs = cNodes.filter((n) => n.type === 'document')
    const cConcepts = cNodes.filter((n) => ['concept', 'entity', 'symbol'].includes(n.type)).sort((a, b) => b.weight - a.weight)

    const lines: string[] = [
      '---',
      `title: ${escapeYaml(cluster.label)}`,
      `kind: cluster`,
      `clusterId: ${escapeYaml(cluster.id)}`,
      `nodeCount: ${cluster.nodeIds.length}`,
      '---',
      '',
      `# Cluster: ${cluster.label}`,
      '',
      `Contains **${cDocs.length}** source document(s) and **${cConcepts.length}** key concepts/symbols.`,
      '',
    ]

    if (cDocs.length > 0) {
      lines.push('## Source Documents in Cluster')
      for (const d of cDocs) {
        lines.push(`- ${wikiLinkFor(d.label, nodeWikiMap.get(d.id))} (\`${String(d.metadata?.path ?? d.canonicalKey)}\`)`)
      }
      lines.push('')
    }

    if (cConcepts.length > 0) {
      lines.push('## Concepts & Symbols in Cluster')
      for (const c of cConcepts.slice(0, 30)) {
        lines.push(`- ${wikiLinkFor(c.label, nodeWikiMap.get(c.id))} \`[${c.type}]\` (weight ${c.weight})`)
      }
      lines.push('')
    }

    lines.push('---', `Back to [[index|Wiki Index]]`)

    writeWikiFile(relPath, lines.join('\n'), {
      title: `Cluster: ${cluster.label}`,
      kind: 'cluster',
      clusterId: cluster.id,
      summary: `${cDocs.length} docs, top concepts: ${cluster.topConcepts.slice(0, 4).join(', ') || cluster.label}`,
    })
  }

  // 3b. Compile Dynamic On-the-Fly Category hub pages (categories/*.md)
  const categoriesList = graph.categories ?? []
  const catById = new Map(categoriesList.map((c) => [c.id, c]))
  for (const cat of categoriesList) {
    const relPath = nodeWikiMap.get(cat.id) ?? `categories/${cat.slug}.md`
    const catDocs = cat.docIds
      .map((did) => docNodes.find((d) => d.id === `doc:${did}` || d.canonicalKey === did))
      .filter((n): n is GraphNode => Boolean(n))
    const catConcepts = cat.nodeIds
      .map((nid) => nodeMap.get(nid))
      .filter((n): n is GraphNode => Boolean(n && ['concept', 'entity', 'symbol'].includes(n.type)))
      .sort((a, b) => b.weight - a.weight)

    const lines: string[] = [
      '---',
      `title: ${escapeYaml(cat.label)}`,
      `kind: category`,
      `categoryId: ${escapeYaml(cat.id)}`,
      `source: ${escapeYaml(cat.source)}`,
      `documentCount: ${cat.docIds.length}`,
      `chunkCount: ${cat.chunkIds.length}`,
      '---',
      '',
      `# Category: ${cat.label}`,
      '',
      `> Dynamically induced category (\`${cat.source}\`) · **${cat.docIds.length}** document(s) · **${cat.chunkIds.length}** semantic chunk(s) · Coherence \`${cat.coherenceScore}\``,
      '',
    ]
    if (cat.topTerms.length > 0) {
      lines.push(`**Defining Terms:** ${cat.topTerms.map((t) => `\`${t}\``).join(', ')}`, '')
    }
    if (cat.relatedCategoryIds.length > 0) {
      lines.push('## Related Categories')
      for (const peerId of cat.relatedCategoryIds) {
        const peer = catById.get(peerId)
        if (peer) lines.push(`- ${wikiLinkFor(peer.label, `categories/${peer.slug}.md`)} (${peer.docIds.length} docs)`)
      }
      lines.push('')
    }
    if (catDocs.length > 0) {
      lines.push('## Source Documents')
      for (const d of catDocs.slice(0, 120)) {
        const chCount = Number(d.metadata?.chunkCount ?? 1)
        lines.push(`- ${wikiLinkFor(d.label, nodeWikiMap.get(d.id))} (\`${String(d.metadata?.path ?? d.canonicalKey)}\`, ${chCount} chunk(s))`)
      }
      lines.push('')
    }
    if (catConcepts.length > 0) {
      lines.push('## Domain Concepts & Symbols')
      for (const c of catConcepts.slice(0, 40)) {
        lines.push(`- ${wikiLinkFor(c.label, nodeWikiMap.get(c.id))} \`[${c.type}]\` (weight ${c.weight})`)
      }
      lines.push('')
    }
    lines.push('---', `Back to [[index|Wiki Index]]`)

    writeWikiFile(relPath, lines.join('\n'), {
      title: `Category: ${cat.label}`,
      kind: 'category',
      nodeId: cat.id,
      categoryId: cat.id,
      summary: `${cat.docIds.length} docs · ${cat.topTerms.slice(0, 4).join(', ')}`,
    })
  }

  // 4. Write master Karpathy index.md (bounded for 100k–200k scalability)
  const indexLines: string[] = [
    '---',
    `title: ${escapeYaml(`${graph.name} — Wiki Index`)}`,
    `graphId: ${escapeYaml(graph.graphId)}`,
    `source: ${escapeYaml(graph.rootPathLabel)}`,
    `updatedAt: ${escapeYaml(graph.updatedAt)}`,
    '---',
    '',
    `# ${graph.name} — Knowledge Wiki Index`,
    '',
    `> **Karpathy-Style Compiled Markdown Knowledge Base** (no vector store — pure linked Markdown + Bloom shard index + graph provenance).`,
    `> Source: \`${graph.rootPathLabel}\` · **${graph.summary.documentCount}** sources · **${graph.chunkCount ?? graph.summary.chunkCount ?? 0}** chunks · **${categoriesList.length}** dynamic categories · **${graph.summary.nodeCount}** nodes · **${graph.summary.edgeCount}** edges · Updated \`${graph.updatedAt.slice(0, 16)}\``,
    '',
    `- Read [[log|Wiki Changelog]] for chronological updates.`,
    '',
  ]

  if (categoriesList.length > 0) {
    indexLines.push('## Dynamic Categories (Induced On-the-Fly)')
    for (const cat of categoriesList.slice(0, 50)) {
      const terms = cat.topTerms.slice(0, 4).join(', ')
      indexLines.push(
        `- ${wikiLinkFor(cat.label, `categories/${cat.slug}.md`)} (${cat.docIds.length} docs, ${cat.chunkIds.length} chunks)${terms ? ` — ${terms}` : ''}`,
      )
    }
    indexLines.push('')
  }

  if (graph.summary.bridgeConcepts.length > 0) {
    indexLines.push('## Bridge Concepts (Cross-Document Hubs)')
    for (const b of graph.summary.bridgeConcepts) {
      const node = nodeMap.get(b.id)
      const excerpt = oneLineSummary(node?.evidence[0]?.excerpt, `connects ${b.documentCount} documents`)
      indexLines.push(`- ${wikiLinkFor(b.label, nodeWikiMap.get(b.id))} (${b.documentCount} docs) — ${excerpt}`)
    }
    indexLines.push('')
  }

  if (graph.clusters.length > 0) {
    indexLines.push('## Topic Clusters')
    for (const c of graph.clusters.slice(0, 20)) {
      const topics = c.topConcepts.slice(0, 4).join(', ')
      indexLines.push(
        `- ${wikiLinkFor(c.label, clusterWikiMap.get(c.id))} (${c.nodeIds.length} nodes)${topics ? ` — ${topics}` : ''}`,
      )
    }
    indexLines.push('')
  }

  indexLines.push(`## Source Pages (${docNodes.length} total)`)
  for (const d of docNodes.slice(0, 200)) {
    const excerpt = oneLineSummary(d.evidence[0]?.excerpt, String(d.metadata?.path ?? d.canonicalKey))
    indexLines.push(`- ${wikiLinkFor(d.label, nodeWikiMap.get(d.id))} (\`${String(d.metadata?.path ?? d.canonicalKey)}\`) — ${excerpt}`)
  }
  if (docNodes.length > 200) {
    indexLines.push(`- *(${docNodes.length - 200} additional sources indexed in Bloom directory & category pages — use \`bloom_probe\` to search cleanly)*`)
  }
  indexLines.push('')

  indexLines.push('## Concept & Symbol Pages')
  for (const c of conceptNodes.slice(0, 120)) {
    const excerpt = oneLineSummary(c.evidence[0]?.excerpt, c.type)
    indexLines.push(`- ${wikiLinkFor(c.label, nodeWikiMap.get(c.id))} \`[${c.type}]\` — ${excerpt}`)
  }
  indexLines.push('')

  writeWikiFile('index.md', indexLines.join('\n'), {
    title: `${graph.name} — Index`,
    kind: 'index',
    summary: `Master index of ${docNodes.length} sources, ${categoriesList.length} categories, and ${conceptNodes.length} concepts`,
  })

  // 4b. Persist sharded BloomDirectoryIndex + chunks/*.json (preserves existing shards if graph was reloaded without raw bodies)
  const artifacts = getGraphBuildArtifacts(graph)
  if (artifacts) {
    saveBloomDirectory(wikiDir, artifacts.bloomIndex, artifacts.chunks)
  } else if (!fs.existsSync(path.join(wikiDir, 'bloom-index.json'))) {
    const fallbackChunks: DocumentChunkRecord[] = docNodes.map((d) => {
      const catIds = Array.isArray(d.metadata?.categoryIds) ? (d.metadata?.categoryIds as string[]) : []
      const text = [d.label, String(d.metadata?.path ?? ''), ...d.evidence.map((e) => e.excerpt)].join('\n')
      return {
        id: `chunk:${d.canonicalKey}:0`,
        documentId: d.canonicalKey,
        documentPath: String(d.metadata?.path ?? d.canonicalKey),
        documentTitle: d.label,
        chunkIndex: 0,
        lineStart: d.evidence[0]?.lineStart ?? 1,
        lineEnd: d.evidence[0]?.lineEnd ?? 1,
        tokenCount: estimateTokens(text),
        summary: oneLineSummary(d.evidence[0]?.excerpt, d.label),
        text,
        keyTerms: [],
        categoryIds: catIds,
        bloom: '',
      }
    })
    const fallbackIdx = buildBloomDirectoryIndex({
      graphId: graph.graphId,
      categories: categoriesList,
      chunks: fallbackChunks,
    })
    saveBloomDirectory(wikiDir, fallbackIdx, fallbackChunks)
  }

  // 5. Ensure log.md exists / append entry if requested
  if (options?.logAction) {
    appendWikiLog(baseStorageDir, graph.graphId, options.logAction, graph.name, [
      options.logDetail ?? `${graph.summary.documentCount} sources, ${graph.summary.nodeCount} nodes, ${graph.summary.edgeCount} edges`,
    ])
  } else if (!fs.existsSync(path.join(wikiDir, 'log.md'))) {
    appendWikiLog(baseStorageDir, graph.graphId, 'ingest', graph.name, [
      `Compiled ${docNodes.length} source pages and ${conceptNodes.length} concept pages from ${graph.rootPathLabel}`,
    ])
  }

  const logContent = fs.readFileSync(path.join(wikiDir, 'log.md'), 'utf-8')
  pages.push({
    relPath: 'log.md',
    title: 'Wiki Log',
    kind: 'log',
    summary: 'Chronological ingestion and curation history',
    byteSize: Buffer.byteLength(logContent, 'utf-8'),
  })

  return { wikiDir, pageCount: pages.length, pages }
}

export function listWikiPages(baseStorageDir: string, graphId: string): WikiPageMeta[] {
  const wikiDir = resolveWikiDir(baseStorageDir, graphId)
  if (!fs.existsSync(wikiDir)) return []

  const results: WikiPageMeta[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        const relPath = path.relative(wikiDir, full).replaceAll('\\', '/')
        const raw = fs.readFileSync(full, 'utf-8')
        const kind: WikiPageKind =
          relPath === 'index.md'
            ? 'index'
            : relPath === 'log.md'
              ? 'log'
              : relPath.startsWith('categories/')
                ? 'category'
                : relPath.startsWith('sources/')
                  ? 'source'
                  : relPath.startsWith('clusters/')
                    ? 'cluster'
                    : 'concept'
        const titleMatch = raw.match(/^#\s+(.+)$/m)
        const nodeIdMatch = raw.match(/^nodeId:\s*"([^"]+)"/m)
        const clusterIdMatch = raw.match(/^clusterId:\s*"([^"]+)"/m)
        const categoryIdMatch = raw.match(/^categoryId:\s*"([^"]+)"/m)
        const firstQuote = raw.match(/^>\s+(.+)$/m)
        results.push({
          relPath,
          title: titleMatch?.[1]?.trim() || relPath,
          kind,
          ...(nodeIdMatch?.[1] ? { nodeId: nodeIdMatch[1] } : {}),
          ...(clusterIdMatch?.[1] ? { clusterId: clusterIdMatch[1] } : {}),
          ...(categoryIdMatch?.[1] ? { categoryId: categoryIdMatch[1] } : {}),
          summary: oneLineSummary(firstQuote?.[1], relPath),
          byteSize: Buffer.byteLength(raw, 'utf-8'),
        })
      }
    }
  }
  walk(wikiDir)

  const order: Record<WikiPageKind, number> = { index: 0, log: 1, category: 2, cluster: 3, source: 4, concept: 5 }
  return results.sort((a, b) => order[a.kind] - order[b.kind] || a.title.localeCompare(b.title))
}

export function readWikiPage(
  baseStorageDir: string,
  graphId: string,
  relPath: string,
): { relPath: string; content: string; nodeId?: string } | null {
  const wikiDir = resolveWikiDir(baseStorageDir, graphId)
  const cleanRel = relPath.replace(/^\/+/, '').replaceAll('\\', '/')
  const normalized = cleanRel.endsWith('.md') ? cleanRel : `${cleanRel}.md`
  const resolved = path.resolve(wikiDir, normalized)
  if (!resolved.startsWith(wikiDir + path.sep) && resolved !== path.join(wikiDir, 'index.md')) {
    throw new Error('Path traversal rejected.')
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null
  const content = fs.readFileSync(resolved, 'utf-8')
  const nodeIdMatch = content.match(/^nodeId:\s*"([^"]+)"/m)
  return {
    relPath: path.relative(wikiDir, resolved).replaceAll('\\', '/'),
    content,
    ...(nodeIdMatch?.[1] ? { nodeId: nodeIdMatch[1] } : {}),
  }
}

export function grepWikiPages(
  baseStorageDir: string,
  graphId: string,
  query: string,
  limit = 20,
): WikiGrepMatch[] {
  const clean = query.trim().toLowerCase()
  if (!clean) return []
  const tokens = clean.split(/\s+/).filter(Boolean)
  const pages = listWikiPages(baseStorageDir, graphId)
  const wikiDir = resolveWikiDir(baseStorageDir, graphId)
  const matches: WikiGrepMatch[] = []

  for (const p of pages) {
    if (p.kind === 'log') continue
    const raw = fs.readFileSync(path.join(wikiDir, p.relPath), 'utf-8')
    const lines = raw.split(/\r?\n/)
    let bestScore = 0
    let bestLine = 1
    let bestExcerpt = p.summary

    const titleLower = p.title.toLowerCase()
    if (titleLower === clean) bestScore += 80
    else if (titleLower.includes(clean)) bestScore += 45

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? ''
      const lower = line.toLowerCase()
      if (!lower.trim()) continue
      let lineScore = 0
      if (lower.includes(clean)) lineScore += 25
      if (tokens.length > 0) {
        const hitCount = tokens.filter((t) => lower.includes(t)).length
        if (hitCount > 0) lineScore += (hitCount / tokens.length) * 18
      }
      if (line.startsWith('#')) lineScore *= 1.4
      if (lineScore > bestScore) {
        bestScore = lineScore
        bestLine = i + 1
        bestExcerpt = oneLineSummary(line.replace(/^#+\s*/, '').replace(/^>\s*/, ''), p.summary)
      }
    }

    if (bestScore > 0) {
      matches.push({
        relPath: p.relPath,
        title: p.title,
        kind: p.kind,
        ...(p.nodeId ? { nodeId: p.nodeId } : {}),
        score: Math.round(bestScore * 100) / 100,
        lineStart: bestLine,
        excerpt: bestExcerpt,
      })
    }
  }

  return matches.sort((a, b) => b.score - a.score || a.relPath.localeCompare(b.relPath)).slice(0, limit)
}

export function probeGraphBloom(
  baseStorageDir: string,
  graphId: string,
  params: { queryTerms: string[]; matchMode?: 'any' | 'all'; categoryId?: string; limit?: number },
): BloomProbeResult {
  const wikiDir = resolveWikiDir(baseStorageDir, graphId)
  const index = loadBloomDirectory(wikiDir)
  if (!index) {
    return {
      graphId,
      queryTerms: params.queryTerms,
      matchMode: params.matchMode === 'all' ? 'all' : 'any',
      matchedCategories: [],
      hits: [],
      metrics: {
        totalDocs: 0,
        totalChunks: 0,
        shardsTotal: 0,
        shardsScanned: 0,
        shardsPruned: 0,
        chunksEvaluated: 0,
        chunksMatched: 0,
        pruneRatio: 1,
        latencyMs: 0,
      },
    }
  }
  return probeBloomIndex(index, params)
}

export function readGraphChunk(
  baseStorageDir: string,
  graphId: string,
  params: {
    chunkId?: string
    documentId?: string
    chunkIndex?: number
    compress?: boolean
    queryTerms?: string[]
    tokenBudget?: number
  },
): {
  found: boolean
  chunk?: {
    id: string
    documentId: string
    documentPath: string
    documentTitle: string
    chunkIndex: number
    lineStart: number
    lineEnd: number
    sectionHeading?: string
    originalTokens: number
    returnedTokens: number
    compressionRatio: number
    content: string
    categoryIds: string[]
    prevChunkId?: string
    nextChunkId?: string
  }
} {
  const wikiDir = resolveWikiDir(baseStorageDir, graphId)
  let targetChunkId = params.chunkId?.trim()
  if (!targetChunkId && params.documentId) {
    const idx = Math.max(0, Math.floor(params.chunkIndex ?? 0))
    targetChunkId = `chunk:${params.documentId}:${idx}`
  }
  if (!targetChunkId) return { found: false }

  const chunk = readShardedChunk(wikiDir, targetChunkId)
  if (!chunk) return { found: false }

  const citationPrefix = `[${chunk.documentPath}:${chunk.lineStart}-${chunk.lineEnd}${chunk.sectionHeading ? ` § ${chunk.sectionHeading}` : ''}] (${chunk.documentTitle})`
  const shouldCompress = params.compress !== false
  const budget = Math.max(50, Math.min(1200, Math.floor(params.tokenBudget ?? 280)))

  if (shouldCompress) {
    const comp = compressMarkdownChunk(chunk.text, {
      tokenBudget: budget,
      queryTerms: params.queryTerms,
      citationPrefix,
    })
    return {
      found: true,
      chunk: {
        id: chunk.id,
        documentId: chunk.documentId,
        documentPath: chunk.documentPath,
        documentTitle: chunk.documentTitle,
        chunkIndex: chunk.chunkIndex,
        lineStart: chunk.lineStart,
        lineEnd: chunk.lineEnd,
        ...(chunk.sectionHeading ? { sectionHeading: chunk.sectionHeading } : {}),
        originalTokens: comp.originalTokens,
        returnedTokens: comp.compressedTokens,
        compressionRatio: comp.ratio,
        content: comp.compressed,
        categoryIds: chunk.categoryIds,
        ...(chunk.prevChunkId ? { prevChunkId: chunk.prevChunkId } : {}),
        ...(chunk.nextChunkId ? { nextChunkId: chunk.nextChunkId } : {}),
      },
    }
  }

  const rawOut = `${citationPrefix}\n${chunk.text}`
  return {
    found: true,
    chunk: {
      id: chunk.id,
      documentId: chunk.documentId,
      documentPath: chunk.documentPath,
      documentTitle: chunk.documentTitle,
      chunkIndex: chunk.chunkIndex,
      lineStart: chunk.lineStart,
      lineEnd: chunk.lineEnd,
      ...(chunk.sectionHeading ? { sectionHeading: chunk.sectionHeading } : {}),
      originalTokens: estimateTokens(chunk.text),
      returnedTokens: estimateTokens(rawOut),
      compressionRatio: 1,
      content: rawOut,
      categoryIds: chunk.categoryIds,
      ...(chunk.prevChunkId ? { prevChunkId: chunk.prevChunkId } : {}),
      ...(chunk.nextChunkId ? { nextChunkId: chunk.nextChunkId } : {}),
    },
  }
}

export function browseGraphWikiIndex(
  baseStorageDir: string,
  graphId: string,
  params?: { relPath?: string; offset?: number; limit?: number; tokenBudget?: number },
): {
  relPath: string
  totalLines: number
  offset: number
  nextOffset: number | null
  estimatedTokens: number
  content: string
} | null {
  const relPath = params?.relPath?.trim() || 'index.md'
  const page = readWikiPage(baseStorageDir, graphId, relPath)
  if (!page) return null

  const lines = page.content.split(/\r?\n/)
  const offset = Math.max(0, Math.floor(params?.offset ?? 0))
  const limit = Math.max(10, Math.min(200, Math.floor(params?.limit ?? 60)))
  const tokenBudget = Math.max(80, Math.min(1600, Math.floor(params?.tokenBudget ?? 420)))
  const charBudget = tokenBudget * 4

  const collected: string[] = []
  let chars = 0
  let endIdx = offset
  for (let i = offset; i < Math.min(lines.length, offset + limit); i++) {
    const ln = lines[i] ?? ''
    if (chars + ln.length + 1 > charBudget && collected.length > 0) break
    collected.push(ln)
    chars += ln.length + 1
    endIdx = i + 1
  }

  const content = collected.join('\n')
  return {
    relPath: page.relPath,
    totalLines: lines.length,
    offset,
    nextOffset: endIdx < lines.length ? endIdx : null,
    estimatedTokens: estimateTokens(content),
    content,
  }
}
