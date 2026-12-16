import { describe, expect, it } from 'vitest'
import { resendEmailPayload } from './resend-payload'

const base = { from: 'Shop <a@b.com>', to: 'c@d.com', subject: 'S', html: '<p>h</p>', text: 't' }

describe('resendEmailPayload', () => {
  it('no attachments key when there are none', () => {
    expect(resendEmailPayload(base)).toEqual({ from: 'Shop <a@b.com>', to: ['c@d.com'], subject: 'S', html: '<p>h</p>', text: 't' })
    expect(resendEmailPayload({ ...base, attachments: [] })).not.toHaveProperty('attachments')
  })

  it('an inline image carries its content_id (shown by <img src="cid:…">)', () => {
    const p = resendEmailPayload({
      ...base,
      attachments: [
        { filename: 'pickup-code.png', content: 'iVBORw0KGgo=', contentType: 'image/png', contentId: 'pickup-qr' },
        { filename: 'a.pdf', content: 'JVBE', contentType: 'application/pdf' },
      ],
    })
    expect(p.attachments).toEqual([
      { filename: 'pickup-code.png', content: 'iVBORw0KGgo=', content_type: 'image/png', content_id: 'pickup-qr' },
      { filename: 'a.pdf', content: 'JVBE', content_type: 'application/pdf' },
    ])
  })
})
