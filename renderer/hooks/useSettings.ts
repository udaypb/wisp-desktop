import { useCallback, useEffect, useState } from 'react'
import type { Settings } from '../types'

export function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(null)

  useEffect(() => {
    void window.wisp.getSettings().then(setSettings)
    return window.wisp.on('opacity-changed', (value) => {
      setSettings((current) => (current ? { ...current, opacity: Number(value) } : current))
    })
  }, [])

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    const next = await window.wisp.updateSettings(patch)
    setSettings(next)
    return next
  }, [])

  return { settings, updateSettings }
}
