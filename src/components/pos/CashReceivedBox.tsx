'use client'

import { HandCoins } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { cashChange, moneyCents } from '@/lib/pos/cash-change'

const money = (cents: number) =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

/** Is what was typed in a CashReceivedBox usable: blank (exact cash) or enough money. */
export function cashReceivedOk(received: string, paymentCents: number): boolean {
  if (received.trim() === '') return true
  const c = moneyCents(received)
  return Number.isFinite(c) && cashChange(c, paymentCents).shortCents === 0
}

/**
 * "Cash received" + the change for a cash payment of `paymentCents`
 * (lib/pos/cash-change). Blank = the customer gave the exact amount. The
 * parent blocks the payment with cashReceivedOk(). Counter information
 * only — nothing here is booked.
 */
export function CashReceivedBox({
  received,
  onChange,
  paymentCents,
}: {
  received: string
  onChange: (value: string) => void
  paymentCents: number
}) {
  const { t } = useI18n()
  const tl = t.pos.layaway
  const c = moneyCents(received)
  const has = Number.isFinite(c)
  const bad = received.trim() !== '' && !has
  const { changeCents, shortCents } = has ? cashChange(c, paymentCents) : { changeCents: 0, shortCents: 0 }

  return (
    <div className="grid grid-cols-2 items-start gap-3">
      <label className="block space-y-1">
        <span className="text-sm font-medium text-foreground">{tl.cashReceived}</span>
        <input
          inputMode="decimal"
          placeholder="0.00"
          value={received}
          aria-invalid={bad || shortCents > 0}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))}
          className={`block w-full rounded-xl border-2 bg-background px-4 py-3 font-mono text-sm text-foreground outline-none transition-colors focus:border-blue ${
            bad || shortCents > 0 ? 'border-danger' : 'border-border'
          }`}
        />
        <span className="block text-xs text-muted">{tl.cashReceivedHint}</span>
      </label>
      {shortCents > 0 ? (
        <p role="alert" className="pt-7 text-sm text-danger">
          {tl.cashShort.replace('{short}', money(shortCents))}
        </p>
      ) : has && !bad ? (
        <div className="mt-6 flex items-center justify-between rounded-xl border-2 border-gold bg-gold/10 px-4 py-2">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
            <HandCoins size={18} weight="bold" />
            {tl.changeDue}
          </span>
          <span className="font-mono text-2xl font-bold text-foreground">{money(changeCents)}</span>
        </div>
      ) : null}
    </div>
  )
}
