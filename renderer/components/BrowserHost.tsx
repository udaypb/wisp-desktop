import { useEffect, useRef } from 'react'

export function BrowserHost() {
  const hostRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = hostRef.current
    if (!el) return

    const sync = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      window.wisp.syncBrowserBounds({ y: rect.top, height: rect.height })
    }

    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    window.addEventListener('resize', sync)

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', sync)
    }
  }, [])

  return <div ref={hostRef} className="h-full w-full min-h-0 flex-1 bg-transparent" />
}
