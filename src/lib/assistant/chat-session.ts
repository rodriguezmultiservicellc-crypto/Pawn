/**
 * The chat a browser tab has open with the assistant, as it is kept in
 * sessionStorage. Pure.
 *
 * A chat left alone starts over by itself (Eddy, 2026-12-11: an earlier
 * question was still there after he had finished with it): when the panel is
 * opened and nothing happened in the chat for CHAT_IDLE_MS, the old chat is
 * dropped. Within that time it stays, so "that did not work" still has the
 * question before it. The "New chat" button starts over at any time.
 */
export const CHAT_IDLE_MS = 5 * 60_000

export type SavedChat = { id: string; at: number }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** What to store for the open chat: its conversation and when it was last used. */
export function saveChat(id: string, at: number): string {
  return JSON.stringify({ id, at })
}

/** A stored value as a chat, or null (nothing, junk, or the older bare id). */
export function parseSavedChat(raw: string | null | undefined): SavedChat | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as { id?: unknown; at?: unknown }
    if (typeof v?.id !== 'string' || !UUID.test(v.id)) return null
    if (typeof v.at !== 'number' || !Number.isFinite(v.at)) return null
    return { id: v.id, at: v.at }
  } catch {
    return null
  }
}

/** True when the chat was last used too long ago to carry on with. */
export function chatIsStale(lastUsedAt: number | null, now: number): boolean {
  if (lastUsedAt == null) return false
  return now - lastUsedAt > CHAT_IDLE_MS
}
