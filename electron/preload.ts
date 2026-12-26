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
  installApp: (appId: 'wisp-desktop' | 'insync-docs') => ipcRenderer.invoke('launcher:install-app', appId) as Promise<WispSettings>,
  uninstallApp: (appId: 'wisp-desktop' | 'insync-docs') => ipcRenderer.invoke('launcher:uninstall-app', appId) as Promise<WispSettings>,
  startInsyncBackend: () => ipcRenderer.invoke('insync-backend:start') as Promise<import('./insyncBackend.js').InsyncBackendStatus>,
  stopInsyncBackend: () => ipcRenderer.invoke('insync-backend:stop') as Promise<import('./insyncBackend.js').InsyncBackendStatus>,
  getInsyncBackendStatus: () => ipcRenderer.invoke('insync-backend:status') as Promise<import('./insyncBackend.js').InsyncBackendStatus>,
  pickInsyncFolder: () => ipcRenderer.invoke('insync-backend:pick-folder') as Promise<import('./insyncBackend.js').InsyncBackendStatus>,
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
