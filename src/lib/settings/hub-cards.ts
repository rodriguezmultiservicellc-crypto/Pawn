import type { Dictionary } from '@/lib/i18n/en'

/**
 * The cards of the staff Settings page, as a list a store can be configured
 * against (patches/0230; Eddy, 2026-12-10: like Admin > Tenants > Menu for
 * the side menu). Pure — the browser may import it.
 *
 * `key` is the card's link exactly as src/app/(staff)/settings/content.tsx
 * writes its `href` ('#modules' for the modules box, which links nowhere).
 * tenants / store_types.settings_hidden_cards hold the UNTICKED keys, so a
 * card added later shows everywhere until someone unticks it.
 *
 * DISPLAY ONLY, never a permission: each card still needs its own permission
 * and module, and a hidden page still opens from its address.
 *
 * A card added to the Settings page must be added here too:
 * hub-cards.test.ts reads the page's source and fails when they differ.
 */

export type SettingsCardModule = 'pawn' | 'repair' | 'retail' | 'clienteling'

export type SettingsCard = {
  key: string
  title: (t: Dictionary) => string
  /** With that module off the store never sees the card anyway. */
  module?: SettingsCardModule
}

/** In the Settings page's order. */
export const SETTINGS_CARDS: ReadonlyArray<SettingsCard> = [
  { key: '/settings/communications', title: (t) => t.settingsHub.communications.title },
  { key: '/settings/integrations', title: (t) => t.settingsHub.integrations.title },
  { key: '/settings/import', title: (t) => t.settingsHub.dataImport.title },
  { key: '/settings/roles', title: (t) => t.permissions.title },
  { key: '/billing', title: (t) => t.settingsHub.billing.title },
  { key: '/inventory/spot-prices', title: (t) => t.settingsHub.spotPrices.title },
  { key: '/settings/loan-rates', title: (t) => t.settingsHub.loanRates.title, module: 'pawn' },
  { key: '/settings/registers', title: (t) => t.registers.settingsTitle },
  { key: '/settings/ticket-numbers', title: (t) => t.settingsHub.ticketNumbers.title, module: 'pawn' },
  { key: '/settings/pawn-categories', title: (t) => t.settingsHub.pawnCategories.title, module: 'pawn' },
  { key: '/settings/repair-stages', title: (t) => t.settingsRepairStages.hubTitle, module: 'repair' },
  { key: '/settings/custom-quotes', title: (t) => t.settingsCustomQuotes.hubTitle, module: 'repair' },
  { key: '/settings/store', title: (t) => t.storeSettings.title, module: 'retail' },
  { key: '/settings/quick-sale', title: (t) => t.quickSale.title, module: 'retail' },
  { key: '/settings/sales-tax', title: (t) => t.salesTax.title, module: 'retail' },
  { key: '/settings/layaway-terms', title: (t) => t.layawayTerms.title, module: 'retail' },
  { key: '/settings/payment-types', title: (t) => t.paymentTypes.title },
  { key: '/settings/card-reader', title: (t) => t.cardReader.title, module: 'retail' },
  { key: '/settings/tags', title: (t) => t.tags.settings.hubTitle },
  { key: '/settings/general#void-reason', title: (t) => t.voidReason.title },
  { key: '/settings/general', title: (t) => t.settingsHub.tenantInfo.title },
  { key: '/settings/compliance', title: (t) => t.jurisdiction.settings.title },
  { key: '/settings/loyalty', title: (t) => t.settingsHub.loyalty.title },
  { key: '/settings/store-credit', title: (t) => t.storeCredit.settings.title },
  { key: '/settings/text-credit', title: (t) => t.textCredit.title },
  { key: '/settings/data', title: (t) => t.dataExport.title },
  { key: '/settings/phone-agent', title: (t) => t.phoneAgent.title },
  { key: '/settings/phone-system', title: (t) => t.phoneSystem.title },
  { key: '/settings/social', title: (t) => t.social.title },
  { key: '/settings/customer-portal', title: (t) => t.portal.settings.title },
  { key: '/settings/consignment', title: (t) => t.consignment.settings.title },
  { key: '/settings/clienteling', title: (t) => t.clienteling.snippets.title, module: 'clienteling' },
  { key: '/settings/shipping-labels', title: (t) => t.shippingLabels.settings.title },
  { key: '/settings/commissions', title: (t) => t.commissions.settings.title },
  { key: '#modules', title: (t) => t.settingsHub.modules.title },
]

/**
 * What may be saved as hidden cards: known keys only, each once, in the
 * page's order. Anything else (a typo, an old card, a crafted request) is
 * dropped.
 */
export function cleanHiddenCards(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const asked = new Set(input.filter((x): x is string => typeof x === 'string'))
  return SETTINGS_CARDS.filter((c) => asked.has(c.key)).map((c) => c.key)
}
