import { describe, expect, it } from 'vitest'
import { approvalDecisionEmail, approvalRequestEmail } from './approval-email'

describe('website approval emails (patches/0265)', () => {
  it("Sol's request email names the store, site, hosts and the review page; escapes HTML", () => {
    const m = approvalRequestEmail({
      storeName: "Eddy's <Jewelers>",
      siteName: 'Main site',
      hosts: ['shop.example.com', 'www.shop.example.com'],
      askedBy: 'owner@example.com',
      reviewUrl: 'https://app.example/admin/website-approvals',
    })
    expect(m.subject).toContain('Main site')
    expect(m.text).toContain('shop.example.com, www.shop.example.com')
    expect(m.text).toContain('https://app.example/admin/website-approvals')
    expect(m.html).toContain('&lt;Jewelers&gt;')
    expect(m.html).not.toContain('<Jewelers>')
  })

  it('the owner email is English AND Spanish; a decline carries the reason', () => {
    const m = approvalDecisionEmail({ siteName: 'Main', decision: 'declined', reason: 'Wrong domain', websitesUrl: 'https://x/settings/store/websites' })
    expect(m.text).toContain('Reason: Wrong domain')
    expect(m.text).toContain('Motivo: Wrong domain')
    expect(m.subject).toContain('/')
    const ok = approvalDecisionEmail({ siteName: 'Main', decision: 'approved', reason: null, websitesUrl: 'https://x' })
    expect(ok.text).toContain('Make a token')
    expect(ok.text).toContain('Crear token')
    expect(ok.text).not.toContain('Reason:')
    const w = approvalDecisionEmail({ siteName: 'Main', decision: 'withdrawn', reason: 'Abuse', websitesUrl: 'https://x' })
    expect(w.text).toContain('withdrew')
    expect(w.text).toContain('retiró')
  })
})
