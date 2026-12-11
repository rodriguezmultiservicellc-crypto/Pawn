import 'server-only'

import { KB_JSON } from './kb.generated'
import { canReadGuide, guideForPage, parseGuide, type Guide, type GuideReader } from './guides'

/**
 * What the assistant knows: the user guides compiled into the app
 * (scripts/build-assistant-kb.mjs). Read here once per server instance.
 */

export const GUIDES: ReadonlyArray<Guide> = (JSON.parse(KB_JSON) as Array<{ slug: string; md: string }>).map((r) =>
  parseGuide(r.slug, r.md),
)

/** The guides this person may read (module on, owner-only, permission). */
export function guidesFor(who: GuideReader): Guide[] {
  return GUIDES.filter((g) => canReadGuide(g, who))
}

/** THE guide of the page the person is on, among those they may read. */
export function pageGuide(path: string, guides: ReadonlyArray<Guide>): Guide | null {
  return guideForPage(path, guides)
}
