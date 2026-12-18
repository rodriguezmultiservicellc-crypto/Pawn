import 'server-only'

/**
 * The day-before appointment reminder (patches/0327; Eddy, 2026-12-19).
 * Hourly: `appointment_reminder_claim()` hands over each scheduled
 * appointment that starts TOMORROW in its store's day — at a store with the
 * Sales CRM and Settings → Sales CRM's reminders on — ONCE. Each goes through
 * `dispatchMessage` (rule 39: a text only with the customer's recorded yes,
 * else email; automatic), and its result is kept on the appointment
 * (`appointment_reminder_done`). A claimed appointment is never sent again,
 * whatever happened: a reminder is never sent twice.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { dispatchMessage } from '@/lib/comms/dispatch'
import { namesOf } from './server'
import { reminderWords } from './appointments'

export type ReminderRun = { claimed: number; sent: number; notSent: number; failures: number }

export async function runAppointmentReminders(): Promise<ReminderRun> {
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('appointment_reminder_claim', { p_limit: 200 })
  if (error) throw new Error(`appointment reminders: claim failed (${error.message})`)
  const rows = data ?? []
  const run: ReminderRun = { claimed: rows.length, sent: 0, notSent: 0, failures: 0 }
  if (rows.length === 0) return run
  const names = await namesOf([...new Set(rows.map((r) => r.o_assigned_to))])

  for (const r of rows) {
    let result = 'not_sent:failed'
    let sent = false
    let logId: string | null = null
    try {
      const staff = names.get(r.o_assigned_to)?.split(' ')[0] || ''
      const res = await dispatchMessage({
        tenantId: r.o_tenant_id,
        customerId: r.o_customer_id,
        kind: 'appointment_reminder',
        automatic: true,
        vars: { staff_name: staff },
        varsByLanguage: reminderWords(r.o_starts_at, r.o_timezone),
      })
      logId = res.messageLogId
      if (res.ok) {
        sent = true
        result = `sent:${res.channel}`
        run.sent += 1
      } else {
        result = `not_sent:${res.reason}`
        run.notSent += 1
      }
    } catch (e) {
      run.failures += 1
      console.error('[calendar] reminder', r.o_id, e instanceof Error ? e.message : e)
    }
    const done = await admin.rpc('appointment_reminder_done', { p_id: r.o_id, p_result: result, p_sent: sent, p_log: logId as string })
    if (done.error) {
      run.failures += 1
      console.error('[calendar] reminder result not saved', r.o_id, done.error.message)
    }
  }
  return run
}
