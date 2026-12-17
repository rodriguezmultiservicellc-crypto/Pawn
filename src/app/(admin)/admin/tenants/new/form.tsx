'use client'

import { useActionState, useState } from 'react'
import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import {
  createTenantAction,
  type CreateTenantState,
} from './actions'
import type { TenantType } from '@/types/database-aliases'

export type ChainParentOption = { id: string; label: string }

const initialState: CreateTenantState = {}

export default function NewTenantForm({
  parentOptions,
  initialParent = null,
}: {
  parentOptions: ChainParentOption[]
  /** A chain HQ to add a branch to (Tenants → Add a branch). */
  initialParent?: string | null
}) {
  const { t } = useI18n()
  const [state, formAction, pending] = useActionState(
    createTenantAction,
    initialState,
  )
  const [tenantType, setTenantType] = useState<TenantType>(initialParent ? 'shop' : 'standalone')

  const fieldError = (key: string) => state.fieldErrors?.[key]

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold">{t.admin.newTenant.title}</h1>
        <Link
          href="/admin/tenants"
          className="text-sm text-muted hover:text-foreground"
        >
          {t.common.back}
        </Link>
      </div>

      {state.error ? (
        <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {planErrorText(state.error, t.admin.newTenant.planErrors, t.planUsers.errors)}
        </div>
      ) : null}

      <form action={formAction} className="space-y-6 rounded-xl border border-border bg-card p-6">
        {/* Identity */}
        <fieldset className="space-y-3">
          <Field
            label={t.admin.newTenant.name}
            name="name"
            required
            error={fieldError('name')}
          />
          <Field
            label={t.admin.newTenant.dba}
            name="dba"
          />
        </fieldset>

        {/* Type + parent */}
        <fieldset className="space-y-3">
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">
              {t.admin.newTenant.tenantType}
            </span>
            <select
              name="tenant_type"
              value={tenantType}
              onChange={(e) => setTenantType(e.target.value as TenantType)}
              className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
            >
              <option value="standalone">
                {t.admin.tenants.typeStandalone}
              </option>
              <option value="chain_hq">{t.admin.tenants.typeChainHq}</option>
              <option value="shop">{t.admin.tenants.typeShop}</option>
            </select>
          </label>

          {tenantType === 'shop' ? (
            <label className="block space-y-1">
              <span className="text-sm font-medium text-foreground">
                {t.admin.newTenant.parent}
              </span>
              <select
                name="parent_tenant_id"
                required
                defaultValue={initialParent ?? ''}
                className={`block w-full rounded-md border bg-card px-3 py-2 text-foreground focus:outline-none focus:ring-2 focus:ring-blue/10 ${
                  fieldError('parent_tenant_id')
                    ? 'border-danger'
                    : 'border-border focus:border-blue'
                }`}
              >
                <option value="">{t.admin.newTenant.noParent}</option>
                {parentOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              {fieldError('parent_tenant_id') ? (
                <span className="text-xs text-danger">
                  {t.common.requiredField}
                </span>
              ) : null}
            </label>
          ) : null}

          {tenantType === 'shop' ? (
            <label className="flex items-start gap-2 text-sm text-foreground">
              <input type="checkbox" name="override_plan_gate" className="mt-0.5 h-4 w-4 accent-gold" />
              <span>
                <span className="font-medium">{t.admin.newTenant.overridePlan}</span>
                <span className="block text-xs text-muted">{t.admin.newTenant.overridePlanHint}</span>
              </span>
            </label>
          ) : null}
        </fieldset>

        {/* Modules */}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-foreground">
            {t.admin.newTenant.modules}
          </legend>
          <ModuleCheckbox
            name="has_pawn"
            label={t.admin.newTenant.pawn}
            defaultChecked
          />
          <ModuleCheckbox
            name="has_repair"
            label={t.admin.newTenant.repair}
            defaultChecked
          />
          <ModuleCheckbox
            name="has_retail"
            label={t.admin.newTenant.retail}
            defaultChecked
          />
        </fieldset>

        {/* Compliance */}
        <fieldset>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">
              {t.admin.newTenant.policeReportFormat}
            </span>
            <select
              name="police_report_format"
              defaultValue="fl_leadsonline"
              className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
            >
              <option value="fl_leadsonline">FL — LeadsOnline</option>
            </select>
          </label>
        </fieldset>

        {/* Address + contact */}
        <fieldset className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label={t.admin.newTenant.address} name="address" />
          <Field label={t.admin.newTenant.city} name="city" />
          <Field label={t.admin.newTenant.state} name="state" defaultValue="FL" />
          <Field label={t.admin.newTenant.zip} name="zip" />
          <Field label={t.admin.newTenant.phone} name="phone" />
          <Field label={t.admin.newTenant.email} name="email" type="email" />
        </fieldset>

        <div className="flex items-center justify-end gap-3">
          <Link
            href="/admin/tenants"
            className="rounded-md border border-border px-4 py-2 text-sm text-foreground"
          >
            {t.common.cancel}
          </Link>
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-gold px-4 py-2 text-navy font-medium hover:bg-gold-2 disabled:opacity-50"
          >
            {pending ? t.common.saving : t.admin.newTenant.submit}
          </button>
        </div>
      </form>
    </div>
  )
}

function Field({
  label,
  name,
  required,
  type = 'text',
  defaultValue,
  error,
}: {
  label: string
  name: string
  required?: boolean
  type?: string
  defaultValue?: string
  error?: string
}) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <input
        type={type}
        name={name}
        required={required}
        defaultValue={defaultValue}
        className={`block w-full rounded-md border bg-card px-3 py-2 text-foreground focus:outline-none focus:ring-2 focus:ring-blue/10 ${
          error
            ? 'border-danger focus:border-danger'
            : 'border-border focus:border-blue'
        }`}
      />
      {error ? (
        <span className="text-xs text-danger">required</span>
      ) : null}
    </label>
  )
}

function ModuleCheckbox({
  name,
  label,
  defaultChecked,
}: {
  name: string
  label: string
  defaultChecked?: boolean
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-foreground">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="h-4 w-4 rounded border-border text-gold focus:ring-blue/10"
      />
      <span>{label}</span>
    </label>
  )
}

/** The plan-check refusals from createTenantAction, in words (anything else as sent). */
function planErrorText(
  error: string,
  m: { multiShop: string; maxLocations: string },
  billing: Record<'billing_required' | 'addon_not_ready' | 'billing_unavailable', string>,
): string {
  const parts = error.split(':')
  if (parts[0] === 'plan_gate' && parts[1] === 'multi_shop_unavailable') return m.multiShop.replace('{plan}', parts[2] ?? '—')
  // changeLocationsWithBilling (rule 76): the plan's locations, or a billing refusal.
  if (parts[0] === 'plan_location_limit') return m.maxLocations.replace('{count}', parts[1] ?? '—')
  if (error === 'billing_required' || error === 'addon_not_ready' || error === 'billing_unavailable') return billing[error]
  return error
}
