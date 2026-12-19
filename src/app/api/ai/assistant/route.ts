import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import { isLanguage } from '@/lib/i18n/config'
import { productNameFor } from '@/lib/branding/product-name'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { listPublishedTutorials } from '@/lib/help/tutorials-server'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { isPermissionKey } from '@/lib/permissions/catalog'
import { NO_USAGE, addUsage, type TokenUsage } from '@/lib/assistant/config'
import { guidesFor, pageGuide } from '@/lib/assistant/kb'
import { labelMap, spanishLabels } from '@/lib/assistant/labels'
import { assistantSituationPrompt, assistantStablePrompt } from '@/lib/assistant/prompt'
import { LOOKUP_TOOLS, runTool, toolsFor, type ToolRun } from '@/lib/assistant/tools'
import { SCREEN_MAX, cleanScreenText } from '@/lib/assistant/screen'
import {
  activeKnowledge,
  answersInLastDay,
  getAssistantConfig,
  ownsConversation,
  recentTurns,
  saveAnswer,
  saveQuestion,
  startConversation,
} from '@/lib/assistant/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// A guide read plus a lookup or two, then the answer.
export const maxDuration = 90

/**
 * The help assistant's chat (CLAUDE.md rule 67; rule 5: Claude is called
 * here, on the server, never from the browser).
 *
 * One question in, one answer out, streamed as lines of JSON:
 *   {"t":"start","conversationId":"…"}   first line
 *   {"t":"status","v":"guides"|"lookup"|"screen"} reading / looking up / looking at the screen
 *   {"t":"ticket","id":"…","ref":12}      it sent a problem report for the person
 *   {"t":"text","v":"…"}                 a piece of the answer
 *   {"t":"done","id":"…"}                the answer is saved (id = for 👍 / 👎)
 *   {"t":"error","v":"busy"|"failed"}    nothing was saved as an answer
 *
 * Who may ask: staff holding 'help.assistant' at a store whose switch is on
 * (tenants.has_assistant), under the store's daily cap. What the answer may
 * use is decided on the server from the person's own modules and
 * permissions — nothing the browser sends widens it.
 */

const bodySchema = z.object({
  conversationId: z.uuid().nullable().optional(),
  message: z.string().trim().min(1).max(2000),
  pagePath: z.string().max(300).optional(),
  // What is on the person's screen, read by their browser for this question
  // (screen.ts). Given to the model only if it calls read_screen; never saved
  // with the chat.
  screen: z.string().max(SCREEN_MAX + 200).nullable().optional(),
})

const MAX_ROUNDS = 5
const OWNER_ROLES = new Set(['owner', 'chain_admin'])

/** English screen text → the app's Spanish text (built once per server). */
let spanishMap: Map<string, string> | null = null
const spanish = () => (spanishMap ??= labelMap(en, es))

/** Only a path on this site ever reaches the prompt. */
function cleanPath(raw: string | undefined): string {
  const p = (raw ?? '/').split(/[?#]/)[0].slice(0, 200)
  return /^\/[A-Za-z0-9\-._~/[\]()]*$/.test(p) && !p.startsWith('//') ? p : '/'
}

const refuse = (status: number, error: string) => Response.json({ error }, { status })

export async function POST(req: NextRequest) {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return refuse(503, 'not_configured')

  const ctx = await getCtx()
  if (!ctx?.tenantId || !ctx.tenantRole) return refuse(401, 'unauthorized')
  if (ctx.quickIntakeOnly || !ctx.can('help.assistant')) return refuse(403, 'forbidden')
  const tenantId = ctx.tenantId

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return refuse(400, 'bad_request')
  const { message } = parsed.data
  const pagePath = cleanPath(parsed.data.pagePath)

  // The person's own client: they are staff at this store (getCtx), so RLS
  // lets them read its row.
  const { data: tenant, error: tenantError } = await ctx.supabase
    .from('tenants')
    .select('name, dba, timezone, has_assistant, has_pawn, has_repair, has_retail, has_firearms, has_clienteling')
    .eq('id', tenantId)
    .maybeSingle()
  if (tenantError || !tenant) return refuse(500, 'failed')
  if (!tenant.has_assistant) return refuse(403, 'disabled')

  const config = await getAssistantConfig()
  if ((await answersInLastDay(tenantId)) >= config.dailyCap) return refuse(429, 'capped')

  const { data: profile } = await ctx.supabase.from('profiles').select('language').eq('id', ctx.userId).maybeSingle()
  const lang = isLanguage(profile?.language) ? profile.language : 'en'

  let conversationId = parsed.data.conversationId ?? null
  if (conversationId) {
    if (!(await ownsConversation(conversationId, tenantId, ctx.userId))) return refuse(404, 'not_found')
  } else {
    conversationId = await startConversation(tenantId, ctx.userId, lang)
    if (!conversationId) return refuse(500, 'failed')
  }
  const convoId = conversationId

  // ── What this person may read and look up ────────────────────────────────
  const modules = {
    pawn: tenant.has_pawn,
    repair: tenant.has_repair,
    retail: tenant.has_retail,
    firearms: tenant.has_firearms,
    clienteling: tenant.has_clienteling,
  }
  const readable = guidesFor({
    modules,
    isOwner: OWNER_ROLES.has(ctx.tenantRole),
    can: (k) => isPermissionKey(k) && ctx.can(k),
  })
  // In Spanish the guides name the buttons as the Spanish screens do.
  const guides = lang === 'es' ? readable.map((g) => ({ ...g, body: spanishLabels(g.body, spanish()) })) : readable
  const tools = toolsFor({ modules, can: ctx.can })
  const run: ToolRun = {
    supabase: ctx.supabase,
    tenantId,
    modules,
    can: ctx.can,
    guides,
    guidesRead: new Set(),
    gap: null,
    userId: ctx.userId,
    tenantRole: ctx.tenantRole,
    conversationId: convoId,
    pagePath,
    userAgent: req.headers.get('user-agent'),
    screen: cleanScreenText(parsed.data.screen),
    screenRead: false,
    ticket: null,
  }

  const [entries, videos, contact] = await Promise.all([activeKnowledge(), listPublishedTutorials(), getPlatformContact()])
  const onPage = pageGuide(pagePath, guides)
  if (onPage) run.guidesRead.add(onPage.slug)

  const system: Anthropic.Messages.TextBlockParam[] = [
    {
      type: 'text',
      // The same for everyone with the same guides: cached.
      text: assistantStablePrompt({
        guides,
        entries,
        videos: videos.map((v) => ({ title: (lang === 'es' && v.title_es) || v.title_en, topic: v.topic })),
        contact: { email: contact.email, phone: contact.phone },
      }),
      cache_control: { type: 'ephemeral' },
    },
    {
      type: 'text',
      text: assistantSituationPrompt({
        productName: productNameFor({ has_pawn: tenant.has_pawn, has_repair: tenant.has_repair, has_retail: tenant.has_retail }),
        storeName: tenant.dba || tenant.name,
        lang,
        role: ctx.tenantRole,
        pagePath,
        today: todayInTimezone(tenant.timezone),
        lookups: tools.map((t) => t.schema.name).filter((n) => LOOKUP_TOOLS.has(n)),
        canReport: tools.some((t) => t.schema.name === 'report_problem'),
        pageGuide: onPage ? { slug: onPage.slug, title: onPage.title, body: onPage.body } : null,
      }),
    },
  ]

  if (!(await saveQuestion({ conversationId: convoId, tenantId, content: message, pagePath }))) return refuse(500, 'failed')

  // Earlier messages of this chat, ending with the question just saved. The
  // API wants a user message first.
  const turns = await recentTurns(convoId, tenantId, config.memoryTurns)
  while (turns.length && turns[0].role !== 'user') turns.shift()
  const messages: Anthropic.Messages.MessageParam[] = turns.length
    ? turns.map((m) => ({ role: m.role, content: m.content }))
    : [{ role: 'user', content: message }]

  const anthropic = new Anthropic({ apiKey, maxRetries: 2 })
  const encoder = new TextEncoder()
  const toolSchemas = tools.map((t) => t.schema)

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
      let full = ''
      let usage: TokenUsage = NO_USAGE
      const toolsUsed = new Set<string>()
      let failed: 'busy' | 'failed' | null = null
      let ticketSent = false
      send({ t: 'start', conversationId: convoId })

      try {
        for (let round = 0; round < MAX_ROUNDS; round++) {
          const s = anthropic.messages.stream({
            model: config.model,
            max_tokens: 8000,
            // A quick answer for someone at the counter; the guides carry the detail.
            output_config: { effort: 'low' },
            system,
            tools: toolSchemas,
            messages,
          })
          let roundText = ''
          for await (const ev of s) {
            if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
              // A new round's words start on their own paragraph.
              const piece = !roundText && full && !full.endsWith('\n') ? `\n\n${ev.delta.text}` : ev.delta.text
              roundText += ev.delta.text
              full += piece
              send({ t: 'text', v: piece })
            }
          }
          const fm = await s.finalMessage()
          usage = addUsage(usage, {
            input: fm.usage.input_tokens ?? 0,
            output: fm.usage.output_tokens ?? 0,
            cacheRead: fm.usage.cache_read_input_tokens ?? 0,
            cacheWrite: fm.usage.cache_creation_input_tokens ?? 0,
          })
          if (fm.stop_reason !== 'tool_use') break

          const calls = fm.content.filter((b): b is Anthropic.Messages.ToolUseBlock => b.type === 'tool_use')
          send({ t: 'status', v: calls.some((c) => c.name === 'read_screen' || c.name === 'report_problem') ? 'screen' : calls.some((c) => LOOKUP_TOOLS.has(c.name)) ? 'lookup' : 'guides' })
          // The assistant's turn goes back exactly as it came (its thinking
          // blocks included), then every result in ONE user message.
          messages.push({ role: 'assistant', content: fm.content })
          const results = await Promise.all(
            calls.map(async (c): Promise<Anthropic.Messages.ToolResultBlockParam> => {
              toolsUsed.add(c.name)
              const r = await runTool(tools, c.name, c.input, run)
              return { type: 'tool_result', tool_use_id: c.id, content: r.content, ...(r.isError ? { is_error: true } : {}) }
            }),
          )
          messages.push({ role: 'user', content: results })
          // A report was sent for the person: the chat shows it as a card.
          if (run.ticket && !ticketSent) {
            ticketSent = true
            send({ t: 'ticket', id: run.ticket.id, ref: run.ticket.ref })
          }
        }
      } catch (e) {
        failed = e instanceof Anthropic.RateLimitError || (e instanceof Anthropic.APIError && e.status === 529) ? 'busy' : 'failed'
        console.error('[assistant] chat', e instanceof Error ? e.message : e)
      }

      try {
        if (failed || !full.trim()) {
          // Nothing to keep as an answer: the cap is not spent on it.
          send({ t: 'error', v: failed ?? 'failed' })
        } else {
          const id = await saveAnswer({
            conversationId: convoId,
            tenantId,
            content: full,
            pagePath,
            guidesRead: [...run.guidesRead],
            toolsUsed: [...toolsUsed],
            unanswered: run.gap !== null,
            missingTopic: run.gap?.missing ?? null,
            model: config.model,
            usage,
          })
          send({ t: 'done', id })
        }
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  })
}
