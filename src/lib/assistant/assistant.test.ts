import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import { answerBlocks } from './answer-blocks'
import {
  ASSISTANT_DEFAULTS,
  ASSISTANT_MODELS,
  addUsage,
  cleanAssistantConfig,
  resolveAssistantConfig,
  usageCostUsd,
} from './config'
import { parseGuide } from './guides'
import { labelMap, spanishLabels } from './labels'
import { splitAnswer } from './links'
import { assistantSituationPrompt, assistantStablePrompt } from './prompt'

const ROUTES = ['/pawn', '/pawn/[id]', '/pos/registers', '/help/videos']

describe('assistant settings', () => {
  it('reads anything stored as a full config', () => {
    expect(resolveAssistantConfig(null)).toEqual(ASSISTANT_DEFAULTS)
    expect(resolveAssistantConfig({ model: 'gpt-9', dailyCap: -1, memoryTurns: 'x' })).toEqual(ASSISTANT_DEFAULTS)
    expect(resolveAssistantConfig({ model: 'claude-haiku-5-5', dailyCap: 50, memoryTurns: 6 })).toEqual({
      model: 'claude-haiku-5-5',
      dailyCap: 50,
      memoryTurns: 6,
    })
  })

  it('saves only a listed model and whole numbers in range', () => {
    expect(cleanAssistantConfig({ model: 'claude-sonnet-5-5', dailyCap: 200, memoryTurns: 10 })).not.toBeNull()
    expect(cleanAssistantConfig({ model: 'other', dailyCap: 200, memoryTurns: 10 })).toBeNull()
    expect(cleanAssistantConfig({ model: 'claude-sonnet-5-5', dailyCap: 0, memoryTurns: 10 })).toBeNull()
    expect(cleanAssistantConfig({ model: 'claude-sonnet-5-5', dailyCap: 2.5, memoryTurns: 10 })).toBeNull()
    expect(cleanAssistantConfig({ model: 'claude-sonnet-5-5', dailyCap: 200, memoryTurns: 99 })).toBeNull()
  })

  it('prices an answer from its tokens', () => {
    const u = { input: 1_000_000, output: 100_000, cacheRead: 2_000_000, cacheWrite: 400_000 }
    // Sonnet 5.5: $2 in, $10 out, $0.10 cache read, cache write = input × 1.25.
    expect(usageCostUsd('claude-sonnet-5-5', u)).toBeCloseTo(2 + 1 + 0.2 + 1, 6)
    expect(usageCostUsd('unknown', u)).toBeNull()
    expect(addUsage(u, u).input).toBe(2_000_000)
    expect(ASSISTANT_MODELS[0].id).toBe(ASSISTANT_DEFAULTS.model)
  })
})

describe('links under an answer', () => {
  it('turns a link line into a button and takes it out of the text', () => {
    const r = splitAnswer('Close it on the register page.\n\n[[goto:/pos/registers|Open Registers]]', ROUTES)
    expect(r.text).toBe('Close it on the register page.')
    expect(r.links).toEqual([{ path: '/pos/registers', label: 'Open Registers' }])
  })

  it('keeps a record page, drops what is not a page of the app', () => {
    const id = '0b0e2f0e-6f6c-4a7e-9f50-0d7b1c2a3e4f'
    const r = splitAnswer(
      `[[goto:/pawn/${id}|Ticket]] [[goto:/nope|X]] [[goto:https://evil.example/|Y]] [[goto://evil.example|Z]] [[goto:/pawn/${id}|Again]]`,
      ROUTES,
    )
    expect(r.links).toEqual([{ path: `/pawn/${id}`, label: 'Ticket' }])
    expect(r.text).toBe('')
  })

  it('hides a link still being typed while the answer streams', () => {
    expect(splitAnswer('Done.\n[[goto:/pos/reg', ROUTES)).toEqual({ text: 'Done.', links: [] })
  })
})

describe('answer text', () => {
  it('splits paragraphs, steps and bullets', () => {
    expect(answerBlocks('Do this:\n1. Open the ticket.\n2. Press **Record payment**.\n\n- one\n- two\n\nDone.')).toEqual([
      { kind: 'p', lines: ['Do this:'] },
      { kind: 'ol', items: ['Open the ticket.', 'Press **Record payment**.'] },
      { kind: 'ul', items: ['one', 'two'] },
      { kind: 'p', lines: ['Done.'] },
    ])
  })

  it('keeps an indented line with its step and drops heading marks', () => {
    expect(answerBlocks('1. First\n   more of it\n## Title')).toEqual([
      { kind: 'ol', items: ['First more of it'] },
      { kind: 'p', lines: ['Title'] },
    ])
  })
})

describe('Spanish button names', () => {
  const map = labelMap(en, es)

  it('come from the app, not from a translation', () => {
    expect(map.get(en.nav.help)).toBe(es.nav.help)
    expect(map.get(en.assistant.report)).toBe(es.assistant.report)
  })

  it('replace the bold English label and keep it beside', () => {
    const body = `Open **${en.nav.help}**. **Is it free?** Yes. **Not A Real Label**`
    expect(spanishLabels(body, map)).toBe(
      `Open **${es.nav.help}** (${en.nav.help}). **Is it free?** Yes. **Not A Real Label**`,
    )
  })
})

describe('the instructions', () => {
  const guide = parseGuide('pos-registers', '<!-- summary: Opening and closing the drawer. -->\n<!-- keywords: caja -->\n# Registers\n\nBody')

  it('list the guides, the extra knowledge and the videos', () => {
    const p = assistantStablePrompt({
      guides: [guide],
      entries: [{ title: 'Holiday hours', body: 'Closed on the 25th.' }],
      videos: [{ title: 'Closing the drawer', topic: 'pos' }],
      contact: { email: 'help@example.test', phone: '' },
    })
    expect(p).toContain('- pos-registers — Registers: Opening and closing the drawer. [caja]')
    expect(p).toContain('### Holiday hours')
    expect(p).toContain('- Closing the drawer (pos)')
    expect(p).toContain('email help@example.test')
    expect(p).not.toContain('phone ')
  })

  it('put the person, the page and its guide after the cached part', () => {
    const s = assistantSituationPrompt({
      productName: 'Sol Jewelry Suite',
      storeName: 'Test Shop',
      lang: 'es',
      role: 'manager',
      pagePath: '/pos/registers',
      today: '2026-12-11',
      lookups: ['search_records'],
      canReport: true,
      pageGuide: { slug: guide.slug, title: guide.title, body: guide.body },
    })
    expect(s).toContain('You can send a problem report for them (report_problem): yes')
    expect(s).toContain('Spanish')
    expect(s).toContain('/pos/registers')
    expect(s).toContain('THE GUIDE FOR THE PAGE THEY ARE ON: Registers (pos-registers)')
  })
})

describe('the compiled guides', () => {
  it('are up to date with docs/user-guides and the app pages (run: npm run kb)', async () => {
    // The build script itself (plain .mjs), loaded by path: the same functions the build runs.
    const script = pathToFileURL(join(process.cwd(), 'scripts', 'build-assistant-kb.mjs')).href
    const { buildKb, buildRoutes } = (await import(/* @vite-ignore */ script)) as {
      buildKb: () => string
      buildRoutes: () => string
    }
    const dir = join(process.cwd(), 'src', 'lib', 'assistant')
    const norm = (s: string) => s.replace(/\r\n/g, '\n')
    expect(norm(readFileSync(join(dir, 'kb.generated.ts'), 'utf8'))).toBe(buildKb())
    expect(norm(readFileSync(join(dir, 'routes.generated.ts'), 'utf8'))).toBe(buildRoutes())
  })
})
