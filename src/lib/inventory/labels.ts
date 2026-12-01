/**
 * Translated labels for inventory enums. Pure; usable from client and
 * server components (pass the active dictionary).
 */

import type { Dictionary } from '@/lib/i18n/en'
import type { Database } from '@/types/database'

type Category = Database['public']['Enums']['inventory_category']
type Location = Database['public']['Enums']['inventory_location']
type Status = Database['public']['Enums']['inventory_status']

export function categoryLabel(c: Category, t: Dictionary): string {
  switch (c) {
    case 'ring': return t.inventory.catRing
    case 'necklace': return t.inventory.catNecklace
    case 'bracelet': return t.inventory.catBracelet
    case 'earrings': return t.inventory.catEarrings
    case 'pendant': return t.inventory.catPendant
    case 'chain': return t.inventory.catChain
    case 'watch': return t.inventory.catWatch
    case 'coin': return t.inventory.catCoin
    case 'bullion': return t.inventory.catBullion
    case 'loose_stone': return t.inventory.catLooseStone
    case 'electronics': return t.inventory.catElectronics
    case 'tool': return t.inventory.catTool
    case 'instrument': return t.inventory.catInstrument
    case 'firearm': return t.inventory.catFirearm
    case 'other': return t.inventory.catOther
  }
}

type Metal = Database['public']['Enums']['metal_type']

export function metalLabel(m: Metal, t: Dictionary): string {
  switch (m) {
    case 'gold': return t.inventory.metalGold
    case 'silver': return t.inventory.metalSilver
    case 'platinum': return t.inventory.metalPlatinum
    case 'palladium': return t.inventory.metalPalladium
    case 'rose_gold': return t.inventory.metalRoseGold
    case 'white_gold': return t.inventory.metalWhiteGold
    case 'tungsten': return t.inventory.metalTungsten
    case 'titanium': return t.inventory.metalTitanium
    case 'stainless_steel': return t.inventory.metalStainlessSteel
    case 'mixed': return t.inventory.metalMixed
    case 'none': return t.inventory.metalNone
    case 'other': return t.inventory.metalOther
  }
}

export function locationLabel(l: Location, t: Dictionary): string {
  switch (l) {
    case 'case': return t.inventory.locCase
    case 'safe': return t.inventory.locSafe
    case 'vault': return t.inventory.locVault
    case 'display': return t.inventory.locDisplay
    case 'workshop': return t.inventory.locWorkshop
    case 'offsite': return t.inventory.locOffsite
    case 'transfer': return t.inventory.locTransfer
  }
}

/** An item's status, as the inventory list and the header search show it. */
export function inventoryStatusLabel(s: Status, t: Dictionary): string {
  switch (s) {
    case 'available': return t.inventory.statusAvailable
    case 'held': return t.inventory.statusHeld
    case 'sold': return t.inventory.statusSold
    case 'scrapped': return t.inventory.statusScrapped
    // Use the active "Transferring" label for items currently held by a
    // pending transfer — distinct from "Transferred" which historically
    // could mean the lifecycle had already completed in v0 schemas.
    case 'transferred': return t.inventory.transferringBadge
    case 'returned': return t.inventory.statusReturned
    case 'used_in_repair': return t.inventory.statusUsedInRepair
  }
}
