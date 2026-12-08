import { useEffect, useRef, useState } from 'react'
import type { ServiceId } from '../types'

export function useAudio(activeService?: ServiceId, enabled = true) {
  const [on, setOn] = useState(false)
  const [pending, setPending] = useState(false)
  const [onCurrent, setOnCurrent] = useState(false)
  const [pendingCurrent, setPendingCurrent] = useState(false)

  // Use refs for everything touched inside closures to avoid stale captures
  const onRef = useRef(false)
  const onCurrentRef = useRef(false)
  const pendingRef = useRef(false)
  const pendingCurrentRef = useRef(false)
  const activeServiceRef = useRef<ServiceId | undefined>(activeService)
  const enabledRef = useRef(enabled)
  useEffect(() => { activeServiceRef.current = activeService }, [activeService])
  useEffect(() => { enabledRef.current = enabled }, [enabled])

  useEffect(() => {
    const offMic = window.wisp.on('toggle-mic', () => void toggleAll())
    const offMicCurrent = window.wisp.on('toggle-mic-current', () => void toggleCurrent())
    return () => { offMic(); offMicCurrent() }
  }, [])

  async function toggleAll() {
    if (!enabledRef.current) return
    if (pendingRef.current || pendingCurrentRef.current) return
    pendingRef.current = true
    setPending(true)
    const starting = !onRef.current
    try {
      await window.wisp.clickMicInBrowsers(['chatgpt', 'gemini', 'claude', 'perplexity'], starting)
      onRef.current = starting
      setOn(starting)
    } finally {
      pendingRef.current = false
      setPending(false)
    }
  }

  async function toggleCurrent() {
    if (!enabledRef.current) return
    const svc = activeServiceRef.current
    if (pendingRef.current || pendingCurrentRef.current || !svc) return
    pendingCurrentRef.current = true
    setPendingCurrent(true)
    const starting = !onCurrentRef.current
    try {
      await window.wisp.clickMicInBrowsers([svc], starting)
      onCurrentRef.current = starting
      setOnCurrent(starting)
    } finally {
      pendingCurrentRef.current = false
      setPendingCurrent(false)
    }
  }

  return { on, pending, toggle: toggleAll, onCurrent, pendingCurrent, toggleCurrent }
}
