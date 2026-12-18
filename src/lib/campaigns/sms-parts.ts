/**
 * How many SMS parts (segments) a text takes — what the carriers and Twilio
 * bill per text, and what a campaign text is charged by (patches/0310).
 * Pure — the browser may import it.
 *
 * GSM-7: one part holds 160 characters; a longer text is split into parts of
 * 153 (7 go to the header that joins them). The extension characters
 * ( ^ { } \ [ ] ~ | € and form feed) take two places each and are never split
 * across parts. Any character outside GSM-7 (an emoji, á, í, ó, ú, ¿ is in, ñ
 * is in) turns the WHOLE text to UCS-2: 70 per part, 67 when split, a
 * character outside the basic plane (most emoji) taking two places, never
 * split. Twilio's "smart encoding" may swap a few characters for GSM ones;
 * Sol counts the text as written, so the count is never lower than Twilio's.
 */

const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'
const GSM_EXTENSION = '^{}\\[~]|€\f'

const BASIC = new Set(GSM_BASIC)
const EXTENSION = new Set(GSM_EXTENSION)

export type SmsEncoding = 'gsm7' | 'ucs2'

export type SmsParts = {
  encoding: SmsEncoding
  parts: number
  /** Places used (GSM-7 septets, or UCS-2 code units). */
  units: number
  /** Places left in the last part before another part starts. */
  leftInPart: number
}

/** Each character's places, or null when the text is not GSM-7. */
function gsmUnits(chars: string[]): number[] | null {
  const out: number[] = []
  for (const ch of chars) {
    if (BASIC.has(ch)) out.push(1)
    else if (EXTENSION.has(ch)) out.push(2)
    else return null
  }
  return out
}

/** Fill parts greedily: a character never splits across two parts. */
function split(units: number[], single: number, multi: number): { parts: number; leftInPart: number } {
  const total = units.reduce((a, b) => a + b, 0)
  if (total <= single) return { parts: 1, leftInPart: single - total }
  let parts = 1
  let used = 0
  for (const u of units) {
    if (used + u > multi) {
      parts++
      used = 0
    }
    used += u
  }
  return { parts, leftInPart: multi - used }
}

export function smsParts(text: string): SmsParts {
  const chars = Array.from(text) // by code point
  if (chars.length === 0) return { encoding: 'gsm7', parts: 0, units: 0, leftInPart: 160 }
  const gsm = gsmUnits(chars)
  if (gsm) {
    const s = split(gsm, 160, 153)
    return { encoding: 'gsm7', units: gsm.reduce((a, b) => a + b, 0), ...s }
  }
  const ucs = chars.map((ch) => ch.length) // 1, or 2 for a surrogate pair
  const s = split(ucs, 70, 67)
  return { encoding: 'ucs2', units: ucs.reduce((a, b) => a + b, 0), ...s }
}

/** The characters that made a text UCS-2 (shown so the person can swap them). */
export function nonGsmCharacters(text: string): string[] {
  const out: string[] = []
  for (const ch of Array.from(text)) {
    if (!BASIC.has(ch) && !EXTENSION.has(ch) && !out.includes(ch)) out.push(ch)
  }
  return out
}
