'use client'

import { CardIdNotice } from '@/components/pos/CardIdNotice'
import { isCardIdRefusal } from '@/lib/pos/card-id'
import {
  useActionState,
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react'
import Link from 'next/link'
import { Plus, Trash, CheckCircle, FloppyDisk } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import CustomerPicker, {
  type CustomerPickerHandle,
} from '@/components/customers/CustomerPicker'
import { TextConsentAsk } from '@/components/comms/TextConsentAsk'
import QuickCustomerModal from '@/components/customers/QuickCustomerModal'
import { CustomerRepairHistory } from '@/components/repair/CustomerRepairHistory'
import type { CustomerScan } from '@/lib/customers/scan-prefill'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { DepositMethodField } from '@/components/repair/DepositMethodField'
import { depositMethodOf, type RepairDepositMethod } from '@/lib/repair/deposit-methods'
import {
  RepairItemsList,
  lineItemTitle,
  newLineItem,
  type LineItem,
} from '@/components/repair/RepairItemsList'
import type { StripPhoto } from '@/components/uploads/PhotoStrip'
import { INTAKE_PHOTO_MAX } from '@/lib/uploads/intake-photos'
import {
  createRepairTicketAction,
  type CreateRepairTicketState,
} from './actions'
import type { PickerCustomerResult } from '@/lib/customers/picker-search'
import { SimpleRepairTicketView } from './simple-view'
import type { ClaimResult } from '@/lib/pawn/draft-handoff'
import type { RepairDraftPayload } from '@/lib/repair/draft-payload'
import { DraftHandoffButton, TicketMovedNotice } from '@/components/pawn/DraftHandoff'
import { saveRepairDraftAction } from '../drafts/actions'
import { flushSync } from 'react-dom'
import { EnvelopeNumberAsk } from '@/components/envelope/EnvelopeNumberAsk'

export type { LineItem }

/** A draft opened on this device (the QR handoff, patches/0118). */
export type RepairDraftInitial = {
  id: string
  /** null = a quick intake from a phone: the clerk picks the customer. */
  customer: PickerCustomerResult | null
  payload: RepairDraftPayload
  /** Each item's photos, signed again to show (same order as line_items). */
  photos: StripPhoto[][]
}

export type TechnicianOption = {
  id: string
  label: string
}

const REPAIR_FORM_ID = 'repair-new-form'

// ── View switch (Classic | Simple) ───────────────────────────────────────────
// Both views edit the SAME state below and submit through the same hidden
// fields, so the ticket they open is identical. The choice is remembered per
// browser in localStorage and read through useSyncExternalStore: the server
// snapshot is always 'classic', the client snapshot is the stored one, and
// React reconciles the two without a hydration mismatch or a mount effect.
type IntakeView = 'classic' | 'simple'
const VIEW_STORAGE_KEY = 'pawn.repair.newView'
const viewListeners = new Set<() => void>()

function subscribeView(cb: () => void): () => void {
  viewListeners.add(cb)
  return () => {
    viewListeners.delete(cb)
  }
}
function readPersistedView(): IntakeView {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === 'simple'
      ? 'simple'
      : 'classic'
  } catch {
    return 'classic'
  }
}
function serverView(): IntakeView {
  return 'classic'
}
function persistView(next: IntakeView) {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, next)
  } catch {}
  viewListeners.forEach((cb) => cb())
}

function fmtMoney(v: number): string {
  if (!isFinite(v)) return '$0.00'
  return v.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  })
}

// ── Stones (unchanged sub-editor) ────────────────────────────────────────────

type StoneRow = {
  uid: string
  stone_type: string
  shape: string
  size_mm: string
  weight_carats: string
  color: string
  clarity: string
  mounting_type: string
  mounting_position: string
  source: 'customer_supplied' | 'shop_supplied'
  notes: string
}

function newStoneRow(): StoneRow {
  return {
    uid:
      typeof crypto !== 'undefined' ? crypto.randomUUID() : `s${Math.random()}`,
    stone_type: '',
    shape: '',
    size_mm: '',
    weight_carats: '',
    color: '',
    clarity: '',
    mounting_type: '',
    mounting_position: '',
    source: 'customer_supplied',
    notes: '',
  }
}

export default function NewRepairTicketForm({
  tenantId,
  technicians,
  initialDraft,
  handoff,
}: {
  /** The shop's folder photos upload to (repair-photos/<tenantId>/intake). */
  tenantId: string
  technicians: TechnicianOption[]
  initialDraft: RepairDraftInitial | null
  /** Opened from another device's QR code: did the claim work? */
  handoff: ClaimResult | null
}) {
  const { t } = useI18n()
  const tn = t.repair.new_
  // INLINE `{}` second arg per Next 16 'use server' rules — never an exported
  // `InitialState` constant.
  const [state, formAction, pending] = useActionState<
    CreateRepairTicketState,
    FormData
  >(createRepairTicketAction, {})

  // A draft from another device brings back every field it had.
  const draft = initialDraft?.payload ?? null
  // Like the pawn ticket, the list starts empty: a pill adds each item.
  const [items, setItems] = useState<LineItem[]>(() =>
    (draft?.line_items ?? []).map((li, i) => ({
      ...newLineItem(),
      ...li,
      photos: initialDraft?.photos[i] ?? [],
    })),
  )
  const [stones, setStones] = useState<StoneRow[]>(() =>
    (draft?.stones ?? []).map((st) => ({ ...newStoneRow(), ...st })),
  )
  // The draft this ticket was saved as; opening the ticket closes it.
  const [savedDraftId, setSavedDraftId] = useState<string | null>(initialDraft?.id ?? null)
  // The ticket moved to another device: this screen lets it go.
  const [moved, setMoved] = useState(false)
  const onMoved = useCallback(() => setMoved(true), [])
  const [savingDraft, startSaveDraft] = useTransition()

  const [selectedCustomer, setSelectedCustomer] =
    useState<PickerCustomerResult | null>(initialDraft?.customer ?? null)
  const customerPickerRef = useRef<CustomerPickerHandle>(null)
  const [showCustomerModal, setShowCustomerModal] = useState(false)
  // A scanned license with no customer on file: New customer opens filled from it.
  const [customerScan, setCustomerScan] = useState<CustomerScan | null>(null)

  // Ticket-level fields live in state (not in uncontrolled inputs) so they
  // survive a view switch; both views submit them via the hidden inputs below.
  const [promisedDate, setPromisedDate] = useState(draft?.promised_date ?? '')
  const [assignedTo, setAssignedTo] = useState(draft?.assigned_to ?? '')
  const [notesInternal, setNotesInternal] = useState(draft?.notes_internal ?? '')
  // The envelope the pieces go in (patches/0188). Empty at Open ticket = the
  // popup asks for it, or generates the shop's next four-digit number.
  const [envelope, setEnvelope] = useState(draft?.tracking_number ?? '')
  const [askEnvelope, setAskEnvelope] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  const view = useSyncExternalStore(subscribeView, readPersistedView, serverView)

  // Deposit taken at drop-off: recorded as money taken when the ticket opens
  // (Eddy, 2026-12-11), through the same function as "Collect deposit" on the
  // ticket page. Empty / 0 = none. A draft keeps the amount and how it was paid.
  const [deposit, setDeposit] = useState(draft?.est_deposit ?? '')
  const [depositMethod, setDepositMethod] = useState<RepairDepositMethod>(
    depositMethodOf(draft?.est_deposit_method),
  )

  const builtItems = items.filter((it) => it.item_type !== '')
  const showStones = items.some(
    (it) => it.service_type === 'stone_setting' || it.service_type === 'custom',
  )

  // Each item has its price (patches/0122), in both views: the total is
  // their sum, and an item not priced yet is pointed out.
  const itemsTotal = builtItems.reduce((sum, li) => sum + (parseFloat(li.price) || 0), 0)
  const unpricedCount = builtItems.filter((li) => li.price.trim() === '').length
  const itemsBalance = Math.max(0, itemsTotal - (parseFloat(deposit) || 0))

  // "Quoted and approved at drop-off" (Eddy, 2026-11-27): most repairs are
  // priced and accepted at the counter, so no call is needed. Only possible
  // once every item has its price (the prices ARE the quote).
  const [approvedAtDropoff, setApprovedAtDropoff] = useState(false)
  const canApproveAtDropoff = builtItems.length > 0 && unpricedCount === 0 && itemsTotal > 0

  // Same gate in both views (customer + at least one built item). Simple adds
  // one requirement of its own: every built item needs an explicit service,
  // since it preselects nothing where Classic preselects Repair.
  const needsService =
    view === 'simple' && builtItems.some((it) => !it.service_touched)
  // Every item says what work it needs (Eddy, 2026-11-27); the server
  // refuses one without it too.
  const needsWork = builtItems.some((li) => li.work_needed.trim() === '')
  const canOpen =
    !pending &&
    selectedCustomer != null &&
    builtItems.length > 0 &&
    !needsService &&
    !needsWork
  // The ONE thing still missing, in the order a clerk fixes them — said next
  // to the greyed-out button in both views (Eddy, 2026-12-19: a ticket
  // continued from a phone's quick intake has items but no customer, and the
  // screen did not say why it would not save).
  const blockHint = pending
    ? null
    : selectedCustomer == null
      ? tn.needCustomerHint
      : builtItems.length === 0
        ? tn.needItemHint
        : needsService
          ? tn.simple.pickService
          : needsWork
            ? tn.railWorkHint
            : null

  /** Adds an item (of this type, from a pill) and returns its uid. */
  function addItem(itemType = ''): string {
    const li = { ...newLineItem(), item_type: itemType }
    setItems((prev) => [...prev, li])
    return li.uid
  }
  function patchItem(uid: string, patch: Partial<LineItem>) {
    setItems((prev) => prev.map((it) => (it.uid === uid ? { ...it, ...patch } : it)))
  }
  function removeItem(uid: string) {
    setItems((prev) => prev.filter((it) => it.uid !== uid))
  }
  /** A photo taken for the wrong item moves to another one (or a new one).
   *  The file stays where it was uploaded; only the item it belongs to
   *  changes. A full item takes nothing (the list shows it disabled). */
  function movePhoto(fromUid: string, path: string, toUid: string | null) {
    setItems((prev) => {
      const photo = prev.find((it) => it.uid === fromUid)?.photos.find((p) => p.path === path)
      if (!photo) return prev
      const target = toUid ? prev.find((it) => it.uid === toUid) : null
      if (toUid && (!target || target.photos.length >= INTAKE_PHOTO_MAX)) return prev
      const next = prev.map((it) => {
        if (it.uid === fromUid) return { ...it, photos: it.photos.filter((p) => p.path !== path) }
        if (it.uid === toUid) return { ...it, photos: [...it.photos, photo] }
        return it
      })
      return toUid ? next : [...next, { ...newLineItem(), photos: [photo] }]
    })
  }

  function addStone() {
    setStones((prev) => [...prev, newStoneRow()])
  }
  function patchStone(uid: string, patch: Partial<StoneRow>) {
    setStones((prev) => prev.map((s) => (s.uid === uid ? { ...s, ...patch } : s)))
  }
  function removeStone(uid: string) {
    setStones((prev) => prev.filter((s) => s.uid !== uid))
  }

  function onSaveDraft() {
    const formEl = document.getElementById(REPAIR_FORM_ID) as HTMLFormElement | null
    if (!formEl) return
    const fd = new FormData(formEl)
    startSaveDraft(async () => {
      await saveRepairDraftAction(fd)
    })
  }

  const HINT = 'text-[13px] text-muted'

  if (moved) return <TicketMovedNotice kind="repair" />

  return (
    <form
      ref={formRef}
      id={REPAIR_FORM_ID}
      action={formAction}
      onSubmit={(e) => {
        if (!canOpen) {
          e.preventDefault()
          return
        }
        if (envelope.trim() === '') {
          e.preventDefault()
          setAskEnvelope(true)
        }
      }}
      className="mx-auto w-full max-w-[1440px]"
    >
      {askEnvelope ? (
        <EnvelopeNumberAsk
          kind="repair"
          confirmLabel={tn.submit}
          onCancel={() => setAskEnvelope(false)}
          onConfirm={(n) => {
            // Commit the number into the hidden field first, then submit.
            flushSync(() => {
              setAskEnvelope(false)
              setEnvelope(n)
            })
            formRef.current?.requestSubmit()
          }}
        />
      ) : null}
      {/* Same page shape as New pawn ticket: no visible title row (the
          sidebar is the way back), the view switch on top. */}
      <h1 className="sr-only">{tn.title}</h1>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div
          role="group"
          aria-label={tn.viewLabel}
          className="inline-flex overflow-hidden rounded-md border border-foreground"
        >
          {(['classic', 'simple'] as const).map((v) => {
            const on = view === v
            return (
              <button
                key={v}
                type="button"
                aria-pressed={on}
                onClick={() => persistView(v)}
                className={`inline-flex h-11 items-center px-5 text-sm font-semibold ${FOCUS} ${
                  on ? 'bg-foreground text-white' : 'bg-card text-foreground hover:bg-background'
                }`}
              >
                {v === 'classic' ? tn.viewClassic : tn.viewSimple}
              </button>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Park it in Repair > Drafts — any device can continue it there. */}
          <button
            type="button"
            onClick={onSaveDraft}
            disabled={savingDraft || selectedCustomer == null}
            className={OUTLINE_BTN}
          >
            <FloppyDisk size={16} weight="bold" />
            {savingDraft ? tn.draftSaving : tn.saveDraft}
          </button>
          {/* Move this ticket to an iPad / phone / laptop with a QR code. */}
          <DraftHandoffButton
            kind="repair"
            formId={REPAIR_FORM_ID}
            disabled={selectedCustomer == null}
            className={OUTLINE_BTN}
            onDraftSaved={setSavedDraftId}
            onMoved={onMoved}
          />
        </div>
        {/* Both buttons wait for a customer: say so instead of only greying them. */}
        {selectedCustomer == null ? (
          <p role="status" className="basis-full text-right text-sm font-semibold text-warning">
            {tn.draftNeedsCustomer}
          </p>
        ) : null}
      </div>

      {handoff ? (
        <div
          role="status"
          className={`mb-6 rounded-md border px-3 py-2 text-sm text-foreground ${
            handoff === 'claimed' ? 'border-success/30 bg-success/5' : 'border-warning/40 bg-warning/5'
          }`}
        >
          {handoff === 'claimed' ? t.pawn.new_.handoff.arrived : t.pawn.new_.handoff.invalid}
        </div>
      ) : null}

      {state.error && isCardIdRefusal(state.error) ? (
        // A card deposit over the store's ID limit (patches/0284).
        <div className="mb-6">
          <CardIdNotice code={state.error} />
        </div>
      ) : state.error ? (
        <div className="mb-6 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {state.error === 'photos_invalid'
            ? tn.photosInvalid
            : state.error === 'approval_needs_prices'
              ? tn.approvedAtDropoffNeedsPrices
              : state.error === 'envelope_required'
                ? t.envelope.required
                : state.error === 'deposit_invalid'
                  ? tn.depositInvalid
                  : state.error === 'deposit_over_total'
                    ? tn.depositOverTotal
                : state.error === 'customer_alert_blocked'
                  ? t.common.customerAlerts.blockedError
                  : state.error}
        </div>
      ) : state.fieldErrors && Object.keys(state.fieldErrors).length > 0 ? (
        <div className="mb-6 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {t.common.fixErrorsBelow}
        </div>
      ) : null}

      {/* Line-item hidden fields (server reads li_<n>_* + line_item_count). */}
      <input type="hidden" name="line_item_count" value={items.length} />
      {items.map((li, i) => (
        <div key={`hidden-${li.uid}`}>
          <input type="hidden" name={`li_${i}_item_type`} value={li.item_type} />
          <input type="hidden" name={`li_${i}_karat`} value={li.karat} />
          <input
            type="hidden"
            name={`li_${i}_weight_grams`}
            value={li.weight_grams}
          />
          <input type="hidden" name={`li_${i}_dimension`} value={li.dimension} />
          <input type="hidden" name={`li_${i}_title`} value={lineItemTitle(li)} />
          <input
            type="hidden"
            name={`li_${i}_service_type`}
            value={li.service_type}
          />
          <input
            type="hidden"
            name={`li_${i}_work_needed`}
            value={li.work_needed}
          />
          <input
            type="hidden"
            name={`li_${i}_service_touched`}
            value={li.service_touched ? '1' : '0'}
          />
          <input type="hidden" name={`li_${i}_price`} value={li.price} />
          {/* Paths of the photos the browser already uploaded (patches/0119).
              Here, not in the popup, so a switch to Simple keeps them. */}
          <input
            type="hidden"
            name={`li_${i}_photos`}
            value={JSON.stringify(li.photos.map((p) => p.path))}
          />
        </div>
      ))}

      {/* Ticket-level fields — one source for both views. */}
      <input type="hidden" name="promised_date" value={promisedDate} />
      {/* The deposit taken now and how it was paid (a draft keeps both). */}
      <input type="hidden" name="est_deposit" value={deposit} />
      <input type="hidden" name="deposit_method" value={depositMethod} />
      {savedDraftId ? <input type="hidden" name="draft_id" value={savedDraftId} /> : null}
      <input type="hidden" name="assigned_to" value={assignedTo} />
      <input type="hidden" name="notes_internal" value={notesInternal} />
      <input type="hidden" name="tracking_number" value={envelope} />
      <input
        type="hidden"
        name="approved_at_dropoff"
        value={approvedAtDropoff && canApproveAtDropoff ? '1' : ''}
      />

      {/* Stones submit only while a stone-setting / custom item exists —
          exactly when Classic shows the stones editor (unchanged rule). */}
      {showStones ? (
        <>
          <input type="hidden" name="stone_count" value={stones.length} />
          {stones.map((s, i) => (
            <div key={`hidden-stone-${s.uid}`}>
              <input type="hidden" name={`stone_${i}_type`} value={s.stone_type} />
              <input type="hidden" name={`stone_${i}_shape`} value={s.shape} />
              <input type="hidden" name={`stone_${i}_size_mm`} value={s.size_mm} />
              <input
                type="hidden"
                name={`stone_${i}_weight_carats`}
                value={s.weight_carats}
              />
              <input type="hidden" name={`stone_${i}_color`} value={s.color} />
              <input type="hidden" name={`stone_${i}_clarity`} value={s.clarity} />
              <input
                type="hidden"
                name={`stone_${i}_mounting_type`}
                value={s.mounting_type}
              />
              <input
                type="hidden"
                name={`stone_${i}_mounting_position`}
                value={s.mounting_position}
              />
              <input type="hidden" name={`stone_${i}_source`} value={s.source} />
              <input type="hidden" name={`stone_${i}_notes`} value={s.notes} />
            </div>
          ))}
        </>
      ) : null}

      <QuickCustomerModal
        open={showCustomerModal}
        onClose={() => {
          setShowCustomerModal(false)
          setCustomerScan(null)
        }}
        prefill={customerScan}
        // A repair ticket needs no address (Eddy, 2026-12-14).
        addressRequired={false}
        onCreated={(c) => {
          customerPickerRef.current?.set(c)
          setSelectedCustomer(c)
        }}
      />

      {view === 'simple' ? (
        <SimpleRepairTicketView
          technicians={technicians}
          items={items}
          onAddItem={() => void addItem()}
          onPatchItem={patchItem}
          onRemoveItem={removeItem}
          customer={selectedCustomer}
          onCustomerChange={setSelectedCustomer}
          onNewCustomer={() => setShowCustomerModal(true)}
          customerPickerRef={customerPickerRef}
          customerError={state.fieldErrors?.customer_id}
          itemsError={state.fieldErrors?.line_items}
          promisedDate={promisedDate}
          onPromisedDateChange={setPromisedDate}
          envelope={envelope}
          onEnvelopeChange={setEnvelope}
          assignedTo={assignedTo}
          onAssignedToChange={setAssignedTo}
          deposit={deposit}
          onDepositChange={setDeposit}
          depositMethod={depositMethod}
          onDepositMethodChange={setDepositMethod}
          itemsTotal={itemsTotal}
          unpricedCount={unpricedCount}
          balance={itemsBalance}
          canOpen={canOpen}
          approvedAtDropoff={approvedAtDropoff}
          onApprovedAtDropoffChange={setApprovedAtDropoff}
          canApproveAtDropoff={canApproveAtDropoff}
          blockHint={blockHint}
          submitLabel={pending ? tn.submitting : tn.submit}
          fmtMoney={fmtMoney}
        />
      ) : (
      <div className="space-y-6">
        {/* 1 · Customer */}
        <section className="space-y-2">
          <h2 className={LABEL}>1 · {tn.sectionCustomer}</h2>
          <CustomerPicker
            ref={customerPickerRef}
            name="customer_id"
            required
            enableDlScan
            alertKind="repair"
            onAddFromScan={(scan) => {
              setCustomerScan(scan)
              setShowCustomerModal(true)
            }}
            size="lg"
            initialCustomer={selectedCustomer}
            error={state.fieldErrors?.customer_id}
            onChange={setSelectedCustomer}
            // The picked customer and their repairs on one row, like New
            // pawn ticket (Eddy, 2026-11-26).
            afterSelected={
              selectedCustomer ? <CustomerRepairHistory customerId={selectedCustomer.id} /> : null
            }
            trailing={
              <button
                type="button"
                onClick={() => setShowCustomerModal(true)}
                className={`${OUTLINE_BTN} h-[52px]`}
              >
                <Plus size={14} weight="bold" />
                {tn.newCustomer}
              </button>
            }
          />
          {selectedCustomer ? null : <p className={HINT}>{tn.pickCustomerHelp}</p>}
          <TextConsentAsk customerId={selectedCustomer?.id ?? null} />
        </section>

        {/* 2 · Items — like the pawn ticket: a pill per item type, the items
            in a table, each in its own popup (Photos · Item · Service). */}
        <section className="space-y-3">
          <RepairItemsList
            title={`2 · ${tn.sectionItem}`}
            items={items}
            tenantId={tenantId}
            error={
              state.fieldErrors?.line_items === 'work_required'
                ? tn.railWorkHint
                : state.fieldErrors?.line_items
                  ? tn.atLeastOneItem
                  : null
            }
            onAdd={addItem}
            onPatch={patchItem}
            onRemove={removeItem}
            onMovePhoto={movePhoto}
          />

          {showStones ? (
            <div className="space-y-3 rounded-lg border border-border bg-card p-4">
              <h3 className={LABEL}>{tn.sectionStones}</h3>
              {stones.map((s, idx) => (
                <StoneRowEditor
                  key={s.uid}
                  index={idx}
                  row={s}
                  onChange={(patch) => patchStone(s.uid, patch)}
                  onRemove={() => removeStone(s.uid)}
                />
              ))}
              <button type="button" onClick={addStone} className={OUTLINE_BTN}>
                <Plus size={14} weight="bold" />
                {tn.addStone}
              </button>
            </div>
          ) : null}
        </section>

        {/* 3 · Repair notes */}
        <section>
          <label className="block max-w-3xl space-y-2">
            <span className={`block ${LABEL}`}>3 · {tn.notesInternal}</span>
            <textarea
              rows={3}
              value={notesInternal}
              onChange={(e) => setNotesInternal(e.target.value)}
              className={`block w-full rounded-md border border-border bg-card px-3 py-2.5 text-sm text-foreground outline-none focus:border-blue ${FOCUS}`}
            />
            <span className={`block ${HINT}`}>{tn.notesInternalHelp}</span>
          </label>
        </section>

        {/* Ticket summary bar: terms · summary · balance + actions
            (the same bar as New pawn ticket's loan summary). */}
        <section
          aria-label={tn.railSummaryTitle}
          className="grid grid-cols-1 divide-y divide-border rounded-lg border border-foreground bg-card lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] lg:divide-x lg:divide-y-0"
        >
          {/* a. Technician · pickup · estimate */}
          <div className="space-y-3 p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className={`block ${LABEL}`}>{tn.assignedTo}</span>
                <select
                  value={assignedTo}
                  onChange={(e) => setAssignedTo(e.target.value)}
                  className={INPUT}
                >
                  <option value="">{tn.assignedToNone}</option>
                  {technicians.map((tech) => (
                    <option key={tech.id} value={tech.id}>
                      {tech.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className={`block ${LABEL}`}>{tn.promisedDate}</span>
                <input
                  type="date"
                  value={promisedDate}
                  onChange={(e) => setPromisedDate(e.target.value)}
                  className={`${INPUT} font-mono`}
                />
              </label>
              <MoneyField label={tn.depositLabel} value={deposit} onChange={setDeposit} />
              <DepositMethodField
                deposit={deposit}
                value={depositMethod}
                onChange={setDepositMethod}
                labelClass={LABEL}
                inputClass={INPUT}
              />
              <label className="block space-y-1.5">
                <span className={`block ${LABEL}`}>{t.envelope.label}</span>
                <input
                  maxLength={40}
                  value={envelope}
                  onChange={(e) => setEnvelope(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter here = the button, so the popup can still ask.
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      formRef.current?.requestSubmit()
                    }
                  }}
                  className={`${INPUT} font-mono`}
                />
              </label>
            </div>
            <p className={HINT}>{tn.list.priceHelp}</p>
          </div>

          {/* b. Summary */}
          <dl className="space-y-4 p-5 text-sm">
            <div>
              <dt className={LABEL}>{tn.sectionCustomer}</dt>
              <dd className="mt-1 font-semibold text-foreground">
                {selectedCustomer?.label ?? (
                  <span className="font-normal text-muted">{tn.railNoCustomer}</span>
                )}
              </dd>
            </div>
            <div>
              <dt className={LABEL}>
                {tn.railItemsTitle}{' '}
                <span className="font-mono tabular-nums">({builtItems.length})</span>
              </dt>
              {builtItems.length === 0 ? (
                <dd className="mt-1 text-muted">{tn.railNoItems}</dd>
              ) : (
                builtItems.map((li) => (
                  <dd key={li.uid} className="mt-1 text-foreground">
                    <span className="font-semibold">{lineItemTitle(li)}</span>
                    {li.work_needed.trim() ? (
                      <span className="text-muted"> · {li.work_needed}</span>
                    ) : null}
                  </dd>
                ))
              )}
            </div>
            <div>
              <dt className={LABEL}>{tn.list.itemsTotal}</dt>
              <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-foreground">
                {fmtMoney(itemsTotal)}
              </dd>
              {unpricedCount > 0 ? (
                <dd className="mt-0.5 text-[13px] font-semibold text-warning">
                  {tn.list.notPriced.replace('{n}', String(unpricedCount))}
                </dd>
              ) : null}
            </div>
          </dl>

          {/* c. Balance + actions */}
          <div className="space-y-3 p-5">
            <div>
              <div className={LABEL}>{tn.balanceDue}</div>
              <div className="mt-1 font-mono text-[40px] font-bold leading-tight tabular-nums text-foreground">
                {fmtMoney(itemsBalance)}
              </div>
            </div>
            <DropoffApproval
              checked={approvedAtDropoff}
              onChange={setApprovedAtDropoff}
              enabled={canApproveAtDropoff}
            />
            <button
              type="submit"
              disabled={!canOpen}
              className={`${PRIMARY_BTN} h-14 w-full text-base`}
            >
              <CheckCircle size={18} weight="bold" />
              {pending ? tn.submitting : tn.submit}
            </button>
            <Link href="/repair" className={`${OUTLINE_BTN} w-full`}>
              {t.common.cancel}
            </Link>
            {blockHint ? (
              <p role="status" className={`${HINT} text-center font-semibold text-warning`}>
                {blockHint}
              </p>
            ) : null}
          </div>
        </section>
      </div>
      )}
    </form>
  )
}

/**
 * "Customer was quoted and approved at drop-off" — both views. Off until
 * every item has a price; a ticket opened with it on skips the call and goes
 * to the bench (server: approveRepairQuote).
 */
export function DropoffApproval({
  checked,
  onChange,
  enabled,
  dark = false,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  enabled: boolean
  /** On Simple's navy bottom bar. */
  dark?: boolean
}) {
  const { t } = useI18n()
  const tn = t.repair.new_
  return (
    <div>
      <label
        className={`flex items-start gap-2.5 text-sm font-semibold ${dark ? 'text-white' : 'text-foreground'} ${enabled ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}
      >
        <input
          type="checkbox"
          checked={checked && enabled}
          disabled={!enabled}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 accent-gold"
        />
        <span>{tn.approvedAtDropoff}</span>
      </label>
      <p className={`mt-1 pl-[30px] text-[12.5px] ${dark ? 'text-white/65' : 'text-muted'}`}>
        {enabled ? tn.approvedAtDropoffHelp : tn.approvedAtDropoffNeedsPrices}
      </p>
    </div>
  )
}

/** A money input with its label above and a "$" inside (display-only estimate). */
function MoneyField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <label className="block space-y-1.5">
      <span className={`block ${LABEL}`}>{label}</span>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm font-semibold text-muted">
          $
        </span>
        <input
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="0.00"
          className={`${INPUT} pl-7 font-mono tabular-nums`}
        />
      </div>
    </label>
  )
}

function StoneRowEditor({
  index,
  row,
  onChange,
  onRemove,
}: {
  index: number
  row: StoneRow
  onChange: (patch: Partial<StoneRow>) => void
  onRemove: () => void
}) {
  const { t } = useI18n()
  return (
    <div className="rounded-md border border-border bg-background p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[11px] font-mono text-foreground">
          {t.repair.new_.stoneIndex} {index + 1}
        </span>
        <button
          type="button"
          onClick={onRemove}
          className="inline-flex items-center gap-1 rounded-md border border-danger/30 bg-danger/5 px-2 py-1 text-xs font-medium text-danger hover:bg-danger/10"
        >
          <Trash size={12} weight="bold" />
          {t.repair.new_.removeStone}
        </button>
      </div>
      {/* Values submit through the hidden stone_<n>_* inputs in the form
          root (shared by both views); these controls carry no name. */}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-6">
        <Input
          label={`${t.repair.new_.stoneType} *`}
          value={row.stone_type}
          onChange={(v) => onChange({ stone_type: v })}
          placeholder={t.repair.new_.stoneTypePlaceholder}
          required
          span={2}
        />
        <Input
          label={t.repair.new_.stoneShape}
          value={row.shape}
          onChange={(v) => onChange({ shape: v })}
        />
        <Input
          label={t.repair.new_.stoneSize}
          value={row.size_mm}
          onChange={(v) => onChange({ size_mm: v })}
          type="number"
          step="0.01"
        />
        <Input
          label={t.repair.new_.stoneWeight}
          value={row.weight_carats}
          onChange={(v) => onChange({ weight_carats: v })}
          type="number"
          step="0.001"
        />
        <Input
          label={t.repair.new_.stoneColor}
          value={row.color}
          onChange={(v) => onChange({ color: v })}
        />
        <Input
          label={t.repair.new_.stoneClarity}
          value={row.clarity}
          onChange={(v) => onChange({ clarity: v })}
        />
        <Input
          label={t.repair.new_.mountingType}
          value={row.mounting_type}
          onChange={(v) => onChange({ mounting_type: v })}
        />
        <Input
          label={t.repair.new_.mountingPosition}
          value={row.mounting_position}
          onChange={(v) => onChange({ mounting_position: v })}
        />
        <label className="md:col-span-2 block space-y-1">
          <span className={`block ${LABEL}`}>
            {t.repair.new_.stoneSource}
          </span>
          <select
            value={row.source}
            onChange={(e) =>
              onChange({
                source: e.target.value as 'customer_supplied' | 'shop_supplied',
              })
            }
            className={INPUT}
          >
            <option value="customer_supplied">
              {t.repair.new_.stoneSourceCustomer}
            </option>
            <option value="shop_supplied">
              {t.repair.new_.stoneSourceShop}
            </option>
          </select>
        </label>
        <label className="md:col-span-6 block space-y-1">
          <span className={`block ${LABEL}`}>
            {t.repair.new_.stoneNotes}
          </span>
          <input
            type="text"
            value={row.notes}
            onChange={(e) => onChange({ notes: e.target.value })}
            className={INPUT}
          />
        </label>
      </div>
    </div>
  )
}

function Input({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
  step,
  required,
  span = 1,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  type?: string
  step?: string
  required?: boolean
  span?: number
}) {
  const colSpan =
    span === 2 ? 'md:col-span-2' : span === 3 ? 'md:col-span-3' : ''
  return (
    <label className={`block space-y-1 ${colSpan}`}>
      <span className={`block ${LABEL}`}>{label}</span>
      <input
        type={type}
        step={step}
        value={value}
        required={required}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={INPUT}
      />
    </label>
  )
}
