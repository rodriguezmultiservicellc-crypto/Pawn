import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { draftCrmLetter, type CrmLetterFacts } from '@/lib/ai/crm-letter'
import { LETTER_KINDS, LETTER_LANGUAGES, cleanLetterBody, letterDate } from '@/lib/crm/letters'
import { loadLetterContext } from '@/lib/crm/letters-server'
import { amountToCents, formatAddonCents } from '@/lib/saas/addon-money'
import { ADDON_CHANNEL, ADDON_EXTRA_USER, ADDON_WEBSITE } from '@/lib/saas/addons'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * "Write with AI" on a CRM lead's Letters card (patches/0294). Superadmin
 * only. Returns a DRAFT body for the composer — nothing is saved here; the
 * person reads and edits it, and only what they save is printed (rule 7).
 *
 * The plans, add-on prices, promotion and Sol's contact are read from the
 * database for THIS request and handed to the model as facts, so a letter
 * never quotes a price from memory (src/lib/ai/crm-letter.ts).
 *
 * Errors are CODES; the card shows its own translated text.
 */

type ErrorCode = 'not_configured' | 'forbidden' | 'bad_request' | 'not_found' | 'do_not_contact' | 'busy' | 'refused' | 'failed'
const bad = (status: number, error: ErrorCode) => NextResponse.json({ error }, { status })

const bodySchema = z.object({
  leadId: z.uuid(),
  kind: z.enum(LETTER_KINDS),
  language: z.enum(LETTER_LANGUAGES),
  notes: z.string().max(1500).optional().default(''),
})

const ADDON_WORDS: Record<string, string> = {
  [ADDON_WEBSITE]: 'Store website (each website)',
  [ADDON_CHANNEL]: 'Shopify / WooCommerce sync (each connected store; included in Chain)',
  [ADDON_EXTRA_USER]: 'Extra user (each user above the plan\'s users)',
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return bad(503, 'not_configured')

  const ctx = await getCtx()
  if (!ctx || ctx.globalRole !== 'superadmin') return bad(403, 'forbidden')

  let json: unknown
  try {
    json = await req.json()
  } catch {
    return bad(400, 'bad_request')
  }
  const parsed = bodySchema.safeParse(json)
  if (!parsed.success) return bad(400, 'bad_request')
  const { leadId, kind, language, notes } = parsed.data

  const admin = createAdminClient()
  try {
    const [{ data: lead, error: leadErr }, plans, addons, letterCtx] = await Promise.all([
      admin
        .from('crm_leads')
        .select('company_name, contact_name, city, state, do_not_contact, sunbiz:sunbiz_leads(file_date)')
        .eq('id', leadId)
        .is('deleted_at', null)
        .maybeSingle(),
      admin
        .from('subscription_plans')
        .select('name, description, price_monthly_cents, promo_price_monthly_cents, feature_limits')
        .eq('is_active', true)
        .eq('is_public', true)
        .order('sort_order'),
      admin.from('billing_addon_prices').select('code, amount_monthly').in('code', [ADDON_WEBSITE, ADDON_CHANNEL, ADDON_EXTRA_USER]),
      loadLetterContext(ctx.userId, admin),
    ])
    if (leadErr || plans.error || addons.error) throw new Error(leadErr?.message ?? plans.error?.message ?? addons.error?.message)
    if (!lead) return bad(404, 'not_found')
    if (lead.do_not_contact) return bad(409, 'do_not_contact')

    const facts: CrmLetterFacts = {
      sol: {
        company: letterCtx.sol.company,
        phone: letterCtx.sol.phone,
        email: letterCtx.sol.email,
        website: letterCtx.sol.website.replace(/^https:\/\//, '').replace(/\/$/, ''),
      },
      senderName: letterCtx.senderName,
      plans: (plans.data ?? []).map((p) => {
        const users = (p.feature_limits as Record<string, unknown> | null)?.max_users
        return {
          name: p.name,
          description: p.description,
          monthly: formatAddonCents(p.price_monthly_cents),
          promoMonthly: p.promo_price_monthly_cents ? formatAddonCents(p.promo_price_monthly_cents) : null,
          users: typeof users === 'number' ? users : null,
        }
      }),
      addons: (addons.data ?? []).flatMap((a) => {
        const cents = amountToCents(a.amount_monthly)
        return cents && cents > 0 ? [{ what: ADDON_WORDS[a.code] ?? a.code, monthly: formatAddonCents(cents) }] : []
      }),
      promo: {
        name: letterCtx.promo.name,
        perState: letterCtx.promo.perState,
        months: letterCtx.promo.months,
        openUntil: letterCtx.promo.openUntil ? letterDate(letterCtx.promo.openUntil, language) : null,
      },
    }

    const filed = (lead.sunbiz as { file_date?: string | null } | null)?.file_date ?? null
    const draft = await draftCrmLetter(apiKey, {
      kind,
      language,
      notes,
      facts,
      lead: {
        company: lead.company_name,
        contact: lead.contact_name?.trim() || null,
        city: lead.city,
        state: lead.state,
        filedOn: filed ? letterDate(filed.slice(0, 10), language) : null,
      },
    })
    if (!draft.ok) return bad(draft.error === 'busy' ? 429 : draft.error === 'refused' ? 422 : 502, draft.error)

    // A draft with a placeholder or of the wrong size is not handed over as a letter.
    const body = cleanLetterBody(draft.body.replace(/\{\{[^}]*\}\}/g, '').replace(/\[[^\]\n]{0,60}\]/g, ''))
    if (!body) return bad(502, 'failed')
    return NextResponse.json({ body })
  } catch (e) {
    console.error('[ai/crm-letter]', e instanceof Error ? e.message : e)
    return bad(500, 'failed')
  }
}
