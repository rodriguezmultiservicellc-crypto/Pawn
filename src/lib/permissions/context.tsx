'use client'

import { createContext, useContext, useMemo } from 'react'
import type { PermissionKey } from './catalog'

/**
 * The signed-in person's permissions at the active shop, for screens in the
 * browser (patches/0191). Loaded once by the staff layout from getCtx().
 * DISPLAY ONLY: hiding a button is never the check — every server action
 * calls requirePermission() itself.
 */
const PermissionsContext = createContext<ReadonlySet<PermissionKey>>(new Set())

export function PermissionsProvider({ keys, children }: { keys: ReadonlyArray<PermissionKey>; children: React.ReactNode }) {
  const set = useMemo(() => new Set(keys), [keys])
  return <PermissionsContext.Provider value={set}>{children}</PermissionsContext.Provider>
}

/** const can = useCan(); can('pos.see_cost') */
export function useCan(): (key: PermissionKey) => boolean {
  const set = useContext(PermissionsContext)
  return (key) => set.has(key)
}
