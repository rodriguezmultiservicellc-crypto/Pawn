import type { Dictionary } from '@/lib/i18n/en'

/** Where a piece of stock came from, as staff read it (inventory list, sale item popup). */
export function inventorySourceLabel(s: string, t: Dictionary): string {
  switch (s) {
    case 'pawn_forfeit': return t.inventory.sourcePawnForfeit
    case 'bought': return t.inventory.sourceBought
    case 'consigned': return t.inventory.sourceConsigned
    case 'new_stock': return t.inventory.sourceNewStock
    case 'repair_excess': return t.inventory.sourceRepairExcess
    case 'abandoned_repair': return t.inventory.sourceAbandonedRepair
    default: return s
  }
}
