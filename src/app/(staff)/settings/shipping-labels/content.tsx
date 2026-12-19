'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import type { BoxPreset, LabelAddress, LabelFormat } from '@/lib/shipping/labels'
import { useLabelError } from '@/components/shipping/useLabelError'
import { saveLabelSettingsAction } from '../../pos/labels/actions'

type BoxDraft = { name: string; length: string; width: string; height: string }
const FROM_FIELDS = ['name', 'company', 'street1', 'street2', 'city', 'state', 'zip', 'phone'] as const

export default function ShippingLabelSettings({
  defaultMarkup,
  labelFormat,
  boxes,
  fromSaved,
  from,
}: {
  defaultMarkup: string
  labelFormat: LabelFormat
  boxes: BoxPreset[]
  fromSaved: LabelAddress
  /** What labels ship from now (the saved field, else the store's). */
  from: LabelAddress
}) {
  const { t } = useI18n()
  const x = t.shippingLabels
  const s = x.settings
  const router = useRouter()
  const errorText = useLabelError()
  const [pending, start] = useTransition()
  const [markup, setMarkup] = useState(defaultMarkup)
  const [format, setFormat] = useState<LabelFormat>(labelFormat)
  const [boxList, setBoxList] = useState<BoxDraft[]>(
    boxes.map((b) => ({ name: b.name, length: String(b.length), width: String(b.width), height: String(b.height) })),
  )
  const [fromDraft, setFromDraft] = useState<LabelAddress>(fromSaved)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  function save() {
    setMessage(null)
    start(async () => {
      const r = await saveLabelSettingsAction({ defaultMarkup: markup, labelFormat: format, boxPresets: boxList, from: fromDraft })
      if (!r.ok) return setMessage({ tone: 'error', text: errorText(r) })
      setMessage({ tone: 'ok', text: s.saved })
      router.refresh()
    })
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{s.title}</h1>
          <p className="mt-1 text-sm text-text-secondary">{s.subtitle}</p>
        </div>
        <Link href="/pos/labels" className={OUTLINE_BTN}>
          {x.title}
        </Link>
      </header>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <label className="block max-w-xs text-sm">
          <span className={LABEL}>{s.defaultMarkup}</span>
          <input className={INPUT} inputMode="decimal" value={markup} onChange={(e) => setMarkup(e.target.value)} />
        </label>
        <p className="text-xs text-muted">{s.defaultMarkupHint}</p>
        <label className="block max-w-xs text-sm">
          <span className={LABEL}>{s.format}</span>
          <select className={INPUT} value={format} onChange={(e) => setFormat(e.target.value === 'ZPL' ? 'ZPL' : 'PDF')}>
            <option value="PDF">{s.pdf}</option>
            <option value="ZPL">{s.zpl}</option>
          </select>
        </label>
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-base font-bold text-foreground">{s.boxes}</h2>
        <p className="text-xs text-muted">{s.boxesHint}</p>
        {boxList.map((b, i) => (
          <div key={i} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-6">
            <label className="col-span-2 block text-sm">
              <span className={LABEL}>{s.boxName}</span>
              <input className={INPUT} value={b.name} maxLength={60} onChange={(e) => setBoxList(boxList.map((v, j) => (j === i ? { ...v, name: e.target.value } : v)))} />
            </label>
            {(['length', 'width', 'height'] as const).map((k) => (
              <label key={k} className="block text-sm">
                <span className={LABEL}>{x.new[k]}</span>
                <input className={INPUT} inputMode="decimal" value={b[k]} onChange={(e) => setBoxList(boxList.map((v, j) => (j === i ? { ...v, [k]: e.target.value } : v)))} />
              </label>
            ))}
            <button type="button" onClick={() => setBoxList(boxList.filter((_, j) => j !== i))} className={`${OUTLINE_BTN} h-11`}>
              {s.remove}
            </button>
          </div>
        ))}
        {boxList.length < 30 && (
          <button type="button" onClick={() => setBoxList([...boxList, { name: '', length: '', width: '', height: '' }])} className={OUTLINE_BTN}>
            {s.addBox}
          </button>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-base font-bold text-foreground">{s.from}</h2>
        <p className="text-xs text-muted">{s.fromHint}</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {FROM_FIELDS.map((k) => (
            <label key={k} className="block text-sm">
              <span className={LABEL}>{x.address[k]}</span>
              <input
                className={INPUT}
                value={fromDraft[k]}
                placeholder={from[k]}
                maxLength={k === 'state' ? 2 : k === 'zip' ? 10 : 100}
                onChange={(e) => setFromDraft({ ...fromDraft, [k]: k === 'state' ? e.target.value.toUpperCase() : e.target.value })}
              />
            </label>
          ))}
        </div>
      </section>

      {message && (
        <p role={message.tone === 'error' ? 'alert' : 'status'} className={`text-sm ${message.tone === 'error' ? 'text-danger' : 'text-success'}`}>
          {message.text}
        </p>
      )}
      <button type="button" onClick={save} disabled={pending} className={`${PRIMARY_BTN} h-11`}>
        {s.save}
      </button>
    </div>
  )
}
