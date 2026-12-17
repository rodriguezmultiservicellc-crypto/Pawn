'use client'

import { useEffect, useState } from 'react'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS } from '@/lib/ui/ledger'
import { PhotoViewer, type ViewerPhoto } from '@/components/uploads/PhotoViewer'
import { cartItemPhotosAction } from '@/app/(staff)/pos/sales/new/item-info-actions'

/**
 * The piece's main photo on a New sale line (Eddy, 2026-12-17). Pressing it
 * opens the photo big, with arrows through the others; "+N" says how many
 * more there are. A piece with no photo shows nothing. Read once per piece
 * per page (links last an hour; the cart rarely lives that long).
 */
const cache = new Map<string, Promise<Array<{ id: string; url: string }>>>()

function photosOf(itemId: string) {
  let p = cache.get(itemId)
  if (!p) {
    p = cartItemPhotosAction(itemId).catch(() => [])
    cache.set(itemId, p)
  }
  return p
}

export function CartLinePhotos({ itemId, description }: { itemId: string; description: string }) {
  const { t } = useI18n()
  const [photos, setPhotos] = useState<Array<{ id: string; url: string }>>([])
  const [index, setIndex] = useState<number | null>(null)

  useEffect(() => {
    let live = true
    photosOf(itemId).then((list) => {
      if (live) setPhotos(list)
    })
    return () => {
      live = false
    }
  }, [itemId])

  if (photos.length === 0) return null
  const viewer: ViewerPhoto[] = photos.map((p, i) => ({ path: p.id, url: p.url, name: `${description} ${i + 1}` }))
  const label = t.pos.cart.viewPhotos.replace('{n}', String(photos.length))

  return (
    <>
      <button
        type="button"
        onClick={() => setIndex(0)}
        aria-label={label}
        title={label}
        className={`relative h-12 w-12 shrink-0 overflow-hidden rounded-md border border-border bg-background ${FOCUS}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a 1-hour signed link: next/image would cache it */}
        <img src={photos[0].url} alt="" className="h-full w-full object-cover" loading="lazy" />
        {photos.length > 1 ? (
          <span className="absolute bottom-0 right-0 rounded-tl-md bg-navy/85 px-1 font-mono text-[10px] font-semibold text-white">
            +{photos.length - 1}
          </span>
        ) : null}
      </button>
      <PhotoViewer photos={viewer} index={index} onIndex={setIndex} noMain />
    </>
  )
}
