/**
 * The WhatsApp messages a store STARTS (rule 80, patches/0302). Pure and
 * client-safe: Settings lists them with their approval status; templates.test.ts.
 *
 * WhatsApp allows free text only inside the 24 hours after a customer last
 * wrote to the store's number. Every message the store starts must be a
 * template Meta APPROVED for that store's own WhatsApp account. These are
 * submitted when the store connects (category UTILITY, English + Spanish) and
 * their status is kept per store in `whatsapp_connections.templates`.
 *
 * The words are fixed here — a store edits its SMS and email wording, never
 * these (Meta reviews each wording). They follow the SMS defaults of the same
 * message, and take their values from the SAME `vars` dispatchMessage builds
 * for the SMS (so a parameter is named like the SMS variable).
 *
 * Meta's rules the wording follows: a body never starts or ends with a
 * parameter; parameters are NAMED (lowercase + underscores); a value may not
 * be empty or hold a newline, a tab or more than four spaces in a row
 * (`templateParam`).
 */

import type { MessageKind } from '@/types/database-aliases'

export type NoticeLang = 'en' | 'es'
export const NOTICE_LANGS: readonly NoticeLang[] = ['en', 'es']

export type TemplateSpec = {
  /** Meta's template name — never change one in use (a new name is a new template to approve). */
  name: string
  params: readonly string[]
  body: Record<NoticeLang, string>
  /** An example value per parameter (Meta requires one per parameter). */
  example: Record<string, string>
}

const THANKS: Record<NoticeLang, string> = { en: 'Thank you.', es: 'Gracias.' }
const HELLO = {
  en: 'Hi {{customer_first_name}}, this is {{shop_name}}.',
  es: 'Hola {{customer_first_name}}, le saluda {{shop_name}}.',
}
const PAY_ONLINE = {
  en: 'See your ticket and pay online: {{pawn_link}}',
  es: 'Vea su boleto y pague en línea: {{pawn_link}}',
}

const EX = {
  customer_first_name: 'Maria',
  shop_name: "Eddy's Jewelers",
  ticket_number: 'PT-016022',
  due_date: '2027-01-15',
  amount: '$268.00',
  amount_due: '$48.00',
  months_text: '1 month',
  pawn_link: 'https://app.soljewelrysuite.com/p/abc123',
  forfeit_date: '2027-02-14',
  order_number: 'WO-000123',
  order_link: 'https://app.soljewelrysuite.com/s/shop/order/abc123',
}

const ex = (...keys: (keyof typeof EX)[]) => Object.fromEntries(keys.map((k) => [k, EX[k]]))

const PAWN_DUE: TemplateSpec = {
  name: 'sol_pawn_due',
  params: ['customer_first_name', 'shop_name', 'ticket_number', 'due_date', 'amount_due', 'months_text', 'amount', 'pawn_link'],
  body: {
    en: `${HELLO.en} Your pawn ticket {{ticket_number}} is due on {{due_date}}. To keep it, pay {{amount_due}} ({{months_text}} of interest). To pick it up: {{amount}}. ${PAY_ONLINE.en}\n\n${THANKS.en}`,
    es: `${HELLO.es} Su boleto de empeño {{ticket_number}} vence el {{due_date}}. Para mantenerlo, pague {{amount_due}} ({{months_text}} de interés). Para recogerlo: {{amount}}. ${PAY_ONLINE.es}\n\n${THANKS.es}`,
  },
  example: ex('customer_first_name', 'shop_name', 'ticket_number', 'due_date', 'amount_due', 'months_text', 'amount', 'pawn_link'),
}

const PAWN_PAST_DUE: TemplateSpec = {
  name: 'sol_pawn_past_due',
  params: ['customer_first_name', 'shop_name', 'ticket_number', 'due_date', 'amount_due', 'months_text', 'forfeit_date', 'amount', 'pawn_link'],
  body: {
    en: `${HELLO.en} Your pawn ticket {{ticket_number}} is past due (it was due {{due_date}}). To bring it up to date, pay {{amount_due}} ({{months_text}} of interest) before {{forfeit_date}}. To pick it up: {{amount}}. ${PAY_ONLINE.en}\n\n${THANKS.en}`,
    es: `${HELLO.es} Su boleto de empeño {{ticket_number}} está vencido (vencía el {{due_date}}). Para ponerlo al día, pague {{amount_due}} ({{months_text}} de interés) antes del {{forfeit_date}}. Para recogerlo: {{amount}}. ${PAY_ONLINE.es}\n\n${THANKS.es}`,
  },
  example: ex('customer_first_name', 'shop_name', 'ticket_number', 'due_date', 'amount_due', 'months_text', 'forfeit_date', 'amount', 'pawn_link'),
}

const PAWN_FINAL: TemplateSpec = {
  name: 'sol_pawn_final_notice',
  params: ['customer_first_name', 'shop_name', 'ticket_number', 'forfeit_date', 'amount_due', 'months_text', 'amount', 'pawn_link'],
  body: {
    en: `${HELLO.en} This is the final notice for your pawn ticket {{ticket_number}}. Unless it is brought up to date or picked up, your item will be forfeited on {{forfeit_date}}. To bring it up to date, pay {{amount_due}} ({{months_text}} of interest). To pick it up: {{amount}}. ${PAY_ONLINE.en}\n\n${THANKS.en}`,
    es: `${HELLO.es} Este es el aviso final de su boleto de empeño {{ticket_number}}. Si no lo pone al día o lo recoge, su artículo se perderá el {{forfeit_date}}. Para ponerlo al día, pague {{amount_due}} ({{months_text}} de interés). Para recogerlo: {{amount}}. ${PAY_ONLINE.es}\n\n${THANKS.es}`,
  },
  example: ex('customer_first_name', 'shop_name', 'ticket_number', 'forfeit_date', 'amount_due', 'months_text', 'amount', 'pawn_link'),
}

const REPAIR_READY: TemplateSpec = {
  name: 'sol_repair_ready',
  params: ['customer_first_name', 'shop_name', 'ticket_number', 'amount'],
  body: {
    en: `${HELLO.en} Your repair ticket {{ticket_number}} is ready for pickup. Balance due: {{amount}}.\n\n${THANKS.en}`,
    es: `${HELLO.es} Su reparación {{ticket_number}} está lista para recoger. Saldo: {{amount}}.\n\n${THANKS.es}`,
  },
  example: { ...ex('customer_first_name', 'shop_name', 'amount'), ticket_number: 'RT-000452' },
}

const REPAIR_REMINDER: TemplateSpec = {
  name: 'sol_repair_pickup_reminder',
  params: ['customer_first_name', 'shop_name', 'ticket_number', 'amount'],
  body: {
    en: `${HELLO.en} A friendly reminder: your repair {{ticket_number}} is still waiting for pickup. Balance due: {{amount}}.\n\n${THANKS.en}`,
    es: `${HELLO.es} Un recordatorio: su reparación {{ticket_number}} todavía espera que la recoja. Saldo: {{amount}}.\n\n${THANKS.es}`,
  },
  example: { ...ex('customer_first_name', 'shop_name', 'amount'), ticket_number: 'RT-000452' },
}

const LAYAWAY_DUE: TemplateSpec = {
  name: 'sol_layaway_payment_due',
  params: ['customer_first_name', 'shop_name', 'ticket_number', 'due_date', 'amount'],
  body: {
    en: `${HELLO.en} A payment on your layaway {{ticket_number}} is due on {{due_date}}. Balance remaining: {{amount}}.\n\n${THANKS.en}`,
    es: `${HELLO.es} El pago de su apartado {{ticket_number}} vence el {{due_date}}. Saldo pendiente: {{amount}}.\n\n${THANKS.es}`,
  },
  example: { ...ex('customer_first_name', 'shop_name', 'due_date', 'amount'), ticket_number: 'LA-000077' },
}

const LAYAWAY_OVERDUE: TemplateSpec = {
  name: 'sol_layaway_overdue',
  params: ['customer_first_name', 'shop_name', 'ticket_number'],
  body: {
    en: `${HELLO.en} Your layaway {{ticket_number}} is past due. Please make a payment to keep your items reserved.\n\n${THANKS.en}`,
    es: `${HELLO.es} Su apartado {{ticket_number}} está vencido. Por favor haga un pago para mantener su mercancía reservada.\n\n${THANKS.es}`,
  },
  example: { ...ex('customer_first_name', 'shop_name'), ticket_number: 'LA-000077' },
}

const ORDER_READY: TemplateSpec = {
  name: 'sol_order_ready',
  params: ['customer_first_name', 'shop_name', 'order_number', 'order_link'],
  body: {
    en: `${HELLO.en} Your order {{order_number}} is ready for pickup. Please bring a photo ID: we need to see it to hand over your order. Order details: {{order_link}}\n\n${THANKS.en}`,
    es: `${HELLO.es} Su pedido {{order_number}} está listo para recoger. Traiga una identificación con foto: la necesitamos para entregarle su pedido. Detalles del pedido: {{order_link}}\n\n${THANKS.es}`,
  },
  example: ex('customer_first_name', 'shop_name', 'order_number', 'order_link'),
}

/** Which template each message kind goes out as on WhatsApp. A kind not here goes as a text. */
export const WHATSAPP_NOTICES: Partial<Record<MessageKind, TemplateSpec>> = {
  loan_maturity_t7: PAWN_DUE,
  loan_maturity_t1: PAWN_DUE,
  loan_due_today: PAWN_DUE,
  loan_overdue_t1: PAWN_PAST_DUE,
  loan_overdue_t7: PAWN_PAST_DUE,
  loan_final_notice: PAWN_FINAL,
  repair_ready: REPAIR_READY,
  repair_pickup_reminder: REPAIR_REMINDER,
  layaway_payment_due: LAYAWAY_DUE,
  layaway_overdue: LAYAWAY_OVERDUE,
  online_order_ready: ORDER_READY,
}

/** Every template once (several kinds share one), in a stable order. */
export const WHATSAPP_TEMPLATES: readonly TemplateSpec[] = [
  PAWN_DUE,
  PAWN_PAST_DUE,
  PAWN_FINAL,
  REPAIR_READY,
  REPAIR_REMINDER,
  LAYAWAY_DUE,
  LAYAWAY_OVERDUE,
  ORDER_READY,
]

/** Meta's language code for a template language. */
export function templateLanguage(lang: NoticeLang): string {
  return lang === 'en' ? 'en_US' : 'es'
}

/** Key in whatsapp_connections.templates. */
export function templateStatusKey(name: string, metaLanguage: string): string {
  return `${name}:${metaLanguage}`
}

/** A parameter value Meta accepts: one line, no tabs, no long runs of spaces, never empty. */
export function templateParam(value: unknown, fallback = '-'): string {
  const v = String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim()
  return (v || fallback).slice(0, 900)
}

/** The values of a template's parameters, from dispatch's vars. */
export function noticeParams(spec: TemplateSpec, vars: Readonly<Record<string, unknown>>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const p of spec.params) out[p] = templateParam(vars[p])
  return out
}

/** The words the customer reads (what message_log and the inbox keep). */
export function renderNotice(spec: TemplateSpec, lang: NoticeLang, params: Readonly<Record<string, string>>): string {
  return spec.body[lang].replace(/\{\{(\w+)\}\}/g, (_, k: string) => params[k] ?? '')
}

/** The create-template request for one language (Meta's Cloud API shape). */
export function templateCreateBody(spec: TemplateSpec, lang: NoticeLang) {
  return {
    name: spec.name,
    category: 'UTILITY',
    language: templateLanguage(lang),
    parameter_format: 'NAMED',
    components: [
      {
        type: 'BODY',
        text: spec.body[lang],
        example: { body_text_named_params: spec.params.map((p) => ({ param_name: p, example: spec.example[p] })) },
      },
    ],
  }
}

export type TemplateState = { status: string; id?: string; reason?: string }

/** The approval of one template in one language, as Settings shows it. */
export function templateStatusOf(
  templates: Readonly<Record<string, TemplateState>>,
  spec: TemplateSpec,
  lang: NoticeLang,
): string {
  return templates[templateStatusKey(spec.name, templateLanguage(lang))]?.status ?? 'NOT_SUBMITTED'
}
