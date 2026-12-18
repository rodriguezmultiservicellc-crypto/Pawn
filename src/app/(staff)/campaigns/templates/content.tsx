'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { NAME_MAX } from '@/lib/campaigns/model'
import { fromTemplate, starterTemplates, type CampaignTemplate } from '@/lib/campaigns/templates'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { removeTemplateAction, saveTemplateAction } from '../actions'
import { WordsBox } from '../words-editor'

type Form = { name: string; bodyEn: string; bodyEs: string }

/** Messaging > Campaigns > Templates (patches/0316). */
export default function TemplatesContent({ own, storeName, rate }: { own: CampaignTemplate[] | null; storeName: string; rate: string | null }) {
  const { t, lang } = useI18n()
  const c = t.textCampaigns
  const tp = c.templates
  const router = useRouter()
  const [pending, start] = useTransition()
  // null = no form; '' = a new template; an id = editing that one.
  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState<Form>({ name: '', bodyEn: '', bodyEs: '' })
  const [removing, setRemoving] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const open = (id: string, f: Form) => {
    setEditing(id)
    setForm(f)
    setMsg(null)
  }
  const save = () =>
    start(async () => {
      const r = await saveTemplateAction(editing ? editing : null, form)
      if (!r.ok) {
        setMsg({ ok: false, text: r.error === 'not_found' ? tp.notFound : c.errors[r.error] })
        return
      }
      setMsg({ ok: true, text: tp.saved })
      setEditing(null)
      router.refresh()
    })
  const remove = (id: string) =>
    start(async () => {
      const r = await removeTemplateAction(id)
      setMsg(r.ok ? { ok: true, text: tp.removed } : { ok: false, text: r.error === 'not_found' ? tp.notFound : c.errors.failed })
      setRemoving(null)
      if (r.ok) router.refresh()
    })

  const formBox = (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <label className="block">
        <span className={`mb-1 block ${LABEL}`}>{tp.nameLabel}</span>
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={NAME_MAX} className={INPUT} />
      </label>
      <div className="grid gap-4 lg:grid-cols-2">
        <WordsBox label={c.bodyEn} value={form.bodyEn} onChange={(v) => setForm({ ...form, bodyEn: v })} language="en" storeName={storeName} rate={rate} />
        <WordsBox label={c.bodyEs} value={form.bodyEs} onChange={(v) => setForm({ ...form, bodyEs: v })} language="es" storeName={storeName} rate={rate} optional />
      </div>
      <p className="text-xs text-muted">{c.wordsHelp}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={pending || !form.name.trim() || !form.bodyEn.trim()} className={`${PRIMARY_BTN} h-11`}>
          {pending ? c.saving : c.save}
        </button>
        <button type="button" onClick={() => setEditing(null)} disabled={pending} className={`${OUTLINE_BTN} h-11`}>
          {tp.cancel}
        </button>
      </div>
    </section>
  )

  const card = (x: CampaignTemplate) => (
    <li key={x.id} className="space-y-2 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold text-foreground">{x.name}</h3>
        <div className="flex flex-wrap gap-2">
          <Link href={`/campaigns/new?template=${encodeURIComponent(x.id)}`} className={PRIMARY_BTN}>
            {tp.use}
          </Link>
          {x.starter ? (
            <button type="button" onClick={() => open('', fromTemplate(x))} className={OUTLINE_BTN}>
              {tp.copyToMine}
            </button>
          ) : (
            <>
              <button type="button" onClick={() => open(x.id, fromTemplate(x))} className={OUTLINE_BTN}>
                {tp.edit}
              </button>
              {removing === x.id ? (
                <button type="button" disabled={pending} onClick={() => remove(x.id)} className={`${OUTLINE_BTN} border-danger text-danger`}>
                  {tp.confirmRemove}
                </button>
              ) : (
                <button type="button" onClick={() => setRemoving(x.id)} className={OUTLINE_BTN}>
                  {tp.remove}
                </button>
              )}
            </>
          )}
        </div>
      </div>
      <p className="whitespace-pre-wrap text-sm text-foreground">
        <span className="mr-1 text-xs font-semibold text-muted">EN</span>
        {x.bodyEn}
      </p>
      {x.bodyEs ? (
        <p className="whitespace-pre-wrap text-sm text-foreground">
          <span className="mr-1 text-xs font-semibold text-muted">ES</span>
          {x.bodyEs}
        </p>
      ) : null}
      {editing === x.id && !x.starter ? formBox : null}
    </li>
  )

  return (
    <div className="max-w-5xl space-y-6">
      <Link href="/campaigns" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" /> {c.title}
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h1 className="font-display text-2xl font-bold text-navy">{tp.title}</h1>
          <p className="mt-1 text-sm text-text-secondary">{tp.subtitle}</p>
        </div>
        <button type="button" onClick={() => open('', { name: '', bodyEn: '', bodyEs: '' })} className={`${PRIMARY_BTN} h-11`}>
          <Plus size={14} weight="bold" />
          {tp.add}
        </button>
      </header>
      {msg ? (
        <p role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
          {msg.text}
        </p>
      ) : null}
      {editing === '' ? formBox : null}

      <section className="space-y-2">
        <h2 className="font-semibold text-foreground">{tp.mine}</h2>
        {own === null ? (
          <p className="rounded-xl border border-border bg-card p-6 text-sm text-danger">{c.loadFailed}</p>
        ) : own.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted">{tp.noneMine}</p>
        ) : (
          <ul className="space-y-3">{own.map(card)}</ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold text-foreground">{tp.starters}</h2>
        <ul className="space-y-3">{starterTemplates(lang).map(card)}</ul>
      </section>
    </div>
  )
}
