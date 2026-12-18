'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { BODY_MAX, NAME_MAX, campaignText, rateText } from '@/lib/campaigns/model'
import { nonGsmCharacters, smsParts } from '@/lib/campaigns/sms-parts'
import { fromTemplate, starterTemplates, type CampaignTemplate } from '@/lib/campaigns/templates'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { saveCampaignAction, saveTemplateAction } from './actions'

/** One language's words, and below it the text exactly as the customer gets it. */
export function WordsBox({
  label,
  value,
  onChange,
  language,
  storeName,
  rate,
  optional,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  language: 'en' | 'es'
  storeName: string
  rate: string | null
  optional?: boolean
}) {
  const { t } = useI18n()
  const c = t.textCampaigns
  const sent = value.trim() ? campaignText(value, language, storeName) : ''
  const parts = smsParts(sent)
  const odd = nonGsmCharacters(sent)
  return (
    <div className="space-y-2">
      <label className="block">
        <span className={`mb-1 block ${LABEL}`}>
          {label}
          {optional ? <span className="ml-1 normal-case tracking-normal text-muted">({c.optional})</span> : null}
        </span>
        <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={4} maxLength={BODY_MAX} className={`${INPUT} h-auto py-2`} />
      </label>
      {sent ? (
        <div className="space-y-1 rounded-md border border-border bg-background p-3">
          <p className={LABEL}>{c.asSent}</p>
          <p className="whitespace-pre-wrap text-sm text-foreground">{sent}</p>
          <p className="text-xs text-muted">
            {c.partsLine
              .replace('{parts}', String(parts.parts))
              .replace('{left}', String(parts.leftInPart))
              .replace('{cost}', rate ? rateText(parts.parts * Number(rate)) : '—')}
          </p>
          {parts.encoding === 'ucs2' ? <p className="text-xs text-warning">{c.ucs2.replace('{chars}', odd.join(' '))}</p> : null}
        </div>
      ) : null}
    </div>
  )
}

export function WordsEditor({
  id,
  initial,
  storeName,
  rate,
  ownTemplates,
}: {
  id: string | null
  initial: { name: string; bodyEn: string; bodyEs: string }
  storeName: string
  rate: string | null
  /** The store's own templates (patches/0316); Sol's starters are added here. undefined = no picker (null = could not be read: starters only). */
  ownTemplates?: CampaignTemplate[] | null
}) {
  const { t, lang } = useI18n()
  const templates = ownTemplates === undefined ? undefined : [...(ownTemplates ?? []), ...starterTemplates(lang)]
  const c = t.textCampaigns
  const router = useRouter()
  const [pending, start] = useTransition()
  const [form, setForm] = useState(initial)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [picked, setPicked] = useState('')
  const pick = (tid: string) => {
    setPicked(tid)
    const tpl = templates?.find((x) => x.id === tid)
    if (tpl) setForm(fromTemplate(tpl))
  }
  const saveAsTemplate = () => {
    setMsg(null)
    start(async () => {
      const r = await saveTemplateAction(null, form)
      setMsg(r.ok ? { ok: true, text: c.templates.savedAsTemplate } : { ok: false, text: r.error === 'not_found' ? c.templates.notFound : c.errors[r.error] })
      if (r.ok) router.refresh()
    })
  }
  const changed = form.name !== initial.name || form.bodyEn !== initial.bodyEn || form.bodyEs !== initial.bodyEs

  const save = () => {
    setMsg(null)
    start(async () => {
      const r = await saveCampaignAction(id, form)
      if (!r.ok) {
        setMsg({ ok: false, text: c.errors[r.error] })
        return
      }
      if (!id) router.push(`/campaigns/${r.id}`)
      else {
        setMsg({ ok: true, text: c.saved })
        router.refresh()
      }
    })
  }

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <h2 className="font-semibold text-foreground">{c.wordsTitle}</h2>
      {templates && templates.length ? (
        <label className="block">
          <span className={`mb-1 block ${LABEL}`}>{c.templates.pick}</span>
          <select value={picked} onChange={(e) => pick(e.target.value)} className={`${INPUT} max-w-md`}>
            <option value="">{c.templates.pickNone}</option>
            {templates.some((x) => !x.starter) ? (
              <optgroup label={c.templates.mine}>
                {templates.filter((x) => !x.starter).map((x) => (
                  <option key={x.id} value={x.id}>{x.name}</option>
                ))}
              </optgroup>
            ) : null}
            <optgroup label={c.templates.starters}>
              {templates.filter((x) => x.starter).map((x) => (
                <option key={x.id} value={x.id}>{x.name}</option>
              ))}
            </optgroup>
          </select>
          {id ? <span className="mt-1 block text-xs text-muted">{c.templates.replacesWords}</span> : null}
        </label>
      ) : null}
      <label className="block">
        <span className={`mb-1 block ${LABEL}`}>{c.name}</span>
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={NAME_MAX} placeholder={c.namePlaceholder} className={INPUT} />
        <span className="mt-1 block text-xs text-muted">{c.nameHelp}</span>
      </label>
      <div className="grid gap-4 lg:grid-cols-2">
        <WordsBox label={c.bodyEn} value={form.bodyEn} onChange={(v) => setForm({ ...form, bodyEn: v })} language="en" storeName={storeName} rate={rate} />
        <WordsBox label={c.bodyEs} value={form.bodyEs} onChange={(v) => setForm({ ...form, bodyEs: v })} language="es" storeName={storeName} rate={rate} optional />
      </div>
      <p className="text-xs text-muted">{c.wordsHelp}</p>
      {msg ? <p className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
      <button type="button" onClick={save} disabled={pending || !form.name.trim() || !form.bodyEn.trim() || (!!id && !changed)} className={`${PRIMARY_BTN} h-11`}>
        {pending ? c.saving : id ? c.save : c.createDraft}
      </button>
      {templates ? (
        <button type="button" onClick={saveAsTemplate} disabled={pending || !form.name.trim() || !form.bodyEn.trim()} className={`${OUTLINE_BTN} ml-2 h-11`}>
          {c.templates.saveAsTemplate}
        </button>
      ) : null}
    </section>
  )
}

