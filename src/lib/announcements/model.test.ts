import { describe, expect, it } from 'vitest'
import {
  announcementInputSchema,
  announcementState,
  bannerPick,
  localized,
  matchesTenant,
  type Announcement,
  type AnnouncementInput,
} from './model'

const base: Announcement = {
  id: 'a1',
  title: 'New feature',
  title_es: null,
  body: 'Line one\nLine two',
  body_es: null,
  link_url: null,
  link_label: null,
  link_label_es: null,
  priority: 'info',
  target_type: 'all',
  target_module: null,
  target_tenant_ids: [],
  display_mode: 'banner',
  is_active: true,
  starts_at: null,
  expires_at: null,
  created_at: '2026-12-01T10:00:00Z',
}
const shop = { id: 's1', has_pawn: true, has_repair: false, has_retail: true, has_firearms: false }

describe('matchesTenant', () => {
  it('all, by module, chosen shops', () => {
    expect(matchesTenant(base, shop)).toBe(true)
    expect(matchesTenant({ ...base, target_type: 'module', target_module: 'pawn' }, shop)).toBe(true)
    expect(matchesTenant({ ...base, target_type: 'module', target_module: 'repair' }, shop)).toBe(false)
    expect(matchesTenant({ ...base, target_type: 'module', target_module: 'firearms' }, shop)).toBe(false)
    expect(matchesTenant({ ...base, target_type: 'specific', target_tenant_ids: ['s1'] }, shop)).toBe(true)
    expect(matchesTenant({ ...base, target_type: 'specific', target_tenant_ids: ['s2'] }, shop)).toBe(false)
  })
})

describe('announcementState', () => {
  const now = '2026-12-01T12:00:00Z'
  it('draft and inactive first, then the time window', () => {
    expect(announcementState({ ...base, display_mode: 'hidden' }, now)).toBe('draft')
    expect(announcementState({ ...base, is_active: false }, now)).toBe('inactive')
    expect(announcementState({ ...base, starts_at: '2026-12-02T00:00:00Z' }, now)).toBe('scheduled')
    expect(announcementState({ ...base, expires_at: '2026-12-01T12:00:00Z' }, now)).toBe('expired')
    expect(announcementState({ ...base, starts_at: '2026-11-30T00:00:00Z', expires_at: '2026-12-05T00:00:00Z' }, now)).toBe('live')
  })
})

describe('localized', () => {
  it('Spanish when written, English when the Spanish is blank', () => {
    const a = { ...base, title_es: 'Nueva función', body_es: '  ', link_label: 'Open', link_label_es: 'Abrir' }
    expect(localized(a, 'es')).toEqual({ title: 'Nueva función', body: 'Line one\nLine two', linkLabel: 'Abrir' })
    expect(localized(a, 'en')).toEqual({ title: 'New feature', body: 'Line one\nLine two', linkLabel: 'Open' })
  })
})

describe('bannerPick', () => {
  it('only banners; highest priority, then newest', () => {
    const list: Announcement[] = [
      { ...base, id: 'old-urgent', priority: 'urgent', created_at: '2026-11-01T00:00:00Z' },
      { ...base, id: 'new-urgent', priority: 'urgent', created_at: '2026-11-20T00:00:00Z' },
      { ...base, id: 'bell-urgent', priority: 'urgent', display_mode: 'bell_only', created_at: '2026-11-30T00:00:00Z' },
      { ...base, id: 'warn', priority: 'warning', created_at: '2026-11-30T00:00:00Z' },
    ]
    expect(bannerPick(list)?.id).toBe('new-urgent')
    expect(bannerPick([{ ...base, display_mode: 'bell_only' }])).toBeNull()
  })
})

describe('announcementInputSchema', () => {
  const input: AnnouncementInput = {
    title: '  Hello ',
    title_es: '',
    body: '',
    body_es: null,
    link_url: '',
    link_label: '',
    link_label_es: '',
    priority: 'info',
    target_type: 'all',
    target_module: 'pawn',
    target_tenant_ids: ['00000000-0000-4000-8000-000000000001'],
    display_mode: 'banner',
    is_active: true,
    starts_at: '',
    expires_at: '',
  }
  it('blanks become null; targeting fields are cleared when not used', () => {
    const r = announcementInputSchema.parse(input)
    expect(r.title).toBe('Hello')
    expect(r.title_es).toBeNull()
    expect(r.link_url).toBeNull()
    expect(r.target_module).toBeNull()
    expect(r.target_tenant_ids).toEqual([])
    expect(r.starts_at).toBeNull()
  })
  it('module needs a module; chosen shops need a shop; end after start; links / or https', () => {
    const msg = (over: Partial<AnnouncementInput>) => {
      const r = announcementInputSchema.safeParse({ ...input, ...over })
      return r.success ? 'ok' : r.error.issues[0]?.message
    }
    expect(msg({ target_type: 'module', target_module: null })).toBe('module')
    expect(msg({ target_type: 'specific', target_tenant_ids: [] })).toBe('shops')
    expect(msg({ starts_at: '2026-12-02T00:00:00Z', expires_at: '2026-12-01T00:00:00Z' })).toBe('window')
    expect(msg({ link_url: 'javascript:alert(1)' })).toBe('link')
    expect(msg({ link_url: '/settings/store' })).toBe('ok')
    expect(msg({ link_url: 'https://solpawn.com/news' })).toBe('ok')
  })
})
