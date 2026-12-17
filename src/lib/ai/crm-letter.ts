import Anthropic from '@anthropic-ai/sdk'
import type { LetterKind, LetterLanguage } from '@/lib/crm/letters'

/**
 * The AI writer of a CRM letter (patches/0294; /api/ai/crm-letter, rule 5).
 * It writes a DRAFT: the person reads and edits it in the composer and only
 * what they save is ever printed (rule 7).
 *
 * The model is told ONLY what is true today: the product block below (kept
 * in step with what Sol really does — never add a claim here that Sol's own
 * site may not make) and the plans / promotion / contact the route reads from
 * the database for THIS request, so no price or date is ever from memory.
 */

/** The Claude model that drafts a prospect letter. */
export const CRM_LETTER_MODEL = 'claude-sonnet-5-5'

export type CrmLetterFacts = {
  /** Sol's contact (Admin > Contact). */
  sol: { company: string; phone: string; email: string; website: string }
  senderName: string
  /** Active plans as billed today. */
  plans: Array<{ name: string; monthly: string; promoMonthly: string | null; users: number | null; description: string | null }>
  /** Monthly add-on prices that are set (website, Shopify / WooCommerce, extra user). */
  addons: Array<{ what: string; monthly: string }>
  promo: { name: string; perState: number; months: number; openUntil: string | null }
}

export type CrmLetterRequest = {
  kind: LetterKind
  language: LetterLanguage
  lead: { company: string; contact: string | null; city: string | null; state: string | null; filedOn: string | null }
  /** What the person asked the letter to say (may be empty). */
  notes: string
  facts: CrmLetterFacts
}

const KIND_BRIEF: Record<LetterKind, string> = {
  first_contact:
    'A first letter to a business we have never contacted. It was found in the state\'s public register of newly formed companies. Welcome them, say in two or three sentences what Sol Jewelry Suite does for a store like theirs, and invite them to the 14-day free trial or a call.',
  follow_up:
    'A second letter: we wrote before and heard nothing. Short and polite, one new reason to look, the trial and how to reach a person. Say they need do nothing if it is not for them.',
  promotion:
    'A letter about the current promotion (its exact terms are in the facts). Explain the offer plainly, what the store must do to keep the price, and how to start.',
  custom: 'A letter for the purpose the sender describes in their notes. If the notes are empty, write a short general introduction.',
}

export const CRM_LETTER_SYSTEM = `You write short business letters that Sol Jewelry Suite mails to jewelry stores and pawn shops. A person at Sol reads and edits every letter before it is printed.

WHAT SOL JEWELRY SUITE IS (the only product facts you may use)
- A program for jewelry stores and pawn shops, used in a web browser on the store's own computers, in English and Spanish. Made in Tampa, Florida, by people who run a jewelry and pawn store there.
- Sales and point of sale, layaways, returns and the daily register.
- Inventory: every piece with photos, weights, stones and printed tags.
- Repairs: tickets, stages, photos, the work-order board, pickup.
- Pawn (for shops in Florida): pawn tickets and buys that follow Florida's pawn law, with nightly reporting to LeadsOnline. Pawn in other states is not open yet.
- A card reader at the counter (Stripe Terminal).
- On the Suite and Chain plans: a customer portal, reminders by text and email, online layaway payments.
- Optional add-ons: a store website, and syncing with Shopify or WooCommerce.
- It can bring in data from another system during setup.
- Every plan starts with a 14-day free trial with no credit card.
Plans, prices, the promotion and Sol's contact details come in the request as FACTS. Use them exactly; never state a price, a date, a limit or a phone number that is not in FACTS.

NEVER SAY
- That Sol is approved, certified or reviewed by any government body ("ATF compliant", "state approved", "FDACS approved").
- That there is a free plan, an offline mode, or a guarantee of savings or revenue.
- Anything about the recipient you were not given (their sales, their current software, their problems).
- That a review must be positive. If the promotion is mentioned: any honest review counts, good or bad.
- No legal or tax advice.

HOW TO WRITE
- The whole letter is in the language asked for (en = English, es = Spanish, formal "usted").
- Plain, warm, respectful; a person writing to a shop owner. No hype words, no exclamation marks, no bullet lists, no headings, no emoji.
- 150 to 230 words. Four or five short paragraphs separated by one blank line.
- Start at the greeting. If a contact name is given, greet them by name; if not, use "Dear Business Owner," (Spanish: "Estimado(a) propietario(a):"). Never invent a name.
- A company name given in ALL CAPITALS is written as given.
- End with a closing ("Sincerely," / "Atentamente,"), a blank line, the sender's name, then Sol's company name on the next line.
- Do NOT write a letterhead, a date, the recipient's address, a subject line or a P.S.: the printed page adds the letterhead, date and address.
- Output only the letter's text. No notes before or after it, no placeholders in brackets or braces.`

export function crmLetterUserText(req: CrmLetterRequest): string {
  const f = req.facts
  const lines = [
    `LANGUAGE: ${req.language}`,
    `KIND OF LETTER: ${req.kind} — ${KIND_BRIEF[req.kind]}`,
    '',
    'RECIPIENT',
    `- Company: ${req.lead.company}`,
    `- Contact name: ${req.lead.contact ?? '(none on file)'}`,
    `- City / state: ${[req.lead.city, req.lead.state].filter(Boolean).join(', ') || '(unknown)'}`,
    req.lead.filedOn ? `- The company was registered with the state on ${req.lead.filedOn} (a new business).` : '',
    '',
    'FACTS',
    `- Sender (signs the letter): ${f.senderName || f.sol.company}`,
    `- Sol's company name: ${f.sol.company}`,
    `- Phone: ${f.sol.phone || '(not set: do not mention a phone)'}`,
    `- Email: ${f.sol.email || '(not set: do not mention an email)'}`,
    `- Website: ${f.sol.website || '(not set: do not mention a website)'}`,
    '- Plans (monthly list price; yearly = 10 months for 12):',
    ...f.plans.map(
      (p) =>
        `  - ${p.name}: ${p.monthly} a month${p.promoMonthly ? ` (promotion: ${p.promoMonthly})` : ''}${p.users ? `, ${p.users} user${p.users === 1 ? '' : 's'}` : ''}${p.description ? ` — ${p.description}` : ''}`,
    ),
    ...(f.addons.length ? ['- Add-ons:', ...f.addons.map((a) => `  - ${a.what}: ${a.monthly} a month`)] : []),
    `- Promotion "${f.promo.name}": the first ${f.promo.perState} stores in each state${f.promo.openUntil ? ` that join by ${f.promo.openUntil}` : ''} pay the promotion price for their first ${f.promo.months} months; a store keeps it for as long as it stays subscribed by leaving two honest reviews (one on Capterra, one on Sol's website); without both it moves to the list price.`,
    '',
    `WHAT THE SENDER ASKED FOR: ${req.notes.trim() || '(nothing more)'}`,
    '',
    'Write the letter now.',
  ]
  return lines.filter((l, i, all) => !(l === '' && all[i - 1] === '')).join('\n')
}

export type CrmLetterDraft = { ok: true; body: string; usage: Anthropic.Usage } | { ok: false; error: 'busy' | 'failed' | 'refused' }

export async function draftCrmLetter(apiKey: string, req: CrmLetterRequest): Promise<CrmLetterDraft> {
  const anthropic = new Anthropic({ apiKey })
  try {
    const response = await anthropic.messages.create({
      model: CRM_LETTER_MODEL,
      max_tokens: 2000,
      output_config: { effort: 'medium' },
      // The same for every letter: cached.
      system: [{ type: 'text', text: CRM_LETTER_SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: crmLetterUserText(req) }],
    })
    if (response.stop_reason === 'refusal') return { ok: false, error: 'refused' }
    if (response.stop_reason === 'max_tokens') return { ok: false, error: 'failed' }
    const body = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()
    return body ? { ok: true, body, usage: response.usage } : { ok: false, error: 'failed' }
  } catch (e) {
    console.error('[ai/crm-letter] claude failed', e instanceof Error ? e.message : e)
    if (e instanceof Anthropic.RateLimitError) return { ok: false, error: 'busy' }
    return { ok: false, error: 'failed' }
  }
}
