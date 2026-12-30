import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, screen } from 'electron'
import { store } from './store.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export function createLauncherWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1080,
    height: 680,
    minWidth: 900,
    minHeight: 580,
    center: true,
    show: true,
    title: 'Wisp Suite',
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

  return win
}

export function applyWindowOpacity(win: BrowserWindow, rawOpacity: number): number {
  const opacity = Math.min(1, Math.max(0.1, Number.isFinite(rawOpacity) ? rawOpacity : 1))
  win.setOpacity(opacity)
  if (typeof win.setVibrancy === 'function') {
    win.setVibrancy(opacity >= 0.99 ? null : 'under-window')
  }
  return opacity
}

export function createFloatingWindow(): BrowserWindow {
  const { width } = screen.getPrimaryDisplay().workAreaSize

  const win = new BrowserWindow({
    width: 440,
    height: 680,
    x: Math.max(20, width - 460),
    y: 80,
    title: 'Wisp OmniGlass',
    frame: false,
    transparent: true,
    hasShadow: false,
    roundedCorners: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    movable: true,
    vibrancy: 'under-window',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webviewTag: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  win.setMinimumSize(420, 560)
  win.setContentProtection(true)
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.setAlwaysOnTop(true, 'screen-saver')
  applyWindowOpacity(win, store.get('opacity'))

  return win
}
