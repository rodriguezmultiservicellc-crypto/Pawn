/**
 * solpawn.com is retired (Eddy, 2026-12-17: "redirect solpawn.com to
 * soljewelrysuite.com"). Its home page goes to Sol's marketing site (built by
 * Tocoloro); any other path — an old sign-in, store or ticket link — goes to
 * the same path on the app, so no link breaks. Pure (proxy.ts calls it first).
 * /api never reaches the proxy: a webhook on the old host keeps working.
 */

export const RETIRED_HOSTS: ReadonlySet<string> = new Set(['solpawn.com', 'www.solpawn.com'])
export const MARKETING_SITE = 'https://soljewelrysuite.com/'
export const APP_SITE = 'https://app.soljewelrysuite.com'

/** Where a request to a retired host goes (308), or null for any other host. */
export function retiredHostRedirect(host: string | null | undefined, pathname: string, search: string): string | null {
  const h = (host ?? '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
  if (!RETIRED_HOSTS.has(h)) return null
  if (pathname === '/' || pathname === '') return MARKETING_SITE
  return `${APP_SITE}${pathname}${search}`
}
