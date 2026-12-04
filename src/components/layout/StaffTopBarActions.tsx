'use client'

import { useState } from 'react'
import { Globe, SignOut, User, UserSwitch } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { createClient } from '@/lib/supabase/client'
import { MyLoginDialog, SwitchClerkDialog } from '@/components/team/LoginDialogs'

/**
 * Staff top-bar actions: language toggle (EN ↔ ES, persisted to the profile
 * via the I18nProvider), the signed-in user's name, and a Log Out button.
 * Client component — both controls need interactivity. Sign-out clears the
 * Supabase session then hard-navigates to /login so the proxy sees the
 * cleared cookie.
 */
export function StaffTopBarActions({
  userName,
  login,
}: {
  userName: string
  /** Your username + PIN here, and whether this shop switches clerks by PIN
   *  (patches/0195). Left out (admin console) = the name is plain text. */
  login?: { username: string | null; hasPin: boolean; counterPin: boolean }
}) {
  const { t, lang, setLang } = useI18n()
  const [signingOut, setSigningOut] = useState(false)
  const [mine, setMine] = useState(false)
  const [switching, setSwitching] = useState(false)

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    const supabase = createClient()
    // This device only. The default signs the person out EVERYWHERE, so
    // leaving the iPad would also end the session on the counter computer.
    await supabase.auth.signOut({ scope: 'local' })
    window.location.assign('/login')
  }

  return (
    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
      {/* Language toggle */}
      <button
        type="button"
        onClick={() => setLang(lang === 'en' ? 'es' : 'en')}
        aria-label={lang === 'en' ? 'Cambiar a español' : 'Switch to English'}
        title={lang === 'en' ? 'Español' : 'English'}
        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-2 py-1.5 text-xs font-bold text-text-secondary sm:px-3 transition-colors hover:bg-background hover:text-foreground"
      >
        <Globe size={16} weight="regular" />
        <span className="uppercase">{lang}</span>
      </button>

      {/* Switch clerk: type a PIN, become that person (the shop turned it on). */}
      {login?.counterPin ? (
        <button
          type="button"
          onClick={() => setSwitching(true)}
          title={t.logins.switchClerk}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-2 py-1.5 text-sm font-semibold text-text-secondary transition-colors hover:bg-background hover:text-foreground sm:px-3"
        >
          <UserSwitch size={16} weight="bold" />
          <span className="hidden lg:inline">{t.logins.switchClerk}</span>
        </button>
      ) : null}

      {/* User name: opens your own username + PIN. */}
      {!login ? (
        <span className="hidden items-center gap-1.5 px-1.5 text-sm font-medium text-text-secondary md:inline-flex">
          <User size={16} weight="regular" className="text-muted" />
          <span className="max-w-[16ch] truncate">{userName}</span>
        </span>
      ) : (
      <button
        type="button"
        onClick={() => setMine(true)}
        title={t.logins.mySignIn}
        className="hidden items-center gap-1.5 rounded-xl px-1.5 py-1 text-sm font-medium text-text-secondary hover:bg-background hover:text-foreground md:inline-flex"
      >
        <User size={16} weight="regular" className="text-muted" />
        <span className="max-w-[16ch] truncate">{userName}</span>
      </button>
      )}
      {mine && login ? <MyLoginDialog username={login.username} hasPin={login.hasPin} onClose={() => setMine(false)} /> : null}
      {switching ? <SwitchClerkDialog onClose={() => setSwitching(false)} /> : null}

      {/* Log out */}
      <button
        type="button"
        onClick={handleSignOut}
        disabled={signingOut}
        aria-label={t.nav.logOut}
        title={t.nav.logOut}
        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-2 py-1.5 sm:px-3 text-sm font-semibold text-text-secondary transition-colors hover:border-danger/40 hover:bg-danger/5 hover:text-danger disabled:opacity-60"
      >
        <SignOut size={16} weight="bold" />
        <span className="hidden sm:inline">{t.nav.logOut}</span>
      </button>
    </div>
  )
}
