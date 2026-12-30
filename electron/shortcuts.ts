import { globalShortcut, BrowserWindow } from 'electron'
import { store } from './store.js'
import { applyWindowOpacity } from './windowManager.js'

let clickThrough = false

export function registerShortcuts(win: BrowserWindow) {
  safeRegister('Option+Command+S', () => {
    win.isVisible() ? win.hide() : win.show()
  })

  safeRegister('Option+Command+C', () => {
    clickThrough = !clickThrough
    win.setIgnoreMouseEvents(clickThrough, { forward: true })
    win.webContents.send('click-through-changed', clickThrough)
  })

  safeRegister('Option+Command+H', () => {
    win.webContents.send('trigger-take-screenshot')
  })

  safeRegister('Option+Command+J', () => {
    win.webContents.send('trigger-take-screenshot-current')
  })

  safeRegister('Option+Command+M', () => {
    win.webContents.send('toggle-mic')
  })

  safeRegister('Option+Command+R', () => {
    win.webContents.send('reset-wisp-state')
  })

  safeRegister('Option+Command+,', () => {
    win.webContents.send('open-settings')
  })

  safeRegister('Option+Command+]', () => {
    const opacity = applyWindowOpacity(win, win.getOpacity() + 0.1)
    store.set('opacity', opacity)
    win.webContents.send('opacity-changed', opacity)
  })

  safeRegister('Option+Command+[', () => {
    const opacity = applyWindowOpacity(win, win.getOpacity() - 0.1)
    store.set('opacity', opacity)
    win.webContents.send('opacity-changed', opacity)
  })
}

function safeRegister(accelerator: string, callback: () => void) {
  try {
    const ok = globalShortcut.register(accelerator, callback)
    if (!ok) console.warn(`Shortcut not registered: ${accelerator}`)
  } catch (error) {
    console.warn(`Shortcut rejected: ${accelerator}`, error)
  }
}
