import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { getPlatformSetting, setPlatformSetting } from '@/lib/platform/settings-server'
import { resolveAssistantConfig, type AssistantConfig, type TokenUsage } from './config'

/**
 * The assistant's stored side (patches/0235). All three tables have RLS on
 * and NO policy: every function here uses the service role and is called
 * only AFTER the caller's check — the 'help.assistant' permission at the
 * store, or requireSuperAdmin() for the admin lists. A person only ever
 * reaches their OWN conversations (every read filters user_id + tenant_id).
 */

export async function getAssistantConfig(): Promise<AssistantConfig> {
  const { value } = await getPlatformSetting('assistant')
  return resolveAssistantConfig(value)
}

export async function saveAssistantConfig(config: AssistantConfig, userId: string): Promise<boolean> {
  const { ok } = await setPlatformSetting('assistant', config, userId)
  return ok
}

/** The store's switch (tenants.has_assistant; Admin > Assistant). */
export async function assistantEnabled(tenantId: string): Promise<boolean> {
  const { data, error } = await createAdminClient().from('tenants').select('has_assistant').eq('id', tenantId).maybeSingle()
  if (error) {
    console.error('[assistant] switch read', error.message)
    return false
  }
  return data?.has_assistant === true
}

export type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  feedback: -1 | 1 | null
  created_at: string
}

/** A new conversation of this person at this store. */
export async function startConversation(tenantId: string, userId: string, lang: 'en' | 'es'): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from('assistant_conversations')
    .insert({ tenant_id: tenantId, user_id: userId, lang })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[assistant] start', error?.message)
    return null
  }
  return data.id
}

/** True when the conversation is this person's, at this store. */
export async function ownsConversation(conversationId: string, tenantId: string, userId: string): Promise<boolean> {
  const { data } = await createAdminClient()
    .from('assistant_conversations')
    .select('id')
    .eq('id', conversationId)
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
    .maybeSingle()
  return !!data
}

/** The person's own conversation, oldest message first (the chat reopened). */
export async function loadConversation(conversationId: string, tenantId: string, userId: string): Promise<ChatMessage[] | null> {
  if (!(await ownsConversation(conversationId, tenantId, userId))) return null
  const { data, error } = await createAdminClient()
    .from('assistant_messages')
    .select('id, role, content, feedback, created_at')
    .eq('conversation_id', conversationId)
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: true })
    .limit(200)
  if (error) {
    console.error('[assistant] load', error.message)
    return null
  }
  return (data ?? []) as ChatMessage[]
}

/** The last `turns` messages, oldest first: what the model is reminded of. */
export async function recentTurns(conversationId: string, tenantId: string, turns: number): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
  const { data } = await createAdminClient()
    .from('assistant_messages')
    .select('role, content, created_at')
    .eq('conversation_id', conversationId)
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .limit(turns)
  return ((data ?? []) as Array<{ role: 'user' | 'assistant'; content: string }>).reverse()
}

/**
 * Answers this store got in the last 24 hours (the daily cap). A failed
 * count reads as "at the cap": every answer costs money, so an unknown
 * count never lets one through.
 */
export async function answersInLastDay(tenantId: string): Promise<number> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const { count, error } = await createAdminClient()
    .from('assistant_messages')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('role', 'assistant')
    .gte('created_at', since)
  if (error) {
    console.error('[assistant] cap count', error.message)
    return Number.MAX_SAFE_INTEGER
  }
  return count ?? 0
}

export async function saveQuestion(args: { conversationId: string; tenantId: string; content: string; pagePath: string }): Promise<boolean> {
  const admin = createAdminClient()
  const { error } = await admin.from('assistant_messages').insert({
    conversation_id: args.conversationId,
    tenant_id: args.tenantId,
    role: 'user',
    content: args.content,
    page_path: args.pagePath,
  })
  if (error) {
    console.error('[assistant] save question', error.message)
    return false
  }
  await admin.from('assistant_conversations').update({ last_message_at: new Date().toISOString() }).eq('id', args.conversationId)
  return true
}

export async function saveAnswer(args: {
  conversationId: string
  tenantId: string
  content: string
  pagePath: string
  guidesRead: string[]
  toolsUsed: string[]
  unanswered: boolean
  missingTopic: string | null
  model: string
  usage: TokenUsage
}): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from('assistant_messages')
    .insert({
      conversation_id: args.conversationId,
      tenant_id: args.tenantId,
      role: 'assistant',
      content: args.content.slice(0, 12000),
      page_path: args.pagePath,
      guides_read: args.guidesRead,
      tools_used: args.toolsUsed,
      unanswered: args.unanswered,
      missing_topic: args.missingTopic?.slice(0, 500) ?? null,
      model: args.model,
      input_tokens: args.usage.input,
      output_tokens: args.usage.output,
      cache_read_tokens: args.usage.cacheRead,
      cache_write_tokens: args.usage.cacheWrite,
    })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[assistant] save answer', error?.message)
    return null
  }
  return data.id
}

/** Thumbs up / down on one of the person's own answers (null takes it back). */
export async function setFeedback(args: { messageId: string; tenantId: string; userId: string; feedback: -1 | 1 | null }): Promise<boolean> {
  const admin = createAdminClient()
  const { data: msg } = await admin
    .from('assistant_messages')
    .select('id, conversation_id, role')
    .eq('id', args.messageId)
    .eq('tenant_id', args.tenantId)
    .maybeSingle()
  if (!msg || msg.role !== 'assistant') return false
  if (!(await ownsConversation(msg.conversation_id, args.tenantId, args.userId))) return false
  const { error } = await admin
    .from('assistant_messages')
    .update({ feedback: args.feedback, feedback_at: args.feedback == null ? null : new Date().toISOString() })
    .eq('id', args.messageId)
  if (error) console.error('[assistant] feedback', error.message)
  return !error
}

/** The extra knowledge the superadmin switched on, in their order. */
export async function activeKnowledge(): Promise<Array<{ title: string; body: string }>> {
  const { data, error } = await createAdminClient()
    .from('assistant_kb_entries')
    .select('title, body')
    .is('deleted_at', null)
    .eq('is_active', true)
    .order('sort_order')
    .order('created_at')
  if (error) {
    console.error('[assistant] knowledge', error.message)
    return []
  }
  return data ?? []
}
