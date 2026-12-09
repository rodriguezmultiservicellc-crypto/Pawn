/**
 * Words typed to find a sale by what was sold (sale_search_by_items,
 * patches/0213-0214). The item data is English (rule 27), so a Spanish word
 * also searches its English words (Eddy, 2026-12-09: "add Spanish words to
 * the item search"). Each term goes to the database as its alternatives
 * joined by "|" — a line matches the term when it holds ANY of them.
 *
 * - Accents, gender and plural are forgiven: "Amarillas" = amarillo → yellow.
 * - A plural English word also tries its singular ("rings" → ring).
 * - "8 gramos" / "8 grams" / "8 g" become "8g" (a weight, compared as a
 *   number by the database); "14 kilates" / "14 quilates" / "14 k" / "14kt"
 *   become "14k".
 * Pure, no I/O.
 */

const ES_TO_EN: Record<string, string[]> = {
  // pieces
  anillo: ['ring'],
  sortija: ['ring'],
  argolla: ['band', 'hoop', 'ring'],
  cadena: ['chain'],
  pulsera: ['bracelet'],
  brazalete: ['bracelet', 'bangle'],
  esclava: ['bracelet', 'id'],
  arete: ['earring'],
  pendiente: ['earring'],
  dije: ['pendant', 'charm'],
  colgante: ['pendant'],
  medalla: ['medal', 'pendant'],
  collar: ['necklace'],
  gargantilla: ['necklace', 'choker'],
  reloj: ['watch'],
  moneda: ['coin'],
  lingote: ['bullion', 'bar'],
  piedra: ['stone'],
  cruz: ['cross'],
  corazon: ['heart'],
  // metals
  oro: ['gold'],
  plata: ['silver'],
  platino: ['platinum'],
  paladio: ['palladium'],
  acero: ['steel'],
  titanio: ['titanium'],
  tungsteno: ['tungsten'],
  // colors
  amarillo: ['yellow'],
  blanco: ['white'],
  rosa: ['rose', 'pink'],
  rosado: ['rose', 'pink'],
  negro: ['black'],
  azul: ['blue'],
  rojo: ['red'],
  verde: ['green'],
  morado: ['purple'],
  // stones
  diamante: ['diamond'],
  zafiro: ['sapphire'],
  rubi: ['ruby'],
  esmeralda: ['emerald'],
  perla: ['pearl'],
  amatista: ['amethyst'],
  topacio: ['topaz'],
  circonia: ['cz', 'c/z', 'zirconia'],
  zirconia: ['cz', 'c/z', 'zirconia'],
  circon: ['cz', 'c/z', 'zircon'],
  // who / style
  hombre: ['men', 'man'],
  caballero: ['men', 'man'],
  mujer: ['women', 'woman', 'lady'],
  dama: ['women', 'lady'],
  nino: ['kid', 'child', 'baby'],
  bebe: ['baby'],
  religioso: ['religious'],
  tenis: ['tennis'],
  cubano: ['cuban'],
  compromiso: ['engagement'],
  boda: ['wedding', 'band'],
  matrimonio: ['wedding', 'band'],
}

const GRAM_WORDS = new Set(['g', 'gr', 'grs', 'gram', 'grams', 'gramo', 'gramos'])
const KARAT_WORDS = new Set(['k', 'kt', 'kilate', 'kilates', 'quilate', 'quilates', 'karat', 'karats'])
const NUMBER = /^\d+(?:[.,]\d+)?$/

function plain(word: string): string {
  return word.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** The dictionary entry for a word, forgiving gender and plural. */
function spanishOf(word: string): string | null {
  const tries = [word]
  if (word.endsWith('es')) tries.push(word.slice(0, -2))
  if (word.endsWith('s')) tries.push(word.slice(0, -1))
  for (const w of [...tries]) if (w.endsWith('a')) tries.push(w.slice(0, -1) + 'o')
  return tries.find((w) => ES_TO_EN[w]) ?? null
}

/** One typed word → its alternatives, "|"-joined (the database's form). */
function alternatives(raw: string): string {
  const word = raw.toLowerCase()
  const bare = plain(word)
  const out = new Set<string>([word, bare])
  const es = spanishOf(bare)
  if (es) {
    out.add(es)
    for (const en of ES_TO_EN[es]) out.add(en)
  } else if (/^[a-z]{4,}s$/.test(bare) && !bare.endsWith('ss')) {
    out.add(bare.slice(0, -1)) // rings → ring
  }
  return [...out].join('|')
}

/** The terms for sale_search_by_items: at most 6, weights and karats joined. */
export function itemSearchTerms(q: string): string[] {
  const words = q.trim().split(/\s+/).filter(Boolean)
  const terms: string[] = []
  for (let i = 0; i < words.length && terms.length < 6; i++) {
    const w = words[i]
    const next = words[i + 1] ? plain(words[i + 1]) : ''
    if (NUMBER.test(w) && GRAM_WORDS.has(next)) {
      terms.push(`${w.replace(',', '.')}g`)
      i++
      continue
    }
    if (NUMBER.test(w) && KARAT_WORDS.has(next)) {
      terms.push(`${w}k`)
      i++
      continue
    }
    const glued = /^(\d+(?:[.,]\d+)?)(g|gr|grs|gramos?|grams?)$/i.exec(plain(w))
    if (glued) {
      terms.push(`${glued[1].replace(',', '.')}g`)
      continue
    }
    const karat = /^(\d+)(kt|kilates?|quilates?)$/i.exec(plain(w))
    if (karat) {
      terms.push(`${karat[1]}k`)
      continue
    }
    terms.push(alternatives(w))
  }
  return terms
}
