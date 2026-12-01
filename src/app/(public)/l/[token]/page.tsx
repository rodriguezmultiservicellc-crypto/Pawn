import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { loadPublicLayaway } from '@/lib/pos/layaway-public'
import LayawayPublicContent from './content'

/**
 * Public layaway page — /l/<token> (patches/0166), the layaway twin of the
 * pawn ticket page (/p/<token>).
 *
 * No login. The token is the ONLY input (lib/pos/layaway-public.ts): unknown,
 * revoked or deleted → the same generic not-found. Shows the layaway, never
 * the customer's identity.
 */

export const dynamic = 'force-dynamic'

type Params = Promise<{ token: string }>

export default async function LayawayPublicPage({ params }: { params: Params }) {
  const { token } = await params
  const doc = await loadPublicLayaway(token)
  if (!doc) notFound()
  return <LayawayPublicContent doc={doc} />
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { token } = await params
  const doc = await loadPublicLayaway(token)
  return {
    title: doc ? `${doc.shop.name} · ${doc.layawayNumber}` : 'Not found',
    // A private link — never indexed.
    robots: { index: false, follow: false, nocache: true },
  }
}
