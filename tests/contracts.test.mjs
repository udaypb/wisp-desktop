import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const execFileAsync = promisify(execFile)
const require = createRequire(import.meta.url)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const DIST_ELECTRON = path.join(ROOT_DIR, 'dist-electron', 'electron')

const REQUIRED_PRELOAD_METHODS = [
  'getSettings',
  'updateSettings',
  'openService',
  'openLocalhost',
  'setBrowserVisible',
  'syncBrowserBounds',
  'setSplitMode',
  'addCustomProvider',
  'removeCustomProvider',
  'injectToBrowser',
  'injectToAiServices',
  'clickMicInBrowsers',
  'takeScreenshot',
  'takeScreenshotCurrent',
  'deleteScreenshot',
  'deleteLastScreenshot',
  'processScreenshots',
  'sendAudioChunk',
  'getSystemAudioStatus',
  'startSystemAudio',
  'stopSystemAudio',
  'startCodex',
  'writeCodex',
  'resizeCodex',
  'stopCodex',
  'setCodexActive',
  'transcribeCodex',
  'screenshotCodex',
  'getRemoteInfo',
  'setClickThrough',
  'setOpacity',
  'launchWisp',
  'closeWisp',
  'getWispStatus',
  'launchInsync',
  'closeInsync',
  'getInsyncStatus',
  'startInsyncBackend',
  'stopInsyncBackend',
  'getInsyncBackendStatus',
  'pickInsyncFolder',
  'openPath',
  'focusLauncher',
  'openExternal',
  'onScreenshotTaken',
  'on',
]

/**
 * Run an ESM script in a child Node process with a custom `module.register` loader
 * so ESM imports of `electron` and `electron-store` are cleanly mocked without
 * touching any product files or polluting the main process module graph.
 */
async function runWithMockedElectron(scriptBody) {
  const loaderSource = `
    export async function resolve(specifier, context, nextResolve) {
      if (specifier === 'electron') {
        return { shortCircuit: true, url: 'mock:electron' };
      }
      if (specifier === 'electron-store') {
        return { shortCircuit: true, url: 'mock:electron-store' };
      }
      return nextResolve(specifier, context);
    }
    export async function load(url, context, nextLoad) {
      if (url === 'mock:electron') {
        return {
          shortCircuit: true,
          format: 'module',
          source: \`
            const state = (globalThis.__mockElectronState ??= {
              exposed: {},
              ipcInvokes: [],
              ipcOn: [],
              ipcOff: [],
              ipcHandle: new Map(),
              windows: [],
              browserViews: [],
              clipboardText: '',
            });
            export const contextBridge = {
              exposeInMainWorld(key, api) {
                state.exposed[key] = api;
              },
            };
            export const ipcRenderer = {
              invoke(channel, ...args) {
                state.ipcInvokes.push(['invoke', channel, ...args]);
                return Promise.resolve({ channel, args });
              },
              send(channel, ...args) {
                state.ipcInvokes.push(['send', channel, ...args]);
              },
              on(event, fn) {
                state.ipcOn.push([event, fn]);
              },
              off(event, fn) {
                state.ipcOff.push([event, fn]);
              },
            };
            export const ipcMain = {
              handle(channel, fn) {
                state.ipcHandle.set(channel, fn);
              },
              on() {},
            };
            export const app = {
              isPackaged: false,
              getAppPath: () => ${JSON.stringify(ROOT_DIR)},
              getPath: () => '/tmp',
              whenReady: () => new Promise(() => {}),
              on() {},
            };
            export const screen = {
              getPrimaryDisplay: () => ({ workAreaSize: { width: 1440, height: 900 }, bounds: { x: 0, y: 0, width: 1440, height: 900 } }),
            };
            export class BrowserWindow {
              constructor(options) {
                this.options = options;
                this.calls = {
                  setMinimumSize: [],
                  setContentProtection: [],
                  setVisibleOnAllWorkspaces: [],
                  setAlwaysOnTop: [],
                  setOpacity: [],
                  setIgnoreMouseEvents: [],
                  addBrowserView: [],
                };
                this._contentSize = [options?.width ?? 440, options?.height ?? 680];
                this.webContents = {
                  send() {},
                  on() {},
                  setAudioMuted() {},
                };
                state.windows.push(this);
              }
              setMinimumSize(w, h) { this.calls.setMinimumSize.push([w, h]); }
              setContentProtection(v) { this.calls.setContentProtection.push(v); }
              setVisibleOnAllWorkspaces(v, opts) { this.calls.setVisibleOnAllWorkspaces.push([v, opts]); }
              setAlwaysOnTop(v, level) { this.calls.setAlwaysOnTop.push([v, level]); }
              setOpacity(v) { this.calls.setOpacity.push(v); }
              setIgnoreMouseEvents(v, opts) { this.calls.setIgnoreMouseEvents.push([v, opts]); }
              getContentSize() { return this._contentSize; }
              setContentSize(w, h) { this._contentSize = [w, h]; }
              addBrowserView(view) { this.calls.addBrowserView.push(view); }
              isDestroyed() { return false; }
              on() {}
              show() {}
              focus() {}
            }
            export class BrowserView {
              constructor(options) {
                this.options = options;
                this.bounds = null;
                this.autoResize = null;
                this.boundsHistory = [];
                this.webContents = {
                  setAudioMuted() {},
                  loadURL() { return Promise.resolve(); },
                  on() {},
                  isLoading() { return false; },
                  executeJavaScript() { return Promise.resolve(null); },
                  destroy() {},
                };
                state.browserViews.push(this);
              }
              setBounds(b) {
                this.bounds = { ...b };
                this.boundsHistory.push({ ...b });
              }
              getBounds() { return this.bounds; }
              setAutoResize(r) { this.autoResize = r; }
            }
            export const clipboard = {
              writeText(t) { state.clipboardText = t; },
              readText() { return state.clipboardText; },
            };
            export const nativeImage = { createFromPath: () => ({}) };
            export const dialog = { showOpenDialog: () => Promise.resolve({ canceled: true, filePaths: [] }) };
            export const globalShortcut = { register() { return true; }, unregisterAll() {} };
            export const shell = { openPath: () => Promise.resolve(''), openExternal: () => Promise.resolve() };
            export default {
              contextBridge,
              ipcRenderer,
              ipcMain,
              app,
              screen,
              BrowserWindow,
              BrowserView,
              clipboard,
              nativeImage,
              dialog,
              globalShortcut,
              shell,
            };
          \`,
        };
      }
      if (url === 'mock:electron-store') {
        return {
          shortCircuit: true,
          format: 'module',
          source: \`
            export default class Store {
              constructor({ defaults = {} } = {}) {
                this.store = { ...defaults };
              }
              get(key) { return this.store[key]; }
              set(key, value) {
                if (typeof key === 'object') Object.assign(this.store, key);
                else this.store[key] = value;
              }
            }
          \`,
        };
      }
      return nextLoad(url, context);
    }
  `

  const runner = `
    import { register } from 'node:module';
    const loaderUrl = 'data:text/javascript;base64,' + Buffer.from(${JSON.stringify(loaderSource)}).toString('base64');
    register(loaderUrl, import.meta.url);
    ${scriptBody}
  `

  const { stdout, stderr } = await execFileAsync(
    process.execPath,
    ['--input-type=module', '-e', runner],
    { cwd: ROOT_DIR, maxBuffer: 1024 * 1024 },
  )
  if (stderr && stderr.trim()) {
    // Allow benign warnings only; keep output clean for debugging if needed
  }
  return JSON.parse(stdout.trim())
}

function loadPreloadCjsWithMock() {
  const preloadCjsPath = path.join(DIST_ELECTRON, 'preload.cjs')
  assert.ok(fs.existsSync(preloadCjsPath), `Missing compiled ${preloadCjsPath}. Run npm run build first.`)

  const Module = require('node:module')
  const origLoad = Module._load
  const calls = { exposed: {}, invokes: [], on: [], off: [] }
  const mockElectron = {
    contextBridge: {
      exposeInMainWorld(key, api) {
        calls.exposed[key] = api
      },
    },
    ipcRenderer: {
      invoke(channel, ...args) {
        calls.invokes.push(['invoke', channel, ...args])
        return Promise.resolve({ channel, args })
      },
      send(channel, ...args) {
        calls.invokes.push(['send', channel, ...args])
      },
      on(event, fn) {
        calls.on.push([event, fn])
      },
      off(event, fn) {
        calls.off.push([event, fn])
      },
    },
  }

  delete require.cache[preloadCjsPath]
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return mockElectron
    return origLoad.call(this, request, parent, isMain)
  }
  try {
    require(preloadCjsPath)
  } finally {
    Module._load = origLoad
  }
  return calls
}

test('Preload parity: preload.cjs and preload.js expose identical window.wisp APIs and channels', async () => {
  const cjs = loadPreloadCjsWithMock()
  const cjsApi = cjs.exposed.wisp
  assert.ok(cjsApi, 'preload.cjs must expose window.wisp')

  const esmPreloadUrl = pathToFileURL(path.join(DIST_ELECTRON, 'preload.js')).href
  const esm = await runWithMockedElectron(`
    await import(${JSON.stringify(esmPreloadUrl)});
    const api = globalThis.__mockElectronState.exposed.wisp;
    const keys = Object.keys(api).sort();
    const channels = {};
    const listeners = {};
    for (const k of keys) {
      if (k === 'on') continue;
      if (/^on[A-Z]/.test(k)) {
        const beforeOn = globalThis.__mockElectronState.ipcOn.length;
        const unsub = api[k](() => {});
        const afterOn = globalThis.__mockElectronState.ipcOn.length;
        const evName = afterOn > beforeOn ? globalThis.__mockElectronState.ipcOn[beforeOn][0] : null;
        if (typeof unsub === 'function') unsub();
        listeners[k] = { evName, unsubscribed: globalThis.__mockElectronState.ipcOff.length };
        continue;
      }
      const before = globalThis.__mockElectronState.ipcInvokes.length;
      await api[k]('arg1', 'arg2');
      const rec = globalThis.__mockElectronState.ipcInvokes[before];
      channels[k] = rec ? rec[0] + ':' + rec[1] : null;
    }
    const off = api.on('screenshot-taken', () => {});
    const onCount = globalThis.__mockElectronState.ipcOn.length;
    off();
    const offCount = globalThis.__mockElectronState.ipcOff.length;
    console.log(JSON.stringify({ keys, channels, listeners, onCount, offCount }));
  `)

  const cjsKeys = Object.keys(cjsApi).sort()
  assert.deepEqual(
    cjsKeys,
    esm.keys,
    'preload.cjs and preload.js must expose the exact same window.wisp method keys',
  )

  for (const method of REQUIRED_PRELOAD_METHODS) {
    assert.ok(cjsKeys.includes(method), `preload.cjs missing required method: ${method}`)
    assert.ok(esm.keys.includes(method), `preload.js missing required method: ${method}`)
  }

  for (const k of cjsKeys) {
    if (k === 'on') continue
    if (/^on[A-Z]/.test(k)) {
      const beforeOn = cjs.on.length
      const unsub = cjsApi[k](() => {})
      assert.equal(cjs.on.length, beforeOn + 1, `cjs.${k} must register an ipcRenderer listener`)
      const cjsEv = cjs.on[beforeOn][0]
      assert.equal(cjsEv, esm.listeners[k]?.evName, `Event mismatch for wisp.${k}`)
      if (typeof unsub === 'function') unsub()
      continue
    }
    const before = cjs.invokes.length
    await cjsApi[k]('arg1', 'arg2')
    const rec = cjs.invokes[before]
    const cjsChannel = rec ? `${rec[0]}:${rec[1]}` : null
    assert.equal(
      cjsChannel,
      esm.channels[k],
      `IPC channel mismatch for wisp.${k}: cjs=${cjsChannel} vs esm=${esm.channels[k]}`,
    )
  }

  const beforeOn = cjs.on.length
  const beforeOff = cjs.off.length
  const unsub = cjsApi.on('click-through-changed', () => {})
  assert.equal(cjs.on.length, beforeOn + 1)
  unsub()
  assert.equal(cjs.off.length, beforeOff + 1)
  assert.ok(esm.onCount >= 1)
  assert.ok(esm.offCount >= 1)
})

test('WindowManager: Launcher and Floating windows preserve macOS vibrancy, privacy, bounds, and preload.cjs', async () => {
  const wmUrl = pathToFileURL(path.join(DIST_ELECTRON, 'windowManager.js')).href
  const res = await runWithMockedElectron(`
    const { createLauncherWindow, createFloatingWindow } = await import(${JSON.stringify(wmUrl)});
    const launcher = createLauncherWindow();
    const floating = createFloatingWindow();
    console.log(JSON.stringify({
      launcher: { options: launcher.options, calls: launcher.calls },
      floating: { options: floating.options, calls: floating.calls },
    }));
  `)

  const lOpts = res.launcher.options
  assert.equal(lOpts.width, 1080)
  assert.equal(lOpts.height, 680)
  assert.equal(lOpts.minWidth, 900)
  assert.equal(lOpts.minHeight, 580)
  assert.equal(lOpts.center, true)
  assert.equal(lOpts.title, 'Wisp Suite')
  assert.equal(lOpts.vibrancy, 'under-window')
  assert.equal(lOpts.visualEffectState, 'active')
  assert.equal(lOpts.backgroundColor, '#00000000')
  assert.equal(lOpts.webPreferences.nodeIntegration, false)
  assert.equal(lOpts.webPreferences.contextIsolation, true)
  assert.ok(lOpts.webPreferences.preload.endsWith('preload.cjs'))
  if (process.platform === 'darwin') {
    assert.equal(lOpts.titleBarStyle, 'hiddenInset')
    assert.deepEqual(lOpts.trafficLightPosition, { x: 16, y: 17 })
  }

  const fOpts = res.floating.options
  const fCalls = res.floating.calls
  assert.equal(fOpts.frame, false)
  assert.equal(fOpts.transparent, true)
  assert.equal(fOpts.hasShadow, false)
  assert.equal(fOpts.alwaysOnTop, true)
  assert.equal(fOpts.skipTaskbar, true)
  assert.equal(fOpts.resizable, true)
  assert.equal(fOpts.movable, true)
  assert.equal(fOpts.vibrancy, 'under-window')
  assert.equal(fOpts.visualEffectState, 'active')
  assert.equal(fOpts.roundedCorners, true)
  assert.equal(fOpts.backgroundColor, '#00000000')
  assert.equal(fOpts.webPreferences.nodeIntegration, false)
  assert.equal(fOpts.webPreferences.contextIsolation, true)
  assert.equal(fOpts.webPreferences.webviewTag, true)
  assert.ok(fOpts.webPreferences.preload.endsWith('preload.cjs'))

  assert.deepEqual(fCalls.setMinimumSize, [[420, 560]])
  assert.deepEqual(fCalls.setContentProtection, [true])
  assert.deepEqual(fCalls.setVisibleOnAllWorkspaces, [[true, { visibleOnFullScreen: true }]])
  assert.deepEqual(fCalls.setAlwaysOnTop, [[true, 'screen-saver']])
  assert.equal(fCalls.setOpacity.length, 1)
  assert.equal(typeof fCalls.setOpacity[0], 'number')
})

test('BrowserView: syncBrowserBounds ignores 0x0 / height<=0 bounds and preserves custom insets across resizeBrowser', async () => {
  const bvUrl = pathToFileURL(path.join(DIST_ELECTRON, 'browserView.js')).href
  const res = await runWithMockedElectron(`
    const { BrowserWindow } = await import('electron');
    const bv = await import(${JSON.stringify(bvUrl)});
    assertSyncExists: {
      if (typeof bv.syncBrowserBounds !== 'function') {
        throw new Error('syncBrowserBounds export missing from dist-electron/electron/browserView.js');
      }
    }
    const win = new BrowserWindow({ width: 440, height: 680 });
    win.setContentSize(440, 680);

    bv.attachBrowser(win, 'chatgpt');
    const view = globalThis.__mockElectronState.browserViews[0];
    const initialBounds = { ...view.bounds };

    // 0x0 or height <= 0 bounds (e.g. hidden BrowserHost on Codex tab) must be ignored
    bv.syncBrowserBounds(win, { y: 0, height: 0, width: 0 });
    const afterZero = { ...view.bounds };

    bv.syncBrowserBounds(win, { y: 76, height: -10, width: 440 });
    const afterNegative = { ...view.bounds };

    // Valid custom bounds (e.g. top=82, bottom=48 -> height=550 on 680px window)
    bv.syncBrowserBounds(win, { y: 82, height: 550, width: 440 });
    const afterCustom = { ...view.bounds };

    // Subsequent resizeBrowser must preserve custom insets (82 top, 48 bottom) rather than reverting to 76/44
    win.setContentSize(520, 800);
    bv.resizeBrowser(win, true);
    const afterResize = { ...view.bounds };

    console.log(JSON.stringify({ initialBounds, afterZero, afterNegative, afterCustom, afterResize }));
  `)

  assert.equal(res.initialBounds.y, 76)
  assert.equal(res.initialBounds.height, 680 - 76 - 44)
  assert.deepEqual(res.afterZero, res.initialBounds, '0x0 bounds must be ignored')
  assert.deepEqual(res.afterNegative, res.initialBounds, 'negative height bounds must be ignored')
  assert.equal(res.afterCustom.y, 82)
  assert.equal(res.afterCustom.height, 550)
  assert.equal(res.afterResize.y, 82, 'resizeBrowser must preserve synced top inset')
  assert.equal(res.afterResize.width, 520)
  assert.equal(res.afterResize.height, 800 - 82 - 48, 'resizeBrowser must preserve synced bottom inset')
})

test('RemoteServer: preserves all HTTP routes, RemoteAction responses, and required DOM IDs', async () => {
  const rsUrl = pathToFileURL(path.join(DIST_ELECTRON, 'remoteServer.js')).href
  const res = await runWithMockedElectron(`
    const { BrowserWindow } = await import('electron');
    const rs = await import(${JSON.stringify(rsUrl)});
    const win = new BrowserWindow({ width: 440, height: 680 });
    const recorded = [];
    let infoPort = null;
    win.webContents.send = (ch, payload) => {
      if (ch === 'remote-status' && payload?.enabled) infoPort = payload.port;
    };

    const controller = {
      runAction: (name) => { recorded.push(['action', name]); return { action: name }; },
      openService: (name) => { recorded.push(['service', name]); return { service: name }; },
      openCodex: () => { recorded.push(['codex']); return { codex: true }; },
      scroll: (delta) => { recorded.push(['scroll', delta]); return { delta }; },
      move: (dx, dy) => { recorded.push(['move', dx, dy]); return { dx, dy }; },
      status: () => ({ service: 'chatgpt', codexActive: false }),
    };

    rs.startRemoteServer(win, controller);
    const deadline = Date.now() + 3000;
    while (!infoPort && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    if (!infoPort) throw new Error('Remote server did not start listening');

    const base = 'http://127.0.0.1:' + infoPort;
    const htmlRes = await fetch(base + '/');
    const html = await htmlRes.text();
    const statusRes = await (await fetch(base + '/status')).json();
    const actionRes = await (await fetch(base + '/action?name=quick-transcribe', { method: 'POST' })).json();
    const moveRes = await (await fetch(base + '/move?dx=10&dy=-5', { method: 'POST' })).json();
    const scrollRes = await (await fetch(base + '/scroll?delta=120', { method: 'POST' })).json();
    const serviceRes = await (await fetch(base + '/service?name=claude', { method: 'POST' })).json();
    const codexRes = await (await fetch(base + '/service?name=codex', { method: 'POST' })).json();

    rs.stopRemoteServer();

    console.log(JSON.stringify({
      htmlStatus: htmlRes.status,
      html,
      statusRes,
      actionRes,
      moveRes,
      scrollRes,
      serviceRes,
      codexRes,
      recorded,
    }));
  `)

  assert.equal(res.htmlStatus, 200)
  const requiredDomIds = [
    'tab1',
    'tab2',
    't1btn',
    't2btn',
    'quickTranscribeBtn',
    'transcribeShotBtn',
    'bgTranscribeBtn',
    'cycleBtn',
    'touchpad',
    'dragpad',
    'fsBtn',
    'status',
  ]
  for (const id of requiredDomIds) {
    assert.ok(
      res.html.includes(`id="${id}"`) || res.html.includes(`id='${id}'`),
      `Remote HTML missing required DOM id="${id}"`,
    )
  }

  assert.equal(res.statusRes.ok, true)
  assert.equal(res.actionRes.ok, true)
  assert.equal(res.moveRes.ok, true)
  assert.equal(res.scrollRes.ok, true)
  assert.equal(res.serviceRes.ok, true)
  assert.equal(res.codexRes.ok, true)
  assert.deepEqual(res.recorded, [
    ['action', 'quick-transcribe'],
    ['move', 10, -5],
    ['scroll', 120],
    ['service', 'claude'],
    ['codex'],
  ])
})
