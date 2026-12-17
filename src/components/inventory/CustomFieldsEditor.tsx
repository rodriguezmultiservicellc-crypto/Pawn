'use client'

import { useId, useState } from 'react'
import { Plus, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  CUSTOM_FIELDS_MAX,
  CUSTOM_FIELD_LABEL_MAX,
  CUSTOM_FIELD_VALUE_MAX,
  type CustomField,
  type CustomFieldsError,
} from '@/lib/inventory/custom-fields'

type Row = CustomField & { key: number }

/**
 * The piece's own label / value boxes (patches/0285). The rows travel in
 * ONE hidden input, `custom_fields` (JSON); the server checks them again
 * with `parseCustomFields`. Labels the store already used are offered.
 */
export function CustomFieldsEditor({
  initial,
  labels,
  error,
}: {
  initial: CustomField[]
  /** Labels used on the store's other pieces, most used first. */
  labels: string[]
  /** A `CustomFieldsError` code from the server. */
  error?: string
}) {
  const { t } = useI18n()
  const c = t.inventory.customFields
  const listId = useId()
  const [rows, setRows] = useState<Row[]>(() => initial.map((f, i) => ({ ...f, key: i })))
  const [nextKey, setNextKey] = useState(initial.length)

  function add() {
    if (rows.length >= CUSTOM_FIELDS_MAX) return
    setRows([...rows, { label: '', value: '', key: nextKey }])
    setNextKey(nextKey + 1)
  }
  function set(key: number, patch: Partial<CustomField>) {
    setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }
  function remove(key: number) {
    setRows(rows.filter((r) => r.key !== key))
  }

  const used = new Set(rows.map((r) => r.label.trim().toLowerCase()))
  const offered = labels.filter((l) => !used.has(l.toLowerCase()))
  const errorText = error ? (c.errors[error as CustomFieldsError] ?? c.errors.bad) : null

  return (
    <div className="space-y-2">
      <input
        type="hidden"
        name="custom_fields"
        value={JSON.stringify(rows.map(({ label, value }) => ({ label, value })))}
      />
      <datalist id={listId}>
        {offered.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      {rows.length === 0 ? <p className="text-sm text-muted">{c.empty}</p> : null}
      {rows.map((r) => (
        <div key={r.key} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
          <label className="block w-full space-y-1 sm:w-52 sm:shrink-0">
            <span className="block text-xs font-semibold text-text-secondary">{c.label}</span>
            <input
              list={listId}
              value={r.label}
              maxLength={CUSTOM_FIELD_LABEL_MAX}
              placeholder={c.labelPlaceholder}
              onChange={(e) => set(r.key, { label: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault()
              }}
              className="block min-h-11 w-full rounded-xl border-2 border-border bg-background px-3 text-sm text-foreground outline-none focus:border-blue"
            />
          </label>
          <label className="block min-w-0 flex-1 space-y-1">
            <span className="block text-xs font-semibold text-text-secondary">{c.value}</span>
            <textarea
              rows={1}
              value={r.value}
              maxLength={CUSTOM_FIELD_VALUE_MAX}
              onChange={(e) => set(r.key, { value: e.target.value })}
              className="block min-h-11 w-full rounded-xl border-2 border-border bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-blue"
            />
          </label>
          <button
            type="button"
            onClick={() => remove(r.key)}
            aria-label={c.remove.replace('{label}', r.label || c.label)}
            title={c.remove.replace('{label}', r.label || c.label)}
            className="mt-6 inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-border bg-card text-muted hover:text-danger"
          >
            <X size={14} weight="bold" />
          </button>
        </div>
      ))}
      {rows.length < CUSTOM_FIELDS_MAX ? (
        <button
          type="button"
          onClick={add}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:border-blue"
        >
          <Plus size={14} weight="bold" />
          {c.add}
        </button>
      ) : (
        <p className="text-xs text-muted">{c.max.replace('{n}', String(CUSTOM_FIELDS_MAX))}</p>
      )}
      {errorText ? <p className="text-sm text-danger">{errorText}</p> : null}
    </div>
  )
}
