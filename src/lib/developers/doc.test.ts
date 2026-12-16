import { createHmac } from 'node:crypto'
import * as nodeCrypto from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { STOREFRONT_ERRORS } from '@/lib/storefront/errors'
import { ITEM_UNAVAILABLE_STATES, SITE_DELETED_TYPE, STOREFRONT_EVENT_TYPES, TEST_PING_TYPE } from '@/lib/storefront/events'
import { PHOTO_WIDTHS } from '@/lib/storefront/photo-width'
import { SITE_PIECES } from '@/lib/storefront/pieces'
import { API_ORDER_STATUSES, apiOrderStatus } from '@/lib/storefront/shape'
import { RETRY_SECONDS, SIGNATURE_HEADER, SIGNATURE_TOLERANCE_S, signatureHeader } from '@/lib/storefront/signing'
import { STOREFRONT_BODY_MAX, STOREFRONT_LIMITS, itemsQuerySchema } from '@/lib/storefront/validation'
import { SANDBOX_LIMITS, SANDBOX_TEST_CARDS } from '@/lib/storefront/sandbox'
import { TEST_TOKEN_PREFIX } from '@/lib/storefront/tokens'
import { DOC_ENDPOINTS, buildDeveloperDoc, type DeveloperDoc } from './doc'

/**
 * The /developers page must not drift from the API (CLAUDE.md rule 69): it
 * fails when a route, error code, event type, order status, limit or header
 * of the code is missing from the page — in English AND Spanish.
 */

const ROOT = process.cwd()
const API_DIR = join(ROOT, 'src', 'app', 'api', 'storefront', 'v1')

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return routeFiles(p)
    return name === 'route.ts' ? [p] : []
  })
}

/** "GET /items/{sku}" for every exported handler under src/app/api/storefront/v1. */
function codeEndpoints(): string[] {
  return routeFiles(API_DIR).flatMap((file) => {
    const path =
      '/' +
      relative(API_DIR, file)
        .replace(/\\/g, '/')
        .replace(/\/?route\.ts$/, '')
        .replace(/\[(\w+)\]/g, '{$1}')
    const src = readFileSync(file, 'utf8')
    return [...src.matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => `${m[1]} ${path}`)
  })
}

/** Everything the page shows, as one string. */
function pageText(doc: DeveloperDoc): string {
  return JSON.stringify(doc)
}

const docs = { en: buildDeveloperDoc('en'), es: buildDeveloperDoc('es') }

describe('/developers page', () => {
  it('lists exactly the routes the API has', () => {
    const listed = DOC_ENDPOINTS.map((e) => `${e.method} ${e.path}`).sort()
    expect(listed).toEqual(codeEndpoints().sort())
  })

  for (const lang of ['en', 'es'] as const) {
    describe(lang, () => {
      const doc = docs[lang]
      const text = pageText(doc)
      const endpoints = doc.sections.flatMap((s) => s.endpoints ?? [])

      it('documents every endpoint', () => {
        expect(endpoints.map((e) => `${e.method} ${e.path}`)).toEqual(DOC_ENDPOINTS.map((e) => `${e.method} ${e.path}`))
        for (const e of endpoints) expect(e.blocks.length).toBeGreaterThan(0)
      })

      it('has a row for every error code, with its HTTP status', () => {
        const table = doc.sections.find((s) => s.id === 'errors')!.blocks.find((b) => b.kind === 'table')
        if (!table || table.kind !== 'table') throw new Error('no error table')
        const rows = new Map(table.rows.map((r) => [r[0].replace(/`/g, ''), r]))
        for (const [code, status] of Object.entries(STOREFRONT_ERRORS)) {
          expect(rows.get(code)?.[1], code).toBe(String(status))
          expect(rows.get(code)?.[2]?.length, code).toBeGreaterThan(10)
        }
        expect(rows.size).toBe(Object.keys(STOREFRONT_ERRORS).length)
      })

      it('names every webhook event type, item.unavailable state and order status', () => {
        for (const t of [...STOREFRONT_EVENT_TYPES, TEST_PING_TYPE, SITE_DELETED_TYPE]) expect(text, t).toContain(`\`${t}\``)
        for (const s of ITEM_UNAVAILABLE_STATES) expect(text, s).toContain(`\`${s}\``)
        for (const s of API_ORDER_STATUSES) expect(text, s).toContain(`\`${s}\``)
        for (const p of SITE_PIECES) expect(text, p).toContain(`\`${p}\``)
      })

      it('states the limits, headers and timings the code uses', () => {
        for (const n of [STOREFRONT_LIMITS.read, STOREFRONT_LIMITS.write, STOREFRONT_LIMITS.itemsMax, STOREFRONT_LIMITS.itemsDefault, STOREFRONT_LIMITS.skusMax, STOREFRONT_LIMITS.sitesPerShop, STOREFRONT_LIMITS.tokensPerSite]) {
          expect(text).toContain(String(n))
        }
        expect(text).toContain(STOREFRONT_BODY_MAX.toLocaleString('en-US'))
        for (const h of ['Authorization', 'Idempotency-Key', 'Retry-After', 'X-Request-Id', SIGNATURE_HEADER, 'Cache-Control']) {
          expect(text, h).toContain(h)
        }
        expect(text).toContain(String(SIGNATURE_TOLERANCE_S))
        for (const w of PHOTO_WIDTHS) expect(text).toContain(`?w=${w}`)
        // 1 min, 5 min, 15 min, 1 h, 2 h, then every 4 h
        expect(RETRY_SECONDS.length).toBe(6)
        expect(text).toContain('15 min')
        expect(text).toContain('4 h')
      })

      it('has the Sandbox section: test cards, prefix, limits, the reset, the form and going live (patches/0265, 0267)', () => {
        const sandbox = doc.sections.find((sec) => sec.id === 'sandbox')
        expect(sandbox).toBeDefined()
        const st = JSON.stringify(sandbox)
        for (const c of SANDBOX_TEST_CARDS) expect(st, c.number).toContain(c.number)
        expect(st).toContain(TEST_TOKEN_PREFIX)
        for (const n of [SANDBOX_LIMITS.linkMinutes, SANDBOX_LIMITS.perIpPerHour, SANDBOX_LIMITS.perEmailPerDay, SANDBOX_LIMITS.webhookDays]) {
          expect(st).toContain(String(n))
        }
        expect(st).toContain('/developers/sandbox')
        expect(st).toContain('sandbox_card_off')
        expect(st).toContain('sf_live_')
      })

      it('GET /items documents exactly the query parameters the API reads', () => {
        const items = endpoints.find((e) => e.method === 'GET' && e.path === '/items')
        const table = items?.blocks.find((b) => b.kind === 'table')
        if (!table || table.kind !== 'table') throw new Error('no parameter table')
        const documented = table.rows.map((r) => r[0].replace(/`/g, '')).sort()
        expect(documented).toEqual(Object.keys(itemsQuerySchema.shape).sort())
      })

      it('GET /shop documents `portal` (a link only) and shows it in the example', () => {
        const shop = endpoints.find((e) => e.path === '/shop')
        const st = JSON.stringify(shop)
        expect(st).toContain('`portal`')
        expect(st).toContain('/portal/login?shop=')
      })

      it('leaves no placeholder unfilled', () => {
        expect(text).not.toMatch(/\{(read|write|max|min|def|list|sites|tokens|prefix|pieces|states|header|tolerance|minutes|timeout|retries|last|widths|skus|status|n|ip|email|days)\}/)
      })
    })
  }

  it('every internal order status maps to a documented one', () => {
    for (const s of ['pending_payment', 'paid', 'picking', 'ready', 'shipped', 'completed', 'cancelled', 'expired', 'needs_refund']) {
      expect(API_ORDER_STATUSES).toContain(apiOrderStatus(s))
    }
  })

  it('event types match the database CHECK (patches/0254)', () => {
    const sql = readFileSync(join(ROOT, 'patches', '0254-storefront-pings.sql'), 'utf8')
    const m = /type\s+TEXT NOT NULL CHECK \(type IN \(([^)]*)\)\)/.exec(sql)
    expect(m).not.toBeNull()
    const types = [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1])
    expect(types).toEqual([...STOREFRONT_EVENT_TYPES])
  })

  it("the published Node.js sample verifies Sol's real signature", () => {
    const sample = docs.en.sections
      .flatMap((s) => s.blocks)
      .find((b) => b.kind === 'code' && b.lang === 'js')
    if (!sample || sample.kind !== 'code') throw new Error('no Node sample')
    const fn = sample.code
      .split('// A Next.js route handler')[0]
      .replace(/^import .*$/m, '')
      .replace(/^export /gm, '')
    const verify = new Function('crypto', 'Buffer', `${fn}\nreturn verifySolSignature`)(nodeCrypto, Buffer) as (
      header: string,
      body: string,
      secret: string,
    ) => boolean
    const body = JSON.stringify({ id: 'evt_1', type: 'shop.changed', created_at: '2026-12-16T00:00:00.000Z', data: {} })
    const now = Math.floor(Date.now() / 1000)
    expect(verify(signatureHeader('whsec_test', body, now), body, 'whsec_test')).toBe(true)
    expect(verify(signatureHeader('whsec_other', body, now), body, 'whsec_test')).toBe(false)
    expect(verify(signatureHeader('whsec_test', body, now - SIGNATURE_TOLERANCE_S - 5), body, 'whsec_test')).toBe(false)
    expect(verify(signatureHeader('whsec_test', body + ' ', now), body, 'whsec_test')).toBe(false)
    // Sanity: the same HMAC a site computes by hand.
    const v1 = createHmac('sha256', 'whsec_test').update(`${now}.${body}`).digest('hex')
    expect(verify(`t=${now},v1=${v1}`, body, 'whsec_test')).toBe(true)
  })
})
