import 'server-only'

import OpenAI from 'openai'
import { createAdminClient } from '@/lib/supabase/admin'

const EMBED_MODEL = 'text-embedding-3-small'
const EMBED_DIMS = 1536
/** Inputs per OpenAI call (the API takes up to 2048; descriptions are short). */
const BATCH_SIZE = 500
/** A run keeps taking batches until this much time has passed. */
const RUN_BUDGET_MS = 45_000

export type EmbedRunResult = {
  scanned: number
  embedded: number
  failed: number
  errors: string[]
}

/**
 * Find market_data_points rows with item_embedding IS NULL, batch them
 * through OpenAI text-embedding-3-small, write the vectors back — batch after
 * batch until the backlog is empty or the run's time budget is spent.
 *
 * Called by /api/cron/embed-market-data on a 15-minute schedule. Idempotent:
 * if the cron crashes mid-batch, the unembedded rows are picked up next run.
 *
 * Service-role admin client is required because market_data_points has no
 * INSERT/UPDATE policies for authenticated users — only the service-role
 * key can write the embedding back (market_data_set_embeddings, 0134).
 */
export async function embedPendingMarketData(): Promise<EmbedRunResult> {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    return {
      scanned: 0,
      embedded: 0,
      failed: 0,
      errors: ['OPENAI_API_KEY not set — embed run skipped'],
    }
  }
  const admin = createAdminClient()
  const openai = new OpenAI({ apiKey })
  const started = Date.now()
  const total: EmbedRunResult = { scanned: 0, embedded: 0, failed: 0, errors: [] }
  while (Date.now() - started < RUN_BUDGET_MS) {
    const r = await embedOneBatch(admin, openai)
    total.scanned += r.scanned
    total.embedded += r.embedded
    total.failed += r.failed
    total.errors.push(...r.errors)
    // Done, or a batch that made no progress (stop instead of looping on it).
    if (r.scanned < BATCH_SIZE || r.embedded === 0) break
  }
  total.errors = total.errors.slice(0, 10)
  return total
}

async function embedOneBatch(
  admin: ReturnType<typeof createAdminClient>,
  openai: OpenAI,
): Promise<EmbedRunResult> {
  // Oldest first, so the backlog drains FIFO.
  const { data: rows, error: selectErr } = await admin
    .from('market_data_points')
    .select('id, item_description')
    .is('item_embedding', null)
    .order('created_at', { ascending: true })
    .limit(BATCH_SIZE)

  if (selectErr) {
    return {
      scanned: 0,
      embedded: 0,
      failed: 0,
      errors: [`select failed: ${selectErr.message}`],
    }
  }
  if (!rows || rows.length === 0) {
    return { scanned: 0, embedded: 0, failed: 0, errors: [] }
  }

  // OpenAI accepts an array of inputs in one call — much cheaper than
  // calling once per row.
  let response
  try {
    response = await openai.embeddings.create({
      model: EMBED_MODEL,
      input: rows.map((r) => r.item_description.slice(0, 2000)),
      dimensions: EMBED_DIMS,
    })
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e)
    return {
      scanned: rows.length,
      embedded: 0,
      failed: rows.length,
      errors: [`openai embeddings.create failed: ${msg.slice(0, 300)}`],
    }
  }

  if (response.data.length !== rows.length) {
    return {
      scanned: rows.length,
      embedded: 0,
      failed: rows.length,
      errors: [
        `length mismatch: requested ${rows.length}, got ${response.data.length}`,
      ],
    }
  }

  // Every vector as a pgvector text literal, written back in ONE call
  // (market_data_set_embeddings, patches/0134).
  const ids: string[] = []
  const vectors: string[] = []
  const errors: string[] = []
  let failed = 0
  rows.forEach((row, i) => {
    const embedding = response.data[i].embedding
    if (!Array.isArray(embedding) || embedding.length !== EMBED_DIMS) {
      failed += 1
      errors.push(`row ${row.id}: bad embedding shape`)
      return
    }
    ids.push(row.id)
    vectors.push(`[${embedding.join(',')}]`)
  })
  if (ids.length === 0) return { scanned: rows.length, embedded: 0, failed, errors }

  const { data: written, error: writeErr } = await admin.rpc('market_data_set_embeddings', {
    p_ids: ids,
    p_vectors: vectors,
  })
  if (writeErr) {
    return {
      scanned: rows.length,
      embedded: 0,
      failed: rows.length,
      errors: [...errors, `write failed: ${writeErr.message.slice(0, 200)}`],
    }
  }
  return { scanned: rows.length, embedded: Number(written ?? 0), failed, errors }
}

/**
 * Embed a single query string for ad-hoc lookup. Returns the raw vector
 * as a pgvector-compatible string literal ("[0.1,0.2,...]"). Used by the
 * admin search action.
 */
export async function embedQueryString(query: string): Promise<string | null> {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) return null
  const trimmed = query.trim().slice(0, 2000)
  if (trimmed.length === 0) return null

  const openai = new OpenAI({ apiKey })
  let response
  try {
    response = await openai.embeddings.create({
      model: EMBED_MODEL,
      input: trimmed,
      dimensions: EMBED_DIMS,
    })
  } catch {
    return null
  }
  const vec = response.data[0]?.embedding
  if (!Array.isArray(vec) || vec.length !== EMBED_DIMS) return null
  return `[${vec.join(',')}]`
}
