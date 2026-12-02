import { describe, expect, it } from 'vitest'
import { safeNextPath } from './safe-next'

describe('safeNextPath', () => {
  it('keeps a path on this site, query and hash included', () => {
    expect(safeNextPath('/pawn/new?draft=abc&handoff=123', '/')).toBe('/pawn/new?draft=abc&handoff=123')
    expect(safeNextPath('/portal/loans#top', '/')).toBe('/portal/loans#top')
    expect(safeNextPath('/', '/dashboard')).toBe('/')
  })

  it('falls back when there is none', () => {
    expect(safeNextPath(null, '/portal/loans')).toBe('/portal/loans')
    expect(safeNextPath(undefined, '/portal/loans')).toBe('/portal/loans')
    expect(safeNextPath('', '/portal/loans')).toBe('/portal/loans')
  })

  it('refuses another site', () => {
    expect(safeNextPath('https://evil.example', '/')).toBe('/')
    expect(safeNextPath('//evil.example/x', '/')).toBe('/')
    expect(safeNextPath('/\\evil.example', '/')).toBe('/')
    expect(safeNextPath('evil.example', '/')).toBe('/')
  })

  it('refuses a script', () => {
    expect(safeNextPath('javascript:alert(1)', '/')).toBe('/')
    expect(safeNextPath('JaVaScRiPt:alert(1)', '/')).toBe('/')
    expect(safeNextPath('data:text/html,<script>1</script>', '/')).toBe('/')
  })

  it('refuses control characters browsers strip before reading the URL', () => {
    expect(safeNextPath('/\t/evil.example', '/')).toBe('/')
    expect(safeNextPath('/\n/evil.example', '/')).toBe('/')
  })
})
