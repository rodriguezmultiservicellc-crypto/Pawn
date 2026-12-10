'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Prohibit, Trash, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { ALERT_BODY_MAX, ALERT_KINDS, type AlertKind, type CustomerAlert } from '@/lib/customers/alerts'
import { addCustomerAlertAction, removeCustomerAlertAction } from '@/app/(staff)/customers/alert-actions'

/**
 * The customer's alerts (patches/0222): messages that come up when the
 * customer is picked for a pawn, buy, layaway, sale or repair ticket. Kept
 * outside any form: no field here has a name, every button is type="button".
 *   add ...... 'customers.alerts'        remove ... 'customers.alerts_remove'
 */
export default function CustomerAlertsPanel({
  customerId,
  alerts,
  canAdd,
  canRemove,
  timeZone,
}: {
  customerId: string
  alerts: CustomerAlert[]
  canAdd: boolean
  canRemove: boolean
  timeZone: string
}) {
  const { t, lang } = useI18n()
  const ca = t.common.customerAlerts
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  const [body, setBody] = useState('')
  const [blocks, setBlocks] = useState(false)
  const [kinds, setKinds] = useState<AlertKind[]>([...ALERT_KINDS])
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const kindLabel: Record<AlertKind, string> = {
    pawn: ca.kindPawn,
    buy: ca.kindBuy,
    layaway: ca.kindLayaway,
    sale: ca.kindSale,
    repair: ca.kindRepair,
  }
  const errText = (e: string) =>
    e === 'validation_failed' ? ca.errValidation : e === 'not_found' ? ca.errNotFound : ca.errGeneric
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { dateStyle: 'medium', timeZone }).format(new Date(iso))

  function save() {
    setError(null)
    start(async () => {
      const r = await addCustomerAlertAction({ customerId, body, blocks, appliesTo: kinds })
      if (!r.ok) {
        setError(errText(r.error))
        return
      }
      setAdding(false)
      setBody('')
      setBlocks(false)
      setKinds([...ALERT_KINDS])
      router.refresh()
    })
  }

  function remove(id: string) {
    if (!window.confirm(ca.removeConfirm)) return
    setError(null)
    start(async () => {
      const r = await removeCustomerAlertAction({ alertId: id })
      if (!r.ok) setError(errText(r.error))
      else router.refresh()
    })
  }

  if (alerts.length === 0 && !canAdd) return null

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Warning size={16} weight="bold" className="text-warning" />
            {ca.title}
          </h2>
          <p className="mt-0.5 text-xs text-muted">{ca.help}</p>
        </div>
        {canAdd && !adding ? (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:border-blue/40 hover:bg-blue/5 hover:text-blue"
          >
            <Plus size={12} weight="bold" />
            {ca.add}
          </button>
        ) : null}
      </div>

      {alerts.length === 0 && !adding ? <p className="mt-3 text-sm text-muted">{ca.empty}</p> : null}

      {alerts.length > 0 ? (
        <ul className="mt-3 flex flex-col gap-2">
          {alerts.map((a) => (
            <li
              key={a.id}
              className={`flex items-start gap-3 rounded-lg border px-3 py-2 ${
                a.blocks ? 'border-danger/30 bg-danger/5' : 'border-warning/30 bg-warning/5'
              }`}
            >
              <span className={`mt-0.5 ${a.blocks ? 'text-danger' : 'text-warning'}`}>
                {a.blocks ? <Prohibit size={16} weight="bold" /> : <Warning size={16} weight="bold" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="whitespace-pre-line text-sm text-foreground">{a.body}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                  <span
                    className={`rounded-full px-2 py-0.5 font-bold ${
                      a.blocks ? 'bg-danger text-white' : 'bg-warning text-navy'
                    }`}
                  >
                    {a.blocks ? ca.blocking : ca.warning}
                  </span>
                  <span>
                    {ca.appliesTo}:{' '}
                    {ALERT_KINDS.filter((k) => a.applies_to.includes(k))
                      .map((k) => kindLabel[k])
                      .join(', ')}
                  </span>
                  <span>·</span>
                  <span>
                    {a.created_by_name
                      ? ca.addedBy.replace('{date}', fmt(a.created_at)).replace('{name}', a.created_by_name)
                      : ca.addedOn.replace('{date}', fmt(a.created_at))}
                  </span>
                </div>
              </div>
              {canRemove ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => remove(a.id)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-muted hover:bg-background hover:text-danger disabled:opacity-50"
                >
                  <Trash size={12} weight="bold" />
                  {ca.remove}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {adding ? (
        <div className="mt-3 flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
          <label className="flex flex-col gap-1 text-sm font-semibold text-foreground">
            {ca.bodyLabel}
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              maxLength={ALERT_BODY_MAX}
              rows={3}
              placeholder={ca.bodyPlaceholder}
              autoFocus
              className="rounded-xl border-2 border-border bg-card px-3 py-2 text-sm font-normal outline-none focus:border-blue"
            />
          </label>
          <label className="flex items-start gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={blocks}
              onChange={(e) => setBlocks(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-danger"
            />
            <span>{ca.blocks}</span>
          </label>
          <div>
            <div className="text-xs font-semibold text-text-secondary">{ca.appliesTo}</div>
            <div className="mt-1 flex flex-wrap gap-3">
              {ALERT_KINDS.map((k) => (
                <label key={k} className="inline-flex items-center gap-1.5 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={kinds.includes(k)}
                    onChange={(e) =>
                      setKinds((prev) =>
                        e.target.checked ? ALERT_KINDS.filter((x) => x === k || prev.includes(x)) : prev.filter((x) => x !== k),
                      )
                    }
                    className="h-4 w-4 accent-blue"
                  />
                  {kindLabel[k]}
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setAdding(false)
                setError(null)
              }}
              className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background"
            >
              {ca.cancel}
            </button>
            <button
              type="button"
              disabled={pending || body.trim().length === 0 || kinds.length === 0}
              onClick={save}
              className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
            >
              {pending ? ca.saving : ca.save}
            </button>
          </div>
        </div>
      ) : null}

      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
    </section>
  )
}
