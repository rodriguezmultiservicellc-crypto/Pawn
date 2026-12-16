/**
 * The JSON body of Resend's POST /emails, built in one place. Pure.
 *
 * Attachments go as base64 `content`. One with a `contentId` is an INLINE
 * image: Resend sends it as a related part with that Content-ID, and the
 * HTML shows it with `<img src="cid:<contentId>">` — the way an image is
 * put inside an email without a data: URI (Gmail blocks those) or a public
 * address (pickup QR, src/lib/store/pickup-code.ts).
 */

export type EmailAttachment = {
  filename: string
  /** The file, base64. */
  content: string
  contentType: string
  /** Set = an inline image, shown by `<img src="cid:…">`. */
  contentId?: string
}

export function resendEmailPayload(args: {
  from: string
  to: string
  subject: string
  html: string
  text: string
  attachments?: readonly EmailAttachment[]
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    from: args.from,
    to: [args.to],
    subject: args.subject,
    html: args.html,
    text: args.text,
  }
  if (args.attachments && args.attachments.length > 0) {
    body.attachments = args.attachments.map((a) => ({
      filename: a.filename,
      content: a.content,
      content_type: a.contentType,
      ...(a.contentId ? { content_id: a.contentId } : {}),
    }))
  }
  return body
}
