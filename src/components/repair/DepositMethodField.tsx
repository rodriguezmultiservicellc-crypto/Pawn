'use client'

import { useI18n } from '@/lib/i18n/context'
import { REPAIR_DEPOSIT_METHODS, type RepairDepositMethod } from '@/lib/repair/deposit-methods'

/**
 * New repair ticket: how the deposit typed in the Deposit box was paid. Shown
 * only while there is a deposit — the money is recorded when the ticket opens
 * (Eddy, 2026-12-11), so the clerk is told and picks the way it was paid.
 */
export function DepositMethodField({
  deposit,
  value,
  onChange,
  labelClass,
  inputClass,
}: {
  deposit: string
  value: RepairDepositMethod
  onChange: (v: RepairDepositMethod) => void
  labelClass: string
  inputClass: string
}) {
  const { t } = useI18n()
  const tn = t.repair.new_
  if (!(parseFloat(deposit) > 0)) return null
  const names: Record<RepairDepositMethod, string> = {
    cash: t.pawn.payment.methodCash,
    card: t.pawn.payment.methodCard,
    check: t.pawn.payment.methodCheck,
    other: t.pawn.payment.methodOther,
  }
  return (
    <label className="block space-y-1.5">
      <span className={`block ${labelClass}`}>{tn.depositMethod}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as RepairDepositMethod)}
        className={inputClass}
      >
        {REPAIR_DEPOSIT_METHODS.map((m) => (
          <option key={m} value={m}>
            {names[m]}
          </option>
        ))}
      </select>
      <span className="block text-xs text-muted">{tn.depositTakenNote}</span>
    </label>
  )
}
