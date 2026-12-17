'use client'

import { useEffect, useState, useTransition } from 'react'
import { useI18n } from '@/lib/i18n/context'
import { CITY_LIMITS, ETHNICITIES, RACES, SEXES, type AnswerField, type BuyerAnswers } from '@/lib/ffl/buyer-checkin'
import type { PublicCheckin } from '@/lib/ffl/buyer-checkin-server'
import { submitBuyerCheckinAction } from './actions'

const INPUT = 'w-full rounded-xl border bg-card px-3 py-2.5 text-base text-foreground focus:border-blue focus:outline-none'
const LABEL = 'mb-1 block text-sm font-semibold text-foreground'

type Form = {
  last_name: string
  first_name: string
  middle_name: string
  street: string
  city: string
  state: string
  zip: string
  county: string
  in_city_limits: string
  born: 'us' | 'abroad'
  birth_city: string
  birth_state: string
  birth_country: string
  height_ft: string
  height_in: string
  weight_lbs: string
  sex: string
  birth_date: string
  ethnicity: string
  races: string[]
  citizen: 'usa' | 'other'
  citizen_country: string
}

const fromAnswers = (a: BuyerAnswers | null): Form => ({
  last_name: a?.last_name ?? '',
  first_name: a?.first_name ?? '',
  middle_name: a?.middle_name ?? '',
  street: a?.street ?? '',
  city: a?.city ?? '',
  state: a?.state ?? '',
  zip: a?.zip ?? '',
  county: a?.county ?? '',
  in_city_limits: a?.in_city_limits ?? '',
  born: a?.birth_country ? 'abroad' : 'us',
  birth_city: a?.birth_city ?? '',
  birth_state: a?.birth_state ?? '',
  birth_country: a?.birth_country ?? '',
  height_ft: a ? String(a.height_ft) : '',
  height_in: a ? String(a.height_in) : '',
  weight_lbs: a ? String(a.weight_lbs) : '',
  sex: a?.sex ?? '',
  birth_date: a?.birth_date ?? '',
  ethnicity: a?.ethnicity ?? '',
  races: a?.races ?? [],
  citizen: a && a.citizenship !== 'usa' ? 'other' : 'usa',
  citizen_country: a && a.citizenship !== 'usa' ? a.citizenship : '',
})

/** The buyer's page of a check-in link (patches/0298). */
export default function BuyerCheckinContent({ token, checkin }: { token: string; checkin: PublicCheckin | null }) {
  const { t, setLang } = useI18n()
  const p = t.buyerCheckin.page
  const [f, setF] = useState<Form>(() => fromAnswers(checkin?.answers ?? null))
  const [bad, setBad] = useState<Set<AnswerField>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(checkin?.submitted === true)
  const [pending, start] = useTransition()

  // The link was made in the customer's language.
  const language = checkin?.language
  useEffect(() => {
    if (language) setLang(language)
  }, [language, setLang])

  const shop = checkin?.shopName ?? ''
  const shell = (children: React.ReactNode) => (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 py-8">
      <div className="mb-4 flex justify-end gap-2 text-xs">
        <button type="button" className="font-semibold text-blue hover:underline" onClick={() => setLang('en')}>English</button>
        <span className="text-muted">·</span>
        <button type="button" className="font-semibold text-blue hover:underline" onClick={() => setLang('es')}>Español</button>
      </div>
      {children}
    </main>
  )

  if (!checkin) {
    return shell(
      <div className="rounded-xl border border-border bg-card p-6">
        <h1 className="font-display text-xl font-bold text-foreground">{p.notFoundTitle}</h1>
        <p className="mt-2 text-sm text-muted">{p.notFoundBody}</p>
      </div>,
    )
  }
  if (!checkin.mayFill) {
    return shell(
      <div className="rounded-xl border border-border bg-card p-6">
        <h1 className="font-display text-xl font-bold text-foreground">{p.closedTitle}</h1>
        <p className="mt-2 text-sm text-muted">{p.closedBody.replace('{shop}', shop)}</p>
      </div>,
    )
  }
  if (done) {
    return shell(
      <div className="rounded-xl border border-success/40 bg-success/10 p-6">
        <h1 className="font-display text-xl font-bold text-foreground">{p.thanksTitle.replace('{shop}', shop)}</h1>
        <p className="mt-2 text-sm text-foreground">{p.thanksBody}</p>
        <button type="button" className="mt-4 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground" onClick={() => setDone(false)}>
          {p.correct}
        </button>
      </div>,
    )
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }))
  const cls = (...fields: AnswerField[]) => `${INPUT} ${fields.some((x) => bad.has(x)) ? 'border-danger' : 'border-border'}`
  const group = (...fields: AnswerField[]) => (fields.some((x) => bad.has(x)) ? 'text-danger' : 'text-foreground')

  const submit = () => {
    setError(null)
    start(async () => {
      const r = await submitBuyerCheckinAction(token, {
        last_name: f.last_name,
        first_name: f.first_name,
        middle_name: f.middle_name,
        street: f.street,
        city: f.city,
        state: f.state,
        zip: f.zip,
        county: f.county,
        in_city_limits: f.in_city_limits,
        birth_city: f.born === 'us' ? f.birth_city : '',
        birth_state: f.born === 'us' ? f.birth_state : '',
        birth_country: f.born === 'abroad' ? f.birth_country : '',
        height_ft: f.height_ft,
        height_in: f.height_in,
        weight_lbs: f.weight_lbs,
        sex: f.sex,
        birth_date: f.birth_date,
        ethnicity: f.ethnicity,
        races: f.races,
        citizenship: f.citizen === 'usa' ? 'usa' : f.citizen_country,
      })
      if (r.ok) {
        setBad(new Set())
        setDone(true)
        window.scrollTo({ top: 0 })
        return
      }
      // Born abroad with no country comes back as the U.S. fields: mark the country.
      const fields = new Set(r.fields ?? [])
      if (f.born === 'abroad' && (fields.has('birth_city') || fields.has('birth_state'))) fields.add('birth_country')
      setBad(fields)
      setError(p.errors[r.error])
    })
  }

  const radio = (name: keyof Form, value: string, label: string) => (
    <label key={value} className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground">
      <input type="radio" name={name} checked={f[name] === value} onChange={() => set(name, value as never)} className="h-4 w-4" />
      {label}
    </label>
  )

  return shell(
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      noValidate
    >
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{p.title.replace('{shop}', shop)}</h1>
        <p className="mt-2 text-sm text-foreground">{p.intro}</p>
        <p className="mt-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground">{p.notForm}</p>
        <p className="mt-2 text-xs text-muted">{p.who.replace('{shop}', shop)}</p>
      </header>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-base font-bold text-foreground">{p.nameSection}</legend>
        <label className="block"><span className={LABEL}>{p.last_name}</span><input className={cls('last_name')} value={f.last_name} autoComplete="family-name" maxLength={60} onChange={(e) => set('last_name', e.target.value)} /></label>
        <label className="block"><span className={LABEL}>{p.first_name}</span><input className={cls('first_name')} value={f.first_name} autoComplete="given-name" maxLength={60} onChange={(e) => set('first_name', e.target.value)} /></label>
        <label className="block"><span className={LABEL}>{p.middle_name}</span><input className={cls('middle_name')} value={f.middle_name} autoComplete="additional-name" maxLength={60} onChange={(e) => set('middle_name', e.target.value)} /></label>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-base font-bold text-foreground">{p.addressSection}</legend>
        <label className="block"><span className={LABEL}>{p.street}</span><input className={cls('street')} value={f.street} autoComplete="address-line1" maxLength={120} onChange={(e) => set('street', e.target.value)} /></label>
        <label className="block"><span className={LABEL}>{p.city}</span><input className={cls('city')} value={f.city} autoComplete="address-level2" maxLength={80} onChange={(e) => set('city', e.target.value)} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className={LABEL}>{p.state}</span><input className={cls('state')} value={f.state} autoComplete="address-level1" maxLength={2} placeholder={p.twoLetters} onChange={(e) => set('state', e.target.value.toUpperCase())} /></label>
          <label className="block"><span className={LABEL}>{p.zip}</span><input className={cls('zip')} value={f.zip} autoComplete="postal-code" inputMode="numeric" maxLength={10} onChange={(e) => set('zip', e.target.value)} /></label>
        </div>
        <label className="block"><span className={LABEL}>{p.county}</span><input className={cls('county')} value={f.county} maxLength={80} onChange={(e) => set('county', e.target.value)} /></label>
        <div>
          <span className={`${LABEL} ${group('in_city_limits')}`}>{p.in_city_limits}</span>
          <div className="flex flex-wrap gap-2">{CITY_LIMITS.map((v) => radio('in_city_limits', v, p.cityLimits[v]))}</div>
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-base font-bold text-foreground">{p.birthSection}</legend>
        <div>
          <span className={LABEL}>{p.bornIn}</span>
          <div className="flex flex-wrap gap-2">
            {radio('born', 'us', p.bornUs)}
            {radio('born', 'abroad', p.bornAbroad)}
          </div>
        </div>
        {f.born === 'us' ? (
          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-2 block"><span className={LABEL}>{p.birth_city}</span><input className={cls('birth_city')} value={f.birth_city} maxLength={80} onChange={(e) => set('birth_city', e.target.value)} /></label>
            <label className="block"><span className={LABEL}>{p.birth_state}</span><input className={cls('birth_state')} value={f.birth_state} maxLength={2} placeholder={p.twoLetters} onChange={(e) => set('birth_state', e.target.value.toUpperCase())} /></label>
          </div>
        ) : (
          <label className="block"><span className={LABEL}>{p.birth_country}</span><input className={cls('birth_country')} value={f.birth_country} maxLength={80} onChange={(e) => set('birth_country', e.target.value)} /></label>
        )}
        <label className="block"><span className={LABEL}>{p.birth_date}</span><input type="date" className={cls('birth_date')} value={f.birth_date} autoComplete="bday" onChange={(e) => set('birth_date', e.target.value)} /></label>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-base font-bold text-foreground">{p.bodySection}</legend>
        <div>
          <span className={LABEL}>{p.height}</span>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex items-center gap-2"><input className={cls('height_ft')} value={f.height_ft} inputMode="numeric" maxLength={1} aria-label={`${p.height} (${p.feet})`} onChange={(e) => set('height_ft', e.target.value)} /><span className="text-sm text-muted">{p.feet}</span></label>
            <label className="flex items-center gap-2"><input className={cls('height_in')} value={f.height_in} inputMode="numeric" maxLength={2} aria-label={`${p.height} (${p.inches})`} onChange={(e) => set('height_in', e.target.value)} /><span className="text-sm text-muted">{p.inches}</span></label>
          </div>
        </div>
        <label className="block"><span className={LABEL}>{p.weight_lbs}</span><input className={cls('weight_lbs')} value={f.weight_lbs} inputMode="numeric" maxLength={3} onChange={(e) => set('weight_lbs', e.target.value)} /></label>
        <div>
          <span className={`${LABEL} ${group('sex')}`}>{p.sex}</span>
          <div className="flex flex-wrap gap-2">{SEXES.map((v) => radio('sex', v, p.sexes[v]))}</div>
        </div>
        <div>
          <span className={`${LABEL} ${group('ethnicity')}`}>{p.ethnicity}</span>
          <div className="flex flex-wrap gap-2">{ETHNICITIES.map((v) => radio('ethnicity', v, p.ethnicities[v]))}</div>
        </div>
        <div>
          <span className={`${LABEL} ${group('races')}`}>{p.races}</span>
          <div className="grid gap-2">
            {RACES.map((v) => (
              <label key={v} className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={f.races.includes(v)}
                  onChange={(e) => set('races', e.target.checked ? [...f.races, v] : f.races.filter((x) => x !== v))}
                />
                {p.raceNames[v]}
              </label>
            ))}
          </div>
        </div>
        <div>
          <span className={`${LABEL} ${group('citizenship')}`}>{p.citizenship}</span>
          <div className="flex flex-wrap gap-2">
            {radio('citizen', 'usa', p.citizenUs)}
            {radio('citizen', 'other', p.citizenOther)}
          </div>
          {f.citizen === 'other' ? (
            <label className="mt-2 block"><span className={LABEL}>{p.citizenCountry}</span><input className={cls('citizenship')} value={f.citizen_country} maxLength={80} onChange={(e) => set('citizen_country', e.target.value)} /></label>
          ) : null}
        </div>
      </fieldset>

      {error ? <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p> : null}
      <button type="submit" disabled={pending} className="w-full rounded-xl bg-gold px-4 py-3 text-base font-bold text-navy hover:bg-gold-2 disabled:opacity-50">
        {pending ? p.sending : p.submit}
      </button>
    </form>,
  )
}
