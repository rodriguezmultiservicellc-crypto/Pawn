import { z } from 'zod'

/**
 * A store's name and contact — the fields of `tenants` that BOTH the owner
 * (Settings → General, updateGeneralAction) and the superadmin (Admin →
 * Tenants → store page, saveTenantProfileAction) edit. One set of rules so
 * the two screens can never disagree on what a valid store looks like.
 */

const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v)

export const tenantContactShape = {
  name: z.string().trim().min(1, 'required').max(120),
  dba: z
    .preprocess(blankToNull, z.string().min(1).max(120).nullable().optional())
    .transform((v) => v ?? null),
  address: z
    .preprocess(blankToNull, z.string().min(1).max(200).nullable().optional())
    .transform((v) => v ?? null),
  city: z
    .preprocess(blankToNull, z.string().min(1).max(80).nullable().optional())
    .transform((v) => v ?? null),
  state: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v?.toString().toUpperCase()),
      z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
    )
    .transform((v) => v ?? null),
  zip: z
    .preprocess(blankToNull, z.string().min(3).max(10).nullable().optional())
    .transform((v) => v ?? null),
  phone: z
    .preprocess(blankToNull, z.string().min(7).max(40).nullable().optional())
    .transform((v) => v ?? null),
  email: z
    .preprocess(blankToNull, z.string().email().nullable().optional())
    .transform((v) => v ?? null),
  agency_store_id: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v?.toString().trim()),
      z.string().min(1).max(64).nullable().optional(),
    )
    .transform((v) => v ?? null),
}

/** The form fields of tenantContactShape, in order. */
export const TENANT_CONTACT_FIELDS = Object.keys(tenantContactShape) as Array<keyof typeof tenantContactShape>
