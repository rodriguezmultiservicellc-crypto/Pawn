import 'server-only'

/**
 * CRM letters — reads (patches/0294). Callers check requireSuperAdmin first;
 * the tables have RLS on with no policy. Rules in ./letters.ts.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { loadPromoSettings } from '@/lib/saas/promo-server'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import {
  letterVars,
  type LetterKind,
  type LetterLanguage,
  type LetterLead,
  type LetterPromo,
  type LetterSol,
  type LetterSource,
  type LetterVariable,
} from './letters'

type Admin = ReturnType<typeof createAdminClient>

/** Sol's own day for a letter's date (the company is in Tampa). */
export const LETTER_TIMEZONE = 'America/New_York'
export const letterToday = () => todayInTimezone(LETTER_TIMEZONE)

export type CrmLetterTemplate = { id: string; name: string; kind: LetterKind; language: LetterLanguage; body: string; updated_at: string }

export type CrmLetterRow = {
  id: string
  kind: LetterKind
  language: LetterLanguage
  source: LetterSource
  title: string
  body: string
  letter_date: string
  printed_at: string | null
  print_count: number
  mailed_at: string | null
  created_at: string
}

export async function loadLetterTemplates(admin: Admin = createAdminClient()): Promise<CrmLetterTemplate[]> {
  const { data, error } = await admin
    .from('crm_letter_templates')
    .select('id, name, kind, language, body, updated_at')
    .is('deleted_at', null)
    .order('kind')
    .order('language')
    .order('name')
    .limit(500)
  if (error) throw new Error(`letter templates: ${error.message}`)
  return (data ?? []) as CrmLetterTemplate[]
}

export async function loadLeadLetters(leadId: string, admin: Admin = createAdminClient()): Promise<CrmLetterRow[]> {
  const { data, error } = await admin
    .from('crm_letters')
    .select('id, kind, language, source, title, body, letter_date, printed_at, print_count, mailed_at, created_at')
    .eq('lead_id', leadId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(`letters: ${error.message}`)
  return (data ?? []) as CrmLetterRow[]
}

export type LetterContext = {
  sol: LetterSol
  promo: LetterPromo
  senderName: string
  today: string
}

/** Sol's contact (Admin > Contact), the promotion, and who signs. */
export async function loadLetterContext(userId: string, admin: Admin = createAdminClient()): Promise<LetterContext> {
  const [contact, promo, me] = await Promise.all([
    getPlatformContact(),
    loadPromoSettings(admin),
    admin.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
  ])
  return {
    sol: {
      company: contact.company || 'Sol Jewelry Suite',
      phone: contact.phone,
      email: contact.email,
      website: contact.website,
      address: contact.address,
    },
    promo: { name: promo.name, perState: promo.perState, months: promo.months, openUntil: promo.openUntil },
    senderName: me.data?.full_name?.trim() ?? '',
    today: letterToday(),
  }
}

/** The variables for one prospect, in both languages (the composer fills templates in the browser). */
export function varsBothLanguages(lead: LetterLead, ctx: LetterContext): Record<LetterLanguage, Record<LetterVariable, string>> {
  return {
    en: letterVars({ lead, ...ctx, language: 'en' }),
    es: letterVars({ lead, ...ctx, language: 'es' }),
  }
}
