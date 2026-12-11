/**
 * An answer's text split into what the chat draws: paragraphs, numbered
 * steps and bullets (src/components/assistant/AnswerText.tsx). Pure.
 */

export type Block = { kind: 'p'; lines: string[] } | { kind: 'ol' | 'ul'; items: string[] }

const OL = /^\s*\d+[.)]\s+/
const UL = /^\s*[-•*]\s+/

export function answerBlocks(text: string): Block[] {
  const blocks: Block[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd()
    const last = blocks[blocks.length - 1]
    if (!line.trim()) {
      if (last && !(last.kind === 'p' && last.lines.length === 0)) blocks.push({ kind: 'p', lines: [] })
      continue
    }
    const kind = OL.test(line) ? 'ol' : UL.test(line) ? 'ul' : 'p'
    if (kind === 'p') {
      // A plain line right under a list item belongs to that item.
      if (last && last.kind !== 'p' && /^\s+\S/.test(raw)) last.items[last.items.length - 1] += ` ${line.trim()}`
      else if (last?.kind === 'p') last.lines.push(line.replace(/^#+\s*/, ''))
      else blocks.push({ kind: 'p', lines: [line.replace(/^#+\s*/, '')] })
    } else {
      const item = line.replace(kind === 'ol' ? OL : UL, '')
      if (last?.kind === kind) last.items.push(item)
      else blocks.push({ kind, items: [item] })
    }
  }
  return blocks.filter((b) => (b.kind === 'p' ? b.lines.length > 0 : b.items.length > 0))
}
