import { useEffect, useState } from 'react'
import type { ScreenshotPreview } from '../types'

export function useScreenshot() {
  const [queue, setQueue] = useState<ScreenshotPreview[]>([])
  const [analysis, setAnalysis] = useState('')
  const [error, setError] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)

  useEffect(() => {
    const offQueue = window.wisp.on('queue-updated', (shots) => {
      setQueue(shots as ScreenshotPreview[])
    })
    const offAnalysis = window.wisp.on('analysis-result', (result) => {
      const value = result as { analysis?: string; error?: string }
      setAnalysis(value.analysis || '')
      setError(value.error || '')
      setIsProcessing(false)
    })
    const offTake = window.wisp.on('trigger-take-screenshot', () => void takeScreenshot())
    const offDelete = window.wisp.on('delete-last-screenshot', () => void deleteLast())
    const offProcess = window.wisp.on('trigger-process-screenshots', () => void process())
    const offReset = window.wisp.on('reset-wisp-state', () => {
      setAnalysis('')
      setError('')
      void Promise.all(queue.map((shot) => window.wisp.deleteScreenshot(shot.id)))
    })

    return () => {
      offQueue()
      offAnalysis()
      offTake()
      offDelete()
      offProcess()
      offReset()
    }
  }, [queue])

  async function takeScreenshot() {
    setError('')
    try {
      await window.wisp.takeScreenshot()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  async function deleteShot(id: string) {
    await window.wisp.deleteScreenshot(id)
  }

  async function deleteLast() {
    await window.wisp.deleteLastScreenshot()
  }

  async function process() {
    if (isProcessing) return
    setIsProcessing(true)
    setError('')
    const result = await window.wisp.processScreenshots()
    setAnalysis(result.analysis || '')
    setError(result.error || '')
    setIsProcessing(false)
  }

  return { queue, analysis, error, isProcessing, setAnalysis, setError, takeScreenshot, deleteShot, deleteLast, process }
}
