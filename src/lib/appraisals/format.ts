/**
 * Display-format helpers for appraisals. Mirrors the small formatting
 * utilities in src/lib/repair/billing and src/lib/portal/format — kept
 * deliberately minimal so the bulk of the math lives in src/lib/pawn/math.
 */

/** USD currency, 2dp display. Matches PawnTicketPDF.formatMoney. */
export function formatAppraisalMoney(n: number | null | undefined): string {
  if (n == null || !isFinite(n)) return '—'
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}
