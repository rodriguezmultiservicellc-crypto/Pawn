'use client'

import { createContext, useContext } from 'react'

/**
 * The active shop's timezone (`tenants.timezone`, rule 18) for screens in the
 * browser. Loaded once by the staff layout.
 *
 * Why it exists: a client component is ALSO rendered on the server, where the
 * clock is UTC. A date printed with the machine's timezone comes out different
 * on the server and in the browser, and React refuses the page's text
 * (#418). Printing every date in the SHOP's timezone gives one answer in both
 * places — and it is the day the shop sees anyway.
 */
const ShopTimeZoneContext = createContext<string>('America/New_York')

export function ShopTimeZoneProvider({ timeZone, children }: { timeZone: string; children: React.ReactNode }) {
  return <ShopTimeZoneContext.Provider value={timeZone}>{children}</ShopTimeZoneContext.Provider>
}

export function useShopTimeZone(): string {
  return useContext(ShopTimeZoneContext)
}
