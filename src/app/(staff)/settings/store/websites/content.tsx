'use client'

import { createContext, useContext, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  ArrowSquareOut,
  Bell,
  Check,
  CheckCircle,
  Code,
  Copy,
  Globe,
  Images,
  Key,
  MagicWand,
  PaintBrush,
  Plus,
  RocketLaunch,
  Warning,
  WarningCircle,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { absoluteTimestamp } from '@/lib/format/datetime'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import type { PieceCounts, SettingsSite } from '@/lib/storefront/sites-server'
import { DEFAULT_SITE_PIECES, SITE_PIECES, type SitePieces } from '@/lib/storefront/pieces'
import { BUILDER_CLAIM_STALE_MS, isBuilt, type BuildResult } from '@/lib/storefront/builder'
import type { SiteForm } from '@/lib/storefront/sites'
import type { SiteConnection } from '@/lib/storefront/connection'
import {
  colorsOf,
  DEFAULT_SITE_STYLE,
  firstOfferedStyle,
  STYLES_DEMO_URL,
  styleDescription,
  styleName,
  type SiteStyle,
  type StyleOption,
} from '@/lib/storefront/styles'
import { formatAddonCents } from '@/lib/saas/addon-money'
import {
  addSiteIntro,
  newSiteCost,
  styleBadge,
  styleChangeCost,
  type CostNote,
  type WebsiteBillingView,
} from '@/lib/storefront/website-billing'
import {
  createMyWebsiteAction,
  createTokenAction,
  retryMyWebsiteAction,
  requestApprovalAction,
  deleteSiteAction,
  newWebhookSecretAction,
  removeWebhookAction,
  revokeTokenAction,
  saveSiteAction,
  saveSitePiecesAction,
  saveSiteStyleAction,
  saveWebhookAction,
  testWebhookAction,
  type WebsiteError,
} from './actions'

const inputCls =
  'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'
const goldBtn =
  'inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const plainBtn =
  'inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-background disabled:opacity-50'

const EMPTY: SiteForm = { name: '', hosts: '', orderPageTemplate: '', productPageTemplate: '' }

/** What the Sol bill says about websites (loadWebsiteBillingView) — display only; the actions decide again. */
const BillingContext = createContext<WebsiteBillingView>({ status: 'refused', trial: false, interval: 'month', websiteCents: null })

/**
 * Settings → Online store → Websites. No <form> anywhere on this page: every
 * button calls its action directly (rule 44 — never a form inside a form).
 */
export default function WebsitesContent({
  sites,
  solCustomDomain,
  apiBase,
  tokensPerSite,
  styles,
  billing,
  pieceCounts,
  builderHost,
  defaultName,
  support,
}: {
  sites: SettingsSite[]
  /** The superadmin (support): every technical part shown, opened, on every website. */
  support: boolean
  /** A new website's name without typing: the shop's name (+ " 2"… when taken; defaultSiteName). */
  defaultName: string
  /** The address "Create my website" gives this store (<slug>.soljewelrysuite.com); null = its public catalog is off. */
  builderHost: string | null
  /** loadPieceCounts: how many public pieces each "Pieces on this website" choice shows. */
  pieceCounts: PieceCounts
  /** loadStyleOptions: the catalog's styles with Sol's prices. */
  styles: StyleOption[]
  billing: WebsiteBillingView
  /** tenants.custom_domain, normalized — warned about when a site uses it. */
  solCustomDomain: string | null
  apiBase: string
  tokensPerSite: number
}) {
  const { t, lang } = useI18n()
  const w = t.storeSettings.websites
  // "Create my website" is offered while the store has no builder website (T-4).
  const offerBuilder = !sites.some((s) => s.origin === 'builder')
  // A store with no website opens on the form — unless "Create my website" is offered
  // above it; one with websites opens it from "Add another website".
  const [adding, setAdding] = useState(sites.length === 0 && !offerBuilder)
  const first = sites.length === 0
  // Billing counts only the websites Sol approved (patches/0265).
  const approvedSites = sites.filter((s) => s.approval.state === 'approved').length

  return (
    <BillingContext.Provider value={billing}>
      <div className="mx-auto max-w-3xl space-y-6 p-6">
        <div>
          <Link href="/settings/store" className="inline-flex items-center gap-1 text-sm text-blue hover:text-blue-2">
            <ArrowLeft size={14} /> {t.storeSettings.title}
          </Link>
          <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{w.title}</h1>
          <p className="mt-1 text-sm text-muted">{w.subtitle}</p>
          {/* The API address and developer link live in each hand-added website's
              "For your developer" (Eddy, 2026-12-16); support sees them here too. */}
          {support ? <DeveloperLinks apiBase={apiBase} lang={lang} /> : null}
          <BillingSummary />
        </div>

        {offerBuilder ? (
          <CreateWebsitePanel host={builderHost} styles={styles} pieceCounts={pieceCounts} liveSites={approvedSites} />
        ) : null}

        {sites.length === 0 && !adding && !offerBuilder ? <p className="text-sm text-muted">{w.none}</p> : null}

        {sites.map((s) => (
          <SiteCard
            key={s.id}
            site={s}
            solCustomDomain={solCustomDomain}
            tokensPerSite={tokensPerSite}
            styles={styles}
            pieceCounts={pieceCounts}
            apiBase={apiBase}
            support={support}
          />
        ))}

        {adding ? (
          <SiteEditor
            initial={{ ...EMPTY, name: defaultName }}
            siteId={null}
            styles={styles}
            pieceCounts={pieceCounts}
            liveSites={approvedSites}
            onDone={() => setAdding(false)}
          />
        ) : (
          <button type="button" className={goldBtn} onClick={() => setAdding(true)}>
            <Plus size={16} /> {first ? w.addFirst : w.addAnother}
          </button>
        )}
      </div>
    </BillingContext.Provider>
  )
}

/** The API address + the developer documentation link (developer section; support also on top). */
function DeveloperLinks({ apiBase, lang }: { apiBase: string; lang: string }) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  return (
    <>
      <p className="mt-2 text-xs text-muted">
        {w.apiBase}: <code className="font-mono text-foreground">{apiBase}</code>
      </p>
      <p className="mt-1 text-xs text-muted">
        <a
          href={`/developers?lang=${lang}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-blue hover:text-blue-2"
        >
          {w.devDocs} <ArrowSquareOut size={12} />
        </a>{' '}
        — {w.devDocsHelp}
      </p>
    </>
  )
}

/** The card's ONE status line, worked out on the server (siteConnectionState). */
function ConnectionLine({ connection }: { connection: SiteConnection }) {
  const { t } = useI18n()
  const s = t.storeSettings.websites.status
  const tz = useShopTimeZone()
  if (connection.state === 'connected') {
    return (
      <p className="flex items-center gap-2 text-xs font-semibold text-success">
        <CheckCircle size={16} className="shrink-0" />
        {connection.lastSentAt ? s.connectedAt.replace('{date}', absoluteTimestamp(connection.lastSentAt, tz)) : s.connected}
      </p>
    )
  }
  if (connection.state === 'failing') {
    return (
      <p className="flex items-center gap-2 text-xs font-semibold text-danger">
        <WarningCircle size={16} className="shrink-0" />
        {s.failing.replace('{date}', absoluteTimestamp(connection.since, tz))}
      </p>
    )
  }
  return (
    <p className="flex items-center gap-2 text-xs font-semibold text-warning">
      <WarningCircle size={16} className="shrink-0" />
      {s.notConnected}
    </p>
  )
}

/** "+$X/month" or "+$X/year" — the bill's own period. */
function usePerBill() {
  const { t } = useI18n()
  const b = t.storeSettings.websites.billing
  const billing = useContext(BillingContext)
  const period = billing.interval === 'year' ? b.year : b.month
  return (text: string, cents: number) => text.replace('{amount}', formatAddonCents(cents)).replace('{period}', period)
}

/** One line under the page title: what a website costs on this store's Sol bill. */
function BillingSummary() {
  const { t } = useI18n()
  const b = t.storeSettings.websites.billing
  const billing = useContext(BillingContext)
  const perBill = usePerBill()
  // A complimentary store still sees the normal price, then that it is included (Eddy, 2026-12-16).
  if (billing.status === 'comp') {
    return (
      <p className="mt-2 text-xs text-muted">
        {billing.websiteCents ? `${perBill(b.perSite, billing.websiteCents)} ` : ''}
        {b.compSummary}
      </p>
    )
  }
  if (billing.status === 'refused') {
    return (
      <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-warning">
        <Warning size={14} /> {b.blockedSummary} <BillingLink />
      </p>
    )
  }
  if (billing.websiteCents) return <p className="mt-2 text-xs text-muted">{perBill(b.perSite, billing.websiteCents)}</p>
  return null
}

function BillingLink() {
  const { t } = useI18n()
  return (
    <Link href="/billing" className="inline-flex items-center gap-1 font-semibold text-blue hover:text-blue-2">
      {t.storeSettings.websites.billing.openBilling}
    </Link>
  )
}

/** What a change does to the Sol bill (nothing is charged today: it starts with the next bill). */
/** `onApproval`: the website is not approved yet — its bill starts when Sol approves it (patches/0265). */
function CostLine({ note, onApproval = false }: { note: CostNote; onApproval?: boolean }) {
  const { t } = useI18n()
  const b = t.storeSettings.websites.billing
  const perBill = usePerBill()
  if (note.kind === 'none') return null
  if (note.kind === 'included') return <p className="text-xs text-muted">{perBill(b.includedNote, note.cents)}</p>
  if (note.kind === 'removes') return <p className="text-xs text-muted">{perBill(b.removes, note.cents)}</p>
  if (note.kind === 'blocked') {
    return (
      <p className="flex flex-wrap items-center gap-2 text-xs text-warning">
        <Warning size={14} /> {perBill(b.blocked, note.cents)} <BillingLink />
      </p>
    )
  }
  return (
    <p className="text-xs font-semibold text-foreground">
      {perBill(onApproval ? b.addsOnApproval : note.trial ? b.addsTrial : b.adds, note.cents)}
    </p>
  )
}

/** An action's refusal; a billing one links to the Billing page. */
function ErrorLine({ error }: { error: WebsiteError | null }) {
  const errorText = useErrorText()
  if (!error) return null
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm text-danger">
      {errorText(error)} {error === 'billing_required' ? <BillingLink /> : null}
    </p>
  )
}

function useErrorText() {
  const { t } = useI18n()
  return (e: WebsiteError) => t.storeSettings.websites.errors[e]
}

function SiteEditor({
  initial,
  siteId,
  styles,
  pieceCounts,
  liveSites = 0,
  showAdvanced = true,
  onDone,
}: {
  initial: SiteForm
  siteId: string | null
  styles: StyleOption[]
  /** False on a website Sol built (its addresses are Sol's; the owner never needs them) — the values are still sent unchanged. */
  showAdvanced?: boolean
  /** Adding only: the "Pieces on this website" choice. */
  pieceCounts?: PieceCounts
  /** Adding only: the store's APPROVED websites now (the first is included with the plan; patches/0265). */
  liveSites?: number
  onDone: () => void
}) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  const router = useRouter()
  const billing = useContext(BillingContext)
  const perBill = usePerBill()
  const [v, setV] = useState(initial)
  // Chosen here only when ADDING; a saved website changes its style on its card.
  const [style, setStyle] = useState<SiteStyle>(() => firstOfferedStyle(styles) ?? DEFAULT_SITE_STYLE)
  const [pieces, setPieces] = useState<SitePieces>(DEFAULT_SITE_PIECES)
  const [err, setErr] = useState<WebsiteError | null>(null)
  const [pending, start] = useTransition()
  const set = (k: keyof SiteForm, val: string) => setV((p) => ({ ...p, [k]: val }))
  // Only a NEW website changes the bill (editing a saved one's name or addresses does not).
  const cost: CostNote =
    siteId === null ? newSiteCost(billing, styles.find((o) => o.slug === style.style), liveSites) : { kind: 'none' }

  const save = () => {
    setErr(null)
    if (cost.kind === 'adds' && !window.confirm(perBill(w.billing.confirmAddOnApproval, cost.cents))) return
    start(async () => {
      const r = await saveSiteAction(v, siteId, siteId ? null : style, siteId ? null : pieces)
      if (!r.ok) {
        setErr(r.error)
        return
      }
      router.refresh()
      onDone()
    })
  }

  const field = (k: keyof SiteForm, label: string, help?: string, area = false) => (
    <label className="block space-y-1 text-sm">
      <span className="font-semibold text-foreground">{label}</span>
      {area ? (
        <textarea rows={2} value={v[k]} onChange={(e) => set(k, e.target.value)} className={`${inputCls} font-mono`} />
      ) : (
        <input
          type="text"
          value={v[k]}
          onChange={(e) => set(k, e.target.value)}
          className={`${inputCls} ${k === 'name' ? '' : 'font-mono'}`}
        />
      )}
      {help ? <span className="block text-xs text-muted">{help}</span> : null}
    </label>
  )

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      {siteId === null ? <AddIntroText liveSites={liveSites} /> : null}
      {field('name', w.name, siteId === null ? w.nameHelp : undefined)}
      {/* The addresses are optional: the website sets them itself (PUT /site) once it has its token (patches/0270). */}
      {showAdvanced ? (
        <details className="rounded-xl border border-border p-3" open={siteId !== null && !!initial.hosts.trim()}>
          <summary className="cursor-pointer text-sm font-semibold text-foreground">{w.advanced}</summary>
          <div className="mt-3 space-y-4">
            <p className="text-xs text-muted">{w.advancedHelp}</p>
            {field('hosts', w.hosts, w.hostsHelp, true)}
            {field('orderPageTemplate', w.orderTemplate, w.orderTemplateHelp)}
            {field('productPageTemplate', w.productTemplate, w.productTemplateHelp)}
          </div>
        </details>
      ) : null}
      {siteId === null ? (
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <PaintBrush size={16} /> {w.style.title}
          </h3>
          <StyleHelp />
          <StylePicker options={styles} value={style} current={null} onChange={setStyle} disabled={pending} />
        </div>
      ) : null}
      {siteId === null && pieceCounts ? (
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Images size={16} /> {w.pieces.title}
          </h3>
          <PiecesRadios name="pieces-new-site" value={pieces} current={null} counts={pieceCounts} disabled={pending} onChange={setPieces} />
        </div>
      ) : null}
      <CostLine note={cost} onApproval />
      <ErrorLine error={err} />
      <div className="flex items-center gap-2">
        <button type="button" className={goldBtn} disabled={pending || cost.kind === 'blocked'} onClick={save}>
          {pending ? w.saving : w.save}
        </button>
        <button type="button" className={plainBtn} disabled={pending} onClick={onDone}>
          {w.cancel}
        </button>
      </div>
    </section>
  )
}

/** The add form's heading + what it is and what it costs (the first website is included). */
function AddIntroText({ liveSites }: { liveSites: number }) {
  const { t } = useI18n()
  const a = t.storeSettings.websites.addForm
  const first = liveSites === 0
  return (
    <div className="space-y-1">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Globe size={18} /> {first ? t.storeSettings.websites.addFirst : t.storeSettings.websites.addAnother}
      </h2>
      <p className="text-sm text-muted">{first ? a.introFirst : a.introAnother}</p>
      <AddCostText liveSites={liveSites} />
    </div>
  )
}

function SiteCard({
  site,
  solCustomDomain,
  tokensPerSite,
  styles,
  pieceCounts,
  apiBase,
  support,
}: {
  site: SettingsSite
  solCustomDomain: string | null
  tokensPerSite: number
  styles: StyleOption[]
  pieceCounts: PieceCounts
  apiBase: string
  support: boolean
}) {
  const { t, lang } = useI18n()
  const w = t.storeSettings.websites
  const errorText = useErrorText()
  const router = useRouter()
  const tz = useShopTimeZone()
  const [editing, setEditing] = useState(false)
  // The new token lives only in this component's memory: shown once, never stored.
  const [shown, setShown] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const when = (iso: string) => absoluteTimestamp(iso, tz)
  // Eddy, 2026-12-16: the owner sees a SIMPLE card. A website Sol built has no
  // technical part for them at all; one added by hand keeps it in ONE closed
  // "For your developer". Support (superadmin) sees everything, opened.
  const builtBySol = site.origin === 'builder'
  const showTechnical = !builtBySol || support

  if (editing) {
    return (
      <SiteEditor
        siteId={site.id}
        styles={styles}
        showAdvanced={showTechnical}
        initial={{
          name: site.name,
          hosts: site.hosts.join('\n'),
          orderPageTemplate: site.orderPageTemplate ?? '',
          productPageTemplate: site.productPageTemplate ?? '',
        }}
        onDone={() => setEditing(false)}
      />
    )
  }

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: WebsiteError }>) => {
    setErr(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) {
        setErr(errorText(r.error))
        return
      }
      router.refresh()
    })
  }

  const makeToken = () => {
    setErr(null)
    setCopied(false)
    start(async () => {
      const r = await createTokenAction(site.id)
      if (!r.ok) {
        setErr(errorText(r.error))
        return
      }
      setShown(r.token)
      router.refresh()
    })
  }

  const copy = async () => {
    if (!shown) return
    try {
      await navigator.clipboard.writeText(shown)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard blocked: the token is selectable text */
    }
  }

  const live = site.tokens.filter((k) => !k.revokedAt)
  const clash = solCustomDomain && site.hosts.includes(solCustomDomain) ? solCustomDomain : null

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Globe size={18} /> {site.name}
          </h2>
          <div className="mt-1">
            <ConnectionLine connection={site.connection} />
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" className={plainBtn} disabled={pending} onClick={() => setEditing(true)}>
            {w.edit}
          </button>
          <button
            type="button"
            className={`${plainBtn} text-danger`}
            disabled={pending}
            onClick={() => {
              if (window.confirm(w.deleteConfirm.replace('{name}', site.name))) run(() => deleteSiteAction(site.id))
            }}
          >
            {w.delete}
          </button>
        </div>
      </div>

      {site.billingSuspendedAt ? (
        <p className="flex flex-wrap items-start gap-2 text-xs text-warning">
          <Warning size={16} className="mt-0.5 shrink-0" />
          {w.billing.suspended} <BillingLink />
        </p>
      ) : null}

      {site.builder ? <BuilderSection site={site} /> : null}

      {/* A website Sol built is approved at once: the owner has nothing to ask. */}
      {showTechnical ? <ApprovalSection site={site} /> : null}

      {clash ? (
        <p className="flex items-start gap-2 text-xs text-warning">
          <Warning size={16} className="mt-0.5 shrink-0" />
          {w.customDomainWarning.replace('{domain}', clash)}
        </p>
      ) : null}

      <StyleSection site={site} styles={styles} />

      <PiecesSection site={site} counts={pieceCounts} />

      {/* Kept mounted while closed (a <details> keeps its children): the token
          and the signing secret shown once stay in memory. */}
      {showTechnical ? (
        <details className="rounded-xl border border-border p-3" open={support}>
          <summary className="cursor-pointer text-sm font-semibold text-foreground">
            <span className="inline-flex items-center gap-2">
              <Code size={16} /> {w.developer.title}
            </span>
          </summary>
          <div className="mt-3 space-y-4">
            <p className="text-xs text-muted">{w.developer.help}</p>
            <div>
              <DeveloperLinks apiBase={apiBase} lang={lang} />
            </div>
            <div className="space-y-1">
              {site.hosts.length ? (
                <p className="font-mono text-xs text-muted">{site.hosts.join(' · ')}</p>
              ) : (
                <p className="text-xs text-muted">{w.addressesPending}</p>
              )}
              {site.orderPageTemplate ? (
                <p className="truncate font-mono text-xs text-muted">{site.orderPageTemplate}</p>
              ) : null}
              {site.productPageTemplate ? (
                <p className="truncate font-mono text-xs text-muted">{site.productPageTemplate}</p>
              ) : null}
            </div>
            <div className="space-y-2 border-t border-border pt-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Key size={16} /> {w.tokens}
              </h3>
              <p className="text-xs text-muted">{site.origin === 'builder' ? w.builder.tokensHelp : w.tokensHelp}</p>

              {shown ? (
                <div className="space-y-2 rounded-xl border border-warning p-3">
                  <p className="text-xs font-semibold text-warning">{w.tokenOnce}</p>
                  <div className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 break-all rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs text-foreground">
                      {shown}
                    </code>
                    <button type="button" className={plainBtn} onClick={copy}>
                      {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? w.copied : w.copy}
                    </button>
                  </div>
                  <button type="button" className={plainBtn} onClick={() => setShown(null)}>
                    {w.done}
                  </button>
                </div>
              ) : null}

              <ul className="divide-y divide-border text-xs">
                {site.tokens.map((k) => (
                  <li key={k.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="font-mono text-foreground">{w.tokenEnds.replace('{hint}', k.hint)}</span>
                    <span className="flex-1 text-muted">
                      {w.created.replace('{date}', when(k.createdAt))} ·{' '}
                      {k.revokedAt
                        ? w.revokedOn.replace('{date}', when(k.revokedAt))
                        : k.lastUsedAt
                          ? w.lastUsed.replace('{date}', when(k.lastUsedAt))
                          : w.neverUsed}
                    </span>
                    {!k.revokedAt ? (
                      <button
                        type="button"
                        className={`${plainBtn} text-danger`}
                        disabled={pending}
                        onClick={() => {
                          if (window.confirm(w.revokeConfirm.replace('{hint}', k.hint))) run(() => revokeTokenAction(k.id))
                        }}
                      >
                        {w.revoke}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>

              {site.approval.state !== 'approved' ? (
                <p className="text-xs text-muted">{w.approval.tokensLocked}</p>
              ) : live.length < tokensPerSite ? (
                <button type="button" className={plainBtn} disabled={pending} onClick={makeToken}>
                  <Key size={14} /> {w.makeToken}
                </button>
              ) : null}
            </div>

            <WebhookSection site={site} />
          </div>
        </details>
      ) : null}

      {/* Delete's and the tokens' refusals: outside the closed section, so always seen. */}
      {err ? <p className="text-sm text-danger">{err}</p> : null}
    </section>
  )
}

/**
 * Sol's approval (patches/0265): where the website stands, and "Ask Sol to go
 * live". Owner / chain_admin, like the whole page (requestApprovalAction).
 */
function ApprovalSection({ site }: { site: SettingsSite }) {
  const { t } = useI18n()
  const ap = t.storeSettings.websites.approval
  const errorText = useErrorText()
  const router = useRouter()
  const tz = useShopTimeZone()
  const [note, setNote] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const a = site.approval
  const state = a.state === 'approved' ? 'approved' : a.state === 'declined' ? 'declined' : a.requestedAt ? 'waiting' : 'notAsked'
  const tone =
    state === 'approved' ? 'border-success text-success' : state === 'declined' ? 'border-danger text-danger' : 'border-warning text-warning'

  const ask = () => {
    setErr(null)
    setNote(null)
    start(async () => {
      const r = await requestApprovalAction(site.id)
      if (!r.ok) {
        setErr(errorText(r.error))
        return
      }
      setNote(ap.asked)
      router.refresh()
    })
  }

  return (
    <div className="space-y-2 rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <RocketLaunch size={16} /> {ap.title}
        </h3>
        <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>{ap.states[state]}</span>
      </div>
      {state === 'notAsked' ? <p className="text-xs text-muted">{ap.notAskedHelp}</p> : null}
      {state === 'waiting' && a.requestedAt ? (
        <p className="text-xs text-muted">{ap.waitingHelp.replace('{date}', absoluteTimestamp(a.requestedAt, tz))}</p>
      ) : null}
      {state === 'approved' ? <p className="text-xs text-muted">{ap.approvedHelp}</p> : null}
      {state === 'declined' ? (
        <>
          <p className="text-xs text-danger">{ap.declinedHelp.replace('{reason}', a.declineReason ?? '')}</p>
          <p className="text-xs text-muted">{ap.declinedNext}</p>
        </>
      ) : null}
      {state === 'notAsked' || state === 'declined' ? (
        <button type="button" className={goldBtn} disabled={pending} onClick={ask}>
          <RocketLaunch size={16} /> {state === 'declined' ? ap.askAgain : ap.ask}
        </button>
      ) : null}
      {note ? <p className="text-xs text-muted">{note}</p> : null}
      {err ? <p className="text-sm text-danger">{err}</p> : null}
    </div>
  )
}

/** The help line and the link to the live demos of every style. */
function StyleHelp() {
  const { t } = useI18n()
  const st = t.storeSettings.websites.style
  return (
    <p className="text-xs text-muted">
      {st.help}{' '}
      <a
        href={STYLES_DEMO_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-semibold text-blue hover:text-blue-2"
      >
        {st.seeStyles} <ArrowSquareOut size={12} />
      </a>
    </p>
  )
}

/**
 * The catalog's styles as cards (preview, name, one line, demo link, swatches),
 * then the chosen style's colors as two-color swatches. Only styles that may be
 * chosen now are listed, plus the website's own (`current`, marked) even when
 * the catalog removed it — a removed style or color can be kept, never picked
 * again. Buttons only — no <form> (rule 44).
 */
function StylePicker({
  options,
  value,
  current,
  onChange,
  disabled,
}: {
  options: StyleOption[]
  value: SiteStyle
  current: SiteStyle | null
  onChange: (v: SiteStyle) => void
  disabled: boolean
}) {
  const { t, lang } = useI18n()
  const st = t.storeSettings.websites.style
  const billing = useContext(BillingContext)
  const perBill = usePerBill()
  const shown = options.filter((o) => o.offered || o.slug === current?.style)
  const pickStyle = (o: StyleOption) => {
    if (o.slug === value.style) return
    const live = o.colors.filter((c) => !c.removed)
    const color = current && current.style === o.slug ? current.color : (live[0] ?? o.colors[0])?.slug
    if (color) onChange({ style: o.slug, color })
  }
  if (shown.length === 0) return <p className="text-xs text-muted">{st.noStyles}</p>
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={st.styleLabel}>
        {shown.map((o) => {
          const on = o.slug === value.style
          return (
            <div
              key={o.slug}
              className={`flex flex-col overflow-hidden rounded-xl border transition-all hover:-translate-y-1 hover:shadow-lg ${
                on ? 'border-blue ring-2 ring-blue' : 'border-border'
              }`}
            >
              <button
                type="button"
                role="radio"
                aria-checked={on}
                disabled={disabled}
                onClick={() => pickStyle(o)}
                className="flex flex-1 flex-col text-left disabled:opacity-50"
              >
                {o.previewImageUrl ? (
                  // The catalog's own https preview (Tocoloro's site) — not an uploaded file.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={o.previewImageUrl} alt="" loading="lazy" className="aspect-[4/3] w-full bg-background object-cover" />
                ) : null}
                <span className="flex flex-col p-3">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground">{styleName(o, lang)}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      <StyleBadgeChip badge={styleBadge(o, billing)} perBill={perBill} />
                      {current?.style === o.slug ? (
                        <span className="rounded-full bg-background px-2 py-0.5 text-xs text-muted">{st.current}</span>
                      ) : null}
                    </span>
                  </span>
                  {styleDescription(o, lang) ? (
                    <span className="mt-1 block text-xs text-muted">{styleDescription(o, lang)}</span>
                  ) : null}
                  {o.removed ? <span className="mt-1 block text-xs text-warning">{st.retired}</span> : null}
                  <span className="mt-2 flex gap-1" aria-hidden>
                    {o.colors.map((c) => (
                      <Swatch key={c.slug} swatch={c.swatch} size="sm" />
                    ))}
                  </span>
                </span>
              </button>
              {o.demoUrl ? (
                <a
                  href={o.demoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 pb-3 text-xs font-semibold text-blue hover:text-blue-2"
                >
                  {st.demo} <ArrowSquareOut size={12} />
                </a>
              ) : null}
            </div>
          )
        })}
      </div>
      <div className="space-y-1">
        <span className="text-xs font-semibold text-foreground">{st.colorLabel}</span>
        <div className="flex flex-wrap gap-3" role="radiogroup" aria-label={st.colorLabel}>
          {colorsOf(options, value.style).map((c) => {
            const on = c.slug === value.color
            const isCurrent = current?.style === value.style && current.color === c.slug
            return (
              <button
                key={c.slug}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={disabled || (c.removed && !isCurrent)}
                onClick={() => onChange({ style: value.style, color: c.slug })}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold text-foreground hover:bg-background disabled:opacity-50 ${
                  on ? 'border-blue ring-2 ring-blue' : 'border-border'
                }`}
              >
                <Swatch swatch={c.swatch} size="md" />
                {styleName(c, lang)}
                {isCurrent ? <Check size={14} className="text-success" aria-label={st.current} /> : null}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/**
 * A premium style ALWAYS shows "Premium · $X/month" (or per year on a yearly
 * plan), with "Included for this store" under it on a complimentary store;
 * a free style shows "Free" (Eddy, 2026-12-16).
 */
function StyleBadgeChip({
  badge,
  perBill,
}: {
  badge: ReturnType<typeof styleBadge>
  perBill: (text: string, cents: number) => string
}) {
  const { t } = useI18n()
  const b = t.storeSettings.websites.billing
  if (badge.kind === 'free') {
    return <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-muted">{b.free}</span>
  }
  return (
    <span className="flex flex-col items-end gap-0.5">
      <span className="rounded-full border border-gold px-2 py-0.5 font-mono text-xs font-semibold text-foreground">
        {badge.cents === null ? b.premium : perBill(b.badge, badge.cents)}
      </span>
      {badge.included ? <span className="text-xs text-muted">{b.included}</span> : null}
    </span>
  )
}

/** A two-color dot: the color's background and accent, split on the diagonal. */
function Swatch({ swatch, size }: { swatch: readonly [string, string]; size: 'sm' | 'md' }) {
  return (
    <span
      className={`inline-block shrink-0 rounded-full border border-border ${size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'}`}
      style={{ background: `linear-gradient(135deg, ${swatch[0]} 50%, ${swatch[1]} 50%)` }}
    />
  )
}

/** A saved website's style: pick, then Save (shop.changed tells the website). */
function StyleSection({ site, styles }: { site: SettingsSite; styles: StyleOption[] }) {
  const { t } = useI18n()
  const st = t.storeSettings.websites.style
  const router = useRouter()
  const billing = useContext(BillingContext)
  const perBill = usePerBill()
  const [value, setValue] = useState<SiteStyle>(site.style)
  const [note, setNote] = useState<string | null>(null)
  const [err, setErr] = useState<WebsiteError | null>(null)
  const [pending, start] = useTransition()
  const dirty = value.style !== site.style.style || value.color !== site.style.color
  const cost = styleChangeCost(
    billing,
    styles.find((o) => o.slug === site.style.style),
    styles.find((o) => o.slug === value.style),
  )

  // A website Sol has not approved is not billed yet (patches/0265): its style's price starts at approval.
  const onApproval = site.approval.state !== 'approved'
  const save = () => {
    setErr(null)
    setNote(null)
    const b = t.storeSettings.websites.billing
    if (cost.kind === 'adds' && !window.confirm(perBill(onApproval ? b.confirmAddOnApproval : b.confirmAdd, cost.cents))) return
    start(async () => {
      const r = await saveSiteStyleAction(site.id, value)
      if (!r.ok) {
        setErr(r.error)
        return
      }
      setNote(st.saved)
      router.refresh()
    })
  }

  return (
    <div className="space-y-2 border-t border-border pt-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <PaintBrush size={16} /> {st.title}
      </h3>
      <StyleHelp />
      <StylePicker
        options={styles}
        value={value}
        current={site.style}
        onChange={(v) => {
          setNote(null)
          setValue(v)
        }}
        disabled={pending}
      />
      {dirty ? <CostLine note={cost} onApproval={onApproval} /> : null}
      <div className="flex items-center gap-2">
        <button type="button" className={plainBtn} disabled={pending || !dirty || cost.kind === 'blocked'} onClick={save}>
          {pending ? t.storeSettings.websites.saving : st.save}
        </button>
        {dirty ? (
          <button type="button" className={plainBtn} disabled={pending} onClick={() => setValue(site.style)}>
            {t.storeSettings.websites.cancel}
          </button>
        ) : null}
      </div>
      {note ? <p className="text-xs text-muted">{note}</p> : null}
      <ErrorLine error={err} />
    </div>
  )
}

/**
 * Which pieces the website shows (patches/0259): pick, then Save. Sol applies
 * it on every read and checkout of the website; shop.changed tells it.
 */
function PiecesSection({ site, counts }: { site: SettingsSite; counts: PieceCounts }) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  const p = w.pieces
  const router = useRouter()
  const [value, setValue] = useState<SitePieces>(site.pieces)
  const [note, setNote] = useState<string | null>(null)
  const [err, setErr] = useState<WebsiteError | null>(null)
  const [pending, start] = useTransition()
  const dirty = value !== site.pieces

  const save = () => {
    setErr(null)
    setNote(null)
    start(async () => {
      const r = await saveSitePiecesAction(site.id, value)
      if (!r.ok) {
        setErr(r.error)
        return
      }
      setNote(p.saved)
      router.refresh()
    })
  }

  return (
    <div className="space-y-2 border-t border-border pt-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Images size={16} /> {p.title}
      </h3>
      <p className="text-xs text-muted">{p.help}</p>
      <PiecesRadios
        name={`pieces-${site.id}`}
        value={value}
        current={site.pieces}
        counts={counts}
        disabled={pending}
        onChange={(k) => {
          setNote(null)
          setValue(k)
        }}
      />
      <div className="flex items-center gap-2">
        <button type="button" className={plainBtn} disabled={pending || !dirty} onClick={save}>
          {pending ? w.saving : p.save}
        </button>
        {dirty ? (
          <button type="button" className={plainBtn} disabled={pending} onClick={() => setValue(site.pieces)}>
            {w.cancel}
          </button>
        ) : null}
      </div>
      {note ? <p className="text-xs text-muted">{note}</p> : null}
      <ErrorLine error={err} />
    </div>
  )
}

/**
 * Where Sol sends its pings (patches/0254). The signing secret lives only in
 * this component's memory: shown once, never stored in the page.
 */
function WebhookSection({ site }: { site: SettingsSite }) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  const h = w.webhook
  const errorText = useErrorText()
  const router = useRouter()
  const tz = useShopTimeZone()
  const [url, setUrl] = useState(site.webhookUrl ?? '')
  // The address can change without this page: the website registers it
  // itself (PUT /webhook) seconds after "Create my website". Follow what Sol
  // has whenever it changes — never remount (a secret shown once must stay).
  const [shownFor, setShownFor] = useState(site.webhookUrl)
  if (site.webhookUrl !== shownFor) {
    setShownFor(site.webhookUrl)
    setUrl(site.webhookUrl ?? '')
  }
  const [secret, setSecret] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const act = (fn: () => Promise<void>) => {
    setErr(null)
    setNote(null)
    start(fn)
  }

  const copy = async () => {
    if (!secret) return
    try {
      await navigator.clipboard.writeText(secret)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard blocked: the secret is selectable text */
    }
  }

  return (
    <div className="space-y-2 border-t border-border pt-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Bell size={16} /> {h.title}
      </h3>
      <p className="text-xs text-muted">{h.help}</p>
      <label className="block space-y-1 text-sm">
        <span className="font-semibold text-foreground">{h.url}</span>
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} className={`${inputCls} font-mono`} />
      </label>
      {site.webhookUrl && site.webhookSetBy === 'site' ? <p className="text-xs text-muted">{h.setBySite}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={plainBtn}
          disabled={pending}
          onClick={() =>
            act(async () => {
              const r = await saveWebhookAction(site.id, url)
              if (!r.ok) return setErr(errorText(r.error))
              if (r.secret) {
                setCopied(false)
                setSecret(r.secret)
              }
              router.refresh()
            })
          }
        >
          {h.save}
        </button>
        {site.webhookUrl ? (
          <>
            <button
              type="button"
              className={plainBtn}
              disabled={pending}
              onClick={() =>
                act(async () => {
                  const r = await testWebhookAction(site.id)
                  if (!r.ok) return setErr(errorText(r.error))
                  setNote(
                    r.refused
                      ? h.testAddressRefused
                      : r.status == null
                        ? h.testNoAnswer
                        : h.testAnswered.replace('{status}', String(r.status)),
                  )
                })
              }
            >
              {h.test}
            </button>
            <button
              type="button"
              className={plainBtn}
              disabled={pending}
              onClick={() => {
                if (!window.confirm(h.newSecretConfirm)) return
                act(async () => {
                  const r = await newWebhookSecretAction(site.id)
                  if (!r.ok) return setErr(errorText(r.error))
                  setCopied(false)
                  setSecret(r.secret)
                  router.refresh()
                })
              }}
            >
              {h.newSecret}
            </button>
            <button
              type="button"
              className={`${plainBtn} text-danger`}
              disabled={pending}
              onClick={() => {
                if (!window.confirm(h.removeConfirm)) return
                act(async () => {
                  const r = await removeWebhookAction(site.id)
                  if (!r.ok) return setErr(errorText(r.error))
                  setUrl('')
                  setSecret(null)
                  router.refresh()
                })
              }}
            >
              {h.remove}
            </button>
          </>
        ) : null}
      </div>
      {secret ? (
        <div className="space-y-2 rounded-xl border border-warning p-3">
          <p className="text-xs font-semibold text-warning">{h.secretOnce}</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs text-foreground">
              {secret}
            </code>
            <button type="button" className={plainBtn} onClick={copy}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? w.copied : w.copy}
            </button>
          </div>
          <button type="button" className={plainBtn} onClick={() => setSecret(null)}>
            {w.done}
          </button>
        </div>
      ) : null}
      {site.lastDeliveredAt ? (
        <p className="text-xs text-muted">{h.lastDelivered.replace('{date}', absoluteTimestamp(site.lastDeliveredAt, tz))}</p>
      ) : null}
      {site.failed24h > 0 ? (
        <p className="text-xs text-warning">{h.failed.replace('{count}', String(site.failed24h))}</p>
      ) : null}
      {note ? <p className="text-xs text-muted">{note}</p> : null}
      {err ? <p className="text-sm text-danger">{err}</p> : null}
    </div>
  )
}

/** "All public pieces" / "Only pieces with photos", with how many each shows now. */
function PiecesRadios({
  name,
  value,
  current,
  counts,
  disabled,
  onChange,
}: {
  name: string
  value: SitePieces
  /** The saved choice (marked "Current"); null when making a new website. */
  current: SitePieces | null
  counts: PieceCounts
  disabled: boolean
  onChange: (v: SitePieces) => void
}) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  const p = w.pieces
  const label: Record<SitePieces, { name: string; help: string }> = {
    all: { name: p.all, help: p.allHelp },
    with_photos: { name: p.withPhotos, help: p.withPhotosHelp },
  }
  return (
    <div className="space-y-2" role="radiogroup" aria-label={p.title}>
      {SITE_PIECES.map((k) => (
        <label
          key={k}
          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${value === k ? 'border-blue' : 'border-border'}`}
        >
          <input
            type="radio"
            name={name}
            className="mt-1"
            checked={value === k}
            disabled={disabled}
            onChange={() => onChange(k)}
          />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-foreground">
              {label[k].name}
              {current === k ? <span className="ml-2 text-xs font-normal text-muted">({w.style.current})</span> : null}
            </span>
            <span className="block text-xs text-muted">{label[k].help}</span>
            <span className="block font-mono text-xs text-muted">{p.count.replace('{count}', counts[k].toLocaleString())}</span>
          </span>
        </label>
      ))}
    </div>
  )
}

/**
 * "Create my website" (T-4): Sol's own builder makes the store a website from
 * its name, details and pieces. Approved at once, so billed at once (the first
 * website is included). Owner / chain_admin, like the whole page. The website's
 * token is made and sent by the server only — it never reaches this page.
 */
function CreateWebsitePanel({
  host,
  styles,
  pieceCounts,
  liveSites,
}: {
  host: string | null
  styles: StyleOption[]
  pieceCounts: PieceCounts
  liveSites: number
}) {
  const { t, lang } = useI18n()
  const w = t.storeSettings.websites
  const bw = w.builder
  const router = useRouter()
  const billing = useContext(BillingContext)
  const perBill = usePerBill()
  const [style, setStyle] = useState<SiteStyle>(() => firstOfferedStyle(styles) ?? DEFAULT_SITE_STYLE)
  const [pieces, setPieces] = useState<SitePieces>(DEFAULT_SITE_PIECES)
  const [err, setErr] = useState<WebsiteError | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const cost = newSiteCost(billing, styles.find((o) => o.slug === style.style), liveSites)

  const create = () => {
    if (pending) return
    setErr(null)
    setNote(null)
    if (cost.kind === 'adds' && !window.confirm(perBill(w.billing.confirmAdd, cost.cents))) return
    start(async () => {
      const r = await createMyWebsiteAction(style, pieces, lang)
      if (!r.ok) {
        setErr(r.error)
        return
      }
      if (!r.build) setNote(bw.notSent)
      router.refresh()
      // The builder registers the website's addresses and updates address
      // right after it answers: read the card again once that has happened.
      if (r.build) setTimeout(() => router.refresh(), 8000)
    })
  }

  return (
    <section className="space-y-4 rounded-xl border border-gold bg-card p-5">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <MagicWand size={18} /> {bw.title}
        </h2>
        <p className="text-sm text-muted">{bw.intro.replace('{address}', host ?? bw.yourAddress)}</p>
        <AddCostText liveSites={liveSites} />
      </div>
      {host === null ? (
        <p className="flex flex-wrap items-center gap-2 text-sm text-warning">
          <Warning size={16} /> {bw.catalogOff}{' '}
          <Link href="/settings/store" className="font-semibold text-blue hover:text-blue-2">
            {t.storeSettings.title}
          </Link>
        </p>
      ) : (
        <>
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <PaintBrush size={16} /> {w.style.title}
            </h3>
            <StyleHelp />
            <StylePicker options={styles} value={style} current={null} onChange={setStyle} disabled={pending} />
          </div>
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Images size={16} /> {w.pieces.title}
            </h3>
            <PiecesRadios
              name="pieces-new-builder"
              value={pieces}
              current={null}
              counts={pieceCounts}
              disabled={pending}
              onChange={setPieces}
            />
          </div>
          <CostLine note={cost} />
          <ErrorLine error={err} />
          {note ? <p className="text-sm text-warning">{note}</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={goldBtn} disabled={pending || cost.kind === 'blocked'} onClick={create}>
              <MagicWand size={16} /> {pending ? bw.building : bw.button}
            </button>
            {pending ? <span className="text-xs text-muted">{bw.buildingHelp}</span> : null}
          </div>
        </>
      )}
    </section>
  )
}

/** The add form's cost sentence (the first website is included) — shared by the add form and "Create my website". */
function AddCostText({ liveSites }: { liveSites: number }) {
  const { t } = useI18n()
  const a = t.storeSettings.websites.addForm
  const billing = useContext(BillingContext)
  const perBill = usePerBill()
  const intro = addSiteIntro(billing, liveSites)
  const text =
    intro.kind === 'first' ? a.costFirst : intro.kind === 'free' ? a.costFree : perBill(a.costPaid, intro.cents)
  // A complimentary store sees the normal price, then that it is included.
  return <p className="text-sm text-muted">{intro.comp ? `${text} ${a.costComp}` : text}</p>
}

/**
 * A builder website's card (T-4): its address once the builder answered, or
 * what went wrong and "Try again" (the same call with a NEW token).
 */
function BuilderSection({ site }: { site: SettingsSite }) {
  const { t, lang } = useI18n()
  const bw = t.storeSettings.websites.builder
  const errorText = useErrorText()
  const router = useRouter()
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()
  // When the page was drawn: a "sending" older than the claim window is a call that died.
  const [drawnAt] = useState(() => Date.now())
  const b = site.builder
  if (!b) return null
  const result: BuildResult | null = b.result
  const sendingFresh =
    result === 'sending' && !!b.resultAt && drawnAt - Date.parse(b.resultAt) < BUILDER_CLAIM_STALE_MS
  const built = isBuilt(result)

  const retry = () => {
    if (pending) return
    setErr(null)
    start(async () => {
      const r = await retryMyWebsiteAction(site.id, lang)
      if (!r.ok) {
        setErr(errorText(r.error))
        return
      }
      router.refresh()
    })
  }

  const message = (() => {
    if (result === 'created' || result === 'exists') return null
    if (result === null) return bw.notSent
    if (result === 'sending') return sendingFresh ? bw.sending : bw.results.no_answer
    return bw.results[result]
  })()

  return (
    <div className={`space-y-2 rounded-xl border p-3 ${built ? 'border-success' : 'border-warning'}`}>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <MagicWand size={16} /> {bw.cardTitle}
      </h3>
      {built && b.url ? (
        <>
          <p className="break-all font-mono text-sm text-foreground">{b.url}</p>
          <a href={b.url} target="_blank" rel="noopener noreferrer" className={goldBtn}>
            <ArrowSquareOut size={16} /> {bw.open}
          </a>
          {b.address === 'pending' ? <p className="text-xs text-muted">{bw.addressPending}</p> : null}
          <p className="text-xs text-muted">{bw.builtHelp}</p>
        </>
      ) : null}
      {message ? <p className={`text-sm ${result === 'sending' && sendingFresh ? 'text-muted' : 'text-warning'}`}>{message}</p> : null}
      {!built && !sendingFresh ? (
        <button type="button" className={goldBtn} disabled={pending} onClick={retry}>
          <MagicWand size={16} /> {pending ? bw.building : bw.retry}
        </button>
      ) : null}
      {pending ? <p className="text-xs text-muted">{bw.buildingHelp}</p> : null}
      {err ? <p className="text-sm text-danger">{err}</p> : null}
    </div>
  )
}
