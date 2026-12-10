import type { Dictionary } from '@/lib/i18n/en'

/** The inventory category and metal choices, as the item form and the
 *  receiving wizard list them. */
type Inv = Dictionary['inventory']

export function inventoryCategoryOptions(ti: Inv): Array<{ value: string; label: string }> {
  return [
    { value: 'ring', label: ti.catRing },
    { value: 'necklace', label: ti.catNecklace },
    { value: 'bracelet', label: ti.catBracelet },
    { value: 'earrings', label: ti.catEarrings },
    { value: 'pendant', label: ti.catPendant },
    { value: 'chain', label: ti.catChain },
    { value: 'watch', label: ti.catWatch },
    { value: 'coin', label: ti.catCoin },
    { value: 'bullion', label: ti.catBullion },
    { value: 'loose_stone', label: ti.catLooseStone },
    { value: 'electronics', label: ti.catElectronics },
    { value: 'tool', label: ti.catTool },
    { value: 'instrument', label: ti.catInstrument },
    { value: 'other', label: ti.catOther },
  ]
}

const STATUS_KEY = {
  available: 'statusAvailable',
  held: 'statusHeld',
  sold: 'statusSold',
  scrapped: 'statusScrapped',
  transferred: 'statusTransferred',
  returned: 'statusReturned',
  used_in_repair: 'statusUsedInRepair',
} as const

export function inventoryStatusLabel(ti: Inv, status: string): string {
  const key = STATUS_KEY[status as keyof typeof STATUS_KEY]
  return key ? ti[key] : status
}

export function inventoryLocationOptions(ti: Inv): Array<{ value: string; label: string }> {
  return [
    { value: 'case', label: ti.locCase },
    { value: 'safe', label: ti.locSafe },
    { value: 'vault', label: ti.locVault },
    { value: 'display', label: ti.locDisplay },
    { value: 'workshop', label: ti.locWorkshop },
    { value: 'offsite', label: ti.locOffsite },
    { value: 'transfer', label: ti.locTransfer },
  ]
}

/** First choice is '' (no metal). */
export function inventoryMetalOptions(ti: Inv): Array<{ value: string; label: string }> {
  return [
    { value: '', label: '—' },
    { value: 'gold', label: ti.metalGold },
    { value: 'silver', label: ti.metalSilver },
    { value: 'platinum', label: ti.metalPlatinum },
    { value: 'palladium', label: ti.metalPalladium },
    { value: 'rose_gold', label: ti.metalRoseGold },
    { value: 'white_gold', label: ti.metalWhiteGold },
    { value: 'tungsten', label: ti.metalTungsten },
    { value: 'titanium', label: ti.metalTitanium },
    { value: 'stainless_steel', label: ti.metalStainlessSteel },
    { value: 'mixed', label: ti.metalMixed },
    { value: 'none', label: ti.metalNone },
    { value: 'other', label: ti.metalOther },
  ]
}
