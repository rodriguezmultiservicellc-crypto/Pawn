'use client'

import { useActionState, useRef, useState, useTransition } from 'react'
import CustomerAlertsPanel from '@/components/customers/CustomerAlertsPanel'
import { BuyerCheckinCard } from '@/components/ffl/BuyerCheckinCard'
import type { CustomerCheckin } from '@/lib/ffl/buyer-checkin-server'
import ChainWarningsSection from '@/components/customers/ChainWarningsSection'
import type { ChainFlagView } from '@/lib/customers/chain-flags-server'
import type { CustomerAlert } from '@/lib/customers/alerts'
import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowLeft,
  CalendarBlank,
  Camera,
  CashRegister,
  ChartBar,
  Coins,
  EnvelopeSimple,
  Eye,
  Files,
  GitMerge,
  Handshake,
  IdentificationCard,
  MapPin,
  Phone,
  ShoppingBag,
  SlidersHorizontal,
  Trash,
  Upload,
  Prohibit,
  User,
  Wrench,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useCan } from '@/lib/permissions/context'
import { DeleteWithReason } from '@/components/deletes/DeleteWithReason'
import { CUSTOMER_DELETE_REASONS } from '@/lib/deletes/rules'
import { deleteErrorText } from '@/lib/deletes/messages'
import { fitPhotoForUpload } from '@/lib/uploads/fit-photo'
import { customerFieldErrorText } from '@/lib/customers/field-errors'
import { PHOTO_ACCEPT, isBrowserRenderableImage } from '@/lib/uploads/mime'
import {
  CustomerFormFields,
  customerFieldTab,
  type CustomerFieldValues,
  type CustomerFormTab,
} from '@/components/customers/CustomerFormFields'
import { PortalInvitePanel } from '@/components/customers/PortalInvitePanel'
import { OfacPanel, type OfacScreeningView } from '@/components/customers/OfacPanel'
import WebcamCapture from '@/components/customers/WebcamCapture'
import {
  banCustomerAction,
  deleteCustomerAction,
  deleteCustomerDocumentAction,
  updateCustomerAction,
  uploadCustomerDocumentAction,
  removeCustomerPhotoAction,
  uploadCustomerPhotoAction,
  type UpdateCustomerState,
} from './actions'
import { PhotoViewer } from '@/components/uploads/PhotoViewer'
import { FOCUS } from '@/lib/ui/ledger'
import type {
  CommPreference,
  CustomerDocKind,
  IdDocumentType,
  Language,
  LayawayStatus,
  LoanStatus,
  RepairStatus,
  SaleKind,
  SaleStatus,
  ServiceType,
} from '@/types/database-aliases'
import { ServiceTypeBadge } from '@/components/repair/ServiceTypeBadge'
import { StatusBadge as RepairStatusBadge } from '@/components/repair/StatusBadge'
import {
  LayawayStatusBadge,
  SaleStatusBadge,
} from '@/components/pos/Badges'
import { CustomerTextConsentPanel } from '@/components/comms/MessagesPanel'
import StoreCreditPanel, {
  type StoreCreditEventView,
} from '@/components/store-credit/StoreCreditPanel'
import { saleHref } from '@/lib/pos/sale-href'
import LoyaltyPanel, {
  type LoyaltyEventView,
} from '@/components/loyalty/LoyaltyPanel'
import { shortDate, shortDateTime } from '@/lib/format/money'
import { CallButton } from '@/components/phone/CallButton'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

/**
 * Map a flat string-only echo from the server-action error response back
 * into CustomerFieldValues so uncontrolled inputs can be repopulated
 * after React 19's auto-form-reset.
 */
function echoToCustomerFieldValues(
  echo: Record<string, string>,
  fallback: CustomerFieldValues,
): CustomerFieldValues {
  const s = (k: string): string | null => {
    const v = echo[k]
    return v == null || v === '' ? null : v
  }
  const num = (k: string): number | null => {
    const v = echo[k]
    if (v == null || v === '') return null
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return {
    ...fallback,
    first_name: echo.first_name ?? '',
    last_name: echo.last_name ?? '',
    middle_name: s('middle_name'),
    date_of_birth: s('date_of_birth'),
    phone: s('phone'),
    phone_alt: s('phone_alt'),
    email: s('email'),
    address1: s('address1'),
    address2: s('address2'),
    city: s('city'),
    state: s('state'),
    zip: s('zip'),
    country: echo.country || 'US',
    id_type: (s('id_type') as IdDocumentType | null) ?? null,
    id_number: s('id_number'),
    id_state: s('id_state'),
    id_country: echo.id_country || 'US',
    id_expiry: s('id_expiry'),
    comm_preference: (echo.comm_preference || 'sms') as CommPreference,
    language: (echo.language || 'en') as Language,
    marketing_opt_in: echo.marketing_opt_in === 'on',
    height_inches: num('height_inches'),
    weight_lbs: num('weight_lbs'),
    sex: s('sex'),
    hair_color: s('hair_color'),
    eye_color: s('eye_color'),
    race: s('race'),
    identifying_marks: s('identifying_marks'),
    place_of_employment: s('place_of_employment'),
    notes: s('notes'),
    tags:
      typeof echo.tags === 'string' && echo.tags.trim() !== ''
        ? echo.tags.split(',').map((t) => t.trim()).filter(Boolean)
        : [],
  }
}

export type CustomerLoanRow = {
  id: string
  ticket_number: string
  principal: number
  due_date: string
  status: LoanStatus
  created_at: string
}

export type CustomerRepairRow = {
  id: string
  ticket_number: string
  service_type: ServiceType
  title: string
  promised_date: string | null
  status: RepairStatus
  balance_due: number | null
  created_at: string
}

export type CustomerSaleRow = {
  id: string
  layaway_id: string | null
  sale_number: string
  sale_kind: SaleKind
  status: SaleStatus
  total: number
  completed_at: string | null
  created_at: string
}

export type CustomerLayawayRow = {
  id: string
  layaway_number: string
  status: LayawayStatus
  total_due: number
  paid_total: number
  balance_remaining: number
  first_payment_due: string | null
  created_at: string
}

export type CustomerDocumentItem = {
  id: string
  kind: CustomerDocKind
  mime_type: string | null
  id_type: IdDocumentType | null
  id_number: string | null
  id_state: string | null
  id_expiry: string | null
  created_at: string
  signed_url: string | null
}

type CustomerRecord = {
  id: string
  tenant_id: string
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
  height_inches: number | null
  weight_lbs: number | null
  sex: string | null
  hair_color: string | null
  eye_color: string | null
  race: string | null
  identifying_marks: string | null
  place_of_employment: string | null
  notes: string | null
  tags: string[] | null
  is_banned: boolean
  banned_reason: string | null
  banned_at: string | null
  banned_by: string | null
  created_at: string
  updated_at: string
}

export type PortalInfo = {
  hasPortalAccess: boolean
  lastInvite: {
    sentAt: string
    expiresAt: string
    consumedAt: string | null
  } | null
  canManage: boolean
  portalLoginUrl: string
}

type DetailTab =
  | CustomerFormTab
  | 'documents'
  | 'pawns'
  | 'repairs'
  | 'sales'
  | 'layaways'

const FORM_TABS: readonly DetailTab[] = ['personal', 'identification', 'preferences']

export type CustomerActivityCounts = {
  loans: number
  loansOpen: number
  repairs: number
  sales: number
  layaways: number
  layawaysOpen: number
}

export default function CustomerDetail({
  customer,
  documents,
  hasPawn = false,
  hasRepair = false,
  hasRetail = false,
  showSalesCrm,
  counts,
  photoSignedUrl,
  loans = [],
  repairs = [],
  sales = [],
  layaways = [],
  portal,
  loyalty,
  storeCredit,
  ofac,
  textConsent,
  canDeleteDocuments,
  canDelete = false,
  canMerge = false,
  justMerged = false,
  alerts,
  buyerCheckin,
}: {
  /** Customer alerts (patches/0222) + who may add / remove them. */
  /** Firearm buyer check-in (patches/0298): null = this store / person has no such card. */
  buyerCheckin?: { checkin: CustomerCheckin | null } | null
  alerts: {
    list: CustomerAlert[]
    canAdd: boolean
    canRemove: boolean
    /** Chain warnings (patches/0224): null when the store is not in a chain. */
    chain: { approved: ChainFlagView[]; filedHere: ChainFlagView[] } | null
    /** 'customers.chain_flag'. */
    canFlag: boolean
  }
  customer: CustomerRecord
  documents: CustomerDocumentItem[]
  /** 'customers.documents_delete': may remove an ID scan or signature. */
  canDeleteDocuments: boolean
  /** 'customers.delete': may delete this customer (patches/0159 / 0191). */
  canDelete?: boolean
  /** 'customers.merge': may merge a duplicate into this record. */
  canMerge?: boolean
  /** Arrived here right after a merge (?merged=1). */
  justMerged?: boolean
  hasPawn?: boolean
  hasRepair?: boolean
  hasRetail?: boolean
  /** The store has the Sales CRM on and the person holds 'clienteling.use': show the button to its page. */
  showSalesCrm: boolean
  /** Totals for the Activity card (the tab lists show the newest 10). */
  counts: CustomerActivityCounts
  photoSignedUrl?: string | null
  loans?: CustomerLoanRow[]
  repairs?: CustomerRepairRow[]
  sales?: CustomerSaleRow[]
  layaways?: CustomerLayawayRow[]
  portal: PortalInfo
  loyalty: {
    enabled: boolean
    balance: number
    referralCode: string | null
    recentEvents: LoyaltyEventView[]
    redemptionRate: number
    canAdjust: boolean
  }
  storeCredit: {
    enabled: boolean
    balance: number
    recentEvents: StoreCreditEventView[]
    canAdjust: boolean
  }
  ofac: { enabled: boolean; latest: OfacScreeningView | null; canReview: boolean }
  /** Text consent + its history (patches/0142). */
  textConsent: Omit<React.ComponentProps<typeof CustomerTextConsentPanel>, 'customerId'>
}) {
  const { t } = useI18n()
  const timeZone = useShopTimeZone()
  const td = t.customers.detail

  const [state, formAction, pending] = useActionState<
    UpdateCustomerState,
    FormData
  >(updateCustomerAction, {})

  const fieldError = (key: string) => customerFieldErrorText(t, state.fieldErrors?.[key])

  const recordInitial: CustomerFieldValues = {
    first_name: customer.first_name,
    last_name: customer.last_name,
    middle_name: customer.middle_name,
    date_of_birth: customer.date_of_birth,
    phone: customer.phone,
    phone_alt: customer.phone_alt,
    email: customer.email,
    address1: customer.address1,
    address2: customer.address2,
    city: customer.city,
    state: customer.state,
    zip: customer.zip,
    country: customer.country ?? 'US',
    id_type: customer.id_type,
    id_number: customer.id_number,
    id_state: customer.id_state,
    id_country: customer.id_country ?? 'US',
    id_expiry: customer.id_expiry,
    comm_preference: customer.comm_preference,
    language: customer.language,
    marketing_opt_in: customer.marketing_opt_in,
    height_inches: customer.height_inches,
    weight_lbs: customer.weight_lbs,
    sex: customer.sex,
    hair_color: customer.hair_color,
    eye_color: customer.eye_color,
    race: customer.race,
    identifying_marks: customer.identifying_marks,
    place_of_employment: customer.place_of_employment,
    notes: customer.notes,
    tags: customer.tags ?? [],
  }

  const [tab, setTab] = useState<DetailTab>('personal')

  // The form uses uncontrolled defaultValue inputs. React 19 auto-resets
  // <form action={fn}> after submission, so on a validation error we
  // bump a key + repopulate from the echoed FormData so the operator's
  // edits aren't lost. On an error, the tab of the first bad field opens —
  // the other tabs' fields are hidden, and an error there would go unseen.
  //
  // Implemented via the official "compute state during render based on
  // prev state" pattern (https://react.dev/reference/react/useState
  // #storing-information-from-previous-renders).
  const initial: CustomerFieldValues = state.values
    ? echoToCustomerFieldValues(state.values, recordInitial)
    : recordInitial
  const [lastState, setLastState] = useState(state)
  const [formGen, setFormGen] = useState(0)
  if (state !== lastState) {
    setLastState(state)
    if (state.values) setFormGen((g) => g + 1)
    const firstBad = Object.keys(state.fieldErrors ?? {})[0]
    if (firstBad) setTab(customerFieldTab(firstBad))
  }

  const formTab: CustomerFormTab | null = FORM_TABS.includes(tab)
    ? (tab as CustomerFormTab)
    : null

  const tabs: { key: DetailTab; label: string; icon: React.ReactNode; count?: number }[] = [
    { key: 'personal', label: td.tabPersonal, icon: <User size={14} weight="bold" /> },
    { key: 'identification', label: td.tabIdentification, icon: <IdentificationCard size={14} weight="bold" /> },
    { key: 'preferences', label: td.tabPreferences, icon: <SlidersHorizontal size={14} weight="bold" /> },
    { key: 'documents', label: td.tabDocuments, icon: <Files size={14} weight="bold" />, count: documents.length },
    ...(hasPawn
      ? [{ key: 'pawns' as const, label: t.pawn.customerLoans.title, icon: <Coins size={14} weight="bold" />, count: counts.loans }]
      : []),
    ...(hasRepair
      ? [{ key: 'repairs' as const, label: t.repair.customerTickets.title, icon: <Wrench size={14} weight="bold" />, count: counts.repairs }]
      : []),
    ...(hasRetail
      ? [
          { key: 'sales' as const, label: t.pos.customerSales.title, icon: <CashRegister size={14} weight="bold" />, count: counts.sales },
          { key: 'layaways' as const, label: t.pos.customerLayaways.title, icon: <ShoppingBag size={14} weight="bold" />, count: counts.layaways },
        ]
      : []),
  ]

  // The shop's today, for "ID expired" (rule 26 counts an expired ID as missing).
  const shopToday = new Date().toLocaleDateString('en-CA', { timeZone })
  const idExpired = !!customer.id_expiry && customer.id_expiry < shopToday
  const place = [customer.city, customer.state].filter(Boolean).join(', ')

  return (
    <div className="space-y-6">
      {/* HEADER — back, photo, name, actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Link
            href="/customers"
            title={t.customers.backToList}
            aria-label={t.customers.backToList}
            className={`text-muted transition-colors hover:text-foreground ${FOCUS}`}
          >
            <ArrowLeft size={20} weight="bold" />
          </Link>
          <PhotoBlock customerId={customer.id} signedUrl={photoSignedUrl ?? null} />
          <div className="min-w-0">
            <h1 className="font-display text-3xl font-bold text-navy">
              {customer.last_name}, {customer.first_name}
              {customer.middle_name ? ` ${customer.middle_name}` : ''}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-secondary">
              <span className="inline-flex items-center gap-1">
                <CalendarBlank size={14} />
                {td.customerSince} {shortDate(customer.created_at, timeZone)}
              </span>
              {customer.is_banned ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-danger/30 bg-danger/5 px-2 py-0.5 text-xs font-medium text-danger">
                  <Prohibit size={12} weight="bold" />
                  {t.customers.bannedBadge}
                </span>
              ) : null}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* The Sales CRM has its own page (it was a tab until 2026-12-15). */}
          {showSalesCrm ? (
            <Link
              href={`/customers/${customer.id}/sales-crm`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gold px-3 py-1.5 text-xs font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
            >
              <Handshake size={12} weight="bold" />
              {t.clienteling.tab}
            </Link>
          ) : null}
          <Link
            href={`/customers/dashboard/${customer.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-blue/40 hover:bg-blue/5 hover:text-blue"
          >
            <ChartBar size={12} weight="bold" />
            {td.openDashboard}
          </Link>
          {canMerge ? (
            <Link
              href={`/customers/merge?keep=${customer.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-blue/40 hover:bg-blue/5 hover:text-blue"
            >
              <GitMerge size={12} weight="bold" />
              {t.customers.mergeIntoThis}
            </Link>
          ) : null}
          {/* Outside the edit form: the delete dialog has a form of its own
              (rule 44). Permission 'customers.delete'. */}
          {canDelete ? <DeleteCustomerButton customerId={customer.id} /> : null}
        </div>
      </div>

      {justMerged ? (
        <div className="rounded-xl border border-success/30 bg-success/5 px-4 py-3 text-sm text-success">
          {t.customers.mergedBanner}
        </div>
      ) : null}

      {customer.is_banned ? (
        <div className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          <span className="font-semibold">{t.customers.isBanned}</span>
          {customer.banned_reason ? ` — ${customer.banned_reason}` : ''}
        </div>
      ) : null}

      {buyerCheckin ? <BuyerCheckinCard customerId={customer.id} checkin={buyerCheckin.checkin} /> : null}

      <CustomerAlertsPanel
        customerId={customer.id}
        alerts={alerts.list}
        canAdd={alerts.canAdd}
        canRemove={alerts.canRemove}
        timeZone={timeZone}
      />

      {alerts.chain ? (
        <ChainWarningsSection
          customerId={customer.id}
          approved={alerts.chain.approved}
          filedHere={alerts.chain.filedHere}
          canFlag={alerts.canFlag}
          timeZone={timeZone}
        />
      ) : null}

      {state.error ? (
        <div className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          {state.error}
        </div>
      ) : state.fieldErrors && Object.keys(state.fieldErrors).length > 0 ? (
        <div className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          {t.common.fixErrorsBelow}
        </div>
      ) : null}
      {state.ok ? (
        <div className="rounded-xl border border-success/30 bg-success/5 px-4 py-3 text-sm text-success">
          {t.common.save} ✓
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* MAIN — tabbed card */}
        <div className="min-w-0 lg:col-span-2">
          <div className="rounded-xl border border-border bg-card p-6">
            <div
              role="tablist"
              className="-mx-6 mb-6 flex flex-wrap gap-2 border-b border-border px-6 pb-3"
            >
              {tabs.map((x) => {
                const active = tab === x.key
                return (
                  <button
                    key={x.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(x.key)}
                    className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${FOCUS} ${
                      active
                        ? 'bg-navy text-white'
                        : 'text-muted hover:bg-background hover:text-navy'
                    }`}
                  >
                    {x.icon}
                    {x.label}
                    {x.count != null && x.count > 0 ? (
                      <span
                        className={`rounded-full px-1.5 font-mono text-xs ${
                          active ? 'bg-white/20 text-white' : 'bg-background text-muted'
                        }`}
                      >
                        {x.count}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>

            {/* ONE form for Personal / Identification / Preferences. The
                sections of the other two tabs stay mounted (hidden), so Save
                sends every field. A browser "required" check on a hidden
                field opens that field's tab first. */}
            <form
              action={formAction}
              className={formTab ? 'space-y-6' : 'hidden'}
              onInvalidCapture={(e) => {
                const holder = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]')
                const key = holder?.dataset.tab as CustomerFormTab | undefined
                if (key && key !== tab) setTab(key)
              }}
            >
              <input type="hidden" name="id" value={customer.id} />
              <CustomerFormFields
                key={formGen}
                initial={initial}
                fieldError={fieldError}
                hasPawn={hasPawn}
                tab={formTab ?? 'personal'}
              />
              <div className="flex items-center justify-end border-t border-border pt-4">
                <button
                  type="submit"
                  disabled={pending}
                  className="rounded-xl bg-gold px-5 py-2.5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
                >
                  {pending ? t.common.saving : t.customers.submitUpdate}
                </button>
              </div>
            </form>

            {/* Ban has its own action — under the form, never inside it. */}
            {tab === 'preferences' ? (
              <div className="mt-6 border-t border-border pt-6">
                <BanSection
                  customerId={customer.id}
                  isBanned={customer.is_banned}
                  bannedReason={customer.banned_reason}
                />
              </div>
            ) : null}

            <div className={tab === 'documents' ? '' : 'hidden'}>
              <DocumentsPanel
                customerId={customer.id}
                documents={documents}
                defaultIdType={customer.id_type}
                defaultIdNumber={customer.id_number}
                defaultIdState={customer.id_state}
                defaultIdExpiry={customer.id_expiry}
                canDelete={canDeleteDocuments}
              />
            </div>

            {hasPawn && tab === 'pawns' ? (
              <CustomerLoansPanel customerId={customer.id} loans={loans} />
            ) : null}
            {hasRepair && tab === 'repairs' ? (
              <CustomerRepairsPanel customerId={customer.id} repairs={repairs} />
            ) : null}
            {hasRetail && tab === 'sales' ? (
              <CustomerSalesPanel customerId={customer.id} sales={sales} />
            ) : null}
            {hasRetail && tab === 'layaways' ? (
              <CustomerLayawaysPanel customerId={customer.id} layaways={layaways} />
            ) : null}
          </div>
        </div>

        {/* SIDEBAR */}
        <div className="min-w-0 space-y-4">
          <div className="rounded-xl border border-border bg-card p-5">
            <h3 className="mb-3 text-sm font-semibold text-navy">{td.quickInfo}</h3>
            <IdScanBlock documents={documents} />
            <div className="mt-4 space-y-3 text-sm">
              {customer.phone ? (
                <div className="flex items-center gap-2 text-text-secondary">
                  <Phone size={14} className="shrink-0 text-muted" />
                  <span>{customer.phone}</span>
                  <CallButton phone={customer.phone} />
                </div>
              ) : null}
              {customer.phone_alt ? (
                <div className="flex items-center gap-2 text-text-secondary">
                  <Phone size={14} className="shrink-0 text-muted" />
                  <span>{customer.phone_alt}</span>
                  <CallButton phone={customer.phone_alt} />
                </div>
              ) : null}
              {customer.email ? (
                <div className="flex items-center gap-2 text-text-secondary">
                  <EnvelopeSimple size={14} className="shrink-0 text-muted" />
                  <span className="truncate">{customer.email}</span>
                </div>
              ) : null}
              {!customer.phone && !customer.phone_alt && !customer.email ? (
                <div className="text-muted">{td.noContact}</div>
              ) : null}
              {place ? (
                <div className="flex items-center gap-2 text-text-secondary">
                  <MapPin size={14} className="shrink-0 text-muted" />
                  <span>{place}</span>
                </div>
              ) : null}
              {customer.id_type || customer.id_number ? (
                <div className="flex items-start gap-2 text-text-secondary">
                  <IdentificationCard size={14} className="mt-0.5 shrink-0 text-muted" />
                  <span>
                    {customer.id_type ? labelForIdType(customer.id_type, t) : ''}
                    {customer.id_number ? (
                      <span className="ml-1 font-mono">{customer.id_number}</span>
                    ) : null}
                    {customer.id_expiry ? (
                      <span className={`block text-xs ${idExpired ? 'font-semibold text-danger' : 'text-muted'}`}>
                        {t.customers.idExpiry} {shortDate(customer.id_expiry, timeZone)}
                        {idExpired ? ` · ${td.idExpired}` : ''}
                      </span>
                    ) : null}
                  </span>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-border pt-3">
                <span className="text-muted">{t.customers.language}</span>
                <span className="text-navy">{t.lang[customer.language]}</span>
              </div>
            </div>
          </div>

          {hasPawn || hasRepair || hasRetail ? (
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="mb-3 text-sm font-semibold text-navy">{td.activity}</h3>
              <div className="space-y-2">
                {hasPawn ? (
                  <ActivityRow
                    icon={<Coins size={14} className="text-gold" />}
                    label={t.pawn.customerLoans.title}
                    count={counts.loans}
                    open={counts.loansOpen}
                    onClick={() => setTab('pawns')}
                  />
                ) : null}
                {hasRepair ? (
                  <ActivityRow
                    icon={<Wrench size={14} className="text-blue" />}
                    label={t.repair.customerTickets.title}
                    count={counts.repairs}
                    onClick={() => setTab('repairs')}
                  />
                ) : null}
                {hasRetail ? (
                  <>
                    <ActivityRow
                      icon={<CashRegister size={14} className="text-success" />}
                      label={t.pos.customerSales.title}
                      count={counts.sales}
                      onClick={() => setTab('sales')}
                    />
                    <ActivityRow
                      icon={<ShoppingBag size={14} className="text-success" />}
                      label={t.pos.customerLayaways.title}
                      count={counts.layaways}
                      open={counts.layawaysOpen}
                      onClick={() => setTab('layaways')}
                    />
                  </>
                ) : null}
              </div>
            </div>
          ) : null}

          <OfacPanel
            customerId={customer.id}
            enabled={ofac.enabled}
            latest={ofac.latest}
            canReview={ofac.canReview}
          />

          <StoreCreditPanel
            enabled={storeCredit.enabled}
            customerId={customer.id}
            customerName={`${customer.first_name} ${customer.last_name}`}
            balance={storeCredit.balance}
            recentEvents={storeCredit.recentEvents}
            canAdjust={storeCredit.canAdjust}
          />

          <LoyaltyPanel
            enabled={loyalty.enabled}
            customer={{
              id: customer.id,
              first_name: customer.first_name,
              last_name: customer.last_name,
              loyalty_points_balance: loyalty.balance,
              referral_code: loyalty.referralCode,
              is_banned: !!customer.is_banned,
            }}
            recentEvents={loyalty.recentEvents}
            redemptionRate={loyalty.redemptionRate}
            canAdjust={loyalty.canAdjust}
          />

          <CustomerTextConsentPanel customerId={customer.id} {...textConsent} />

          <PortalInvitePanel
            customerId={customer.id}
            customerEmail={customer.email}
            hasPortalAccess={portal.hasPortalAccess}
            lastInvite={portal.lastInvite}
            canManage={portal.canManage}
            portalLoginUrl={portal.portalLoginUrl}
          />
        </div>
      </div>
    </div>
  )
}

/** One line of the Activity card; a click opens that tab. */
function ActivityRow({
  icon,
  label,
  count,
  open,
  onClick,
}: {
  icon: React.ReactNode
  label: string
  count: number
  /** Open / active ones, shown next to the total when there are any. */
  open?: number
  onClick: () => void
}) {
  const { t } = useI18n()
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between rounded-lg bg-background p-2.5 text-left transition-colors hover:bg-border/50 ${FOCUS}`}
    >
      <span className="flex items-center gap-2 text-sm text-navy">
        {icon}
        {label}
      </span>
      <span className="text-right">
        <span className="font-mono text-sm font-semibold text-navy">{count}</span>
        {open ? (
          <span className="ml-1 text-xs text-muted">
            ({t.customers.detail.activeCount.replace('{n}', String(open))})
          </span>
        ) : null}
      </span>
    </button>
  )
}

function CustomerSalesPanel({
  customerId,
  sales,
}: {
  customerId: string
  sales: CustomerSaleRow[]
}) {
  const { t } = useI18n()
  return (
    <section>
      <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
        <span>{t.pos.customerSales.title}</span>
        <Link
          href={`/pos/sales?customer=${customerId}`}
          className="text-xs font-semibold normal-case tracking-normal text-blue hover:underline"
        >
          {t.pos.customerSales.viewAll}
        </Link>
      </div>
      {sales.length === 0 ? (
        <p className="mt-2 text-sm text-muted">
          {t.pos.customerSales.empty}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-border rounded-md border border-border">
          {sales.map((s) => (
            <li key={s.id}>
              <Link
                href={saleHref(s)}
                className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-background"
              >
                <div className="font-mono text-xs text-foreground">
                  {s.sale_number}
                </div>
                <div className="flex-1 px-3 font-mono text-xs text-foreground">
                  {s.total.toLocaleString('en-US', {
                    style: 'currency',
                    currency: 'USD',
                    minimumFractionDigits: 2,
                  })}
                </div>
                <div className="font-mono text-xs text-muted">
                  {(s.completed_at ?? s.created_at).slice(0, 10)}
                </div>
                <SaleStatusBadge status={s.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function CustomerLayawaysPanel({
  customerId,
  layaways,
}: {
  customerId: string
  layaways: CustomerLayawayRow[]
}) {
  const { t } = useI18n()
  return (
    <section>
      <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
        <span>{t.pos.customerLayaways.title}</span>
        <Link
          href={`/pos/layaways?customer=${customerId}`}
          className="text-xs font-semibold normal-case tracking-normal text-blue hover:underline"
        >
          {t.pos.customerLayaways.viewAll}
        </Link>
      </div>
      {layaways.length === 0 ? (
        <p className="mt-2 text-sm text-muted">
          {t.pos.customerLayaways.empty}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-border rounded-md border border-border">
          {layaways.map((l) => (
            <li key={l.id}>
              <Link
                href={`/pos/layaways/${l.id}`}
                className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-background"
              >
                <div className="font-mono text-xs text-foreground">
                  {l.layaway_number}
                </div>
                <div className="flex-1 px-3 font-mono text-xs text-foreground">
                  {l.balance_remaining.toLocaleString('en-US', {
                    style: 'currency',
                    currency: 'USD',
                    minimumFractionDigits: 2,
                  })}
                </div>
                <div className="font-mono text-xs text-muted">
                  {l.first_payment_due ?? '—'}
                </div>
                <LayawayStatusBadge status={l.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function CustomerRepairsPanel({
  customerId,
  repairs,
}: {
  customerId: string
  repairs: CustomerRepairRow[]
}) {
  const { t } = useI18n()
  return (
    <section>
      <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
        <span>{t.repair.customerTickets.title}</span>
        <Link
          href={`/repair?customer=${customerId}`}
          className="text-xs font-semibold normal-case tracking-normal text-blue hover:underline"
        >
          {t.repair.customerTickets.viewAll}
        </Link>
      </div>
      {repairs.length === 0 ? (
        <p className="mt-2 text-sm text-muted">{t.repair.customerTickets.empty}</p>
      ) : (
        <ul className="mt-2 divide-y divide-border rounded-md border border-border">
          {repairs.map((r) => (
            <li key={r.id}>
              <Link
                href={`/repair/${r.id}`}
                className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-background"
              >
                <div className="font-mono text-xs text-foreground">
                  {r.ticket_number}
                </div>
                <ServiceTypeBadge type={r.service_type} />
                <div className="flex-1 px-2 text-xs text-foreground line-clamp-1">
                  {r.title}
                </div>
                <div className="font-mono text-xs text-muted">
                  {r.promised_date ?? '—'}
                </div>
                <div className="font-mono text-xs text-foreground">
                  {r.balance_due == null
                    ? '—'
                    : r.balance_due.toLocaleString('en-US', {
                        style: 'currency',
                        currency: 'USD',
                        minimumFractionDigits: 2,
                      })}
                </div>
                <RepairStatusBadge status={r.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function CustomerLoansPanel({
  customerId,
  loans,
}: {
  customerId: string
  loans: CustomerLoanRow[]
}) {
  const { t } = useI18n()
  const STATUS_BADGE: Record<LoanStatus, { bg: string; text: string }> = {
    active: { bg: 'bg-success/10 border-success/30', text: 'text-success' },
    extended: { bg: 'bg-success/10 border-success/30', text: 'text-success' },
    partial_paid: {
      bg: 'bg-warning/10 border-warning/30',
      text: 'text-warning',
    },
    redeemed: { bg: 'bg-background border-border', text: 'text-muted' },
    forfeited: { bg: 'bg-background border-border', text: 'text-muted' },
    voided: { bg: 'bg-background border-border', text: 'text-muted' },
  }
  const STATUS_LABEL: Record<LoanStatus, string> = {
    active: t.pawn.statusActive,
    extended: t.pawn.statusExtended,
    partial_paid: t.pawn.statusPartialPaid,
    redeemed: t.pawn.statusRedeemed,
    forfeited: t.pawn.statusForfeited,
    voided: t.pawn.statusVoided,
  }
  return (
    <section>
      <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
        <span>{t.pawn.customerLoans.title}</span>
        <Link
          href={`/pawn?customer=${customerId}`}
          className="text-xs font-semibold normal-case tracking-normal text-blue hover:underline"
        >
          {t.pawn.customerLoans.viewAll}
        </Link>
      </div>
      {loans.length === 0 ? (
        <p className="mt-2 text-sm text-muted">{t.pawn.customerLoans.empty}</p>
      ) : (
        <ul className="mt-2 divide-y divide-border rounded-md border border-border">
          {loans.map((l) => {
            const badge = STATUS_BADGE[l.status]
            return (
              <li key={l.id}>
                <Link
                  href={`/pawn/${l.id}`}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-background"
                >
                  <div className="font-mono text-xs text-foreground">
                    {l.ticket_number}
                  </div>
                  <div className="flex-1 px-3 font-mono text-xs text-foreground">
                    {l.principal.toLocaleString('en-US', {
                      style: 'currency',
                      currency: 'USD',
                      minimumFractionDigits: 2,
                    })}
                  </div>
                  <div className="font-mono text-xs text-muted">{l.due_date}</div>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${badge.bg} ${badge.text}`}
                  >
                    {STATUS_LABEL[l.status]}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/**
 * The customer's ID scan, surfaced in the record header so staff can eyeball it
 * against the person in front of them without scrolling to Documents.
 *
 * Deliberately a THUMBNAIL that opens the full scan on a click (the photo
 * viewer; a PDF in a new tab), not a banner.
 * DESIGN-lunaazul.md: ID scans are "never rendered at hero scale, never shown
 * in any browse surface". A customer's detail page is the record itself rather
 * than a browse surface, so a small gated tile here is consistent — a
 * full-bleed image of someone's driver's license on a shop-floor monitor is
 * not. The URL is the same 1h signed URL the Documents section uses (rule 12);
 * the bucket stays private.
 *
 * Shows an explicit empty tile when nothing is on file: for a pawn the missing
 * ID is the thing staff most need to notice, so it should not render as blank
 * space.
 */
function IdScanBlock({ documents }: { documents: CustomerDocumentItem[] }) {
  const { t } = useI18n()
  const [viewing, setViewing] = useState(false)

  // Most recent first — page.tsx orders by created_at desc.
  const scan = documents.find(
    (d) => d.kind === 'id_scan' && Boolean(d.signed_url),
  )

  if (!scan) {
    return (
      <div className="w-full">
        <div className="flex h-28 w-full items-center justify-center rounded-xl border border-dashed border-border bg-background text-center">
          <span className="px-2 text-xs text-muted">
            {t.customers.idScanNone}
          </span>
        </div>
      </div>
    )
  }

  // NOT just startsWith('image/') — HEIC is an image that Chrome, Edge and
  // Firefox refuse to paint, so an <img> would render broken on the shop's
  // own machines. Those fall through to the link tile below.
  const isImage = isBrowserRenderableImage(scan.mime_type)
  const tileClass = `group relative block h-28 w-full overflow-hidden rounded-xl border border-border bg-background transition-all hover:-translate-y-0.5 hover:shadow-lg ${FOCUS}`
  const tileInner = (
    <>
      {isImage ? (
        <Image
          src={scan.signed_url as string}
          alt={t.customers.documentIdScan}
          fill
          sizes="176px"
          unoptimized
          className="object-cover"
        />
      ) : (
        // PDFs and anything else that cannot render as an <img>.
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted">
          <Eye size={20} weight="light" />
          <span className="text-xs">{t.customers.idScanOpen}</span>
        </div>
      )}
      <div className="absolute inset-0 flex items-center justify-center bg-navy/40 opacity-0 transition-opacity group-hover:opacity-100">
        <Eye size={20} weight="bold" className="text-white" />
      </div>
    </>
  )

  return (
    <div className="w-full">
      {/* An image opens big in the viewer (view only); a PDF in a new tab. */}
      {isImage ? (
        <button
          type="button"
          onClick={() => setViewing(true)}
          title={t.customers.idScanOpen}
          className={`${tileClass} cursor-zoom-in`}
        >
          {tileInner}
        </button>
      ) : (
        <a
          href={scan.signed_url ?? undefined}
          target="_blank"
          rel="noopener noreferrer"
          title={t.customers.idScanOpen}
          className={tileClass}
        >
          {tileInner}
        </a>
      )}
      {isImage ? (
        <PhotoViewer
          photos={[{ path: scan.id, url: scan.signed_url, name: t.customers.documentIdScan }]}
          index={viewing ? 0 : null}
          onIndex={(i) => setViewing(i != null)}
          noMain
        />
      ) : null}
      <div className="mt-1 truncate text-center text-xs text-muted">
        {scan.id_type
          ? `${labelForIdType(scan.id_type, t)}${scan.id_state ? ` · ${scan.id_state}` : ''}`
          : t.customers.documentIdScan}
      </div>
    </div>
  )
}

function PhotoBlock({
  customerId,
  signedUrl,
}: {
  customerId: string
  signedUrl: string | null
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLInputElement>(null)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  // With a photo, a click opens it big (Replace / Remove); without one, a
  // click picks a photo.
  const [viewing, setViewing] = useState(false)

  function onPick() {
    setError(null)
    ref.current?.click()
  }

  function upload(picked: File) {
    startTransition(async () => {
      setError(null)
      // HEIC becomes JPEG and a big photo shrinks (lib/uploads/fit-photo).
      const fd = new FormData()
      fd.set('customer_id', customerId)
      fd.set('file', await fitPhotoForUpload(picked))
      const res = await uploadCustomerPhotoAction(fd)
      if (res.error) setError(res.error)
    })
  }

  function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0]
    e.target.value = ''
    if (picked) upload(picked)
  }

  function removePhoto() {
    startTransition(async () => {
      setError(null)
      const fd = new FormData()
      fd.set('customer_id', customerId)
      const res = await removeCustomerPhotoAction(fd)
      if (res.error) setError(res.error)
      else setViewing(false)
    })
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          if (signedUrl) {
            setError(null)
            setViewing(true)
          } else onPick()
        }}
        disabled={pending}
        className={`group relative h-24 w-24 overflow-hidden rounded-full border border-border bg-background disabled:opacity-50 ${signedUrl ? 'cursor-zoom-in' : ''} ${FOCUS}`}
        title={signedUrl ? t.common.photoStrip.view : t.common.photoStrip.add}
        aria-label={signedUrl ? t.common.photoStrip.view : t.common.photoStrip.add}
      >
        {signedUrl ? (
          <Image
            src={signedUrl}
            alt=""
            fill
            sizes="96px"
            unoptimized
            className="object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted">
            <User size={36} weight="light" />
          </div>
        )}
        <div className="absolute inset-0 flex items-center justify-center bg-navy/40 opacity-0 transition-opacity group-hover:opacity-100">
          {signedUrl ? (
            <Eye size={20} weight="bold" className="text-white" />
          ) : (
            <Camera size={20} weight="bold" className="text-white" />
          )}
        </div>
      </button>
      <input
        ref={ref}
        type="file"
        accept={PHOTO_ACCEPT}
        onChange={onChange}
        className="sr-only"
      />
      {error && !viewing ? <div className="mt-1 text-xs text-danger">{error}</div> : null}
      <PhotoViewer
        photos={signedUrl ? [{ path: signedUrl, url: signedUrl, name: '' }] : []}
        index={viewing && signedUrl ? 0 : null}
        onIndex={(i) => setViewing(i != null)}
        noMain
        edit={{
          busy: pending,
          error,
          accept: PHOTO_ACCEPT,
          onRemove: () => removePhoto(),
          onReplace: (_path, file) => upload(file),
        }}
      />
    </div>
  )
}

function BanSection({
  customerId,
  isBanned,
  bannedReason,
}: {
  customerId: string
  isBanned: boolean
  bannedReason: string | null
}) {
  const { t } = useI18n()
  const [pending, startTransition] = useTransition()
  const [reason, setReason] = useState(bannedReason ?? '')
  // The ban was not saved: say so instead of leaving the screen as it was.
  const [failed, setFailed] = useState(false)
  // Banning = adding a blocking alert; lifting it = removing one (rule 61).
  const can = useCan()
  const mayChange = can(isBanned ? 'customers.alerts_remove' : 'customers.alerts')

  function toggleBan() {
    const fd = new FormData()
    fd.set('customer_id', customerId)
    fd.set('is_banned', !isBanned ? 'on' : '')
    if (!isBanned) fd.set('reason', reason)
    startTransition(async () => {
      const res = await banCustomerAction(fd)
      setFailed(!!res.error)
    })
  }

  return (
    <section>
      <div className="text-xs font-semibold uppercase tracking-wide text-muted">
        {t.customers.sectionBan}
      </div>
      <div className="mt-2 space-y-3">
        {isBanned ? (
          <div className="rounded-md border border-danger/30 bg-danger/5 p-3 text-sm text-foreground">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-medium text-danger">
                  {t.customers.isBanned}
                </div>
                {bannedReason ? (
                  <div className="mt-1 text-foreground">{bannedReason}</div>
                ) : null}
              </div>
              {mayChange ? (
                <button
                  type="button"
                  onClick={toggleBan}
                  disabled={pending}
                  className="shrink-0 rounded-md border border-border bg-card px-3 py-1 text-sm text-foreground hover:bg-background hover:text-foreground disabled:opacity-50"
                >
                  {pending ? t.common.saving : t.common.remove}
                </button>
              ) : null}
            </div>
          </div>
        ) : !mayChange ? null : (
          <div className="space-y-2">
            <label className="block space-y-1">
              <span className="text-sm font-medium text-foreground">
                {t.customers.bannedReason}
              </span>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
              />
            </label>
            <button
              type="button"
              onClick={toggleBan}
              disabled={pending}
              className="rounded-md border border-danger/30 bg-danger/5 px-3 py-1.5 text-sm font-medium text-danger hover:bg-danger/10 disabled:opacity-50"
            >
              {pending ? t.common.saving : t.customers.isBanned}
            </button>
          </div>
        )}
        {failed ? <p className="text-sm text-danger">{t.common.error}</p> : null}
      </div>
    </section>
  )
}

function DeleteCustomerButton({ customerId }: { customerId: string }) {
  const { t } = useI18n()
  const d = t.deletes
  return (
    <DeleteWithReason
      id={customerId}
      action={deleteCustomerAction}
      title={d.customerTitle}
      intro={d.customerIntro}
      reasons={CUSTOMER_DELETE_REASONS.map((r) => ({ value: r, label: d.customerReasons[r] }))}
      errorText={(code) =>
        code.startsWith('delete_blocked:') ? deleteBlockedText(t, code) : deleteErrorText(t, code)
      }
    />
  )
}

/** "delete_blocked:<reason,reason>:<YYYY-MM-DD|>" → translated sentence. */
function deleteBlockedText(
  t: ReturnType<typeof useI18n>['t'],
  raw: string,
  prefix: string = t.customers.deleteBlocked.prefix,
): string {
  const m = /^delete_blocked:([^:]*):(.*)$/.exec(raw)
  if (!m) return raw
  const labels = t.customers.deleteBlocked.reasons
  const reasons = m[1]
    .split(',')
    .map((r) => labels[r as keyof typeof labels] ?? r)
    .join('; ')
  const until = m[2]
    ? ` ${t.customers.deleteBlocked.until.replace('{date}', m[2])}`
    : ''
  return `${prefix} ${reasons}.${until}`
}

function DocumentsPanel({
  customerId,
  documents,
  defaultIdType,
  defaultIdNumber,
  defaultIdState,
  defaultIdExpiry,
  canDelete,
}: {
  customerId: string
  documents: CustomerDocumentItem[]
  defaultIdType: IdDocumentType | null
  defaultIdNumber: string | null
  defaultIdState: string | null
  defaultIdExpiry: string | null
  /** owner / manager / chain_admin — regulated records (Rule 13). */
  canDelete: boolean
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const [deleteMessage, setDeleteMessage] = useState<string | null>(null)
  // The image documents open in the viewer (view only); a PDF in a new tab.
  const imageDocs = documents.filter(
    (d) => d.signed_url && isBrowserRenderableImage(d.mime_type),
  )
  const [viewing, setViewing] = useState<number | null>(null)

  return (
    <section>
      <div className="text-xs font-semibold uppercase tracking-wide text-muted">
        {t.customers.sectionDocuments}
      </div>
      <div className="mt-2 space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <UploadButton
            customerId={customerId}
            kind="id_scan"
            label={t.customers.uploadIdScan}
            defaultIdType={defaultIdType}
            defaultIdNumber={defaultIdNumber}
            defaultIdState={defaultIdState}
            defaultIdExpiry={defaultIdExpiry}
          />
          <WebcamCaptureForId
            customerId={customerId}
            defaultIdType={defaultIdType}
            defaultIdNumber={defaultIdNumber}
            defaultIdState={defaultIdState}
            defaultIdExpiry={defaultIdExpiry}
          />
          <UploadButton
            customerId={customerId}
            kind="signature"
            label={t.customers.uploadSignature}
          />
        </div>

        {documents.length === 0 ? (
          <p className="text-sm text-muted">{t.customers.documentNone}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {documents.map((doc) => (
              <li
                key={doc.id}
                className="flex items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <div className="font-medium text-foreground">
                    {doc.kind === 'id_scan'
                      ? t.customers.documentIdScan
                      : t.customers.documentSignature}
                    {doc.id_type ? (
                      <span className="ml-2 text-xs text-muted">
                        {labelForIdType(doc.id_type, t)}
                        {doc.id_state ? ` · ${doc.id_state}` : ''}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-xs text-muted">
                    {t.customers.capturedOn}{' '}
                    {shortDateTime(doc.created_at, timeZone)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {imageDocs.some((d) => d.id === doc.id) ? (
                    <button
                      type="button"
                      onClick={() => setViewing(imageDocs.findIndex((d) => d.id === doc.id))}
                      className={`inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground hover:bg-background hover:text-foreground ${FOCUS}`}
                    >
                      <Eye size={12} weight="bold" />
                      {t.customers.viewDocument}
                    </button>
                  ) : doc.signed_url ? (
                    <a
                      href={doc.signed_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground hover:bg-background hover:text-foreground"
                    >
                      <Eye size={12} weight="bold" />
                      {t.customers.viewDocument}
                    </a>
                  ) : null}
                  {canDelete ? (
                    <DeleteDocumentButton
                      documentId={doc.id}
                      customerId={customerId}
                      onBlocked={setDeleteMessage}
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {deleteMessage ? (
          <p className="text-xs text-danger" role="alert">
            {deleteMessage}
          </p>
        ) : null}
      </div>
      <PhotoViewer
        photos={imageDocs.map((d) => ({
          path: d.id,
          url: d.signed_url,
          name: d.kind === 'id_scan' ? t.customers.documentIdScan : t.customers.documentSignature,
        }))}
        index={viewing}
        onIndex={setViewing}
        noMain
      />
    </section>
  )
}

function labelForIdType(
  type: IdDocumentType,
  t: ReturnType<typeof useI18n>['t'],
): string {
  switch (type) {
    case 'drivers_license':
      return t.customers.idTypeDriversLicense
    case 'state_id':
      return t.customers.idTypeStateId
    case 'passport':
      return t.customers.idTypePassport
    case 'military_id':
      return t.customers.idTypeMilitary
    case 'permanent_resident_card':
      return t.customers.idTypePermanentResident
    case 'other':
      return t.customers.idTypeOther
  }
}

function UploadButton({
  customerId,
  kind,
  label,
  defaultIdType,
  defaultIdNumber,
  defaultIdState,
  defaultIdExpiry,
}: {
  customerId: string
  kind: CustomerDocKind
  label: string
  defaultIdType?: IdDocumentType | null
  defaultIdNumber?: string | null
  defaultIdState?: string | null
  defaultIdExpiry?: string | null
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLInputElement>(null)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function onClick() {
    setError(null)
    ref.current?.click()
  }

  function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0]
    if (!picked) return
    startTransition(async () => {
      // HEIC becomes JPEG and a big photo shrinks (lib/uploads/fit-photo);
      // a PDF goes as it is.
      const fd = new FormData()
      fd.set('customer_id', customerId)
      fd.set('kind', kind)
      fd.set('file', await fitPhotoForUpload(picked))
      if (kind === 'id_scan') {
        if (defaultIdType) fd.set('id_type', defaultIdType)
        if (defaultIdNumber) fd.set('id_number', defaultIdNumber)
        if (defaultIdState) fd.set('id_state', defaultIdState)
        if (defaultIdExpiry) fd.set('id_expiry', defaultIdExpiry)
      }
      const res = await uploadCustomerDocumentAction(fd)
      if (res.error) setError(res.error)
      if (ref.current) ref.current.value = ''
    })
  }

  return (
    <div>
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-border bg-card px-3 py-3 text-sm font-medium text-foreground hover:bg-background hover:text-foreground disabled:opacity-50"
      >
        <Upload size={14} weight="bold" />
        {pending ? t.common.uploading : label}
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.pdf"
        onChange={onChange}
        className="sr-only"
      />
      {error ? (
        <div className="mt-1 text-xs text-danger">{error}</div>
      ) : null}
    </div>
  )
}

/**
 * Wrap the generic WebcamCapture component to upload its captured Blob
 * through the same uploadCustomerDocumentAction the file-picker
 * UploadButton uses. Carries the customer's existing id_type / number /
 * state / expiry so the new id_scan row inherits them — same shape as
 * UploadButton.
 */
function WebcamCaptureForId({
  customerId,
  defaultIdType,
  defaultIdNumber,
  defaultIdState,
  defaultIdExpiry,
}: {
  customerId: string
  defaultIdType: IdDocumentType | null
  defaultIdNumber: string | null
  defaultIdState: string | null
  defaultIdExpiry: string | null
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onCapture(blob: Blob) {
    setError(null)
    setPending(true)
    try {
      const fd = new FormData()
      fd.set('customer_id', customerId)
      fd.set('kind', 'id_scan')
      // Server validates MIME against ALLOWED_DOCUMENT_MIME_TYPES; the
      // capture component encodes JPEG so we name the file accordingly.
      fd.set('file', new File([blob], `id-front-${Date.now()}.jpg`, { type: blob.type }))
      if (defaultIdType) fd.set('id_type', defaultIdType)
      if (defaultIdNumber) fd.set('id_number', defaultIdNumber)
      if (defaultIdState) fd.set('id_state', defaultIdState)
      if (defaultIdExpiry) fd.set('id_expiry', defaultIdExpiry)
      const res = await uploadCustomerDocumentAction(fd)
      if (res.error) setError(res.error)
    } finally {
      setPending(false)
    }
  }

  return (
    <div>
      <WebcamCapture
        onCapture={onCapture}
        disabled={pending}
        className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-border bg-card px-3 py-3 text-sm font-medium text-foreground hover:bg-background hover:text-foreground disabled:opacity-50"
      />
      {error ? <div className="mt-1 text-xs text-danger">{error}</div> : null}
    </div>
  )
}

function DeleteDocumentButton({
  documentId,
  customerId,
  onBlocked,
}: {
  documentId: string
  customerId: string
  /** Receives the translated reason when the server refuses, null on success. */
  onBlocked: (message: string | null) => void
}) {
  const { t } = useI18n()
  const [pending, startTransition] = useTransition()
  function onClick() {
    const fd = new FormData()
    fd.set('document_id', documentId)
    fd.set('customer_id', customerId)
    onBlocked(null)
    startTransition(async () => {
      const res = await deleteCustomerDocumentAction(fd)
      if (!res?.error) return
      onBlocked(
        res.error.startsWith('delete_blocked:')
          ? deleteBlockedText(t, res.error, t.customers.documentDeleteBlockedPrefix)
          : t.customers.documentDeleteFailed,
      )
    })
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs text-muted hover:text-danger disabled:opacity-50"
      aria-label={t.customers.documentDelete}
    >
      <Trash size={12} weight="bold" />
    </button>
  )
}
