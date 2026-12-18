'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import type { VoiceAdminView } from '@/lib/voice/calls-server'
import { INPUT, LABEL, PRIMARY_BTN } from '@/lib/ui/ledger'
import { saveVoiceAnsweringAction } from '@/app/(admin)/admin/tenants/[id]/actions'

/** Admin > Tenants > the store > Modules: AI phone answering through Retell (patches/0317). */
export function VoiceAnsweringPanel({ tenantId, view }: { tenantId: string; view: VoiceAdminView }) {
  const { t } = useI18n()
  const v = t.adminVoice
  const router = useRouter()
  const [pending, start] = useTransition()
  const [enabled, setEnabled] = useState(view.enabled)
  const [agentId, setAgentId] = useState(view.agentId ?? '')
  const [number, setNumber] = useState(view.number ?? '')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const save = () =>
    start(async () => {
      const r = await saveVoiceAnsweringAction(tenantId, { enabled, agentId, number })
      setMsg(r.ok ? { ok: true, text: v.saved } : { ok: false, text: (v.errors as Record<string, string>)[r.error] ?? v.errors.failed })
      if (r.ok) router.refresh()
    })
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div>
        <h2 className="font-semibold text-foreground">{v.title}</h2>
        <p className="mt-1 text-sm text-muted">{v.help}</p>
      </div>
      {!view.keySet ? <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">{v.noKey}</p> : null}
      <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4 accent-gold" />
        {v.enabled}
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={`mb-1 block ${LABEL}`}>{v.agentId}</span>
          <input value={agentId} onChange={(e) => setAgentId(e.target.value)} maxLength={100} className={`${INPUT} font-mono`} placeholder="agent_…" />
        </label>
        <label className="block">
          <span className={`mb-1 block ${LABEL}`}>{v.number}</span>
          <input value={number} onChange={(e) => setNumber(e.target.value)} maxLength={20} className={`${INPUT} font-mono`} placeholder="+1 813 555 0100" />
        </label>
      </div>
      <div className="space-y-1 text-sm">
        <p className={LABEL}>{v.webhook}</p>
        <p className="break-all rounded-md border border-border bg-background p-2 font-mono text-xs text-foreground">{view.webhookUrl}</p>
      </div>
      <ol className="list-decimal space-y-1 pl-5 text-xs text-muted">
        {v.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {msg ? <p role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
      <button type="button" onClick={save} disabled={pending} className={`${PRIMARY_BTN} h-11`}>
        {v.save}
      </button>
    </section>
  )
}
