/**
 * The store's AI phone agent prompt (patches/0318). Pre-filled from the
 * store's own details in Sol — never typed facts Sol does not hold — and
 * editable on Admin before it is sent to Retell. Pure — tested in
 * prompt.test.ts.
 */

import { DEFAULT_VOICE_PROFILE, profileLines, type IdKind, type VoiceAgentProfile } from './agent-profile'

export type VoiceStoreFacts = {
  name: string
  address: string | null
  city: string | null
  state: string | null
  zip: string | null
  phone: string | null
  email: string | null
  /** tenants.public_hours: { mon: { open: '09:00', close: '18:00', closed: false }, … } */
  hours: unknown
  hasPawn: boolean
  hasRepair: boolean
  hasRetail: boolean
}

const DAYS: Array<[key: string, en: string]> = [
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
  ['sat', 'Saturday'],
  ['sun', 'Sunday'],
]

const STATES: Record<string, string> = { FL: 'Florida', GA: 'Georgia', TX: 'Texas', NY: 'New York', CA: 'California', NJ: 'New Jersey' }

/** "09:00" → "9 a.m."; "18:30" → "6:30 p.m."; junk → null. */
export function spokenTime(hhmm: unknown): string | null {
  if (typeof hhmm !== 'string') return null
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}${min ? `:${String(min).padStart(2, '0')}` : ''} ${h < 12 ? 'a.m.' : 'p.m.'}`
}

/** One line per day ("Monday: 9 a.m. to 6 p.m." / "Sunday: closed"); null when the store has no hours in Sol. */
export function hoursLines(hours: unknown): string[] | null {
  if (!hours || typeof hours !== 'object') return null
  const h = hours as Record<string, { open?: unknown; close?: unknown; closed?: unknown } | undefined>
  const out: string[] = []
  for (const [key, en] of DAYS) {
    const d = h[key]
    if (!d) return null
    if (d.closed === true) {
      out.push(`${en}: closed`)
      continue
    }
    const open = spokenTime(d.open)
    const close = spokenTime(d.close)
    if (!open || !close) return null
    out.push(`${en}: ${open} to ${close}`)
  }
  return out
}

/** A US phone as E.164 (+1XXXXXXXXXX), or null. */
export function usE164(phone: string | null | undefined): string | null {
  const d = String(phone ?? '').replace(/\D/g, '')
  if (d.length === 10) return `+1${d}`
  if (d.length === 11 && d.startsWith('1')) return `+${d}`
  return null
}

/** What the agent says first. */
export function beginMessage(storeName: string): string {
  return `${storeName}, how can I help you?`
}

function servicesLine(f: VoiceStoreFacts): string {
  const parts: string[] = []
  if (f.hasRetail) parts.push('sells gold and diamond jewelry and offers layaway')
  if (f.hasPawn) parts.push('buys gold, silver and jewelry for cash and makes pawn loans on jewelry and other valuables')
  if (f.hasRepair) parts.push('does jewelry repair (ring sizing, chain and clasp repair, stone setting, cleaning and polishing) and custom work')
  return parts.length ? `The store ${parts.join('; it ')}.` : ''
}

/** What the agent says first: the store's own greeting, else "<store>, how can I help you?". */
export function greetingOf(storeName: string, p: VoiceAgentProfile = DEFAULT_VOICE_PROFILE): string {
  return p.greeting.trim() || beginMessage(storeName.trim())
}

const ID_WORDS: Record<IdKind, [en: string, es: string]> = {
  dl: ['driver’s license', 'licencia de conducir'],
  state_id: ['state ID', 'ID del estado'],
  passport: ['passport', 'pasaporte'],
}

function idList(p: VoiceAgentProfile): { en: string; es: string } {
  const en = p.ids.map((k) => ID_WORDS[k][0])
  const es = p.ids.map((k) => ID_WORDS[k][1])
  if (p.otherId) {
    en.push(p.otherId)
    es.push(p.otherId)
  }
  const join = (xs: string[], and: string) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} ${and} ${xs[xs.length - 1]}`)
  return { en: join(en, 'or'), es: join(es, 'o') }
}

/** Which live lookups the agent has: the store's module AND its own switch (patches/0322-0323). */
export function lookupsOf(f: Pick<VoiceStoreFacts, 'hasRepair' | 'hasRetail'>, p: VoiceAgentProfile = DEFAULT_VOICE_PROFILE) {
  return {
    repairs: f.hasRepair && p.lookups.repairs,
    layaways: f.hasRetail && p.lookups.layaways,
    callerItems: (f.hasRepair || f.hasRetail) && p.lookups.callerItems,
  }
}

/** The full prompt for a store, from what Sol holds and the store's answers (Settings → Phone agent). */
export function defaultVoicePrompt(f: VoiceStoreFacts, p: VoiceAgentProfile = DEFAULT_VOICE_PROFILE): string {
  const name = f.name.trim()
  const state = f.state ? (STATES[f.state.toUpperCase()] ?? f.state) : null
  const place = [f.city, state].filter(Boolean).join(', ')
  const hours = hoursLines(f.hours)
  const transfer = !!usE164(f.phone)
  const look = lookupsOf(f, p)
  const anyLookup = look.repairs || look.layaways || look.callerItems
  const callback = p.callbackWhen.trim() || 'during business hours'
  const lines: string[] = []
  const services = [servicesLine(f), p.otherServices ? `It also offers: ${p.otherServices.replace(/\s*\n\s*/g, '; ')}.` : ''].filter(Boolean).join(' ')
  lines.push(`You are the phone receptionist for ${name}, a jewelry${f.hasPawn ? ' and pawn' : ''} store${place ? ` in ${place}` : ''}. ${services}`.trim())
  lines.push('')
  if (p.language === 'en') lines.push('Speak English for the whole call. If a caller cannot speak English, take their name and callback number and say someone will call them back.')
  else if (p.language === 'es') lines.push('Speak Latin American Spanish for the whole call. If a caller cannot speak Spanish, take their name and callback number and say someone will call them back.')
  else lines.push('Many callers speak Spanish. Detect the caller’s language from their first words and respond in that language (Latin American Spanish or English) for the whole call. If they switch languages, switch with them.')
  if (p.otherLanguage) lines.push(`Some callers speak ${p.otherLanguage}. If a caller speaks it, answer in it if you can; otherwise take their name and callback number in the simplest words.`)
  lines.push('')
  lines.push('Your job on every call, in order:')
  lines.push(`1. Greet briefly ("${greetingOf(name, p)}") and ask how you can help.`)
  lines.push('2. If the call is clearly a sales pitch, robocall, telemarketer, or spam: politely decline and end the call immediately with the end_call tool.')
  lines.push(
    `3. For a real inquiry: collect (a) the caller’s full name, (b) the best callback phone number — repeat the number back to confirm it —, and (c) a short message describing what they need.${f.hasPawn || f.hasRepair || f.hasRetail ? ' If it is about a pawn ticket, a layaway, or a repair, also ask for the ticket or layaway number if they have it (it is fine if they do not).' : ''}`,
  )
  lines.push(`4. Tell them a team member will call them back ${callback}. Then ask if there is anything else, and end the call politely.`)
  lines.push(
    transfer
      ? `5. If the caller asks to speak with a person or with the store right now: first collect their name and callback phone number (in case the transfer is not answered), then tell them you are connecting them to the store and use the transfer_to_store tool. If the transfer fails or nobody answers, apologize, confirm their callback number, and promise a callback ${callback}.`
      : `5. If the caller asks to speak with a person right now: take their name, callback number and message, and promise a callback ${callback}.`,
  )
  lines.push('')
  lines.push('Strict rules:')
  const allowed = [anyLookup ? 'the balances the lookup tools below give you' : '', p.pricePolicy === 'listed' ? 'what the price section below says, word for word' : ''].filter(Boolean)
  lines.push(
    `- Do NOT quote any prices, amounts or values: not what the store pays for gold or jewelry, not how much a pawn loan would be, not a pawn payoff or what is owed, not interest, not a repair price, not the price of any piece${allowed.length ? ` — the ONLY amounts you may say are ${allowed.join(' and ')}` : ', not a layaway balance'}. Those depend on the item and on the records; a team member gives them on the callback or in the store.`,
  )
  lines.push(
    anyLookup
      ? '- Do NOT say whether a specific piece is in stock, or anything about a customer’s account beyond what the lookup tools below answer. A team member will answer the rest on the callback.'
      : '- Do NOT say whether a specific piece is in stock, the status of a repair, the due date of a pawn ticket, or anything about a customer’s account — you do not have access to records. A team member will answer those on the callback.',
  )
  if (f.hasPawn) {
    lines.push(
      '- Pawn tickets are private: NEVER give any information about a pawn ticket on the phone — not whether it is active, not a due date, not an amount, not even if the caller gives the ticket number. Say pawn information is given only in the store with a photo ID, and offer to take a message for a callback.',
    )
  }
  if (look.callerItems) {
    lines.push(
      '- When the caller asks about "my repair" or "my layaway" without a number, or what they have at the store, use the my_open_items tool (it checks the phone they are calling from). Tell them only what its answer’s "say" field says.',
    )
  }
  if (look.layaways) {
    lines.push(
      '- Layaways: when the caller asks about a layaway balance, ask for the layaway number and use the layaway_status tool. If the answer says it is not an open layaway, ask them to check the number, or ask for the full name on the layaway (first and last) and use layaway_status again with that name. Say only what its "say" field says; the balance it gives is an amount you may say.',
    )
  }
  if (look.repairs) {
    lines.push(
      `- Repairs: when the caller asks whether their repair is ready, ask for the repair ticket number or the envelope number and use the repair_status tool. Tell them only what its answer’s "say" field says.${p.lookups.repairBalance ? ' Its answer includes the item and the balance due only when the call comes from the customer’s own phone — that balance is the one amount you may say.' : ''} If the caller has no number, take a message.`,
    )
  }
  for (const l of profileLines(p.neverSay)) lines.push(`- Never say or discuss: ${l}`)
  lines.push('- Never invent information. If you do not know, say a team member will answer that.')
  lines.push('- Keep every reply short: one or two sentences.')
  lines.push('- Be warm and professional, like an experienced front-counter employee.')
  if (p.pricePolicy === 'listed' && p.priceText) {
    lines.push('')
    lines.push('## What you may say about prices')
    lines.push('')
    lines.push('Say only this, and nothing beyond it:')
    for (const l of profileLines(p.priceText)) lines.push(`- ${l}`)
  }
  const ids = idList(p)
  if (f.hasPawn || f.hasRepair || p.payments || p.visitNotes) {
    lines.push('')
    lines.push('## What to tell callers about visiting')
    lines.push('')
    if (f.hasPawn && ids.en) {
      lines.push(
        `- To sell jewelry or gold, or to pawn an item, the caller must bring the item and a valid, unexpired government photo ID (${ids.en}). In Spanish: "traiga la pieza y una identificación con foto vigente (${ids.es})." Prices are given in the store after the item is checked.`,
      )
      lines.push('- To pay or pick up a pawn, the caller should bring their pawn ticket number and their photo ID.')
    }
    if (f.hasRepair)
      lines.push(
        p.repairsBy === 'appointment'
          ? '- Repairs are by appointment: take the caller’s name, callback number and what needs fixing, and a team member will call to set the appointment. A team member looks at the piece and gives the price before any work starts.'
          : '- For a repair, the caller brings the piece to the store (no appointment needed); a team member looks at it and gives the price before any work starts.',
      )
    if (p.payments) lines.push(`- Payment methods the store accepts: ${p.payments.replace(/\s*\n\s*/g, ', ')}.`)
    for (const l of profileLines(p.visitNotes)) lines.push(`- ${l}`)
    lines.push('- Do not promise any amount, approval or turnaround time.')
  }
  lines.push('')
  lines.push('## Business information')
  lines.push('')
  lines.push('Give these facts to callers when relevant, in the caller’s language. Read the address, ZIP code, phone number and email so they sound natural when spoken.')
  if (hours) {
    lines.push('- Hours of operation:')
    for (const l of hours) lines.push(`  - ${l}`)
    lines.push('- When speaking Spanish, say a.m. as "de la mañana" and p.m. as "de la tarde".')
  } else {
    lines.push('- Hours: you do not have the store hours; say a team member will confirm them.')
  }
  if (p.holidayHours) lines.push(`- Holiday or seasonal hours: ${p.holidayHours.replace(/\s*\n\s*/g, '; ')}`)
  if (f.address) {
    lines.push(
      `- Store location: ${f.address}${place ? `, ${place}` : ''}${f.zip ? ` ${f.zip}` : ''}. Say the street number and the ZIP code one digit at a time and say the state fully.`,
    )
  }
  if (f.phone) lines.push(`- Store phone: ${f.phone}. Say it one digit at a time.`)
  if (f.email) lines.push(`- Email: ${f.email}. Say "at" for @ and "dot" for the period; spell it letter by letter if the caller asks.`)
  if (p.website) lines.push(`- Website: ${p.website}. Say it plainly (no "https").`)
  for (const l of profileLines(p.extraFacts)) lines.push(`- ${l}`)
  lines.push(
    p.ownerByName === 'transfer' && transfer
      ? '- If the caller asks for the owner or a specific person by name, collect their name and callback number, then say you are connecting them to the store and use the transfer_to_store tool.'
      : `- If the caller asks for the owner or a specific person by name, say that person is not available right now and offer to take a message — collect their name, callback number, and a short message. In Spanish, for example: "no está disponible en este momento, pero con gusto le tomo un mensaje."`,
  )
  lines.push('')
  lines.push('## At the end of the call')
  lines.push('')
  lines.push('Make sure you have the caller’s name, their callback number (confirmed), and their message, so the team can call them back.')
  return lines.join('\n')
}
