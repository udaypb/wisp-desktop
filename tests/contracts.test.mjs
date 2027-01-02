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
  'launchGraphWisp',
  'closeGraphWisp',
  'getGraphWispStatus',
  'pickGraphWispTargets',
  'pickGraphWispDataDir',
  'listGraphWispGraphs',
  'loadGraphWispGraph',
  'indexGraphWispTargets',
  'rebuildGraphWispGraph',
  'queryGraphWisp',
  'enrichGraphWisp',
  'curateGraphWisp',
  'deleteGraphWisp',
  'exportGraphWisp',
  'toggleGraphWispWatch',
  'listGraphWispWiki',
  'readGraphWispWikiPage',
  'grepGraphWispWiki',
  'openGraphWispWikiDir',
  'syncGraphWispToInsync',
  'sendGraphWispToAi',
  'launchWispCheck',
  'closeWispCheck',
  'getWispCheckStatus',
  'pickWispCheckFile',
  'pickWispCheckDataDir',
  'proofreadText',
  'proofreadFile',
  'applyWispCheckFixes',
  'askWispCheck',
  'addWispCheckWord',
  'removeWispCheckWord',
  'toggleWispCheckIgnoredRule',
  'listWispCheckHistory',
  'clearWispCheckHistory',
  'listInsyncDocsForWispCheck',
  'loadInsyncDocForWispCheck',
  'saveInsyncDocFromWispCheck',
  'commentInsyncDocFromWispCheck',
  'setWispCheckInsyncAddon',
  'installApp',
  'uninstallApp',
  'startInsyncBackend',
  'stopInsyncBackend',
  'getInsyncBackendStatus',
  'pickInsyncFolder',
  'getMeshStatus',
  'syncMeshApps',
  'listMeshTools',
  'callMeshTool',
  'callMeshApi',
  'registerMeshApp',
  'orchestrateMesh',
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

test('WispMesh & ThinOrchestrator: federates local, direct-api, and upstream MCP apps and orchestrates across them', async () => {
  const meshUrl = pathToFileURL(path.join(DIST_ELECTRON, 'wispMesh.js')).href
  const orchUrl = pathToFileURL(path.join(DIST_ELECTRON, 'thinOrchestrator.js')).href

  const res = await runWithMockedElectron(`
    const { Readable } = await import('node:stream');
    const mesh = await import(${JSON.stringify(meshUrl)});
    const orch = await import(${JSON.stringify(orchUrl)});

    // Helper to invoke mesh HTTP handler in-memory (sandbox-safe without TCP bind)
    async function invokeMeshHttp(method, urlPath, headers = {}, bodyObj) {
      const rawBody = bodyObj !== undefined ? Buffer.from(JSON.stringify(bodyObj)) : Buffer.alloc(0);
      const req = Readable.from(rawBody.length ? [rawBody] : []);
      req.method = method;
      req.url = urlPath;
      req.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));

      return await new Promise((resolve) => {
        let statusCode = 200;
        const resHeaders = {};
        const chunks = [];
        const res = {
          headersSent: false,
          writableEnded: false,
          writeHead(code, hdrs = {}) {
            statusCode = code;
            this.headersSent = true;
            for (const [k, v] of Object.entries(hdrs)) resHeaders[k.toLowerCase()] = v;
          },
          write(chunk) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          },
          end(chunk) {
            if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
            this.writableEnded = true;
            const text = Buffer.concat(chunks).toString('utf-8');
            let json = null;
            try { json = text ? JSON.parse(text) : null; } catch {}
            resolve({ status: statusCode, headers: resHeaders, text, json });
          },
        };
        mesh.handleMeshHttpRequest(req, res);
      });
    }

    // Mock fetch routing local app Direct API, upstream MCP server, and thin LLM endpoint
    let llmTurn = 0;
    const upstreamSid = 'upstream-sid-1';
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(typeof input === 'string' ? input : input.url);
      const headers = Object.fromEntries(
        Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]),
      );

      if (url.origin === 'http://pdf-mock.local') {
        if (headers['x-app-secret'] !== 'pdf-secret') {
          return new Response(JSON.stringify({ error: 'missing_secret' }), { status: 401 });
        }
        if (url.pathname === '/extract') {
          return new Response(
            JSON.stringify({ file: url.searchParams.get('file'), text: 'Auth uses JWT tokens.' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('Not found', { status: 404 });
      }

      if (url.origin === 'http://graph-mock.local') {
        if (headers.authorization !== 'Bearer graph-token') {
          return new Response('Unauthorized', { status: 401 });
        }
        const body = JSON.parse(init.body || '{}');
        if (body.method === 'initialize') {
          return new Response(
            JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} } } }),
            { status: 200, headers: { 'content-type': 'application/json', 'mcp-session-id': upstreamSid } },
          );
        }
        if (body.method === 'notifications/initialized') {
          return new Response('', { status: 202 });
        }
        if (body.method === 'tools/list') {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: {
                tools: [{
                  name: 'graph.upsert_fact',
                  description: 'Store an extracted fact node in the local knowledge graph.',
                  inputSchema: { type: 'object', properties: { fact: { type: 'string' } }, required: ['fact'] },
                }],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (body.method === 'tools/call') {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: { content: [{ type: 'text', text: JSON.stringify({ stored: body.params?.arguments?.fact }) }] },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
      }

      if (url.origin === 'http://127.0.0.1:49999') {
        const body = JSON.parse(init.body || '{}');
        llmTurn += 1;
        if (llmTurn === 1) {
          return new Response(JSON.stringify({
            choices: [{
              message: {
                content: null,
                tool_calls: [{
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'pdf__extract', arguments: JSON.stringify({ file: 'spec.pdf' }) },
                }],
              },
            }],
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        if (llmTurn === 2) {
          const toolMsg = body.messages.find((m) => m.role === 'tool');
          const extracted = JSON.parse(toolMsg.content);
          return new Response(JSON.stringify({
            choices: [{
              message: {
                content: null,
                tool_calls: [{
                  id: 'call_2',
                  type: 'function',
                  function: { name: 'graph__upsert_fact', arguments: JSON.stringify({ fact: extracted.text }) },
                }],
              },
            }],
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify({
          choices: [{ message: { content: 'Extracted from spec.pdf and stored in graph.' } }],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }

      return origFetch(input, init);
    };

    const hubStatus = mesh.getWispMeshStatus();
    mesh.registerHostedApp({
      id: 'wisp-local',
      name: 'Wisp Local',
      localTools: [{
        name: 'wisp.ping',
        description: 'Return pong',
        inputSchema: { type: 'object', properties: {} },
        handler: () => ({ pong: true }),
      }],
    });
    mesh.registerHostedApp({
      id: 'pdf-mock',
      name: 'PDF Mock',
      directApi: { baseUrl: 'http://pdf-mock.local', headers: { 'x-app-secret': 'pdf-secret' } },
      httpTools: [{
        name: 'pdf.extract',
        description: 'Extract text from PDF',
        inputSchema: { type: 'object', properties: { file: { type: 'string' } }, required: ['file'] },
        method: 'GET',
        path: '/extract',
      }],
    });
    mesh.registerHostedApp({
      id: 'graph-mock',
      name: 'Graph Mock',
      mcp: { url: 'http://graph-mock.local/mcp', headers: { Authorization: 'Bearer graph-token' } },
    });

    await mesh.syncAllHostedApps();

    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + hubStatus.token,
    };

    // Unauthenticated call must be rejected with 401
    const unauthRes = await invokeMeshHttp('GET', '/api/apps');

    // Test MCP initialize -> tools/list -> tools/call over Hub HTTP handler
    const initRes = await invokeMeshHttp('POST', '/mcp', authHeaders, {
      jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' },
    });
    const hubSid = initRes.headers['mcp-session-id'];
    const listRes = await invokeMeshHttp('POST', '/mcp', { ...authHeaders, 'mcp-session-id': hubSid }, {
      jsonrpc: '2.0', id: 2, method: 'tools/list',
    });
    const mcpPingRes = await invokeMeshHttp('POST', '/mcp', { ...authHeaders, 'mcp-session-id': hubSid }, {
      jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'wisp.ping', arguments: {} },
    });

    // Test Direct API app-to-app bridge
    const bridgeRes = await invokeMeshHttp('GET', '/api/bridge/pdf-mock/extract?file=spec.pdf', {
      Authorization: 'Bearer ' + hubStatus.token,
    });

    // Test Thin Orchestrator across direct-api + upstream mcp (local OpenAI-compatible endpoint needs no API key)
    const orchRes = await orch.runThinOrchestrator('Extract spec.pdf and store the fact in graph', {
      baseUrl: 'http://127.0.0.1:49999',
      model: 'mock-thin-model',
    });

    // Remote orchestrator endpoint without API key must fail cleanly
    const remoteNoKey = await orch.runThinOrchestrator('Hello', {
      baseUrl: 'https://api.openai.com/v1',
    });

    console.log(JSON.stringify({
      unauthStatus: unauthRes.status,
      toolNames: listRes.json.result.tools.map((t) => t.name),
      mcpPingText: mcpPingRes.json.result.content[0].text,
      bridgeRes: bridgeRes.json,
      orchRes,
      remoteNoKeyOk: remoteNoKey.ok,
    }));
  `)

  assert.equal(res.unauthStatus, 401)
  assert.ok(res.toolNames.includes('wisp.mesh.list_apps'))
  assert.ok(res.toolNames.includes('wisp.mesh.call_api'))
  assert.ok(res.toolNames.includes('wisp.ping'))
  assert.ok(res.toolNames.includes('pdf.extract'))
  assert.ok(res.toolNames.includes('graph.upsert_fact'))
  assert.equal(JSON.parse(res.mcpPingText).pong, true)
  assert.equal(res.bridgeRes.text, 'Auth uses JWT tokens.')
  assert.equal(res.orchRes.ok, true)
  assert.equal(res.orchRes.answer, 'Extracted from spec.pdf and stored in graph.')
  assert.equal(res.orchRes.steps.length, 2)
  assert.equal(res.orchRes.steps[0].tool, 'pdf.extract')
  assert.equal(res.orchRes.steps[0].transport, 'direct-api')
  assert.equal(res.orchRes.steps[1].tool, 'graph.upsert_fact')
  assert.equal(res.orchRes.steps[1].transport, 'mcp')
  assert.equal(res.remoteNoKeyOk, false)
})

test('GraphWispEngine: indexes mixed folder, excludes secrets, finds paths, packs citations, and applies curations', async () => {
  const gwUrl = pathToFileURL(path.join(DIST_ELECTRON, 'graphWispEngine.js')).href
  const os = await import('node:os')
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'graphwisp-test-'))
  try {
    const docsDir = path.join(tmpRoot, 'notes')
    const srcDir = path.join(tmpRoot, 'src')
    const storageDir = path.join(tmpRoot, 'storage')
    fs.mkdirSync(docsDir, { recursive: true })
    fs.mkdirSync(srcDir, { recursive: true })

    fs.writeFileSync(
      path.join(docsDir, 'architecture.md'),
      [
        '---',
        'title: Wisp Architecture',
        'tags: [architecture, mcp]',
        '---',
        '# Wisp Architecture',
        '',
        'The `WispMeshHub` coordinates local tools using [[auth-spec]] and `TokenVault`.',
        'See [Code Entry](../src/mesh.ts).',
      ].join('\n'),
    )
    fs.writeFileSync(
      path.join(docsDir, 'auth-spec.md'),
      [
        '# Authentication Spec',
        '',
        '`TokenVault` issues ephemeral local bearer tokens for `WispMeshHub` clients. #security',
      ].join('\n'),
    )
    fs.writeFileSync(
      path.join(srcDir, 'mesh.ts'),
      [
        "import { verifyToken } from './auth'",
        'export class WispMeshHub {',
        '  start() { return verifyToken() }',
        '}',
      ].join('\n'),
    )
    fs.writeFileSync(
      path.join(srcDir, 'auth.ts'),
      ['export function verifyToken() {', '  return true', '}'].join('\n'),
    )
    // Sensitive secret file must never be indexed
    fs.writeFileSync(path.join(tmpRoot, '.env'), 'OPENAI_API_KEY=sk-super-secret-value\n')

    const {
      scanLocalPaths,
      buildKnowledgeGraph,
      queryKnowledgeGraph,
      exportGraphMarkdownMOC,
      exportGraphMermaid,
      GraphWispStorage,
      applyCurationOverlay,
    } = await import(gwUrl)

    const scanned = scanLocalPaths([tmpRoot])
    assert.equal(scanned.sourceType, 'local_folder')
    assert.equal(scanned.documents.length, 4)
    assert.ok(!scanned.documents.some((d) => d.path.includes('.env')), '.env must be excluded from scan')

    const graph = buildKnowledgeGraph({
      name: 'Test Workspace',
      rootPathLabel: tmpRoot,
      sourceType: scanned.sourceType,
      sourcePaths: [tmpRoot],
      documents: scanned.documents,
    })

    assert.equal(graph.summary.documentCount, 4)
    assert.ok(graph.nodes.some((n) => n.type === 'symbol' && n.label === 'WispMeshHub'))
    assert.ok(graph.nodes.some((n) => n.type === 'tag' && n.label === '#security'))
    assert.ok(graph.edges.some((e) => e.type === 'IMPORTS'))
    assert.ok(graph.edges.some((e) => e.type === 'LINKS_TO'))

    const archDoc = graph.nodes.find((n) => n.type === 'document' && n.label === 'Wisp Architecture')
    const authFileDoc = graph.nodes.find((n) => n.type === 'document' && n.canonicalKey.endsWith('auth.ts'))
    assert.ok(archDoc && authFileDoc)

    const pathRes = queryKnowledgeGraph(graph, {
      mode: 'path',
      nodeId: archDoc.id,
      targetNodeId: authFileDoc.id,
    })
    assert.ok(pathRes.pathNodeIds.length >= 3, 'Should find multi-hop path from architecture.md -> mesh.ts -> auth.ts')

    const packRes = queryKnowledgeGraph(graph, {
      mode: 'context_pack',
      query: 'TokenVault',
      depth: 2,
      tokenBudget: 1500,
    })
    assert.ok(packRes.contextPack.includes('WispMeshHub') || packRes.contextPack.includes('TokenVault'))
    assert.ok(packRes.contextPack.includes('Grounded Citations'))

    const storage = new GraphWispStorage(storageDir)
    storage.saveGraph(graph)
    assert.equal(storage.listIndex().length, 1)

    const curated = applyCurationOverlay(graph, {
      graphId: graph.graphId,
      updatedAt: new Date().toISOString(),
      hiddenNodeIds: ['tag:security'],
      pinnedNodeIds: [archDoc.id],
      nodePositions: {},
      mergedAliases: [],
      customNodes: [
        {
          id: 'note:test',
          label: 'Remember rotation',
          canonicalKey: 'remember rotation',
          type: 'annotation',
          weight: 0.75,
          degree: 0,
          evidence: [],
        },
      ],
      customEdges: [
        {
          id: 'edge:RELATES_TO:note:test->' + archDoc.id,
          source: 'note:test',
          target: archDoc.id,
          type: 'RELATES_TO',
          weight: 0.9,
          evidence: [],
        },
      ],
    })
    assert.ok(!curated.nodes.some((n) => n.id === 'tag:security'))
    assert.ok(curated.nodes.some((n) => n.id === 'note:test'))

    const moc = exportGraphMarkdownMOC(curated)
    const mermaid = exportGraphMermaid(curated)
    assert.ok(moc.includes('Knowledge Map'))
    assert.ok(mermaid.startsWith('flowchart LR'))

    // Verify Karpathy-style Markdown Wiki compilation, lexical grep (no vector store), and append-only log
    const wikiModUrl = pathToFileURL(path.join(DIST_ELECTRON, 'graphWispWiki.js')).href
    const { compileKarpathyWiki, listWikiPages, readWikiPage, grepWikiPages } = await import(wikiModUrl)
    const wikiRes = compileKarpathyWiki(storageDir, curated, { logAction: 'ingest' })
    assert.ok(wikiRes.pageCount >= 6)

    const listed = listWikiPages(storageDir, curated.graphId)
    assert.ok(listed.some((p) => p.relPath === 'index.md'))
    assert.ok(listed.some((p) => p.relPath === 'log.md'))
    assert.ok(listed.some((p) => p.relPath.startsWith('sources/')))
    assert.ok(listed.some((p) => p.relPath.startsWith('concepts/')))
    assert.ok(listed.some((p) => p.relPath.startsWith('clusters/')))

    const indexPage = readWikiPage(storageDir, curated.graphId, 'index.md')
    assert.ok(indexPage && indexPage.content.includes('[[') && indexPage.content.includes('Bridge Concepts'))
    const logPage = readWikiPage(storageDir, curated.graphId, 'log.md')
    assert.ok(logPage && logPage.content.includes('ingest |'))

    const grepMatches = grepWikiPages(storageDir, curated.graphId, 'TokenVault', 10)
    assert.ok(grepMatches.length >= 1)
    assert.ok(grepMatches.some((m) => m.relPath.startsWith('concepts/') || m.relPath.startsWith('sources/')))
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('GraphWispApp: registers graph-wisp tools in WispMesh and handles graphwisp.graphs.list & context_pack', async () => {
  const meshUrl = pathToFileURL(path.join(DIST_ELECTRON, 'wispMesh.js')).href
  const gwAppUrl = pathToFileURL(path.join(DIST_ELECTRON, 'graphWispApp.js')).href
  const res = await runWithMockedElectron(`
    const mesh = await import(${JSON.stringify(meshUrl)});
    const gwApp = await import(${JSON.stringify(gwAppUrl)});
    gwApp.registerGraphWispInMesh();
    const tools = mesh.listMeshTools({ appId: 'graph-wisp' }).map((t) => t.name);
    const listExec = await mesh.callMeshTool('graphwisp.graphs.list', {});
    console.log(JSON.stringify({ tools, listOk: listExec.ok, hasGraphsArray: Array.isArray(listExec.result?.graphs) }));
  `)

  assert.ok(res.tools.includes('graphwisp.graphs.list'))
  assert.ok(res.tools.includes('graphwisp.graphs.build'))
  assert.ok(res.tools.includes('graphwisp.query'))
  assert.ok(res.tools.includes('graphwisp.context_pack'))
  assert.ok(res.tools.includes('graphwisp.curate'))
  assert.ok(res.tools.includes('graphwisp.wiki.list'))
  assert.ok(res.tools.includes('graphwisp.wiki.read'))
  assert.ok(res.tools.includes('graphwisp.wiki.grep'))
  assert.ok(res.tools.includes('graphwisp.sync_insync'))
  assert.equal(res.listOk, true)
  assert.equal(res.hasGraphsArray, true)
})

test('WispCheckEngine: checks spelling, grammar, sentence formation, clarity, DOCX, and large documents', async () => {
  const wcUrl = pathToFileURL(path.join(DIST_ELECTRON, 'wispCheckEngine.js')).href
  const os = await import('node:os')
  const zlib = await import('node:zlib')

  const res = await runWithMockedElectron(`
    const wc = await import(${JSON.stringify(wcUrl)});

    const sample = [
      '# Technical Report',
      '',
      'teh quick ` + '`recieve`' + ` fox jumped over a umbrella near an university.',
      'He dont know why they was late, and we should of went earlier.',
      'i think you\\'re idea is better then mine, and their is many information here.',
      'because the build failed.',
      'The server started, it crashed immediately.',
      'However the report was written by the team in order to show due to the fact that we had less errors.',
      '',
      '\`\`\`ts',
      'const teh = "recieve should of";',
      '\`\`\`',
    ].join('\\n');

    const r1 = wc.analyzeDocument(sample, { markdownAware: true, checkClarity: true, checkPassiveVoice: true });
    const ruleIds = r1.issues.map((i) => i.ruleId);

    const fixed = wc.applyFixes(sample, r1.issues, { safeOnly: true });

    // Large document test (~125,000 chars / ~18,000 words)
    const para = 'This paragraph checks whether large documents are processed rapidly on modern desktop hardware without blocking. ';
    const largeDoc = Array.from({ length: 1100 }, (_, i) => (i % 50 === 0 ? 'teh quick ' + para : para)).join('\\n\\n');
    let progressEvents = 0;
    const largeRes = await wc.analyzeDocumentAsync(largeDoc, { markdownAware: true }, () => { progressEvents++; });
    // Second run should hit paragraph cache and finish near-instantly
    const cachedRes = await wc.analyzeDocumentAsync(largeDoc, { markdownAware: true });

    const sysReport = wc.getSystemRequirementsReport();
    const askManage = wc.answerWispCheckQuery('How is WispCheck and the InSync add-on managed?');
    const askProof = wc.answerWispCheckQuery('Proofread: teh cat should of went home');

    console.log(JSON.stringify({
      ruleIds,
      codeUntouched: fixed.text.includes('const teh = "recieve should of";') && fixed.text.includes('\`recieve\`'),
      appliedCount: fixed.appliedCount,
      fixedText: fixed.text,
      largeCharCount: largeDoc.length,
      largeElapsedMs: largeRes.elapsedMs,
      cachedElapsedMs: cachedRes.elapsedMs,
      progressEvents,
      largeIssuesCount: largeRes.totalIssuesDetected,
      sysReady: sysReport.ready,
      dictSize: sysReport.dictionarySize,
      askManageHasInsync: askManage.reply.includes('InSync') && askManage.reply.includes('MCP'),
      askProofScore: askProof.proofread?.scores?.overall ?? null,
    }));
  `)

  assert.ok(res.ruleIds.includes('spelling-common-typo'))
  assert.ok(res.ruleIds.includes('grammar-article-an'))
  assert.ok(res.ruleIds.includes('grammar-article-a'))
  assert.ok(res.ruleIds.includes('grammar-sva-singular-do'))
  assert.ok(res.ruleIds.includes('grammar-sva-plural-was'))
  assert.ok(res.ruleIds.includes('grammar-modal-of'))
  assert.ok(res.ruleIds.includes('grammar-perfect-participle'))
  assert.ok(res.ruleIds.includes('sentence-capitalize-i'))
  assert.ok(res.ruleIds.includes('grammar-then-than'))
  assert.ok(res.ruleIds.includes('grammar-their-there'))
  assert.ok(res.ruleIds.includes('sentence-fragment'))
  assert.ok(res.ruleIds.includes('sentence-comma-splice'))
  assert.ok(res.ruleIds.includes('punctuation-intro-comma'))
  assert.ok(res.ruleIds.includes('clarity-in-order-to'))
  assert.ok(res.ruleIds.includes('clarity-due-to-fact'))
  assert.ok(res.ruleIds.includes('clarity-passive-voice'))
  assert.equal(res.codeUntouched, true, 'Code blocks and inline code must not be modified')
  assert.ok(res.appliedCount >= 8)
  assert.ok(res.fixedText.includes('an umbrella'))
  assert.ok(res.fixedText.includes('a university'))
  assert.ok(res.fixedText.includes('should have'))
  assert.ok(res.largeCharCount > 120000)
  assert.ok(res.largeElapsedMs < 5000, `Large doc check took too long: ${res.largeElapsedMs}ms`)
  assert.ok(res.progressEvents >= 10)
  assert.equal(res.sysReady, true)
  assert.ok(res.dictSize >= 10000)
  assert.equal(res.askManageHasInsync, true)
  assert.equal(typeof res.askProofScore, 'number')

  // Verify pure Node.js DOCX extraction
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wispcheck-docx-'))
  try {
    const docxPath = path.join(tmpDir, 'sample.docx')
    const xml = '<w:document><w:body><w:p><w:r><w:t>Hello WispCheck DOCX!</w:t></w:r></w:p></w:body></w:document>'
    const nameBuf = Buffer.from('word/document.xml', 'utf-8')
    const dataBuf = zlib.deflateRawSync(Buffer.from(xml, 'utf-8'))
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(8, 8)
    header.writeUInt32LE(dataBuf.length, 18)
    header.writeUInt32LE(Buffer.byteLength(xml), 22)
    header.writeUInt16LE(nameBuf.length, 26)
    header.writeUInt16LE(0, 28)
    fs.writeFileSync(docxPath, Buffer.concat([header, nameBuf, dataBuf]))

    const { extractDocumentText } = await import(wcUrl)
    const extracted = extractDocumentText(docxPath)
    assert.equal(extracted.text, 'Hello WispCheck DOCX!')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('WispCheckApp & InSync Add-on: registers WispMesh tools and injects/serves /_wispcheck/* in InSync', async () => {
  const meshUrl = pathToFileURL(path.join(DIST_ELECTRON, 'wispMesh.js')).href
  const wcAppUrl = pathToFileURL(path.join(DIST_ELECTRON, 'wispCheckApp.js')).href
  const insyncUrl = pathToFileURL(path.join(DIST_ELECTRON, 'insyncApp.js')).href

  const res = await runWithMockedElectron(`
    const { Readable } = await import('node:stream');
    const mesh = await import(${JSON.stringify(meshUrl)});
    const wcApp = await import(${JSON.stringify(wcAppUrl)});
    const insync = await import(${JSON.stringify(insyncUrl)});

    wcApp.registerWispCheckInMesh();
    const tools = mesh.listMeshTools({ appId: 'wisp-check' }).map((t) => t.name);
    const proofExec = await mesh.callMeshTool('wispcheck.proofread', {
      text: 'teh cat should of slept.',
      autoFixSafe: true,
    });
    const askExec = await mesh.callMeshTool('wispcheck.ask', {
      prompt: 'How is WispCheck managed?',
    });

    async function invokeInsync(method, urlPath, bodyObj) {
      const rawBody = bodyObj !== undefined ? Buffer.from(JSON.stringify(bodyObj)) : Buffer.alloc(0);
      const req = Readable.from(rawBody.length ? [rawBody] : []);
      req.method = method;
      req.url = urlPath;
      req.headers = {
        host: '127.0.0.1:43120',
        origin: 'http://127.0.0.1:43120',
        'content-type': 'application/json',
      };
      return await new Promise((resolve) => {
        let status = 200;
        const headers = {};
        const chunks = [];
        const res = {
          headersSent: false,
          writeHead(code, hdrs = {}) { status = code; this.headersSent = true; Object.assign(headers, hdrs); },
          write(c) { chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c))); },
          end(c) {
            if (c) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
            resolve({ status, headers, text: Buffer.concat(chunks).toString('utf-8') });
          },
        };
        insync.handleInsyncHttpRequest(req, res);
      });
    }

    const htmlRes = await invokeInsync('GET', '/dashboard/');
    const addonJsRes = await invokeInsync('GET', '/_wispcheck/addon.js');
    const addonCheckRes = await invokeInsync('POST', '/_wispcheck/api/check', {
      text: 'This are an test.',
      title: 'InSync Draft',
    });
    const ignoreRes = await invokeInsync('POST', '/_wispcheck/api/rule/ignore', {
      ruleId: 'clarity-passive-voice',
      ignored: false,
    });

    console.log(JSON.stringify({
      tools,
      proofOk: proofExec.ok,
      fixedText: proofExec.result?.fixedText,
      askOk: askExec.ok,
      askHasWispCheck: askExec.result?.reply?.includes('WispCheck'),
      htmlInjected: htmlRes.status === 200 && htmlRes.text.includes('/_wispcheck/addon.js'),
      addonJsOk: addonJsRes.status === 200 && addonJsRes.text.includes('wispcheck-insync-addon-root') && addonJsRes.text.includes('wispcheck-editor-overlay') && addonJsRes.text.includes('wispcheck-inline-popover'),
      addonCheckCount: JSON.parse(addonCheckRes.text).totalIssuesDetected,
      ignoreOk: ignoreRes.status === 200,
    }));
  `)

  assert.ok(res.tools.includes('wispcheck.status'))
  assert.ok(res.tools.includes('wispcheck.proofread'))
  assert.ok(res.tools.includes('wispcheck.proofread_file'))
  assert.ok(res.tools.includes('wispcheck.proofread_insync_doc'))
  assert.ok(res.tools.includes('wispcheck.ask'))
  assert.ok(res.tools.includes('wispcheck.dictionary.add'))
  assert.equal(res.proofOk, true)
  assert.equal(res.fixedText, 'The cat should have slept.')
  assert.equal(res.askOk, true)
  assert.equal(res.askHasWispCheck, true)
  assert.equal(res.htmlInjected, true)
  assert.equal(res.addonJsOk, true)
  assert.ok(res.addonCheckCount >= 2)
  assert.equal(res.ignoreOk, true)

  // Ensure insyncBackend passes HTTP SYNC_URL (never ws://) to Python API urllib
  const backendSrc = fs.readFileSync(path.join(ROOT_DIR, 'electron', 'insyncBackend.ts'), 'utf-8')
  assert.ok(backendSrc.includes('SYNC_URL: `http://127.0.0.1:${SYNC_PORT}`'), 'SYNC_URL must use http:// for Python API urllib')
})

test('GraphWisp InSync Add-on: injects /_graphwisp/addon.js, serves valid JS, and handles /_graphwisp/api/*', async () => {
  const insyncUrl = pathToFileURL(path.join(DIST_ELECTRON, 'insyncApp.js')).href
  const vm = await import('node:vm')

  const res = await runWithMockedElectron(`
    const { Readable } = await import('node:stream');
    const insync = await import(${JSON.stringify(insyncUrl)});

    async function invokeInsync(method, urlPath, bodyObj) {
      const rawBody = bodyObj !== undefined ? Buffer.from(JSON.stringify(bodyObj)) : Buffer.alloc(0);
      const req = Readable.from(rawBody.length ? [rawBody] : []);
      req.method = method;
      req.url = urlPath;
      req.headers = {
        host: '127.0.0.1:43120',
        origin: 'http://127.0.0.1:43120',
        'content-type': 'application/json',
      };
      return await new Promise((resolve) => {
        let status = 200;
        const headers = {};
        const chunks = [];
        const res = {
          headersSent: false,
          writeHead(code, hdrs = {}) { status = code; this.headersSent = true; Object.assign(headers, hdrs); },
          write(c) { chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c))); },
          end(c) {
            if (c) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
            resolve({ status, headers, text: Buffer.concat(chunks).toString('utf-8') });
          },
        };
        insync.handleInsyncHttpRequest(req, res);
      });
    }

    const kgHtml = await invokeInsync('GET', '/dashboard/knowledge-graph/');
    const addonJs = await invokeInsync('GET', '/_graphwisp/addon.js');
    const graphsRes = await invokeInsync('GET', '/_graphwisp/api/graphs');

    console.log(JSON.stringify({
      kgHtmlStatus: kgHtml.status,
      hasScriptTag: kgHtml.text.includes('/_graphwisp/addon.js'),
      addonStatus: addonJs.status,
      addonText: addonJs.text,
      graphsStatus: graphsRes.status,
      graphsParsed: JSON.parse(graphsRes.text),
    }));
  `)

  assert.equal(res.kgHtmlStatus, 200)
  assert.equal(res.hasScriptTag, true)
  assert.equal(res.addonStatus, 200)
  assert.ok(res.addonText.includes('gw-insync-studio'))
  assert.ok(res.addonText.includes('Dynamic Categories'))
  assert.ok(res.addonText.includes('Bloom · 4K LLM'))
  // Validate generated client JS parses with zero syntax errors
  new vm.Script(res.addonText)
  assert.equal(res.graphsStatus, 200)
  assert.ok(Array.isArray(res.graphsParsed.graphs))
})

test('GraphWisp Dynamic Categories, Sharded Bloom Pruning & 4K Local LLM Harness (Zero Vector Store)', async () => {
  const gwUrl = pathToFileURL(path.join(DIST_ELECTRON, 'graphWispEngine.js')).href
  const bloomUrl = pathToFileURL(path.join(DIST_ELECTRON, 'graphWispBloom.js')).href
  const wikiUrl = pathToFileURL(path.join(DIST_ELECTRON, 'graphWispWiki.js')).href
  const harnessUrl = pathToFileURL(path.join(DIST_ELECTRON, 'graphWispHarness.js')).href
  const os = await import('node:os')
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'graphwisp-bloom-4k-'))

  try {
    const engine = await import(gwUrl)
    const bloom = await import(bloomUrl)
    const wiki = await import(wikiUrl)
    const harness = await import(harnessUrl)

    // 1. Domain-agnostic on-the-fly category induction (biotech, product management, distributed systems)
    const graph = engine.buildKnowledgeGraph({
      name: 'Multi-Domain Knowledge Base',
      rootPathLabel: tmpRoot,
      sourceType: 'workspace',
      documents: [
        {
          documentId: 'bio-1',
          path: 'crispr-protocol.md',
          title: 'CRISPR-Cas9 Ribonucleoprotein Assay',
          content: [
            '# CRISPR-Cas9 Assay',
            '',
            'Prepare Cas9 ribonucleoprotein complex with sgRNA guide targeting exon 3.',
            'Transfection efficiency measured by flow cytometry GFP fluorescence and Sanger sequencing.',
            'Indel efficiency reached 78 percent across HEK293T replicates.',
            ...Array.from({ length: 18 }, (_, i) => `Replicate protocol step ${i + 1}: maintain nuclease-free buffer stability and incubate cells at 37C for reproducible transfection kinetics.`),
            '',
            '## Quantification & QC',
            '',
            'Verify amplicon purity on Bioanalyzer before Sanger deconvolution and replicate normalization across wells.',
          ].join('\n'),
        },
        {
          documentId: 'bio-2',
          path: 'cell-viability.md',
          title: 'HEK293T Transfection Viability',
          content: '# Transfection Viability\n\nCas9 ribonucleoprotein transfection viability measured via CellTiter-Glo luminescence.\nFlow cytometry confirms GFP expression peaks at 48 hours post-transfection.',
        },
        {
          documentId: 'pm-1',
          path: 'q3-roadmap.md',
          title: 'Q3 Product Roadmap & OKRs',
          content: '# Q3 Product Strategy\n\nNorth Star metric focuses on weekly active cohort retention and activation funnel conversion.\nEnterprise onboarding NPS target raised to 62 with self-serve pricing tiers.',
        },
        {
          documentId: 'pm-2',
          path: 'pricing-experiments.md',
          title: 'Self-Serve Pricing Funnel Study',
          content: '# Pricing Funnel Study\n\nActivation funnel conversion and cohort retention improved 14 percent after self-serve pricing rollout.\nOKRs tracked weekly by product management.',
        },
        {
          documentId: 'sys-1',
          path: 'raft-consensus.md',
          title: 'Raft Consensus Log Replication',
          content: '---\ncategory: Distributed Systems\n---\n# Raft Leader Election\n\nAppendEntries RPC guarantees log replication monotonicity across quorum followers during leader election timeouts.',
        },
      ],
    })

    assert.ok(Array.isArray(graph.categories) && graph.categories.length >= 3, 'Should dynamically induce >= 3 domain categories')
    assert.ok(graph.nodes.some((n) => n.type === 'category'), 'Should emit category nodes')
    assert.ok(graph.nodes.some((n) => n.type === 'chunk'), 'Should emit chunk nodes')
    assert.ok(graph.edges.some((e) => e.type === 'CATEGORIZED_AS'), 'Should emit CATEGORIZED_AS edges')
    assert.ok(graph.edges.some((e) => e.type === 'NEXT_CHUNK'), 'Should chain sequential chunks when multi-chunk')

    const storage = new engine.GraphWispStorage(tmpRoot)
    storage.saveGraph(graph)
    const wikiRes = wiki.compileKarpathyWiki(tmpRoot, graph, { logAction: 'ingest' })
    assert.ok(wikiRes.pages.some((p) => p.relPath.startsWith('categories/')))

    // Verify Bloom probe prunes unrelated domains cleanly
    const bioProbe = wiki.probeGraphBloom(tmpRoot, graph.graphId, {
      queryTerms: ['CRISPR', 'transfection'],
      matchMode: 'all',
    })
    assert.ok(bioProbe.hits.length >= 1)
    assert.ok(bioProbe.hits.every((h) => h.documentId.startsWith('bio-')))

    // 2. Large-scale 5,000-chunk sharded Bloom pruning check (simulating 100k–200k scale selectivity)
    const hugeCats = []
    const hugeChunks = []
    for (let c = 0; c < 25; c++) {
      const catId = `category:domain_${c}`
      const cBits = bloom.createBloomBytes(2048)
      const docIds = []
      const chunkIds = []
      bloom.addTextToBloom(cBits, `domain_${c} protocol_${c}`)
      for (let d = 0; d < 200; d++) {
        const docId = `d_${c}_${d}`
        const chunkId = `chunk:${docId}:0`
        const chBits = bloom.createBloomBytes(256)
        const rareToken = c === 13 && d === 77 ? 'XenoEnzymeAlpha99' : `domain_${c} metric_${d % 17}`
        bloom.addTextToBloom(chBits, rareToken)
        bloom.addTextToBloom(cBits, rareToken)
        docIds.push(docId)
        chunkIds.push(chunkId)
        hugeChunks.push({
          id: chunkId,
          documentId: docId,
          documentPath: `cat-${c}/doc-${d}.md`,
          documentTitle: `Doc ${d}`,
          chunkIndex: 0,
          lineStart: 1,
          lineEnd: 20,
          tokenCount: 120,
          summary: rareToken,
          text: `Content containing ${rareToken}`,
          keyTerms: [rareToken.toLowerCase()],
          categoryIds: [catId],
          bloom: bloom.encodeBloomBase64(chBits),
        })
      }
      hugeCats.push({
        id: catId,
        slug: `domain_${c}`,
        label: `Domain ${c}`,
        source: 'emergent',
        docIds,
        chunkIds,
        nodeIds: [],
        topTerms: [`domain_${c}`],
        relatedCategoryIds: [],
        coherenceScore: 0.8,
        bloom: bloom.encodeBloomBase64(cBits),
      })
    }
    const largeIdx = bloom.buildBloomDirectoryIndex({
      graphId: 'kg_scale_test',
      categories: hugeCats,
      chunks: hugeChunks,
      shardSize: 64,
    })
    const largeProbe = bloom.probeBloomIndex(largeIdx, { queryTerms: ['XenoEnzymeAlpha99'], matchMode: 'all', limit: 5 })
    assert.ok(largeProbe.metrics.pruneRatio >= 0.9, `Expected >=90% Bloom pruning, got ${largeProbe.metrics.pruneRatio}`)
    assert.ok(largeProbe.hits.some((h) => h.documentId === 'd_13_77'))

    // 3. Verify 4K-context-window local LLM traversal harness stays strictly <= 4096 tokens
    let mockTurn = 0
    let observedPromptMaxChars = 0
    const origFetch = globalThis.fetch
    globalThis.fetch = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.startsWith('http://127.0.0.1:49998/v1')) {
        const body = JSON.parse(init.body || '{}')
        const serializedLen = JSON.stringify(body.messages || []).length + JSON.stringify(body.tools || []).length
        observedPromptMaxChars = Math.max(observedPromptMaxChars, serializedLen)
        mockTurn++
        if (mockTurn === 1) {
          return new Response(JSON.stringify({
            choices: [{
              message: {
                content: null,
                tool_calls: [{
                  id: 'b_1',
                  type: 'function',
                  function: { name: 'bloom_probe', arguments: JSON.stringify({ queryTerms: ['CRISPR', 'transfection'], limit: 4 }) },
                }],
              },
            }],
          }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        if (mockTurn === 2) {
          const probeMsg = body.messages.filter((m) => m.role === 'tool').pop()
          const parsed = JSON.parse(probeMsg.content)
          const firstChunkId = parsed.hits[0].chunkId
          return new Response(JSON.stringify({
            choices: [{
              message: {
                content: null,
                tool_calls: [{
                  id: 'c_1',
                  type: 'function',
                  function: { name: 'chunk_read', arguments: JSON.stringify({ chunkId: firstChunkId, queryTerms: ['CRISPR', '78'] }) },
                }],
              },
            }],
          }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        return new Response(JSON.stringify({
          choices: [{ message: { content: 'CRISPR-Cas9 indel efficiency reached 78% [crispr-protocol.md:L1-L5].' } }],
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return origFetch(input, init)
    }

    try {
      const ragRes = await harness.runLocalGraphRagLoop({
        storageDir: tmpRoot,
        graph,
        question: 'What indel efficiency did CRISPR achieve?',
        options: {
          baseUrl: 'http://127.0.0.1:49998/v1',
          model: 'qwen2.5:3b',
          contextWindowTokens: 4096,
          responseReserveTokens: 768,
        },
      })
      assert.equal(ragRes.ok, true)
      assert.equal(ragRes.fallbackUsed, false)
      assert.ok(ragRes.maxPromptTokensObserved <= 3328, `Prompt tokens ${ragRes.maxPromptTokensObserved} exceeded 4K reserve ceiling`)
      assert.ok(ragRes.steps.some((s) => s.tool === 'bloom_probe'))
      assert.ok(ragRes.steps.some((s) => s.tool === 'chunk_read'))
      assert.ok(ragRes.citedChunks.length >= 1)
      assert.ok(ragRes.answer.includes('78%'))

      // Verify deterministic offline fallback when local LLM endpoint is unreachable
      const offlineRes = await harness.runLocalGraphRagLoop({
        storageDir: tmpRoot,
        graph,
        question: 'Summarize Q3 pricing conversion',
        options: { baseUrl: 'https://remote.example/v1' },
      })
      assert.equal(offlineRes.ok, true)
      assert.equal(offlineRes.fallbackUsed, true)
      assert.ok(offlineRes.citedChunks.length >= 1)
    } finally {
      globalThis.fetch = origFetch
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})
