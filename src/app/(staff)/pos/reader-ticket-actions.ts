'use server'

/**
 * The counter's side of a pawn / layaway payment on the card reader
 * (patches/0184): the dialog polls the status, and may retry, cancel or (test
 * mode) simulate a tap. The charge is started by the ticket's own action
 * (startPaymentOnReaderAction / startLayawayPaymentOnReaderAction).
 *
 * Guard: a counter permission in the ACTIVE shop first ('pawn.tickets' or
 * 'pos.sell'), then the charge is read with the service role filtered to that
 * shop, then the permission of the charge's own kind: a pawn charge needs
 * 'pawn.tickets', a layaway charge 'pos.sell' (patches/0191).
 */

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import type { TicketReaderPoll } from '@/lib/pos/reader-charge'
import {
  cancelTicketReaderCharge,
  loadReaderCharge,
  pollTicketReaderCharge,
  retryTicketReaderCharge,
  simulateTicketReaderTap,
  type ReaderChargeRow,
} from '@/lib/pos/reader-charges-server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function guardedCharge(chargeId: string): Promise<{ row: ReaderChargeRow; userId: string } | null> {
  if (!UUID.test(chargeId)) return null
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) return null
  if (!ctx.can('pawn.tickets') && !ctx.can('pos.sell')) redirect('/no-tenant')
  const row = await loadReaderCharge(ctx.tenantId, chargeId)
  if (!row) return null
  const isPawn = row.kind === 'loan_payment' || row.kind === 'loan_group_payment'
  if (!ctx.can(isPawn ? 'pawn.tickets' : 'pos.sell')) return null
  return { row, userId: ctx.userId }
}

function refresh(row: ReaderChargeRow) {
  if (row.loan_id) revalidatePath(`/pawn/${row.loan_id}`)
  if (row.loan_id || row.kind === 'loan_group_payment') revalidatePath('/pawn')
  if (row.layaway_id) revalidatePath(`/pos/layaways/${row.layaway_id}`)
  if (row.layaway_id || row.kind === 'layaway_group_payment') revalidatePath('/pos/layaways')
  revalidatePath('/sessions')
}

export type TicketReaderStatus = TicketReaderPoll | { state: 'error'; error: string }

export async function ticketReaderStatusAction(chargeId: string): Promise<TicketReaderStatus> {
  const g = await guardedCharge(chargeId)
  if (!g) return { state: 'error', error: 'generic' }
  try {
    const r = await pollTicketReaderCharge(g.row)
    if (r.state === 'approved') refresh(g.row)
    return r
  } catch (e) {
    console.error('[reader-charge] status failed', e)
    return { state: 'error', error: 'readerFailed' }
  }
}

export async function retryTicketReaderAction(chargeId: string): Promise<{ ok: boolean; error?: string }> {
  const g = await guardedCharge(chargeId)
  if (!g) return { ok: false, error: 'generic' }
  return retryTicketReaderCharge(g.row)
}

export async function cancelTicketReaderAction(chargeId: string): Promise<TicketReaderStatus> {
  const g = await guardedCharge(chargeId)
  if (!g) return { state: 'error', error: 'generic' }
  const r = await cancelTicketReaderCharge(g.row, g.userId)
  if (r.state === 'approved') refresh(g.row)
  return r
}

export async function simulateTicketReaderTapAction(chargeId: string): Promise<{ ok: boolean }> {
  const g = await guardedCharge(chargeId)
  if (!g) return { ok: false }
  return simulateTicketReaderTap(g.row)
}
