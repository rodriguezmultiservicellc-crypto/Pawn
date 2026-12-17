import { describe, expect, it } from 'vitest'
import { letterPageHtml, type LetterPage } from './letter-html'

const page: LetterPage = {
  sol: { company: 'Sol Jewelry Suite', address: '3308 W. Columbus Dr., Tampa, FL 33607', phone: '(813) 296-2693', email: 'support@soljewelrysuite.com', website: 'https://soljewelrysuite.com/' },
  logoUrl: '/icon-192.png',
  language: 'es',
  letterDate: '2026-12-17',
  recipient: ['LA MINA DE ORO JOYERIA, LLC', '6620 W Flagler St', 'Miami, FL 33144'],
  title: 'Primera carta',
  ui: { print: 'Imprimir', hint: 'Tamaño carta.' },
  body: 'Estimado(a) propietario(a):\n\nFelicidades.\nSegunda línea.\n\nAtentamente,\n\nEddy',
}

describe('letterPageHtml', () => {
  const html = letterPageHtml(page)
  it('prints the letterhead, the date in the letter’s language and the address block', () => {
    expect(html).toContain('<div class="name">Sol Jewelry Suite</div>')
    expect(html).toContain('(813) 296-2693 &nbsp;·&nbsp; support@soljewelrysuite.com &nbsp;·&nbsp; soljewelrysuite.com')
    expect(html).toContain('17 de diciembre de 2026')
    expect(html).toContain('LA MINA DE ORO JOYERIA, LLC<br>6620 W Flagler St<br>Miami, FL 33144')
    expect(html).toContain('<html lang="es">')
  })
  it('a blank line is a paragraph, a single break a <br>', () => {
    expect(html).toContain('<p>Felicidades.<br>Segunda línea.</p>')
  })
  it('escapes what a person typed', () => {
    const x = letterPageHtml({ ...page, title: '<b>t</b>', body: 'Dear <script>alert(1)</script> & "you", thank you for reading.', recipient: ['A & B <LLC>'] })
    expect(x).not.toContain('<script>alert')
    expect(x).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;you&quot;')
    expect(x).toContain('A &amp; B &lt;LLC&gt;')
    expect(x).toContain('<title>&lt;b&gt;t&lt;/b&gt;</title>')
  })
  it('no logo, no empty contact pieces', () => {
    const x = letterPageHtml({ ...page, logoUrl: null, sol: { ...page.sol, phone: '', address: '' } })
    expect(x).not.toContain('<img')
    expect(x).toContain('support@soljewelrysuite.com &nbsp;·&nbsp; soljewelrysuite.com')
  })
})
