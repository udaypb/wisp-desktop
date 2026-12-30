import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow } from 'electron'
import { getPersistedDemoSessionToken, savePersistedDemoSessionToken } from './insyncBackend.js'
import { store } from './store.js'
import {
  analyzeDocument,
  analyzeDocumentAsync,
  answerWispCheckQuery,
  applyFixes,
  clearProofreadCache,
  extractDocumentText,
  getSystemRequirementsReport,
  type ProofreadOptions,
  type ProofreadProgress,
  type ProofreadResult,
  type SystemRequirementsReport,
} from './wispCheckEngine.js'
import { sharedLexicon } from './wispCheckLexicon.js'
import { getWispMeshStatus, registerHostedApp, updateHostedAppStatus } from './wispMesh.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const isDev = !app.isPackaged

export type WispCheckHistoryItem = {
  id: string
  title: string
  source: 'editor' | 'file' | 'insync' | 'addon'
  checkedAt: string
  wordCount: number
  issueCount: number
  overallScore: number
  elapsedMs: number
}

export type WispCheckStatus = {
  running: boolean
  installed: boolean
  addonEnabledInInsync: boolean
  dataDir: string
  dictionarySize: number
  customWords: string[]
  ignoredRuleIds: string[]
  historyCount: number
  systemReport: SystemRequirementsReport
}

export type InsyncDocSummary = {
  documentId: string
  title: string
  workspaceId?: string
  updatedAt?: string
}

let wispCheckWindow: BrowserWindow | null = null
let statusListener: ((status: WispCheckStatus) => void) | null = null
let dictionaryLoadedFromDisk = false

export function getWispCheckDataDir(): string {
  const configured = store.get('wispCheckDataDir')?.trim()
  const dir = configured || path.join(app.getPath('userData'), 'wisp-check')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function getDictionaryFile(): string {
  return path.join(getWispCheckDataDir(), 'dictionary.json')
}

function getHistoryFile(): string {
  return path.join(getWispCheckDataDir(), 'history.json')
}

type PersistedDictionaryData = {
  customWords: string[]
  ignoredRuleIds: string[]
}

function readDictionaryFile(): PersistedDictionaryData {
  const file = getDictionaryFile()
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<PersistedDictionaryData>
      return {
        customWords: Array.isArray(parsed.customWords) ? parsed.customWords.map(String) : [],
        ignoredRuleIds: Array.isArray(parsed.ignoredRuleIds) ? parsed.ignoredRuleIds.map(String) : [],
      }
    }
  } catch {
    // ignore corrupt dictionary file and recover cleanly
  }
  return { customWords: [], ignoredRuleIds: [] }
}

function writeDictionaryFile(data: PersistedDictionaryData): void {
  fs.mkdirSync(getWispCheckDataDir(), { recursive: true })
  fs.writeFileSync(getDictionaryFile(), `${JSON.stringify(data, null, 2)}\n`, 'utf-8')
}

export function ensureWispCheckDictionaryLoaded(): PersistedDictionaryData {
  const data = readDictionaryFile()
  if (!dictionaryLoadedFromDisk) {
    dictionaryLoadedFromDisk = true
    sharedLexicon.setCustomWords(data.customWords)
  }
  return data
}

export function listWispCheckHistory(): WispCheckHistoryItem[] {
  const file = getHistoryFile()
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'))
      return Array.isArray(parsed) ? (parsed as WispCheckHistoryItem[]) : []
    }
  } catch {
    // ignore corrupt history
  }
  return []
}

function appendHistoryItem(item: WispCheckHistoryItem): void {
  const existing = listWispCheckHistory()
  const next = [item, ...existing].slice(0, 40)
  fs.mkdirSync(getWispCheckDataDir(), { recursive: true })
  fs.writeFileSync(getHistoryFile(), `${JSON.stringify(next, null, 2)}\n`, 'utf-8')
}

export function clearWispCheckHistory(): WispCheckHistoryItem[] {
  const file = getHistoryFile()
  if (fs.existsSync(file)) {
    fs.writeFileSync(file, '[]\n', 'utf-8')
  }
  emitStatus()
  return []
}

export function setWispCheckStatusListener(listener: (status: WispCheckStatus) => void): void {
  statusListener = listener
}

function emitStatus(): void {
  statusListener?.(getWispCheckStatus())
}

export function isWispCheckInstalled(): boolean {
  return store.get('installedApps')?.['wisp-check'] !== false
}

export function getWispCheckStatus(): WispCheckStatus {
  const dict = ensureWispCheckDictionaryLoaded()
  const systemReport = getSystemRequirementsReport()
  const history = listWispCheckHistory()
  const installed = isWispCheckInstalled()
  return {
    running: Boolean(wispCheckWindow && !wispCheckWindow.isDestroyed()),
    installed,
    addonEnabledInInsync: installed && store.get('wispCheckInsyncAddon') !== false,
    dataDir: getWispCheckDataDir(),
    dictionarySize: systemReport.dictionarySize,
    customWords: dict.customWords,
    ignoredRuleIds: dict.ignoredRuleIds,
    historyCount: history.length,
    systemReport,
  }
}

export function addCustomDictionaryWord(word: string): WispCheckStatus {
  const clean = word.trim()
  if (!clean) return getWispCheckStatus()
  const data = ensureWispCheckDictionaryLoaded()
  if (!data.customWords.some((w) => w.toLowerCase() === clean.toLowerCase())) {
    data.customWords.push(clean)
    writeDictionaryFile(data)
    sharedLexicon.addCustomWord(clean)
    clearProofreadCache()
  }
  const status = getWispCheckStatus()
  emitStatus()
  return status
}

export function removeCustomDictionaryWord(word: string): WispCheckStatus {
  const lower = word.trim().toLowerCase()
  const data = ensureWispCheckDictionaryLoaded()
  data.customWords = data.customWords.filter((w) => w.toLowerCase() !== lower)
  writeDictionaryFile(data)
  sharedLexicon.setCustomWords(data.customWords)
  clearProofreadCache()
  const status = getWispCheckStatus()
  emitStatus()
  return status
}

export function toggleIgnoredRule(ruleId: string, ignored: boolean): WispCheckStatus {
  const clean = ruleId.trim()
  if (!clean) return getWispCheckStatus()
  const data = ensureWispCheckDictionaryLoaded()
  const next = new Set(data.ignoredRuleIds)
  if (ignored) next.add(clean)
  else next.delete(clean)
  data.ignoredRuleIds = Array.from(next)
  writeDictionaryFile(data)
  const status = getWispCheckStatus()
  emitStatus()
  return status
}

export async function runProofread(
  text: string,
  options: ProofreadOptions = {},
  meta?: { title?: string; source?: WispCheckHistoryItem['source']; recordHistory?: boolean },
  onProgress?: (p: ProofreadProgress) => void,
): Promise<ProofreadResult> {
  const dict = ensureWispCheckDictionaryLoaded()
  const mergedOptions: ProofreadOptions = {
    ...options,
    ignoredRuleIds: [...new Set([...(options.ignoredRuleIds ?? []), ...dict.ignoredRuleIds])],
  }
  const result =
    text.length > 15000 || onProgress
      ? await analyzeDocumentAsync(text, mergedOptions, onProgress)
      : analyzeDocument(text, mergedOptions)

  if (meta?.recordHistory && result.metrics.wordCount > 0) {
    appendHistoryItem({
      id: `chk_${Date.now().toString(36)}`,
      title: meta.title || 'Untitled Document',
      source: meta.source || 'editor',
      checkedAt: new Date().toISOString(),
      wordCount: result.metrics.wordCount,
      issueCount: result.totalIssuesDetected,
      overallScore: result.scores.overall,
      elapsedMs: result.elapsedMs,
    })
    emitStatus()
  }

  return result
}

export async function runProofreadFile(
  filePath: string,
  options: ProofreadOptions = {},
  onProgress?: (p: ProofreadProgress) => void,
): Promise<{
  filePath: string
  fileName: string
  byteSize: number
  text: string
  result: ProofreadResult
}> {
  const extracted = extractDocumentText(filePath)
  const result = await runProofread(
    extracted.text,
    options,
    { title: extracted.fileName, source: 'file', recordHistory: true },
    onProgress,
  )
  return {
    filePath: path.resolve(filePath),
    fileName: extracted.fileName,
    byteSize: extracted.byteSize,
    text: extracted.text,
    result,
  }
}

export function runAskWispCheck(
  prompt: string,
  context?: { documentText?: string; documentTitle?: string },
) {
  ensureWispCheckDictionaryLoaded()
  const mesh = getWispMeshStatus()
  return answerWispCheckQuery(prompt, {
    ...context,
    dataDir: getWispCheckDataDir(),
    meshUrl: mesh.mcpUrl,
  })
}

async function resolveInsyncAuthToken(): Promise<string | null> {
  const existing = getPersistedDemoSessionToken()
  if (existing) return existing
  try {
    const res = await fetch('http://127.0.0.1:4000/api/auth/demo-session', { method: 'POST' })
    if (!res.ok) return null
    const data = (await res.json()) as { token?: string }
    if (data.token) {
      savePersistedDemoSessionToken(data.token)
      return data.token
    }
  } catch {
    // InSync backend not running
  }
  return null
}

export async function listInsyncDocuments(): Promise<{ ok: boolean; documents: InsyncDocSummary[]; error?: string }> {
  const token = await resolveInsyncAuthToken()
  if (!token) {
    return { ok: false, documents: [], error: 'Local InSync Docs backend is not running or has no active session.' }
  }
  try {
    const res = await fetch('http://127.0.0.1:4000/api/documents', {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) {
      return { ok: false, documents: [], error: `InSync API returned ${res.status}` }
    }
    const payload = (await res.json()) as { documents?: Array<Record<string, unknown>> }
    const docs = (payload.documents ?? []).map((d) => ({
      documentId: String(d.documentId ?? d.id ?? ''),
      title: String(d.title ?? 'Untitled'),
      workspaceId: typeof d.workspaceId === 'string' ? d.workspaceId : undefined,
      updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : undefined,
    })).filter((d) => d.documentId)
    return { ok: true, documents: docs }
  } catch (err) {
    return { ok: false, documents: [], error: err instanceof Error ? err.message : 'Failed to connect to InSync API' }
  }
}

export async function loadInsyncDocumentMarkdown(docId: string): Promise<{
  ok: boolean
  documentId: string
  title?: string
  markdown: string
  markdownHash?: string
  error?: string
}> {
  const token = await resolveInsyncAuthToken()
  if (!token) {
    return { ok: false, documentId: docId, markdown: '', error: 'Local InSync Docs backend is not running.' }
  }
  try {
    const [docRes, mdRes] = await Promise.all([
      fetch(`http://127.0.0.1:4000/api/documents/${encodeURIComponent(docId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch(`http://127.0.0.1:4000/api/documents/${encodeURIComponent(docId)}/markdown`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ])
    if (!mdRes.ok) {
      return { ok: false, documentId: docId, markdown: '', error: `Failed to read document markdown (${mdRes.status})` }
    }
    const docMeta = docRes.ok ? ((await docRes.json()) as { document?: { title?: string }; title?: string }) : null
    const mdData = (await mdRes.json()) as { markdown?: string; markdownHash?: string }
    return {
      ok: true,
      documentId: docId,
      title: docMeta?.document?.title ?? docMeta?.title ?? docId,
      markdown: mdData.markdown ?? '',
      markdownHash: mdData.markdownHash,
    }
  } catch (err) {
    return { ok: false, documentId: docId, markdown: '', error: err instanceof Error ? err.message : 'Failed to read InSync document' }
  }
}

export async function saveInsyncDocumentMarkdown(
  docId: string,
  nextMarkdown: string,
  baseMarkdownHash?: string,
): Promise<{ ok: boolean; markdownHash?: string; error?: string }> {
  const token = await resolveInsyncAuthToken()
  if (!token) {
    return { ok: false, error: 'Local InSync Docs backend is not running.' }
  }
  try {
    const res = await fetch(`http://127.0.0.1:4000/api/documents/${encodeURIComponent(docId)}/markdown`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        nextMarkdown,
        ...(baseMarkdownHash ? { baseMarkdownHash } : {}),
      }),
    })
    const payload = (await res.json()) as { markdownHash?: string; resultMarkdownHash?: string; error?: string }
    if (!res.ok) {
      return { ok: false, error: payload.error || `InSync save failed (${res.status})` }
    }
    return { ok: true, markdownHash: payload.resultMarkdownHash ?? payload.markdownHash }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to save InSync document' }
  }
}

export async function postInsyncProofreadComment(
  docId: string,
  text: string,
  quotedText?: string,
): Promise<{ ok: boolean; commentId?: string; error?: string }> {
  const token = await resolveInsyncAuthToken()
  if (!token) {
    return { ok: false, error: 'Local InSync Docs backend is not running.' }
  }
  try {
    const res = await fetch(`http://127.0.0.1:4000/api/documents/${encodeURIComponent(docId)}/comments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        body: text,
        ...(quotedText ? { quotedText } : {}),
      }),
    })
    const payload = (await res.json()) as { comment?: { commentId?: string }; error?: string }
    if (!res.ok) {
      return { ok: false, error: payload.error || `InSync comment failed (${res.status})` }
    }
    return { ok: true, commentId: payload.comment?.commentId }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to post InSync comment' }
  }
}

export function registerWispCheckInMesh(): void {
  ensureWispCheckDictionaryLoaded()
  registerHostedApp({
    id: 'wisp-check',
    name: 'WispCheck',
    version: '1.0.0',
    description:
      'Local English grammar, spelling, sentence-formation, and clarity proofreader — standalone app and InSync Docs add-on.',
    status: isWispCheckInstalled() ? 'running' : 'stopped',
    capabilities: [
      'grammar-check',
      'spelling',
      'sentence-formation',
      'readability',
      'large-documents',
      'insync-addon',
    ],
    localTools: [
      {
        name: 'wispcheck.status',
        description: 'Inspect WispCheck local engine status, dictionary size, InSync add-on state, and system requirements.',
        inputSchema: { type: 'object', properties: {} },
        handler: () => getWispCheckStatus(),
      },
      {
        name: 'wispcheck.proofread',
        description:
          'Proofread English text locally for spelling, grammar, sentence formation, punctuation, clarity, and readability.',
        inputSchema: {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'Text or Markdown to proofread.' },
            goal: { type: 'string', enum: ['general', 'academic', 'business', 'technical', 'casual'] },
            dialect: { type: 'string', enum: ['us', 'uk'] },
            autoFixSafe: { type: 'boolean', description: 'Also return text with safe auto-fixes applied.' },
          },
          required: ['text'],
        },
        handler: async (args) => {
          const text = typeof args.text === 'string' ? args.text : ''
          const result = await runProofread(text, {
            goal: (args.goal as ProofreadOptions['goal']) ?? 'general',
            dialect: (args.dialect as ProofreadOptions['dialect']) ?? 'us',
          })
          const fixed = args.autoFixSafe ? applyFixes(text, result.issues, { safeOnly: true }) : undefined
          return {
            ...result,
            ...(fixed ? { fixedText: fixed.text, appliedCount: fixed.appliedCount } : {}),
          }
        },
      },
      {
        name: 'wispcheck.proofread_file',
        description: 'Proofread a local document file (.txt, .md, .docx, .pdf, .rtf) with chunked large-document processing.',
        inputSchema: {
          type: 'object',
          properties: {
            filePath: { type: 'string', description: 'Absolute path to local document file.' },
            goal: { type: 'string', enum: ['general', 'academic', 'business', 'technical', 'casual'] },
          },
          required: ['filePath'],
        },
        handler: async (args) => {
          const filePath = String(args.filePath || '')
          const res = await runProofreadFile(filePath, {
            goal: (args.goal as ProofreadOptions['goal']) ?? 'general',
          })
          return {
            fileName: res.fileName,
            byteSize: res.byteSize,
            result: res.result,
          }
        },
      },
      {
        name: 'wispcheck.proofread_insync_doc',
        description: 'Proofread an InSync Docs document by documentId and optionally post a review summary comment.',
        inputSchema: {
          type: 'object',
          properties: {
            documentId: { type: 'string', description: 'InSync documentId.' },
            postComment: { type: 'boolean', description: 'Post a concise WispCheck review comment to the InSync document.' },
          },
          required: ['documentId'],
        },
        handler: async (args) => {
          const docId = String(args.documentId || '')
          const loaded = await loadInsyncDocumentMarkdown(docId)
          if (!loaded.ok) return loaded
          const result = await runProofread(loaded.markdown, { markdownAware: true }, { title: loaded.title, source: 'insync', recordHistory: true })
          let commentResult: { ok: boolean; commentId?: string; error?: string } | undefined
          if (args.postComment) {
            const summary = runAskWispCheck('Summarize proofread results', {
              documentText: loaded.markdown,
              documentTitle: loaded.title,
            }).reply
            commentResult = await postInsyncProofreadComment(docId, summary)
          }
          return {
            ok: true,
            documentId: docId,
            title: loaded.title,
            result,
            ...(commentResult ? { commentResult } : {}),
          }
        },
      },
      {
        name: 'wispcheck.ask',
        description:
          'Ask WispCheck to proofread text, explain grammar/sentence formation, or explain how WispCheck and the InSync add-on are managed.',
        inputSchema: {
          type: 'object',
          properties: {
            prompt: { type: 'string' },
            documentText: { type: 'string' },
            documentTitle: { type: 'string' },
          },
          required: ['prompt'],
        },
        handler: (args) =>
          runAskWispCheck(String(args.prompt || ''), {
            documentText: typeof args.documentText === 'string' ? args.documentText : undefined,
            documentTitle: typeof args.documentTitle === 'string' ? args.documentTitle : undefined,
          }),
      },
      {
        name: 'wispcheck.dictionary.add',
        description: 'Add a word to the local WispCheck custom dictionary.',
        inputSchema: {
          type: 'object',
          properties: {
            word: { type: 'string' },
          },
          required: ['word'],
        },
        handler: (args) => addCustomDictionaryWord(String(args.word || '')),
      },
    ],
  })
}

async function loadWispCheckView(win: BrowserWindow) {
  if (isDev) {
    await win.loadURL('http://127.0.0.1:5173/?view=wispcheck')
  } else {
    await win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'), { query: { view: 'wispcheck' } })
  }
}

export async function launchWispCheckWindow(
  onStatus?: (status: WispCheckStatus) => void,
): Promise<WispCheckStatus> {
  if (onStatus) setWispCheckStatusListener(onStatus)
  registerWispCheckInMesh()

  if (wispCheckWindow && !wispCheckWindow.isDestroyed()) {
    wispCheckWindow.show()
    wispCheckWindow.focus()
    const status = getWispCheckStatus()
    emitStatus()
    return status
  }

  wispCheckWindow = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 920,
    minHeight: 600,
    center: true,
    show: true,
    title: 'WispCheck — Local Grammar & Proofread Studio',
    vibrancy: 'under-window',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 16, y: 17 } : undefined,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  wispCheckWindow.on('closed', () => {
    wispCheckWindow = null
    emitStatus()
  })

  await loadWispCheckView(wispCheckWindow)
  updateHostedAppStatus('wisp-check', 'running')
  const status = getWispCheckStatus()
  emitStatus()
  return status
}

export function closeWispCheckWindow(): WispCheckStatus {
  if (wispCheckWindow && !wispCheckWindow.isDestroyed()) {
    wispCheckWindow.close()
  }
  wispCheckWindow = null
  const status = getWispCheckStatus()
  emitStatus()
  return status
}
