import { NextResponse } from 'next/server'
import { loadShopLogoBytes } from '@/lib/branding/logo-server'

/**
 * GET /api/shop-logo/<tenant_id>?v=<n> — the shop's logo (patches/0150): its
 * public brand, on its public store page and the customer links. Serves ONLY
 * that file, so the brand-assets bucket stays private (rule 12). The ?v=
 * changes on every new upload, so the file can be cached for long.
 */
export const runtime = 'nodejs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(_req: Request, ctx: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await ctx.params
  if (!UUID.test(tenantId)) return new NextResponse(null, { status: 404 })
  const logo = await loadShopLogoBytes(tenantId)
  if (!logo) return new NextResponse(null, { status: 404 })
  return new NextResponse(Buffer.from(logo.bytes), {
    headers: {
      'Content-Type': logo.type.mime,
      'Cache-Control': 'public, max-age=86400, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
