/**
 * Shared by the list searches that look for a ticket / sale number OR the
 * customer: /pawn, /repair, /pos/sales and the header search. The customer
 * is in another table, so each runs two queries and merges them here.
 * Pure, no I/O.
 */

/** `%word%` for an ilike on a ticket / sale number or title: commas and
 *  parentheses (PostgREST filter syntax) dropped, % _ \ escaped. */
export function containsPattern(q: string): string {
  return `%${q.replace(/[,()]/g, '').replace(/[%_\\]/g, (m) => '\\' + m)}%`
}

/** Two result lists as one, newest first, each row once (the first list's
 *  copy wins). */
export function mergeNewest<T extends { id: string; created_at: string }>(a: T[], b: T[]): T[] {
  const byId = new Map<string, T>()
  for (const r of [...a, ...b]) if (!byId.has(r.id)) byId.set(r.id, r)
  return [...byId.values()].sort((x, y) => (x.created_at < y.created_at ? 1 : -1))
}
