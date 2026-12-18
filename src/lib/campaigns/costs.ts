/**
 * The text campaign COST CHECK (patches/0314; Eddy, 2026-12-18: Luna Azul's
 * first campaign cost him money because the price was a guess). After a text
 * goes out, Sol asks Twilio what it really counted and charged, so Admin >
 * Text credit shows each campaign's real cost next to what the store paid.
 *
 * Two parts make Twilio's cost of a text:
 * - the message's own `price` (Twilio's base rate × its `num_segments`),
 *   read per text from the Message resource;
 * - CARRIER FEES, which are NOT in that price: Twilio bills them as their own
 *   usage line (category `sms-messages-carrierfees`), per account and day. A
 *   campaign's share of a day = that day's carrier fees × the campaign's share
 *   of the day's outbound SMS (`sms-outbound`): by parts when Twilio counts
 *   that category in segments, by texts when it counts messages. Any other
 *   unit → the share is unknown, never guessed.
 *
 * Money here is in UNITS of $0.0001 (whole numbers): Twilio's prices have four
 * or five decimals, cents would lose them. Pure — tested in costs.test.ts.
 */

/** $0.0001 units per dollar. */
export const UNITS_PER_DOLLAR = 10_000

/** A text's answer may wait this long for Twilio's final price; then it is recorded without one. */
export const PRICE_WAIT_HOURS = 48
/** Texts are read back once they are this old (Twilio sets the price after delivery). */
export const READ_AFTER_MINUTES = 10
/** A day's usage is read again until it is this many days past (Twilio's usage can lag). */
export const DAY_RECHECK_DAYS = 3

/** "0.0083", "-0.00830", 0.0083 → 83 units (the sign dropped: a cost). null when not a number. */
export function toUnits(v: string | number | null | undefined): number | null {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return null
  const a = Math.abs(n)
  return Math.round(a * UNITS_PER_DOLLAR + 1e-9)
}

/** 83 units → "0.0083" (what the database's numeric(18,4) takes). */
export function unitsToDecimal(units: number): string {
  const neg = units < 0
  const a = Math.abs(Math.round(units))
  const s = `${Math.floor(a / UNITS_PER_DOLLAR)}.${String(a % UNITS_PER_DOLLAR).padStart(4, '0')}`
  return neg ? `-${s}` : s
}

/** Units → "$1.23" (two decimals) for a total, or "$0.0083" (four) for a rate. */
export function unitsText(units: number, decimals: 2 | 4 = 2): string {
  const n = units / UNITS_PER_DOLLAR
  const s = Math.abs(n).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: decimals, maximumFractionDigits: decimals })
  return n < 0 ? `-${s}` : s
}

// ── One text: Twilio's Message resource ───────────────────────────────

export type TwilioMessageCost = {
  /** num_segments; null when Twilio did not say. */
  parts: number | null
  /** The price as a positive cost in units; null while Twilio has not set it. */
  priceUnits: number | null
  status: string | null
}

/** Read Twilio's Message JSON (num_segments and price come as strings). */
export function parseTwilioMessage(json: Record<string, unknown> | null): TwilioMessageCost {
  if (!json) return { parts: null, priceUnits: null, status: null }
  const seg = Number(json.num_segments)
  const parts = Number.isInteger(seg) && seg >= 1 && seg <= 20 ? seg : null
  const price = typeof json.price === 'string' || typeof json.price === 'number' ? toUnits(json.price) : null
  const unit = typeof json.price_unit === 'string' ? json.price_unit.toUpperCase() : null
  const status = typeof json.status === 'string' ? json.status.slice(0, 30) : null
  // A price in another currency is not added to dollars.
  return { parts, priceUnits: unit && unit !== 'USD' ? null : price, status }
}

/**
 * Record a text's answer now, or wait for Twilio's price? A text with its
 * price is recorded; one without waits up to PRICE_WAIT_HOURS after it was
 * sent, then is recorded without a price (a failed text may never get one).
 */
export function readyToRecord(cost: TwilioMessageCost, sentAt: string, now: Date): boolean {
  if (cost.priceUnits != null) return true
  const ageH = (now.getTime() - new Date(sentAt).getTime()) / 3_600_000
  return ageH >= PRICE_WAIT_HOURS
}

// ── One day: Twilio's Usage Records ───────────────────────────────────

export type UsageLine = { count: number | null; countUnit: string | null; priceUnits: number | null }

/**
 * The first record of a Usage Records answer (one category, one day). A day
 * with no usage = zeros. Twilio gives `count` in MESSAGES and `usage` in
 * SEGMENTS for SMS (read live 2026-12-18: count_unit 'messages', usage_unit
 * 'segments'): the segments are taken when Twilio names them, else the count.
 */
export function parseUsage(json: Record<string, unknown> | null): UsageLine | null {
  if (!json) return null
  const list = json.usage_records
  if (!Array.isArray(list)) return null
  if (list.length === 0) return { count: 0, countUnit: null, priceUnits: 0 }
  const r = (list[0] ?? {}) as Record<string, unknown>
  const unit = typeof r.price_unit === 'string' ? r.price_unit.toUpperCase() : 'USD'
  const usageUnit = typeof r.usage_unit === 'string' ? r.usage_unit.toLowerCase() : ''
  const bySegments = usageUnit.startsWith('segment')
  const raw = Number(bySegments ? r.usage : r.count)
  const label = bySegments ? usageUnit : typeof r.count_unit === 'string' ? r.count_unit.toLowerCase() : null
  return {
    count: Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : null,
    countUnit: label ? label.slice(0, 30) : null,
    priceUnits: unit === 'USD' ? toUnits(r.price as string | number | null) : null,
  }
}

/** The UTC day a text went out on ("2026-12-18"); Twilio's usage days are UTC. */
export function utcDay(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10)
}

/**
 * Should a day's usage be read (again)? Only a day that is over, not more than
 * 31 days back, never read, or last read within DAY_RECHECK_DAYS of the day.
 */
export function dayDue(day: string, checkedAt: string | null, now: Date): boolean {
  const today = now.toISOString().slice(0, 10)
  if (day >= today) return false
  const dayMs = Date.parse(`${day}T00:00:00Z`)
  if (now.getTime() - dayMs > 31 * 86_400_000) return false
  if (!checkedAt) return true
  return Date.parse(checkedAt) - dayMs < (DAY_RECHECK_DAYS + 1) * 86_400_000
}

// ── One campaign: what it cost, what it was paid ──────────────────────

/** One campaign's texts of one UTC day, added up by text_campaign_cost_rows() (patches/0314). */
export type CampaignDayRow = {
  day: string
  /** Texts that went out (sent, or no answer read). */
  texts: number
  /** Of those, read back from Twilio. */
  checked: number
  /** What the store paid for all of them / for the checked ones, units. */
  chargedUnits: number
  chargedCheckedUnits: number
  /** Twilio's message prices of the checked texts, units. */
  twilioUnits: number
  /** Parts of the checked texts: Twilio's count, Sol's where Twilio gave none. */
  checkedParts: number
  /** Checked texts Twilio counted more / fewer parts than Sol charged. */
  undercounted: number
  overcounted: number
}

export type CostDay = {
  outboundCount: number | null
  outboundUnit: string | null
  carrierFeesUnits: number | null
}

/** A campaign's texts and parts on one day. */
export type DayCampaignVolume = { texts: number; parts: number }

export type CampaignCost = {
  texts: number
  checked: number
  waiting: number
  chargedUnits: number
  /** Twilio's message prices of the checked texts. */
  twilioUnits: number
  /** Carrier fees' share; null when a day's share could not be worked out. */
  carrierUnits: number | null
  /** twilio + carrier; null when the carrier share is unknown. */
  costUnits: number | null
  /** charged − cost over the CHECKED texts; null when the cost is unknown. */
  marginUnits: number | null
  /** Texts Twilio counted MORE parts than Sol charged. */
  undercounted: number
  /** Texts Twilio counted fewer parts than Sol charged. */
  overcounted: number
  /** Every text read back and every day's carrier share known. */
  complete: boolean
}

/**
 * A day's carrier fee share for these parts / texts: the fees × their share of
 * everything the store's account sent that day (reminders included). null =
 * cannot be known.
 */
export function carrierShare(day: CostDay | undefined, mine: DayCampaignVolume): number | null {
  if (!day || day.carrierFeesUnits == null) return null
  if (day.carrierFeesUnits === 0) return 0
  const unit = day.outboundUnit ?? ''
  const total = day.outboundCount
  if (total == null || total <= 0) return null
  const ours = unit.startsWith('segment') ? mine.parts : unit.startsWith('message') ? mine.texts : null
  if (ours == null) return null
  // A campaign cannot be more than everything the account sent.
  const share = Math.min(ours, total) / total
  return Math.round(day.carrierFeesUnits * share)
}

/** One campaign's cost check. `days` = Twilio's usage per UTC day. Margin is over the checked texts only. */
export function campaignCost(rows: ReadonlyArray<CampaignDayRow>, days: ReadonlyMap<string, CostDay>): CampaignCost {
  const out = { texts: 0, checked: 0, charged: 0, chargedChecked: 0, twilio: 0, under: 0, over: 0 }
  let carrier: number | null = 0
  for (const r of rows) {
    out.texts += r.texts
    out.checked += r.checked
    out.charged += r.chargedUnits
    out.chargedChecked += r.chargedCheckedUnits
    out.twilio += r.twilioUnits
    out.under += r.undercounted
    out.over += r.overcounted
    if (r.checked === 0 || carrier == null) continue
    const s = carrierShare(days.get(r.day), { texts: r.checked, parts: r.checkedParts })
    carrier = s == null ? null : carrier + s
  }
  // Nothing read back from Twilio yet = the cost is UNKNOWN, never $0 (a
  // margin of $0.00 showed for a campaign no text of which was checked yet).
  const cost = carrier == null || out.checked === 0 ? null : out.twilio + carrier
  return {
    texts: out.texts,
    checked: out.checked,
    waiting: out.texts - out.checked,
    chargedUnits: out.charged,
    twilioUnits: out.twilio,
    carrierUnits: carrier,
    costUnits: cost,
    marginUnits: cost == null ? null : out.chargedChecked - cost,
    undercounted: out.under,
    overcounted: out.over,
    complete: out.checked === out.texts && carrier != null,
  }
}
