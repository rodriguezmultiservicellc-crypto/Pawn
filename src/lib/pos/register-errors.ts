import type { Dictionary } from '@/lib/i18n/en'

/**
 * The error code an action returns when the drawer that takes this money is
 * closed (patches/0189): `register_closed:<register name>`.
 */
export function registerClosedCode(registerName: string | null): string {
  return registerName ? `register_closed:${registerName}` : 'register_closed'
}

/** A register error code in the clerk's words; null when it is not one. */
export function registerErrorOrNull(code: string, t: Dictionary): string | null {
  const e = t.registers.errors
  if (code === 'register_closed') return e.registerClosedNoName
  if (code.startsWith('register_closed:')) return e.registerClosed.replace('{name}', code.slice('register_closed:'.length))
  switch (code) {
    case 'sessionAlreadyOpen':
      return e.alreadyOpen
    case 'session_not_open':
      return e.alreadyClosed
    case 'float_over_counted':
      return e.floatOverCounted
    case 'registers_session_open':
      return e.closeAllFirst
    default:
      return null
  }
}

/** A register action's error, always as words. */
export function registerErrorText(code: string, t: Dictionary): string {
  return registerErrorOrNull(code, t) ?? t.registers.errors.generic
}
