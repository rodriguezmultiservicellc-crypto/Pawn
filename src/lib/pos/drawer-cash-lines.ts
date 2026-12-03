/**
 * The lines of the drawer's cash and their net — the part of drawer-cash.ts
 * a browser component may import (DrawerCashBreakdown).
 *
 * Nothing here may import the database: drawer-cash.ts loads the service-role
 * client, and a client component that takes a VALUE from it pulls that
 * module toward the browser bundle. drawer-cash.ts re-exports everything in
 * this file, so server code keeps importing from there; what each line is
 * made of is documented in its header.
 */

export type DrawerCashLines = {
  /** In. */
  posSales: number
  /** Out (a positive number is money that left the drawer). */
  posRefunds: number
  pawnPayments: number
  pawnLoans: number
  pawnLoanVoids: number
  repairPayments: number
  buys: number
  consignment: number
  vendorPayments: number
}

/**
 * The payment types a register close counts (patches/0189). Store credit is
 * not one: no money changes hands.
 */
export const DRAWER_TENDERS = ['cash', 'card', 'check', 'transfer', 'other'] as const
export type DrawerTender = (typeof DRAWER_TENDERS)[number]
/** The drawer's lines for each payment type. */
export type DrawerTenders = Record<DrawerTender, DrawerCashLines>

export const DRAWER_LINES_IN =['posSales', 'pawnPayments', 'pawnLoanVoids', 'repairPayments'] as const
export const DRAWER_LINES_OUT = ['posRefunds', 'pawnLoans', 'buys', 'consignment', 'vendorPayments'] as const

const r4 = (x: number): number => Math.round(x * 10000) / 10000

/** Cash in less cash out. */
export function drawerCashNet(l: DrawerCashLines): number {
  const ins = DRAWER_LINES_IN.reduce((s, k) => s + l[k], 0)
  const outs = DRAWER_LINES_OUT.reduce((s, k) => s + l[k], 0)
  return r4(ins - outs)
}
