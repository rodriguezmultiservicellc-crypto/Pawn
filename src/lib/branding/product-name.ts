/**
 * The product name in the staff header follows the shop's modules (Eddy,
 * 2026-12-08): pawn only = "Sol Pawn", repair only = "Sol Jewelry Repair",
 * every module = "Sol Jewelry Suite". Any other mix (two modules, retail
 * only) is the suite too — change here if Eddy names those.
 * A product name, the same in English and Spanish.
 */
export type ShopModules = { has_pawn: boolean; has_repair: boolean; has_retail: boolean }

export function productNameFor(m: ShopModules): string {
  if (m.has_pawn && !m.has_repair && !m.has_retail) return 'Sol Pawn'
  if (m.has_repair && !m.has_pawn && !m.has_retail) return 'Sol Jewelry Repair'
  return 'Sol Jewelry Suite'
}
