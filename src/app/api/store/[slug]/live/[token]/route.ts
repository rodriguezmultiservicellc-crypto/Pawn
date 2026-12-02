/**
 * POST /api/store/{slug}/live/{token} — the buyer of a live-sale hold pays
 * (patches/0152).
 *
 * Public (no sign-in): the unguessable order token is the key, as on the
 * order status page. live_order_checkout() refuses anything but an unpaid,
 * unexpired live hold of this shop, re-checks the pieces and prices the order
 * at the prices they were held at; then the same Stripe Checkout session as
 * the online store is opened.
 *
 * Returns { url } to redirect to, or { error } with a store.errors key.
 */

import { fetchPublicTenant } from '@/lib/tenant-resolver'
import { liveCheckoutSchema } from '@/lib/store/validation'
import { liveCheckout, liveChooseZelle } from '@/lib/store/live-orders'
import { orderStatusPath } from '@/lib/store/orders'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TOKEN = /^[A-Za-z0-9_-]{32,64}$/

export async function POST(req: Request, props: { params: Promise<{ slug: string; token: string }> }): Promise<Response> {
  const { slug, token } = await props.params
  const tenant = await fetchPublicTenant(slug)
  if (!tenant || !tenant.has_retail || !tenant.public_slug || !TOKEN.test(token)) {
    return Response.json({ error: 'order_not_pending' }, { status: 404 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'invalid' }, { status: 400 })
  }
  const parsed = liveCheckoutSchema.safeParse(body)
  if (!parsed.success) {
    return Response.json(
      { error: 'invalid', fields: parsed.error.issues.map((i) => i.path.join('.')) },
      { status: 400 },
    )
  }
  const v = parsed.data

  const input = {
    tenantId: tenant.id,
    slug: tenant.public_slug,
    token,
    name: v.name,
    email: v.email,
    phone: v.phone,
    language: v.language,
    fulfillment: v.fulfillment,
    address: v.fulfillment === 'ship' && v.address ? v.address : null,
  }

  // Zelle (patches/0170): no Stripe — back to the order page, which now shows
  // the total with tax and how to send the Zelle.
  if (v.pay_with === 'zelle') {
    const z = await liveChooseZelle(input)
    if (!z.ok) return Response.json({ error: z.error }, { status: z.error === 'generic' ? 500 : 409 })
    return Response.json(
      { url: `${orderStatusPath(tenant.public_slug, token)}` },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const r = await liveCheckout(input)
  if (!r.ok) {
    const status = r.error === 'generic' ? 500 : 409
    return Response.json({ error: r.error }, { status })
  }
  return Response.json({ url: r.url }, { headers: { 'Cache-Control': 'no-store' } })
}
