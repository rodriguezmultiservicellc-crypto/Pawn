/**
 * What a Resend API key looks like: `re_` then letters, digits and `_` only
 * (plain ASCII — it goes into an HTTP header). Pure, tested. Not proof the
 * key works: `checkResendKey` asks Resend.
 */
export function resendKeyShape(key: string): boolean {
  return /^re_[A-Za-z0-9_]{8,200}$/.test(key)
}
