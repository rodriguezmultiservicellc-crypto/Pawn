/**
 * Pure SMS compliance helpers — no server-only / Supabase imports, so this
 * stays unit-testable under vitest. Re-exported from ./core for callers.
 */

const COMPLIANCE_FOOTER = {
  en: '\n\nReply STOP to unsubscribe. Msg&Data Rates may apply.',
  es: '\n\nResponda STOP para cancelar. Pueden aplicar tarifas de mensajes y datos.',
} as const

/**
 * Append the TCPA opt-out footer to an SMS body, in the customer's
 * language. Idempotent — skips if the body already carries a STOP
 * instruction in either language (so a resend never double-stacks it).
 * SMS only; WhatsApp templates carry their own Meta-mandated opt-out and
 * in-session freeform doesn't need it (the customer started the thread).
 */
/**
 * Both footers, English then Spanish — for a message written in both
 * languages to someone with no language on file (a live buyer). The
 * single-language withComplianceFooter then leaves it alone (it already
 * carries STOP).
 */
export function withBilingualComplianceFooter(body: string): string {
  if (!body) return body
  if (/(reply|responda|responde)\s+stop/i.test(body)) return body
  return body + COMPLIANCE_FOOTER.en + COMPLIANCE_FOOTER.es.replace(/^\n\n/, '\n')
}

/**
 * `always`: for words a PERSON typed (Sales CRM). "reply stop" somewhere in
 * a salesperson's sentence is not the opt-out instruction, so the footer goes
 * on whatever the words say — left off only when the body already ENDS with
 * this exact footer. Default (every other caller): today's behaviour.
 */
export function withComplianceFooter(
  body: string,
  language: 'en' | 'es' = 'en',
  opts: { always?: boolean } = {},
): string {
  if (!body) return body
  if (opts.always) return body.endsWith(COMPLIANCE_FOOTER[language]) ? body : body + COMPLIANCE_FOOTER[language]
  if (/(reply|responda|responde)\s+stop/i.test(body)) return body
  return body + COMPLIANCE_FOOTER[language]
}
