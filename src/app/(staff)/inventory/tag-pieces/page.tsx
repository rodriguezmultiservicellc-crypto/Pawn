import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { isRfidEnabled } from '@/lib/rfid/server'
import TagPiecesContent from './content'

/**
 * /inventory/tag-pieces — link RFID tags to stock in bulk (patches/0261):
 * scan a piece's barcode, read its tag, repeat. 'inventory.rfid_tags'; the
 * store must have RFID on.
 */
export default async function TagPiecesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('inventory.rfid_tags')) redirect('/inventory')
  const rfidOn = await isRfidEnabled(ctx.tenantId)
  return <TagPiecesContent rfidOn={rfidOn} />
}
