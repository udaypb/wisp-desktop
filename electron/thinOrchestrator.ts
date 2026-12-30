import { callMeshTool, getWispMeshStatus, listMeshTools, type WispMeshToolDescriptor } from './wispMesh.js'

export type OrchestratorOptions = {
  apiKey?: string
  baseUrl?: string
  model?: string
  maxSteps?: number
  appIds?: string[]
}

export type OrchestratorStep = {
  step: number
  tool: string
  appId: string
  transport: 'local' | 'direct-api' | 'mcp'
  durationMs: number
  ok: boolean
  arguments: Record<string, unknown>
  resultPreview: string
  error?: string
}

export type OrchestratorResult = {
  ok: boolean
  answer: string
  model: string
  baseUrl: string
  steps: OrchestratorStep[]
  error?: string
}

type ChatMessage =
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

const DEFAULT_BASE_URL = 'https://api.openai.com/v1'
const DEFAULT_MODEL = 'gpt-4o-mini'

function sanitizeToolFnName(name: string, used: Set<string>): string {
  const base = name.replace(/[^a-zA-Z0-9_-]/g, '__').slice(0, 64) || 'tool'
  let candidate = base
  let i = 1
  while (used.has(candidate)) {
    const suffix = `_${i++}`
    candidate = `${base.slice(0, 64 - suffix.length)}${suffix}`
  }
  used.add(candidate)
  return candidate
}

function isLocalEndpoint(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname
    return host === '127.0.0.1' || host === 'localhost' || host === '::1'
  } catch {
    return false
  }
}

function truncatePreview(value: unknown, maxLen = 500): string {
  const raw = typeof value === 'string' ? value : JSON.stringify(value)
  if (!raw) return ''
  return raw.length > maxLen ? `${raw.slice(0, maxLen)}…` : raw
}

function selectTools(appIds?: string[]): {
  tools: Array<{ type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }>
  nameMap: Map<string, WispMeshToolDescriptor>
} {
  const all = listMeshTools()
  const filtered = appIds?.length
    ? all.filter((t) => t.appId === 'wisp-mesh' || appIds.includes(t.appId))
    : all

  const used = new Set<string>()
  const nameMap = new Map<string, WispMeshToolDescriptor>()
  const tools = filtered.map((descriptor) => {
    const fnName = sanitizeToolFnName(descriptor.name, used)
    nameMap.set(fnName, descriptor)
    return {
      type: 'function' as const,
      function: {
        name: fnName,
        description: `[${descriptor.appId}] ${descriptor.description}`.slice(0, 500),
        parameters:
          descriptor.inputSchema && typeof descriptor.inputSchema === 'object'
            ? descriptor.inputSchema
            : { type: 'object', properties: {} },
      },
    }
  })

  return { tools, nameMap }
}

export async function runThinOrchestrator(goal: string, options: OrchestratorOptions = {}): Promise<OrchestratorResult> {
  const cleanGoal = goal.trim()
  const baseUrl = (options.baseUrl?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '')
  const model = options.model?.trim() || DEFAULT_MODEL
  const apiKey = options.apiKey?.trim() || ''
  const maxSteps = Math.max(1, Math.min(16, Math.floor(options.maxSteps ?? 8)))

  if (!cleanGoal) {
    return { ok: false, answer: '', model, baseUrl, steps: [], error: 'Goal cannot be empty.' }
  }

  if (!apiKey && !isLocalEndpoint(baseUrl)) {
    return {
      ok: false,
      answer: '',
      model,
      baseUrl,
      steps: [],
      error: 'OpenAI API key is required (or point Orchestrator Base URL to a local OpenAI-compatible server like Ollama).',
    }
  }

  const meshStatus = getWispMeshStatus()
  const { tools, nameMap } = selectTools(options.appIds)

  const appSummary = meshStatus.apps
    .map((a) => `- ${a.id} (${a.name}, status=${a.status}, tools=${a.toolCount}${a.directApiUrl ? `, api=${a.directApiUrl}` : ''}${a.mcpUrl ? `, mcp=${a.mcpUrl}` : ''})`)
    .join('\n')

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        'You are the thin orchestrator inside Wisp Desktop.',
        'You coordinate tools across locally hosted Wisp apps via the Wisp Local MCP Hub.',
        'Hosted apps currently registered:',
        appSummary || '(none)',
        'Use the minimum number of tool calls needed, prefer direct structured results, and give a concise final summary.',
      ].join('\n'),
    },
    { role: 'user', content: cleanGoal },
  ]

  const steps: OrchestratorStep[] = []
  const endpoint = `${baseUrl}/chat/completions`

  for (let step = 1; step <= maxSteps; step++) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages,
        ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
        temperature: 0.1,
      }),
      signal: AbortSignal.timeout(45000),
    })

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

    if (!res.ok || data.error) {
      return {
        ok: false,
        answer: '',
        model,
        baseUrl,
        steps,
        error: data.error?.message || `Orchestrator model request failed (${res.status})`,
      }
    }

    const msg = data.choices?.[0]?.message
    if (!msg) {
      return { ok: false, answer: '', model, baseUrl, steps, error: 'Model returned an empty response.' }
    }

    const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : []
    if (toolCalls.length === 0) {
      return {
        ok: true,
        answer: (msg.content ?? '').trim(),
        model,
        baseUrl,
        steps,
      }
    }

    messages.push({
      role: 'assistant',
      content: msg.content ?? null,
      tool_calls: toolCalls,
    })

    for (const tc of toolCalls) {
      const descriptor = nameMap.get(tc.function.name)
      const toolName = descriptor?.name ?? tc.function.name
      let parsedArgs: Record<string, unknown> = {}
      try {
        parsedArgs = tc.function.arguments ? (JSON.parse(tc.function.arguments) as Record<string, unknown>) : {}
      } catch {
        parsedArgs = {}
      }

      const exec = await callMeshTool(toolName, parsedArgs)
      const payloadForModel = exec.ok ? exec.result : { error: exec.error, appId: exec.appId }

      steps.push({
        step,
        tool: toolName,
        appId: exec.appId,
        transport: exec.transport,
        durationMs: exec.durationMs,
        ok: exec.ok,
        arguments: parsedArgs,
        resultPreview: truncatePreview(payloadForModel),
        ...(exec.error ? { error: exec.error } : {}),
      })

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: truncatePreview(payloadForModel, 8000),
      })
    }
  }

  return {
    ok: true,
    answer: `Reached max orchestration steps (${maxSteps}). Check the step trace for tool outputs.`,
    model,
    baseUrl,
    steps,
  }
}
