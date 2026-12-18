import 'server-only'

/**
 * Write a store's AI phone agent in RMS's Retell account (patches/0318), with
 * the server's RETELL_API_KEY. Endpoints read on docs.retellai.com 2026-12-18
 * (spec revision 2026-12-17):
 *   GET   /get-agent/{agent_id}                   → version, is_published, response_engine { type, llm_id, version }
 *   POST  /create-agent-version/{agent_id}        { base_version } → a new draft agent + LLM with the same version
 *   PATCH /update-retell-llm/{llm_id}?version=v   { general_prompt, begin_message, general_tools, default_dynamic_variables } (the list REPLACES the stored one)
 *   PATCH /update-agent/{agent_id}?version=v      { agent_name, webhook_url, post_call_analysis_data }
 *   POST  /publish-agent-version/{agent_id}       { version, version_title } (publishes the draft LLM with it)
 *   PATCH /update-phone-number/{number}           { inbound_agents: [{ agent_id, agent_version: 'latest_published', weight: 1 }], inbound_webhook_url }
 * Phase 2 (patches/0320): the transfer dials {{transfer_number}} — set per call
 * by Sol's inbound webhook (the transfer schedule), defaulting to the store's
 * default transfer — and the custom function repair_status asks Sol live.
 * A published version cannot be edited: a new draft is made from it first.
 * Every step says which one failed; nothing is retried blind.
 */

import { retellApiKey } from './calls-server'

const API = 'https://api.retellai.com'
const TIMEOUT_MS = 20_000

type Got = { ok: true; json: Record<string, unknown> } | { ok: false; error: string }

async function rq(key: string, method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<Got> {
  try {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      const msg = typeof json.message === 'string' ? json.message : typeof json.error_message === 'string' ? json.error_message : ''
      return { ok: false, error: `HTTP ${res.status}${msg ? `: ${msg.slice(0, 200)}` : ''}` }
    }
    return { ok: true, json }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'network error' }
  }
}

export type PushStep = 'key' | 'read_agent' | 'not_retell_llm' | 'new_version' | 'update_llm' | 'update_agent' | 'publish' | 'phone_number'
export type PushResult = { ok: true; version: number; numberLinked: boolean } | { ok: false; step: PushStep; error: string }

/** The post-call fields Sol reads (parseRetellEvent). */
export const POST_CALL_FIELDS = [
  { type: 'string', name: 'caller_name', description: 'The caller’s full name, as they said it. Empty if they did not give it.' },
  { type: 'string', name: 'message', description: 'A short message for the store: what the caller needs and anything the store must do (call back about…). Empty if the call was spam or had no message.' },
  { type: 'boolean', name: 'escalated', description: 'True when the caller was transferred to the store or asked to speak with a person right away.' },
] as const

/** The agent's live repair lookup (custom function). {{user_number}} is the caller's number, filled by Retell, never by the model. */
export function repairStatusTool(url: string) {
  return {
    type: 'custom',
    name: 'repair_status',
    description:
      'Look up whether a repair is ready. Use it when the caller asks about a repair and gives its repair ticket number or envelope number. Then tell the caller what the answer’s "say" field says, in the caller’s language, and nothing more about that repair.',
    url,
    method: 'POST',
    parameters: {
      type: 'object',
      properties: {
        number: { type: 'string', description: 'The repair ticket number or envelope number the caller gave, digits and letters only (e.g. 41025).' },
        caller: { type: 'string', const: '{{user_number}}' },
      },
      required: ['number'],
    },
    speak_during_execution: true,
    execution_message_description: 'Say briefly that you are checking (one short sentence).',
    speak_after_execution: true,
    timeout_ms: 10000,
  }
}

/** A layaway's balance, only while open (patches/0322). */
export function layawayStatusTool(url: string) {
  return {
    type: 'custom',
    name: 'layaway_status',
    description:
      'Look up a layaway’s balance. Use it when the caller asks about their layaway and gives its layaway number, or — when the number is not an open layaway — the full name (first and last) on the layaway. Then tell the caller what the answer’s "say" field says, in the caller’s language, and nothing more.',
    url,
    method: 'POST',
    parameters: {
      type: 'object',
      properties: {
        number: { type: 'string', description: 'The layaway number or envelope number the caller gave (e.g. L-000042 or 41200). Empty if they gave only a name.' },
        name: { type: 'string', description: 'The full name on the layaway (first and last name), only if the caller gave it. Empty otherwise.' },
      },
    },
    speak_during_execution: true,
    execution_message_description: 'Say briefly that you are checking (one short sentence).',
    speak_after_execution: true,
    timeout_ms: 10000,
  }
}

/** The caller's own open repairs and open layaways, by the phone the call comes from (patches/0322). */
export function callerLookupTool(url: string) {
  return {
    type: 'custom',
    name: 'my_open_items',
    description:
      'List the caller’s own open repairs and open layaways, found by the phone number they are calling from. Use it when the caller asks about "my repair" or "my layaway" without a number, or asks what they have at the store. Then tell them what the answer’s "say" field says, in their language. It never includes pawn tickets.',
    url,
    method: 'POST',
    parameters: { type: 'object', properties: { caller: { type: 'string', const: '{{user_number}}' } } },
    speak_during_execution: true,
    execution_message_description: 'Say briefly that you are looking it up (one short sentence).',
    speak_after_execution: true,
    timeout_ms: 10000,
  }
}

export async function pushStoreAgent(a: {
  agentId: string
  agentName: string
  prompt: string
  beginMessage: string
  /** The default transfer (E.164): transfer number, else the store's phone. Null with no schedule = no transfer tool. */
  transferTo: string | null
  /** The store has transfer rules by time (the inbound webhook picks the number). */
  hasSchedule: boolean
  webhookUrl: string
  /** Sol's inbound call webhook for this store (the transfer number per call). */
  inboundUrl: string
  /** Sol's repair_status function for this store; null = the store has no repairs (no tool). */
  repairStatusUrl: string | null
  /** Sol's layaway_status function (patches/0322); null = no retail (no tool). */
  layawayStatusUrl: string | null
  /** Sol's my_open_items function (the caller's own open repairs + layaways); null = neither module. */
  callerLookupUrl: string | null
  /** The store's AI number: pointed at this agent's latest published version. */
  number: string | null
}): Promise<PushResult> {
  const key = retellApiKey()
  if (!key) return { ok: false, step: 'key', error: 'RETELL_API_KEY is not set' }
  const id = encodeURIComponent(a.agentId)

  const got = await rq(key, 'GET', `/get-agent/${id}`)
  if (!got.ok) return { ok: false, step: 'read_agent', error: got.error }
  const engine = (got.json.response_engine ?? {}) as Record<string, unknown>
  const llmId = typeof engine.llm_id === 'string' ? engine.llm_id : null
  if (engine.type !== 'retell-llm' || !llmId) return { ok: false, step: 'not_retell_llm', error: `response engine is ${String(engine.type ?? 'unknown')}` }
  let version = typeof got.json.version === 'number' ? got.json.version : 0
  let llmVersion: number | null = typeof engine.version === 'number' ? engine.version : null

  if (got.json.is_published === true) {
    const made = await rq(key, 'POST', `/create-agent-version/${id}`, { base_version: version })
    if (!made.ok) return { ok: false, step: 'new_version', error: made.error }
    if (typeof made.json.version !== 'number') return { ok: false, step: 'new_version', error: 'no version in the answer' }
    version = made.json.version
    // The new draft LLM has the same version number (create-agent-version).
    llmVersion = version
  }

  const tools: unknown[] = [{ type: 'end_call', name: 'end_call', description: 'End the call: spam, or the caller has nothing else.' }]
  if (a.transferTo || a.hasSchedule) {
    tools.push({
      type: 'transfer_call',
      name: 'transfer_to_store',
      description: 'Transfer the caller to the store’s own line, after taking their name and callback number.',
      transfer_destination: { type: 'predefined', number: '{{transfer_number}}' },
      transfer_option: { type: 'cold_transfer' },
    })
  }
  if (a.repairStatusUrl) tools.push(repairStatusTool(a.repairStatusUrl))
  if (a.layawayStatusUrl) tools.push(layawayStatusTool(a.layawayStatusUrl))
  if (a.callerLookupUrl) tools.push(callerLookupTool(a.callerLookupUrl))
  const llm = await rq(key, 'PATCH', `/update-retell-llm/${encodeURIComponent(llmId)}${llmVersion != null ? `?version=${llmVersion}` : ''}`, {
    general_prompt: a.prompt,
    begin_message: a.beginMessage,
    general_tools: tools,
    // Used when Sol's inbound webhook did not answer: the call still transfers to the default.
    default_dynamic_variables: { transfer_number: a.transferTo ?? '' },
  })
  if (!llm.ok) return { ok: false, step: 'update_llm', error: llm.error }

  const agent = await rq(key, 'PATCH', `/update-agent/${id}?version=${version}`, {
    agent_name: a.agentName,
    webhook_url: a.webhookUrl,
    post_call_analysis_data: POST_CALL_FIELDS,
  })
  if (!agent.ok) return { ok: false, step: 'update_agent', error: agent.error }

  const pub = await rq(key, 'POST', `/publish-agent-version/${id}`, { version, version_title: 'Sol: store prompt' })
  if (!pub.ok) return { ok: false, step: 'publish', error: pub.error }

  let numberLinked = false
  if (a.number) {
    const num = await rq(key, 'PATCH', `/update-phone-number/${encodeURIComponent(a.number)}`, {
      inbound_agents: [{ agent_id: a.agentId, agent_version: 'latest_published', weight: 1 }],
      inbound_webhook_url: a.inboundUrl,
    })
    if (!num.ok) return { ok: false, step: 'phone_number', error: num.error }
    numberLinked = true
  }
  return { ok: true, version, numberLinked }
}
