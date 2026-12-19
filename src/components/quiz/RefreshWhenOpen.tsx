'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

// Reloads the page data when a quiz opens, so someone already waiting on the page gets the button.
// The delay comes from server time, so a wrong clock on the phone doesn't matter. The small random
// spread stops everyone's reload landing in the same second.
export function RefreshWhenOpen({ opensAt, nowIso }: { opensAt: string; nowIso: string }) {
  const router = useRouter()
  useEffect(() => {
    const delay = new Date(opensAt).getTime() - new Date(nowIso).getTime()
    if (delay > 24 * 60 * 60 * 1000) return
    const timer = setTimeout(() => router.refresh(), Math.max(0, delay) + 1000 + Math.random() * 4000)
    return () => clearTimeout(timer)
  }, [opensAt, nowIso, router])
  return null
}
