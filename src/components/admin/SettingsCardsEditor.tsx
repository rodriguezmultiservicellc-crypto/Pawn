'use client'

import { useState, useTransition } from 'react'
import { SETTINGS_CARD_ICON } from '@/components/settings/settings-card-icons'
import { Wrench } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { SETTINGS_CARDS } from '@/lib/settings/hub-cards'
import { FOCUS, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'

export type CardsSaveResult = { ok: true; hidden: string[] } | { ok: false; error: 'invalid' | 'not_found' | 'failed' }


/**
 * Admin > Tenants > Menu / Store types: which cards a store's Settings page
 * shows (patches/0230). The Settings page's cards in its order, each with a
 * Show box; a hidden one is dimmed. `onSave` gets the UNTICKED keys (the
 * server cleans them again). Without `onSave` it only shows (a store that
 * follows its type). Display only, never a permission.
 */
export function SettingsCardsEditor({
  initialHidden,
  onSave,
  intro,
}: {
  initialHidden: string[]
  onSave?: (hidden: string[]) => Promise<CardsSaveResult>
  intro: string
}) {
  const { t } = useI18n()
  const c = t.admin.tenants.menuPage.cards
  const errors = t.admin.tenants.menuPage.errors
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(initialHidden))
  const [saved, setSaved] = useState<Set<string>>(() => new Set(initialHidden))
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const readOnly = !onSave
  const dirty = hidden.size !== saved.size || [...hidden].some((k) => !saved.has(k))
  const shown = SETTINGS_CARDS.length - hidden.size

  const toggle = (key: string) => {
    setMsg(null)
    setHidden((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const save = () => {
    if (!onSave) return
    setMsg(null)
    start(async () => {
      const r = await onSave([...hidden])
      if (!r.ok) {
        setMsg({ ok: false, text: errors[r.error] })
        return
      }
      setHidden(new Set(r.hidden))
      setSaved(new Set(r.hidden))
      setMsg({ ok: true, text: c.saved })
    })
  }

  return (
    <section className="space-y-4">
      <div className="max-w-3xl">
        <h2 className="font-display text-xl font-bold text-foreground">{c.title}</h2>
        <p className="mt-1 text-sm text-text-secondary">{intro}</p>
        <p className="mt-1 font-mono text-xs text-muted">
          {c.count.replace('{shown}', String(shown)).replace('{total}', String(SETTINGS_CARDS.length))}
        </p>
      </div>

      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {SETTINGS_CARDS.map((card) => {
          const off = hidden.has(card.key)
          const CardIcon = SETTINGS_CARD_ICON[card.key] ?? Wrench
          const id = `card-${card.key}`
          return (
            <li
              key={card.key}
              className={`flex flex-col rounded-xl border p-4 transition-opacity ${
                off ? 'border-dashed border-border bg-background opacity-55' : 'border-border bg-card'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <CardIcon size={20} className="text-foreground" />
                <div className="flex items-center gap-1.5">
                  {card.module ? (
                    <span className="rounded-full bg-background px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
                      {c.moduleTag[card.module]}
                    </span>
                  ) : null}
                  {off ? (
                    <span className="rounded-full bg-border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">
                      {c.hiddenTag}
                    </span>
                  ) : null}
                </div>
              </div>
              <p className={`mt-3 text-sm font-semibold text-foreground ${off ? 'line-through' : ''}`}>{card.title(t)}</p>
              <p className="mt-0.5 truncate font-mono text-[10px] text-muted">{card.key}</p>
              <label htmlFor={id} className="mt-3 inline-flex cursor-pointer items-center gap-2 text-sm text-foreground">
                <input
                  id={id}
                  type="checkbox"
                  checked={!off}
                  disabled={readOnly || pending}
                  onChange={() => toggle(card.key)}
                  className={`h-4 w-4 accent-navy ${FOCUS}`}
                />
                {c.show}
              </label>
            </li>
          )
        })}
      </ul>

      {readOnly ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={save} disabled={pending || !dirty} className={`${PRIMARY_BTN} h-11`}>
            {pending ? c.saving : c.save}
          </button>
          <button
            type="button"
            onClick={() => {
              setMsg(null)
              setHidden(new Set())
            }}
            disabled={pending || hidden.size === 0}
            className={OUTLINE_BTN}
          >
            {c.showAll}
          </button>
          {msg ? (
            <p role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
              {msg.text}
            </p>
          ) : null}
        </div>
      )}
    </section>
  )
}
