import Link from 'next/link'
import type { ReactNode } from 'react'
import { STOREFRONT_ERRORS } from '@/lib/storefront/errors'
import type { DeveloperDoc, DocBlock, DocEndpoint } from '@/lib/developers/doc'

/**
 * The public /developers page. Draws ONLY what buildDeveloperDoc() returns
 * (src/lib/developers/doc.ts), so its test sees everything the page shows.
 * Server component, no script: text in `backticks` becomes code.
 */

function Inline({ text }: { text: string }) {
  const parts = text.split('`')
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <code key={i} className="rounded-md border border-border bg-card px-1 py-0.5 font-mono text-[0.85em] text-navy">
            {p}
          </code>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  )
}

function Block({ b }: { b: DocBlock }): ReactNode {
  switch (b.kind) {
    case 'p':
      return (
        <p className="leading-relaxed text-text-secondary">
          <Inline text={b.text} />
        </p>
      )
    case 'link':
      return (
        <p>
          <Link href={b.href} className="inline-flex items-center rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg">
            {b.text}
          </Link>
        </p>
      )
    case 'h3':
      return <h3 className="pt-2 text-base font-semibold text-foreground">{b.text}</h3>
    case 'list': {
      const items = b.items.map((it, i) => (
        <li key={i}>
          <Inline text={it} />
        </li>
      ))
      return b.ordered ? (
        <ol className="list-decimal space-y-1.5 pl-6 leading-relaxed text-text-secondary">{items}</ol>
      ) : (
        <ul className="list-disc space-y-1.5 pl-6 leading-relaxed text-text-secondary">{items}</ul>
      )
    }
    case 'code':
      return (
        <figure className="overflow-hidden rounded-xl border border-border">
          <figcaption className="border-b border-white/10 bg-navy px-4 py-1.5 text-xs font-semibold text-white/70">
            {b.label}
          </figcaption>
          <pre className="overflow-x-auto bg-navy px-4 py-3 font-mono text-[13px] leading-relaxed text-white" data-lang={b.lang}>
            <code>{b.code}</code>
          </pre>
        </figure>
      )
    case 'table':
      return (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-background text-xs uppercase tracking-wide text-muted">
              <tr>
                {b.head.map((h, i) => (
                  <th key={i} className="px-3 py-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={i} className="border-t border-border align-top">
                  {r.map((c, j) => (
                    <td key={j} className={`px-3 py-2 ${j === 0 ? 'whitespace-nowrap' : 'text-text-secondary'}`}>
                      <Inline text={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  }
}

const METHOD_STYLE: Record<DocEndpoint['method'], string> = {
  GET: 'bg-info/15 text-info',
  POST: 'bg-success/15 text-success',
  PUT: 'bg-warning/15 text-warning',
  DELETE: 'bg-danger/15 text-danger',
}

function Endpoint({ ep, errorsLabel }: { ep: DocEndpoint; errorsLabel: string }) {
  return (
    <article id={ep.id} className="scroll-mt-6 space-y-4 rounded-xl border border-border bg-card p-5">
      <header className="space-y-1.5">
        <h3 className="flex flex-wrap items-center gap-2 font-mono text-base text-foreground">
          <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${METHOD_STYLE[ep.method]}`}>{ep.method}</span>
          <span className="break-all">{ep.path}</span>
        </h3>
        <p className="text-sm text-text-secondary">
          <Inline text={ep.summary} />
        </p>
      </header>
      {ep.blocks.map((b, i) => (
        <Block key={i} b={b} />
      ))}
      <div className="text-sm">
        <span className="font-semibold text-foreground">{errorsLabel}: </span>
        <span className="text-text-secondary">
          {ep.errors.map((c, i) => (
            <span key={c}>
              {i > 0 ? ', ' : ''}
              <a href={`#error-${c}`} className="font-mono text-[0.85em] text-blue hover:underline">
                {c}
              </a>{' '}
              ({STOREFRONT_ERRORS[c]})
            </span>
          ))}
        </span>
      </div>
    </article>
  )
}

export function DeveloperDocs({ doc }: { doc: DeveloperDoc }) {
  const other = doc.lang === 'en' ? 'es' : 'en'
  return (
    <div lang={doc.lang} className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-6 py-4 text-sm">
          <Link href="/" className="font-semibold text-navy hover:underline">
            {doc.back}
          </Link>
          <Link href={`/developers?lang=${other}`} hrefLang={other} className="font-semibold text-blue hover:underline">
            {doc.languageLink}
          </Link>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-10 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label={doc.onThisPage} className="lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto">
          <div className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">{doc.onThisPage}</div>
          <ul className="space-y-1 text-sm">
            {doc.sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="text-text-secondary hover:text-navy">
                  {s.title}
                </a>
                {s.endpoints ? (
                  <ul className="mt-1 space-y-0.5 border-l border-border pl-3">
                    {s.endpoints.map((ep) => (
                      <li key={ep.id}>
                        <a href={`#${ep.id}`} className="font-mono text-xs text-text-secondary hover:text-navy">
                          {ep.method} {ep.path}
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        </nav>

        <main className="min-w-0 space-y-12">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-gold">{doc.version}</p>
            <h1 className="mt-1 font-display text-4xl font-bold text-navy">{doc.title}</h1>
            <p className="mt-3 max-w-2xl leading-relaxed text-text-secondary">{doc.subtitle}</p>
            <p className="mt-4 text-sm">
              <span className="font-semibold text-foreground">{doc.labels.baseUrl}: </span>
              <code className="break-all font-mono text-navy">{doc.baseUrl}</code>
            </p>
          </div>

          {doc.sections.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-6 space-y-4">
              <h2 className="font-display text-2xl font-bold text-navy">{s.title}</h2>
              {s.blocks.map((b, i) =>
                s.id === 'errors' && b.kind === 'table' ? (
                  <ErrorTable key={i} b={b} />
                ) : (
                  <Block key={i} b={b} />
                ),
              )}
              {s.endpoints?.map((ep) => (
                <Endpoint key={ep.id} ep={ep} errorsLabel={doc.labels.errors} />
              ))}
            </section>
          ))}
        </main>
      </div>
    </div>
  )
}

/** The error table, with an anchor per code (each endpoint's error list links to it). */
function ErrorTable({ b }: { b: Extract<DocBlock, { kind: 'table' }> }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-background text-xs uppercase tracking-wide text-muted">
          <tr>
            {b.head.map((h, i) => (
              <th key={i} className="px-3 py-2 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.rows.map((r, i) => (
            <tr key={i} id={`error-${r[0].replace(/`/g, '')}`} className="scroll-mt-6 border-t border-border align-top">
              <td className="whitespace-nowrap px-3 py-2">
                <Inline text={r[0]} />
              </td>
              <td className="px-3 py-2 font-mono">{r[1]}</td>
              <td className="px-3 py-2 text-text-secondary">
                <Inline text={r[2]} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
