import { describe, expect, test } from 'vitest'
import { nextPickupMessage, PICKUP_REMINDER_MAX } from './pickup-reminders'

describe('nextPickupMessage — stop after 3 reminders', () => {
  test('the ready notice goes first', () => {
    expect(nextPickupMessage({ readyNoticeLogged: false, remindersSent: 0 })).toBe('repair_ready')
  })

  test('then up to 3 reminders', () => {
    expect(PICKUP_REMINDER_MAX).toBe(3)
    for (const n of [0, 1, 2]) {
      expect(nextPickupMessage({ readyNoticeLogged: true, remindersSent: n })).toBe('repair_pickup_reminder')
    }
  })

  test('nothing after the third', () => {
    expect(nextPickupMessage({ readyNoticeLogged: true, remindersSent: 3 })).toBeNull()
    expect(nextPickupMessage({ readyNoticeLogged: true, remindersSent: 12 })).toBeNull()
  })
})
