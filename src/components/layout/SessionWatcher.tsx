'use client'

import { useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { isSessionStatus, sessionIdOfToken } from '@/lib/auth/sign-in-devices'

const CHECK_MS = 30 * 1000

/**
 * A screen left open is still up after its sign-in was ended — by a sign-in
 * on another device (one device per person), Sign out everywhere, or the
 * owner (patches/0225). Every 30 seconds and when the window comes back this
 * asks whether this device's sign-in is still open; once it is not, it signs
 * this browser out and opens the sign-in page saying why. Any click would
 * already land there (the proxy asks the auth server on every page); this is
 * for the screen nobody touches.
 */
export function SessionWatcher() {
  useEffect(() => {
    const supabase = createClient()
    let stop = false
    let known: string | null = null

    const check = async () => {
      if (stop || document.visibilityState === 'hidden') return
      // Read it fresh every time: Switch clerk puts a new sign-in on this device.
      const { data } = await supabase.auth.getSession()
      const id = sessionIdOfToken(data.session?.access_token) ?? known
      if (!id) return
      known = id
      let status: unknown
      try {
        const r = await fetch(`/api/auth/sign-in-status?id=${encodeURIComponent(id)}`, { cache: 'no-store' })
        if (!r.ok) return
        status = ((await r.json()) as { status?: unknown }).status
      } catch {
        return // offline: try again later
      }
      if (stop || !isSessionStatus(status) || status === 'alive') return
      stop = true
      await supabase.auth.signOut({ scope: 'local' })
      window.location.assign(`/login?ended=${status}`)
    }

    const id = setInterval(check, CHECK_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check()
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    void check()
    return () => {
      stop = true
      clearInterval(id)
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return null
}
