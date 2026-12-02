import { z } from 'zod'

/**
 * The shop's envelope / tracking number on a layaway (patches/0181) or a
 * repair ticket (patches/0188): spaces collapsed and trimmed, up to 40
 * characters (the columns' CHECK), blank = none (null).
 */
export const envelopeNumberSchema = z.preprocess(
  (v) => {
    if (v === null || v === undefined) return null
    if (typeof v !== 'string') return v
    const trimmed = v.replace(/\s+/g, ' ').trim()
    return trimmed === '' ? null : trimmed
  },
  z.string().min(1).max(40).nullable(),
)
