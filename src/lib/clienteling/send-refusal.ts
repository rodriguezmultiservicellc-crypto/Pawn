/**
 * Why dispatchMessage refused a Sales CRM message, in the Sales CRM's error
 * words (CLAUDE.md rule 68). Pure — tested in send-refusal.test.ts.
 *
 * 'send_failed' is ONLY the text / email service refusing it. A store that
 * has not set the channel up ('not_configured') is 'email_not_set_up' /
 * 'text_not_set_up': nothing was sent, and the person is told where to set it
 * up — never "the service refused it". (An `uncertain` provider failure is
 * decided before this is called: 'send_unknown'.)
 */

import type { DispatchResult } from '@/lib/comms/dispatch'
import { notSetUpCode, type NotSetUpCode } from '@/lib/comms/set-up'
import type { MessageChannelChoice } from './messages'

export type SendRefusal =
  | 'no_text_consent'
  | 'no_contact'
  | 'no_phone'
  | 'no_email'
  | 'not_found'
  | 'send_failed'
  | 'failed'
  | NotSetUpCode

export function sendRefusalOf(
  reason: Extract<DispatchResult, { ok: false }>['reason'],
  channel: MessageChannelChoice,
): SendRefusal {
  switch (reason) {
    case 'no_text_consent':
      return 'no_text_consent'
    case 'opted_out_preference':
      return 'no_contact'
    case 'no_destination':
      return channel === 'sms' ? 'no_phone' : 'no_email'
    case 'customer_not_found':
      return 'not_found'
    case 'provider_failed':
      return 'send_failed'
    case 'not_configured':
      // The channel the person picked: a typed message is never moved to WhatsApp.
      return notSetUpCode(channel)
    case 'held':
    case 'template_missing':
    case 'template_disabled':
    case 'tenant_not_found':
      return 'failed'
    default: {
      const unreachable: never = reason
      return unreachable
    }
  }
}
