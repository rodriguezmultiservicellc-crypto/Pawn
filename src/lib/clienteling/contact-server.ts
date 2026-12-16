import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { emailSetUp } from '@/lib/email/send'
import { textSetUp } from '@/lib/twilio/sms'
import {
  contactBlock,
  defaultSubject,
  fillSnippet,
  signingName,
  snippetText,
  textEnding,
  type ContactBlock,
  type MessageFacts,
} from './messages'

/**
 * Who a Sales CRM message would go to, and the store's ready-made messages
 * (patches/0245; CLAUDE.md rules 39 and 68). clienteling_snippets and
 * customer_preferences have RLS on and NO policy: every function here uses
 * the service role and is called ONLY after the caller checked
 * 'clienteling.use' and that the store has the CRM on. Every query filters
 * tenant_id (rule 8).
 */

export type MessageParty = {
  customer: {
    id: string
    firstName: string
    phone: string | null
    email: string | null
    language: 'en' | 'es'
    unsubscribeToken: string | null
  }
  /** What `messageBlock` decides from. */
  facts: MessageFacts
  shop: { name: string; phone: string | null }
}

/**
 * The customer (of THIS store, not deleted) and the store, as a message
 * needs them. null = no such customer. A failed read THROWS: "no preference
 * row" must never be guessed from an error (rule 53) — it would send to a
 * customer marked "Do not contact for sales".
 */
export async function loadMessageParty(tenantId: string, customerId: string): Promise<MessageParty | null> {
  const admin = createAdminClient()
  const [cust, prefs, shop] = await Promise.all([
    admin
      .from('customers')
      .select('id, first_name, phone, email, language, comm_preference, text_consent, marketing_opt_in, is_banned, email_unsubscribe_token')
      .eq('id', customerId)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .maybeSingle(),
    admin.from('customer_preferences').select('no_followups').eq('customer_id', customerId).eq('tenant_id', tenantId).maybeSingle(),
    admin.from('tenants').select('name, dba, phone').eq('id', tenantId).maybeSingle(),
  ])
  for (const r of [cust, prefs, shop]) {
    if (r.error) throw new Error(`clienteling message party: not read (${r.error.message})`)
  }
  if (!shop.data) throw new Error('clienteling message party: the store was not read')
  const c = cust.data
  if (!c) return null
  const phone = c.phone?.trim() || null
  const email = c.email?.trim() || null
  return {
    customer: {
      id: c.id,
      firstName: c.first_name,
      phone,
      email,
      language: c.language === 'es' ? 'es' : 'en',
      unsubscribeToken: c.email_unsubscribe_token,
    },
    facts: {
      noFollowups: prefs.data?.no_followups === true,
      isBanned: c.is_banned === true,
      commPreference: c.comm_preference,
      marketingOptIn: c.marketing_opt_in === true,
      textConsent: c.text_consent,
      hasPhone: phone !== null,
      hasEmail: email !== null,
    },
    shop: { name: shop.data.dba ?? shop.data.name, phone: shop.data.phone?.trim() || null },
  }
}

export type Snippet = { id: string; title: string; body_en: string; body_es: string | null; is_active: boolean }

/** The store's ready-made messages, by name. Throws when the read fails. */
export async function loadSnippets(tenantId: string, opts: { activeOnly: boolean }): Promise<Snippet[]> {
  let q = createAdminClient()
    .from('clienteling_snippets')
    .select('id, title, body_en, body_es, is_active')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
  if (opts.activeOnly) q = q.eq('is_active', true)
  const { data, error } = await q.order('title').order('id').limit(200)
  if (error) throw new Error(`clienteling ready-made messages: not read (${error.message})`)
  return data ?? []
}

/** What the Contact card on the customer's Sales CRM page needs to draw its two forms. */
export type ContactFacts = {
  firstName: string
  language: 'en' | 'es'
  phone: string | null
  email: string | null
  /** Why a text / an email cannot go (the customer's reason, or the store has not set it up), or null when it can. */
  textBlock: ContactBlock | null
  emailBlock: ContactBlock | null
  /** The line the program adds after a text, in the customer's language ('' = none). */
  textEnding: string
  defaultSubject: string
  /** The active ready-made messages, in the customer's language, with the variables already filled. */
  snippets: { id: string; title: string; body: string }[]
}

/**
 * The name a message to a CUSTOMER is signed with (`signingName`): the
 * person's full name, else their username — never their email address
 * (`namesOf` falls back to it, which is fine for a staff screen and wrong in
 * a customer's inbox). null = no name on file: `{{salesperson}}` then stays
 * as typed and the message is refused until the person types the words. A
 * failed read THROWS (rule 53).
 */
async function senderName(userId: string): Promise<string | null> {
  const { data, error } = await createAdminClient().from('profiles').select('full_name, username').eq('id', userId).maybeSingle()
  if (error) throw new Error(`clienteling contact: the sender's name was not read (${error.message})`)
  return signingName(data)
}

/** Throws when anything could not be read, or the customer is not this store's. */
export async function loadContactFacts(tenantId: string, customerId: string, userId: string): Promise<ContactFacts> {
  const [party, snippets, salesperson, emailReady, textReady] = await Promise.all([
    loadMessageParty(tenantId, customerId),
    loadSnippets(tenantId, { activeOnly: true }),
    senderName(userId),
    // Is the store's email / texting set up? The senders' own test; null =
    // not read (the channel stays usable and the send says whether it is).
    emailSetUp(tenantId).catch((): null => null),
    textSetUp(tenantId).catch((): null => null),
  ])
  if (!party) throw new Error('clienteling contact: the customer was not found')
  const { customer, facts, shop } = party
  const vars = {
    first_name: customer.firstName,
    shop_name: shop.name,
    // The person SENDING is the salesperson of the message. null = no name
    // on file: the variable stays as typed (see senderName).
    salesperson,
    shop_phone: shop.phone ?? '',
  }
  return {
    firstName: customer.firstName,
    language: customer.language,
    phone: customer.phone,
    email: customer.email,
    textBlock: contactBlock('sms', facts, textReady),
    emailBlock: contactBlock('email', facts, emailReady),
    textEnding: textEnding(customer.language, shop.phone),
    defaultSubject: defaultSubject(customer.language, shop.name),
    snippets: snippets.map((s) => ({ id: s.id, title: s.title, body: fillSnippet(snippetText(s, customer.language), vars) })),
  }
}
