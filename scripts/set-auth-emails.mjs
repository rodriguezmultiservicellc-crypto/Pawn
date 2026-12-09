#!/usr/bin/env node
/**
 * The sign-in emails Supabase sends for Pawn (password reset, magic link,
 * invite): Sol Jewelry Suite, English + Spanish (rule 6), and the button
 * links to OUR domain — /auth/confirm on the site — never to supabase.co
 * (Eddy, 2026-12-09: they went to spam; a link to another domain than the
 * sender is a spam signal). /auth/confirm checks the token and lands the
 * person where the request asked ({{ .RedirectTo }} → confirmLanding).
 *
 * The emails go out through Resend (SMTP set 2026-12-09) from
 * "Sol Jewelry Suite" <no-reply@soljewelrysuite.com>.
 *
 * Usage: node scripts/set-auth-emails.mjs          (shows what it would set)
 *        node scripts/set-auth-emails.mjs --apply  (writes it)
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const envFile = resolve(__dirname, '..', '.env.local')
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
const projectId = process.env.SUPABASE_PROJECT_ID
const accessToken = process.env.SUPABASE_ACCESS_TOKEN
if (!projectId || !accessToken) {
  console.error('SUPABASE_PROJECT_ID + SUPABASE_ACCESS_TOKEN required')
  process.exit(2)
}

const NAVY = '#0d1b2a'
const GOLD = '#e8a020'

/** {{ .RedirectTo }} carries no "&" for any of our callers (checked 2026-12-09). */
const link = (type) =>
  `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=${type}&next={{ .RedirectTo }}`

function email({ type, en, es }) {
  const href = link(type)
  const block = (t, button) => `
      <h1 style="margin:0 0 12px;font-size:20px;color:${NAVY}">${t.title}</h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#3d5166">${t.body}</p>
      <p style="margin:0 0 20px">
        <a href="${href}" style="display:inline-block;background:${GOLD};color:${NAVY};font-weight:700;text-decoration:none;padding:12px 22px;border-radius:12px">${button}</a>
      </p>
      <p style="margin:0;font-size:13px;line-height:1.5;color:#7a90a8">${t.ignore}</p>`
  return `<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f7f9fc;font-family:Arial,Helvetica,sans-serif">
    <div style="max-width:560px;margin:0 auto;padding:24px">
      <div style="padding:16px 0;font-size:18px;font-weight:700;color:${NAVY}">Sol Jewelry Suite</div>
      <div style="background:#ffffff;border:1px solid #dde6f0;border-radius:12px;padding:24px">
        ${block(en, en.button)}
        <hr style="border:none;border-top:1px solid #dde6f0;margin:24px 0" />
        <div lang="es">${block(es, es.button)}</div>
      </div>
      <p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#7a90a8">
        Sol Jewelry Suite · app.soljewelrysuite.com<br />
        This email was sent because someone asked for it on the sign-in page. ·
        Este correo se envió porque alguien lo pidió en la página de inicio de sesión.
      </p>
    </div>
  </body>
</html>`
}

const recovery = email({
  type: 'recovery',
  en: {
    title: 'Reset your password',
    body: 'We got a request to reset the password of your Sol Jewelry Suite account. Press the button to choose a new one. The link works once and expires in 1 hour.',
    button: 'Choose a new password',
    ignore: "If you didn't ask for this, you can ignore this email — your password stays the same.",
  },
  es: {
    title: 'Restablezca su contraseña',
    body: 'Recibimos una solicitud para restablecer la contraseña de su cuenta de Sol Jewelry Suite. Toque el botón para elegir una nueva. El enlace funciona una vez y vence en 1 hora.',
    button: 'Elegir una contraseña nueva',
    ignore: 'Si usted no lo pidió, puede ignorar este correo: su contraseña no cambia.',
  },
})

const magic = email({
  type: 'magiclink',
  en: {
    title: 'Your sign-in link',
    body: 'Press the button to sign in to Sol Jewelry Suite. The link works once and expires in 1 hour.',
    button: 'Sign in',
    ignore: "If you didn't ask for this, you can ignore this email.",
  },
  es: {
    title: 'Su enlace para entrar',
    body: 'Toque el botón para entrar a Sol Jewelry Suite. El enlace funciona una vez y vence en 1 hora.',
    button: 'Entrar',
    ignore: 'Si usted no lo pidió, puede ignorar este correo.',
  },
})

const invite = email({
  type: 'invite',
  en: {
    title: "You're invited to Sol Jewelry Suite",
    body: 'You were invited to Sol Jewelry Suite. Press the button to accept and choose your password.',
    button: 'Accept the invitation',
    ignore: "If you weren't expecting this, you can ignore this email.",
  },
  es: {
    title: 'Lo invitaron a Sol Jewelry Suite',
    body: 'Lo invitaron a Sol Jewelry Suite. Toque el botón para aceptar y elegir su contraseña.',
    button: 'Aceptar la invitación',
    ignore: 'Si no lo esperaba, puede ignorar este correo.',
  },
})

const body = {
  mailer_subjects_recovery: 'Reset your password · Restablezca su contraseña',
  mailer_templates_recovery_content: recovery,
  mailer_subjects_magic_link: 'Your sign-in link · Su enlace para entrar',
  mailer_templates_magic_link_content: magic,
  mailer_subjects_invite: "You're invited to Sol Jewelry Suite · Lo invitaron a Sol Jewelry Suite",
  mailer_templates_invite_content: invite,
}

if (!process.argv.includes('--apply')) {
  console.log(Object.keys(body).map((k) => `${k}: ${body[k].length > 120 ? `${body[k].length} chars` : body[k]}`).join('\n'))
  console.log('\n(dry run — add --apply to write it)')
  process.exit(0)
}

const res = await fetch(`https://api.supabase.com/v1/projects/${projectId}/config/auth`, {
  method: 'PATCH',
  headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})
const text = await res.text()
if (!res.ok) {
  console.error(`HTTP ${res.status}`, text.slice(0, 400))
  process.exit(1)
}
const cfg = JSON.parse(text)
console.log(`HTTP ${res.status} OK`)
for (const k of ['mailer_subjects_recovery', 'mailer_subjects_magic_link', 'mailer_subjects_invite']) console.log(k, '=', cfg[k])
console.log('recovery link uses /auth/confirm:', String(cfg.mailer_templates_recovery_content).includes('/auth/confirm'))
