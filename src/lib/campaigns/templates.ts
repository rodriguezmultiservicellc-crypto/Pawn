/**
 * Text campaign TEMPLATES (patches/0316; Eddy, 2026-12-18). A store's own
 * templates are rows of `text_campaign_templates`; Sol's ready-made STARTERS
 * are below (code, the same for every store, EN + ES). A template is only
 * words: a campaign started from one is an ordinary draft, checked by
 * `cleanCampaign` like any other. Pure — tested in templates.test.ts.
 *
 * Starters are kept SHORT: the store's name goes first and the STOP line
 * last, and every part is paid for. English stays in plain letters (GSM-7,
 * 160 a part); Spanish avoids á í ó ú where it reads naturally (an accent
 * outside GSM-7 makes the whole text 70 a part). The test checks each one
 * fits in 2 parts with a long store name.
 */

export type CampaignTemplate = {
  /** A store template's uuid, or 'starter:<key>'. */
  id: string
  name: string
  bodyEn: string
  bodyEs: string | null
  starter: boolean
}

type Starter = { key: string; name: { en: string; es: string }; bodyEn: string; bodyEs: string }

export const STARTER_TEMPLATES: ReadonlyArray<Starter> = [
  {
    key: 'holiday_sale',
    name: { en: 'Holiday sale', es: 'Venta de fiestas' },
    bodyEn: 'Holiday sale this week! Up to 30% off gold and diamond jewelry. Come see us before Christmas.',
    bodyEs: 'Venta de fiestas esta semana! Hasta 30% de descuento en oro y diamantes. Visitenos antes de Navidad.',
  },
  {
    key: 'valentines',
    name: { en: "Valentine's Day", es: 'San Valentin' },
    bodyEn: "Valentine's Day is coming. Find the perfect gift: rings, chains and earrings for every budget.",
    bodyEs: 'Se acerca San Valentin. Encuentre el regalo perfecto: anillos, cadenas y aretes para todo presupuesto.',
  },
  {
    key: 'mothers_day',
    name: { en: "Mother's Day", es: 'Dia de las Madres' },
    bodyEn: "Mother's Day gifts she will love. Stop by this week and see our new pieces.",
    bodyEs: 'Regalos para el Dia de las Madres que le van a encantar. Venga esta semana a ver lo nuevo.',
  },
  {
    key: 'new_arrivals',
    name: { en: 'New arrivals', es: 'Recien llegado' },
    bodyEn: 'New pieces just arrived! Come in this week to see them first.',
    bodyEs: 'Llegaron piezas nuevas! Venga esta semana para verlas primero.',
  },
  {
    key: 'we_buy_gold',
    name: { en: 'We buy gold', es: 'Compramos oro' },
    bodyEn: 'Gold prices are high. We buy gold, silver and diamonds and pay cash today. Bring them in for a free quote.',
    bodyEs: 'El oro esta alto. Compramos oro, plata y diamantes y pagamos en efectivo hoy. Traigalos para una cotizacion gratis.',
  },
  {
    key: 'layaway',
    name: { en: 'Layaway', es: 'Apartado' },
    bodyEn: 'Layaway is open! Hold the piece you love with a small deposit and pay over time.',
    bodyEs: 'Tenemos apartado! Separe la pieza que le gusta con un deposito pequeno y pague poco a poco.',
  },
  {
    key: 'repairs',
    name: { en: 'Jewelry repair', es: 'Reparacion de joyas' },
    bodyEn: 'Broken chain or loose stone? We repair, size and clean jewelry. Bring it in this week.',
    bodyEs: 'Cadena rota o piedra floja? Reparamos, ajustamos y limpiamos joyas. Traigala esta semana.',
  },
]

/** The starters in the person's language, as templates. */
export function starterTemplates(lang: 'en' | 'es'): CampaignTemplate[] {
  return STARTER_TEMPLATES.map((s) => ({
    id: `starter:${s.key}`,
    name: s.name[lang],
    bodyEn: s.bodyEn,
    bodyEs: s.bodyEs,
    starter: true,
  }))
}

/** What a campaign draft starts with when a template is picked. The campaign's name is the template's. */
export function fromTemplate(t: CampaignTemplate): { name: string; bodyEn: string; bodyEs: string } {
  return { name: t.name, bodyEn: t.bodyEn, bodyEs: t.bodyEs ?? '' }
}
