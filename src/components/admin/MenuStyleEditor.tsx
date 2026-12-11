'use client'

import { useState, useTransition } from 'react'
import { Check } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  DEFAULT_MENU_STYLE,
  DEFAULT_MENU_THEME_ID,
  MENU_FONTS,
  MENU_THEMES,
  MIN_CONTRAST,
  contrastRatio,
  menuStyleProblems,
  mutedContrast,
  sameStyle,
  themeOf,
  type MenuFontId,
  type MenuStyle,
} from '@/lib/nav/menu-style'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'

export type MenuStyleSaveResult =
  | { ok: true; style: MenuStyle }
  | { ok: false; error: 'invalid' | 'not_found' | 'failed' | 'unreadable' }

/**
 * Admin > Tenants > Menu / Store types: the side menu's colors and font
 * (patches/0231). A theme to start from, then any of the three colors and a
 * font from the list. The menu preview next to it draws `value` live (the
 * parent passes it to MenuEditor). What cannot be read is shown and cannot be
 * saved; the server checks it again (cleanMenuStyle).
 */
export function MenuStyleEditor({
  value,
  onChange,
  onSave,
  preview,
}: {
  value: MenuStyle
  onChange: (s: MenuStyle) => void
  /** Missing = the store follows its type: shown, not editable. */
  onSave?: (s: MenuStyle) => Promise<MenuStyleSaveResult>
  /** The menu drawn with this style, shown beside the controls. */
  preview?: React.ReactNode
}) {
  const { t } = useI18n()
  const st = t.admin.menuStyle
  const [saved, setSaved] = useState<MenuStyle>(value)
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const readOnly = !onSave
  const problems = menuStyleProblems(value)
  const dirty = !sameStyle(value, saved)
  const theme = themeOf(value)

  const set = (patch: Partial<MenuStyle>) => {
    setMsg(null)
    onChange({ ...value, ...patch })
  }

  const save = () => {
    if (!onSave) return
    setMsg(null)
    start(async () => {
      const r = await onSave(value)
      if (!r.ok) {
        setMsg({ ok: false, text: st.errors[r.error] })
        return
      }
      setSaved(r.style)
      onChange(r.style)
      setMsg({ ok: true, text: st.saved })
    })
  }

  const colorField = (key: 'bg' | 'text' | 'active', label: string, ratio: number, min: number) => {
    const bad = ratio < min
    return (
      <div>
        <span className={`mb-1 block ${LABEL}`}>{label}</span>
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={value[key]}
            disabled={readOnly || pending}
            onChange={(e) => set({ [key]: e.target.value.toLowerCase() } as Partial<MenuStyle>)}
            aria-label={label}
            className={`h-11 w-14 cursor-pointer rounded-md border border-border bg-card p-1 ${FOCUS}`}
          />
          <input
            value={value[key]}
            disabled={readOnly || pending}
            maxLength={7}
            onChange={(e) => {
              const v = e.target.value.trim().toLowerCase()
              if (/^#[0-9a-f]{6}$/.test(v)) set({ [key]: v } as Partial<MenuStyle>)
            }}
            aria-label={`${label} (hex)`}
            className={`${INPUT} w-28 font-mono`}
          />
        </div>
        {key !== 'bg' ? (
          <p className={`mt-1 font-mono text-[11px] ${bad ? 'font-semibold text-danger' : 'text-muted'}`}>
            {st.contrast.replace('{ratio}', ratio.toFixed(1)).replace('{min}', String(min))}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <section className="grid gap-6 lg:grid-cols-[1fr_auto]">
      <div className="min-w-0 space-y-5">
      <div className="max-w-3xl">
        <h2 className="font-display text-xl font-bold text-foreground">{st.title}</h2>
        <p className="mt-1 text-sm text-text-secondary">{readOnly ? st.followsType : st.intro}</p>
      </div>

      <div>
        <span className={`mb-2 block ${LABEL}`}>{st.themes}</span>
        <div className="flex flex-wrap gap-2">
          {MENU_THEMES.map((th) => {
            const on = theme === th.id
            return (
              <button
                key={th.id}
                type="button"
                disabled={readOnly || pending}
                onClick={() => set({ ...th.style })}
                aria-pressed={on}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold ${
                  on ? 'border-navy ring-2 ring-navy/30' : 'border-border hover:border-blue'
                } bg-card text-foreground disabled:opacity-60 ${FOCUS}`}
              >
                <span
                  aria-hidden
                  className="flex h-7 w-10 items-center justify-center rounded-md text-[11px] font-bold"
                  style={{ background: th.style.bg, color: th.style.active }}
                >
                  Aa
                </span>
                {st.themeNames[th.id]}
                {on ? <Check size={14} weight="bold" /> : null}
              </button>
            )
          })}
        </div>
        {theme === null ? <p className="mt-2 text-xs text-muted">{st.custom}</p> : null}
      </div>

      <div className="grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-3">
        {colorField('bg', st.bg, 0, 0)}
        {colorField('text', st.text, contrastRatio(value.text, value.bg), MIN_CONTRAST.text)}
        {colorField('active', st.active, contrastRatio(value.active, value.bg), MIN_CONTRAST.active)}
      </div>

      <label className="block max-w-sm">
        <span className={`mb-1 block ${LABEL}`}>{st.font}</span>
        <select
          value={value.font}
          disabled={readOnly || pending}
          onChange={(e) => set({ font: e.target.value as MenuFontId })}
          className={INPUT}
          style={{ fontFamily: MENU_FONTS.find((f) => f.id === value.font)?.css }}
        >
          {MENU_FONTS.map((f) => (
            <option key={f.id} value={f.id} style={{ fontFamily: f.css }}>
              {f.label}
            </option>
          ))}
        </select>
      </label>

      {problems.length > 0 ? (
        <ul className="max-w-3xl space-y-1 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">
          {problems.map((p) => (
            <li key={p}>
              {st.problems[p]}
              {p === 'muted'
                ? ` (${mutedContrast(value).toFixed(1)} / ${MIN_CONTRAST.muted})`
                : ''}
            </li>
          ))}
        </ul>
      ) : null}

      {readOnly ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={save}
            disabled={pending || !dirty || problems.length > 0}
            className={`${PRIMARY_BTN} h-11`}
          >
            {pending ? st.saving : st.save}
          </button>
          <button
            type="button"
            onClick={() => set({ ...saved })}
            disabled={pending || !dirty}
            className={OUTLINE_BTN}
          >
            {st.undo}
          </button>
          <button
            type="button"
            onClick={() => set({ ...DEFAULT_MENU_STYLE })}
            disabled={pending || sameStyle(value, DEFAULT_MENU_STYLE)}
            className={OUTLINE_BTN}
          >
            {st.reset.replace('{theme}', st.themeNames[DEFAULT_MENU_THEME_ID])}
          </button>
          {msg ? (
            <p role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
              {msg.text}
            </p>
          ) : null}
        </div>
      )}
      </div>
      {preview ? <div className="lg:sticky lg:top-4 lg:self-start">{preview}</div> : null}
    </section>
  )
}
