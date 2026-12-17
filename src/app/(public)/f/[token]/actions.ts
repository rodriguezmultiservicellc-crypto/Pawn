'use server'

import { submitPublicCheckin, type SubmitOutcome } from '@/lib/ffl/buyer-checkin-server'

/**
 * The buyer sends their details from the check-in link (patches/0298). No
 * sign-in: the link's code is the key, and it reaches only its own row. The
 * answers are cleaned and checked on the server (`cleanAnswers`) — nothing
 * but the fields that function knows is ever kept.
 */
export async function submitBuyerCheckinAction(token: string, answers: unknown): Promise<SubmitOutcome> {
  if (typeof token !== 'string') return { ok: false, error: 'not_found' }
  return submitPublicCheckin(token, answers)
}
