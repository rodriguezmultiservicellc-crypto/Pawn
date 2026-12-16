'use client'

import { Storefront } from '@phosphor-icons/react'
import { orderPagePath, orderPhotoPath } from '@/lib/store/order-photos'

/**
 * A line's photo on the shopper's order page: the order's own photo route
 * (viewable with the order token, also once the piece is sold), 400 px.
 */
export function OrderLinePhoto({ slug, token, photoId }: { slug: string; token: string; photoId: string | null }) {
  return (
    <div className="h-14 w-14 flex-shrink-0 overflow-hidden rounded-md bg-background">
      {photoId && slug ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`${orderPhotoPath(orderPagePath(slug, token), photoId)}?w=400`}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-muted">
          <Storefront size={20} />
        </div>
      )}
    </div>
  )
}
