import type { CSSProperties, ReactNode } from 'react'
import type { Dictionary } from '@/lib/i18n/config'
import type { FlyerLayout } from '@/lib/store/flyer'

/**
 * The printed sheet: one letter page (8.5 × 11 in, or 11 × 8.5 landscape),
 * a navy card with a thin gold border. Sizes are in inches / points so the
 * screen preview is the printed page. Colors print as they are
 * (print-color-adjust: exact). Server component: the QR is an SVG made on
 * the server, the logo a data URI (rule 41).
 */

const NAVY = '#0d1b2a'
const GOLD = '#e8a020'

type SheetText = Dictionary['storeFlyer']['sheet']

export default function FlyerSheet({
  layout,
  text,
  shopName,
  logo,
  tagline,
  phone,
  address,
  qrSvg,
  shortAddress,
}: {
  layout: FlyerLayout
  text: SheetText
  shopName: string
  logo: string | null
  tagline: string
  phone: string | null
  address: string | null
  qrSvg: string | null
  shortAddress: string
}) {
  const portrait = layout === 'portrait'
  return (
    <>
      <style>{printCss(layout)}</style>
      <div className="flyer-scroll overflow-x-auto pb-8">
        <div
          className="flyer-sheet mx-auto bg-white shadow-lg"
          style={{
            width: portrait ? '8.5in' : '11in',
            height: portrait ? '10.97in' : '8.47in',
            padding: '0.3in',
            boxSizing: 'border-box',
          }}
        >
          <div
            className="relative h-full overflow-hidden text-white"
            style={{ background: NAVY, borderRadius: '0.28in', boxSizing: 'border-box' }}
          >
            {/* The thin gold border, inset from the card's edge. */}
            <div
              aria-hidden
              className="pointer-events-none absolute"
              style={{ inset: '0.14in', border: `1.25pt solid ${GOLD}`, borderRadius: '0.2in' }}
            />
            {portrait ? (
              <Portrait {...{ text, shopName, logo, tagline, phone, qrSvg, shortAddress }} />
            ) : (
              <Landscape {...{ text, shopName, logo, tagline, phone, address, qrSvg, shortAddress }} />
            )}
          </div>
        </div>
      </div>
    </>
  )
}

function Portrait({
  text,
  shopName,
  logo,
  tagline,
  phone,
  qrSvg,
  shortAddress,
}: {
  text: SheetText
  shopName: string
  logo: string | null
  tagline: string
  phone: string | null
  qrSvg: string | null
  shortAddress: string
}) {
  return (
    <div className="flex h-full flex-col items-center text-center" style={{ padding: '0.5in 0.7in 0.4in' }}>
      <Eyebrow>{text.eyebrow}</Eyebrow>
      <div style={{ marginTop: '0.22in' }}>
        <Brand logo={logo} shopName={shopName} maxHeight="1in" maxWidth="4in" nameSize="34pt" />
      </div>
      <h1 className="font-display font-black leading-tight" style={{ fontSize: '38pt', marginTop: '0.22in' }}>
        {text.headline}
      </h1>
      <p className="text-white/75" style={{ fontSize: '14pt', marginTop: '0.1in' }}>
        {tagline}
      </p>
      <div className="flex flex-1 flex-col items-center justify-center" style={{ gap: '0.16in', padding: '0.25in 0 0.2in' }}>
        <Eyebrow>{text.scanHere}</Eyebrow>
        <QrBlock svg={qrSvg} size="3.2in" noQr={text.noQr} />
        <p className="text-white/85" style={{ fontSize: '13pt', marginTop: '0.08in' }}>
          {text.pointCamera}
        </p>
        <AddressPill>{shortAddress}</AddressPill>
      </div>
      {logo || phone ? (
        <p className="text-white/60" style={{ fontSize: '11pt' }}>
          {[logo ? shopName : null, phone].filter(Boolean).join('  ·  ')}
        </p>
      ) : null}
    </div>
  )
}

function Landscape({
  text,
  shopName,
  logo,
  tagline,
  phone,
  address,
  qrSvg,
  shortAddress,
}: {
  text: SheetText
  shopName: string
  logo: string | null
  tagline: string
  phone: string | null
  address: string | null
  qrSvg: string | null
  shortAddress: string
}) {
  return (
    <div className="grid h-full grid-cols-[1.1fr_1fr] items-center" style={{ padding: '0.55in 0.6in', gap: '0.45in' }}>
      <div className="flex flex-col items-start text-left">
        <Eyebrow>{text.eyebrow}</Eyebrow>
        <div style={{ marginTop: '0.22in' }}>
          <Brand logo={logo} shopName={shopName} maxHeight="1.1in" maxWidth="4in" nameSize="30pt" align="left" />
        </div>
        <h1 className="font-display font-black leading-tight" style={{ fontSize: '38pt', marginTop: '0.3in' }}>
          {text.headline}
        </h1>
        <p className="text-white/75" style={{ fontSize: '14pt', marginTop: '0.12in' }}>
          {tagline}
        </p>
        <div style={{ width: '1.2in', height: '1.25pt', background: GOLD, margin: '0.35in 0 0.25in' }} />
        <div className="space-y-1 text-white/85" style={{ fontSize: '12.5pt' }}>
          {logo ? <p className="font-semibold text-white">{shopName}</p> : null}
          {phone ? <p>{phone}</p> : null}
          {address ? <p>{address}</p> : null}
        </div>
      </div>
      <div className="flex flex-col items-center text-center" style={{ gap: '0.2in' }}>
        <Eyebrow>{text.scanHere}</Eyebrow>
        <QrBlock svg={qrSvg} size="3.3in" noQr={text.noQr} />
        <p className="text-white/85" style={{ fontSize: '12.5pt', marginTop: '0.06in' }}>
          {text.pointCamera}
        </p>
        <AddressPill>{shortAddress}</AddressPill>
      </div>
    </div>
  )
}

/** Small gold spaced capitals ("ONLINE STORE", "SCAN HERE"). */
function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="font-bold uppercase" style={{ color: GOLD, fontSize: '11pt', letterSpacing: '0.32em' }}>
      {children}
    </p>
  )
}

/** The shop's logo (rule 41) — on a white tile so a dark logo still reads — or its name in large type. */
function Brand({
  logo,
  shopName,
  maxHeight,
  maxWidth,
  nameSize,
  align = 'center',
}: {
  logo: string | null
  shopName: string
  maxHeight: string
  maxWidth: string
  nameSize: string
  align?: 'center' | 'left'
}) {
  if (!logo) {
    return (
      <p className="font-display font-bold leading-tight" style={{ fontSize: nameSize, textAlign: align }}>
        {shopName}
      </p>
    )
  }
  return (
    <div className="inline-flex bg-white" style={{ borderRadius: '0.14in', padding: '0.12in 0.2in' }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data URI, printed */}
      <img src={logo} alt={shopName} style={{ maxHeight, maxWidth, objectFit: 'contain' }} />
    </div>
  )
}

/** The QR on a white rounded square, with gold corner brackets around it. */
function QrBlock({ svg, size, noQr }: { svg: string | null; size: string; noQr: string }) {
  const bracket = (pos: CSSProperties, sides: CSSProperties) => (
    <span aria-hidden className="absolute" style={{ width: '0.5in', height: '0.5in', ...pos, ...sides }} />
  )
  const line = `3pt solid ${GOLD}`
  return (
    <div className="relative" style={{ padding: '0.2in' }}>
      {bracket({ top: 0, left: 0 }, { borderTop: line, borderLeft: line, borderTopLeftRadius: '0.12in' })}
      {bracket({ top: 0, right: 0 }, { borderTop: line, borderRight: line, borderTopRightRadius: '0.12in' })}
      {bracket({ bottom: 0, left: 0 }, { borderBottom: line, borderLeft: line, borderBottomLeftRadius: '0.12in' })}
      {bracket({ bottom: 0, right: 0 }, { borderBottom: line, borderRight: line, borderBottomRightRadius: '0.12in' })}
      <div className="bg-white" style={{ borderRadius: '0.2in', padding: '0.2in' }}>
        {svg ? (
          <div
            className="[&>svg]:block [&>svg]:h-full [&>svg]:w-full"
            style={{ width: size, height: size }}
            // A QR SVG made on the server by `qrcode` from the store's own address.
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : (
          <div className="flex items-center justify-center text-center" style={{ width: size, height: size, color: NAVY, fontSize: '14pt' }}>
            {noQr}
          </div>
        )}
      </div>
    </div>
  )
}

function AddressPill({ children }: { children: ReactNode }) {
  return (
    <p
      className="rounded-full font-mono"
      style={{ border: `1pt solid ${GOLD}`, color: '#ffffff', fontSize: '11.5pt', padding: '0.07in 0.24in', marginTop: '0.04in' }}
    >
      {children}
    </p>
  )
}

/** Letter, the chosen way round, no margin (the sheet carries its own); nothing but the sheet prints. */
function printCss(layout: FlyerLayout): string {
  return `
@page { size: letter ${layout}; margin: 0; }
.flyer-sheet, .flyer-sheet * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
@media print {
  html, body { background: #ffffff !important; }
  body > *:not(:has(.flyer-sheet)) { display: none !important; }
  main { padding: 0 !important; min-height: 0 !important; background: #ffffff !important; }
  .flyer-scroll { overflow: visible !important; padding: 0 !important; }
  .flyer-sheet { box-shadow: none !important; margin: 0 !important; break-inside: avoid; page-break-after: avoid; }
}
`
}
