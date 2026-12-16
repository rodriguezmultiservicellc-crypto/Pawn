/**
 * The public developer page of the Storefront API (`/developers`, Eddy,
 * 2026-12-16: a shop's own web developer must be able to connect without
 * us). Pure: the page only draws what `buildDeveloperDoc()` returns, so
 * doc.test.ts can check the WHOLE page against the code.
 *
 * Every limit, code, status, header and event type comes from the code that
 * enforces it (errors.ts, validation.ts, signing.ts, events.ts, shape.ts…),
 * and the example answers are built by the API's own shape functions. Prose
 * is the dictionary's `developers` section (EN + ES). A change to the API
 * changes this page in the SAME commit (CLAUDE.md rule 69); doc.test.ts
 * fails when a route, error code, event type or status is missing here.
 */

import { getDictionary, type Language } from '@/lib/i18n/config'
import { portalLinkUrl } from '@/lib/portal/access'
import { STOREFRONT_ERRORS, type StorefrontErrorCode } from '@/lib/storefront/errors'
import { ITEM_UNAVAILABLE_STATES, SITE_DELETED_TYPE, STOREFRONT_EVENT_TYPES, TEST_PING_TYPE } from '@/lib/storefront/events'
import { PHOTO_WIDTHS } from '@/lib/storefront/photo-width'
import { SITE_PIECES } from '@/lib/storefront/pieces'
import { API_ORDER_STATUSES, shapeItem, shapeOrder, shapeQuote, shapeShop, shapeUnavailable, type ApiOrderStatus } from '@/lib/storefront/shape'
import { RETRY_SECONDS, SIGNATURE_HEADER, SIGNATURE_TOLERANCE_S, WEBHOOK_URL_MAX, eventEnvelope } from '@/lib/storefront/signing'
import { SITE_HOSTS_MAX, SKU_PLACEHOLDER, TEMPLATE_MAX, TOKEN_PLACEHOLDER } from '@/lib/storefront/sites'
import { POST_TIMEOUT_MS } from '@/lib/storefront/safe-post'
import { TEST_TOKEN_PREFIX, TOKEN_PREFIX } from '@/lib/storefront/tokens'
import { SANDBOX_LIMITS, SANDBOX_TEST_CARDS } from '@/lib/storefront/sandbox'
import { STOREFRONT_BODY_MAX, STOREFRONT_LIMITS } from '@/lib/storefront/validation'
import { Constants } from '@/types/database'

/** Production. The page documents the real address whatever deployment serves it. */
export const DOCS_APP_URL = 'https://app.soljewelrysuite.com'
export const DOCS_API_BASE = `${DOCS_APP_URL}/api/storefront/v1`

export type DocBlock =
  | { kind: 'p'; text: string }
  | { kind: 'list'; items: string[]; ordered?: boolean }
  | { kind: 'code'; label: string; lang: 'bash' | 'json' | 'js' | 'php' | 'http'; code: string }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'h3'; text: string }
  /** A link to another page of this site (the sandbox form). */
  | { kind: 'link'; href: string; text: string }

export type DocEndpoint = {
  id: string
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  /** Relative to DOCS_API_BASE, with {sku} / {token} for the path parts. */
  path: string
  summary: string
  blocks: DocBlock[]
  errors: StorefrontErrorCode[]
}

export type DocSection = { id: string; title: string; blocks: DocBlock[]; endpoints?: DocEndpoint[] }

export type DeveloperDoc = {
  lang: Language
  title: string
  subtitle: string
  version: string
  languageLink: string
  onThisPage: string
  back: string
  labels: { method: string; errors: string; baseUrl: string }
  baseUrl: string
  sections: DocSection[]
}

/** Every route of the API: doc.test.ts compares it with src/app/api/storefront/v1. */
export const DOC_ENDPOINTS = [
  { id: 'get-shop', method: 'GET', path: '/shop' },
  { id: 'get-items', method: 'GET', path: '/items' },
  { id: 'get-item', method: 'GET', path: '/items/{sku}' },
  { id: 'post-quote', method: 'POST', path: '/quote' },
  { id: 'post-checkout', method: 'POST', path: '/checkout' },
  { id: 'get-order', method: 'GET', path: '/orders/{token}' },
  { id: 'post-cancel', method: 'POST', path: '/orders/{token}/cancel' },
  { id: 'put-webhook', method: 'PUT', path: '/webhook' },
  { id: 'delete-webhook', method: 'DELETE', path: '/webhook' },
  { id: 'put-site', method: 'PUT', path: '/site' },
  { id: 'post-wishlist', method: 'POST', path: '/wishlist' },
  { id: 'delete-wishlist', method: 'DELETE', path: '/wishlist' },
] as const satisfies ReadonlyArray<{ id: string; method: DocEndpoint['method']; path: string }>

function fill(s: string, vars: Record<string, string | number>): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))
}

const json = (v: unknown) => JSON.stringify(v, null, 2)
const curl = (method: string, path: string, body?: unknown, extra: string[] = []) =>
  [
    `curl${method === 'GET' ? '' : ` -X ${method}`} '${DOCS_API_BASE}${path}'`,
    `  -H "Authorization: Bearer $SOL_TOKEN"`,
    ...extra.map((h) => `  -H "${h}"`),
    ...(body !== undefined ? [`  -H "Content-Type: application/json"`, `  -d '${JSON.stringify(body)}'`] : []),
  ].join(' \\\n')

// ---------------------------------------------------------------------------
// Example data: fake, realistic, and passed through the API's own shapes.

const EX_SLUG = 'example-jewelers'
const EX_IMG = `${DOCS_APP_URL}/s/${EX_SLUG}`
const EX_SKU = 'RNG-AU-000123'
const EX_TOKEN = 'q3Jx8Vn2KpL5wR9tY1bC4dF7gH0jM6sA2eU8iO3zX5c'
const EX_PHOTO = '6f1c2a9e-1b2c-4d3e-8f40-5a6b7c8d9e01'
/** Sol's own order page of EX_TOKEN: an order line's photo lives under it. */
const EX_ORDER_URL = `${EX_IMG}/order/${EX_TOKEN}`
const EX_HOSTS = ['example-jewelers.com', 'www.example-jewelers.com']
const EX_ORDER_PAGE = `https://www.example-jewelers.com/order/${TOKEN_PLACEHOLDER}`
const EX_PRODUCT_PAGE = `https://www.example-jewelers.com/p/${SKU_PLACEHOLDER}`
const EX_TAX = [
  { name: 'Florida', level: 'state', rate: 0.06, taxable: 1250, tax: 75 },
  { name: 'Hillsborough County', level: 'county', rate: 0.015, taxable: 1250, tax: 18.75 },
]

function exampleShop() {
  return shapeShop({
    tenant: {
      name: 'Example Jewelers LLC',
      dba: 'Example Jewelers',
      public_slug: EX_SLUG,
      public_about: 'Family jewelers since 1998. Gold, diamonds and repairs.',
      public_hours: { mon: '10:00-18:00', tue: '10:00-18:00', sat: '10:00-16:00', sun: null },
      address: '100 Main St',
      city: 'Tampa',
      state: 'FL',
      zip: '33602',
      phone: '(813) 555-0100',
      email: 'hello@example-jewelers.com',
      logo_url: `/api/shop-logo/00000000-0000-4000-8000-000000000001?v=3`,
      has_pawn: true,
      has_repair: true,
      has_retail: true,
      has_clienteling: true,
    },
    store: {
      checkout_enabled: true,
      pickup_enabled: true,
      ship_enabled: true,
      ship_flat_rate: 15,
      ship_free_over: 500,
      order_max: 2500,
      store_return_policy_en: 'Returns within 14 days with the receipt.',
      store_return_policy_es: 'Devoluciones dentro de 14 días con el recibo.',
      store_shipping_policy_en: 'Ships insured in 2 business days.',
      store_shipping_policy_es: 'Se envía asegurado en 2 días hábiles.',
      store_tagline_en: 'Fine jewelry, fair prices',
      store_tagline_es: 'Joyería fina, precios justos',
      store_accent_color: '#c9a227',
    },
    zelle: true,
    site: {
      id: '8aea0374-0b1e-4c2f-9d3a-5f6e7a8b9c0d',
      style: 'luxe',
      color: 'noir',
      pieces: 'with_photos',
      webhookUrl: 'https://www.example-jewelers.com/api/sol-webhook',
      hosts: EX_HOSTS,
      orderPageTemplate: EX_ORDER_PAGE,
      productPageTemplate: EX_PRODUCT_PAGE,
    },
    portal: { url: portalLinkUrl({ appBase: DOCS_APP_URL, slug: EX_SLUG }) },
    updatedAt: '2026-12-16T14:30:00.000Z',
    appBase: DOCS_APP_URL,
  })
}

function exampleItem() {
  return shapeItem(
    {
      o_id: 'internal',
      o_sku: EX_SKU,
      o_description: '14K yellow gold solitaire ring, 0.50 ct',
      o_online_description: 'A classic four-prong solitaire in 14K yellow gold. Size 7, can be resized.',
      o_category: 'ring',
      o_brand: null,
      o_model: null,
      o_metal: 'gold',
      o_karat: '14K',
      o_weight_grams: 3.2,
      o_weight_dwt: 2.0576,
      o_list_price: 1250,
      o_condition: 'used',
      o_tiktok_url: null,
      o_instagram_url: 'https://www.instagram.com/p/EXAMPLE123/',
      o_created_at: '2026-12-01T16:20:00.000Z',
      o_changed_at: '2026-12-15T19:05:12.000Z',
    },
    [
      { id: '6f1c2a9e-1b2c-4d3e-8f40-5a6b7c8d9e01', position: 0, is_primary: true, caption: null },
      { id: '6f1c2a9e-1b2c-4d3e-8f40-5a6b7c8d9e02', position: 1, is_primary: false, caption: 'Side view' },
    ],
    [{ count: 1, stone_type: 'diamond', cut: 'round', carat: 0.5, is_total_carat: false, color: 'H', clarity: 'SI1', position: 0 }],
    EX_IMG,
  )
}

function exampleQuote() {
  return shapeQuote({
    lines: [{ sku: EX_SKU, description: '14K yellow gold solitaire ring, 0.50 ct', price: 1250, tax: 93.75 }],
    unavailable: ['CHN-AG-000045'],
    subtotal: 1250,
    tax: 93.75,
    shipping: 0,
    total: 1343.75,
    breakdown: EX_TAX,
    exempt: null,
  })
}

function exampleOrder(zelle: boolean) {
  return shapeOrder(
    {
      orderNumber: 'W-1042',
      status: 'pending_payment',
      paymentChoice: zelle ? 'zelle' : null,
      zellePayable: zelle,
      fulfillment: 'pickup',
      subtotal: 1250,
      taxAmount: 93.75,
      shippingAmount: 0,
      total: 1343.75,
      taxBreakdown: EX_TAX,
      createdAt: '2026-12-16T15:04:05.000Z',
      paidAt: null,
      expiresAt: '2026-12-17T15:04:05.000Z',
      carrier: null,
      trackingNumber: null,
      items: [{ sku: EX_SKU, description: '14K yellow gold solitaire ring, 0.50 ct', unitPrice: 1250, photoId: EX_PHOTO }],
    },
    zelle ? { recipient: 'pay@example-jewelers.com', name: 'Example Jewelers LLC' } : null,
    EX_ORDER_URL,
  )
}

/** POST /checkout's 201 (checkout-server.ts `created`). */
const exampleCreated = {
  order_token: EX_TOKEN,
  order_number: 'W-1042',
  subtotal: '1250.0000',
  tax: '93.7500',
  shipping: '0.0000',
  total: '1343.7500',
  expires_at: '2026-12-16T15:34:05.000Z',
  payment: 'card',
  checkout_url: 'https://checkout.stripe.com/c/pay/cs_live_EXAMPLE',
}

const fmtDuration = (s: number, u: { s: string; min: string; h: string }) =>
  s % 3600 === 0 ? fill(u.h, { n: s / 3600 }) : s % 60 === 0 ? fill(u.min, { n: s / 60 }) : fill(u.s, { n: s })

const codeList = (xs: readonly string[]) => xs.map((x) => `\`${x}\``).join(', ')

function signingSamples() {
  const node = `import crypto from 'node:crypto'

/** header = the ${SIGNATURE_HEADER} header; rawBody = the request body exactly as received. */
export function verifySolSignature(header, rawBody, secret, toleranceSeconds = ${SIGNATURE_TOLERANCE_S}) {
  const parts = {}
  for (const piece of String(header ?? '').split(',')) {
    const [k, v] = piece.trim().split('=')
    if (k && v) parts[k] = v
  }
  if (!/^\\d+$/.test(parts.t ?? '') || !parts.v1) return false
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(parts.t)) > toleranceSeconds) return false
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(\`\${parts.t}.\${rawBody}\`).digest('hex'))
  const given = Buffer.from(parts.v1)
  return given.length === expected.length && crypto.timingSafeEqual(given, expected)
}

// A Next.js route handler on your site (app/api/sol-webhook/route.js):
export async function POST(req) {
  const raw = await req.text() // the raw body, BEFORE JSON.parse
  if (!verifySolSignature(req.headers.get('${SIGNATURE_HEADER.toLowerCase()}'), raw, process.env.SOL_WEBHOOK_SECRET)) {
    return new Response('bad signature', { status: 401 })
  }
  const event = JSON.parse(raw)
  // Skip event.id if you already handled it; queue a re-read; answer fast.
  return new Response(null, { status: 204 })
}`
  const php = `<?php
// $header = the ${SIGNATURE_HEADER} header; $rawBody = the request body exactly as received.
function verify_sol_signature(string $header, string $rawBody, string $secret, int $tolerance = ${SIGNATURE_TOLERANCE_S}): bool {
    $parts = [];
    foreach (explode(',', $header) as $piece) {
        $kv = explode('=', trim($piece), 2);
        if (count($kv) === 2) { $parts[$kv[0]] = $kv[1]; }
    }
    if (!isset($parts['t'], $parts['v1']) || !ctype_digit($parts['t'])) { return false; }
    if (abs(time() - (int) $parts['t']) > $tolerance) { return false; }
    $expected = hash_hmac('sha256', $parts['t'] . '.' . $rawBody, $secret);
    return hash_equals($expected, $parts['v1']);
}

$raw = file_get_contents('php://input');
$header = $_SERVER['HTTP_${SIGNATURE_HEADER.toUpperCase().replace(/-/g, '_')}'] ?? '';
if (!verify_sol_signature($header, $raw, getenv('SOL_WEBHOOK_SECRET'))) {
    http_response_code(401);
    exit;
}
$event = json_decode($raw, true);
// Skip $event['id'] if you already handled it; queue a re-read; answer fast.
http_response_code(204);`
  return { node, php }
}

// ---------------------------------------------------------------------------

export function buildDeveloperDoc(lang: Language): DeveloperDoc {
  const d = getDictionary(lang).developers
  const L = d.labels
  const meanings: Record<StorefrontErrorCode, string> = d.errors.meanings
  const statusMeanings: Record<ApiOrderStatus, string> = d.statuses.meanings
  const eventMeanings: Record<(typeof STOREFRONT_EVENT_TYPES)[number] | typeof TEST_PING_TYPE | typeof SITE_DELETED_TYPE, string> = d.webhooks.events
  const e = d.endpoints
  const lim = STOREFRONT_LIMITS
  const fields = (rows: Array<[string, string]>): DocBlock => ({
    kind: 'table',
    head: [L.name, L.description],
    rows: rows.map(([n, t]) => [`\`${n}\``, t]),
  })
  const req = (code: string, lang: 'bash' | 'http' = 'bash'): DocBlock => ({ kind: 'code', label: L.request, lang, code })
  const res = (status: number, body: unknown): DocBlock => ({ kind: 'code', label: fill(L.response, { status }), lang: 'json', code: json(body) })
  const ep = (id: (typeof DOC_ENDPOINTS)[number]['id'], summary: string, blocks: DocBlock[], errors: StorefrontErrorCode[]): DocEndpoint => {
    const def = DOC_ENDPOINTS.find((x) => x.id === id)!
    return { id, method: def.method, path: def.path, summary, blocks, errors }
  }
  const authErrors: StorefrontErrorCode[] = ['unauthorized', 'site_suspended', 'site_not_approved', 'rate_limited', 'generic']
  const units = d.units

  const signing = signingSamples()
  const envelopeExample = eventEnvelope({
    id: '3f2b8c1e-7d4a-4e9b-9c0d-1a2b3c4d5e6f',
    type: 'item.unavailable',
    created_at: '2026-12-16T15:10:00.000Z',
    data: { sku: EX_SKU, state: 'sold' },
  })
  const retries = RETRY_SECONDS.map((s) => fmtDuration(s, units))

  const endpoints: DocEndpoint[] = [
    ep('get-shop', e.shop.summary, [
      { kind: 'p', text: e.shop.p1 },
      { kind: 'p', text: fill(e.shop.p2, { pieces: codeList(SITE_PIECES) }) },
      { kind: 'p', text: e.shop.p3 },
      { kind: 'p', text: e.shop.p4 },
      req(curl('GET', '/shop')),
      res(200, exampleShop()),
    ], ['catalog_off', ...authErrors]),

    ep('get-items', e.items.summary, [
      { kind: 'p', text: e.items.p1 },
      { kind: 'h3', text: L.params },
      fields([
        ['category', fill(e.items.params.category, { list: codeList(Constants.public.Enums.inventory_category) })],
        ['metal', fill(e.items.params.metal, { list: codeList(Constants.public.Enums.metal_type) })],
        ['q', e.items.params.q],
        ['min_price', e.items.params.min_price],
        ['max_price', e.items.params.max_price],
        ['updated_since', e.items.params.updated_since],
        ['limit', fill(e.items.params.limit, { min: 1, max: lim.itemsMax, def: lim.itemsDefault })],
        ['cursor', e.items.params.cursor],
      ]),
      { kind: 'p', text: e.items.paging },
      req(curl('GET', '/items?category=ring&metal=gold&max_price=2000&limit=2')),
      res(200, { items: [exampleItem()], next_cursor: 'WyIyMDI2LTEyLTE1VDE5OjA1OjEyKzAwOjAwIiwiUk5HLUFVLTAwMDEyMyJd' }),
    ], ['invalid', 'catalog_off', ...authErrors]),

    ep('get-item', e.item.summary, [
      { kind: 'p', text: e.item.p1 },
      req(curl('GET', `/items/${EX_SKU}`)),
      res(200, exampleItem()),
      { kind: 'p', text: e.item.p2 },
      res(200, shapeUnavailable({ sku: 'CHN-AG-000045', description: 'Sterling silver rope chain, 20 in', category: 'chain', metal: 'silver', karat: '925', sold: true })),
    ], ['not_found', 'catalog_off', ...authErrors]),

    ep('post-quote', e.quote.summary, [
      { kind: 'h3', text: L.body },
      fields([
        ['skus', fill(e.quote.body.skus, { max: lim.skusMax })],
        ['fulfillment', e.quote.body.fulfillment],
        ['ship_to', e.quote.body.ship_to],
      ]),
      { kind: 'p', text: e.quote.p1 },
      req(curl('POST', '/quote', { skus: [EX_SKU, 'CHN-AG-000045'], fulfillment: 'pickup' })),
      res(200, exampleQuote()),
    ], ['invalid', 'too_many_items', 'catalog_off', 'checkout_off', 'fulfillment_off', ...authErrors]),

    ep('post-checkout', e.checkout.summary, [
      { kind: 'h3', text: L.body },
      fields([
        ['skus', fill(e.quote.body.skus, { max: lim.skusMax })],
        ['contact', e.checkout.body.contact],
        ['language', e.checkout.body.language],
        ['fulfillment', e.quote.body.fulfillment],
        ['address', e.checkout.body.address],
        ['payment', e.checkout.body.payment],
        ['return_url', fill(e.checkout.body.return_url, { max: TEMPLATE_MAX })],
      ]),
      { kind: 'h3', text: e.checkout.idemTitle },
      { kind: 'list', items: e.checkout.idem },
      { kind: 'h3', text: e.checkout.returnTitle },
      { kind: 'p', text: e.checkout.return },
      { kind: 'p', text: e.checkout.zelle },
      { kind: 'p', text: e.checkout.unavailable },
      req(
        curl(
          'POST',
          '/checkout',
          {
            skus: [EX_SKU],
            contact: { name: 'Jane Doe', email: 'jane@example.com', phone: '+1 813 555 0199' },
            language: 'en',
            fulfillment: 'pickup',
            payment: 'card',
            return_url: EX_ORDER_PAGE,
          },
          ['Idempotency-Key: 7d0c4e2a-9b1f-4c3d-8e5f-6a7b8c9d0e1f'],
        ),
      ),
      res(201, exampleCreated),
      { kind: 'code', label: fill(L.errorExample, { status: STOREFRONT_ERRORS.item_unavailable }), lang: 'json', code: json({ error: 'item_unavailable', message: 'A piece is no longer available.', skus: [EX_SKU] }) },
    ], [
      'invalid', 'too_many_items', 'bad_return_url', 'catalog_off', 'checkout_off', 'fulfillment_off', 'zelle_off',
      'item_unavailable', 'too_many_pending', 'idempotency_conflict', 'idempotency_in_progress', 'order_over_limit',
      'cannot_checkout', 'stripe_not_connected', 'sandbox_card_off', ...authErrors,
    ]),

    ep('get-order', e.order.summary, [
      { kind: 'p', text: e.order.p1 },
      req(curl('GET', `/orders/${EX_TOKEN}`)),
      res(200, exampleOrder(false)),
      { kind: 'p', text: e.order.p2 },
      res(200, exampleOrder(true)),
      { kind: 'p', text: fill(e.order.photo, { widths: PHOTO_WIDTHS.map((w) => `\`?w=${w}\``).join(', ') }) },
    ], ['not_found', ...authErrors]),

    ep('post-cancel', e.cancel.summary, [
      { kind: 'p', text: e.cancel.p1 },
      req(curl('POST', `/orders/${EX_TOKEN}/cancel`)),
      res(200, { status: 'cancelled' }),
    ], ['not_found', 'not_pending', ...authErrors]),

    ep('put-webhook', e.webhook.summary, [
      { kind: 'p', text: fill(e.webhook.p1, { max: WEBHOOK_URL_MAX }) },
      req(curl('PUT', '/webhook', { url: 'https://www.example-jewelers.com/api/sol-webhook' })),
      res(200, { url: 'https://www.example-jewelers.com/api/sol-webhook', secret: 'whsec_EXAMPLE0nlyShownOnce5kQ2v0Xh5mN1pR7sT4wY9bC3d', created: true }),
    ], ['invalid', 'bad_webhook_url', ...authErrors]),

    ep('delete-webhook', e.webhookDelete.summary, [
      { kind: 'p', text: e.webhookDelete.p1 },
      req(curl('DELETE', '/webhook')),
      res(200, { url: null }),
    ], authErrors),

    ep('put-site', e.site.summary, [
      { kind: 'h3', text: L.body },
      fields([
        ['hosts', fill(e.site.body.hosts, { max: SITE_HOSTS_MAX })],
        ['order_page', fill(e.site.body.order_page, { max: TEMPLATE_MAX })],
        ['product_page', e.site.body.product_page],
      ]),
      { kind: 'p', text: e.site.p1 },
      req(curl('PUT', '/site', { hosts: EX_HOSTS, order_page: EX_ORDER_PAGE, product_page: EX_PRODUCT_PAGE })),
      res(200, { hosts: EX_HOSTS, order_page: EX_ORDER_PAGE, product_page: EX_PRODUCT_PAGE, changed: true }),
    ], ['invalid', 'bad_site', ...authErrors]),

    ep('post-wishlist', e.wishlist.summary, [
      { kind: 'p', text: e.wishlist.p1 },
      { kind: 'h3', text: L.body },
      fields([
        ['sku', e.wishlist.body.sku],
        ['email', e.wishlist.body.email],
        ['phone', e.wishlist.body.phone],
        ['name', e.wishlist.body.name],
        ['language', e.wishlist.body.language],
      ]),
      req(curl('POST', '/wishlist', { sku: EX_SKU, email: 'ana@example.com', name: 'Ana Pérez', language: 'es' })),
      res(202, { accepted: true }),
    ], ['invalid', 'not_found', 'wishlist_off', ...authErrors]),

    ep('delete-wishlist', e.wishlistDelete.summary, [
      { kind: 'p', text: e.wishlistDelete.p1 },
      req(curl('DELETE', '/wishlist', { sku: EX_SKU, email: 'ana@example.com' })),
      res(200, { removed: true }),
    ], ['invalid', 'wishlist_off', ...authErrors]),
  ]

  const sections: DocSection[] = [
    {
      id: 'overview',
      title: d.nav.overview,
      blocks: [
        { kind: 'p', text: d.overview.p1 },
        { kind: 'p', text: d.overview.p2 },
        { kind: 'p', text: d.overview.p3 },
        { kind: 'code', label: L.baseUrl, lang: 'http', code: DOCS_API_BASE },
        { kind: 'list', items: d.overview.flow, ordered: true },
      ],
    },
    {
      id: 'access',
      title: d.nav.access,
      blocks: [
        { kind: 'p', text: d.access.p1 },
        { kind: 'list', items: d.access.steps, ordered: true },
        { kind: 'p', text: fill(d.access.p2, { sites: lim.sitesPerShop, tokens: lim.tokensPerSite }) },
        { kind: 'p', text: d.access.p3 },
      ],
    },
    {
      id: 'sandbox',
      title: d.nav.sandbox,
      blocks: [
        { kind: 'p', text: d.sandbox.p1 },
        { kind: 'p', text: fill(d.sandbox.p2, { prefix: TEST_TOKEN_PREFIX }) },
        { kind: 'h3', text: d.sandbox.getTitle },
        {
          kind: 'p',
          text: fill(d.sandbox.get, {
            minutes: SANDBOX_LIMITS.linkMinutes,
            ip: SANDBOX_LIMITS.perIpPerHour,
            email: SANDBOX_LIMITS.perEmailPerDay,
          }),
        },
        { kind: 'link', href: `/developers/sandbox?lang=${lang}`, text: d.sandbox.getLink },
        { kind: 'h3', text: d.sandbox.cardsTitle },
        {
          kind: 'table',
          head: [d.sandbox.cardHead, d.sandbox.resultHead],
          rows: SANDBOX_TEST_CARDS.map((c) => [`\`${c.number}\``, d.sandbox.results[c.result]]),
        },
        { kind: 'p', text: d.sandbox.cards },
        { kind: 'h3', text: d.sandbox.resetTitle },
        { kind: 'p', text: fill(d.sandbox.reset, { days: SANDBOX_LIMITS.webhookDays }) },
        { kind: 'h3', text: d.sandbox.liveTitle },
        { kind: 'list', items: d.sandbox.live, ordered: true },
      ],
    },
    {
      id: 'authentication',
      title: d.nav.auth,
      blocks: [
        { kind: 'p', text: d.auth.p1 },
        { kind: 'code', label: L.header, lang: 'http', code: `Authorization: Bearer ${TOKEN_PREFIX}…` },
        { kind: 'p', text: fill(d.auth.p2, { prefix: TOKEN_PREFIX }) },
        { kind: 'list', items: d.auth.cases },
        { kind: 'p', text: d.auth.p3 },
        { kind: 'p', text: d.auth.p4 },
      ],
    },
    {
      id: 'conventions',
      title: d.nav.conventions,
      blocks: [
        { kind: 'h3', text: d.conventions.moneyTitle },
        { kind: 'p', text: d.conventions.money },
        { kind: 'h3', text: d.conventions.timesTitle },
        { kind: 'p', text: d.conventions.times },
        { kind: 'h3', text: d.conventions.limitsTitle },
        { kind: 'p', text: fill(d.conventions.limits, { read: lim.read, write: lim.write }) },
        { kind: 'h3', text: d.conventions.bodyTitle },
        { kind: 'p', text: fill(d.conventions.body, { max: STOREFRONT_BODY_MAX.toLocaleString('en-US') }) },
        { kind: 'h3', text: d.conventions.requestIdTitle },
        { kind: 'p', text: d.conventions.requestId },
        { kind: 'h3', text: d.conventions.errorTitle },
        { kind: 'p', text: d.conventions.error },
        {
          kind: 'code',
          label: fill(L.errorExample, { status: STOREFRONT_ERRORS.invalid }),
          lang: 'json',
          code: json({ error: 'invalid', message: 'The request is not in the expected shape.', field: 'contact.email' }),
        },
      ],
    },
    { id: 'endpoints', title: d.nav.endpoints, blocks: [{ kind: 'p', text: e.intro }], endpoints },
    {
      id: 'order-statuses',
      title: d.nav.statuses,
      blocks: [
        { kind: 'p', text: d.statuses.intro },
        { kind: 'table', head: [L.status, L.meaning], rows: API_ORDER_STATUSES.map((s) => [`\`${s}\``, statusMeanings[s]]) },
      ],
    },
    {
      id: 'webhooks',
      title: d.nav.webhooks,
      blocks: [
        { kind: 'p', text: d.webhooks.p1 },
        { kind: 'h3', text: d.webhooks.registerTitle },
        { kind: 'p', text: d.webhooks.register },
        { kind: 'h3', text: d.webhooks.envelopeTitle },
        { kind: 'p', text: fill(d.webhooks.envelope, { header: SIGNATURE_HEADER }) },
        { kind: 'code', label: L.body, lang: 'json', code: json(envelopeExample) },
        { kind: 'h3', text: d.webhooks.eventsTitle },
        {
          kind: 'table',
          head: [L.event, L.data, L.meaning],
          rows: [...STOREFRONT_EVENT_TYPES, TEST_PING_TYPE, SITE_DELETED_TYPE].map((t) => [
            `\`${t}\``,
            `\`${JSON.stringify(EVENT_DATA[t])}\``,
            fill(eventMeanings[t], { states: codeList(ITEM_UNAVAILABLE_STATES) }),
          ]),
        },
        { kind: 'h3', text: d.webhooks.signTitle },
        { kind: 'p', text: fill(d.webhooks.sign, { header: SIGNATURE_HEADER, tolerance: SIGNATURE_TOLERANCE_S, minutes: SIGNATURE_TOLERANCE_S / 60 }) },
        { kind: 'code', label: 'Node.js', lang: 'js', code: signing.node },
        { kind: 'code', label: 'PHP', lang: 'php', code: signing.php },
        { kind: 'h3', text: d.webhooks.answerTitle },
        {
          kind: 'list',
          items: d.webhooks.answer.map((s) =>
            fill(s, {
              timeout: POST_TIMEOUT_MS / 1000,
              retries: retries.slice(0, -1).join(', '),
              last: retries[retries.length - 1],
            }),
          ),
        },
      ],
    },
    {
      id: 'errors',
      title: d.nav.errors,
      blocks: [
        { kind: 'p', text: d.errors.intro },
        {
          kind: 'table',
          head: [L.code, L.status, L.meaning],
          rows: (Object.keys(STOREFRONT_ERRORS) as StorefrontErrorCode[]).map((c) => [
            `\`${c}\``,
            String(STOREFRONT_ERRORS[c]),
            fill(meanings[c], { max: WEBHOOK_URL_MAX, skus: lim.skusMax }),
          ]),
        },
        { kind: 'p', text: d.errors.suspended },
        { kind: 'p', text: d.errors.retry },
      ],
    },
    {
      id: 'images',
      title: d.nav.images,
      blocks: [
        { kind: 'p', text: fill(d.images.p1, { widths: PHOTO_WIDTHS.map((w) => `\`?w=${w}\``).join(', ') }) },
        { kind: 'code', label: L.example, lang: 'http', code: `${EX_IMG}/img/6f1c2a9e-1b2c-4d3e-8f40-5a6b7c8d9e01?w=${PHOTO_WIDTHS[1]}` },
        { kind: 'p', text: d.images.p2 },
        { kind: 'p', text: d.images.order },
        { kind: 'code', label: L.example, lang: 'http', code: `${EX_ORDER_URL}/img/${EX_PHOTO}?w=${PHOTO_WIDTHS[0]}` },
      ],
    },
  ]

  return {
    lang,
    title: d.title,
    subtitle: d.subtitle,
    version: d.version,
    languageLink: d.language,
    onThisPage: d.onThisPage,
    back: d.back,
    labels: { method: L.method, errors: L.errors, baseUrl: L.baseUrl },
    baseUrl: DOCS_API_BASE,
    sections,
  }
}

/** What each ping's `data` carries (patches/0254 / 0259 storefront_enqueue calls). */
const EVENT_DATA: Record<(typeof STOREFRONT_EVENT_TYPES)[number] | typeof TEST_PING_TYPE | typeof SITE_DELETED_TYPE, unknown> = {
  'item.available': { sku: EX_SKU },
  'item.changed': { sku: EX_SKU },
  'item.unavailable': { sku: EX_SKU, state: 'sold' },
  'shop.changed': {},
  'order.updated': { order_token: EX_TOKEN, status: 'paid' },
  'ping.test': {},
  'site.deleted': {},
}
