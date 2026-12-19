/**
 * Social posting (patches/0335). Pure: the lists the screens and the database
 * share. Each list is also a CHECK on social_channels — change both.
 */

export const CHANNEL_KINDS = ['instagram', 'facebook_page'] as const
export type ChannelKind = (typeof CHANNEL_KINDS)[number]

export const CHANNEL_STATUSES = ['pending', 'connected', 'needs_reconnect', 'disconnected'] as const
export type ChannelStatus = (typeof CHANNEL_STATUSES)[number]

export function channelStatusOf(raw: unknown): ChannelStatus {
  return (CHANNEL_STATUSES as ReadonlyArray<string>).includes(String(raw)) ? (raw as ChannelStatus) : 'disconnected'
}

/** An account the owner shared with Sol at Meta. */
export type SharedAccount = { id: string; username: string }

/** The pending list as stored → only well-formed entries (never trusted raw). */
export function readPendingAccounts(raw: unknown): SharedAccount[] {
  if (!Array.isArray(raw)) return []
  const out: SharedAccount[] = []
  for (const r of raw) {
    const id = typeof r?.id === 'string' ? r.id : ''
    const username = typeof r?.username === 'string' ? r.username : ''
    if (/^\d{1,64}$/.test(id) && username.length > 0 && username.length <= 120) out.push({ id, username })
  }
  return out
}

/** The Vault kind of a channel's access token (never a column). */
export function socialTokenKind(channelId: string): `social_token:${string}` {
  return `social_token:${channelId}`
}

/** What a connect / pick / disconnect answers; the screens translate the code. */
export const SOCIAL_ERRORS = [
  'not_set_up',
  'switch_off',
  'forbidden',
  'store_changed',
  'denied',
  'bad_state',
  'missing',
  'no_accounts',
  'account_taken',
  'already_connected',
  'not_found',
  'meta_refused',
  'meta_unreachable',
  'generic',
] as const
export type SocialError = (typeof SOCIAL_ERRORS)[number]

export function socialErrorOf(raw: unknown): SocialError {
  return (SOCIAL_ERRORS as ReadonlyArray<string>).includes(String(raw)) ? (raw as SocialError) : 'generic'
}
