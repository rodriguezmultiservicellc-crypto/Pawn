/**
 * The `?next=` a sign-in page goes to afterwards: a path ON THIS SITE, never
 * another site and never a script.
 *
 * `next` arrives in a link anyone can craft. Used as-is it sends a signed-in
 * person to another site ("https://evil.example", "//evil.example",
 * "/\evil.example") or — through window.location.assign — runs
 * "javascript:…" on our own origin with their session. Every page that reads
 * `next` goes through here; never use the raw parameter.
 */
export function safeNextPath(asked: string | null | undefined, fallback: string): string {
  if (typeof asked !== 'string') return fallback
  // One leading "/", then anything but a second "/" or a "\" (browsers read
  // both "//host" and "/\host" as another site).
  if (!asked.startsWith('/') || asked.startsWith('//') || asked.startsWith('/\\')) return fallback
  // A tab or newline inside is dropped by browsers before the URL is read
  // ("/\t/evil.example" becomes "//evil.example").
  if (/[\u0000-\u001f\u007f]/.test(asked)) return fallback
  return asked
}
