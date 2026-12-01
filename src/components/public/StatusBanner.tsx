/** The status line at the top of a customer page (pawn /p, layaway /l). */
export function StatusBanner({ tone, children }: { tone: 'success' | 'muted' | 'warning' | 'danger'; children: React.ReactNode }) {
  const cls = {
    success: 'border-success/40 bg-success/10 font-semibold text-foreground',
    muted: 'border-border bg-background text-text-secondary',
    warning: 'border-warning/40 bg-warning/10 font-semibold text-foreground',
    danger: 'border-danger/40 bg-danger/10 font-semibold text-foreground',
  }[tone]
  return (
    <div role="status" className={`rounded-xl border px-4 py-3 text-sm ${cls}`}>
      {children}
    </div>
  )
}
