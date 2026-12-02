'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { createStoreTypeAction, deleteStoreTypeAction, updateStoreTypeAction, type StoreTypeResult } from './actions'

type StoreTypeRow = { id: string; name: string; description: string | null; stores: string[] }

const inputCls = 'h-10 rounded-xl border border-border bg-card px-3 text-sm'

/** Admin > Store types: add, rename, delete; open a type's menu (patches/0180). */
export default function StoreTypesContent({ types }: { types: StoreTypeRow[] }) {
  const { t } = useI18n()
  const ts = t.admin.storeTypes
  const router = useRouter()
  const [pending, start] = useTransition()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)

  const run = (fn: () => Promise<StoreTypeResult>, after?: (r: Extract<StoreTypeResult, { ok: true }>) => void) => {
    setError(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) {
        setError(ts.errors[r.error])
        return
      }
      after?.(r)
      router.refresh()
    })
  }

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">{ts.title}</h1>
        <p className="mt-1 text-sm text-text-secondary">{ts.intro}</p>
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <form
        className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4"
        onSubmit={(e) => {
          e.preventDefault()
          run(
            () => createStoreTypeAction(name, description),
            (r) => {
              setName('')
              setDescription('')
              router.push(`/admin/store-types/${r.id}`)
            },
          )
        }}
      >
        <h2 className="w-full text-base font-bold">{ts.newType}</h2>
        <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
          {ts.name}
          <input className={`${inputCls} w-56 font-normal text-foreground`} maxLength={60} required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex flex-1 flex-col gap-1 text-xs font-semibold text-text-secondary">
          {ts.description}
          <input className={`${inputCls} min-w-64 font-normal text-foreground`} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <button
          type="submit"
          disabled={pending || !name.trim()}
          className="h-10 rounded-xl bg-gold px-4 font-bold text-navy hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
        >
          {pending ? ts.creating : ts.create}
        </button>
      </form>

      {types.length === 0 ? (
        <p className="text-sm text-muted">{ts.empty}</p>
      ) : (
        <ul className="space-y-3">
          {types.map((st) => (
            <TypeRow key={st.id} row={st} pending={pending} run={run} />
          ))}
        </ul>
      )}
    </div>
  )
}

function TypeRow({
  row,
  pending,
  run,
}: {
  row: StoreTypeRow
  pending: boolean
  run: (fn: () => Promise<StoreTypeResult>) => void
}) {
  const { t } = useI18n()
  const ts = t.admin.storeTypes
  const [name, setName] = useState(row.name)
  const [description, setDescription] = useState(row.description ?? '')
  const changed = name.trim() !== row.name || (description.trim() || null) !== (row.description ?? null)

  return (
    <li className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
          {ts.name}
          <input className={`${inputCls} w-56 font-normal text-foreground`} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex flex-1 flex-col gap-1 text-xs font-semibold text-text-secondary">
          {ts.description}
          <input className={`${inputCls} min-w-64 font-normal text-foreground`} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        {changed ? (
          <button
            type="button"
            disabled={pending || !name.trim()}
            onClick={() => run(() => updateStoreTypeAction(row.id, name, description))}
            className="h-10 rounded-xl bg-gold px-4 font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
          >
            {ts.save}
          </button>
        ) : null}
        <Link
          href={`/admin/store-types/${row.id}`}
          className="flex h-10 items-center rounded-xl border border-border px-4 text-sm font-semibold text-foreground hover:bg-background"
        >
          {ts.editMenu}
        </Link>
        <button
          type="button"
          disabled={pending || row.stores.length > 0}
          title={row.stores.length > 0 ? ts.errors.in_use : undefined}
          onClick={() => {
            if (window.confirm(ts.deleteConfirm.replace('{name}', row.name))) run(() => deleteStoreTypeAction(row.id))
          }}
          className="h-10 rounded-xl border border-danger/40 px-4 text-sm text-danger hover:bg-danger/10 disabled:opacity-40"
        >
          {ts.delete}
        </button>
      </div>
      <p className="mt-2 text-xs text-muted">
        {row.stores.length
          ? `${ts.stores.replace('{n}', String(row.stores.length))}: ${row.stores.join(', ')}`
          : ts.noStores}
      </p>
    </li>
  )
}
