/**
 * The store's answers for its AI phone agent (patches/0323; Eddy, 2026-12-18,
 * from his "Call agent setup questionnaire"): Settings → Phone agent, owner /
 * chain_admin. Only what Sol does not already hold — name, address, phone,
 * email, hours and modules come from the store's record. Pure — tested in
 * agent-profile.test.ts; the browser uses it for the live preview.
 *
 * Pawn tickets are never a switch here: they are private on the phone, always
 * (Eddy, 2026-12-18).
 */

export const ID_KINDS = ['dl', 'state_id', 'passport'] as const
export type IdKind = (typeof ID_KINDS)[number]

export type VoiceLookups = {
  /** repair_status: ready / being worked on / picked up by ticket or envelope number. */
  repairs: boolean
  /** The repair's item + balance to the customer's own phone. */
  repairBalance: boolean
  /** layaway_status: an open layaway's balance. */
  layaways: boolean
  /** my_open_items: the caller's own open repairs + layaways by their phone. */
  callerItems: boolean
}

export type VoiceAgentProfile = {
  language: 'both' | 'en' | 'es'
  otherLanguage: string
  /** What the agent says first; '' = "<store>, how can I help you?". */
  greeting: string
  /** When the team calls back ("within one business day"); '' = during business hours. */
  callbackWhen: string
  ownerByName: 'message' | 'transfer'
  pricePolicy: 'never' | 'listed'
  /** Exactly what may be said about prices, when pricePolicy is 'listed'. */
  priceText: string
  ids: IdKind[]
  otherId: string
  repairsBy: 'walk_in' | 'appointment'
  payments: string
  visitNotes: string
  website: string
  otherServices: string
  holidayHours: string
  /** One fact per line. */
  extraFacts: string
  /** One thing per line. */
  neverSay: string
  lookups: VoiceLookups
}

export const DEFAULT_VOICE_PROFILE: VoiceAgentProfile = {
  language: 'both',
  otherLanguage: '',
  greeting: '',
  callbackWhen: '',
  ownerByName: 'message',
  pricePolicy: 'never',
  priceText: '',
  ids: ['dl', 'state_id', 'passport'],
  otherId: '',
  repairsBy: 'walk_in',
  payments: '',
  visitNotes: '',
  website: '',
  otherServices: '',
  holidayHours: '',
  extraFacts: '',
  neverSay: '',
  lookups: { repairs: true, repairBalance: true, layaways: true, callerItems: true },
}

/** Longest text per field (characters). The CHECK of 0323 caps the whole object. */
export const PROFILE_LIMITS = {
  otherLanguage: 60,
  greeting: 200,
  callbackWhen: 120,
  priceText: 1000,
  otherId: 200,
  payments: 300,
  visitNotes: 600,
  website: 200,
  otherServices: 600,
  holidayHours: 600,
  extraFacts: 2000,
  neverSay: 2000,
} as const

type TextKey = keyof typeof PROFILE_LIMITS

const str = (v: unknown) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : '')
const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback)
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)

/** A stored profile read back: anything missing or unknown takes the default. */
export function readVoiceProfile(stored: unknown): VoiceAgentProfile {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>
  const l = (s.lookups && typeof s.lookups === 'object' ? s.lookups : {}) as Record<string, unknown>
  const d = DEFAULT_VOICE_PROFILE
  const text = Object.fromEntries((Object.keys(PROFILE_LIMITS) as TextKey[]).map((k) => [k, str(s[k]).slice(0, PROFILE_LIMITS[k])])) as Record<TextKey, string>
  return {
    ...text,
    language: pick(s.language, ['both', 'en', 'es'] as const, d.language),
    ownerByName: pick(s.ownerByName, ['message', 'transfer'] as const, d.ownerByName),
    pricePolicy: pick(s.pricePolicy, ['never', 'listed'] as const, d.pricePolicy),
    repairsBy: pick(s.repairsBy, ['walk_in', 'appointment'] as const, d.repairsBy),
    ids: Array.isArray(s.ids) ? ID_KINDS.filter((k) => (s.ids as unknown[]).includes(k)) : [...d.ids],
    lookups: {
      repairs: bool(l.repairs, d.lookups.repairs),
      repairBalance: bool(l.repairBalance, d.lookups.repairBalance),
      layaways: bool(l.layaways, d.lookups.layaways),
      callerItems: bool(l.callerItems, d.lookups.callerItems),
    },
  }
}

export type ProfileError = { field: string; error: 'too_long' | 'price_text_needed' | 'no_id' | 'link' }

/** The form as typed, cleaned; refusals name the field. */
export function cleanVoiceProfile(input: unknown): { ok: true; profile: VoiceAgentProfile } | { ok: false; errors: ProfileError[] } {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const errors: ProfileError[] = []
  for (const k of Object.keys(PROFILE_LIMITS) as TextKey[]) {
    if (str(raw[k]).length > PROFILE_LIMITS[k]) errors.push({ field: k, error: 'too_long' })
  }
  const p = readVoiceProfile(raw)
  if (p.pricePolicy === 'listed' && !p.priceText) errors.push({ field: 'priceText', error: 'price_text_needed' })
  if (!p.ids.length && !p.otherId) errors.push({ field: 'ids', error: 'no_id' })
  // A link read aloud is useless and a prompt is no place for markup: plain words only.
  for (const k of ['extraFacts', 'neverSay', 'priceText', 'visitNotes'] as const) {
    if (/https?:\/\/|<\s*[a-z]/i.test(p[k])) errors.push({ field: k, error: 'link' })
  }
  return errors.length ? { ok: false, errors } : { ok: true, profile: p }
}

/** Non-empty lines of a one-per-line field. */
export function profileLines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.replace(/^[-•*\s]+/, '').trim())
    .filter(Boolean)
    .slice(0, 30)
}
