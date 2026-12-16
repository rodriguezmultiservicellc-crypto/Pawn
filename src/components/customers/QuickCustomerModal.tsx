'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { submitKeepingValues } from '@/lib/ui/submit-keeping-values'
import { customerFieldErrorText } from '@/lib/customers/field-errors'
import {
  descriptionOptions,
  EYE_COLOR_OPTIONS,
  HAIR_COLOR_OPTIONS,
  RACE_OPTIONS,
  SEX_OPTIONS,
  type DescriptionOption,
} from '@/lib/customers/physical-description'
import {
  createCustomerInlineAction,
  type InlineCustomerState,
} from '@/app/(staff)/customers/new/inline-actions'
import type { PickerCustomerResult } from '@/lib/customers/picker-search'
import { scanFields, type CustomerScan } from '@/lib/customers/scan-prefill'
import DlScanner from '@/components/customers/DlScanner'

/**
 * Inline "new customer" modal. Creates a customer via a server action that
 * returns the new id + picker label WITHOUT navigating, then hands it to the
 * caller (typically to drop straight into a CustomerPicker). Used by the
 * pawn-intake flow so staff never leave a half-filled ticket to add a walk-in.
 *
 * `prefill` = a scanned license with no customer on file (CustomerPicker's
 * "Add customer"): the fields open filled from it, and the raw barcode is
 * kept on the customer (dl_raw_payload) as on the full New customer page.
 */
export default function QuickCustomerModal({
  open,
  onClose,
  onCreated,
  prefill = null,
  contact = null,
  addressRequired,
}: {
  open: boolean
  onClose: () => void
  onCreated: (customer: PickerCustomerResult) => void
  prefill?: CustomerScan | null
  /** Name / phone / email to start from (a website wish of a shopper not on file, patches/0277). */
  contact?: { first_name: string; last_name: string; phone: string; email: string } | null
  /**
   * Whether the popup refuses a customer without an address. REQUIRED, never
   * defaulted: true ONLY on New pawn ticket, where the address prints on the
   * paper (pawn ticket / purchase — it also goes to the police); false
   * everywhere else — sale, layaway, live sale, repair ticket, custom quote
   * (Eddy, 2026-12-14: the shop does not ask an address for those).
   */
  addressRequired: boolean
}) {
  const { t } = useI18n()
  const tc = t.customers
  const tn = t.pawn.new_
  const [state, formAction, pending] = useActionState<
    InlineCustomerState,
    FormData
  >(createCustomerInlineAction, {})
  const firstFieldRef = useRef<HTMLInputElement>(null)
  const handledRef = useRef(false)

  // Height is captured as feet + inches and composed into the single
  // height_inches value Zod consumes (mirrors CustomerFormFields).
  const [heightFeet, setHeightFeet] = useState('')
  const [heightInches, setHeightInches] = useState('')
  // The license this form was filled from: the one handed in (`prefill`,
  // a scan the picker could not match) or one scanned here with the
  // popup's own Scan ID button.
  const [scan, setScan] = useState<CustomerScan | null>(null)
  const v = scan ? scanFields(scan.info) : null
  const formRef = useRef<HTMLFormElement>(null)
  // Each time the popup opens it starts from `prefill` (or empty). Set
  // during render, not in an effect (react-hooks rule).
  const [openedFor, setOpenedFor] = useState<{ open: boolean; prefill: CustomerScan | null }>({
    open: false,
    prefill: null,
  })
  if (open !== openedFor.open || prefill !== openedFor.prefill) {
    setOpenedFor({ open, prefill })
    if (open) {
      setScan(prefill)
      const h = prefill ? scanFields(prefill.info).height_inches : undefined
      setHeightFeet(h != null ? String(Math.floor(h / 12)) : '')
      setHeightInches(h != null ? String(h % 12) : '')
    }
  }
  // A license scanned with the form open: every field the license carries
  // replaces what is in the box; the rest of what the clerk typed stays.
  // The inputs are uncontrolled (a refused save keeps them), so they are
  // written directly.
  function applyScan(info: CustomerScan['info'], raw: string) {
    const f = scanFields(info)
    const form = formRef.current
    for (const [k, val] of Object.entries(f)) {
      if (k === 'height_inches' || k === 'middle_name' || k === 'id_country') continue
      const el = form?.elements.namedItem(k)
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) el.value = String(val)
    }
    if (f.height_inches != null) {
      setHeightFeet(String(Math.floor(f.height_inches / 12)))
      setHeightInches(String(f.height_inches % 12))
    }
    setScan({ info, raw })
  }

  const today = new Date().toISOString().slice(0, 10)
  const expired = !!v?.id_expiry && v.id_expiry < today
  const composedHeight = (() => {
    const ft = parseInt(heightFeet, 10)
    const inch = parseInt(heightInches, 10)
    if (isNaN(ft) && isNaN(inch)) return ''
    return String((isNaN(ft) ? 0 : ft) * 12 + (isNaN(inch) ? 0 : inch))
  })()

  // On a successful create, hand the new customer up and close — once.
  useEffect(() => {
    if (state.customer && !handledRef.current) {
      handledRef.current = true
      onCreated(state.customer)
      onClose()
    }
  }, [state.customer, onCreated, onClose])

  // Reset the one-shot guard + focus the first field whenever we open.
  useEffect(() => {
    if (open) {
      handledRef.current = false
      requestAnimationFrame(() => firstFieldRef.current?.focus())
    }
  }, [open])

  // Escape to close.
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  // Error codes from the schema, in the user's language.
  const fe: Record<string, string | undefined> = Object.fromEntries(
    Object.entries(state.fieldErrors ?? {}).map(([k, code]) => [k, customerFieldErrorText(t, code)]),
  )

  return createPortal(
    // The panel is never taller than the window: title and buttons stay in
    // view and only the fields scroll. (A centered panel taller than the
    // window used to lose its title and its buttons off the screen.)
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy/40 p-4"
      onMouseDown={onClose}
    >
      <div
        className="relative flex max-h-full w-full max-w-lg flex-col rounded-xl border border-border bg-card shadow-lg"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between border-b border-border px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-foreground">
              {tn.quickCustomerTitle}
            </h2>
            <p className="mt-0.5 text-xs text-muted">{tn.quickCustomerHelp}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="rounded-md p-1 text-muted hover:bg-background hover:text-danger"
          >
            <X size={18} weight="bold" />
          </button>
        </div>

        {/* onSubmit, not action: a refused save must not wipe what was typed. */}
        <form
          ref={formRef}
          onSubmit={submitKeepingValues(formAction)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {scan ? (
            <div className="rounded-md border border-info/30 bg-info/5 px-3 py-2 text-sm text-foreground">
              {t.dlScanner.autoFilled} ✓
              <input type="hidden" name="dl_raw_payload" value={scan.raw} />
              <input type="hidden" name="id_country" value="US" />
              {v?.middle_name ? <input type="hidden" name="middle_name" value={v.middle_name} /> : null}
            </div>
          ) : null}
          {expired ? (
            <div className="rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-warning">
              {t.dlScanner.expiredWarning} ({v?.id_expiry})
            </div>
          ) : null}
          {state.error ? (
            <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
              {state.error}
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <Field label={tc.firstName} required error={fe.first_name}>
              <input
                ref={firstFieldRef}
                name="first_name"
                defaultValue={v?.first_name ?? contact?.first_name ?? ''}
                required
                className={inputCls(!!fe.first_name)}
              />
            </Field>
            <Field label={tc.lastName} required error={fe.last_name}>
              <input name="last_name" defaultValue={v?.last_name ?? contact?.last_name ?? ''} required className={inputCls(!!fe.last_name)} />
            </Field>
            <Field label={tc.phone} error={fe.phone}>
              <input name="phone" defaultValue={contact?.phone ?? ''} type="tel" inputMode="tel" autoComplete="off" className={inputCls(!!fe.phone)} />
            </Field>
            <Field label={tc.email} error={fe.email}>
              <input name="email" defaultValue={contact?.email ?? ''} type="email" className={inputCls(!!fe.email)} />
            </Field>
            <Field label={tc.dob} error={fe.date_of_birth}>
              <input
                name="date_of_birth"
                defaultValue={v?.date_of_birth ?? ''}
                type="date"
                className={inputCls(!!fe.date_of_birth)}
              />
            </Field>
          </div>

          {/* Required where the caller says so (Eddy, 2026-11-26; checked
              again in createCustomerInlineAction): the address prints on the
              pawn ticket and goes to the police (missingPledgorFields). A
              sale, a layaway, a repair or a quote does not ask for it
              (Eddy, 2026-12-14). */}
          {addressRequired ? <input type="hidden" name="address_required" value="1" /> : null}
          <fieldset className="rounded-lg border border-border p-3">
            <legend className="px-1 text-xs font-semibold text-muted">
              {tc.sectionAddress}
            </legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="col-span-2 sm:col-span-4">
                <Field label={tc.address1} required={addressRequired} error={fe.address1}>
                  <input name="address1" defaultValue={v?.address1 ?? ''} required={addressRequired} className={inputCls(!!fe.address1)} />
                </Field>
              </div>
              <div className="col-span-2 sm:col-span-4">
                <Field label={tc.address2} error={fe.address2}>
                  <input name="address2" className={inputCls(!!fe.address2)} />
                </Field>
              </div>
              <div className="col-span-2">
                <Field label={tc.city} required={addressRequired} error={fe.city}>
                  <input name="city" defaultValue={v?.city ?? ''} required={addressRequired} className={inputCls(!!fe.city)} />
                </Field>
              </div>
              <Field label={tc.state} required={addressRequired} error={fe.state}>
                <input name="state" defaultValue={v?.state ?? ''} required={addressRequired} className={inputCls(!!fe.state)} />
              </Field>
              <Field label={tc.zip} required={addressRequired} error={fe.zip}>
                <input name="zip" defaultValue={v?.zip ?? ''} required={addressRequired} inputMode="numeric" className={inputCls(!!fe.zip)} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="rounded-lg border border-border p-3">
            <legend className="px-1 text-xs font-semibold text-muted">
              {tn.quickCustomerIdSection}
            </legend>
            <div className="grid grid-cols-2 gap-3">
              <Field label={tc.idType} error={fe.id_type}>
                <select name="id_type" className={inputCls(!!fe.id_type)} defaultValue={v?.id_type ?? ''}>
                  <option value="">—</option>
                  <option value="drivers_license">{tc.idTypeDriversLicense}</option>
                  <option value="state_id">{tc.idTypeStateId}</option>
                  <option value="passport">{tc.idTypePassport}</option>
                  <option value="military_id">{tc.idTypeMilitary}</option>
                  <option value="permanent_resident_card">
                    {tc.idTypePermanentResident}
                  </option>
                  <option value="other">{tc.idTypeOther}</option>
                </select>
              </Field>
              <Field label={tc.idNumber} error={fe.id_number}>
                <input name="id_number" defaultValue={v?.id_number ?? ''} className={inputCls(!!fe.id_number)} />
              </Field>
              <Field label={tc.idIssuingState} error={fe.id_state}>
                <input name="id_state" defaultValue={v?.id_state ?? ''} className={inputCls(!!fe.id_state)} />
              </Field>
              <Field label={tc.idExpiry} error={fe.id_expiry}>
                <input
                  name="id_expiry"
                defaultValue={v?.id_expiry ?? ''}
                  type="date"
                  className={inputCls(!!fe.id_expiry)}
                />
              </Field>
            </div>
          </fieldset>

          <fieldset className="rounded-lg border border-border p-3">
            <legend className="px-1 text-xs font-semibold text-muted">
              {tc.sectionPawnRequired}
            </legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={tc.heightFeet} error={fe.height_inches}>
                <input
                  name="height_feet_display"
                  type="number"
                  min={1}
                  max={8}
                  value={heightFeet}
                  onChange={(e) => setHeightFeet(e.target.value)}
                  className={inputCls(!!fe.height_inches)}
                />
              </Field>
              <Field label={tc.heightInches}>
                <input
                  name="height_inches_display"
                  type="number"
                  min={0}
                  max={11}
                  value={heightInches}
                  onChange={(e) => setHeightInches(e.target.value)}
                  className={inputCls(false)}
                />
              </Field>
              <input type="hidden" name="height_inches" value={composedHeight} />
              <Field label={tc.weightLbs} error={fe.weight_lbs}>
                <input
                  name="weight_lbs"
                  type="number"
                  className={inputCls(!!fe.weight_lbs)}
                />
              </Field>
              <Field label={tc.sex} error={fe.sex}>
                <DescriptionSelect
                  name="sex"
                  defaultValue={v?.sex}
                  options={SEX_OPTIONS}
                  labels={tc.sexOptions}
                  invalid={!!fe.sex}
                />
              </Field>
              <Field label={tc.hairColor} error={fe.hair_color}>
                <DescriptionSelect
                  name="hair_color"
                  options={HAIR_COLOR_OPTIONS}
                  labels={tc.hairColorOptions}
                  invalid={!!fe.hair_color}
                />
              </Field>
              <Field label={tc.eyeColor} error={fe.eye_color}>
                <DescriptionSelect
                  name="eye_color"
                  options={EYE_COLOR_OPTIONS}
                  labels={tc.eyeColorOptions}
                  invalid={!!fe.eye_color}
                />
              </Field>
              <Field label={tc.race} error={fe.race}>
                <DescriptionSelect
                  name="race"
                  options={RACE_OPTIONS}
                  labels={tc.raceOptions}
                  invalid={!!fe.race}
                />
              </Field>
              <div className="col-span-2">
                <Field
                  label={tc.placeOfEmployment}
                  error={fe.place_of_employment}
                >
                  <input
                    name="place_of_employment"
                    className={inputCls(!!fe.place_of_employment)}
                  />
                </Field>
              </div>
            </div>
            <div className="mt-3">
              <Field label={tc.identifyingMarks} error={fe.identifying_marks}>
                <textarea
                  name="identifying_marks"
                  rows={2}
                  className={inputCls(!!fe.identifying_marks)}
                />
                <span className="text-xs text-muted">
                  {tc.identifyingMarksHelp}
                </span>
              </Field>
            </div>
          </fieldset>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-5 py-3">
            {/* Scan the back of the license: fills the form from it. */}
            <DlScanner
              onResult={applyScan}
              className="mr-auto inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-background"
            />
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-background"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={pending}
              className="rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-60"
            >
              {pending ? t.common.creating : tn.quickCustomerSave}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}

function Field({
  label,
  required,
  error,
  children,
}: {
  label: string
  required?: boolean
  error?: string
  children: React.ReactNode
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-foreground">
        {label}
        {required ? <span className="text-danger"> *</span> : null}
      </span>
      {children}
      {error ? <span className="text-xs text-danger">{error}</span> : null}
    </label>
  )
}

function inputCls(hasError: boolean): string {
  return `w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-blue ${
    hasError ? 'border-danger' : 'border-border'
  }`
}

/**
 * One physical-description dropdown (sex / hair / eyes / race). This modal only
 * ever CREATES a customer, so there is no stored value to preserve — that is
 * why `current` is null here, unlike the add/edit form which passes the record's
 * value through so an off-list legacy entry survives.
 */
function DescriptionSelect({
  name,
  defaultValue,
  options,
  labels,
  invalid,
}: {
  name: string
  defaultValue?: string
  options: readonly DescriptionOption[]
  labels: Record<string, string>
  invalid: boolean
}) {
  return (
    <select name={name} defaultValue={defaultValue ?? ''} className={inputCls(invalid)}>
      {descriptionOptions(options, labels, null).map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}
