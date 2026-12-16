import { redirect } from 'next/navigation'
import QRCode from 'qrcode'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadShopLogo } from '@/lib/branding/logo-server'
import { getDictionary, isLanguage } from '@/lib/i18n/config'
import {
  flyerAddressLine,
  flyerBaseUrl,
  flyerShortAddress,
  flyerState,
  flyerStoreUrl,
  flyerTagline,
  parseFlyerLang,
  parseFlyerLayout,
} from '@/lib/store/flyer'
import FlyerSheet from './sheet'
import FlyerToolbar, { FlyerUnavailable } from './toolbar'

export const dynamic = 'force-dynamic'

type Search = Promise<{ layout?: string | string[]; lang?: string | string[] }>

/**
 * The QR flyer for the shop's free online store (Eddy, 2026-12-16): a letter
 * page, portrait or landscape, EN or ES, printed from the browser. No app
 * chrome ((bare) layout). Permission `pos.sell`; retail stores whose online
 * store is open to the public (`flyerState`), else it says what to turn on.
 */
export default async function OnlineStoreFlyerPage({ searchParams }: { searchParams: Search }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (ctx.quickIntakeOnly) redirect('/repair/quick')
  if (!ctx.can('pos.sell')) redirect('/dashboard')
  const tenantId = ctx.tenantId
  const sp = await searchParams

  const [{ data: tenant }, { data: profile }] = await Promise.all([
    ctx.supabase
      .from('tenants')
      .select('name, dba, phone, address, city, state, zip, has_retail, public_slug, public_landing_enabled, public_catalog_enabled')
      .eq('id', tenantId)
      .maybeSingle(),
    ctx.supabase.from('profiles').select('language').eq('id', ctx.userId).maybeSingle(),
  ])
  const layout = parseFlyerLayout(sp.layout)
  const lang = parseFlyerLang(sp.lang, isLanguage(profile?.language) ? profile.language : 'en')

  const state = flyerState(tenant)
  if (!state.ok || !tenant) {
    return <FlyerUnavailable reason={state.ok ? 'no_retail' : state.reason} />
  }

  // settings is owner-only under RLS (rule 53): the tagline is read with the
  // service role, after the permission check above.
  const [{ data: s }, logo] = await Promise.all([
    createAdminClient().from('settings').select('store_tagline_en, store_tagline_es').eq('tenant_id', tenantId).maybeSingle(),
    loadShopLogo(tenantId).catch(() => null),
  ])

  const url = flyerStoreUrl(flyerBaseUrl(process.env.NEXT_PUBLIC_APP_URL), state.slug)
  let qrSvg: string | null = null
  try {
    qrSvg = await QRCode.toString(url, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 0,
      color: { dark: '#0d1b2a', light: '#ffffff' },
    })
  } catch (err) {
    console.error('[store.flyer] QR not made', err)
  }

  const text = getDictionary(lang).storeFlyer.sheet
  return (
    <>
      <FlyerToolbar layout={layout} lang={lang} storeUrl={url} />
      <FlyerSheet
        layout={layout}
        text={text}
        shopName={tenant.dba?.trim() || tenant.name}
        logo={logo}
        tagline={flyerTagline(lang, { en: s?.store_tagline_en, es: s?.store_tagline_es }, text.defaultTagline)}
        phone={tenant.phone?.trim() || null}
        address={flyerAddressLine(tenant)}
        qrSvg={qrSvg}
        shortAddress={flyerShortAddress(url)}
      />
    </>
  )
}
