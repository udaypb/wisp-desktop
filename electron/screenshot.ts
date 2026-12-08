import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, desktopCapturer, screen } from 'electron'

export type Screenshot = {
  id: string
  dataUrl: string
  filePath: string
  takenAt: number
}

export type ScreenshotPreview = Pick<Screenshot, 'id' | 'dataUrl' | 'takenAt'>

export async function captureScreen(win: BrowserWindow): Promise<Screenshot> {
  const prevOpacity = win.getOpacity()
  win.setOpacity(0)      // instantly invisible — avoids the macOS hide animation
  await sleep(80)        // one frame for compositing to settle

  // Capture the display the window is actually on, not necessarily primary
  const winBounds = win.getBounds()
  const display = screen.getDisplayNearestPoint({ x: winBounds.x + winBounds.width / 2, y: winBounds.y + winBounds.height / 2 })

  // Fetch all screen sources at full resolution
  const allDisplays = screen.getAllDisplays()
  const maxW = Math.max(...allDisplays.map(d => d.bounds.width * d.scaleFactor))
  const maxH = Math.max(...allDisplays.map(d => d.bounds.height * d.scaleFactor))
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: maxW, height: maxH },
  })

  win.setOpacity(prevOpacity)   // restore whatever opacity the user had set
  win.setAlwaysOnTop(true, 'screen-saver')

  // Match source to the correct display.
  // Electron source IDs are like "screen:0:0", "screen:1:0" — the middle number
  // corresponds to display index order, same order as screen.getAllDisplays().
  const displayIndex = allDisplays.findIndex(d => d.id === display.id)
  const source =
    sources.find(s => s.id === `screen:${display.id}:0`) ??   // exact id match
    sources[displayIndex] ??                                    // index match
    sources[0]                                                  // fallback

  if (!source?.thumbnail || source.thumbnail.isEmpty()) {
    throw new Error('No screen thumbnail returned. Check macOS Screen Recording permission.')
  }

  const id = `shot_${Date.now()}`
  const filePath = path.join(app.getPath('temp'), `${id}.png`)
  fs.writeFileSync(filePath, source.thumbnail.toPNG())

  return {
    id,
    dataUrl: source.thumbnail.toDataURL(),
    filePath,
    takenAt: Date.now(),
  }
}

export function previewQueue(shots: Screenshot[]): ScreenshotPreview[] {
  return shots.map(({ id, dataUrl, takenAt }) => ({ id, dataUrl, takenAt }))
}

export async function analyzeScreenshots(
  shots: Screenshot[],
  apiKey: string,
  model: 'gpt-4o' | 'gpt-4o-mini',
  customPrompt?: string,
): Promise<{ analysis: string; error?: string }> {
  const prompt =
    customPrompt?.trim() ||
    [
      'Analyze the screenshot(s) provided.',
      'If there is a coding problem, give a concise problem summary, an optimal solution, complexity, and key implementation steps.',
      'If it is not a coding problem, describe what matters and provide direct assistance.',
    ].join(' ')

  const content = [
    ...shots.map((shot) => ({
      type: 'image_url' as const,
      image_url: { url: shot.dataUrl, detail: 'high' as const },
    })),
    { type: 'text' as const, text: prompt },
  ]

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: 2000,
      messages: [{ role: 'user', content }],
    }),
  })

  const data = (await res.json()) as {
    error?: { message?: string }
    choices?: Array<{ message?: { content?: string } }>
  }

  if (!res.ok || data.error) {
    return { analysis: '', error: data.error?.message || `OpenAI request failed with ${res.status}` }
  }

  return { analysis: data.choices?.[0]?.message?.content || '' }
}

export function deleteShotFile(shot: Screenshot) {
  fs.unlink(shot.filePath, () => undefined)
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
