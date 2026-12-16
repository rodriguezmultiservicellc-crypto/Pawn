import { notFound, redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { cleanShopParam } from '@/lib/portal/access'
import { portalShopForRequest } from '@/lib/portal/access-server'
import PortalLoginForm from './form'

/**
 * Customer portal sign-in. Magic-link only — portal users never set a
 * password (they were onboarded via /portal/claim/<token> which created
 * their auth.users row without one). Distinct from /login (staff sign-in)
 * so customers see customer-friendly copy and don't get pulled into
 * the staff-side flows (forgot-password, set-password, etc.).
 *
 * `?shop=<slug>` (the shop's website "My account" button, Pro and up — see
 * src/lib/portal/access.ts): the page shows that shop's logo and name, and
 * the sign-in link goes only to a customer OF THAT SHOP. A customer of that
 * shop already signed in goes straight to their portal.
 *
 * On a shop's own portal address (patches/0273) the HOST names the shop,
 * whatever ?shop= says (portalShopForRequest).
 */
export default async function PortalLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string | string[]; error?: string | string[] }>
}) {
  const sp = await searchParams
  const slug = cleanShopParam(sp.shop)
  const { shop, onOwnHost } = await portalShopForRequest(slug)
  // A shop's own portal address whose shop cannot be shown (closed, no
  // public address): nothing to sign in to here.
  if (onOwnHost && !shop) notFound()

  if (shop) {
    const ctx = await getCtx()
    if (ctx && ctx.tenantRole === 'client' && ctx.tenantId === shop.tenantId) redirect('/portal/loans')
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-navy px-4 py-12">
      {shop ? (
        <div className="flex flex-col items-center gap-3">
          {shop.logoUrl ? (
            // The shop's own logo route (rule 41) — a plain img, no optimizer.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={shop.logoUrl}
              alt={shop.name}
              className="max-h-20 max-w-[16rem] rounded-xl bg-white object-contain p-2"
            />
          ) : null}
          <h1 className="text-center font-display text-3xl font-bold text-white">{shop.name}</h1>
        </div>
      ) : (
        <h1 className="font-display text-3xl font-bold text-white">Sol Jewelry Suite</h1>
      )}
      <div className="w-full max-w-md rounded-2xl bg-card p-10 shadow-lg">
        <PortalLoginForm shopSlug={shop?.slug ?? null} pageError={pageErrorOf(sp.error)} />
      </div>
    </div>
  )
}

function pageErrorOf(raw: string | string[] | undefined): 'other_shop' | 'session_expired' | null {
  const v = Array.isArray(raw) ? raw[0] : raw
  return v === 'other_shop' || v === 'session_expired' ? v : null
}
