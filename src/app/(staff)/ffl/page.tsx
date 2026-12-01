import { fflContext, loadBook } from '@/lib/ffl/server'
import GunLogContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /ffl — the gun log: one line per firearm, acquisition and disposition
 * (patches/0153). Written by the database from the counter; corrected only
 * with a reason. Shops with firearms on (tenants.has_firearms).
 */
export default async function GunLogPage(props: { searchParams: Promise<{ q?: string; view?: string }> }) {
  const ctx = await fflContext()
  const sp = await props.searchParams
  const open = sp.view !== 'all'
  const q = (sp.q ?? '').slice(0, 80)
  const lines = await loadBook(ctx.tenantId, { open, q })
  return (
    <GunLogContent
      lines={lines}
      open={open}
      q={q}
      canCorrect={ctx.canCorrect}
      isOwner={ctx.isOwner}
      license={ctx.license}
    />
  )
}
