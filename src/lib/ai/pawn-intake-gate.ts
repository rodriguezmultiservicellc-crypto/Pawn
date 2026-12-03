import { NextResponse } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'

/**
 * Who may call the pawn-intake AI routes (/api/ai/voice/pawn-intake,
 * /api/ai/vision/pawn-item): the same people who can write a pawn ticket
 * from the form (permission 'pawn.tickets', patches/0191), in a shop that
 * has the pawn module.
 *
 * A route handler cannot use requirePermission() — it redirect()s, which
 * is a server-action answer, not a JSON 4xx. This is that guard as JSON.
 */

type Ctx = NonNullable<Awaited<ReturnType<typeof getCtx>>>

export type PawnIntakeGate =
  | { ok: true; ctx: Ctx; tenantId: string; hasFirearms: boolean }
  | { ok: false; response: NextResponse }

function refuse(status: number, error: string): PawnIntakeGate {
  return { ok: false, response: NextResponse.json({ error }, { status }) }
}

export async function pawnIntakeGate(): Promise<PawnIntakeGate> {
  const ctx = await getCtx()
  if (!ctx) return refuse(401, 'Not signed in.')
  if (!ctx.tenantId) return refuse(403, 'No active tenant.')
  const tenantId = ctx.tenantId

  // Module gate.
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_pawn, has_firearms')
    .eq('id', tenantId)
    .maybeSingle()
  if (!tenant?.has_pawn) return refuse(403, 'Pawn module is disabled for this tenant.')

  // Permission gate. ctx's permissions are the active shop's, from the role
  // resolveTenantRole gives (a chain_admin at the HQ counts at its branches).
  if (!ctx.can('pawn.tickets')) {
    return refuse(403, 'Insufficient role for pawn intake.')
  }

  return { ok: true, ctx, tenantId, hasFirearms: !!tenant.has_firearms }
}
