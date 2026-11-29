'use client'

import { useState, useTransition } from 'react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { Footer, Modal } from '@/components/pawn/RecordPaymentDialog'
import { saveVendorAction } from '@/app/(staff)/inventory/receiving/actions'
import type { Vendor } from '@/lib/inventory/receiving'

/** Add or edit a vendor (patches/0140). Used by Receive inventory and the
 *  Vendors page. */
export function VendorDialog({
  vendor,
  onClose,
  onSaved,
}: {
  vendor: Vendor | null
  onClose: () => void
  onSaved: (v: Vendor) => void
}) {
  const { t } = useI18n()
  const tv = t.inventory.receiving.vendors
  const [f, setF] = useState({
    name: vendor?.name ?? '',
    contact_name: vendor?.contact_name ?? '',
    phone: vendor?.phone ?? '',
    email: vendor?.email ?? '',
    notes: vendor?.notes ?? '',
  })
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF((x) => ({ ...x, [k]: e.target.value }))

  function save(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const r = await saveVendorAction(vendor?.id ?? null, f)
      if (r.ok) onSaved(r.vendor)
      else setError(r.error === 'duplicate' ? tv.duplicate : tv.failed)
    })
  }

  return (
    <Modal title={vendor ? tv.edit : t.inventory.receiving.newVendor} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <label className="block">
          <span className={LABEL}>{tv.name}</span>
          <input autoFocus required maxLength={120} value={f.name} onChange={set('name')} className={`${INPUT} mt-1`} />
        </label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={LABEL}>{tv.contact}</span>
            <input maxLength={120} value={f.contact_name} onChange={set('contact_name')} className={`${INPUT} mt-1`} />
          </label>
          <label className="block">
            <span className={LABEL}>{tv.phone}</span>
            <input type="tel" maxLength={40} value={f.phone} onChange={set('phone')} className={`${INPUT} mt-1`} />
          </label>
        </div>
        <label className="block">
          <span className={LABEL}>{tv.email}</span>
          <input type="email" maxLength={200} value={f.email} onChange={set('email')} className={`${INPUT} mt-1`} />
        </label>
        <label className="block">
          <span className={LABEL}>{tv.notes}</span>
          <textarea
            maxLength={2000}
            rows={2}
            value={f.notes}
            onChange={set('notes')}
            className="mt-1 block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-blue"
          />
        </label>
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <Footer>
          <button type="button" onClick={onClose} className={OUTLINE_BTN}>
            {tv.cancel}
          </button>
          <button type="submit" disabled={pending || f.name.trim() === ''} className={`${PRIMARY_BTN} h-11`}>
            {tv.save}
          </button>
        </Footer>
      </form>
    </Modal>
  )
}
