import { describe, expect, it } from 'vitest'
import { tutorialText, youtubeId, type TutorialVideo } from './tutorials'

describe('youtubeId', () => {
  it('reads every common YouTube link', () => {
    const id = 'dQw4w9WgXcQ'
    for (const s of [
      id,
      `https://www.youtube.com/watch?v=${id}`,
      `https://youtube.com/watch?feature=share&v=${id}&t=30`,
      `youtu.be/${id}?si=abc`,
      `https://m.youtube.com/watch?v=${id}`,
      `https://www.youtube.com/shorts/${id}`,
      `https://www.youtube.com/embed/${id}`,
      `https://www.youtube-nocookie.com/embed/${id}`,
      `https://www.youtube.com/live/${id}`,
    ]) {
      expect([s, youtubeId(s)]).toEqual([s, id])
    }
  })

  it('refuses anything else', () => {
    for (const s of ['', 'hello', 'https://vimeo.com/123', 'https://evil.example/watch?v=dQw4w9WgXcQ', 'https://youtube.com/watch?v=short']) {
      expect([s, youtubeId(s)]).toEqual([s, null])
    }
  })
})

describe('tutorialText', () => {
  const v: TutorialVideo = {
    id: 'x',
    topic: 'pawn',
    title_en: 'Write a pawn ticket',
    title_es: '',
    description_en: 'Step by step.',
    description_es: 'Paso a paso.',
    youtube_id: 'dQw4w9WgXcQ',
    sort_order: 0,
    is_published: true,
  }
  it('uses Spanish when there is some, else English', () => {
    expect(tutorialText(v, 'es')).toEqual({ title: 'Write a pawn ticket', description: 'Paso a paso.' })
    expect(tutorialText(v, 'en')).toEqual({ title: 'Write a pawn ticket', description: 'Step by step.' })
  })
})
