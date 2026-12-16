'use client'

import { purityText } from '@/lib/spot-prices/purity'
import { useRef, useState, useTransition } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowLeft,
  CashRegister,
  CheckCircle,
  Gift,
  Image as ImageIcon,
  Lock,
  LockOpen,
  Printer,
  Translate,
  Prohibit,
  Warning,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { loanStatusLabel } from '@/lib/pawn/loan-status-label'
import { PayoffCalculator } from '@/components/pawn/PayoffCalculator'
import { RecordPaymentDialog } from '@/components/pawn/RecordPaymentDialog'
import { FreeTimeDialog } from '@/components/pawn/FreeTimeDialog'
import { ForfeitConfirmDialog } from '@/components/pawn/ForfeitConfirmDialog'
import { VoidLoanDialog } from '@/components/pawn/VoidLoanDialog'
import { VoidPaymentDialog } from '@/components/pawn/VoidPaymentDialog'
import { RedeemConfirmDialog } from '@/components/pawn/RedeemConfirmDialog'
import { SendReminderDialog } from '@/components/comms/SendReminderDialog'
import { ReceiptFormatDialog } from '@/components/pos/PrintReceiptDialog'
import PrintTagsMenu from '@/components/labels/PrintTagsMenu'
import type { TemplateChoice } from '@/lib/labels/templates'
import { manualSendAction } from '@/app/(staff)/settings/communications/actions'
import {
  forfeitLoanAction,
  giveFreeTimeAction,
  printTicketAction,
  recordPaymentAction,
  redeemLoanAction,
  startPaymentOnReaderAction,
  voidFreeTimeAction,
  voidLoanAction,
  voidPaymentAction,
  type ActionResult,
} from './actions'
import { daysBetween, type ChargeModel, type PayoffResult } from '@/lib/pawn/math'
import { undoneEventIds } from '@/lib/pawn/payment-void'
import { mergePaymentMoves } from '@/lib/pawn/event-log'
import { PaymentHistoryPanel } from '@/components/pawn/PaymentHistoryPanel'
import { PhotoViewer } from '@/components/uploads/PhotoViewer'
import { FOCUS } from '@/lib/ui/ledger'
import { CustomerLinkPanel } from '@/components/comms/CustomerLinkPanel'
import { ensurePawnLinkAction, newPawnLinkAction, revokePawnLinkAction, sendPawnLinkAction } from './link-actions'
import type {
  InventoryCategory,
  LoanEventType,
  LoanStatus,
  MetalType,
  PaymentMethod,
} from '@/types/database-aliases'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import RfidTagControl from '@/components/rfid/RfidTagControl'
import type { ItemTag } from '@/lib/rfid/tags'

const PAWN_LINK_ACTIONS = {
  ensure: ensurePawnLinkAction,
  renew: newPawnLinkAction,
  revoke: revokePawnLinkAction,
  send: sendPawnLinkAction,
}

export type LoanView = {
  id: string
  tenant_id: string
  customer_id: string
  customer_name: string
  customer_phone: string | null
  customer_email: string | null
  ticket_number: string
  principal: number
  interest_rate_monthly: number
  min_monthly_charge: number | null
  term_days: number
  issue_date: string
  due_date: string
  status: LoanStatus
  is_printed: boolean
  printed_at: string | null
  signature_signed_url: string | null
  notes: string | null
  created_at: string
}

export type LoanCollateralView = {
  id: string
  /** Its RFID tag (patches/0261) and whether this person may link / replace / remove it now. */
  rfid?: { tag: ItemTag | null; canEdit: boolean }
  description: string
  category: InventoryCategory
  metal_type: MetalType | null
  karat: number | null
  weight_grams: number | null
  est_value: number
  photo_path: string | null
  /** Every photo of the item, main first. */
  photo_signed_urls: string[]
  position: number
  // FS 539.001 + per-category attributes (patches/0041, 0043).
  jewelry_size: string | null
  color: string | null
  gemstone_description: string | null
  // Jewelry details (patches/0106).
  jewelry_gender: string | null
  jewelry_style: string | null
  jewelry_brand: string | null
  jewelry_model: string | null
  jewelry_serial: string | null
  unique_marks: string | null
  firearm_make: string | null
  firearm_model: string | null
  firearm_caliber: string | null
  firearm_importer: string | null
  firearm_serial_number: string | null
  firearm_type: string | null
  firearm_barrel_length_inches: number | null
  firearm_action_type: string | null
  firearm_capacity: number | null
  firearm_finish: string | null
  firearm_number_of_barrels: number | null
  electronic_brand: string | null
  electronic_model: string | null
  electronic_serial: string | null
  tool_brand: string | null
  tool_model: string | null
  // patches/0107.
  tool_serial: string | null
  general_brand: string | null
  general_model: string | null
  general_serial: string | null
  item_size: string | null
}

export type LoanEventView = {
  id: string
  /** Set on the entry that VOIDS a payment: the payment it undoes. */
  reverses_event_id: string | null
  /** On an event that moves the due date: the date it moved from. */
  previous_due_date: string | null
  /** Brought over from the old system (its moves were calendar months). */
  legacy: boolean
  event_type: LoanEventType
  amount: number | null
  principal_paid: number
  interest_paid: number
  fees_paid: number
  /** Interest forgiven by this event (a manager's free time). */
  interest_waived: number
  payment_method: PaymentMethod | null
  new_due_date: string | null
  notes: string | null
  occurred_at: string
}

const STATUS_BADGE: Record<LoanStatus, { bg: string; text: string }> = {
  active: { bg: 'bg-success/10 border-success/30', text: 'text-success' },
  extended: { bg: 'bg-success/10 border-success/30', text: 'text-success' },
  partial_paid: { bg: 'bg-warning/10 border-warning/30', text: 'text-warning' },
  redeemed: { bg: 'bg-background border-border', text: 'text-muted' },
  forfeited: { bg: 'bg-background border-border', text: 'text-muted' },
  voided: { bg: 'bg-background border-border', text: 'text-muted' },
}

type DialogKind = 'payment' | 'freeTime' | 'redeem' | 'forfeit' | 'void' | null

export default function PawnLoanDetail({
  loan,
  collateral,
  events,
  payoff,
  today,
  charge,
  canGiveFreeTime,
  voidablePayment,
  forfeit,
  tagChoices,
  envelopeChoices,
  customerLink,
  messages,
  notes,
  firearms,
  policeHold,
  principalChange,
  reprintNeeded = false,
  policeHoldActive = false,
  counterReader = { reader: null, testMode: false },
  canPrincipalFirst = false,
}: {
  /** Owner / manager: Principal first on a payment (permission pawn.principal_first). */
  canPrincipalFirst?: boolean
  /** The shop's card reader, for Record payment (patches/0184). */
  counterReader?: { reader: { label: string | null } | null; testMode: boolean }
  loan: LoanView
  collateral: LoanCollateralView[]
  events: LoanEventView[]
  payoff: PayoffResult
  today: string
  /** How the shop's jurisdiction charges; its period is one move of the due date. */
  charge: ChargeModel
  /** Owner / manager: may give free time (the server checks again). */
  canGiveFreeTime: boolean
  /** The payment a manager may void now (the last one), and what comes back
   *  with it. Null for clerks and when there is none. */
  voidablePayment: { eventId: string; kind: 'payment' | 'free_time'; restoreDueDate: string | null; reopens: boolean } | null
  forfeit: { eligible: boolean; eligibleOn: string; lastRedemptionDate: string }
  tagChoices: TemplateChoice[]
  /** Envelope label templates (tag kind 'pawn'). */
  envelopeChoices: TemplateChoice[]
  /** The customer page link (/p/<token>, patches/0127); null = none yet. */
  customerLink: string | null
  /** The Messages panel (TransactionMessages, rendered by the page). */
  messages?: React.ReactNode
  /** Staff notes (RecordNotes, patches/0206). */
  notes?: React.ReactNode
  /** The ticket's firearms on the gun log + Release (FirearmReleaseCard, patches/0153). */
  firearms?: React.ReactNode
  /** The Police hold panel (PoliceHoldCard, patches/0157). */
  policeHold?: React.ReactNode
  /** Same-day principal change (patches/0278). */
  principalChange?: React.ReactNode
  /** The principal changed since the ticket was printed: Print stamps the new one. */
  reprintNeeded?: boolean
  /** An active police hold: no Redeem, no Forfeit (the database refuses them too). */
  policeHoldActive?: boolean
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const [dialog, setDialog] = useState<DialogKind>(null)
  // Redeem → "Card reader" opens Record payment with the payoff on the reader.
  const [payoffOnReader, setPayoffOnReader] = useState(false)
  // The amount sent to the reader, for the receipt once it is approved.
  const readerAmount = useRef(0)
  const [printPending, startPrintTransition] = useTransition()
  const [printToast, setPrintToast] = useState<string | null>(null)
  const [showReminder, setShowReminder] = useState(false)
  // The payment just taken: its customer receipt is offered at once.
  const [paidReceipt, setPaidReceipt] = useState<{ id: string; amount: number } | null>(null)
  // The payment a manager is about to void.
  const [voidFor, setVoidFor] = useState<LoanEventView | null>(null)

  async function thenReceipt(p: Promise<ActionResult>, amount: number): Promise<ActionResult> {
    const res = await p
    if (!res.error && res.eventId) setPaidReceipt({ id: res.eventId, amount })
    return res
  }

  // How far the due date is: the header says it in the color of its state.
  const dueIn = daysBetween(today, loan.due_date)

  const isTerminal =
    loan.status === 'redeemed' ||
    loan.status === 'forfeited' ||
    loan.status === 'voided'

  const badge = STATUS_BADGE[loan.status]

  function onPrint() {
    setPrintToast(null)
    const open = () => {
      // Open the PDF in a new tab so the user can preview, save, or print.
      window.open(`/api/print/loan/${loan.id}`, '_blank', 'noopener,noreferrer')
    }
    if (loan.is_printed && !reprintNeeded) {
      // Already locked — just re-render the PDF without firing the action.
      open()
      return
    }
    startPrintTransition(async () => {
      const res = await printTicketAction(loan.id)
      if (res.error) {
        setPrintToast(res.error)
        return
      }
      setPrintToast(t.pawn.actions.lockedNotice)
      open()
    })
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link
          href="/pawn"
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft size={14} weight="bold" />
          {t.pawn.backToList}
        </Link>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowReminder(true)}
            className="rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground hover:bg-background hover:text-foreground"
          >
            {t.comms.sendReminderButton}
          </button>
          {loan.is_printed ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-xs font-medium text-foreground">
              <Lock size={12} weight="bold" />
              {t.pawn.detail.printedBadge}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/5 px-2 py-0.5 text-xs font-medium text-warning">
              <LockOpen size={12} weight="bold" />
              {t.pawn.detail.unprintedBadge}
            </span>
          )}
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${badge.bg} ${badge.text}`}
          >
            {loanStatusLabel(loan.status, t)}
          </span>
        </div>
      </div>
      {showReminder ? (
        <SendReminderDialog
          customerId={loan.customer_id}
          customerName={loan.customer_name}
          allowedKinds={[
            'loan_maturity_t7',
            'loan_maturity_t1',
            'loan_due_today',
            'loan_overdue_t1',
            'loan_overdue_t7',
            'custom',
          ]}
          defaultKind="loan_maturity_t1"
          related={{ loanId: loan.id }}
          onClose={() => setShowReminder(false)}
          action={manualSendAction}
        />
      ) : null}

      {/* Header */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted">
              {t.pawn.detail.ticketLabel}
            </div>
            <h1 className="font-display font-mono text-2xl font-bold text-foreground">
              {loan.ticket_number}
            </h1>
          </div>
          <div className="min-w-[200px]">
            <div className="text-xs uppercase tracking-wide text-muted">
              {t.pawn.detail.customerLabel}
            </div>
            <Link
              href={`/customers/${loan.customer_id}`}
              className="text-base font-semibold text-foreground hover:underline"
            >
              {loan.customer_name}
            </Link>
            <div className="text-xs text-muted">
              {[loan.customer_phone, loan.customer_email]
                .filter(Boolean)
                .join(' · ') || '—'}
            </div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-wide text-muted">
              {t.pawn.detail.issuedOn}
            </div>
            <div className="font-mono text-sm text-foreground">{loan.issue_date}</div>
          </div>
          <div
            className={`rounded-xl border-2 px-4 py-2 ${
              isTerminal
                ? 'border-border bg-background'
                : dueIn < 0
                  ? 'border-danger bg-danger/5'
                  : dueIn <= 7
                    ? 'border-warning bg-warning/5'
                    : 'border-navy/30 bg-navy/5'
            }`}
          >
            <div className="text-xs font-semibold uppercase tracking-wide text-muted">
              {t.pawn.detail.dueOn}
            </div>
            <div
              className={`font-mono text-2xl font-bold ${
                isTerminal ? 'text-muted' : dueIn < 0 ? 'text-danger' : 'text-navy'
              }`}
            >
              {loan.due_date}
            </div>
            {!isTerminal ? (
              <div
                className={`text-xs font-semibold ${
                  dueIn < 0 ? 'text-danger' : dueIn <= 7 ? 'text-warning' : 'text-muted'
                }`}
              >
                {dueIn < 0
                  ? `${t.pawn.detail.daysOverdue}: ${-dueIn}`
                  : dueIn === 0
                    ? t.pawn.detail.dueToday
                    : `${t.pawn.detail.daysToDue}: ${dueIn}`}
              </div>
            ) : null}
          </div>
          {!isTerminal ? (
            <div>
              <div className="text-xs uppercase tracking-wide text-muted">
                {t.jurisdiction.lastRedemptionDay}
              </div>
              <div className="font-mono text-sm text-foreground">
                {forfeit.lastRedemptionDate}
              </div>
              <div className="text-xs text-muted">
                {t.jurisdiction.forfeitEligibleOn.replace('{date}', forfeit.eligibleOn)}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Action row */}
      <ActionRow
        loanId={loan.id}
        isTerminal={isTerminal}
        canForfeit={forfeit.eligible}
        policeHold={policeHoldActive}
        canGiveFreeTime={canGiveFreeTime}
        onAction={(k) => setDialog(k)}
        onPrint={onPrint}
        printPending={printPending}
        isPrinted={loan.is_printed}
      />
      {printToast ? (
        <div className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground">
          {printToast}
        </div>
      ) : null}

      {/* Same-day principal change (patches/0278) */}
      {principalChange}

      {/* Payoff + collateral grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-1">
          <PayoffCalculator
            payoff={payoff}
            dueDate={loan.due_date}
            today={today}
            closed={isTerminal}
          />

          {loan.signature_signed_url ? (
            <a
              href={loan.signature_signed_url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex items-center gap-1 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background hover:text-foreground"
            >
              {t.pawn.detail.signatureView}
            </a>
          ) : null}

          <CustomerLinkPanel
            ownerId={loan.id}
            initialLink={customerLink}
            actions={PAWN_LINK_ACTIONS}
            labels={t.pawn.detail.customerLink}
          />
        </div>

        <div className="lg:col-span-2">
          <CollateralPanel
            collateral={collateral}
            printLabels={
              collateral.length > 0 && loan.ticket_number ? (
                <div className="flex flex-wrap items-center gap-2">
                  <PrintTagsMenu
                    kind="pawn"
                    target={{ loan: loan.id }}
                    choices={envelopeChoices}
                    label={t.pawn.actions.printEnvelope}
                    compact
                  />
                  <PrintTagsMenu
                    kind="collateral"
                    target={{ loan: loan.id }}
                    choices={tagChoices}
                    label={t.tags.printCollateral}
                    compact
                  />
                </div>
              ) : null
            }
          />
          {firearms ? <div className="mt-6">{firearms}</div> : null}
          {notes ? <div className="mt-6">{notes}</div> : null}
          {policeHold ? <div className="mt-6">{policeHold}</div> : null}
          {messages ? <div className="mt-6">{messages}</div> : null}
        </div>
      </div>

      <PaymentHistoryPanel
        loanId={loan.id}
        issueDate={loan.issue_date}
        dueDate={loan.due_date}
        termDays={loan.term_days}
        principal={loan.principal}
        isOpen={!isTerminal}
        today={today}
        interestOwed={isTerminal ? null : payoff.interestOutstanding}
        charge={charge}
        events={events}
      />
      <EventLogPanel
        events={events}
        loanId={loan.id}
        ticketNumber={loan.ticket_number}
        voidableId={voidablePayment?.eventId ?? null}
        voidKind={voidablePayment?.kind ?? 'payment'}
        onVoid={setVoidFor}
      />

      {dialog === 'payment' ? (
        <RecordPaymentDialog
          loanId={loan.id}
          loan={{
            principal: loan.principal,
            monthlyRate: loan.interest_rate_monthly,
            minMonthlyCharge: loan.min_monthly_charge,
            issueDate: loan.issue_date,
            dueDate: loan.due_date,
            events,
            charge,
          }}
          today={today}
          payoff={payoff.payoff}
          onClose={() => {
            setDialog(null)
            setPayoffOnReader(false)
          }}
          onSubmit={(fd) =>
            thenReceipt(recordPaymentAction(fd), parseFloat(String(fd.get('amount') ?? '0')) || 0)
          }
          canPrincipalFirst={canPrincipalFirst}
          startOnReaderForPayoff={payoffOnReader}
          reader={counterReader.reader}
          testMode={counterReader.testMode}
          onStartReader={(fd) => {
            readerAmount.current = parseFloat(String(fd.get('amount') ?? '0')) || 0
            return startPaymentOnReaderAction(fd)
          }}
          onReaderPaid={(eventId) => {
            if (eventId) setPaidReceipt({ id: eventId, amount: readerAmount.current })
          }}
        />
      ) : null}
      {dialog === 'freeTime' && canGiveFreeTime ? (
        <FreeTimeDialog
          tickets={[
            {
              id: loan.id,
              ticketNumber: loan.ticket_number,
              loan: {
                principal: loan.principal,
                monthlyRate: loan.interest_rate_monthly,
                minMonthlyCharge: loan.min_monthly_charge,
                dueDate: loan.due_date,
                events,
                charge,
              },
            },
          ]}
          onClose={() => setDialog(null)}
          onSubmit={(input) => {
            const fd = new FormData()
            fd.set('loan_id', loan.id)
            fd.set('quantity', String(input.quantity))
            fd.set('unit', input.unit)
            if (input.notes) fd.set('notes', input.notes)
            return actionWithToast(giveFreeTimeAction(fd))
          }}
        />
      ) : null}
      {dialog === 'redeem' ? (
        <RedeemConfirmDialog
          loanId={loan.id}
          payoff={payoff.payoff}
          onClose={() => setDialog(null)}
          onSubmit={(fd) => thenReceipt(redeemLoanAction(fd), payoff.payoff)}
          onUseReader={
            counterReader.reader
              ? () => {
                  setPayoffOnReader(true)
                  setDialog('payment')
                }
              : undefined
          }
        />
      ) : null}
      {voidFor && voidablePayment && voidFor.id === voidablePayment.eventId ? (
        <VoidPaymentDialog
          loanId={loan.id}
          eventId={voidFor.id}
          kind={voidablePayment.kind}
          amountLabel={fmtMoney(voidablePayment.kind === 'free_time' ? voidFor.interest_waived : (voidFor.amount ?? 0))}
          paidAtLabel={shortDateTime(voidFor.occurred_at, timeZone)}
          restoreDueDate={voidablePayment.restoreDueDate}
          reopens={voidablePayment.reopens}
          onClose={() => setVoidFor(null)}
          onSubmit={(fd) =>
            actionWithToast(voidablePayment.kind === 'free_time' ? voidFreeTimeAction(fd) : voidPaymentAction(fd))
          }
        />
      ) : null}
      {paidReceipt ? (
        <ReceiptFormatDialog
          body={t.pawn.detail.receipt.dialogBody
            .replace('{total}', fmtMoney(paidReceipt.amount))
            .replace('{number}', loan.ticket_number)}
          urlFor={(format) => `/api/print/loan/${loan.id}/payment/${paidReceipt.id}?format=${format}`}
          onClose={() => setPaidReceipt(null)}
        />
      ) : null}
      {dialog === 'forfeit' ? (
        <ForfeitConfirmDialog
          loanId={loan.id}
          onClose={() => setDialog(null)}
          onSubmit={(fd) => actionWithToast(forfeitLoanAction(fd))}
        />
      ) : null}
      {dialog === 'void' ? (
        <VoidLoanDialog
          loanId={loan.id}
          onClose={() => setDialog(null)}
          onSubmit={(fd) => actionWithToast(voidLoanAction(fd))}
        />
      ) : null}
    </div>
  )
}

async function actionWithToast(p: Promise<ActionResult>): Promise<ActionResult> {
  const res = await p
  return res
}

function ActionRow({
  loanId,
  isTerminal,
  canForfeit,
  policeHold,
  canGiveFreeTime,
  onAction,
  onPrint,
  printPending,
  isPrinted,
}: {
  loanId: string
  isTerminal: boolean
  canForfeit: boolean
  policeHold: boolean
  canGiveFreeTime: boolean
  onAction: (k: NonNullable<DialogKind>) => void
  onPrint: () => void
  printPending: boolean
  isPrinted: boolean
}) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ActionButton
        label={t.pawn.actions.recordPayment}
        icon={<CashRegister size={14} weight="bold" />}
        onClick={() => onAction('payment')}
        disabled={isTerminal}
        primary
      />
      {canGiveFreeTime ? (
        <ActionButton
          label={t.pawn.actions.freeTime}
          icon={<Gift size={14} weight="bold" />}
          onClick={() => onAction('freeTime')}
          disabled={isTerminal}
        />
      ) : null}
      <ActionButton
        label={t.pawn.actions.redeem}
        icon={<CheckCircle size={14} weight="bold" />}
        onClick={() => onAction('redeem')}
        disabled={isTerminal || policeHold}
        tone="success"
      />
      <ActionButton
        label={t.pawn.actions.forfeit}
        icon={<Warning size={14} weight="bold" />}
        onClick={() => onAction('forfeit')}
        disabled={isTerminal || !canForfeit || policeHold}
        tone="warning"
      />
      <ActionButton
        label={t.pawn.actions.void}
        icon={<Prohibit size={14} weight="bold" />}
        onClick={() => onAction('void')}
        disabled={isTerminal}
        tone="error"
      />
      <div className="ml-auto flex flex-wrap gap-2">
        {/* The stamped Spanish courtesy translation alone. It is not the
            legal ticket, so opening it never locks the ticket. */}
        <ActionButton
          label={t.pawn.actions.printSpanishCopy}
          icon={<Translate size={14} weight="bold" />}
          onClick={() =>
            window.open(`/api/print/loan/${loanId}?copy=spanish`, '_blank', 'noopener,noreferrer')
          }
        />
        <ActionButton
          label={
            isPrinted
              ? t.pawn.actions.reprintTicket
              : t.pawn.actions.printTicket
          }
          icon={<Printer size={14} weight="bold" />}
          onClick={onPrint}
          disabled={printPending}
        />
      </div>
      <input type="hidden" data-loan-id={loanId} />
    </div>
  )
}

function ActionButton({
  label,
  icon,
  onClick,
  disabled,
  primary,
  tone,
}: {
  label: string
  icon: React.ReactNode
  onClick: () => void
  disabled?: boolean
  primary?: boolean
  tone?: 'success' | 'warning' | 'error'
}) {
  let cls =
    'inline-flex items-center gap-1 rounded-md border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50'
  if (primary) {
    cls +=
      ' border-gold bg-gold text-navy hover:bg-gold-2 disabled:hover:bg-gold'
  } else if (tone === 'success') {
    cls += ' border-success/30 bg-success/5 text-success hover:bg-success/10'
  } else if (tone === 'warning') {
    cls += ' border-warning/30 bg-warning/5 text-warning hover:bg-warning/10'
  } else if (tone === 'error') {
    cls += ' border-danger/30 bg-danger/5 text-danger hover:bg-danger/10'
  } else {
    cls += ' border-border bg-card text-foreground hover:bg-background hover:text-foreground'
  }
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={cls}>
      {icon}
      {label}
    </button>
  )
}

function CollateralPanel({
  collateral,
  printLabels,
}: {
  collateral: LoanCollateralView[]
  printLabels: React.ReactNode
}) {
  const { t } = useI18n()
  const tn = t.pawn.new_
  // The photo open in the viewer: which item, which of its photos. View
  // only — an issued ticket's collateral is frozen (CLAUDE.md rule 14).
  const [viewing, setViewing] = useState<{ itemId: string; index: number } | null>(null)
  const viewingPhotos =
    collateral
      .find((c) => c.id === viewing?.itemId)
      ?.photo_signed_urls.map((url) => ({ path: url, url, name: '' })) ?? []
  const firearmTypeLabel = (v: string | null): string | null => {
    switch (v) {
      case 'handgun':
        return tn.itemFirearmTypeHandgun
      case 'rifle':
        return tn.itemFirearmTypeRifle
      case 'shotgun':
        return tn.itemFirearmTypeShotgun
      case 'other':
        return tn.itemFirearmTypeOther
      default:
        return v
    }
  }
  const detailsFor = (c: LoanCollateralView): Array<[string, string]> => {
    const out: Array<[string, string]> = []
    const push = (label: string, val: string | number | null) => {
      if (val == null) return
      const s = String(val).trim()
      if (s !== '') out.push([label, s])
    }
    push(tn.itemColor, c.color)
    push(tn.itemJewelrySize, c.jewelry_size)
    push(
      tn.itemGender,
      c.jewelry_gender && c.jewelry_gender in tn.itemGenders
        ? tn.itemGenders[c.jewelry_gender as keyof typeof tn.itemGenders]
        : null,
    )
    push(tn.itemStyle, c.jewelry_style)
    push(tn.itemJewelryBrand, c.jewelry_brand)
    push(tn.itemJewelryModel, c.jewelry_model)
    push(tn.itemJewelrySerial, c.jewelry_serial)
    push(tn.itemGemstones, c.gemstone_description)
    push(tn.itemFirearmMake, c.firearm_make)
    push(tn.itemFirearmModel, c.firearm_model)
    push(tn.itemFirearmCaliber, c.firearm_caliber)
    push(tn.itemFirearmImporter, c.firearm_importer)
    push(tn.itemFirearmSerialNumber, c.firearm_serial_number)
    push(tn.itemFirearmType, firearmTypeLabel(c.firearm_type))
    push(tn.itemFirearmActionType, c.firearm_action_type)
    push(tn.itemFirearmBarrelLength, c.firearm_barrel_length_inches)
    push(tn.itemFirearmCapacity, c.firearm_capacity)
    push(tn.itemFirearmFinish, c.firearm_finish)
    push(tn.itemFirearmBarrels, c.firearm_number_of_barrels)
    push(tn.itemElectronicBrand, c.electronic_brand)
    push(tn.itemElectronicModel, c.electronic_model)
    push(tn.itemElectronicSerial, c.electronic_serial)
    push(tn.itemToolBrand, c.tool_brand)
    push(tn.itemToolModel, c.tool_model)
    push(tn.itemJewelrySerial, c.tool_serial)
    push(tn.itemJewelryBrand, c.general_brand)
    push(tn.itemJewelryModel, c.general_model)
    push(tn.itemJewelrySerial, c.general_serial)
    push(tn.itemSize, c.item_size)
    push(tn.itemUniqueMarks, c.unique_marks)
    return out
  }
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">
          {t.pawn.detail.collateralPanelTitle}
        </h2>
        {printLabels}
      </div>
      {collateral.length === 0 ? (
        <p className="text-sm text-muted">—</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {collateral.map((c) => (
            <div
              key={c.id}
              className="flex gap-3 rounded-md border border-border bg-background/30 p-3"
            >
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-md border border-border bg-background">
                {c.photo_signed_urls[0] ? (
                  <button
                    type="button"
                    onClick={() => setViewing({ itemId: c.id, index: 0 })}
                    title={t.common.photoStrip.view}
                    aria-label={t.common.photoStrip.view}
                    className={`absolute inset-0 cursor-zoom-in ${FOCUS}`}
                  >
                    <Image
                      src={c.photo_signed_urls[0]}
                      alt=""
                      fill
                      sizes="80px"
                      unoptimized
                      className="object-cover"
                    />
                  </button>
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted">
                    <ImageIcon size={20} />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                {c.photo_signed_urls.length > 1 ? (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {c.photo_signed_urls.slice(1).map((url, i) => (
                      <button
                        key={url}
                        type="button"
                        onClick={() => setViewing({ itemId: c.id, index: i + 1 })}
                        title={t.common.photoStrip.view}
                        aria-label={t.common.photoStrip.view}
                        className={`relative h-10 w-10 cursor-zoom-in overflow-hidden rounded border border-border bg-background ${FOCUS}`}
                      >
                        <Image src={url} alt="" fill sizes="40px" unoptimized className="object-cover" />
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="font-medium text-foreground">{c.description}</div>
                <div className="mt-1 text-xs text-muted">
                  {[
                    c.category,
                    c.metal_type,
                    purityText(c.metal_type, c.karat) || null,
                    c.weight_grams ? `${c.weight_grams}g` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                <div className="mt-1 font-mono text-xs text-foreground">
                  Est. {fmtMoney(c.est_value)}
                </div>
                {c.rfid && (c.rfid.tag || c.rfid.canEdit) ? (
                  <div className="mt-1.5">
                    <RfidTagControl compact target={{ collateralItemId: c.id }} tag={c.rfid.tag} canEdit={c.rfid.canEdit} />
                  </div>
                ) : null}
                {(() => {
                  const details = detailsFor(c)
                  if (details.length === 0) return null
                  return (
                    <dl className="mt-1.5 space-y-0.5 text-xs">
                      {details.map(([label, val]) => (
                        <div key={label} className="flex gap-1">
                          <dt className="shrink-0 text-muted">{label}:</dt>
                          <dd className="min-w-0 break-words text-foreground">
                            {val}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )
                })()}
              </div>
            </div>
          ))}
        </div>
      )}
      <PhotoViewer
        photos={viewingPhotos}
        index={viewing?.index ?? null}
        onIndex={(i) => setViewing(i == null || !viewing ? null : { ...viewing, index: i })}
      />
    </section>
  )
}

function EventLogPanel({
  events,
  loanId,
  ticketNumber,
  voidableId,
  voidKind,
  onVoid,
}: {
  events: LoanEventView[]
  loanId: string
  ticketNumber: string
  /** The payment a manager may void now; null hides the button. */
  voidableId: string | null
  /** What the Void button voids: a payment or free time. */
  voidKind: 'payment' | 'free_time'
  onVoid: (e: LoanEventView) => void
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const undone = undoneEventIds(events)
  // The payment whose receipt is being printed (again).
  const [receiptFor, setReceiptFor] = useState<LoanEventView | null>(null)
  if (events.length === 0) {
    return (
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-3 text-sm font-semibold text-foreground">
          {t.pawn.detail.eventLogTitle}
        </h2>
        <p className="text-sm text-muted">—</p>
      </section>
    )
  }
  return (
    <section className="rounded-xl border border-border bg-card">
      <header className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">
          {t.pawn.detail.eventLogTitle}
        </h2>
      </header>
      <ul className="divide-y divide-border">
        {mergePaymentMoves(events).map((e) => {
          // A row that voids a payment, a row that no longer stands, and the
          // row that put the due date back.
          const isReversal = e.reverses_event_id != null
          const isUndone = undone.has(e.id)
          const putBack =
            e.event_type === 'extension' &&
            e.previous_due_date != null &&
            e.new_due_date != null &&
            e.new_due_date < e.previous_due_date
          return (
          <li key={e.id} className="px-4 py-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {isReversal ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-danger/30 bg-danger/5 px-2 py-0.5 text-xs font-semibold text-danger">
                    <Prohibit size={12} weight="bold" />
                    {e.event_type === 'extension' ? t.pawn.voidPayment.freeTimeEventLabel : t.pawn.voidPayment.eventLabel}
                  </span>
                ) : putBack ? (
                  <span className="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 text-xs font-semibold text-foreground">
                    {t.pawn.voidPayment.dueDatePutBack}
                  </span>
                ) : (
                  <EventTypeBadge type={e.event_type} />
                )}
                {/* The due-date move this payment made, folded into its row. */}
                {e.moved_to ? <EventTypeBadge type="extension" /> : null}
                {isUndone ? (
                  <span className="inline-flex items-center rounded-full border border-danger/30 bg-danger/5 px-2 py-0.5 text-xs font-semibold text-danger">
                    {t.pawn.voidPayment.voidedChip}
                  </span>
                ) : null}
                {e.interest_waived > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-gold/50 bg-gold/10 px-2 py-0.5 text-xs font-semibold text-foreground">
                    <Gift size={12} weight="bold" />
                    {t.pawn.freeTime.eventLabel}
                  </span>
                ) : null}
                {e.payment_method ? (
                  <span className="rounded-full border border-border bg-background px-2 py-0.5 text-xs text-foreground">
                    {e.payment_method}
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-3">
                {e.id === voidableId ? (
                  <button
                    type="button"
                    onClick={() => onVoid(e)}
                    className="inline-flex items-center gap-1 rounded-md border border-danger/40 bg-card px-2 py-1 text-xs font-semibold text-danger hover:bg-danger/5"
                  >
                    <Prohibit size={14} weight="bold" />
                    {voidKind === 'free_time' ? t.pawn.voidPayment.freeTimeButton : t.pawn.voidPayment.button}
                  </button>
                ) : null}
                {e.event_type === 'payment' && !isReversal && !isUndone ? (
                  <button
                    type="button"
                    onClick={() => setReceiptFor(e)}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs font-semibold text-foreground hover:bg-background"
                  >
                    <Printer size={14} weight="bold" />
                    {t.pawn.detail.receipt.print}
                  </button>
                ) : null}
                <div className="font-mono text-xs text-muted">
                  {shortDateTime(e.occurred_at, timeZone)}
                </div>
              </div>
            </div>
            <div className={`mt-1 grid grid-cols-3 gap-3 text-xs ${isUndone ? 'line-through opacity-60' : ''}`}>
              {e.amount != null ? (
                <span className="text-foreground">
                  {t.pawn.payment.amount}:{' '}
                  <span className="font-mono">{fmtMoney(e.amount)}</span>
                </span>
              ) : null}
              {e.principal_paid > 0 ? (
                <span className="text-foreground">
                  {t.pawn.payment.principalPaid}:{' '}
                  <span className="font-mono">{fmtMoney(e.principal_paid)}</span>
                </span>
              ) : null}
              {e.interest_paid > 0 ? (
                <span className="text-foreground">
                  {t.pawn.payment.interestPaid}:{' '}
                  <span className="font-mono">{fmtMoney(e.interest_paid)}</span>
                </span>
              ) : null}
              {e.interest_paid < 0 ? (
                <span className="text-foreground">
                  {t.pawn.detail.interestCredited}:{' '}
                  <span className="font-mono">{fmtMoney(-e.interest_paid)}</span>
                </span>
              ) : null}
              {e.fees_paid > 0 ? (
                <span className="text-foreground">
                  {t.pawn.payment.feesPaid}:{' '}
                  <span className="font-mono">{fmtMoney(e.fees_paid)}</span>
                </span>
              ) : null}
              {e.interest_waived > 0 ? (
                <span className="text-foreground">
                  {t.pawn.freeTime.waived}:{' '}
                  <span className="font-mono">{fmtMoney(e.interest_waived)}</span>
                </span>
              ) : null}
              {e.interest_waived < 0 ? (
                <span className="text-foreground">
                  {t.pawn.voidPayment.freeTimeTakenBack}:{' '}
                  <span className="font-mono">{fmtMoney(-e.interest_waived)}</span>
                </span>
              ) : null}
              {e.new_due_date ?? e.moved_to ? (
                <span className="text-foreground">
                  {t.pawn.payment.newDueDate}:{' '}
                  <span className="font-mono">{e.new_due_date ?? e.moved_to}</span>
                </span>
              ) : null}
            </div>
            {e.notes ? (
              <div className="mt-1 text-xs text-muted">{e.notes}</div>
            ) : null}
            {e.move_notes ? (
              <div className="mt-1 text-xs text-muted">{e.move_notes}</div>
            ) : null}
          </li>
          )
        })}
      </ul>
      {receiptFor ? (
        <ReceiptFormatDialog
          body={t.pawn.detail.receipt.dialogBody
            .replace('{total}', fmtMoney(receiptFor.amount ?? 0))
            .replace('{number}', ticketNumber)}
          urlFor={(format) => `/api/print/loan/${loanId}/payment/${receiptFor.id}?format=${format}`}
          onClose={() => setReceiptFor(null)}
        />
      ) : null}
    </section>
  )
}

function EventTypeBadge({ type }: { type: LoanEventType }) {
  const { t } = useI18n()
  const map: Record<LoanEventType, { label: string; cls: string }> = {
    issued: {
      label: t.pawn.detail.eventIssued,
      cls: 'border-border bg-background text-foreground',
    },
    payment: {
      label: t.pawn.detail.eventPayment,
      cls: 'border-success/30 bg-success/5 text-success',
    },
    extension: {
      label: t.pawn.detail.eventExtension,
      cls: 'border-success/30 bg-success/5 text-success',
    },
    redemption: {
      label: t.pawn.detail.eventRedemption,
      cls: 'border-success/30 bg-success/5 text-success',
    },
    forfeiture: {
      label: t.pawn.detail.eventForfeiture,
      cls: 'border-warning/30 bg-warning/5 text-warning',
    },
    void: {
      label: t.pawn.detail.eventVoid,
      cls: 'border-danger/30 bg-danger/5 text-danger',
    },
  }
  const m = map[type]
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${m.cls}`}
    >
      {m.label}
    </span>
  )
}

function fmtMoney(v: number | string): string {
  const n = typeof v === 'string' ? parseFloat(v) : v
  if (!isFinite(n)) return '—'
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  })
}

