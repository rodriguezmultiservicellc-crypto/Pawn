/**
 * What a Resend API key looks like: `re_` then letters, digits and `_` only
 * (plain ASCII — it goes into an HTTP header). Pure, tested. Not proof the
 * key works: `checkResendKey` asks Resend.
 */
export function resendKeyShape(key: string): boolean {
  return /^re_[A-Za-z0-9_]{8,200}$/.test(key)
}

/**
 * What Resend's answer to GET /domains says about the key (`checkResendKey`).
 * A key restricted to sending answers 401 `restricted_api_key`: good. 429
 * (too many requests) and 5xx say nothing about the key: 'unreachable', the
 * person tries again. Anything else is a refusal.
 */
export function resendKeyAnswer(status: number, errorName: string): 'ok' | 'refused' | 'unreachable' {
  if (status >= 200 && status < 300) return 'ok'
  if (errorName === 'restricted_api_key') return 'ok'
  if (status === 429 || status >= 500) return 'unreachable'
  return 'refused'
}
