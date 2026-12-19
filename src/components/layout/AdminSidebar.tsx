'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { Icon } from '@phosphor-icons/react'
import {
  AddressBook,
  Browser,
  Buildings,
  ChartLineUp,
  CreditCard,
  Gear,
  Globe,
  Megaphone,
  Newspaper,
  ListChecks,
  ChatText,
  MapTrifold,
  Phone,
  Scales,
  SquaresFour,
  Tag,
  Watch,
  Binoculars,
  Lifebuoy,
  SignIn,
  VideoCamera,
  Heartbeat,
  ChatCircleDots,
  SealCheck,
  InstagramLogo,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'

type Item = { href: string; label: string; icon: Icon }
type Group = { label: string; items: Item[] }

/**
 * Superadmin navigation (/admin/*). Grouped like the shop sidebar; on a
 * phone the groups become one scrolling row above the page.
 */
export function AdminSidebar() {
  const { t } = useI18n()
  const n = t.adminNav
  const pathname = usePathname()

  const groups: Group[] = [
    {
      label: n.overview,
      items: [
        { href: '/admin', label: n.dashboard, icon: SquaresFour },
        // What changed in the admin console and Sol's own rules (ADMIN_UPDATES).
        { href: '/admin/updates', label: n.updates, icon: Newspaper },
        // Sol's list of things to build — Eddy's and Claude's (patches/0311-0312).
        { href: '/admin/todo', label: n.todo, icon: ListChecks },
      ],
    },
    {
      label: n.shops,
      items: [
        { href: '/admin/tenants', label: n.tenants, icon: Buildings },
        { href: '/admin/store-types', label: n.storeTypes, icon: Tag },
        { href: '/admin/billing', label: n.billing, icon: CreditCard },
        // Websites add-on: prices, the style catalog, comp (patches/0257).
        { href: '/admin/billing/websites', label: n.websites, icon: Browser },
        // Text campaigns: the rate per SMS part and every store's prepaid balance (patches/0310).
        { href: '/admin/text-credit', label: n.textCredit, icon: ChatText },
        // Sol approves every website before it goes live (patches/0265).
        { href: '/admin/website-approvals', label: n.websiteApprovals, icon: SealCheck },
      ],
    },
    {
      label: n.sales,
      items: [
        { href: '/admin/crm', label: n.crm, icon: AddressBook },
        { href: '/admin/leads', label: n.leads, icon: Binoculars },
      ],
    },
    {
      label: n.content,
      items: [
        { href: '/admin/landing-pages', label: n.landingPages, icon: Globe },
        { href: '/admin/announcements', label: n.announcements, icon: Megaphone },
        // Sol's OWN Instagram: its accounts and posts (patches/0337).
        { href: '/admin/social', label: n.social, icon: InstagramLogo },
        { href: '/admin/tutorials', label: n.tutorials, icon: VideoCamera },
        { href: '/admin/legal-pages', label: n.legalPages, icon: Scales },
        { href: '/admin/contact', label: n.contact, icon: Phone },
      ],
    },
    {
      label: n.data,
      items: [
        { href: '/admin/market-data', label: n.marketData, icon: ChartLineUp },
        { href: '/admin/watch-models', label: n.watches, icon: Watch },
        { href: '/admin/jurisdictions', label: n.jurisdictions, icon: MapTrifold },
      ],
    },
    // Problem reports from shop staff (Help & updates, patches/0229).
    // The help assistant: stores, what it could not answer, cost (rule 67).
    {
      label: n.support,
      items: [
        { href: '/admin/tickets', label: n.tickets, icon: Lifebuoy },
        { href: '/admin/assistant', label: n.assistant, icon: ChatCircleDots },
      ],
    },
    {
      label: n.platform,
      items: [
        { href: '/admin/health', label: n.health, icon: Heartbeat },
        { href: '/admin/login-history', label: n.loginHistory, icon: SignIn },
        { href: '/admin/settings', label: n.settings, icon: Gear },
      ],
    },
  ]

  const hrefs = groups.flatMap((g) => g.items.map((it) => it.href))
  const under = (href: string) => pathname === href || pathname.startsWith(`${href}/`)
  // The most specific link wins (Billing is not lit on Billing → Websites).
  const isActive = (href: string) =>
    href === '/admin'
      ? pathname === '/admin'
      : under(href) && !hrefs.some((h) => h !== href && h.startsWith(`${href}/`) && under(h))

  const linkCls = (active: boolean) =>
    `flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
      active ? 'bg-white/10 font-semibold text-gold' : 'text-white/75 hover:bg-white/5 hover:text-white'
    }`

  return (
    <>
      {/* Desktop */}
      <nav aria-label={n.menu} className="hidden w-56 shrink-0 bg-navy px-3 py-4 md:block">
        <div className="space-y-5">
          {groups.map((g) => (
            <div key={g.label}>
              <div className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wide text-white/45">{g.label}</div>
              <ul className="space-y-0.5">
                {g.items.map((it) => {
                  const active = isActive(it.href)
                  const I = it.icon
                  return (
                    <li key={it.href}>
                      <Link href={it.href} className={linkCls(active)} aria-current={active ? 'page' : undefined}>
                        <I size={16} weight={active ? 'fill' : 'regular'} className={active ? 'text-gold' : 'text-white/65'} />
                        {it.label}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      </nav>

      {/* Phone */}
      <nav aria-label={n.menu} className="overflow-x-auto border-b border-border bg-navy md:hidden">
        <ul className="flex gap-1 px-2 py-2">
          {groups.flatMap((g) => g.items).map((it) => {
            const active = isActive(it.href)
            return (
              <li key={it.href} className="shrink-0">
                <Link href={it.href} className={`${linkCls(active)} whitespace-nowrap`}>
                  {it.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    </>
  )
}
