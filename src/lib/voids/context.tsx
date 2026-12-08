'use client'

import { createContext, useContext } from 'react'
import { useCan } from '@/lib/permissions/context'
import { voidReasonOptional } from './reason'

/** settings.void_reason_required of the active shop (patches/0208), set by the staff layout. */
const ShopVoidReasonContext = createContext<boolean>(true)

export function VoidReasonProvider({ required, children }: { required: boolean; children: React.ReactNode }) {
  return <ShopVoidReasonContext.Provider value={required}>{children}</ShopVoidReasonContext.Provider>
}

/**
 * May the person skip the reason on a void / cancel / delete dialog here?
 * DISPLAY ONLY — the server decides again (fillVoidReason).
 */
export function useVoidReasonOptional(): boolean {
  const required = useContext(ShopVoidReasonContext)
  const can = useCan()
  return voidReasonOptional(required, can('settings.void_without_reason'))
}
