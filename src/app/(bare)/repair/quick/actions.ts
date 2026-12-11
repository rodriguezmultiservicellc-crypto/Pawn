'use server'

import { revalidatePath } from 'next/cache'
import { repairDraftScope } from '@/lib/repair/draft-scope'
import { insertQuickRepairIntake } from '@/lib/repair/draft-save'
import { confirmIntakePhotos } from '@/lib/uploads/intake-photos-server'
import { envelopeNumberSchema } from '@/lib/validations/envelope'
import { QUICK_INTAKE_KEYS } from '@/lib/permissions/catalog'

export type QuickIntakeResult =
  | { ok: true; draftId: string }
  | { ok: false; error: 'not_allowed' | 'envelope_required' | 'photos_required' | 'photos_invalid' | 'generic' }

/**
 * Repair quick intake from a phone (Eddy, 2026-12-08; patches/0209): the
 * envelope number and the items' photos, saved as a repair draft with no
 * customer. Permission: QUICK_INTAKE_KEYS ('repair.quick_intake', or
 * 'repair.tickets'). The photos were uploaded by the browser (rule 28) and
 * are checked here before anything is written.
 */
export async function saveQuickIntakeAction(input: {
  trackingNumber: string
  items: string[][]
}): Promise<QuickIntakeResult> {
  const scope = await repairDraftScope(QUICK_INTAKE_KEYS)
  if (!scope) return { ok: false, error: 'not_allowed' }

  const env = envelopeNumberSchema.safeParse(input.trackingNumber)
  if (!env.success || !env.data) return { ok: false, error: 'envelope_required' }

  const groups = (Array.isArray(input.items) ? input.items : [])
    .slice(0, 30)
    .filter((g) => Array.isArray(g) && g.length > 0)
  if (groups.length === 0) return { ok: false, error: 'photos_required' }

  const itemPhotos: string[][] = []
  for (const g of groups) {
    const checked = await confirmIntakePhotos(g, scope.tenantId, 'repair-photos')
    if (!checked.ok) return { ok: false, error: 'photos_invalid' }
    itemPhotos.push(checked.paths)
  }

  const draftId = await insertQuickRepairIntake({
    tenantId: scope.tenantId,
    userId: scope.userId,
    trackingNumber: env.data,
    itemPhotos,
  })
  if (!draftId) return { ok: false, error: 'generic' }
  revalidatePath('/repair/drafts')
  return { ok: true, draftId }
}
