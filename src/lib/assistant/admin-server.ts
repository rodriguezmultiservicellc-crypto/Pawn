import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { NO_USAGE, addUsage, usageCostUsd, type AssistantConfig, type TokenUsage } from './config'
import { GUIDES } from './kb'
import { getAssistantConfig } from './server'

/**
 * Admin > Assistant (superadmin; CLAUDE.md rule 67). Service role: call
 * only AFTER requireSuperAdmin(). Platform data across stores — nothing here
 * is ever shown to a store.
 */

export type AdminStore = {
  id: string
  name: string
  is_active: boolean
  has_assistant: boolean
  answers30: number
  unanswered30: number
  up30: number
  down30: number
  /** US dollars, last 30 days; null when a model's price is not on file. */
  cost30: number | null
}

export type ReviewRow = {
  id: string
  store: string
  asked: string
  answered: string
  page_path: string | null
  guides_read: string[]
  tools_used: string[]
  unanswered: boolean
  missing_topic: string | null
  feedback: -1 | 1 | null
  created_at: string
}

export type KnowledgeRow = {
  id: string
  title: string
  body: string
  is_active: boolean
  sort_order: number
}

export type AdminAssistant = {
  config: AssistantConfig
  stores: AdminStore[]
  review: ReviewRow[]
  knowledge: KnowledgeRow[]
  guides: Array<{ slug: string; title: string; summary: string }>
  totals: { answers: number; unanswered: number; up: number; down: number; cost: number | null; usage: TokenUsage }
}

const DAY = 24 * 60 * 60 * 1000

export async function loadAdminAssistant(): Promise<AdminAssistant> {
  const admin = createAdminClient()
  const since = new Date(Date.now() - 30 * DAY).toISOString()

  const [config, tenants, usage, flagged, knowledge] = await Promise.all([
    getAssistantConfig(),
    admin
      .from('tenants')
      .select('id, name, dba, tenant_type, is_active, has_assistant')
      .is('deleted_at', null)
      .neq('tenant_type', 'chain_hq')
      .order('name'),
    admin.rpc('assistant_usage', { p_since: since }),
    admin
      .from('assistant_messages')
      .select('id, conversation_id, tenant_id, content, page_path, guides_read, tools_used, unanswered, missing_topic, feedback, created_at')
      .eq('role', 'assistant')
      .is('reviewed_at', null)
      .or('unanswered.eq.true,feedback.eq.-1')
      .order('created_at', { ascending: false })
      .limit(60),
    admin
      .from('assistant_kb_entries')
      .select('id, title, body, is_active, sort_order')
      .is('deleted_at', null)
      .order('sort_order')
      .order('created_at'),
  ])
  if (tenants.error) throw new Error(`assistant admin: ${tenants.error.message}`)
  if (usage.error) throw new Error(`assistant admin: ${usage.error.message}`)
  if (flagged.error) throw new Error(`assistant admin: ${flagged.error.message}`)
  if (knowledge.error) throw new Error(`assistant admin: ${knowledge.error.message}`)

  // Usage per store, summed over the models it ran on.
  type Sum = { answers: number; unanswered: number; up: number; down: number; cost: number | null; usage: TokenUsage }
  const empty = (): Sum => ({ answers: 0, unanswered: 0, up: 0, down: 0, cost: 0, usage: NO_USAGE })
  const add = (s: Sum, r: NonNullable<typeof usage.data>[number]) => {
    const u: TokenUsage = {
      input: Number(r.input_tokens),
      output: Number(r.output_tokens),
      cacheRead: Number(r.cache_read_tokens),
      cacheWrite: Number(r.cache_write_tokens),
    }
    const cost = usageCostUsd(r.model, u)
    s.answers += Number(r.answers)
    s.unanswered += Number(r.unanswered)
    s.up += Number(r.thumbs_up)
    s.down += Number(r.thumbs_down)
    s.usage = addUsage(s.usage, u)
    s.cost = s.cost === null || cost === null ? null : s.cost + cost
  }
  const byStore = new Map<string, Sum>()
  const totals = empty()
  for (const r of usage.data ?? []) {
    const s = byStore.get(r.tenant_id) ?? empty()
    add(s, r)
    byStore.set(r.tenant_id, s)
    add(totals, r)
  }

  const storeName = new Map((tenants.data ?? []).map((t) => [t.id, t.dba || t.name]))
  const stores: AdminStore[] = (tenants.data ?? []).map((t) => {
    const s = byStore.get(t.id) ?? empty()
    return {
      id: t.id,
      name: t.dba || t.name,
      is_active: t.is_active,
      has_assistant: t.has_assistant,
      answers30: s.answers,
      unanswered30: s.unanswered,
      up30: s.up,
      down30: s.down,
      cost30: s.cost,
    }
  })

  // Each flagged answer with the question it answered (the latest question
  // of its conversation written before it).
  const rows = flagged.data ?? []
  const convoIds = [...new Set(rows.map((r) => r.conversation_id))]
  const questions = convoIds.length
    ? await admin
        .from('assistant_messages')
        .select('conversation_id, content, created_at')
        .eq('role', 'user')
        .in('conversation_id', convoIds)
        .order('created_at', { ascending: true })
        .limit(2000)
    : { data: [], error: null }
  if (questions.error) throw new Error(`assistant admin: ${questions.error.message}`)
  const review: ReviewRow[] = rows.map((r) => {
    let asked = ''
    for (const q of questions.data ?? []) {
      if (q.conversation_id === r.conversation_id && q.created_at <= r.created_at) asked = q.content
    }
    return {
      id: r.id,
      store: storeName.get(r.tenant_id) ?? '—',
      asked,
      answered: r.content,
      page_path: r.page_path,
      guides_read: r.guides_read,
      tools_used: r.tools_used,
      unanswered: r.unanswered,
      missing_topic: r.missing_topic,
      feedback: r.feedback as -1 | 1 | null,
      created_at: r.created_at,
    }
  })

  return {
    config,
    stores,
    review,
    knowledge: knowledge.data ?? [],
    guides: GUIDES.map((g) => ({ slug: g.slug, title: g.title, summary: g.summary })),
    totals,
  }
}
