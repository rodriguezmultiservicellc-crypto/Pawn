import { boldLabels } from './guides'

/**
 * The guides are written in English and quote the app's ENGLISH button
 * names in bold. A person using the app in Spanish sees the Spanish names,
 * so before a guide goes to the assistant for a Spanish answer every bold
 * label is swapped for the app's own Spanish text — looked up in the two
 * dictionaries, never translated by the model (a made-up translation would
 * name a button that is not on the screen). Pure.
 */

type Dict = { [k: string]: unknown }

const stripTail = (s: string) => s.trim().replace(/[…:]$|\.\.\.$/, '').trim()

/** English screen text → the Spanish text at the same place(s) of the dictionary. */
export function labelMap(en: Dict, es: Dict): Map<string, string> {
  const votes = new Map<string, Map<string, number>>()
  const walk = (a: unknown, b: unknown) => {
    if (typeof a === 'string') {
      if (typeof b !== 'string') return
      const key = stripTail(a)
      const val = stripTail(b)
      if (!key || !val) return
      const m = votes.get(key) ?? new Map<string, number>()
      m.set(val, (m.get(val) ?? 0) + 1)
      votes.set(key, m)
    } else if (Array.isArray(a)) {
      if (Array.isArray(b)) a.forEach((x, i) => walk(x, b[i]))
    } else if (a && typeof a === 'object' && b && typeof b === 'object') {
      for (const k of Object.keys(a)) walk((a as Dict)[k], (b as Dict)[k])
    }
  }
  walk(en, es)
  const out = new Map<string, string>()
  for (const [key, m] of votes) {
    // The same English word can be translated in more than one way; take the
    // one the app uses most.
    let best = ''
    let n = 0
    for (const [val, count] of m) {
      if (count > n) {
        best = val
        n = count
      }
    }
    out.set(key, best)
  }
  return out
}

/**
 * A guide's body with every bold label in Spanish, the English kept beside
 * it when they differ ("**Registrar pago** (Record payment)") so the model
 * can match either. A label with no Spanish text on file stays as written.
 */
export function spanishLabels(body: string, map: ReadonlyMap<string, string>): string {
  const seen = new Set(boldLabels(body))
  let out = body
  for (const label of seen) {
    if (label.endsWith('?')) continue
    const es = map.get(stripTail(label))
    if (!es || es === stripTail(label)) continue
    out = out.split(`**${label}**`).join(`**${es}** (${label})`)
  }
  return out
}
