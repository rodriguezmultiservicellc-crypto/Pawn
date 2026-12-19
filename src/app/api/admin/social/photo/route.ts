/**
 * Admin > Instagram — one photo for one of Sol's own posts (patches/0337).
 *
 * POST /api/admin/social/photo   (multipart: `file`)
 *
 * Superadmin only. The composer sends each photo by itself (the browser has
 * already shrunk it and turned a phone's HEIC into a JPG), so no request
 * comes near the body limit. The server decides what the bytes are, turns
 * the photo upright and keeps it as a JPEG in the private `platform-social`
 * bucket. Nothing is posted here: the path only goes into the composer.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'
import { savePlatformPhoto } from '@/lib/social/platform-server'
import type { PlatformUploadError } from '@/lib/social/platform'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const refuse = (error: PlatformUploadError, status: number) => NextResponse.json({ ok: false, error }, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(req: NextRequest) {
  const ctx = await getCtx()
  if (!ctx || ctx.globalRole !== 'superadmin') return refuse('forbidden', 403)
  let file: unknown
  try {
    file = (await req.formData()).get('file')
  } catch {
    return refuse('no_file', 400)
  }
  const r = await savePlatformPhoto(file)
  if (!r.ok) return refuse(r.error, r.error === 'failed' ? 500 : 400)
  return NextResponse.json({ ok: true, path: r.path }, { headers: { 'Cache-Control': 'no-store' } })
}
