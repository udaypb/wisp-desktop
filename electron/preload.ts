import { contextBridge, ipcRenderer } from 'electron'
import type { WispSettings, ServiceId, CustomProvider } from './store.js'
import type { AudioSource } from './transcription.js'
import type { ScreenshotPreview } from './screenshot.js'

type EventName =
  | 'queue-updated'
  | 'analysis-result'
  | 'transcript'
  | 'transcript-update'
  | 'click-through-changed'
  | 'trigger-take-screenshot'
  | 'trigger-take-screenshot-current'
  | 'screenshot-taken'
  | 'delete-last-screenshot'
  | 'trigger-process-screenshots'
  | 'toggle-mic'
  | 'toggle-mic-current'
  | 'toggle-system-audio'
  | 'reset-wisp-state'
  | 'open-settings'
  | 'opacity-changed'
  | 'remote-status'
  | 'remote-service-changed'
  | 'remote-open-codex'
  | 'system-audio-changed'
  | 'wisp-status-changed'
  | 'insync-status-changed'
  | 'insync-backend-changed'
  | 'graphwisp-status-changed'
  | 'graphwisp:graph-updated'
  | 'wispcheck-status-changed'
  | 'wispcheck:progress'
  | 'wisp-mesh-changed'
  | 'codex:chunk'
  | 'codex:exit'
  | 'codex:scroll'

const api = {
  getSettings: () => ipcRenderer.invoke('settings:get') as Promise<WispSettings>,
  updateSettings: (settings: Partial<WispSettings>) => ipcRenderer.invoke('settings:update', settings) as Promise<WispSettings>,
  openService: (service: ServiceId) => ipcRenderer.invoke('browser:open-service', service) as Promise<void>,
  openLocalhost: (url: string) => ipcRenderer.invoke('browser:open-localhost', url) as Promise<void>,
  setBrowserVisible: (visible: boolean) => ipcRenderer.invoke('browser:set-visible', visible) as Promise<void>,
  syncBrowserBounds: (bounds: { y: number; height: number }) => ipcRenderer.send('browser:sync-bounds', bounds),
  setSplitMode: (enabled: boolean, providers?: ServiceId[]) => ipcRenderer.invoke('browser:set-split', enabled, providers) as Promise<void>,
  addCustomProvider: (label: string, url: string) => ipcRenderer.invoke('provider:add', label, url) as Promise<WispSettings>,
  removeCustomProvider: (id: string) => ipcRenderer.invoke('provider:remove', id) as Promise<WispSettings>,
  injectToBrowser: (text: string) => ipcRenderer.invoke('browser:inject', text) as Promise<boolean>,
  injectToAiServices: (text: string) => ipcRenderer.invoke('browser:inject-ai-services', text) as Promise<Record<ServiceId, boolean>>,
  clickMicInBrowsers: (services?: ServiceId[], starting?: boolean) => ipcRenderer.invoke('browser:click-mic', services, starting) as Promise<Partial<Record<ServiceId, boolean>>>,
  takeScreenshot: () => ipcRenderer.invoke('screenshot:take') as Promise<{ ok: boolean }>,
  takeScreenshotCurrent: () => ipcRenderer.invoke('screenshot:take-current') as Promise<{ ok: boolean }>,
  deleteScreenshot: (id: string) => ipcRenderer.invoke('screenshot:delete', id) as Promise<void>,
  deleteLastScreenshot: () => ipcRenderer.invoke('screenshot:delete-last') as Promise<void>,
  processScreenshots: () => ipcRenderer.invoke('screenshot:process') as Promise<{ analysis?: string; error?: string }>,
  sendAudioChunk: (source: AudioSource, chunk: ArrayBuffer) => ipcRenderer.invoke('audio:chunk', source, chunk) as Promise<void>,
  getSystemAudioStatus: () => ipcRenderer.invoke('system-audio:status'),
  startSystemAudio: () => ipcRenderer.invoke('system-audio:start') as Promise<{ ok: boolean; message: string }>,
  stopSystemAudio: () => ipcRenderer.invoke('system-audio:stop') as Promise<{ ok: boolean; message: string }>,
  startCodex: (options: { cwd: string; cols?: number; rows?: number }) => ipcRenderer.invoke('codex:start', options) as Promise<{ ok: boolean; cwd?: string; codexPath?: string; error?: string }>,
  writeCodex: (data: string) => ipcRenderer.invoke('codex:write', data) as Promise<{ ok: boolean; error?: string }>,
  resizeCodex: (cols: number, rows: number) => ipcRenderer.invoke('codex:resize', cols, rows) as Promise<{ ok: boolean; error?: string }>,
  stopCodex: () => ipcRenderer.invoke('codex:stop') as Promise<{ ok: boolean }>,
  setCodexActive: (active: boolean) => ipcRenderer.invoke('codex:set-active', active) as Promise<void>,
  transcribeCodex: (starting: boolean) => ipcRenderer.invoke('codex:transcribe-toggle', starting) as Promise<{ ok: boolean; text?: string; error?: string; sent?: boolean; sendError?: string }>,
  screenshotCodex: () => ipcRenderer.invoke('codex:screenshot') as Promise<{ ok: boolean; error?: string; filePath?: string }>,
  getRemoteInfo: () => ipcRenderer.invoke('remote:info') as Promise<{ enabled: boolean; port: number; urls: string[] }>,
  setClickThrough: (enabled: boolean) => ipcRenderer.invoke('window:set-click-through', enabled) as Promise<void>,
  setOpacity: (value: number) => ipcRenderer.invoke('window:set-opacity', value) as Promise<void>,
  launchWisp: () => ipcRenderer.invoke('launcher:launch-wisp') as Promise<{ running: boolean }>,
  closeWisp: () => ipcRenderer.invoke('launcher:close-wisp') as Promise<{ running: boolean }>,
  getWispStatus: () => ipcRenderer.invoke('launcher:wisp-status') as Promise<{ running: boolean }>,
  launchInsync: (mode?: 'bundled' | 'live') => ipcRenderer.invoke('launcher:launch-insync', mode) as Promise<{ running: boolean; mode: 'bundled' | 'live' }>,
  closeInsync: () => ipcRenderer.invoke('launcher:close-insync') as Promise<{ running: boolean; mode: 'bundled' | 'live' }>,
  getInsyncStatus: () => ipcRenderer.invoke('launcher:insync-status') as Promise<{ running: boolean; mode: 'bundled' | 'live' }>,
  launchGraphWisp: () => ipcRenderer.invoke('launcher:launch-graphwisp') as Promise<import('./graphWispApp.js').GraphWispStatus>,
  closeGraphWisp: () => ipcRenderer.invoke('launcher:close-graphwisp') as Promise<import('./graphWispApp.js').GraphWispStatus>,
  getGraphWispStatus: () => ipcRenderer.invoke('launcher:graphwisp-status') as Promise<import('./graphWispApp.js').GraphWispStatus>,
  pickGraphWispTargets: (mode: 'folder' | 'files') => ipcRenderer.invoke('graphwisp:pick-targets', mode) as Promise<string[]>,
  pickGraphWispDataDir: () => ipcRenderer.invoke('graphwisp:pick-data-dir') as Promise<import('./graphWispApp.js').GraphWispStatus>,
  listGraphWispGraphs: () => ipcRenderer.invoke('graphwisp:list') as Promise<import('./graphWispEngine.js').GraphIndexItem[]>,
  loadGraphWispGraph: (graphId: string) => ipcRenderer.invoke('graphwisp:load', graphId) as Promise<{ graph: import('./graphWispEngine.js').KnowledgeGraph | null; curation: import('./graphWispEngine.js').GraphCurationOverlay | null; wikiDir: string | null; wikiPages: import('./graphWispWiki.js').WikiPageMeta[] }>,
  indexGraphWispTargets: (params: { targets: string[]; name?: string; graphId?: string }) => ipcRenderer.invoke('graphwisp:index', params) as Promise<{ graph: import('./graphWispEngine.js').KnowledgeGraph; skippedCount: number; wiki: import('./graphWispWiki.js').WikiCompileResult }>,
  rebuildGraphWispGraph: (graphId: string) => ipcRenderer.invoke('graphwisp:rebuild', graphId) as Promise<{ graph: import('./graphWispEngine.js').KnowledgeGraph; skippedCount: number; wiki: import('./graphWispWiki.js').WikiCompileResult }>,
  queryGraphWisp: (graphId: string, req: import('./graphWispEngine.js').GraphQueryRequest) => ipcRenderer.invoke('graphwisp:query', graphId, req) as Promise<import('./graphWispEngine.js').GraphQueryResult & { wikiMatches?: import('./graphWispWiki.js').WikiGrepMatch[] }>,
  enrichGraphWisp: (graphId: string) => ipcRenderer.invoke('graphwisp:enrich', graphId) as Promise<{ graph: import('./graphWispEngine.js').KnowledgeGraph; addedEdges: number; rejectedEdges: number; error?: string }>,
  curateGraphWisp: (graphId: string, action: import('./graphWispApp.js').CurationAction) => ipcRenderer.invoke('graphwisp:curate', graphId, action) as Promise<{ graph: import('./graphWispEngine.js').KnowledgeGraph; curation: import('./graphWispEngine.js').GraphCurationOverlay }>,
  deleteGraphWisp: (graphId: string) => ipcRenderer.invoke('graphwisp:delete', graphId) as Promise<boolean>,
  exportGraphWisp: (graphId: string, format: 'json' | 'markdown' | 'mermaid', focusNodeId?: string) => ipcRenderer.invoke('graphwisp:export', graphId, format, focusNodeId) as Promise<{ saved: boolean; filePath?: string; content: string; filename: string }>,
  toggleGraphWispWatch: (graphId: string, enabled: boolean) => ipcRenderer.invoke('graphwisp:watch', graphId, enabled) as Promise<import('./graphWispApp.js').GraphWispStatus>,
  listGraphWispWiki: (graphId: string) => ipcRenderer.invoke('graphwisp:wiki-list', graphId) as Promise<{ wikiDir: string; pages: import('./graphWispWiki.js').WikiPageMeta[] }>,
  readGraphWispWikiPage: (graphId: string, relPath: string) => ipcRenderer.invoke('graphwisp:wiki-read', graphId, relPath) as Promise<{ relPath: string; content: string; nodeId?: string } | null>,
  grepGraphWispWiki: (graphId: string, query: string) => ipcRenderer.invoke('graphwisp:wiki-grep', graphId, query) as Promise<import('./graphWispWiki.js').WikiGrepMatch[]>,
  openGraphWispWikiDir: (graphId: string) => ipcRenderer.invoke('graphwisp:wiki-open-dir', graphId) as Promise<string>,
  syncGraphWispToInsync: (graphId: string, includeWikiDocs?: boolean) => ipcRenderer.invoke('graphwisp:sync-insync', graphId, includeWikiDocs) as Promise<{ ok: boolean; workspaceId?: string; graphId: string; importedDocs?: number; error?: string }>,
  probeGraphWispBloom: (graphId: string, params: { queryTerms: string[]; matchMode?: 'any' | 'all'; categoryId?: string; limit?: number }) => ipcRenderer.invoke('graphwisp:bloom-probe', graphId, params) as Promise<import('./graphWispBloom.js').BloomProbeResult>,
  readGraphWispChunk: (graphId: string, params: { chunkId?: string; documentId?: string; chunkIndex?: number; compress?: boolean; queryTerms?: string[]; tokenBudget?: number }) => ipcRenderer.invoke('graphwisp:chunk-read', graphId, params) as Promise<ReturnType<typeof import('./graphWispWiki.js').readGraphChunk>>,
  askGraphWispLocal: (graphId: string, question: string, options?: import('./graphWispHarness.js').LocalHarnessOptions) => ipcRenderer.invoke('graphwisp:local-ask', graphId, question, options) as Promise<import('./graphWispHarness.js').LocalHarnessResult>,
  sendGraphWispToAi: (text: string, target?: 'browser' | 'codex') => ipcRenderer.invoke('graphwisp:send-to-ai', text, target) as Promise<{ ok: boolean; error?: string }>,
  launchWispCheck: () => ipcRenderer.invoke('launcher:launch-wispcheck') as Promise<import('./wispCheckApp.js').WispCheckStatus>,
  closeWispCheck: () => ipcRenderer.invoke('launcher:close-wispcheck') as Promise<import('./wispCheckApp.js').WispCheckStatus>,
  getWispCheckStatus: () => ipcRenderer.invoke('launcher:wispcheck-status') as Promise<import('./wispCheckApp.js').WispCheckStatus>,
  pickWispCheckFile: () => ipcRenderer.invoke('wispcheck:pick-file') as Promise<string | null>,
  pickWispCheckDataDir: () => ipcRenderer.invoke('wispcheck:pick-data-dir') as Promise<import('./wispCheckApp.js').WispCheckStatus>,
  proofreadText: (text: string, options?: import('./wispCheckEngine.js').ProofreadOptions, meta?: { title?: string; source?: 'editor' | 'file' | 'insync' | 'addon'; recordHistory?: boolean }) => ipcRenderer.invoke('wispcheck:proofread', text, options, meta) as Promise<import('./wispCheckEngine.js').ProofreadResult>,
  proofreadFile: (filePath: string, options?: import('./wispCheckEngine.js').ProofreadOptions) => ipcRenderer.invoke('wispcheck:proofread-file', filePath, options) as Promise<{ filePath: string; fileName: string; byteSize: number; text: string; result: import('./wispCheckEngine.js').ProofreadResult }>,
  applyWispCheckFixes: (text: string, issues: import('./wispCheckEngine.js').ProofreadIssue[], filter?: { safeOnly?: boolean; issueIds?: string[] }) => ipcRenderer.invoke('wispcheck:apply-fixes', text, issues, filter) as Promise<{ text: string; appliedCount: number }>,
  askWispCheck: (prompt: string, context?: { documentText?: string; documentTitle?: string }) => ipcRenderer.invoke('wispcheck:ask', prompt, context) as Promise<{ reply: string; proofread?: import('./wispCheckEngine.js').ProofreadResult; suggestedFixedText?: string }>,
  addWispCheckWord: (word: string) => ipcRenderer.invoke('wispcheck:dict-add', word) as Promise<import('./wispCheckApp.js').WispCheckStatus>,
  removeWispCheckWord: (word: string) => ipcRenderer.invoke('wispcheck:dict-remove', word) as Promise<import('./wispCheckApp.js').WispCheckStatus>,
  toggleWispCheckIgnoredRule: (ruleId: string, ignored: boolean) => ipcRenderer.invoke('wispcheck:rule-ignore', ruleId, ignored) as Promise<import('./wispCheckApp.js').WispCheckStatus>,
  listWispCheckHistory: () => ipcRenderer.invoke('wispcheck:history-list') as Promise<import('./wispCheckApp.js').WispCheckHistoryItem[]>,
  clearWispCheckHistory: () => ipcRenderer.invoke('wispcheck:history-clear') as Promise<import('./wispCheckApp.js').WispCheckHistoryItem[]>,
  listInsyncDocsForWispCheck: () => ipcRenderer.invoke('wispcheck:insync-list') as Promise<{ ok: boolean; documents: import('./wispCheckApp.js').InsyncDocSummary[]; error?: string }>,
  loadInsyncDocForWispCheck: (docId: string) => ipcRenderer.invoke('wispcheck:insync-load', docId) as Promise<{ ok: boolean; documentId: string; title?: string; markdown: string; markdownHash?: string; error?: string }>,
  saveInsyncDocFromWispCheck: (docId: string, nextMarkdown: string, baseMarkdownHash?: string) => ipcRenderer.invoke('wispcheck:insync-save', docId, nextMarkdown, baseMarkdownHash) as Promise<{ ok: boolean; markdownHash?: string; error?: string }>,
  commentInsyncDocFromWispCheck: (docId: string, text: string, quotedText?: string) => ipcRenderer.invoke('wispcheck:insync-comment', docId, text, quotedText) as Promise<{ ok: boolean; commentId?: string; error?: string }>,
  setWispCheckInsyncAddon: (enabled: boolean) => ipcRenderer.invoke('wispcheck:set-insync-addon', enabled) as Promise<import('./wispCheckApp.js').WispCheckStatus>,
  installApp: (appId: 'wisp-desktop' | 'insync-docs' | 'graph-wisp' | 'wisp-check') => ipcRenderer.invoke('launcher:install-app', appId) as Promise<WispSettings>,
  uninstallApp: (appId: 'wisp-desktop' | 'insync-docs' | 'graph-wisp' | 'wisp-check') => ipcRenderer.invoke('launcher:uninstall-app', appId) as Promise<WispSettings>,
  startInsyncBackend: () => ipcRenderer.invoke('insync-backend:start') as Promise<import('./insyncBackend.js').InsyncBackendStatus>,
  stopInsyncBackend: () => ipcRenderer.invoke('insync-backend:stop') as Promise<import('./insyncBackend.js').InsyncBackendStatus>,
  getInsyncBackendStatus: () => ipcRenderer.invoke('insync-backend:status') as Promise<import('./insyncBackend.js').InsyncBackendStatus>,
  syncInsyncAgents: () => ipcRenderer.invoke('insync-backend:sync-agents') as Promise<import('./insyncBackend.js').InsyncBackendStatus>,
  pickInsyncFolder: () => ipcRenderer.invoke('insync-backend:pick-folder') as Promise<import('./insyncBackend.js').InsyncBackendStatus>,
  getMeshStatus: () => ipcRenderer.invoke('wisp-mesh:status') as Promise<import('./wispMesh.js').WispMeshStatus>,
  syncMeshApps: (appId?: string) => ipcRenderer.invoke('wisp-mesh:sync', appId) as Promise<import('./wispMesh.js').WispMeshStatus>,
  listMeshTools: (filter?: { appId?: string; query?: string }) => ipcRenderer.invoke('wisp-mesh:tools', filter) as Promise<import('./wispMesh.js').WispMeshToolDescriptor[]>,
  callMeshTool: (tool: string, args?: Record<string, unknown>) => ipcRenderer.invoke('wisp-mesh:call-tool', tool, args) as Promise<import('./wispMesh.js').ToolCallExecution>,
  callMeshApi: (appId: string, request: import('./wispMesh.js').DirectApiCallRequest) => ipcRenderer.invoke('wisp-mesh:call-api', appId, request) as Promise<import('./wispMesh.js').DirectApiCallResponse>,
  registerMeshApp: (config: import('./wispMesh.js').WispHostedAppConfig) => ipcRenderer.invoke('wisp-mesh:register-app', config) as Promise<import('./wispMesh.js').WispHostedAppSummary>,
  orchestrateMesh: (goal: string, options?: import('./thinOrchestrator.js').OrchestratorOptions) => ipcRenderer.invoke('wisp-mesh:orchestrate', goal, options) as Promise<import('./thinOrchestrator.js').OrchestratorResult>,
  openPath: (targetPath: string) => ipcRenderer.invoke('shell:open-path', targetPath) as Promise<string>,
  focusLauncher: () => ipcRenderer.invoke('launcher:focus') as Promise<void>,
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url) as Promise<void>,
  onScreenshotTaken: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('screenshot-taken', listener)
    return () => {
      ipcRenderer.off('screenshot-taken', listener)
    }
  },
  on: (event: EventName, callback: (...args: unknown[]) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, ...args: unknown[]) => callback(...args)
    ipcRenderer.on(event, listener)
    return () => {
      ipcRenderer.off(event, listener)
    }
  },
}

contextBridge.exposeInMainWorld('wisp', api)

export type WispApi = typeof api
