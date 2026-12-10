'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { useLangLocal } from '@/lib/i18n/use-lang'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { safeNextPath } from '@/lib/auth/safe-next'
import { looksLikeEmail } from '@/lib/auth/username'
import { signInWithUsernameAction } from './actions'

export default function LoginForm() {
  const router = useRouter()
  const params = useSearchParams()
  // Only a path on this site ("/pawn/new?draft=…"), never another site.
  const next = safeNextPath(params.get('next'), '/')
  const errorParam = params.get('error')
  // Why this device's sign-in ended (patches/0225).
  const ended = params.get('ended')
  const { t, lang, setLang } = useLangLocal()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(
    errorParam === 'invite_expired'
      ? t.auth.inviteExpired
      : errorParam === 'session_expired'
      ? t.auth.sessionExpired
      : errorParam === 'link_expired'
      ? t.auth.linkExpired
      : ended === 'other_device'
      ? t.auth.endedOtherDevice
      : ended === 'everywhere'
      ? t.auth.endedEverywhere
      : ended === 'by_owner'
      ? t.auth.endedByOwner
      : ended === 'deactivated'
      ? t.auth.endedDeactivated
      : ended
      ? t.auth.endedGone
      : null,
  )

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    // An email signs in from here; a username through the server, which
    // looks its email up (patches/0195).
    const who = email.trim()
    let failed: boolean
    if (looksLikeEmail(who)) {
      const supabase = createClient()
      const { error: authError } = await supabase.auth.signInWithPassword({ email: who, password })
      failed = !!authError
    } else {
      const r = await signInWithUsernameAction(who, password)
      failed = 'error' in r
    }
    setSubmitting(false)
    if (failed) {
      setError(t.auth.invalidCredentials)
      return
    }
    router.push(next)
    router.refresh()
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <h2 className="text-xl font-semibold text-foreground">{t.auth.signIn}</h2>

      {error ? (
        <div className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      <label className="block space-y-1">
        <span className="text-sm font-semibold text-text-secondary">{t.auth.emailOrUsername}</span>
        <input
          type="text"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          autoComplete="username"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-sm font-semibold text-text-secondary">{t.auth.password}</span>
        <PasswordInput
          required
          value={password}
          onChange={setPassword}
          className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          autoComplete="current-password"
          showLabel={t.auth.showPassword}
          hideLabel={t.auth.hidePassword}
        />
      </label>

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-xl bg-gold px-4 py-3.5 text-sm font-bold text-navy transition-all hover:bg-gold-2 hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-50 disabled:translate-y-0 disabled:shadow-none"
      >
        {submitting ? t.common.loading : t.auth.signIn}
      </button>

      <div className="flex items-center justify-between text-sm">
        <Link
          href="/forgot-password"
          className="text-blue transition-colors hover:text-blue-2"
        >
          {t.auth.forgotPassword}
        </Link>
        <button
          type="button"
          onClick={() => setLang(lang === 'en' ? 'es' : 'en')}
          className="text-muted hover:text-foreground"
        >
          {lang === 'en' ? t.lang.es : t.lang.en}
        </button>
      </div>
    </form>
  )
}
