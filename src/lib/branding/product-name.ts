/**
 * The product name in the staff header follows the shop's modules (Eddy,
 * 2026-12-08): every module or pawn only = "Sol Jewelry Suite" (Eddy,
 * 2026-12-16: "pawn-only shops say Sol Jewelry Suite too"), repair only =
 * "Sol Jewelry Repair", any other mix (two modules, retail only) =
 * "Sol Jewelry".
 * A product name, the same in English and Spanish.
 */
export type ShopModules = { has_pawn: boolean; has_repair: boolean; has_retail: boolean }

export function productNameFor(m: ShopModules): string {
  const { has_pawn: p, has_repair: r, has_retail: s } = m
  if (p && r === s) return 'Sol Jewelry Suite'
  if (r && !p && !s) return 'Sol Jewelry Repair'
  return 'Sol Jewelry'
}
