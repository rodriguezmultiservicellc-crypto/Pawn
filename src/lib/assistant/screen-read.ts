/**
 * Reads the page the person is on into a ScreenSnapshot (screen.ts turns it
 * into text). BROWSER ONLY. It reads the page's own content area, never the
 * assistant's panel, the header or the side menu, and it never throws: a
 * page it cannot read gives null and the question goes without it.
 */

import { SCREEN_BUTTONS_MAX, SCREEN_FIELDS_MAX, cleanPageText, fieldValue, formatScreen, type ScreenButton, type ScreenField, type ScreenSnapshot } from './screen'

/** The assistant's own panel carries this attribute; nothing inside it is read. */
export const ASSISTANT_PANEL_ATTR = 'data-assistant-panel'

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

const SKIP_INPUT = new Set(['hidden', 'submit', 'button', 'reset', 'image'])

function showing(el: Element): boolean {
  const h = el as HTMLElement
  if (typeof h.checkVisibility === 'function') return h.checkVisibility({ visibilityProperty: true })
  return h.offsetParent !== null
}

const inPanel = (el: Element) => el.closest(`[${ASSISTANT_PANEL_ATTR}]`) !== null
const words = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

/** The words next to a field that say what it is. */
function labelOf(el: Control): string {
  const fromLabel = words(el.labels?.[0])
  if (fromLabel) return fromLabel
  const aria = el.getAttribute('aria-label')?.trim()
  if (aria) return aria
  const by = el.getAttribute('aria-labelledby')
  if (by) {
    const t = by
      .split(/\s+/)
      .map((id) => words(document.getElementById(id)))
      .filter(Boolean)
      .join(' ')
    if (t) return t
  }
  if ('placeholder' in el && el.placeholder) return el.placeholder
  return el.name || el.id || ''
}

function kindOf(el: Control): string {
  if (el instanceof HTMLSelectElement) return 'choice'
  if (el instanceof HTMLTextAreaElement) return 'long text'
  return el.type || 'text'
}

function rawValue(el: Control): string {
  if (el instanceof HTMLSelectElement) return el.selectedOptions[0] && el.value !== '' ? words(el.selectedOptions[0]) : ''
  if (el instanceof HTMLInputElement) {
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked ? 'checked' : 'not checked'
    if (el.type === 'file') return el.files?.length ? `${el.files.length} file(s) picked` : ''
  }
  return el.value
}

function readFields(root: Element): ScreenField[] {
  const out: ScreenField[] = []
  for (const el of root.querySelectorAll<Control>('input, select, textarea')) {
    if (out.length >= SCREEN_FIELDS_MAX + 20) break
    if (inPanel(el)) continue
    if (el instanceof HTMLInputElement && SKIP_INPUT.has(el.type)) continue
    const visible = showing(el)
    const invalid = el.willValidate && !el.validity.valid ? el.validationMessage || 'not valid' : null
    const label = labelOf(el)
    const value = fieldValue({ label, name: el.name ?? '', type: el instanceof HTMLInputElement ? el.type : '', value: rawValue(el) })
    // A field that is not showing matters only when it stops the form: it is
    // required and empty, or the page refuses what is in it.
    if (!visible && !invalid) continue
    out.push({ label, kind: kindOf(el), value, required: el.required, disabled: el.disabled, invalid, visible })
  }
  // What stops a save first, then the rest in page order.
  return [...out.filter((f) => f.invalid), ...out.filter((f) => !f.invalid)]
}

function readButtons(root: Element): ScreenButton[] {
  const out: ScreenButton[] = []
  const seen = new Set<string>()
  for (const el of root.querySelectorAll<HTMLElement>('button, [role="button"], input[type="submit"]')) {
    if (out.length >= SCREEN_BUTTONS_MAX) break
    if (inPanel(el) || !showing(el)) continue
    const label = words(el) || el.getAttribute('aria-label')?.trim() || (el instanceof HTMLInputElement ? el.value : '') || el.title
    if (!label) continue
    const disabled = (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true'
    const key = `${label}|${disabled}`
    if (seen.has(key)) continue
    seen.add(key)
    const submit = el instanceof HTMLInputElement || ((el as HTMLButtonElement).type === 'submit' && (el as HTMLButtonElement).form !== null)
    out.push({ label, disabled, submit, hint: el.title && el.title !== label ? el.title : null })
  }
  // Greyed-out buttons are what a "it will not save" question is about.
  return [...out.filter((b) => b.disabled), ...out.filter((b) => !b.disabled)]
}

function readMessages(root: Element): string[] {
  const out: string[] = []
  for (const el of root.querySelectorAll('[role="alert"], [role="status"], [aria-live="polite"], [aria-live="assertive"]')) {
    if (out.length >= 12) break
    if (inPanel(el) || !showing(el)) continue
    const t = words(el)
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

/** The page as a snapshot; null when there is no page to read. */
export function readScreen(path: string): ScreenSnapshot | null {
  try {
    const root = document.querySelector('main') ?? document.body
    if (!root) return null
    const dialogs = [...document.querySelectorAll('dialog[open]')]
      .filter((d) => !inPanel(d))
      .map((d) => words(d.querySelector('h1, h2, h3, [id$="title"]')) || d.getAttribute('aria-label') || 'a popup')
    // innerText is what a person reads: hidden steps and closed popups are not in it.
    const text = cleanPageText((root as HTMLElement).innerText ?? '')
    return {
      path,
      title: words(root.querySelector('h1')) || document.title,
      dialogs,
      messages: readMessages(root),
      fields: readFields(root),
      buttons: readButtons(root),
      text,
    }
  } catch (err) {
    console.error('[assistant] screen', err)
    return null
  }
}

/** The text sent with a question (null = nothing could be read). */
export function screenText(path: string): string | null {
  const snap = readScreen(path)
  return snap ? formatScreen(snap) : null
}
