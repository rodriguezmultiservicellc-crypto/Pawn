import { isAppRoute } from './guides'

/**
 * The buttons under an answer. The assistant writes a link as
 *   [[goto:/pos/registers|Open Registers]]
 * on its own line; the chat shows it as a button. A link is shown only when
 * it opens a real page of the app (APP_ROUTES) — whatever the model wrote,
 * the person is never sent to a page that does not exist or off the site.
 * Pure — the browser imports it.
 */

export type AnswerLink = { path: string; label: string }

const TOKEN = /\[\[goto:([^\]|\n]+)\|([^\]\n]+)\]\]/g
/** A token still being typed at the end of a streaming answer. */
const OPEN_TAIL = /\[\[[^\]\n]*$/

export function splitAnswer(raw: string, routes: ReadonlyArray<string>): { text: string; links: AnswerLink[] } {
  const links: AnswerLink[] = []
  const text = raw
    .replace(TOKEN, (_m, path: string, label: string) => {
      const p = path.trim()
      const l = label.trim().slice(0, 80)
      if (l && isSafePath(p) && isAppRoute(p, routes) && !links.some((x) => x.path === p)) {
        links.push({ path: p, label: l })
      }
      return ''
    })
    .replace(OPEN_TAIL, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { text, links: links.slice(0, 4) }
}

/** A path on this site: one leading slash, no scheme, no "//", no backslash. */
function isSafePath(p: string): boolean {
  return /^\/[A-Za-z0-9\-._~/?=&%<>[\]]*$/.test(p) && !p.startsWith('//') && !/[<>]/.test(p)
}
