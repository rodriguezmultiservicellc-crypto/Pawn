import { redirect } from 'next/navigation'

/** Imports live under Settings > Imports (Eddy, 2026-11-30). Old links land there. */
export default function MovedImportPage() {
  redirect('/settings/import/inventory')
}
