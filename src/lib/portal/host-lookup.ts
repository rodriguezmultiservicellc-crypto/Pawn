/**
 * For the proxy (src/proxy.ts): is this host a shop's own customer-portal
 * address (patches/0273)? Read from the public view public_portal_hosts
 * with the anon key over plain fetch and cached in memory a few minutes per
 * instance — like slugForCustomDomain (src/lib/store/custom-domain.ts).
 * Only asked for hosts that are not Sol's own.
 */

const TTL_MS = 5 * 60 * 1000
const cache = new Map<string, { slug: string | null; at: number }>()

/** The slug of the shop whose portal address this host is, or null. */
export async function portalSlugForHost(host: string): Promise<string | null> {
  if (!host) return null
  const hit = cache.get(host)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.slug

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return null
  let slug: string | null = null
  try {
    const res = await fetch(
      `${url}/rest/v1/public_portal_hosts?select=slug&host=eq.${encodeURIComponent(host)}&limit=1`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: 'no-store' },
    )
    if (!res.ok) return null
    const rows = (await res.json()) as Array<{ slug: string | null }>
    slug = rows[0]?.slug ?? null
  } catch {
    // Network trouble: do not cache a miss we are unsure of.
    return null
  }
  cache.set(host, { slug, at: Date.now() })
  return slug
}
