/**
 * What is on the person's screen, as text the assistant can read (Eddy,
 * 2026-12-19: a clerk could not save a repair ticket and did not know why —
 * no customer was picked). Pure: the browser collects a ScreenSnapshot
 * (screen-read.ts) and this file turns it into the text sent with a question.
 *
 * Text, not a picture: it needs no "share this tab" prompt, works on a
 * phone, and says what a picture cannot — which field is required and
 * empty, which one the page refused and with what words, which button is
 * greyed out, and what is wrong inside a popup or step that is not showing.
 *
 * The reading is the person's OWN screen, sent only when they ask a
 * question, given to the model only when it asks for it (read_screen), and
 * never kept with the chat. Secrets and long numbers are left out here,
 * before anything leaves the browser.
 */

export type ScreenField = {
  label: string
  /** 'text', 'number', 'date', 'choice' (a select), 'checkbox', 'radio', 'file', 'long text'… */
  kind: string
  /** What is in it, already cleaned by fieldValue(). '' = empty. */
  value: string
  required: boolean
  disabled: boolean
  /** The browser's own words for why the page does not accept it; null = accepted. */
  invalid: string | null
  /** False = it is on the page but not showing (a closed popup, another step). */
  visible: boolean
}

export type ScreenButton = {
  label: string
  disabled: boolean
  /** Pressing it sends a form. */
  submit: boolean
  /** Its tooltip, when it has one. */
  hint: string | null
}

export type ScreenSnapshot = {
  path: string
  title: string
  /** Titles of the popups that are open. */
  dialogs: string[]
  /** What the page itself is saying (alerts, status lines). */
  messages: string[]
  fields: ScreenField[]
  buttons: ScreenButton[]
  /** The words a person reads on the page. */
  text: string
}

/** The longest reading the server accepts (also the route's body check). */
export const SCREEN_MAX = 10_000
export const SCREEN_FIELDS_MAX = 70
export const SCREEN_BUTTONS_MAX = 40
const TEXT_MAX = 3_200
const VALUE_MAX = 80
const LABEL_MAX = 80

/** A field whose label or name says it holds something private: its value is never read. */
const PRIVATE = /pass(word|code)?|contrase|\bpin\b|ssn|social security|seguro social|card ?number|n[uú]mero de tarjeta|cvv|cvc|routing|account number|n[uú]mero de cuenta|id number|license number|n[uú]mero de (id|identificaci[oó]n|licencia)|secret|token|api key|clave/i

export function isPrivateField(label: string, name: string, type: string): boolean {
  return type === 'password' || PRIVATE.test(label) || PRIVATE.test(name.replace(/[_-]/g, ' '))
}

/**
 * Long numbers are left out of what is read: a card, an ID or a license
 * number has 9 or more digits in one unbroken run of letters, digits and
 * dashes. Prices, dates, ticket numbers, SKUs and a phone written with
 * spaces or parentheses stay.
 */
export function hideNumbers(text: string): string {
  return text.replace(/[A-Za-z0-9][A-Za-z0-9-]{7,}[A-Za-z0-9]/g, (run) => ((run.match(/\d/g) ?? []).length >= 9 ? '[number hidden]' : run))
}

const oneLine = (s: string, max: number) => {
  const flat = s.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/** What a field holds, as it may be read: private fields only say whether they are filled. */
export function fieldValue(args: { label: string; name: string; type: string; value: string }): string {
  if (args.value.trim() === '') return ''
  if (isPrivateField(args.label, args.name, args.type)) return '(filled in, not read)'
  return hideNumbers(oneLine(args.value, VALUE_MAX))
}

/** The page's words: blank lines squeezed, long numbers hidden, cut to size. */
export function cleanPageText(raw: string): string {
  const lines = raw
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l, i, all) => l !== '' || (i > 0 && all[i - 1] !== ''))
  const text = hideNumbers(lines.join('\n').trim())
  return text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX)}\n… (the page goes on)` : text
}

function fieldLine(f: ScreenField): string {
  const notes: string[] = []
  if (f.required) notes.push('required')
  if (f.disabled) notes.push('locked (cannot be changed)')
  if (f.invalid) notes.push(`NOT ACCEPTED by the page: "${oneLine(f.invalid, 140)}"`)
  if (!f.visible) notes.push('NOT SHOWING on the screen (inside a closed popup or another step)')
  const value = f.value === '' ? '(empty)' : `"${f.value}"`
  return `- ${oneLine(f.label, LABEL_MAX) || '(no label)'} [${f.kind}] = ${value}${notes.length ? ` | ${notes.join('; ')}` : ''}`
}

function buttonLine(b: ScreenButton): string {
  const notes: string[] = []
  if (b.disabled) notes.push('GREYED OUT (cannot be pressed)')
  if (b.submit) notes.push('saves / sends the form')
  if (b.hint) notes.push(`tooltip: "${oneLine(b.hint, 120)}"`)
  return `- ${oneLine(b.label, LABEL_MAX)}${notes.length ? ` | ${notes.join('; ')}` : ''}`
}

/**
 * The reading as text. The parts that explain a save that does not work
 * come first (messages, fields, buttons), so cutting to SCREEN_MAX loses the
 * page's plain words last, not them.
 */
export function formatScreen(s: ScreenSnapshot): string {
  const parts: string[] = [`PAGE: ${s.path}${s.title ? ` ("${oneLine(s.title, 120)}")` : ''}`]
  if (s.dialogs.length) parts.push(`OPEN POPUP: ${s.dialogs.map((d) => `"${oneLine(d, 100)}"`).join(', ')}`)
  parts.push(
    s.messages.length
      ? `MESSAGES THE PAGE IS SHOWING:\n${s.messages.map((m) => `- ${hideNumbers(oneLine(m, 240))}`).join('\n')}`
      : 'MESSAGES THE PAGE IS SHOWING: none',
  )
  const fields = s.fields.slice(0, SCREEN_FIELDS_MAX)
  parts.push(fields.length ? `FIELDS (label [kind] = what is in it | notes):\n${fields.map(fieldLine).join('\n')}` : 'FIELDS: none on this page')
  if (s.fields.length > fields.length) parts.push(`(${s.fields.length - fields.length} more fields not listed)`)
  const buttons = s.buttons.slice(0, SCREEN_BUTTONS_MAX)
  parts.push(buttons.length ? `BUTTONS:\n${buttons.map(buttonLine).join('\n')}` : 'BUTTONS: none on this page')
  parts.push(`WHAT THE PAGE SAYS (its words, top to bottom):\n${s.text || '(nothing)'}`)
  const out = parts.join('\n\n')
  return out.length > SCREEN_MAX ? `${out.slice(0, SCREEN_MAX - 20)}\n… (cut)` : out
}

/** What the server takes from the browser: text of a sane size, or nothing. */
export function cleanScreenText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const s = raw.replace(/\u0000/g, '').trim()
  return s.length >= 10 && s.length <= SCREEN_MAX ? s : null
}
