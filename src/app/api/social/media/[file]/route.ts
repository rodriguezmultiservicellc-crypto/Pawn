/**
 * The JPEG Meta fetches for a post (patches/0336, rule 91).
 *
 * GET /api/social/media/<social_post_media id>.jpg?e=<expiry>&s=<signature>
 *
 * Sol's photo bucket is private (rule 12) and Meta needs a public JPEG. This
 * route answers ONLY for a link Sol signed (posts.ts verifyMediaLink, 15
 * minutes) whose post is being published right now. It reads the photo from
 * the private bucket, turns it upright, fits it on a white canvas inside
 * Instagram's sizes (fitPlan — never cropped) and answers a JPEG. Nothing is
 * cached; anything else is 404.
 */

import { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { INVENTORY_PHOTOS_BUCKET } from '@/lib/supabase/storage'
import { fitPlan } from '@/lib/social/posts'
import { PLATFORM_SOCIAL_BUCKET } from '@/lib/social/platform'
import { mediaSecret, verifyMediaLink } from '@/lib/social/media-link'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const notFound = () => new Response('not_found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
const unavailable = () => new Response('unavailable', { status: 502, headers: { 'Cache-Control': 'no-store' } })

export async function GET(req: NextRequest, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params
  const m = /^([0-9a-f-]{36})\.jpg$/i.exec(file ?? '')
  const secret = mediaSecret()
  if (!m || !secret) return notFound()
  const q = new URL(req.url).searchParams
  if (!verifyMediaLink(secret, m[1], q.get('e'), q.get('s'), Math.floor(Date.now() / 1000))) return notFound()

  const admin = createAdminClient()
  const { data: media, error } = await admin
    .from('social_post_media')
    .select('storage_path, tenant_id, post:social_posts(status, format)')
    .eq('id', m[1])
    .maybeSingle()
  if (error) return unavailable()
  const post = media?.post as unknown as { status: string; format: string } | null
  if (!media || !post || post.status !== 'publishing') return notFound()

  // A store's post = a piece's photo; one of Sol's own (no store) = a photo
  // uploaded on Admin > Instagram, in its own private bucket.
  const bucket = media.tenant_id ? INVENTORY_PHOTOS_BUCKET : PLATFORM_SOCIAL_BUCKET
  const { data: signed } = await admin.storage.from(bucket).createSignedUrl(media.storage_path, 60)
  const url = signed?.signedUrl
  if (!url) return notFound()
  try {
    const upstream = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
    if (!upstream.ok) return notFound()
    const sharp = (await import('sharp')).default
    // Upright first, so the canvas is figured on what a person sees.
    const upright = await sharp(Buffer.from(await upstream.arrayBuffer())).rotate().toBuffer({ resolveWithObject: true })
    const plan = fitPlan(upright.info.width, upright.info.height, post.format === 'carousel')
    const out = await sharp(upright.data)
      .resize({ width: plan.width, height: plan.height, fit: 'contain', background: '#ffffff' })
      .flatten({ background: '#ffffff' })
      .toColorspace('srgb')
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer()
    return new Response(new Uint8Array(out), {
      headers: {
        'Content-Type': 'image/jpeg',
        'Content-Length': String(out.length),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (err) {
    console.error('[social.media] failed', err instanceof Error ? err.message : err)
    return unavailable()
  }
}
