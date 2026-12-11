'use server'

import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { loadConversation, setFeedback, type ChatMessage } from '@/lib/assistant/server'

/**
 * What the assistant's chat window needs besides asking (which is the
 * streaming route /api/ai/assistant): its own earlier messages, and the
 * thumbs up / down. Permission 'help.assistant' (rule 56); a person only
 * ever reaches their own conversations.
 */

async function gate(): Promise<{ tenantId: string; userId: string } | null> {
  const ctx = await getCtx()
  if (!ctx?.tenantId || ctx.quickIntakeOnly || !ctx.can('help.assistant')) return null
  return { tenantId: ctx.tenantId, userId: ctx.userId }
}

/** The person's own chat, to show again after a reload; null = not theirs / gone. */
export async function loadAssistantChatAction(conversationId: string): Promise<ChatMessage[] | null> {
  const who = await gate()
  if (!who || !z.uuid().safeParse(conversationId).success) return null
  return loadConversation(conversationId, who.tenantId, who.userId)
}

/** 1 = helped, -1 = did not, null = take it back. */
export async function assistantFeedbackAction(messageId: string, feedback: 1 | -1 | null): Promise<{ ok: boolean }> {
  const who = await gate()
  if (!who || !z.uuid().safeParse(messageId).success) return { ok: false }
  if (feedback !== 1 && feedback !== -1 && feedback !== null) return { ok: false }
  return { ok: await setFeedback({ messageId, tenantId: who.tenantId, userId: who.userId, feedback }) }
}
