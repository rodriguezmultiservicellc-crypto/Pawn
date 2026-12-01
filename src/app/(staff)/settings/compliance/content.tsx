'use client'

import { useActionState, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle, Scales, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { maxMonthlyRate, type Jurisdiction } from '@/lib/jurisdictions/rules'
import { SHOP_TIMEZONES } from '@/lib/jurisdictions/timezones'
import { PURGE_GRACE_DAYS } from '@/lib/compliance/file-purge'
import type { PurgePlanRow } from '@/lib/compliance/file-purge-server'
import {
  saveComplianceSettingsAction,
  type SaveComplianceState,
} from './actions'

type Current = {
  jurisdictionCode: string | null
  timezone: string
  gracePeriodDays: number | null
  /** The shop's own choice; null = as many as the state allows. */
  loanFullPeriods: number | null
  buyHoldPeriodDays: number
  abandonedRepairDays: number
  ofacEnabled: boolean
  /** patches/0160: remove deleted customers' ID files once retention ends. */
  purgeFiles: boolean
}

type OfacListInfo = {
  publishedOn: string | null
  fetchedAt: string
  individuals: number
}

type Effective = {
  graceDays: number
  buyHoldDays: number
  repairAbandonDays: number
  retentionYears: number | null
  /** Periods this shop charges in full right now. */
  chargeFullPeriods: number
}

const inputCls =
  'block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue disabled:opacity-60'

export default function ComplianceSettingsContent({
  canEdit,
  jurisdictions,
  current,
  effective,
  ofacList,
  purgePlan,
}: {
  /** Deleted customers whose files the purge would remove (0160). */
  purgePlan: PurgePlanRow[]
  canEdit: boolean
  jurisdictions: Jurisdiction[]
  current: Current
  effective: Effective
  ofacList: OfacListInfo | null
}) {
  const { t } = useI18n()
  const tj = t.jurisdiction.settings
  const tp = t.filePurge
  const [state, formAction, pending] = useActionState<SaveComplianceState, FormData>(
    saveComplianceSettingsAction,
    {},
  )
  const [code, setCode] = useState<string>(current.jurisdictionCode ?? '')
  const selected = jurisdictions.find((j) => j.code === code) ?? null

  const fieldError = (k: string): string | null => {
    const raw = state.fieldErrors?.[k]
    if (!raw) return null
    const m = /^below_statute:(\d+)$/.exec(raw)
    if (m) return tj.belowStatute.replace('{days}', m[1])
    const over = /^above_statute:(\d+)$/.exec(raw)
    return over ? tj.fullPeriodsAbove.replace('{n}', over[1]) : t.common.error
  }

  const days = (n: number | null | undefined) =>
    n == null ? '—' : tj.daysValue.replace('{n}', String(n))

  return (
    <div className="space-y-6">
      <Link
        href="/settings"
        className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
      >
        <ArrowLeft size={14} weight="bold" />
        {t.common.back}
      </Link>

      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{tj.title}</h1>
        <p className="mt-1 text-sm text-muted">{tj.subtitle}</p>
      </header>

      {!current.jurisdictionCode ? (
        <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-foreground">
          <Warning size={16} weight="bold" className="mt-0.5 shrink-0 text-warning" />
          <span>{tj.noJurisdiction}</span>
        </div>
      ) : null}

      <form action={formAction} className="space-y-4 rounded-xl border border-border bg-card p-4">
        {state.error ? (
          <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
            {state.error}
          </div>
        ) : null}
        {state.ok ? (
          <div className="flex items-center gap-2 rounded-md border border-success/30 bg-success/5 px-3 py-2 text-sm text-success">
            <CheckCircle size={14} weight="bold" />
            {t.common.save} ✓
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-foreground">{tj.jurisdiction}</span>
            <select
              name="jurisdiction_code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={!canEdit}
              className={inputCls}
            >
              <option value="">{tj.jurisdictionNone}</option>
              {jurisdictions.map((j) => (
                <option key={j.code} value={j.code}>
                  {j.name} ({j.code})
                </option>
              ))}
            </select>
            <span className="block text-xs text-muted">{tj.jurisdictionHelp}</span>
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-semibold text-foreground">{tj.timezone}</span>
            <select
              name="timezone"
              defaultValue={current.timezone}
              disabled={!canEdit}
              className={inputCls}
            >
              {SHOP_TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
            <span className="block text-xs text-muted">{tj.timezoneHelp}</span>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <DaysField
            name="grace_period_days"
            label={tj.graceDays}
            defaultValue={current.gracePeriodDays}
            statutory={selected?.grace_days ?? null}
            placeholder={selected ? String(selected.grace_days) : ''}
            error={fieldError('grace_period_days')}
            disabled={!canEdit}
          />
          <DaysField
            name="buy_hold_period_days"
            label={tj.buyHoldDays}
            defaultValue={current.buyHoldPeriodDays}
            statutory={selected?.buy_hold_days ?? null}
            error={fieldError('buy_hold_period_days')}
            disabled={!canEdit}
            required
          />
          <DaysField
            name="abandoned_repair_days"
            label={tj.repairAbandonDays}
            defaultValue={current.abandonedRepairDays}
            statutory={selected?.repair_abandon_days ?? null}
            error={fieldError('abandoned_repair_days')}
            disabled={!canEdit}
            required
          />
        </div>

        {/* How long the pawn charge is a flat, full period before it runs
            by the day. The state sets the most; the shop may pick fewer. */}
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-foreground">{tj.fullPeriods}</span>
          <select
            key={code}
            name="loan_full_periods"
            defaultValue={
              current.loanFullPeriods != null && selected && current.loanFullPeriods <= selected.charge_full_periods
                ? String(current.loanFullPeriods)
                : ''
            }
            disabled={!canEdit || !selected || selected.charge_full_periods < 1}
            className={`${inputCls} md:max-w-xl ${fieldError('loan_full_periods') ? 'border-danger/60' : ''}`}
          >
            <option value="">
              {!selected || selected.charge_full_periods < 1
                ? tj.fullPeriodsByDay
                : tj.fullPeriodsMax.replace('{n}', String(selected.charge_full_periods))}
            </option>
            {selected
              ? Array.from({ length: Math.max(0, selected.charge_full_periods - 1) }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {(n === 1 ? tj.fullPeriodsOne : tj.fullPeriodsN).replace('{n}', String(n))}
                  </option>
                ))
              : null}
          </select>
          <span className="block text-xs text-muted">
            {tj.fullPeriodsHelp.replace('{days}', String(selected?.period_days ?? 30))}
          </span>
          {fieldError('loan_full_periods') ? (
            <span className="block text-xs text-danger">{fieldError('loan_full_periods')}</span>
          ) : null}
        </label>

        <div className="rounded-xl border border-border bg-background p-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <input
              type="checkbox"
              name="ofac_screening_enabled"
              defaultChecked={current.ofacEnabled}
              disabled={!canEdit}
              className="h-4 w-4 accent-[var(--color-blue)]"
            />
            {t.ofac.settings.toggle}
          </label>
          <p className="mt-1 text-xs text-muted">{t.ofac.settings.help}</p>
          <p className="mt-1 text-xs text-muted">
            {ofacList
              ? t.ofac.settings.listStatus
                  .replace('{date}', ofacList.publishedOn ?? ofacList.fetchedAt.slice(0, 10))
                  .replace('{n}', ofacList.individuals.toLocaleString())
              : t.ofac.settings.listMissing}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-background p-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <input
              type="checkbox"
              name="purge_deleted_customer_files"
              defaultChecked={current.purgeFiles}
              disabled={!canEdit}
              className="h-4 w-4 accent-[var(--color-blue)]"
            />
            {tp.toggle}
          </label>
          <p className="mt-1 text-xs text-muted">
            {tp.help
              .replace('{years}', String(effective.retentionYears ?? '—'))
              .replace('{grace}', String(PURGE_GRACE_DAYS))}
          </p>
          <p className="mt-2 text-xs text-foreground">
            {purgePlan.length === 0
              ? tp.none
              : tp.summary
                  .replace('{due}', String(purgePlan.filter((r) => r.due).length))
                  .replace('{later}', String(purgePlan.filter((r) => !r.due).length))}
            {purgePlan.some((r) => r.due) && !current.purgeFiles ? ` ${tp.offNote}` : ''}
          </p>
          {purgePlan.length > 0 ? (
            <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs">
              {purgePlan.slice(0, 50).map((r) => (
                <li key={r.customerId} className="flex justify-between gap-3">
                  <span className="text-foreground">{r.name}</span>
                  <span className={r.due ? 'text-warning' : 'text-muted'}>
                    {(r.due ? tp.dueSince : tp.dueOn).replace('{date}', r.on)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <p className="text-xs text-muted">
          {tj.effectiveNow
            .replace('{grace}', days(effective.graceDays))
            .replace('{hold}', days(effective.buyHoldDays))
            .replace('{abandon}', days(effective.repairAbandonDays))}
        </p>
        <p className="text-xs text-muted">
          {(effective.chargeFullPeriods < 1 ? tj.fullPeriodsNowByDay : tj.fullPeriodsNow).replace(
            '{n}',
            String(effective.chargeFullPeriods),
          )}
        </p>

        {canEdit ? (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={pending}
              className="rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
            >
              {pending ? t.common.saving : t.common.save}
            </button>
          </div>
        ) : (
          <p className="text-xs text-muted">{tj.ownerOnly}</p>
        )}
      </form>

      {selected ? (
        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-blue/10 text-blue">
              <Scales size={18} weight="bold" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                {tj.statutoryTitle.replace('{name}', selected.name)}
              </h2>
              <p className="text-xs text-muted">{selected.statute ?? '—'}</p>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
            <Stat
              label={tj.rateCap}
              value={(() => {
                const cap = maxMonthlyRate(selected, null)
                if (cap == null) return '—'
                const base = `${(cap * 100).toFixed(2)}% / ${days(selected.period_days)}`
                return selected.rate_tiers ? `${base} ${tj.tieredSuffix}` : base
              })()}
            />
            <Stat
              label={tj.minChargeCap}
              value={
                selected.min_charge_cap == null
                  ? '—'
                  : `$${selected.min_charge_cap.toFixed(2)}`
              }
            />
            <Stat
              label={tj.term}
              value={
                selected.min_term_days == null && selected.max_term_days == null
                  ? '—'
                  : selected.min_term_days === selected.max_term_days
                  ? days(selected.min_term_days)
                  : `${selected.min_term_days ?? '—'}–${selected.max_term_days ?? '—'}`
              }
            />
            <Stat label={tj.statutoryGrace} value={days(selected.grace_days)} />
            <Stat label={tj.statutoryHold} value={days(selected.buy_hold_days)} />
            <Stat
              label={tj.statutoryAbandon}
              value={
                selected.repair_abandon_days == null
                  ? tj.notGoverned
                  : days(selected.repair_abandon_days)
              }
            />
            <Stat
              label={tj.retention}
              value={
                selected.record_retention_years == null
                  ? '—'
                  : tj.yearsValue.replace('{n}', String(selected.record_retention_years))
              }
            />
            <Stat
              label={tj.policeReporting}
              value={selected.police_reporting_required ? tj.required : tj.notRequired}
            />
          </dl>
          <p className="mt-4 text-xs text-muted">
            {selected.verified_on
              ? tj.verifiedOn.replace('{date}', selected.verified_on)
              : tj.unverified}
          </p>
        </section>
      ) : null}
    </div>
  )
}

function DaysField({
  name,
  label,
  defaultValue,
  statutory,
  placeholder,
  error,
  disabled,
  required,
}: {
  name: string
  label: string
  defaultValue: number | null
  statutory: number | null
  placeholder?: string
  error: string | null
  disabled: boolean
  required?: boolean
}) {
  const { t } = useI18n()
  return (
    <label className="block space-y-1">
      <span className="text-sm font-semibold text-foreground">{label}</span>
      <input
        type="number"
        name={name}
        min={statutory ?? 0}
        step={1}
        required={required}
        defaultValue={defaultValue ?? ''}
        placeholder={placeholder}
        disabled={disabled}
        className={`${inputCls} ${error ? 'border-danger/60' : ''}`}
      />
      <span className="block text-xs text-muted">
        {statutory == null
          ? t.jurisdiction.settings.noStatutoryMin
          : t.jurisdiction.settings.statutoryMin.replace('{n}', String(statutory))}
      </span>
      {error ? <span className="block text-xs text-danger">{error}</span> : null}
    </label>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 font-mono text-sm text-foreground">{value}</dd>
    </div>
  )
}
