import {
  compressMarkdownChunk,
  estimateTokens,
} from './graphWispBloom.js'
import {
  queryKnowledgeGraph,
  type GraphEdgeType,
  type KnowledgeGraph,
} from './graphWispEngine.js'
import {
  browseGraphWikiIndex,
  probeGraphBloom,
  readGraphChunk,
} from './graphWispWiki.js'

export interface LocalHarnessOptions {
  baseUrl?: string
  model?: string
  apiKey?: string
  contextWindowTokens?: number
  responseReserveTokens?: number
  maxSteps?: number
  categoryId?: string
}

export interface HarnessTraceStep {
  step: number
  tool: string
  args: Record<string, unknown>
  promptTokensBeforeCall: number
  toolResultTokens: number
  compressedScratchpadTokens: number
  pruneRatio?: number
  durationMs: number
  preview: string
}

export interface LocalHarnessResult {
  ok: boolean
  graphId: string
  question: string
  model: string
  baseUrl: string
  fallbackUsed: boolean
  contextWindowTokens: number
  maxPromptTokensObserved: number
  steps: HarnessTraceStep[]
  citedChunks: Array<{
    chunkId: string
    documentPath: string
    lineStart: number
    lineEnd: number
    returnedTokens: number
    originalTokens: number
  }>
  answer: string
  error?: string
}

type HarnessChatMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant'
      content: string | null
      tool_calls?: Array<{
        id: string
        type: 'function'
        function: { name: string; arguments: string }
      }>
    }
  | { role: 'tool'; tool_call_id: string; content: string }

const DEFAULT_LOCAL_BASE_URL = 'http://127.0.0.1:11434/v1'
const DEFAULT_LOCAL_MODEL = 'qwen2.5:3b'

const HARNESS_TOOLS = [
  {
    type: 'function' as const,
    function: {
      name: 'bloom_probe',
      description:
        'Bloom filter probe across all categories, shards, and doc chunks. Fast O(1) shard pruning without reading full docs.',
      parameters: {
        type: 'object',
        properties: {
          queryTerms: {
            type: 'array',
            items: { type: 'string' },
            description: '2-8 domain keywords or phrases to probe via Bloom filters.',
          },
          matchMode: { type: 'string', enum: ['any', 'all'] },
          categoryId: { type: 'string', description: 'Optional category:<slug> filter.' },
          limit: { type: 'number', description: 'Max compressed hits (default 8).' },
        },
        required: ['queryTerms'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'graph_traverse',
      description:
        'Walk 1-2 hops from any nodeId (category, document, concept, chunk) to inspect linked neighbors within token budget.',
      parameters: {
        type: 'object',
        properties: {
          nodeId: { type: 'string' },
          depth: { type: 'number' },
          limit: { type: 'number' },
        },
        required: ['nodeId'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'chunk_read',
      description:
        'Read one bounded, token-compressed chunk with [file:line] provenance + next/prev chunk pointers.',
      parameters: {
        type: 'object',
        properties: {
          chunkId: { type: 'string' },
          queryTerms: { type: 'array', items: { type: 'string' } },
          tokenBudget: { type: 'number' },
        },
        required: ['chunkId'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'wiki_browse',
      description:
        'Read paginated Karpathy Markdown wiki index.md or categories/*.md in small ~360-token slices.',
      parameters: {
        type: 'object',
        properties: {
          relPath: { type: 'string', description: 'Default "index.md" or "categories/<slug>.md".' },
          offset: { type: 'number', description: 'Line offset for pagination.' },
        },
      },
    },
  },
]

const TOOL_SCHEMA_TOKENS = estimateTokens(JSON.stringify(HARNESS_TOOLS))

function isLocalEndpoint(baseUrl: string): boolean {
  try {
    const h = new URL(baseUrl).hostname
    return h === '127.0.0.1' || h === 'localhost' || h === '::1'
  } catch {
    return false
  }
}

function estimateMessagesTokens(messages: HarnessChatMessage[]): number {
  let total = 0
  for (const m of messages) {
    total += 6
    if (m.content) total += estimateTokens(m.content)
    if (m.role === 'assistant' && m.tool_calls) {
      total += estimateTokens(JSON.stringify(m.tool_calls))
    }
  }
  return total + TOOL_SCHEMA_TOKENS
}

/**
 * Compact older tool outputs into a tight cited Evidence Scratchpad whenever
 * the conversation approaches the 4K prompt ceiling, guaranteeing every local
 * model request fits cleanly inside `promptBudgetTokens`.
 */
function compactMessagesToBudget(
  messages: HarnessChatMessage[],
  scratchpadLines: string[],
  promptBudgetTokens: number,
): { messages: HarnessChatMessage[]; totalTokens: number } {
  const sysMsg = messages[0]!
  const userMsg = messages[1]!
  const rest = messages.slice(2)

  // Rebuild system message with bounded Evidence Scratchpad
  const baseSys = (sysMsg.content ?? '').split('\n## Evidence Scratchpad')[0]!.trim()
  const scratchpadText =
    scratchpadLines.length > 0
      ? `\n\n## Evidence Scratchpad (Compressed Visited Notes)\n${scratchpadLines.slice(-14).join('\n')}`
      : ''
  const rebuiltSys: HarnessChatMessage = {
    role: 'system',
    content: `${baseSys}${scratchpadText}`,
  }

  let candidate: HarnessChatMessage[] = [rebuiltSys, userMsg, ...rest]
  let tokens = estimateMessagesTokens(candidate)

  // Drop oldest assistant+tool turn pairs from `rest` while keeping at least the most recent pair
  while (tokens > promptBudgetTokens && rest.length > 2) {
    const removed = rest.shift()!
    if (removed.role === 'assistant' && removed.tool_calls) {
      const tcIds = new Set(removed.tool_calls.map((t) => t.id))
      while (rest.length > 0 && rest[0]!.role === 'tool' && tcIds.has(rest[0]!.tool_call_id)) {
        rest.shift()
      }
    }
    candidate = [rebuiltSys, userMsg, ...rest]
    tokens = estimateMessagesTokens(candidate)
  }

  // Final hard squeeze on oldest tool content or scratchpad if still tight
  if (tokens > promptBudgetTokens) {
    const squeezedScratch =
      scratchpadLines.length > 0
        ? `\n\n## Evidence Scratchpad\n${scratchpadLines.slice(-6).join('\n')}`
        : ''
    rebuiltSys.content = compressMarkdownChunk(`${baseSys}${squeezedScratch}`, {
      tokenBudget: Math.max(260, Math.floor(promptBudgetTokens * 0.4)),
    }).compressed
    for (const m of rest) {
      if (m.role === 'tool' && estimateTokens(m.content) > 280) {
        m.content = compressMarkdownChunk(m.content, { tokenBudget: 240 }).compressed
      }
    }
    candidate = [rebuiltSys, userMsg, ...rest]
    tokens = estimateMessagesTokens(candidate)
  }

  return { messages: candidate, totalTokens: tokens }
}

export function executeHarnessTool(params: {
  storageDir: string
  graph: KnowledgeGraph
  toolName: string
  args: Record<string, unknown>
  defaultCategoryId?: string
}): {
  payload: Record<string, unknown>
  compactText: string
  pruneRatio?: number
  citedChunk?: LocalHarnessResult['citedChunks'][number]
} {
  const { storageDir, graph, toolName, args } = params
  const graphId = graph.graphId

  if (toolName === 'bloom_probe' || toolName === 'graphwisp.bloom_probe') {
    const rawTerms = Array.isArray(args.queryTerms)
      ? args.queryTerms.map(String).filter(Boolean)
      : typeof args.query === 'string'
        ? args.query.split(/\s+/).filter(Boolean)
        : []
    const matchMode = args.matchMode === 'all' ? 'all' : 'any'
    const categoryId = typeof args.categoryId === 'string' && args.categoryId.trim()
      ? args.categoryId.trim()
      : params.defaultCategoryId
    const limit = Math.max(1, Math.min(12, Math.floor(Number(args.limit ?? 8))))

    const probe = probeGraphBloom(storageDir, graphId, {
      queryTerms: rawTerms,
      matchMode,
      categoryId,
      limit,
    })

    const compactPayload = {
      metrics: probe.metrics,
      categories: probe.matchedCategories.slice(0, 6).map((c) => ({
        id: c.categoryId,
        label: c.label,
        docs: c.docCount,
        chunks: c.chunkCount,
      })),
      hits: probe.hits.slice(0, limit).map((h) => ({
        chunkId: h.chunkId,
        path: `${h.documentPath}:L${h.lineStart}-${h.lineEnd}`,
        title: h.documentTitle,
        score: h.score,
        terms: h.matchedTerms.slice(0, 5),
        teaser: h.summary.slice(0, 140),
      })),
    }
    return {
      payload: compactPayload,
      compactText: compressMarkdownChunk(JSON.stringify(compactPayload), { tokenBudget: 440 }).compressed,
      pruneRatio: probe.metrics.pruneRatio,
    }
  }

  if (toolName === 'chunk_read' || toolName === 'graphwisp.chunk_read') {
    const chunkId = typeof args.chunkId === 'string' ? args.chunkId : undefined
    const documentId = typeof args.documentId === 'string' ? args.documentId : undefined
    const chunkIndex = typeof args.chunkIndex === 'number' ? args.chunkIndex : undefined
    const queryTerms = Array.isArray(args.queryTerms) ? args.queryTerms.map(String) : undefined
    const tokenBudget = Math.max(80, Math.min(420, Math.floor(Number(args.tokenBudget ?? 240))))

    const res = readGraphChunk(storageDir, graphId, {
      chunkId,
      documentId,
      chunkIndex,
      compress: true,
      queryTerms,
      tokenBudget,
    })
    if (!res.found || !res.chunk) {
      return {
        payload: { found: false, chunkId: chunkId ?? null },
        compactText: JSON.stringify({ found: false, chunkId: chunkId ?? null }),
      }
    }

    const ch = res.chunk
    const compactPayload = {
      found: true,
      id: ch.id,
      citation: `${ch.documentPath}:L${ch.lineStart}-${ch.lineEnd}`,
      title: ch.documentTitle,
      tokens: `${ch.returnedTokens}/${ch.originalTokens}`,
      prevChunkId: ch.prevChunkId ?? null,
      nextChunkId: ch.nextChunkId ?? null,
      content: ch.content,
    }
    return {
      payload: compactPayload,
      compactText: JSON.stringify(compactPayload),
      citedChunk: {
        chunkId: ch.id,
        documentPath: ch.documentPath,
        lineStart: ch.lineStart,
        lineEnd: ch.lineEnd,
        returnedTokens: ch.returnedTokens,
        originalTokens: ch.originalTokens,
      },
    }
  }

  if (toolName === 'graph_traverse' || toolName === 'graphwisp.traverse') {
    const nodeId = typeof args.nodeId === 'string' ? args.nodeId : ''
    const depth = Math.max(1, Math.min(2, Math.floor(Number(args.depth ?? 1))))
    const limit = Math.max(1, Math.min(18, Math.floor(Number(args.limit ?? 10))))
    const edgeTypes = Array.isArray(args.edgeTypes)
      ? (args.edgeTypes.map(String) as GraphEdgeType[])
      : undefined

    const q = queryKnowledgeGraph(graph, {
      mode: nodeId ? 'neighbors' : 'summary',
      nodeId: nodeId || undefined,
      depth,
      limit,
      edgeTypes,
    })
    const compactPayload = {
      seed: q.matchedNodes.slice(0, 3).map((n) => ({ id: n.id, type: n.type, label: n.label })),
      neighbors: q.neighborNodes.slice(0, limit).map((n) => ({
        id: n.id,
        type: n.type,
        label: n.label,
        path: n.metadata?.path ?? undefined,
      })),
      edges: q.edges.slice(0, limit).map((e) => `${e.source} -[${e.type}]-> ${e.target}`),
    }
    return {
      payload: compactPayload,
      compactText: compressMarkdownChunk(JSON.stringify(compactPayload), { tokenBudget: 360 }).compressed,
    }
  }

  if (toolName === 'wiki_browse' || toolName === 'graphwisp.wiki_browse') {
    const relPath = typeof args.relPath === 'string' && args.relPath.trim() ? args.relPath.trim() : 'index.md'
    const offset = typeof args.offset === 'number' ? args.offset : 0
    const page = browseGraphWikiIndex(storageDir, graphId, {
      relPath,
      offset,
      limit: 45,
      tokenBudget: 360,
    })
    const compactPayload = page ?? { error: `Wiki page ${relPath} not found.` }
    return {
      payload: compactPayload as Record<string, unknown>,
      compactText: JSON.stringify(compactPayload),
    }
  }

  return {
    payload: { error: `Unknown traversal tool "${toolName}".` },
    compactText: JSON.stringify({ error: `Unknown tool ${toolName}` }),
  }
}

/**
 * Run a 4K-context-window traversal loop over a GraphWisp graph of arbitrary size
 * (up to 100k–200k docs) using Bloom filter pruning, bounded chunk streaming,
 * and rolling token compression.
 */
export async function runLocalGraphRagLoop(params: {
  storageDir: string
  graph: KnowledgeGraph
  question: string
  options?: LocalHarnessOptions
}): Promise<LocalHarnessResult> {
  const { storageDir, graph, question } = params
  const opts = params.options ?? {}
  const baseUrl = (opts.baseUrl?.trim() || DEFAULT_LOCAL_BASE_URL).replace(/\/+$/, '')
  const model = opts.model?.trim() || DEFAULT_LOCAL_MODEL
  const apiKey = opts.apiKey?.trim() || ''
  const contextWindowTokens = Math.max(2048, Math.min(32768, Math.floor(opts.contextWindowTokens ?? 4096)))
  const responseReserveTokens = Math.max(384, Math.min(1200, Math.floor(opts.responseReserveTokens ?? 768)))
  const promptBudgetTokens = contextWindowTokens - responseReserveTokens
  const maxSteps = Math.max(2, Math.min(14, Math.floor(opts.maxSteps ?? 8)))

  const topCategories = (graph.categories ?? [])
    .slice(0, 12)
    .map((c) => `${c.id} ("${c.label}", ${c.docIds.length} docs)`)
    .join('; ')

  const systemPrompt = [
    `You are GraphWisp 4K Local Reasoner traversing "${graph.name}" (${graph.summary.documentCount} docs, ${graph.chunkCount ?? graph.summary.chunkCount ?? 0} chunks, zero vector store).`,
    `Context window budget is strictly ${contextWindowTokens} tokens. NEVER ask for full files.`,
    'Workflow:',
    '1. Call bloom_probe with crisp queryTerms to prune non-matching shards/docs in O(1).',
    '2. Call graph_traverse on matched categories/documents/concepts if multi-hop context is needed.',
    '3. Call chunk_read on top hit chunkIds to read compressed cited excerpts ([file:Lstart-Lend]).',
    '4. Synthesize a concise, grounded answer citing [path:Lstart-Lend].',
    topCategories ? `Top dynamic categories: ${topCategories}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const messages: HarnessChatMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: question.trim() },
  ]

  const steps: HarnessTraceStep[] = []
  const citedMap = new Map<string, LocalHarnessResult['citedChunks'][number]>()
  const scratchpadLines: string[] = []
  let maxPromptTokensObserved = estimateMessagesTokens(messages)

  const runDeterministicFallback = (errReason?: string): LocalHarnessResult => {
    const t0 = performance.now()
    const qTerms = question
      .split(/\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
    const probeOut = executeHarnessTool({
      storageDir,
      graph,
      toolName: 'bloom_probe',
      args: { queryTerms: qTerms, limit: 6 },
      defaultCategoryId: opts.categoryId,
    })
    const probeData = probeOut.payload as {
      metrics?: { pruneRatio?: number; totalDocs?: number; totalChunks?: number; shardsPruned?: number; shardsTotal?: number }
      categories?: Array<{ id: string; label: string; docs: number }>
      hits?: Array<{ chunkId: string; path: string; title: string; teaser: string }>
    }
    steps.push({
      step: steps.length + 1,
      tool: 'bloom_probe',
      args: { queryTerms: qTerms, limit: 6 },
      promptTokensBeforeCall: maxPromptTokensObserved,
      toolResultTokens: estimateTokens(probeOut.compactText),
      compressedScratchpadTokens: 0,
      pruneRatio: probeOut.pruneRatio,
      durationMs: Math.round(performance.now() - t0),
      preview: probeOut.compactText.slice(0, 260),
    })

    const excerpts: string[] = []
    for (const h of (probeData.hits ?? []).slice(0, 4)) {
      const tRead = performance.now()
      const readOut = executeHarnessTool({
        storageDir,
        graph,
        toolName: 'chunk_read',
        args: { chunkId: h.chunkId, queryTerms: qTerms, tokenBudget: 180 },
      })
      if (readOut.citedChunk) citedMap.set(readOut.citedChunk.chunkId, readOut.citedChunk)
      const ch = readOut.payload as { citation?: string; content?: string }
      if (ch.content) excerpts.push(ch.content)
      steps.push({
        step: steps.length + 1,
        tool: 'chunk_read',
        args: { chunkId: h.chunkId },
        promptTokensBeforeCall: maxPromptTokensObserved,
        toolResultTokens: estimateTokens(readOut.compactText),
        compressedScratchpadTokens: estimateTokens(excerpts.join('\n')),
        durationMs: Math.round(performance.now() - tRead),
        preview: (ch.content ?? h.teaser).slice(0, 260),
      })
    }

    const m = probeData.metrics
    const catSummary = (probeData.categories ?? []).map((c) => `${c.label} (${c.docs} docs)`).join(', ')
    const answerLines = [
      `Bloom Traversal Result (${m ? `pruned ${Math.round((m.pruneRatio ?? 0) * 100)}% across ${m.totalChunks ?? 0} chunks` : 'completed'}):`,
      catSummary ? `Matched Categories: ${catSummary}` : 'Matched Categories: (general corpus)',
      '',
      ...(excerpts.length > 0 ? excerpts : ['No matching chunks found for those query terms.']),
    ]
    const answer = compressMarkdownChunk(answerLines.join('\n'), { tokenBudget: responseReserveTokens }).compressed
    return {
      ok: true,
      graphId: graph.graphId,
      question,
      model,
      baseUrl,
      fallbackUsed: true,
      contextWindowTokens,
      maxPromptTokensObserved,
      steps,
      citedChunks: Array.from(citedMap.values()),
      answer,
      ...(errReason ? { error: errReason } : {}),
    }
  }

  if (!apiKey && !isLocalEndpoint(baseUrl)) {
    return runDeterministicFallback('No local model endpoint configured; executed deterministic Bloom traversal.')
  }

  const endpoint = `${baseUrl}/chat/completions`

  for (let step = 1; step <= maxSteps; step++) {
    const compacted = compactMessagesToBudget(messages, scratchpadLines, promptBudgetTokens)
    maxPromptTokensObserved = Math.max(maxPromptTokensObserved, compacted.totalTokens)

    let res: Response
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`
      res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages: compacted.messages,
          tools: HARNESS_TOOLS,
          tool_choice: 'auto',
          max_tokens: responseReserveTokens,
          temperature: 0.1,
        }),
        signal: AbortSignal.timeout(30000),
      })
    } catch (err) {
      return runDeterministicFallback(err instanceof Error ? err.message : String(err))
    }

    if (!res.ok) {
      return runDeterministicFallback(`Local LLM endpoint returned HTTP ${res.status}`)
    }

    const data = (await res.json()) as {
      error?: { message?: string }
      choices?: Array<{
        message?: {
          content?: string | null
          tool_calls?: Array<{
            id: string
            type: 'function'
            function: { name: string; arguments: string }
          }>
        }
      }>
    }
    if (data.error || !data.choices?.[0]?.message) {
      return runDeterministicFallback(data.error?.message || 'Empty response from model endpoint')
    }

    const msg = data.choices[0].message
    const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : []
    if (toolCalls.length === 0) {
      return {
        ok: true,
        graphId: graph.graphId,
        question,
        model,
        baseUrl,
        fallbackUsed: false,
        contextWindowTokens,
        maxPromptTokensObserved,
        steps,
        citedChunks: Array.from(citedMap.values()),
        answer: (msg.content ?? '').trim(),
      }
    }

    messages.push({
      role: 'assistant',
      content: msg.content ?? null,
      tool_calls: toolCalls,
    })

    for (const tc of toolCalls) {
      const tCall = performance.now()
      let parsedArgs: Record<string, unknown> = {}
      try {
        parsedArgs = tc.function.arguments ? (JSON.parse(tc.function.arguments) as Record<string, unknown>) : {}
      } catch {
        parsedArgs = {}
      }

      const executed = executeHarnessTool({
        storageDir,
        graph,
        toolName: tc.function.name,
        args: parsedArgs,
        defaultCategoryId: opts.categoryId,
      })

      if (executed.citedChunk) {
        citedMap.set(executed.citedChunk.chunkId, executed.citedChunk)
        scratchpadLines.push(
          `- [${executed.citedChunk.documentPath}:L${executed.citedChunk.lineStart}-${executed.citedChunk.lineEnd}] ${compressMarkdownChunk(executed.compactText, { tokenBudget: 55 }).compressed.replace(/\n+/g, ' ')}`,
        )
      } else {
        scratchpadLines.push(
          `- (${tc.function.name}) ${executed.compactText.replace(/\n+/g, ' ').slice(0, 140)}`,
        )
      }

      const toolTokens = estimateTokens(executed.compactText)
      steps.push({
        step,
        tool: tc.function.name,
        args: parsedArgs,
        promptTokensBeforeCall: compacted.totalTokens,
        toolResultTokens: toolTokens,
        compressedScratchpadTokens: estimateTokens(scratchpadLines.join('\n')),
        ...(executed.pruneRatio !== undefined ? { pruneRatio: executed.pruneRatio } : {}),
        durationMs: Math.round(performance.now() - tCall),
        preview: executed.compactText.slice(0, 260),
      })

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: executed.compactText,
      })
    }
  }

  return runDeterministicFallback(`Reached max traversal steps (${maxSteps})`)
}
