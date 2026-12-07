'use client'

import { useState } from 'react'
import { useI18n } from '@/lib/i18n/context'
import {
  descriptionOptions,
  EYE_COLOR_OPTIONS,
  HAIR_COLOR_OPTIONS,
  RACE_OPTIONS,
  SEX_OPTIONS,
} from '@/lib/customers/physical-description'
import type {
  CommPreference,
  IdDocumentType,
  Language,
} from '@/types/database-aliases'

export type CustomerFieldValues = {
  first_name: string
  last_name: string
  middle_name: string | null
  date_of_birth: string | null
  phone: string | null
  phone_alt: string | null
  email: string | null
  address1: string | null
  address2: string | null
  city: string | null
  state: string | null
  zip: string | null
  country: string | null
  id_type: IdDocumentType | null
  id_number: string | null
  id_state: string | null
  id_country: string | null
  id_expiry: string | null
  comm_preference: CommPreference
  language: Language
  marketing_opt_in: boolean
  // Pawn-only physical description + employment.
  height_inches: number | null
  weight_lbs: number | null
  sex: string | null
  hair_color: string | null
  eye_color: string | null
  race: string | null
  identifying_marks: string | null
  place_of_employment: string | null
  notes: string | null
  tags: string[]
}

const EMPTY: CustomerFieldValues = {
  first_name: '',
  last_name: '',
  middle_name: null,
  date_of_birth: null,
  phone: null,
  phone_alt: null,
  email: null,
  address1: null,
  address2: null,
  city: null,
  state: null,
  zip: null,
  country: 'US',
  id_type: null,
  id_number: null,
  id_state: null,
  id_country: 'US',
  id_expiry: null,
  comm_preference: 'sms',
  language: 'en',
  marketing_opt_in: false,
  height_inches: null,
  weight_lbs: null,
  sex: null,
  hair_color: null,
  eye_color: null,
  race: null,
  identifying_marks: null,
  place_of_employment: null,
  notes: null,
  tags: [],
}

export function emptyCustomer(): CustomerFieldValues {
  return { ...EMPTY }
}

/**
 * Shared customer form fields. Used by both /customers/new/form.tsx and
 * /customers/[id]/content.tsx. Rendered inside a parent <form action={fn}>.
 *
 * Tags are kept in component state and serialized as a comma-separated
 * string in a hidden input. The Zod schema's tagsSchema preprocessor
 * splits and trims.
 *
 * The "Physical description & employment" section is gated by `hasPawn` —
 * jewelry-only / repair-only shops never see it. The columns exist on
 * the customer row regardless; they just stay null when not collected.
 *
 * `tab` (the customer page's tab strip) shows only that tab's sections. The
 * others are HIDDEN, never unmounted: the one parent form submits every
 * field whichever tab is open. Without `tab` every section shows.
 */
export type CustomerFormTab = 'personal' | 'identification' | 'preferences'

/** Which tab holds a field — used to open the tab of a field with an error. */
export function customerFieldTab(field: string): CustomerFormTab {
  if (
    field.startsWith('id_') ||
    [
      'height_inches',
      'weight_lbs',
      'sex',
      'hair_color',
      'eye_color',
      'race',
      'identifying_marks',
      'place_of_employment',
    ].includes(field)
  )
    return 'identification'
  if (['comm_preference', 'language', 'marketing_opt_in', 'notes', 'tags'].includes(field))
    return 'preferences'
  return 'personal'
}

export function CustomerFormFields({
  initial = EMPTY,
  fieldError,
  hasPawn = false,
  tab,
}: {
  initial?: CustomerFieldValues
  fieldError?: (key: string) => string | undefined
  hasPawn?: boolean
  tab?: CustomerFormTab
}) {
  const { t } = useI18n()
  const [tags, setTags] = useState<string[]>(initial.tags ?? [])
  const [tagInput, setTagInput] = useState('')

  // Split height_inches into feet + inches for the form display.
  const initialFeet =
    initial.height_inches != null ? Math.floor(initial.height_inches / 12) : null
  const initialInches =
    initial.height_inches != null ? initial.height_inches % 12 : null
  const [heightFeet, setHeightFeet] = useState<string>(
    initialFeet != null ? String(initialFeet) : '',
  )
  const [heightInches, setHeightInches] = useState<string>(
    initialInches != null ? String(initialInches) : '',
  )

  // Compose the hidden height_inches value Zod consumes.
  const composedHeight = (() => {
    const ft = parseInt(heightFeet, 10)
    const inch = parseInt(heightInches, 10)
    if (isNaN(ft) && isNaN(inch)) return ''
    const totalIn = (isNaN(ft) ? 0 : ft) * 12 + (isNaN(inch) ? 0 : inch)
    if (totalIn <= 0) return ''
    return String(totalIn)
  })()

  function addTag() {
    const v = tagInput.trim()
    if (!v) return
    if (tags.includes(v)) {
      setTagInput('')
      return
    }
    setTags([...tags, v])
    setTagInput('')
  }

  function removeTag(tag: string) {
    setTags(tags.filter((t) => t !== tag))
  }

  return (
    <div className="space-y-6">
      {/* Identity */}
      <Section group="personal" tab={tab} label={t.customers.sectionIdentity}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field
            label={t.customers.firstName}
            name="first_name"
            required
            defaultValue={initial.first_name}
            error={fieldError?.('first_name')}
          />
          <Field
            label={t.customers.lastName}
            name="last_name"
            required
            defaultValue={initial.last_name}
            error={fieldError?.('last_name')}
          />
          <Field
            label={t.customers.middleName}
            name="middle_name"
            defaultValue={initial.middle_name ?? ''}
          />
          <Field
            label={t.customers.dob}
            name="date_of_birth"
            type="date"
            defaultValue={initial.date_of_birth ?? ''}
          />
        </div>
      </Section>

      {/* Contact */}
      <Section group="personal" tab={tab} label={t.customers.sectionContact}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field
            label={t.customers.phone}
            name="phone"
            type="tel"
            defaultValue={initial.phone ?? ''}
          />
          <Field
            label={t.customers.phoneAlt}
            name="phone_alt"
            type="tel"
            defaultValue={initial.phone_alt ?? ''}
          />
          <Field
            label={t.customers.email}
            name="email"
            type="email"
            defaultValue={initial.email ?? ''}
            className="md:col-span-2"
          />
        </div>
      </Section>

      {/* Address */}
      <Section group="personal" tab={tab} label={t.customers.sectionAddress}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field
            label={t.customers.address1}
            name="address1"
            defaultValue={initial.address1 ?? ''}
            className="md:col-span-2"
          />
          <Field
            label={t.customers.address2}
            name="address2"
            defaultValue={initial.address2 ?? ''}
            className="md:col-span-2"
          />
          <Field
            label={t.customers.city}
            name="city"
            defaultValue={initial.city ?? ''}
          />
          <Field
            label={t.customers.state}
            name="state"
            defaultValue={initial.state ?? ''}
          />
          <Field
            label={t.customers.zip}
            name="zip"
            defaultValue={initial.zip ?? ''}
          />
          <Field
            label={t.customers.country}
            name="country"
            defaultValue={initial.country ?? 'US'}
          />
        </div>
      </Section>

      {/* Government ID */}
      <Section group="identification" tab={tab} label={t.customers.sectionGovernmentId}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Select
            label={t.customers.idType}
            name="id_type"
            defaultValue={initial.id_type ?? ''}
            error={fieldError?.('id_type')}
            options={[
              { value: '', label: '—' },
              {
                value: 'drivers_license',
                label: t.customers.idTypeDriversLicense,
              },
              { value: 'state_id', label: t.customers.idTypeStateId },
              { value: 'passport', label: t.customers.idTypePassport },
              { value: 'military_id', label: t.customers.idTypeMilitary },
              {
                value: 'permanent_resident_card',
                label: t.customers.idTypePermanentResident,
              },
              { value: 'other', label: t.customers.idTypeOther },
            ]}
          />
          <Field
            label={t.customers.idNumber}
            name="id_number"
            defaultValue={initial.id_number ?? ''}
          />
          <Field
            label={t.customers.idIssuingState}
            name="id_state"
            defaultValue={initial.id_state ?? ''}
            error={fieldError?.('id_state')}
          />
          <Field
            label={t.customers.idIssuingCountry}
            name="id_country"
            defaultValue={initial.id_country ?? 'US'}
          />
          <Field
            label={t.customers.idExpiry}
            name="id_expiry"
            type="date"
            defaultValue={initial.id_expiry ?? ''}
          />
        </div>
      </Section>

      {/* Physical description & employment — pawn-only */}
      {hasPawn ? (
        <Section group="identification" tab={tab}
          label={t.customers.sectionPawnRequired}
          help={t.customers.sectionPawnRequiredHelp}
        >
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <label className="block space-y-1">
              <span className="text-sm font-medium text-foreground">
                {t.customers.heightFeet}
              </span>
              <input
                type="number"
                min={1}
                max={8}
                value={heightFeet}
                onChange={(e) => setHeightFeet(e.target.value)}
                className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium text-foreground">
                {t.customers.heightInches}
              </span>
              <input
                type="number"
                min={0}
                max={11}
                value={heightInches}
                onChange={(e) => setHeightInches(e.target.value)}
                className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
              />
            </label>
            <input type="hidden" name="height_inches" value={composedHeight} />
            <Field
              label={t.customers.weightLbs}
              name="weight_lbs"
              type="number"
              defaultValue={
                initial.weight_lbs != null ? String(initial.weight_lbs) : ''
              }
            />
            <Select
              label={t.customers.sex}
              name="sex"
              defaultValue={initial.sex ?? ''}
              error={fieldError?.('sex')}
              options={descriptionOptions(
                SEX_OPTIONS,
                t.customers.sexOptions,
                initial.sex,
              )}
            />
            <Select
              label={t.customers.hairColor}
              name="hair_color"
              defaultValue={initial.hair_color ?? ''}
              error={fieldError?.('hair_color')}
              options={descriptionOptions(
                HAIR_COLOR_OPTIONS,
                t.customers.hairColorOptions,
                initial.hair_color,
              )}
            />
            <Select
              label={t.customers.eyeColor}
              name="eye_color"
              defaultValue={initial.eye_color ?? ''}
              error={fieldError?.('eye_color')}
              options={descriptionOptions(
                EYE_COLOR_OPTIONS,
                t.customers.eyeColorOptions,
                initial.eye_color,
              )}
            />
            <Select
              label={t.customers.race}
              name="race"
              defaultValue={initial.race ?? ''}
              error={fieldError?.('race')}
              options={descriptionOptions(
                RACE_OPTIONS,
                t.customers.raceOptions,
                initial.race,
              )}
            />
            <Field
              label={t.customers.placeOfEmployment}
              name="place_of_employment"
              defaultValue={initial.place_of_employment ?? ''}
              className="md:col-span-2"
            />
          </div>
          <div className="mt-3">
            <Textarea
              label={t.customers.identifyingMarks}
              name="identifying_marks"
              rows={2}
              defaultValue={initial.identifying_marks ?? ''}
              help={t.customers.identifyingMarksHelp}
            />
          </div>
        </Section>
      ) : null}

      {/* Preferences */}
      <Section group="preferences" tab={tab} label={t.customers.sectionPreferences}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Select
            label={t.customers.commPreference}
            name="comm_preference"
            defaultValue={initial.comm_preference}
            error={fieldError?.('comm_preference')}
            options={[
              { value: 'sms', label: t.customers.commPrefSms },
              { value: 'email', label: t.customers.commPrefEmail },
              { value: 'whatsapp', label: t.customers.commPrefWhatsapp },
              { value: 'none', label: t.customers.commPrefNone },
            ]}
          />
          <Select
            label={t.customers.language}
            name="language"
            defaultValue={initial.language}
            error={fieldError?.('language')}
            options={[
              { value: 'en', label: t.lang.en },
              { value: 'es', label: t.lang.es },
            ]}
          />
        </div>
        <label className="mt-3 inline-flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            name="marketing_opt_in"
            value="on"
            defaultChecked={initial.marketing_opt_in}
            className="h-4 w-4 rounded border-border text-gold focus:ring-blue/10"
          />
          <span>{t.customers.marketingOptIn}</span>
        </label>
      </Section>

      {/* Staff-only */}
      <Section group="preferences" tab={tab} label={t.customers.sectionStaffOnly}>
        <Textarea
          label={t.customers.notes}
          name="notes"
          rows={3}
          defaultValue={initial.notes ?? ''}
          help={t.customers.notesHelp}
        />
        <div className="mt-3">
          <span className="block text-sm font-medium text-foreground">
            {t.customers.tags}
          </span>
          <p className="mb-1 text-xs text-muted">{t.customers.tagsHelp}</p>
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card p-2">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-xs text-foreground"
              >
                {tag}
                <button
                  type="button"
                  onClick={() => removeTag(tag)}
                  className="text-muted hover:text-foreground"
                  aria-label={`remove ${tag}`}
                >
                  ×
                </button>
              </span>
            ))}
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addTag()
                } else if (
                  e.key === 'Backspace' &&
                  !tagInput &&
                  tags.length > 0
                ) {
                  setTags(tags.slice(0, -1))
                }
              }}
              onBlur={addTag}
              className="min-w-[80px] flex-1 bg-transparent px-1 py-0.5 text-sm text-foreground outline-none"
            />
          </div>
          <input type="hidden" name="tags" value={tags.join(',')} />
        </div>
      </Section>
    </div>
  )
}

function Section({
  label,
  help,
  group,
  tab,
  children,
}: {
  label: string
  help?: string
  group: CustomerFormTab
  /** Set = tabbed layout: plain heading, hidden unless its tab is open. */
  tab?: CustomerFormTab
  children: React.ReactNode
}) {
  if (tab) {
    return (
      <fieldset data-tab={group} className={tab === group ? '' : 'hidden'}>
        <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
          {label}
        </legend>
        {help ? <p className="mb-2 text-xs text-muted">{help}</p> : null}
        <div className="mt-2">{children}</div>
      </fieldset>
    )
  }
  return (
    <fieldset data-tab={group} className="rounded-xl border border-border bg-card p-4">
      <legend className="px-1 text-sm font-semibold text-foreground">{label}</legend>
      {help ? <p className="mt-1 text-xs text-muted">{help}</p> : null}
      <div className="mt-2">{children}</div>
    </fieldset>
  )
}

function Field({
  label,
  name,
  required,
  type = 'text',
  defaultValue,
  placeholder,
  error,
  className,
}: {
  label: string
  name: string
  required?: boolean
  type?: string
  defaultValue?: string
  placeholder?: string
  error?: string
  className?: string
}) {
  return (
    <label className={`block space-y-1 ${className ?? ''}`}>
      <span className="text-sm font-medium text-foreground">{label}</span>
      <input
        type={type}
        name={name}
        required={required}
        defaultValue={defaultValue}
        placeholder={placeholder}
        className={`block w-full rounded-md border bg-card px-3 py-2 text-foreground focus:outline-none focus:ring-2 focus:ring-blue/10 ${
          error
            ? 'border-danger focus:border-danger'
            : 'border-border focus:border-blue'
        }`}
      />
      {error ? <span className="text-xs text-danger">{error}</span> : null}
    </label>
  )
}

function Select({
  label,
  name,
  defaultValue,
  options,
  error,
  className,
}: {
  label: string
  name: string
  defaultValue?: string
  options: ReadonlyArray<{ value: string; label: string }>
  error?: string
  className?: string
}) {
  return (
    <label className={`block space-y-1 ${className ?? ''}`}>
      <span className="text-sm font-medium text-foreground">{label}</span>
      <select
        name={name}
        defaultValue={defaultValue}
        className={`block w-full rounded-md border bg-card px-3 py-2 text-foreground focus:outline-none focus:ring-2 focus:ring-blue/10 ${
          error
            ? 'border-danger focus:border-danger'
            : 'border-border focus:border-blue'
        }`}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error ? <span className="text-xs text-danger">{error}</span> : null}
    </label>
  )
}

function Textarea({
  label,
  name,
  rows = 3,
  defaultValue,
  help,
}: {
  label: string
  name: string
  rows?: number
  defaultValue?: string
  help?: string
}) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <textarea
        name={name}
        rows={rows}
        defaultValue={defaultValue}
        className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
      />
      {help ? <span className="text-xs text-muted">{help}</span> : null}
    </label>
  )
}
