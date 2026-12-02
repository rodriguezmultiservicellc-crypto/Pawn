/**
 * Online store settings (patches/0078 settings columns). Pure. The form
 * sends dollars; the database stores numeric money, and its CHECKs are the
 * final word. The sales tax rate is NOT here: it is the total of the shop's
 * tax_rates (patches/0094, Settings → Sales tax), kept by a trigger.
 */

import { z } from 'zod'

const money = z.coerce.number().min(0).max(1_000_000)
const optionalMoney = z
  .union([z.literal(''), z.null(), money])
  .transform((v) => (v === '' || v === null ? null : v))
const text = (max: number) =>
  z.string().trim().max(max).transform((v) => (v ? v : null))

export const storeSettingsSchema = z.object({
  online_checkout_enabled: z.boolean(),
  online_pickup_enabled: z.boolean(),
  online_ship_enabled: z.boolean(),
  ship_flat_rate: money,
  ship_free_over: optionalMoney,
  ship_signature_over: optionalMoney,
  online_order_max: z.coerce.number().min(1).max(1_000_000),
  online_reservation_minutes: z.coerce.number().int().min(30).max(120),
  /** Live sale holds wait this long for payment (patches/0152). */
  live_hold_hours: z.coerce.number().int().min(1).max(168),
  /** The shop's Zelle (email or phone) and the name Zelle shows (patches/0170). Blank = no Zelle. */
  zelle_recipient: text(120).refine((v) => v === null || v.length >= 3),
  zelle_name: text(80),
  /** Website orders paid by Zelle hold their pieces this long (patches/0172). */
  zelle_hold_hours: z.coerce.number().int().min(1).max(168),
  store_return_policy_en: text(5000),
  store_return_policy_es: text(5000),
  store_shipping_policy_en: text(5000),
  store_shipping_policy_es: text(5000),
  store_tagline_en: text(140),
  store_tagline_es: text(140),
  product_feed_enabled: z.boolean(),
  store_accent_color: z
    .string()
    .trim()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^#[0-9a-fA-F]{6}$/.test(v)),
})
// A store must offer at least one way to get the piece.
  .refine((v) => !v.online_checkout_enabled || v.online_pickup_enabled || v.online_ship_enabled)

export type StoreSettingsInput = z.input<typeof storeSettingsSchema>
