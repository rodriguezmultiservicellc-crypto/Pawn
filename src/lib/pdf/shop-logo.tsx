import { Image } from '@react-pdf/renderer'

/**
 * The shop's logo at the top of a PDF (patches/0150), above its name.
 * `src` is a data URI from loadShopLogo(); nothing when the shop has none.
 */
export function PdfShopLogo({ src }: { src: string | null | undefined }) {
  if (!src) return null
  // eslint-disable-next-line jsx-a11y/alt-text -- a PDF image has no alt
  return <Image src={src} style={{ maxHeight: 48, maxWidth: 170, objectFit: 'contain', marginBottom: 4 }} />
}
