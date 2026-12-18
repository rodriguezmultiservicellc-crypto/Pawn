'use client'

import { useMemo, useState, useTransition } from 'react'
import { ImportedLoanHoldCard } from '@/components/settings/ImportedLoanHoldCard'
import { TextInboxSwitch } from '@/components/settings/TextInboxSwitch'
import { WhatsappCard, type WhatsappView } from '@/components/settings/WhatsappCard'
import Link from 'next/link'
import {
  ArrowLeft,
  ChatCircleText,
  EnvelopeSimple,
  Gear,
  PaperPlaneTilt,
  Timer,
  WhatsappLogo,
} from '@phosphor-icons/react'
import { AutomationsPanel } from '@/components/comms/AutomationsPanel'
import type { AutomationConfig } from '@/lib/comms/automations'
import { useI18n } from '@/lib/i18n/context'
import { CredsForm } from '@/components/comms/CredsForm'
import { TemplateEditor } from '@/components/comms/TemplateEditor'
import { TestSendDialog } from '@/components/comms/TestSendDialog'
import {
  saveAutomationAction,
  testSendTemplateAction,
  toggleMessageTemplateAction,
  updateCommsSettingsAction,
  updateMessageTemplateAction,
  type ActionResult,
} from './actions'
import type { MessageChannel, MessageKind } from '@/types/database-aliases'

export type CommsSettingsView = {
  twilio_account_sid: string | null
  twilio_auth_token_set: boolean
  twilio_sms_from: string | null
  twilio_messaging_service_sid: string | null
  resend_api_key_set: boolean
  resend_from_email: string | null
  resend_from_name: string | null
}

export type TemplateRowView = {
  id: string
  kind: MessageKind
  language: 'en' | 'es'
  channel: MessageChannel
  subject: string | null
  body: string
  is_enabled: boolean
}

const KIND_ORDER: MessageKind[] = [
  'loan_maturity_t7',
  'loan_maturity_t1',
  'loan_due_today',
  'loan_overdue_t1',
  'loan_overdue_t7',
  'loan_final_notice',
  'repair_ready',
  'repair_pickup_reminder',
  'repair_quote',
  'repair_tracking_link',
  'pawn_tracking_link',
  'custom_quote_link',
  'layaway_tracking_link',
  'layaway_payment_due',
  'layaway_overdue',
  'layaway_completed',
  'appointment_reminder',
  'birthday_greeting',
  'dormant_winback',
  'forfeiture_winback',
  'redemption_thankyou',
  'custom',
]

export default function CommunicationsContent({
  settings,
  templates,
  automations,
  marketingOptInCount,
  importHold,
  textInbox,
  whatsapp,
  billing,
}: {
  settings: CommsSettingsView
  templates: TemplateRowView[]
  automations: AutomationConfig[]
  marketingOptInCount: number
  /** Imported pawn tickets and their automatic-message hold (patches/0182); null = none imported. */
  importHold: { held: boolean; importedCount: number; canChange: boolean } | null
  /** Two-way texting (patches/0296): on for this store, and may this person switch it. */
  textInbox: { enabled: boolean; isOwner: boolean }
  /** WhatsApp through Kapso (rule 80). */
  whatsapp: WhatsappView
  /** The two-way texting add-on: monthly cents (null = not priced) and whether the store pays nothing (comp). */
  billing: { twoWayCents: number | null; comp: boolean }
}) {
  const { t } = useI18n()
  const [editing, setEditing] = useState<TemplateRowView | null>(null)
  const [testing, setTesting] = useState<TemplateRowView | null>(null)

  const grouped = useMemo(() => {
    const map = new Map<MessageKind, TemplateRowView[]>()
    for (const tpl of templates) {
      const arr = map.get(tpl.kind) ?? []
      arr.push(tpl)
      map.set(tpl.kind, arr)
    }
    return map
  }, [templates])

  return (
    <div className="space-y-8">
      <div>
        <Link
          href="/settings"
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft size={14} weight="bold" />
          {t.common.backToSettings}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold text-foreground">
          {t.comms.settingsTitle}
        </h1>
        <p className="mt-1 text-sm text-muted">{t.comms.settingsSubtitle}</p>
      </div>

      <section className="space-y-3">
        <header className="flex items-center gap-2">
          <Gear size={16} weight="regular" className="text-muted" />
          <h2 className="text-lg font-semibold text-foreground">
            {t.comms.credsHeader}
          </h2>
        </header>
        <CredsForm settings={settings} action={updateCommsSettingsAction} />
      </section>

      <TextInboxSwitch enabled={textInbox.enabled} isOwner={textInbox.isOwner} billing={billing} />

      <WhatsappCard view={whatsapp} isOwner={textInbox.isOwner} billing={billing} twoWayOn={textInbox.enabled} />

      {importHold ? (
        <ImportedLoanHoldCard
          held={importHold.held}
          importedCount={importHold.importedCount}
          canChange={importHold.canChange}
        />
      ) : null}

      <section className="space-y-3">
        <header className="flex items-center gap-2">
          <Timer size={16} weight="regular" className="text-muted" />
          <h2 className="text-lg font-semibold text-foreground">
            {t.comms.automations.title}
          </h2>
        </header>
        <AutomationsPanel
          configs={automations}
          marketingOptInCount={marketingOptInCount}
          action={saveAutomationAction}
        />
      </section>

      <section className="space-y-3">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <PaperPlaneTilt size={16} weight="regular" className="text-muted" />
            <h2 className="text-lg font-semibold text-foreground">
              {t.comms.templatesHeader}
            </h2>
          </div>
        </header>

        {templates.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card p-6 text-center text-sm text-muted">
            {t.comms.templatesEmpty}
          </div>
        ) : (
          <div className="space-y-4">
            {KIND_ORDER.filter((k) => grouped.has(k)).map((k) => (
              <KindGroup
                key={k}
                kind={k}
                rows={grouped.get(k) ?? []}
                onEdit={(row) => setEditing(row)}
                onTest={(row) => setTesting(row)}
              />
            ))}
          </div>
        )}
      </section>

      {editing ? (
        <TemplateEditor
          template={editing}
          onClose={() => setEditing(null)}
          action={updateMessageTemplateAction}
        />
      ) : null}

      {testing ? (
        <TestSendDialog
          template={testing}
          onClose={() => setTesting(null)}
          action={testSendTemplateAction}
        />
      ) : null}
    </div>
  )
}

function KindGroup({
  kind,
  rows,
  onEdit,
  onTest,
}: {
  kind: MessageKind
  rows: TemplateRowView[]
  onEdit: (r: TemplateRowView) => void
  onTest: (r: TemplateRowView) => void
}) {
  const { t } = useI18n()
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <header className="flex items-center justify-between border-b border-border px-4 py-2">
        <div>
          <div className="text-sm font-semibold text-foreground">
            {t.comms.kindLabels[kind]}
          </div>
          <div className="text-xs text-muted">
            {t.comms.kindDescriptions[kind]}
          </div>
        </div>
      </header>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <th className="px-4 py-2">{t.comms.tableLanguage}</th>
            <th className="px-4 py-2">{t.comms.tableChannel}</th>
            <th className="px-4 py-2">{t.comms.tablePreview}</th>
            <th className="px-4 py-2 text-right">{t.comms.tableEnabled}</th>
            <th className="px-4 py-2 text-right">{t.common.actions}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-border last:border-0">
              <td className="px-4 py-2 text-foreground">{r.language === 'en' ? 'EN' : 'ES'}</td>
              <td className="px-4 py-2">
                <ChannelBadge channel={r.channel} />
              </td>
              <td className="px-4 py-2 text-muted">
                <span className="line-clamp-1">{r.body.slice(0, 100)}</span>
              </td>
              <td className="px-4 py-2 text-right">
                <ToggleEnabled row={r} />
              </td>
              <td className="px-4 py-2 text-right">
                <button
                  type="button"
                  onClick={() => onTest(r)}
                  className="mr-2 rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground hover:bg-background hover:text-foreground"
                >
                  {t.comms.actionTest}
                </button>
                <button
                  type="button"
                  onClick={() => onEdit(r)}
                  className="rounded-md bg-navy/90 px-2 py-1 text-xs font-medium text-white hover:bg-navy"
                >
                  {t.common.edit}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ChannelBadge({ channel }: { channel: MessageChannel }) {
  const { t } = useI18n()
  const meta: Record<MessageChannel, { icon: React.ReactNode; label: string; tone: string }> = {
    sms: {
      icon: <ChatCircleText size={12} weight="bold" />,
      label: t.comms.channelSms,
      tone: 'border-success/30 bg-success/5 text-success-deep',
    },
    whatsapp: {
      icon: <WhatsappLogo size={12} weight="bold" />,
      label: t.comms.channelWhatsapp,
      tone: 'border-success/30 bg-success/5 text-success-deep',
    },
    email: {
      icon: <EnvelopeSimple size={12} weight="bold" />,
      label: t.comms.channelEmail,
      tone: 'border-border bg-background text-foreground',
    },
  }
  const m = meta[channel]
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs ${m.tone}`}
    >
      {m.icon}
      {m.label}
    </span>
  )
}

function ToggleEnabled({ row }: { row: TemplateRowView }) {
  const { t } = useI18n()
  const [pending, startTransition] = useTransition()
  const [enabled, setEnabled] = useState(row.is_enabled)
  return (
    <button
      type="button"
      onClick={() => {
        const next = !enabled
        setEnabled(next)
        const fd = new FormData()
        fd.set('id', row.id)
        if (next) fd.set('is_enabled', 'on')
        startTransition(async () => {
          const res: ActionResult = await toggleMessageTemplateAction(null, fd)
          if ('error' in res) setEnabled(!next) // revert on failure
        })
      }}
      disabled={pending}
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs ${
        enabled
          ? 'bg-success/10 text-success-deep'
          : 'bg-background text-muted'
      }`}
    >
      {enabled ? t.common.yes : t.common.no}
    </button>
  )
}
