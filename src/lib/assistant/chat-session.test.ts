import { describe, expect, it } from 'vitest'
import { CHAT_IDLE_MS, chatIsStale, parseSavedChat, saveChat } from './chat-session'

const ID = '0b0f6c1e-3a52-4d0e-9c1b-7f1a2b3c4d5e'

describe('saved chat', () => {
  it('comes back as it was saved', () => {
    expect(parseSavedChat(saveChat(ID, 1_000))).toEqual({ id: ID, at: 1_000 })
  })

  it('nothing, junk and the older bare id are no chat', () => {
    expect(parseSavedChat(null)).toBeNull()
    expect(parseSavedChat('')).toBeNull()
    expect(parseSavedChat(ID)).toBeNull()
    expect(parseSavedChat('{"id":"x","at":1}')).toBeNull()
    expect(parseSavedChat(`{"id":"${ID}"}`)).toBeNull()
    expect(parseSavedChat(`{"id":"${ID}","at":"soon"}`)).toBeNull()
  })
})

describe('chatIsStale', () => {
  const now = 10_000_000

  it('a chat used a moment ago carries on', () => {
    expect(chatIsStale(now - 60_000, now)).toBe(false)
    expect(chatIsStale(now - CHAT_IDLE_MS, now)).toBe(false)
  })

  it('a chat left alone starts over', () => {
    expect(chatIsStale(now - CHAT_IDLE_MS - 1, now)).toBe(true)
  })

  it('no chat yet is never stale', () => {
    expect(chatIsStale(null, now)).toBe(false)
  })
})
