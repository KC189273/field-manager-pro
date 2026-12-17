'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

const FLUSH_INTERVAL = 10_000 // 10 seconds
const MAX_QUEUE = 50

type AnalyticsEvent = {
  event_type: string
  event_name: string
  metadata?: Record<string, unknown>
}

let queue: AnalyticsEvent[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null

function flush() {
  if (!queue.length) return
  const batch = queue.splice(0, MAX_QUEUE)
  fetch('/api/analytics/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ events: batch }),
  }).catch(() => {
    // Put back on failure (best-effort)
    queue.unshift(...batch)
  })
}

function scheduleFlush() {
  if (flushTimer) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    flush()
  }, FLUSH_INTERVAL)
}

export function trackEvent(event_type: string, event_name: string, metadata?: Record<string, unknown>) {
  queue.push({ event_type, event_name, metadata })
  if (queue.length >= 10) flush()
  else scheduleFlush()
}

export function useAnalytics() {
  const pathname = usePathname()
  const lastPath = useRef('')

  useEffect(() => {
    if (pathname && pathname !== lastPath.current) {
      lastPath.current = pathname
      trackEvent('page_view', pathname)
    }
  }, [pathname])

  // Flush on page unload
  useEffect(() => {
    const onUnload = () => flush()
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      flush()
    }
  }, [])
}
