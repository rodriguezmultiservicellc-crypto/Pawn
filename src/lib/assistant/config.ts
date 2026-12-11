/**
 * The assistant's platform settings (platform_settings 'assistant'; Admin >
 * Assistant, superadmin) and what an answer costs. Pure — the browser may
 * import it.
 */

export type AssistantModel = {
  id: string
  label: string
  /** US dollars per million tokens (Anthropic's list prices, 2026-11). */
  inputPerM: number
  outputPerM: number
  cacheReadPerM: number
}

/** The models the superadmin may pick. The first is the default. */
export const ASSISTANT_MODELS: ReadonlyArray<AssistantModel> = [
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', inputPerM: 2, outputPerM: 10, cacheReadPerM: 0.1 },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', inputPerM: 0.1, outputPerM: 0.5, cacheReadPerM: 0.01 },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', inputPerM: 4, outputPerM: 20, cacheReadPerM: 0.2 },
]

/** Writing to the prompt cache costs a quarter more than plain input. */
const CACHE_WRITE_FACTOR = 1.25

export type AssistantConfig = {
  model: string
  /** Answers one store may get in 24 hours. */
  dailyCap: number
  /** Earlier messages of the chat sent along with a new question. */
  memoryTurns: number
}

export const ASSISTANT_DEFAULTS: AssistantConfig = {
  model: ASSISTANT_MODELS[0].id,
  dailyCap: 200,
  memoryTurns: 10,
}

export const CAP_RANGE = { min: 1, max: 5000 } as const
export const MEMORY_RANGE = { min: 2, max: 30 } as const

const int = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback
}

/** The stored value as a full config; anything missing or broken = the default. */
export function resolveAssistantConfig(stored: unknown): AssistantConfig {
  const o = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {}
  return {
    model: ASSISTANT_MODELS.some((m) => m.id === o.model) ? (o.model as string) : ASSISTANT_DEFAULTS.model,
    dailyCap: int(o.dailyCap, CAP_RANGE.min, CAP_RANGE.max, ASSISTANT_DEFAULTS.dailyCap),
    memoryTurns: int(o.memoryTurns, MEMORY_RANGE.min, MEMORY_RANGE.max, ASSISTANT_DEFAULTS.memoryTurns),
  }
}

/** What may be saved: a listed model and whole numbers inside the ranges. */
export function cleanAssistantConfig(input: unknown): AssistantConfig | null {
  if (!input || typeof input !== 'object') return null
  const o = input as Record<string, unknown>
  if (!ASSISTANT_MODELS.some((m) => m.id === o.model)) return null
  const dailyCap = int(o.dailyCap, CAP_RANGE.min, CAP_RANGE.max, NaN)
  const memoryTurns = int(o.memoryTurns, MEMORY_RANGE.min, MEMORY_RANGE.max, NaN)
  if (Number.isNaN(dailyCap) || Number.isNaN(memoryTurns)) return null
  return { model: o.model as string, dailyCap, memoryTurns }
}

export type TokenUsage = {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export const NO_USAGE: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
  }
}

/** What those tokens cost in US dollars; null for a model not on the list. */
export function usageCostUsd(model: string | null, u: TokenUsage): number | null {
  const m = ASSISTANT_MODELS.find((x) => x.id === model)
  if (!m) return null
  return (
    (u.input * m.inputPerM +
      u.output * m.outputPerM +
      u.cacheRead * m.cacheReadPerM +
      u.cacheWrite * m.inputPerM * CACHE_WRITE_FACTOR) /
    1_000_000
  )
}
