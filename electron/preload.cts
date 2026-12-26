import { contextBridge, ipcRenderer } from 'electron'

const api = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (settings: unknown) => ipcRenderer.invoke('settings:update', settings),
  openService: (service: string) => ipcRenderer.invoke('browser:open-service', service),
  openLocalhost: (url: string) => ipcRenderer.invoke('browser:open-localhost', url),
  setBrowserVisible: (visible: boolean) => ipcRenderer.invoke('browser:set-visible', visible),
  syncBrowserBounds: (bounds: { y: number; height: number }) => ipcRenderer.send('browser:sync-bounds', bounds),
  setSplitMode: (enabled: boolean, providers?: string[]) => ipcRenderer.invoke('browser:set-split', enabled, providers),
  addCustomProvider: (label: string, url: string) => ipcRenderer.invoke('provider:add', label, url),
  removeCustomProvider: (id: string) => ipcRenderer.invoke('provider:remove', id),
  injectToBrowser: (text: string) => ipcRenderer.invoke('browser:inject', text),
  injectToAiServices: (text: string) => ipcRenderer.invoke('browser:inject-ai-services', text),
  clickMicInBrowsers: (services?: string[], starting?: boolean) => ipcRenderer.invoke('browser:click-mic', services, starting),
  takeScreenshot: () => ipcRenderer.invoke('screenshot:take'),
  takeScreenshotCurrent: () => ipcRenderer.invoke('screenshot:take-current'),
  deleteScreenshot: (id: string) => ipcRenderer.invoke('screenshot:delete', id),
  deleteLastScreenshot: () => ipcRenderer.invoke('screenshot:delete-last'),
  processScreenshots: () => ipcRenderer.invoke('screenshot:process'),
  sendAudioChunk: (source: string, chunk: ArrayBuffer) => ipcRenderer.invoke('audio:chunk', source, chunk),
  getSystemAudioStatus: () => ipcRenderer.invoke('system-audio:status'),
  startSystemAudio: () => ipcRenderer.invoke('system-audio:start'),
  stopSystemAudio: () => ipcRenderer.invoke('system-audio:stop'),
  startCodex: (options: { cwd: string; cols?: number; rows?: number }) => ipcRenderer.invoke('codex:start', options),
  writeCodex: (data: string) => ipcRenderer.invoke('codex:write', data),
  resizeCodex: (cols: number, rows: number) => ipcRenderer.invoke('codex:resize', cols, rows),
  stopCodex: () => ipcRenderer.invoke('codex:stop'),
  setCodexActive: (active: boolean) => ipcRenderer.invoke('codex:set-active', active),
  transcribeCodex: (starting: boolean) => ipcRenderer.invoke('codex:transcribe-toggle', starting),
  screenshotCodex: () => ipcRenderer.invoke('codex:screenshot'),
  getRemoteInfo: () => ipcRenderer.invoke('remote:info'),
  setClickThrough: (enabled: boolean) => ipcRenderer.invoke('window:set-click-through', enabled),
  setOpacity: (value: number) => ipcRenderer.invoke('window:set-opacity', value),
  launchWisp: () => ipcRenderer.invoke('launcher:launch-wisp'),
  closeWisp: () => ipcRenderer.invoke('launcher:close-wisp'),
  getWispStatus: () => ipcRenderer.invoke('launcher:wisp-status'),
  launchInsync: (mode?: 'bundled' | 'live') => ipcRenderer.invoke('launcher:launch-insync', mode),
  closeInsync: () => ipcRenderer.invoke('launcher:close-insync'),
  getInsyncStatus: () => ipcRenderer.invoke('launcher:insync-status'),
  installApp: (appId: 'wisp-desktop' | 'insync-docs') => ipcRenderer.invoke('launcher:install-app', appId),
  uninstallApp: (appId: 'wisp-desktop' | 'insync-docs') => ipcRenderer.invoke('launcher:uninstall-app', appId),
  startInsyncBackend: () => ipcRenderer.invoke('insync-backend:start'),
  stopInsyncBackend: () => ipcRenderer.invoke('insync-backend:stop'),
  getInsyncBackendStatus: () => ipcRenderer.invoke('insync-backend:status'),
  pickInsyncFolder: () => ipcRenderer.invoke('insync-backend:pick-folder'),
  openPath: (targetPath: string) => ipcRenderer.invoke('shell:open-path', targetPath),
  focusLauncher: () => ipcRenderer.invoke('launcher:focus'),
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  onScreenshotTaken: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('screenshot-taken', listener)
    return () => {
      ipcRenderer.off('screenshot-taken', listener)
    }
  },
  on: (event: string, callback: (...args: unknown[]) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, ...args: unknown[]) => callback(...args)
    ipcRenderer.on(event, listener)
    return () => {
      ipcRenderer.off(event, listener)
    }
  },
}

contextBridge.exposeInMainWorld('wisp', api)
