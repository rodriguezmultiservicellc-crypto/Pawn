/** A transaction automatic messages can be stopped on (patches/0142).
 *  Plain module so client components can import it. */
export const HOLD_KINDS = ['loan', 'repair', 'layaway'] as const
export type HoldKind = (typeof HOLD_KINDS)[number]
export type HoldTarget = { kind: HoldKind; id: string }
