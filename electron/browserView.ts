import fs from 'node:fs'
import { BrowserView, BrowserWindow, clipboard, nativeImage } from 'electron'
import { store, type BuiltInServiceId, type ServiceId } from './store.js'

export const SERVICES: Record<BuiltInServiceId, string> = {
  chatgpt: 'https://chat.openai.com',
  claude: 'https://claude.ai',
  gemini: 'https://gemini.google.com',
  perplexity: 'https://perplexity.ai',
  localhost: 'about:blank',
}

function resolveServiceUrl(service: ServiceId): string {
  if (service in SERVICES) return SERVICES[service as BuiltInServiceId]
  const custom = store.get('customProviders')?.find((p) => p.id === service)
  return custom?.url || 'about:blank'
}

// Open a localhost URL in the localhost tab and bring it into focus.
export function openLocalhostTab(win: BrowserWindow, url: string) {
  const view = ensureBrowserView(win, 'localhost')
  void view.webContents.loadURL(url)
  attachBrowser(win, 'localhost')
}

const browserViews = new Map<ServiceId, BrowserView>()
let activeService: ServiceId | null = null
let browserVisible = true
let splitMode = false
let splitProviders: ServiceId[] = ['chatgpt', 'gemini']


const DEFAULT_TOP_CHROME = 76  // streamlined header (38) + provider strip (38)
const DEFAULT_BOTTOM_HUD = 44  // streamlined audio/transcript dock (44)
let topChrome = DEFAULT_TOP_CHROME
let bottomHud = DEFAULT_BOTTOM_HUD

export function attachBrowser(win: BrowserWindow, service: ServiceId) {
  activeService = service
  ensureBrowserView(win, service)
  resizeBrowser(win, browserVisible)
}

export function resetBrowserViews() {
  for (const view of browserViews.values()) {
    try {
      ;(view.webContents as unknown as { destroy?: () => void }).destroy?.()
    } catch {
      // ignore if already destroyed
    }
  }
  browserViews.clear()
  activeService = null
  topChrome = DEFAULT_TOP_CHROME
  bottomHud = DEFAULT_BOTTOM_HUD
}

export function removeBrowserView(service: ServiceId) {
  const view = browserViews.get(service)
  if (!view) return
  try {
    ;(view.webContents as unknown as { destroy?: () => void }).destroy?.()
  } catch {
    // ignore
  }
  browserViews.delete(service)
  if (activeService === service) activeService = 'chatgpt'
  splitProviders = splitProviders.filter((id) => id !== service)
}

function ensureBrowserView(win: BrowserWindow, service: ServiceId) {
  let view = browserViews.get(service)
  if (!view) {
    view = new BrowserView({
      webPreferences: {
        partition: `persist:user-browser-${service}`,
        nodeIntegration: false,
        contextIsolation: true,
      },
    })
    browserViews.set(service, view)
    win.addBrowserView(view)
    view.webContents.setAudioMuted(true)  // no sound output; mic input unaffected

    // Restore last visited URL, fall back to service home
    const savedUrl = store.get('tabUrls')?.[service]
    void view.webContents.loadURL(savedUrl || resolveServiceUrl(service))

    // Persist URL on every navigation (full and in-page)
    const saveUrl = (url: string) => {
      if (!url || url === 'about:blank') return
      const tabUrls = store.get('tabUrls') ?? {}
      tabUrls[service] = url
      store.set('tabUrls', tabUrls)
    }
    view.webContents.on('did-navigate', (_e, url) => saveUrl(url))
    view.webContents.on('did-navigate-in-page', (_e, url) => saveUrl(url))

    // Perplexity: suppress auto-scroll when the user has scrolled up from the bottom
    if (service === 'perplexity') {
      view.webContents.on('did-finish-load', () => {
        view!.webContents.executeJavaScript(`
          (() => {
            if (window.__wispScrollLock) return;
            window.__wispScrollLock = true;

            let userScrolledUp = false;

            // Track whether user has scrolled away from bottom
            window.addEventListener('wheel', () => {
              const el = document.scrollingElement || document.documentElement;
              const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 100;
              userScrolledUp = !atBottom;
            }, { passive: true });

            // When user scrolls back to bottom, re-enable auto-scroll
            window.addEventListener('scroll', () => {
              const el = document.scrollingElement || document.documentElement;
              const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 100;
              if (atBottom) userScrolledUp = false;
            }, { passive: true });

            // Intercept scrollTo on the document scroll element
            const origScrollTo = window.scrollTo.bind(window);
            window.scrollTo = (...args) => {
              if (userScrolledUp) return;
              origScrollTo(...args);
            };

            // Also intercept on scrollingElement for frameworks that use it directly
            const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
            if (desc && desc.set) {
              Object.defineProperty(Element.prototype, 'scrollTop', {
                get: desc.get,
                set(val) {
                  const el = document.scrollingElement || document.documentElement;
                  if (userScrolledUp && this === el) return;
                  desc.set!.call(this, val);
                },
                configurable: true,
              });
            }
          })()
        `, true).catch(() => {})
      })
    }
  }
  return view
}

export function syncBrowserBounds(win: BrowserWindow, bounds: { y: number; height: number }) {
  if (!bounds || !Number.isFinite(bounds.y) || !Number.isFinite(bounds.height)) return
  if (bounds.height <= 0 || bounds.y < 0) return

  const [, winHeight] = win.getContentSize()
  if (winHeight <= 0 || bounds.y >= winHeight) return

  const nextTop = Math.max(0, Math.min(winHeight - 1, Math.round(bounds.y)))
  const nextBottom = Math.max(0, Math.min(winHeight - nextTop, Math.round(winHeight - (bounds.y + bounds.height))))

  if (nextTop === topChrome && nextBottom === bottomHud) return
  topChrome = nextTop
  bottomHud = nextBottom
  resizeBrowser(win, browserVisible)
}

export function resizeBrowser(win: BrowserWindow, visible = browserVisible) {
  browserVisible = visible
  const [width, height] = win.getContentSize()
  const h = Math.max(0, height - topChrome - bottomHud)
  const shownBounds = { x: 0, y: topChrome, width, height: h }
  // Keep inactive views at full size (just shifted off-screen) instead of
  // collapsing to a 1x1-ish box — some pages (e.g. Gemini's rich-text editor)
  // don't mount/measure their UI correctly at near-zero size, which breaks
  // selectors for injection and the mic/send buttons while a tab is hidden.
  const hiddenBounds = { x: -width, y: topChrome, width, height: h }

  const activeSplitList = splitProviders.length >= 2 ? splitProviders : ['chatgpt', 'gemini']
  const showingSplit = splitMode && visible && Boolean(activeService && activeSplitList.includes(activeService))

  for (const [service, view] of browserViews) {
    const splitIdx = showingSplit ? activeSplitList.indexOf(service) : -1
    if (showingSplit && splitIdx !== -1) {
      const count = activeSplitList.length
      const colWidth = Math.floor(width / count)
      const x = splitIdx * colWidth
      const w = splitIdx === count - 1 ? width - x : colWidth
      view.setBounds({ x, y: topChrome, width: w, height: h })
      view.setAutoResize({ width: true, height: false, horizontal: false, vertical: false })
    } else {
      const isActive = visible && service === activeService && !showingSplit
      view.setBounds(isActive ? shownBounds : hiddenBounds)
      view.setAutoResize({ width: isActive, height: false, horizontal: false, vertical: false })
    }
  }
}

function prepareOffscreenAutomationView(win: BrowserWindow, service: ServiceId) {
  const view = ensureBrowserView(win, service)
  const [width, height] = win.getContentSize()
  const h = Math.max(0, height - topChrome - bottomHud)
  const automationWidth = Math.max(width, 960)
  const automationHeight = Math.max(h, 720)

  // Keep the user's visible tab untouched. Hidden tabs stay full-size but shifted
  // offscreen, which is enough for ChatGPT/Gemini/Claude composers to mount and
  // accept paste/click automation without visible tab hopping.
  if (!(browserVisible && activeService === service)) {
    view.setBounds({ x: -automationWidth, y: topChrome, width: automationWidth, height: automationHeight })
    view.setAutoResize({ width: false, height: false, horizontal: false, vertical: false })
  }

  return view
}

export async function scrollActiveBrowserByDelta(delta: number) {
  if (!activeService) return false
  const view = browserViews.get(activeService)
  if (!view) return false
  await view.webContents.executeJavaScript(`
    (() => {
      const delta = ${delta};

      function tryScroll(el) {
        const before = el.scrollTop;
        el.scrollBy({ top: delta, behavior: 'auto' });
        if (el.scrollTop === before) el.scrollTop = before + delta;
        return el.scrollTop !== before;
      }

      // Collect all elements that have scrollable overflow and real scrollable content
      const scrollables = [...document.querySelectorAll('*')].filter(el => {
        const oy = window.getComputedStyle(el).overflowY;
        return (oy === 'scroll' || oy === 'auto' || oy === 'overlay')
          && el.scrollHeight > el.clientHeight + 20;
      });

      if (scrollables.length) {
        // Sort tallest first; try each until one actually moves
        scrollables.sort((a, b) => b.scrollHeight - a.scrollHeight);
        for (const el of scrollables) {
          if (tryScroll(el)) return;
        }
      }

      // Last-resort: window-level scroll
      window.scrollBy({ top: delta, behavior: 'auto' });
    })()
  `, true)
  return true
}

export async function scrollActiveBrowser(direction: 'up' | 'down', amount = 400) {
  return scrollActiveBrowserByDelta(direction === 'down' ? amount : -amount)
}

export function setSplitMode(win: BrowserWindow, enabled: boolean, providers?: ServiceId[]) {
  splitMode = enabled
  if (providers && providers.length >= 2) {
    splitProviders = providers.slice(0, 3)
    store.set('splitProviders', splitProviders)
  } else if (enabled) {
    const saved = store.get('splitProviders')
    if (saved && saved.length >= 2) splitProviders = saved.slice(0, 3)
  }
  if (enabled) {
    for (const p of splitProviders) {
      ensureBrowserView(win, p)
    }
    if (!activeService || !splitProviders.includes(activeService)) {
      activeService = splitProviders[0]
    }
  }
  resizeBrowser(win, browserVisible)
}

export async function injectToBrowser(text: string) {
  if (!activeService) return false
  const view = browserViews.get(activeService)
  if (!view) return false
  return injectIntoViewVerified(view, text)
}

export async function injectToServices(win: BrowserWindow, text: string, services: ServiceId[]) {
  const results: Record<ServiceId, boolean> = {
    chatgpt: false,
    claude: false,
    gemini: false,
    perplexity: false,
    localhost: false,
  }

  for (const service of services) {
    const view = ensureBrowserView(win, service)
    try {
      if (view.webContents.isLoading()) await waitForLoad(view)
      results[service] = await injectIntoViewVerified(view, text)
    } catch {
      results[service] = false
    }
  }

  resizeBrowser(win, browserVisible)
  return results
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// Poll for a visible, enabled button matching any selector. Retries every 250ms for up to 3s.
function pollClick(selectors: string[], excludeNav = false): string {
  return `new Promise(resolve => {
    const sels = ${JSON.stringify(selectors)};
    const ok = (b) => {
      if (!b || b.disabled || b.getAttribute('disabled') !== null) return false;
      if (${excludeNav}) return !b.closest('nav,header,[role="navigation"],[role="toolbar"]');
      return true;
    };
    let n = 0;
    const tick = () => {
      for (const sel of sels) {
        const btn = [...document.querySelectorAll(sel)].find(ok);
        if (btn) { btn.click(); resolve(sel); return; }
      }
      if (++n < 12) setTimeout(tick, 250);
      else resolve(null);
    };
    tick();
  })`
}

// Per-service button selectors
const MIC_START: Record<string, string[]> = {
  chatgpt:    ['button[aria-label="Start dictation"]'],
  gemini:     ['button[aria-label="Use microphone"]', 'button[aria-label*="microphone" i]', 'button[aria-label*="voice" i]'],
  claude:     ['button[aria-label="Press and hold to record"]'],
  perplexity: ['button[aria-label="Dictation"]'],
}
const MIC_STOP: Record<string, string[]> = {
  chatgpt:    ['button[aria-label="Submit dictation"]', 'button[aria-label="Cancel dictation"]'],
  gemini:     ['button[aria-label*="stop" i]', 'button[aria-label*="listening" i]', 'button[aria-label*="microphone" i]'],
  claude:     ['button[aria-label="Press and hold to record"]'],
  perplexity: ['button[aria-label="Stop dictation"]', 'button[aria-label="Stop recording"]', 'button[aria-label="Dictation"]'],
}
const SEND: Record<string, string[]> = {
  chatgpt:    ['button[data-testid="send-button"]', 'button[aria-label="Send prompt"]', 'button[aria-label="Send message"]'],
  gemini:     ['button[aria-label="Send message"]', 'button[aria-label="Send"]', 'button[aria-label*="send" i]'],
  claude:     ['button[aria-label="Send message"]', 'button[aria-label="Send Message"]', 'button[aria-label*="send" i]', 'button[data-testid="send-button"]', 'button[type="submit"]'],
  perplexity: ['button[aria-label="Submit"]', 'button[aria-label="Send"]', 'button[aria-label="Send message"]', 'button[aria-label*="send" i]', 'button[data-testid="submit-button"]'],
}

const CLAUDE_MIC_SEL = 'button[aria-label="Press and hold to record"]'

const STOP: Record<string, string[]> = {
  chatgpt:    ['button[data-testid="stop-button"]', 'button[aria-label="Stop generating"]', 'button[aria-label="Stop streaming"]'],
  claude:     ['button[aria-label="Stop Response"]', 'button[aria-label="Stop"]'],
  gemini:     ['button[aria-label="Stop generating"]'],
  perplexity: ['button[aria-label="Stop"]', 'button[aria-label="Stop generating"]'],
}

export async function sendTextToServices(
  win: BrowserWindow,
  text: string,
  services: ServiceId[],
) {
  await Promise.all(services.map(async (service) => {
    const view = ensureBrowserView(win, service)
    try {
      if (view.webContents.isLoading()) await waitForLoad(view)
      await injectIntoViewVerified(view, text)
      await sleep(80)
      await execClick(view, SEND[service] ?? [], service === 'gemini')
      console.log(`[sendText] ${service} done`)
      logButtonsAfterSend(service, view)
    } catch (e) {
      console.warn(`[sendText] ${service} error:`, e)
    }
  }))
  resizeBrowser(win, browserVisible)
}

// Single-shot stop: check once, fire full pointer+mouse+click sequence if found, skip if not.
function tryStopScript(selectors: string[]): string {
  return `(() => {
    const sels = ${JSON.stringify(selectors)};
    for (const sel of sels) {
      const btn = [...document.querySelectorAll(sel)].find(
        b => !b.disabled && b.getAttribute('disabled') === null
      );
      if (btn) {
        const opts = { bubbles: true, cancelable: true, view: window };
        btn.dispatchEvent(new PointerEvent('pointerover',  { ...opts, pointerId: 1, isPrimary: true }));
        btn.dispatchEvent(new PointerEvent('pointerenter', { ...opts, pointerId: 1, isPrimary: true, bubbles: false }));
        btn.dispatchEvent(new MouseEvent('mouseover', opts));
        btn.dispatchEvent(new MouseEvent('mouseenter', { ...opts, bubbles: false }));
        btn.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 1, isPrimary: true, pressure: 1 }));
        btn.dispatchEvent(new MouseEvent('mousedown', opts));
        btn.dispatchEvent(new PointerEvent('pointerup',   { ...opts, pointerId: 1, isPrimary: true, pressure: 0 }));
        btn.dispatchEvent(new MouseEvent('mouseup', opts));
        btn.dispatchEvent(new MouseEvent('click', opts));
        return sel;
      }
    }
    return null;
  })()`
}

export async function stopServices(
  win: BrowserWindow,
  services: ServiceId[] = ['chatgpt', 'claude', 'gemini', 'perplexity'],
) {
  await Promise.all(services.map(async (service) => {
    const view = browserViews.get(service)
    if (!view) return
    try {
      const r = await view.webContents.executeJavaScript(tryStopScript(STOP[service] ?? []), true)
      console.log(`[stop] ${service} → ${r}`)
    } catch (e) {
      console.warn(`[stop] ${service} error:`, e)
    }
  }))
}

// Simulate a real click on a button via full pointer+mouse+click event sequence.
// executeJavaScript with userGesture=true grants user activation for Web Audio mic access.
function realClickScript(selector: string): string {
  return `(() => {
    const btn = document.querySelector(${JSON.stringify(selector)});
    if (!btn) return false;
    const opts = { bubbles: true, cancelable: true, view: window };
    btn.dispatchEvent(new PointerEvent('pointerover', { ...opts, pointerId: 1, isPrimary: true }));
    btn.dispatchEvent(new PointerEvent('pointerenter', { ...opts, pointerId: 1, isPrimary: true, bubbles: false }));
    btn.dispatchEvent(new MouseEvent('mouseover', opts));
    btn.dispatchEvent(new MouseEvent('mouseenter', { ...opts, bubbles: false }));
    btn.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 1, isPrimary: true, pressure: 1 }));
    btn.dispatchEvent(new MouseEvent('mousedown', opts));
    btn.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 1, isPrimary: true, pressure: 0 }));
    btn.dispatchEvent(new MouseEvent('mouseup', opts));
    btn.dispatchEvent(new MouseEvent('click', opts));
    return true;
  })()`
}

async function execClick(view: BrowserView, selectors: string[], excludeNav = false): Promise<string | null> {
  return view.webContents.executeJavaScript(pollClick(selectors, excludeNav), true)
}

// One-shot: find button immediately, fire full pointer+mouse+click sequence, no polling wait.
function oneShot(selectors: string[], excludeNav = false): string {
  return `(() => {
    const sels = ${JSON.stringify(selectors)};
    const ok = b => {
      if (!b || b.disabled || b.getAttribute('disabled') !== null) return false;
      if (${excludeNav}) return !b.closest('nav,header,[role="navigation"],[role="toolbar"]');
      return true;
    };
    for (const sel of sels) {
      const btn = [...document.querySelectorAll(sel)].find(ok);
      if (btn) {
        const opts = { bubbles: true, cancelable: true, view: window };
        btn.dispatchEvent(new PointerEvent('pointerover',  { ...opts, pointerId: 1, isPrimary: true }));
        btn.dispatchEvent(new PointerEvent('pointerenter', { ...opts, pointerId: 1, isPrimary: true, bubbles: false }));
        btn.dispatchEvent(new MouseEvent('mouseover', opts));
        btn.dispatchEvent(new MouseEvent('mouseenter', { ...opts, bubbles: false }));
        btn.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 1, isPrimary: true, pressure: 1 }));
        btn.dispatchEvent(new MouseEvent('mousedown', opts));
        btn.dispatchEvent(new PointerEvent('pointerup',   { ...opts, pointerId: 1, isPrimary: true, pressure: 0 }));
        btn.dispatchEvent(new MouseEvent('mouseup', opts));
        btn.dispatchEvent(new MouseEvent('click', opts));
        return sel;
      }
    }
    return null;
  })()`
}

async function execClickOnce(view: BrowserView, selectors: string[], excludeNav = false): Promise<string | null> {
  return view.webContents.executeJavaScript(oneShot(selectors, excludeNav), true)
}

// Logs all visible buttons 1s after calling — use right after send to identify stop button selectors.
function logButtonsAfterSend(service: ServiceId, view: BrowserView) {
  setTimeout(async () => {
    try {
      const buttons = await view.webContents.executeJavaScript(`
        JSON.stringify(
          [...document.querySelectorAll('button')].map(b => ({
            text:     b.innerText?.trim().slice(0, 40) || '',
            label:    b.getAttribute('aria-label') || '',
            testid:   b.getAttribute('data-testid') || '',
            type:     b.getAttribute('type') || '',
            disabled: b.disabled,
          })).filter(b => b.text || b.label)
        )
      `, true) as string
      const parsed: Array<{ text: string; label: string; testid: string; type: string; disabled: boolean }> = JSON.parse(buttons)
      console.log(`\n[stop-buttons] ${service} — buttons visible 1s after send:`)
      parsed.forEach(b => {
        const parts = [
          b.label    ? `aria-label="${b.label}"`   : '',
          b.testid   ? `data-testid="${b.testid}"` : '',
          b.text     ? `text="${b.text}"`          : '',
          b.disabled ? '(disabled)'                : '',
        ].filter(Boolean).join('  ')
        console.log(`  ${parts}`)
      })
    } catch (e) {
      console.warn(`[stop-buttons] ${service} error:`, e)
    }
  }, 1000)
}

export async function clickMicInBrowsers(
  win: BrowserWindow,
  services: ServiceId[] = ['chatgpt', 'gemini', 'claude'],
  starting = true,
) {
  const results: Partial<Record<ServiceId, boolean>> = {}
  // Single-tab calls are always on the visible active view — use one-shot everywhere, no sleeps.
  const singleTab = services.length === 1

  const handleService = async (service: ServiceId) => {
    const view = ensureBrowserView(win, service)
    try {
      if (view.webContents.isLoading()) await waitForLoad(view)

      const excludeNav = service === 'gemini'

      if (service === 'claude') {
        if (starting) {
          const ok = await view.webContents.executeJavaScript(realClickScript(CLAUDE_MIC_SEL), true) as boolean
          results.claude = ok
          console.log(`[mic] claude start → ${ok}`)
        } else {
          const stopOk = await view.webContents.executeJavaScript(realClickScript(CLAUDE_MIC_SEL), true) as boolean
          console.log(`[mic] claude stop → ${stopOk}`)
          if (!singleTab) await sleep(150)
          const sendR = singleTab
            ? await execClickOnce(view, SEND['claude'], false)
            : await execClick(view, SEND['claude'], false)
          console.log(`[mic] claude send → ${sendR}`)
          results.claude = stopOk
        }
        return
      }

      if (starting) {
        // Perplexity's dictation button loads lazily — keep polling; others are immediate.
        const r = service === 'perplexity'
          ? await execClick(view, MIC_START[service], excludeNav)
          : await execClickOnce(view, MIC_START[service], excludeNav)
        results[service] = r !== null
        console.log(`[mic] ${service} start → ${r}`)
      } else {
        const stopR = await execClickOnce(view, MIC_STOP[service], excludeNav)
        console.log(`[mic] ${service} stop → ${stopR}`)

        if (!singleTab) await sleep(100)
        const sendR = singleTab
          ? await execClickOnce(view, SEND[service], excludeNav)
          : await execClick(view, SEND[service], excludeNav)
        console.log(`[mic] ${service} send → ${sendR}`)
        results[service] = stopR !== null
      }
    } catch (e) {
      results[service] = false
      console.warn(`[mic] ${service} error:`, e)
    }
  }

  await Promise.all(services.map(handleService))

  resizeBrowser(win, browserVisible)
  return results
}

// Quick transcribe: on start, click the mic to begin dictation. On stop, stop
// dictation, optionally append text, then send — across all tabs.
export async function quickTranscribeInBrowsers(
  win: BrowserWindow,
  services: ServiceId[] = ['chatgpt', 'gemini', 'claude', 'perplexity'],
  starting = true,
  appendText = '',
  clickSend = true,
) {
  const results: Partial<Record<ServiceId, boolean>> = {}
  const texts: Partial<Record<ServiceId, string>> = {}

  const handleService = async (service: ServiceId) => {
    const view = ensureBrowserView(win, service)
    try {
      if (view.webContents.isLoading()) await waitForLoad(view)

      const excludeNav = service === 'gemini'

      if (starting) {
        if (service === 'claude') {
          const ok = await view.webContents.executeJavaScript(realClickScript(CLAUDE_MIC_SEL), true) as boolean
          results.claude = ok
          console.log(`[quick-transcribe] claude start → ${ok}`)
          return
        }
        const r = service === 'perplexity'
          ? await execClick(view, MIC_START[service], excludeNav)
          : await execClickOnce(view, MIC_START[service], excludeNav)
        results[service] = r !== null
        console.log(`[quick-transcribe] ${service} start → ${r}`)
        return
      }

      // Stopping: stop dictation, optionally append text, then send.
      const stopOk = service === 'claude'
        ? await view.webContents.executeJavaScript(realClickScript(CLAUDE_MIC_SEL), true) as boolean
        : await execClickOnce(view, MIC_STOP[service], excludeNav)
      console.log(`[quick-transcribe] ${service} stop → ${stopOk}`)

      await sleep(service === 'claude' ? 200 : 500)

      // Capture the dictated text before it's appended to / sent away —
      // used to also forward the same dictation to the Codex terminal.
      texts[service] = await readClaudeComposer(view)

      if (appendText) {
        await injectIntoViewVerified(view, appendText)
        await sleep(80)
      }

      if (clickSend) {
        const sendR = await execClick(view, SEND[service] ?? [], excludeNav)
        console.log(`[quick-transcribe] ${service} send → ${sendR}`)
      }
      results[service] = Boolean(stopOk)
    } catch (e) {
      results[service] = false
      console.warn(`[quick-transcribe] ${service} error:`, e)
    }
  }

  await Promise.all(services.map(handleService))

  resizeBrowser(win, browserVisible)
  return { results, texts }
}

export async function transcribeWithClaudeForCodex(win: BrowserWindow, starting: boolean) {
  const view = ensureBrowserView(win, 'claude')
  if (view.webContents.isLoading()) await waitForLoad(view)

  try {
    if (starting) {
      await clearClaudeComposer(view)
      const ok = await view.webContents.executeJavaScript(realClickScript(CLAUDE_MIC_SEL), true) as boolean
      console.log(`[codex-transcribe] claude start → ${ok}`)
      return { ok, text: '' }
    }

    const stopOk = await view.webContents.executeJavaScript(realClickScript(CLAUDE_MIC_SEL), true) as boolean
    console.log(`[codex-transcribe] claude stop → ${stopOk}`)
    await sleep(700)
    const text = await readClaudeComposer(view)
    await clearClaudeComposer(view)
    return { ok: stopOk, text }
  } catch (error) {
    console.warn('[codex-transcribe] error:', error)
    return { ok: false, text: '', error: error instanceof Error ? error.message : String(error) }
  } finally {
    resizeBrowser(win, browserVisible)
  }
}

async function readClaudeComposer(view: BrowserView) {
  const text = await view.webContents.executeJavaScript(`
    (() => {
      const el = document.querySelector([
        '#prompt-textarea',
        'textarea#prompt-textarea',
        '[data-testid="chat-input"]',
        'div[contenteditable="true"][data-placeholder]',
        '[role="textbox"]',
        'textarea',
        'div[contenteditable="true"]',
      ].join(', '));
      if (!el) return '';
      return ((el.innerText || el.textContent || el.value || '') + '').trim();
    })()
  `, true)
  return typeof text === 'string' ? text.trim() : ''
}

async function clearClaudeComposer(view: BrowserView) {
  await view.webContents.executeJavaScript(`
    (() => {
      const el = document.querySelector([
        '#prompt-textarea',
        'textarea#prompt-textarea',
        '[data-testid="chat-input"]',
        'div[contenteditable="true"][data-placeholder]',
        '[role="textbox"]',
        'textarea',
        'div[contenteditable="true"]',
      ].join(', '));
      if (!el) return false;
      el.focus();
      if ('value' in el) {
        el.value = '';
      } else {
        el.textContent = '';
      }
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward', data: null }));
      return true;
    })()
  `, true).catch(() => false)
}

const CLICK_REMOVE_ATTACHMENT_BUTTONS = `
  (() => {
    const root =
      document.querySelector('form') ||
      document.querySelector('[data-testid="composer"], [data-testid="chat-input"]')?.closest('form') ||
      document.body;

    const removeSelectors = [
      'button[aria-label*="remove" i]',
      'button[aria-label*="delete" i]',
      'button[aria-label*="discard" i]',
      'button[aria-label*="close" i]',
      'button[aria-label*="dismiss" i]',
      'button[data-testid*="remove" i]',
      'button[data-testid*="delete" i]',
    ];

    const buttons = removeSelectors
      .flatMap(sel => [...root.querySelectorAll(sel)])
      .filter(btn => !btn.disabled && btn.getAttribute('disabled') === null);
    for (const btn of buttons) btn.click();
    return buttons.length;
  })()
`

// Click the remove button for one attachment preview.
// Primary strategy: walk up from the blob image itself to find the closest button
// (Claude's × button has no aria-label so generic selectors miss it entirely).
// Fallback: aria-label / data-testid selectors across the form.
const CLICK_ONE_REMOVE_ATTACHMENT_BUTTON = `
  (() => {
    // Strategy 1 — find button adjacent to the most-recently added blob/data image.
    // Scope to the composer <form> so we don't walk into chat history.
    const root = document.querySelector('form') || document.body;
    const imgs = [...root.querySelectorAll('img[src^="blob:"], img[src^="data:"]')]
      .filter(img => !img.closest('[data-testid="conversation-turn"], [data-message-author-role]'));
    if (imgs.length > 0) {
      const img = imgs[imgs.length - 1];
      let el = img.parentElement;
      for (let d = 0; d < 5 && el; d++, el = el.parentElement) {
        const btn = [...el.querySelectorAll('button')].find(b => !b.disabled);
        if (btn) { btn.click(); return true; }
      }
    }
    // Strategy 2 — labelled remove buttons anywhere in the composer form.
    const sels = [
      'button[aria-label*="remove" i]', 'button[aria-label*="delete" i]',
      'button[aria-label*="discard" i]', 'button[aria-label*="close" i]',
      'button[aria-label*="dismiss" i]', 'button[data-testid*="remove" i]',
    ];
    const btn = sels.flatMap(s => [...root.querySelectorAll(s)])
      .find(b => !b.disabled && b.getAttribute('disabled') === null);
    if (btn) { btn.click(); return true; }
    return false;
  })()
`

async function clearComposerAndAttachments(view: BrowserView) {
  // Repeatedly click remove/delete/discard/close buttons and verify the attached
  // image preview count actually reaches 0. A single pass can miss attachments
  // whose remove control only appears after a re-render — if any residual image
  // from a previous send survives, it combines with the next screenshot and the
  // outgoing message ends up with duplicate images.
  for (let pass = 0; pass < 6; pass++) {
    const remaining = await view.webContents.executeJavaScript(COUNT_BLOB_IMAGES, true).catch(() => 0) as number
    if (remaining === 0) break
    const clicked = await view.webContents.executeJavaScript(CLICK_REMOVE_ATTACHMENT_BUTTONS, true).catch(() => 0) as number
    await sleep(120)
    if (clicked === 0) break
  }

  await view.webContents.executeJavaScript(`
    (() => {
      const el = document.querySelector([
        '#prompt-textarea',
        'textarea#prompt-textarea',
        '[data-testid="chat-input"]',
        'div[contenteditable="true"][data-placeholder]',
        '[role="textbox"]',
        'textarea',
        'div[contenteditable="true"]',
      ].join(', '));
      if (!el) return true;
      el.focus();
      if ('value' in el) {
        const proto = Object.getPrototypeOf(el);
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set ||
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        if (setter) setter.call(el, '');
        else el.value = '';
      } else {
        document.execCommand('selectAll', false);
        document.execCommand('delete', false);
        el.innerHTML = '';
        el.textContent = '';
      }
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward', data: null }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()
  `, true).catch(() => false)
  await sleep(120)
}

// Focus the text input area in a BrowserView
const FOCUS_INPUT: Record<string, string> = {
  chatgpt: `(() => {
    const el = document.querySelector('#prompt-textarea, [data-testid="chat-input"], div[contenteditable="true"][data-placeholder], textarea#prompt-textarea');
    if (el) { el.focus(); el.click(); return true; }
    // fallback
    const fb = document.querySelector('[contenteditable="true"], textarea');
    if (fb) { fb.focus(); return 'fallback'; }
    return false;
  })()`,
  gemini: `(() => {
    const el = document.querySelector('rich-textarea .ql-editor, rich-textarea [contenteditable="true"], div[contenteditable="true"]');
    if (el) { el.focus(); el.click(); return true; }
    return false;
  })()`,
  default: `(() => {
    const el = document.querySelector([
      '#prompt-textarea',
      'textarea#prompt-textarea',
      '[data-testid="chat-input"]',
      'div[contenteditable="true"][data-placeholder]',
      '[role="textbox"]',
      'textarea',
      '[contenteditable="true"]',
    ].join(', '));
    if (el) { el.focus(); return true; }
    return false;
  })()`,
}

// Pasted screenshots render as a preview via a blob:/data: image — count these to
// verify a paste actually landed before moving on or clicking Send.
// Scoped to the composer <form> (not the whole page) so we don't count chat-history
// images. ChatGPT/Claude/Gemini all place the entire page inside <main>, so an
// exclusion filter on <main> would always return 0 and break paste detection.
const COUNT_BLOB_IMAGES = `
  (() => {
    const root = document.querySelector('form') || document.body;
    const imgs = [...root.querySelectorAll('img[src^="blob:"], img[src^="data:"]')];
    return imgs.filter(img => !img.closest('[data-testid="conversation-turn"], [data-message-author-role]')).length;
  })()
`

// Perplexity's textarea ignores webContents.paste() for images.
// Build a real File object inside the page and fire a ClipboardEvent so
// Perplexity's own paste handler picks it up exactly like a user paste.
async function attachImageViaDataTransfer(view: BrowserView, b64: string): Promise<boolean> {
  const script = `
    (async () => {
      try {
        const b64 = ${JSON.stringify(b64)};
        const res  = await fetch('data:image/png;base64,' + b64);
        const blob = await res.blob();
        const file = new File([blob], 'screenshot.png', { type: 'image/png' });
        const dt   = new DataTransfer();
        dt.items.add(file);
        const el = document.querySelector([
          '#prompt-textarea',
          'textarea#prompt-textarea',
          'rich-textarea .ql-editor',
          'rich-textarea [contenteditable="true"]',
          '[data-testid="chat-input"]',
          'div[contenteditable="true"][data-placeholder]',
          '[role="textbox"]',
          'textarea',
          '[contenteditable="true"]',
        ].join(', '));
        if (!el) return false;
        el.focus();
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        // Also fire on document — some apps listen at the top level.
        document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        return true;
      } catch { return false; }
    })()
  `
  return Boolean(await view.webContents.executeJavaScript(script, true).catch(() => false))
}

export async function attachScreenshotsToServices(
  win: BrowserWindow,
  filePaths: string[],
  services: ServiceId[] = ['chatgpt', 'gemini', 'claude', 'perplexity'],
  send = true,
) {
  const images = filePaths.map(p => {
    try { return fs.readFileSync(p).toString('base64') } catch { return null }
  }).filter(Boolean) as string[]

  if (images.length === 0) { console.warn('[attach] no valid image files'); return }

  // Ensure every view is sized and ready before we touch it.
  for (const service of services) ensureBrowserView(win, service)
  resizeBrowser(win, browserVisible)

  for (const service of services) {
    const view = prepareOffscreenAutomationView(win, service)
    try {
      if (view.webContents.isLoading()) await waitForLoad(view)
      const focusScript = FOCUS_INPUT[service] ?? FOCUS_INPUT.default

      for (const b64 of images) {
        const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'))
        const before = await view.webContents.executeJavaScript(COUNT_BLOB_IMAGES, true).catch(() => 0) as number

        if (service === 'perplexity') {
          // Perplexity ignores webContents.paste() for images — dispatch a real
          // ClipboardEvent with a File in the DataTransfer instead.
          await attachImageViaDataTransfer(view, b64)
          await sleep(800)
        } else {
          // Focus the BrowserView and the composer, then use native paste first.
          // ChatGPT/Gemini often need the DOM composer focused; if native paste
          // still fails, fall back to a synthetic image paste event below.
          clipboard.writeImage(img)
          view.webContents.focus()
          await view.webContents.executeJavaScript(focusScript, true).catch(() => false)
          view.webContents.paste()

          // Wait up to ~1 s for the preview blob to appear.
          let after = before
          for (let i = 0; i < 12; i++) {
            await sleep(80)
            after = await view.webContents.executeJavaScript(COUNT_BLOB_IMAGES, true).catch(() => before) as number
            if (after > before) break
          }

          if (after <= before) {
            // One retry.
            clipboard.writeImage(img)
            view.webContents.focus()
            await view.webContents.executeJavaScript(focusScript, true).catch(() => false)
            view.webContents.paste()
            await sleep(600)
            after = await view.webContents.executeJavaScript(COUNT_BLOB_IMAGES, true).catch(() => before) as number
          }

          if (after <= before) {
            await attachImageViaDataTransfer(view, b64)
            await sleep(800)
            after = await view.webContents.executeJavaScript(COUNT_BLOB_IMAGES, true).catch(() => before) as number
            if (after <= before) console.warn(`[attach] ${service} screenshot may not have attached`)
          }

          // Trim duplicates (Claude pastes twice — once per clipboard format).
          let extra = after - before - 1
          while (extra > 0) {
            const removed = await view.webContents.executeJavaScript(CLICK_ONE_REMOVE_ATTACHMENT_BUTTON, true).catch(() => false) as boolean
            if (!removed) break
            await sleep(150)
            extra--
          }
        }
      }

      if (send) {
        // Never use excludeNav for the send button — on Gemini the send button
        // sits inside a [role="toolbar"] which excludeNav would incorrectly filter out.
        const sendR = await execClick(view, SEND[service] ?? [], false)
        console.log(`[attach] ${service} send → ${sendR}`)
      }

    } catch (e) { console.warn(`[attach] ${service} error:`, e) }
  }
}

// Inject text into the composer of every targeted tab without clicking Send.
// Used by "Attach Transcript" — lets the user review and edit before sending.
export async function injectTextToAllTabs(
  win: BrowserWindow,
  text: string,
  services: ServiceId[] = ['chatgpt', 'gemini', 'claude', 'perplexity'],
) {
  for (const service of services) ensureBrowserView(win, service)
  resizeBrowser(win, browserVisible)

  const entries = await Promise.all(services.map(async (service) => {
    const view = prepareOffscreenAutomationView(win, service)
    try {
      if (view.webContents.isLoading()) await waitForLoad(view)

      view.webContents.focus()
      const focusScript = FOCUS_INPUT[service] ?? FOCUS_INPUT.default
      for (let i = 0; i < 12; i++) {
        const ok = await view.webContents.executeJavaScript(focusScript, true).catch(() => false)
        if (ok) break
        await sleep(80)
      }

      await clearComposerAndAttachments(view)
      await view.webContents.executeJavaScript(focusScript, true).catch(() => false)
      const ok = await replaceComposerText(view, text)
      console.log(`[attach-transcript] ${service} → ${ok}`)
      return [service, ok] as const
    } catch (e) {
      console.warn(`[attach-transcript] ${service} error:`, e)
      return [service, false] as const
    }
  }))

  return Object.fromEntries(entries) as Partial<Record<ServiceId, boolean>>
}

export async function sendPromptWithScreenshotsToServices(
  win: BrowserWindow,
  text: string,
  filePaths: string[],
  services: ServiceId[] = ['chatgpt', 'gemini', 'claude', 'perplexity'],
) {
  const images = filePaths.map(p => {
    try { return fs.readFileSync(p).toString('base64') } catch { return null }
  }).filter(Boolean) as string[]

  if (images.length === 0) {
    console.warn('[prompt-shot] no valid image files')
    return {}
  }

  const prevActive = activeService
  const results: Partial<Record<ServiceId, { injected: boolean; attached: boolean; sent: boolean }>> = {}

  for (const service of services) ensureBrowserView(win, service)
  resizeBrowser(win, browserVisible)

  for (const service of services) {
    const view = prepareOffscreenAutomationView(win, service)
    results[service] = { injected: false, attached: false, sent: false }

    try {
      if (view.webContents.isLoading()) await waitForLoad(view)

      view.webContents.focus()
      const focusScript = FOCUS_INPUT[service] ?? FOCUS_INPUT.default
      for (let i = 0; i < 12; i++) {
        const ok = await view.webContents.executeJavaScript(focusScript, true).catch(() => false)
        if (ok) break
        await sleep(80)
      }

      await clearComposerAndAttachments(view)
      await view.webContents.executeJavaScript(focusScript, true).catch(() => false)
      results[service]!.injected = await replaceComposerText(view, text)

      let attached = true
      for (const b64 of images) {
        const before = await view.webContents.executeJavaScript(COUNT_BLOB_IMAGES, true).catch(() => 0) as number
        const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'))
        clipboard.writeImage(img)

        // Re-check the live count at the top of each attempt: a prior paste may have
        // landed just after our polling window closed, and re-pasting on top of that
        // would attach the same screenshot twice.
        let thisImageAttached = false
        for (let attempt = 0; attempt < 3 && !thisImageAttached; attempt++) {
          const baseline = await view.webContents.executeJavaScript(COUNT_BLOB_IMAGES, true).catch(() => before) as number
          if (baseline > before) { thisImageAttached = true; break }

          // Re-write clipboard right before each paste attempt to prevent clipboard races.
          // Do NOT focus a specific DOM element — image paste must bubble to the
          // form-level handler; targeting a textarea would intercept it incorrectly.
          clipboard.writeImage(img)
          view.webContents.focus()
          view.webContents.paste()

          for (let i = 0; i < 12; i++) {
            await sleep(80)
            const after = await view.webContents.executeJavaScript(COUNT_BLOB_IMAGES, true).catch(() => baseline) as number
            if (after > baseline) {
              thisImageAttached = true
              // Claude/Gemini sometimes attach one pasted screenshot as two previews
              // (one per clipboard format) from a single paste(). Trim back to one.
              let extra = after - baseline - 1
              while (extra > 0) {
                const removed = await view.webContents.executeJavaScript(CLICK_ONE_REMOVE_ATTACHMENT_BUTTON, true).catch(() => false) as boolean
                if (!removed) break
                await sleep(120)
                extra--
              }
              break
            }
          }
          if (!thisImageAttached) {
            await view.webContents.executeJavaScript(focusScript, true).catch(() => false)
            await sleep(100)
          }
        }

        attached = attached && thisImageAttached
        if (!thisImageAttached) console.warn(`[prompt-shot] ${service} screenshot may not have attached`)
      }

      results[service]!.attached = attached
      await sleep(180)
      const sendR = await execClick(view, SEND[service] ?? [], service === 'gemini')
      results[service]!.sent = sendR !== null
      console.log(`[prompt-shot] ${service} send → ${sendR}`)
      if (sendR === null) {
        const btns = await view.webContents.executeJavaScript(`
          JSON.stringify([...document.querySelectorAll('button')].slice(0,30).map(b=>({
            text:b.innerText?.trim().slice(0,30),label:b.getAttribute('aria-label'),
            type:b.getAttribute('type'),testid:b.getAttribute('data-testid'),disabled:b.disabled
          })))`, true)
        console.warn(`[prompt-shot] ${service} send failed — buttons:`, btns)
      }
    } catch (e) {
      console.warn(`[prompt-shot] ${service} error:`, e)
    }
  }

  activeService = prevActive
  resizeBrowser(win, browserVisible)
  return results
}

// Re-focus the DOM composer element after Electron-level webContents.focus().
// Required so paste() / ClipboardEvent lands inside the right element.
const REFOCUS_COMPOSER = `
  (() => {
    const el = document.querySelector([
      '#prompt-textarea',
      'textarea#prompt-textarea',
      '[data-testid="chat-input"]',
      'div[contenteditable="true"][data-placeholder]',
      '[role="textbox"]',
      'textarea',
      '[contenteditable="true"]',
    ].join(', '));
    if (el) { el.focus(); el.click(); return true; }
    return false;
  })()
`

// Dispatch a synthetic ClipboardEvent with a DataTransfer payload.
// React-based composers (ChatGPT, Claude) intercept the paste event in JS and
// read from event.clipboardData — this works even when Electron's native paste()
// doesn't trigger a React synthetic event due to focus timing.
async function dispatchPasteEvent(view: BrowserView, text: string): Promise<boolean> {
  const script = `
    (() => {
      const text = ${JSON.stringify(text)};
      const el = document.querySelector([
        '#prompt-textarea',
        'textarea#prompt-textarea',
        '[data-testid="chat-input"]',
        'div[contenteditable="true"][data-placeholder]',
        '[role="textbox"]',
        'textarea',
        '[contenteditable="true"]',
      ].join(', '));
      if (!el) return false;
      el.focus();
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      const ev = new ClipboardEvent('paste', {
        bubbles: true, cancelable: true, clipboardData: dt,
      });
      el.dispatchEvent(ev);
      // Some composers (ChatGPT contenteditable) need an input event fired
      // after the paste to commit the React state.
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: text }));
      return true;
    })()
  `
  return Boolean(await view.webContents.executeJavaScript(script, true).catch(() => false))
}

async function replaceComposerText(view: BrowserView, text: string) {
  clipboard.writeText(text)
  await forceClearComposer(view)

  // Strategy 1: native paste via clipboard.
  // Critical ordering: webContents.focus() sets the Electron-level focus, then
  // we immediately re-focus the DOM element inside the page so the paste lands
  // in the right place. Without the DOM re-focus, ChatGPT's contenteditable
  // loses focus after forceClearComposer returns and the paste goes nowhere.
  // selectAll after re-focus ensures paste replaces any residual content that
  // forceClearComposer failed to remove (e.g. Lexical re-renders after innerHTML='').
  view.webContents.focus()
  await view.webContents.executeJavaScript(REFOCUS_COMPOSER, true).catch(() => {})
  await view.webContents.executeJavaScript(`document.execCommand('selectAll', false)`, true).catch(() => {})
  view.webContents.paste()
  await sleep(350)
  if (await viewHasFreshPrompt(view, text)) return true

  // Strategy 2: dispatch a synthetic ClipboardEvent with a DataTransfer payload.
  // This works for React/contenteditable composers (e.g. ChatGPT) that intercept
  // paste events in JS but don't respond to Electron's native paste() when focus
  // state is ambiguous.
  await forceClearComposer(view)
  if (await dispatchPasteEvent(view, text)) {
    await sleep(200)
    if (await viewHasFreshPrompt(view, text)) return true
  }

  // Strategy 3: direct DOM value / execCommand insertion.
  await forceClearComposer(view)
  if (await setComposerText(view, text)) {
    await sleep(120)
    if (await viewHasFreshPrompt(view, text)) return true
  }

  // Strategy 4: execCommand insertText (last resort).
  await forceClearComposer(view)
  if (!await injectIntoView(view, text)) return false
  return viewHasFreshPrompt(view, text)
}

async function forceClearComposer(view: BrowserView) {
  return Boolean(await view.webContents.executeJavaScript(`
    (() => {
      const el = document.querySelector([
        '#prompt-textarea',
        'textarea#prompt-textarea',
        '[data-testid="chat-input"]',
        'div[contenteditable="true"][data-placeholder]',
        '[role="textbox"]',
        'textarea',
        '[contenteditable="true"]',
      ].join(', '));
      if (!el) return false;

      el.focus();
      document.execCommand('selectAll', false);
      document.execCommand('delete', false);
      if ('value' in el) {
        const proto = Object.getPrototypeOf(el);
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set ||
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        if (setter) setter.call(el, '');
        else el.value = '';
      } else {
        el.innerHTML = '';
        el.textContent = '';
      }
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward', data: null }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()
  `, true).catch(() => false))
}

async function setComposerText(view: BrowserView, text: string) {
  const script = `
    (() => {
      const text = ${JSON.stringify(text)};
      const el = document.querySelector([
        '#prompt-textarea',
        'textarea#prompt-textarea',
        '[data-testid="chat-input"]',
        'div[contenteditable="true"][data-placeholder]',
        '[role="textbox"]',
        'textarea',
        '[contenteditable="true"]',
      ].join(', '));
      if (!el) return false;

      el.focus();
      if ('value' in el) {
        const proto = Object.getPrototypeOf(el);
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set ||
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        if (setter) setter.call(el, text);
        else el.value = text;
      } else {
        document.execCommand('selectAll', false);
        document.execCommand('delete', false);
        el.innerHTML = '';
        el.textContent = '';
        const inserted = document.execCommand('insertText', false, text);
        const contentAfterInsert = (el.innerText || el.textContent || '');
        if (!inserted || !contentAfterInsert.includes(text.trim().slice(0, 16))) {
          el.innerHTML = '';
          el.textContent = text;
        }
      }

      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      const content = ('value' in el ? el.value : (el.innerText || el.textContent)) || '';
      const probe = text.trim().split('\n').map(l => l.trim()).find(l => l.length > 0) || '';
      return Boolean(probe && content.includes(probe));
    })()
  `
  return Boolean(await view.webContents.executeJavaScript(script, true).catch(() => false))
}

async function injectIntoView(view: BrowserView, text: string) {
  const script = `
    (() => {
      const text = ${JSON.stringify(text)};
      const el = document.querySelector([
        '#prompt-textarea',
        'textarea#prompt-textarea',
        '[data-testid="chat-input"]',
        'div[contenteditable="true"][data-placeholder]',
        '[role="textbox"]',
        'textarea',
        '[contenteditable="true"]',
      ].join(', '));
      if (!el) return false;
      el.focus();
      document.execCommand('insertText', false, text);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      const content = ('value' in el ? el.value : (el.innerText || el.textContent)) || '';
      return content.includes(text.trim().slice(0, 16));
    })()
  `
  return Boolean(await view.webContents.executeJavaScript(script, true))
}

// Check whether the composer already contains this text, without inserting anything.
async function viewHasText(view: BrowserView, text: string): Promise<boolean> {
  const script = `
    (() => {
      const text = ${JSON.stringify(text)};
      const el = document.querySelector([
        '#prompt-textarea',
        'textarea#prompt-textarea',
        '[data-testid="chat-input"]',
        'div[contenteditable="true"][data-placeholder]',
        '[role="textbox"]',
        'textarea',
        '[contenteditable="true"]',
      ].join(', '));
      if (!el) return false;
      const content = ('value' in el ? el.value : (el.innerText || el.textContent)) || '';
      const probe = text.trim().split('\\n').map(l => l.trim()).find(l => l.length > 0) || '';
      return Boolean(probe && content.includes(probe));
    })()
  `
  return Boolean(await view.webContents.executeJavaScript(script, true).catch(() => false))
}

async function viewHasFreshPrompt(view: BrowserView, text: string): Promise<boolean> {
  const script = `
    (() => {
      const text = ${JSON.stringify(text)};
      const el = document.querySelector([
        '#prompt-textarea',
        'textarea#prompt-textarea',
        '[data-testid="chat-input"]',
        'div[contenteditable="true"][data-placeholder]',
        '[role="textbox"]',
        'textarea',
        '[contenteditable="true"]',
      ].join(', '));
      if (!el) return false;
      const content = ('value' in el ? el.value : (el.innerText || el.textContent)) || '';
      // Use the first non-empty line as the probe — avoids false negatives caused by
      // Lexical/Slate editors converting a single newline into a double newline when
      // wrapping paragraphs in <p> elements (probe with \\n won't match \\n\\n).
      const probe = text.trim().split('\\n').map(l => l.trim()).find(l => l.length > 0) || '';
      return Boolean(probe && content.includes(probe));
    })()
  `
  return Boolean(await view.webContents.executeJavaScript(script, true).catch(() => false))
}

// Insert text, verifying it actually landed (dictation finalization can briefly
// re-render the composer and wipe a too-early insertion). Retries a couple times.
//
// Important: a "failed" verification right after insertText doesn't always mean the
// insert didn't happen — some composers (e.g. ChatGPT's) re-render shortly after the
// input event and the in-place check can race that. So before retrying (and risking a
// duplicate insert), re-check after a short wait; if the text is now present, stop.
async function injectIntoViewVerified(view: BrowserView, text: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const ok = await injectIntoView(view, text)
    if (ok) return true
    await sleep(350)
    if (await viewHasText(view, text)) return true
  }
  return false
}

function waitForLoad(view: BrowserView) {
  return new Promise<void>((resolve) => {
    const timeout = setTimeout(resolve, 8000)
    view.webContents.once('did-finish-load', () => {
      clearTimeout(timeout)
      resolve()
    })
  })
}
