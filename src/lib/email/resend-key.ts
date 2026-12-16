import 'server-only'

/**
 * Is this a Resend API key Resend accepts? Checked before Settings →
 * Communications stores it in the Vault (Eddy, 2026-12-15: the key's NAME was
 * saved instead of the key, and every send failed with "Cannot convert
 * argument to a ByteString" — an em dash inside the Authorization header).
 *
 * The shape is the pure `resendKeyShape` (resend-key-shape.ts, tested). Then
 * ONE call to Resend: a key restricted to sending answers 401
 * `restricted_api_key` to GET /domains — that key is good; an unknown key
 * answers `validation_error` / 401 / 403 — refused. No answer = 'unreachable':
 * nothing is stored, the person tries again.
 */

export { resendKeyShape } from './resend-key-shape'
import { resendKeyShape } from './resend-key-shape'

export type ResendKeyCheck = 'ok' | 'bad_shape' | 'refused' | 'unreachable'

export async function checkResendKey(key: string): Promise<ResendKeyCheck> {
  if (!resendKeyShape(key)) return 'bad_shape'
  let res: Response
  try {
    res = await fetch('https://api.resend.com/domains', {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    })
  } catch {
    return 'unreachable'
  }
  if (res.ok) return 'ok'
  let name = ''
  try {
    name = String(((await res.json()) as { name?: unknown }).name ?? '')
  } catch {
    /* no body */
  }
  if (name === 'restricted_api_key') return 'ok'
  if (res.status >= 500) return 'unreachable'
  return 'refused'
}
