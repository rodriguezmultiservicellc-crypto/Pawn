import type { ReactNode } from 'react'
import { answerBlocks } from '@/lib/assistant/answer-blocks'

/**
 * An answer's text as the assistant writes it: paragraphs, numbered steps,
 * bullets and **bold** button names. Drawn as React elements — never as
 * HTML — so nothing the model (or a record it quoted) wrote can run.
 */

function inline(text: string, key: string): ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      <strong key={`${key}-${i}`} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    ),
  )
}

export function AnswerText({ text }: { text: string }) {
  return (
    <div className="space-y-2">
      {answerBlocks(text).map((b, i) =>
        b.kind === 'p' ? (
          <p key={i}>
            {b.lines.map((l, j) => (
              <span key={j}>
                {j > 0 ? <br /> : null}
                {inline(l, `${i}-${j}`)}
              </span>
            ))}
          </p>
        ) : b.kind === 'ol' ? (
          <ol key={i} className="list-decimal space-y-1 pl-5">
            {b.items.map((it, j) => (
              <li key={j}>{inline(it, `${i}-${j}`)}</li>
            ))}
          </ol>
        ) : (
          <ul key={i} className="list-disc space-y-1 pl-5">
            {b.items.map((it, j) => (
              <li key={j}>{inline(it, `${i}-${j}`)}</li>
            ))}
          </ul>
        ),
      )}
    </div>
  )
}
