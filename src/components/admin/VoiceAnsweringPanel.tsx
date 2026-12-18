'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import type { VoiceAdminView } from '@/lib/voice/calls-server'
import { DAY_KEYS, TRANSFER_RULES_MAX, type DayKey } from '@/lib/voice/transfer-schedule'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { pushVoiceAgentAction, saveVoiceAnsweringAction } from '@/app/(admin)/admin/tenants/[id]/actions'

type RuleRow = { days: DayKey[]; from: string; to: string; number: string }

/** Admin > Tenants > the store > Modules: AI phone answering through Retell (patches/0317, 0319, 0320). */
export function VoiceAnsweringPanel({ tenantId, view }: { tenantId: string; view: VoiceAdminView }) {
  const { t } = useI18n()
  const v = t.adminVoice
  const router = useRouter()
  const [pending, start] = useTransition()
  const [enabled, setEnabled] = useState(view.enabled)
  const [agentId, setAgentId] = useState(view.agentId ?? '')
  const [number, setNumber] = useState(view.number ?? '')
  const [transferNumber, setTransferNumber] = useState(view.transferNumber ?? '')
  const [rules, setRules] = useState<RuleRow[]>(view.schedule.map((r) => ({ ...r, days: [...r.days] })))
  const setRule = (i: number, patch: Partial<RuleRow>) => setRules((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [prompt, setPrompt] = useState(view.prompt ?? view.defaultPrompt)
  const [pushMsg, setPushMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const push = () =>
    start(async () => {
      setPushMsg(null)
      const r = await pushVoiceAgentAction(tenantId, prompt)
      if (r.ok) setPushMsg({ ok: true, text: r.numberLinked ? v.pushed : v.pushedNoNumber })
      else if (r.error === 'retell') setPushMsg({ ok: false, text: v.pushFailed.replace('{step}', (v.steps2 as Record<string, string>)[r.step] ?? r.step).replace('{detail}', r.detail) })
      else setPushMsg({ ok: false, text: (v.pushErrors as Record<string, string>)[r.error] ?? v.errors.failed })
      if (r.ok) router.refresh()
    })
  const save = () =>
    start(async () => {
      const r = await saveVoiceAnsweringAction(tenantId, { enabled, agentId, number, transferNumber, schedule: rules })
      setMsg(
        r.ok
          ? { ok: true, text: v.saved }
          : {
              ok: false,
              text: ((v.errors as Record<string, string>)[r.error] ?? v.errors.failed).replace('{row}', 'row' in r ? String(r.row) : ''),
            },
      )
      if (r.ok) router.refresh()
    })
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div>
        <h2 className="font-semibold text-foreground">{v.title}</h2>
        <p className="mt-1 text-sm text-muted">{v.help}</p>
      </div>
      {!view.keySet ? <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">{v.noKey}</p> : null}
      {!view.webhookKeySet ? <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">{v.noWebhookKey}</p> : null}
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
        <label className="block sm:col-span-2">
          <span className={`mb-1 block ${LABEL}`}>{v.transferNumber}</span>
          <input value={transferNumber} onChange={(e) => setTransferNumber(e.target.value)} maxLength={20} className={`${INPUT} font-mono`} placeholder={view.storePhone ?? '+1 813 555 0100'} />
          <span className="mt-1 block text-xs text-muted">
            {view.storePhone ? v.transferHelp.replace('{phone}', view.storePhone) : v.transferHelpNoPhone}
          </span>
        </label>
      </div>
      <div className="space-y-2">
        <p className={LABEL}>{v.scheduleTitle}</p>
        <p className="text-xs text-muted">{v.scheduleHelp.replace('{tz}', view.timezone)}</p>
        {rules.map((r, i) => (
          <div key={i} className="space-y-2 rounded-md border border-border bg-background p-3">
            <div className="flex flex-wrap gap-3">
              {DAY_KEYS.map((d) => (
                <label key={d} className="flex items-center gap-1 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={r.days.includes(d)}
                    onChange={(e) => setRule(i, { days: e.target.checked ? DAY_KEYS.filter((k) => k === d || r.days.includes(k)) : r.days.filter((k) => k !== d) })}
                    className="h-4 w-4 accent-gold"
                  />
                  {v.days[d]}
                </label>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-[auto_auto_1fr_auto] sm:items-end">
              <label className="block">
                <span className={`mb-1 block ${LABEL}`}>{v.from}</span>
                <input type="time" value={r.from} onChange={(e) => setRule(i, { from: e.target.value })} className={INPUT} />
              </label>
              <label className="block">
                <span className={`mb-1 block ${LABEL}`}>{v.to}</span>
                <input type="time" value={r.to} onChange={(e) => setRule(i, { to: e.target.value })} className={INPUT} />
              </label>
              <label className="block">
                <span className={`mb-1 block ${LABEL}`}>{v.ruleNumber}</span>
                <input value={r.number} onChange={(e) => setRule(i, { number: e.target.value })} maxLength={20} className={`${INPUT} font-mono`} placeholder="+1 813 555 0100" />
              </label>
              <button type="button" onClick={() => setRules((rs) => rs.filter((_, j) => j !== i))} className={`${OUTLINE_BTN} h-11`}>
                {v.removeRule}
              </button>
            </div>
          </div>
        ))}
        {rules.length < TRANSFER_RULES_MAX ? (
          <button
            type="button"
            onClick={() => setRules((rs) => [...rs, { days: ['mon', 'tue', 'wed', 'thu', 'fri'], from: '09:00', to: '18:00', number: '' }])}
            className={`${OUTLINE_BTN} h-11`}
          >
            {v.addRule}
          </button>
        ) : null}
      </div>
      {view.hasRepair ? <p className="rounded-md border border-border bg-background p-3 text-xs text-muted">{v.repairLookup}</p> : null}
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

      <div className="space-y-2 border-t border-border pt-4">
        <h3 className="font-semibold text-foreground">{v.promptTitle}</h3>
        <p className="text-xs text-muted">{v.promptHelp}</p>
        {view.profileUpdatedAt ? (
          <p className="rounded-md border border-border bg-background p-2 text-xs text-foreground">
            {v.profileUpdated.replace('{when}', new Date(view.profileUpdatedAt).toLocaleString())}
          </p>
        ) : null}
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={16} maxLength={30000} className={`${INPUT} h-auto py-2 font-mono text-xs`} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={push} disabled={pending || !view.agentId || !view.keySet} className={`${PRIMARY_BTN} h-11`}>
            {v.push}
          </button>
          <button type="button" onClick={() => setPrompt(view.defaultPrompt)} disabled={pending} className={`${OUTLINE_BTN} h-11`}>
            {v.refill}
          </button>
          {view.pushedAt ? <span className="text-xs text-muted">{v.lastPushed.replace('{when}', new Date(view.pushedAt).toLocaleString())}</span> : null}
        </div>
        {!view.agentId ? <p className="text-xs text-muted">{v.needAgent}</p> : null}
        {pushMsg ? <p role="status" className={`text-sm ${pushMsg.ok ? 'text-success' : 'text-danger'}`}>{pushMsg.text}</p> : null}
      </div>
    </section>
  )
}
