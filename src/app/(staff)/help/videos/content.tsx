'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Play, VideoCamera } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  TUTORIAL_TOPICS,
  embedUrl,
  thumbnailUrl,
  tutorialText,
  type TutorialTopic,
  type TutorialVideo,
} from '@/lib/help/tutorials'
import { FOCUS } from '@/lib/ui/ledger'

/**
 * How-to videos (patches/0233). Topic buttons on top; each video shows its
 * picture until pressed, then plays in place (youtube-nocookie: no YouTube
 * cookies before play).
 */
export default function VideosContent({ videos }: { videos: TutorialVideo[] }) {
  const { t, lang } = useI18n()
  const v = t.tutorials
  const [topic, setTopic] = useState<TutorialTopic | 'all'>('all')
  const [playing, setPlaying] = useState<string | null>(null)
  const topics = TUTORIAL_TOPICS.filter((tp) => videos.some((x) => x.topic === tp))
  const shown = topic === 'all' ? videos : videos.filter((x) => x.topic === topic)

  const chip = (id: TutorialTopic | 'all', label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => setTopic(id)}
      aria-pressed={topic === id}
      className={`inline-flex h-10 items-center rounded-full border px-4 text-sm font-semibold ${
        topic === id ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:border-blue'
      } ${FOCUS}`}
    >
      {label}
    </button>
  )

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/help" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-foreground">
        <ArrowLeft size={14} /> {v.back}
      </Link>
      <header className="flex items-start gap-3">
        <VideoCamera size={28} className="mt-1 text-gold" />
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{v.title}</h1>
          <p className="mt-1 text-sm text-muted">{v.subtitle}</p>
        </div>
      </header>

      {videos.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-10 text-center text-sm text-muted">{v.none}</p>
      ) : (
        <>
          <nav className="flex flex-wrap gap-2">
            {chip('all', v.all)}
            {topics.map((tp) => chip(tp, v.topics[tp]))}
          </nav>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((vid) => {
              const txt = tutorialText(vid, lang)
              return (
                <li key={vid.id} className="overflow-hidden rounded-xl border border-border bg-card">
                  <div className="relative aspect-video bg-navy">
                    {playing === vid.id ? (
                      <iframe
                        src={`${embedUrl(vid.youtube_id)}&autoplay=1`}
                        title={txt.title}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        className="absolute inset-0 h-full w-full"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPlaying(vid.id)}
                        aria-label={v.play.replace('{title}', txt.title)}
                        className={`group absolute inset-0 h-full w-full ${FOCUS}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={thumbnailUrl(vid.youtube_id)} alt="" loading="lazy" className="h-full w-full object-cover" />
                        <span className="absolute inset-0 flex items-center justify-center bg-navy/20 transition-colors group-hover:bg-navy/40">
                          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gold text-navy shadow-lg">
                            <Play size={24} weight="fill" />
                          </span>
                        </span>
                      </button>
                    )}
                  </div>
                  <div className="p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{v.topics[vid.topic]}</p>
                    <h2 className="mt-1 font-semibold text-foreground">{txt.title}</h2>
                    {txt.description ? <p className="mt-1 text-sm text-text-secondary">{txt.description}</p> : null}
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}
