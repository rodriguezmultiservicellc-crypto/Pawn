// src/app/(staff)/settings/integrations/google-reviews/content.tsx
'use client'

import { useActionState, useState, startTransition } from 'react'
import Link from 'next/link'
import {
  CheckCircle,
  Warning,
  Circle,
  EyeSlash,
  Eye,
  Star,
  MagnifyingGlass,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { ShopProfileGap } from '@/lib/google-reviews/place-query'
import {
  updateGoogleReviewsSettingsAction,
  testGoogleReviewsConnectionAction,
  toggleHideReviewAction,
  findGooglePlaceAction,
  type UpdateGoogleReviewsSettingsState,
  type TestConnectionState,
  type ToggleHideReviewState,
  type FindPlaceState,
} from './actions'

export type GoogleReviewsSettingsReview = {
  time: number
  authorName: string
  rating: number
  text: string | null
  hidden: boolean
}

export type GoogleReviewsSettingsView = {
  placeId: string
  /** What Settings > General lacks for "Find my shop"; empty = ready. */
  profileGaps: ShopProfileGap[]
  apiKeyConfigured: boolean
  minStarFloor: number
  cache: {
    rating: number | null
    totalReviewCount: number | null
    fetchedAt: string
    lastError: string | null
    lastErrorAt: string | null
  } | null
  reviews: GoogleReviewsSettingsReview[]
}

const initialState: UpdateGoogleReviewsSettingsState = {}
const initialTestState: TestConnectionState = {}
const initialToggleState: ToggleHideReviewState = {}

export default function GoogleReviewsSettingsContent({
  view,
}: {
  view: GoogleReviewsSettingsView
}) {
  const [state, formAction, pending] = useActionState(
    updateGoogleReviewsSettingsAction,
    initialState,
  )
  const [testState, testAction, testing] = useActionState(
    testGoogleReviewsConnectionAction,
    initialTestState,
  )

  const [showAdvanced, setShowAdvanced] = useState(view.apiKeyConfigured)

  return (
    <div className="mx-auto w-full max-w-[640px] px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-[-0.01em] text-foreground">
        Google Reviews
      </h1>
      <p className="mt-1 text-sm text-muted">
        Show your Google rating and recent reviews on your public landing page.
      </p>

      <div className="mt-6">
        <StatusChip view={view} />
      </div>

      <form action={formAction} className="mt-6 space-y-6">
        <PlaceIdField
          initial={view.placeId}
          profileGaps={view.profileGaps}
          error={state.fieldErrors?.['google_place_id']}
        />

        <SelectField
          label="Hide reviews below"
          name="google_reviews_min_star_floor"
          defaultValue={String(view.minStarFloor)}
          help="Reviews under this rating won't show on your landing page. Aggregate rating is unaffected."
          options={[
            { value: '1', label: '1 ★' },
            { value: '2', label: '2 ★' },
            { value: '3', label: '3 ★' },
            { value: '4', label: '4 ★' },
            { value: '5', label: '5 ★' },
          ]}
          fieldErrors={state.fieldErrors}
        />

        <button
          type="button"
          onClick={() => setShowAdvanced((s) => !s)}
          className="text-sm font-medium text-gold hover:underline"
        >
          Advanced (optional) {showAdvanced ? '▴' : '▾'}
        </button>

        {showAdvanced ? (
          <ApiKeySecretField
            name="google_places_api_key"
            isSet={view.apiKeyConfigured}
            error={state.fieldErrors?.['google_places_api_key']}
          />
        ) : null}

        {state.error && state.error !== 'validation_failed' ? (
          <p className="text-sm text-danger">{state.error}</p>
        ) : null}

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-gold px-4 py-2 text-sm font-semibold text-navy hover:bg-gold/90 disabled:opacity-50"
          >
            {pending ? 'Save…' : 'Save'}
          </button>

          {state.ok ? (
            <span className="text-sm text-success">Saved</span>
          ) : null}
        </div>
      </form>

      <div className="mt-8 border-t border-border pt-6">
        <form action={testAction}>
          <button
            type="submit"
            disabled={testing || !view.placeId}
            className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-background disabled:opacity-50"
          >
            {testing ? 'Test connection…' : 'Test connection'}
          </button>
        </form>

        {testState.ok ? (
          <p className="mt-3 inline-flex items-center gap-2 text-sm text-success">
            <CheckCircle size={16} weight="fill" />
            Synced — {testState.rating ?? '—'} ★ · {testState.totalReviewCount ?? 0} reviews
          </p>
        ) : testState.error ? (
          <p className="mt-3 inline-flex items-center gap-2 text-sm text-danger">
            <Warning size={16} weight="fill" />
            Failed: {testState.error}
          </p>
        ) : null}
      </div>

      {view.reviews.length > 0 ? (
        <div className="mt-8 border-t border-border pt-6">
          <h2 className="text-base font-semibold tracking-[-0.01em] text-foreground">
            Cached reviews
          </h2>
          <p className="mt-1 text-sm text-muted">
            Hide an individual review without changing the star floor. Hidden
            reviews still count in the aggregate rating Google shows.
          </p>
          <ul className="mt-4 space-y-3">
            {view.reviews.map((review) => (
              <ReviewRow key={review.time} review={review} />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

const initialFindState: FindPlaceState = {}

/**
 * Place ID with "Find my shop": searches Google with the shop's name and
 * address, shows up to 3 matches, and fills the field only when the owner
 * picks one. Saving is still the form's Save button. Manual paste and the
 * Place ID Finder link stay as the fallback.
 */
function PlaceIdField({
  initial,
  profileGaps,
  error,
}: {
  initial: string
  profileGaps: ShopProfileGap[]
  error?: string
}) {
  const { t } = useI18n()
  const g = t.googlePlaceFinder
  const [value, setValue] = useState(initial)
  const [picked, setPicked] = useState<string | null>(null)
  const [found, findAction, finding] = useActionState(findGooglePlaceAction, initialFindState)
  const blocked = profileGaps.length > 0

  const gapText = (gap: ShopProfileGap) =>
    gap === 'name' ? g.gapName : gap === 'address' ? g.gapAddress : g.gapCityOrZip

  const errorText = (e: string) =>
    e === 'rate_limited'
      ? g.errRateLimited
      : e === 'no_api_key'
        ? g.errNoApiKey
        : e === 'permission_denied'
          ? g.errNotEnabled
          : g.errGoogle.replace('{error}', e)

  return (
    <div>
      <label className="block">
        <span className="block text-sm font-medium text-foreground">{g.label}</span>
        <div className="mt-2 flex gap-2">
          <input
            type="text"
            name="google_place_id"
            value={value}
            onChange={(e) => {
              setValue(e.target.value)
              setPicked(null)
            }}
            className="block w-full min-w-0 flex-1 rounded-xl border border-border bg-card px-3 py-2 font-mono text-sm text-foreground focus:border-gold focus:outline-none"
          />
          <button
            type="button"
            disabled={blocked || finding}
            onClick={() => startTransition(() => findAction(new FormData()))}
            className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-background disabled:opacity-50"
          >
            <MagnifyingGlass size={14} weight="bold" />
            {finding ? g.finding : g.find}
          </button>
        </div>
      </label>

      <p className="mt-2 text-xs text-muted">
        {g.help}{' '}
        <a
          href="https://developers.google.com/maps/documentation/javascript/examples/places-placeid-finder"
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue hover:underline"
        >
          {g.finderLink}
        </a>
      </p>
      {error ? <p className="mt-1 text-xs text-danger">{error}</p> : null}

      {blocked ? (
        <p className="mt-2 text-xs text-warning">
          {g.profileIncomplete.replace('{missing}', profileGaps.map(gapText).join(', '))}{' '}
          <Link href="/settings/general" className="text-blue hover:underline">
            {g.profileLink}
          </Link>
        </p>
      ) : null}

      {found.error === 'no_match' || found.error === 'profile_incomplete' ? (
        <p className="mt-3 text-sm text-muted">
          {g.noMatch}{' '}
          <Link href="/settings/general" className="text-blue hover:underline">
            {g.profileLink}
          </Link>
        </p>
      ) : found.error ? (
        <p className="mt-3 inline-flex items-start gap-2 text-sm text-danger">
          <Warning size={16} weight="fill" className="mt-0.5 flex-shrink-0" />
          {errorText(found.error)}
        </p>
      ) : null}

      {found.matches && found.matches.length > 0 ? (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-muted">{g.pickPrompt}</p>
          {found.matches.map((m) => {
            const isPicked = picked === m.placeId
            return (
              <div
                key={m.placeId}
                className={`flex items-start justify-between gap-3 rounded-xl border p-3 ${
                  isPicked ? 'border-success bg-success/5' : 'border-border bg-card'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{m.name || '—'}</p>
                  <p className="text-xs text-muted">{m.address}</p>
                  <p className="mt-1 inline-flex items-center gap-1 text-xs text-foreground">
                    <Star size={12} weight="fill" className="text-warning" />
                    {m.rating ?? '—'} ·{' '}
                    {g.reviewCount.replace('{count}', String(m.reviewCount ?? 0))}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setValue(m.placeId)
                    setPicked(m.placeId)
                  }}
                  className={`flex-shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                    isPicked
                      ? 'border border-success text-success'
                      : 'bg-gold text-navy hover:bg-gold-2'
                  }`}
                >
                  {isPicked ? g.picked : g.thisIsMyShop}
                </button>
              </div>
            )
          })}
          {picked ? <p className="text-xs text-success">{g.pickedSaveHint}</p> : null}
        </div>
      ) : null}
    </div>
  )
}

function ReviewRow({ review }: { review: GoogleReviewsSettingsReview }) {
  const [, toggleAction, toggling] = useActionState(
    toggleHideReviewAction,
    initialToggleState,
  )

  return (
    <li
      className={`rounded-lg border border-border p-3 ${
        review.hidden ? 'bg-background opacity-60' : 'bg-card'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <span className="truncate">{review.authorName}</span>
            <span className="inline-flex items-center gap-0.5 text-warning">
              <Star size={12} weight="fill" />
              {review.rating}
            </span>
          </div>
          {review.text ? (
            <p className="mt-1 line-clamp-2 text-sm text-muted">{review.text}</p>
          ) : (
            <p className="mt-1 text-sm italic text-muted">No comment</p>
          )}
        </div>
        <form action={toggleAction} className="flex-shrink-0">
          <input type="hidden" name="time" value={review.time} />
          <input
            type="hidden"
            name="action"
            value={review.hidden ? 'unhide' : 'hide'}
          />
          <button
            type="submit"
            disabled={toggling}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-background disabled:opacity-50"
          >
            {review.hidden ? (
              <>
                <Eye size={12} />
                Unhide
              </>
            ) : (
              <>
                <EyeSlash size={12} />
                Hide
              </>
            )}
          </button>
        </form>
      </div>
    </li>
  )
}

function StatusChip({ view }: { view: GoogleReviewsSettingsView }) {
  if (!view.placeId) {
    return (
      <Chip color="ash" icon={<Circle size={12} weight="fill" />}>
        Not configured
      </Chip>
    )
  }
  if (!view.cache) {
    return (
      <Chip color="ash" icon={<Circle size={12} weight="fill" />}>
        Pending — first sync runs on next visit
      </Chip>
    )
  }
  if (view.cache.lastError) {
    return (
      <Chip color="error" icon={<Warning size={12} weight="fill" />}>
        Last sync failed: {view.cache.lastError}
      </Chip>
    )
  }
  return (
    <Chip color="success" icon={<CheckCircle size={12} weight="fill" />}>
      Connected · last sync {relativeAgo(view.cache.fetchedAt)} ago
    </Chip>
  )
}

function Chip({
  color,
  icon,
  children,
}: {
  color: 'ash' | 'success' | 'error'
  icon: React.ReactNode
  children: React.ReactNode
}) {
  const colorMap = {
    ash: 'border-border bg-background text-muted',
    success: 'border-border bg-background text-success',
    error: 'border-border bg-background text-danger',
  }
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1 text-xs font-medium ${colorMap[color]}`}
    >
      {icon}
      {children}
    </span>
  )
}

function relativeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  if (ms < 60_000) return '<1 min'
  if (ms < 60 * 60 * 1000) return `${Math.floor(ms / 60_000)} min`
  if (ms < 24 * 60 * 60 * 1000) return `${Math.floor(ms / (60 * 60 * 1000))}h`
  return `${Math.floor(ms / (24 * 60 * 60 * 1000))}d`
}

function ApiKeySecretField({
  name,
  isSet,
  error,
}: {
  name: string
  isSet: boolean
  error?: string
}) {
  const [editing, setEditing] = useState<boolean>(!isSet)
  const [clear, setClear] = useState<boolean>(false)
  const [value, setValue] = useState<string>('')

  return (
    <label className="block">
      <span className="flex items-center justify-between gap-2 text-sm font-medium text-foreground">
        <span>Use my own Google API key</span>
        {isSet ? (
          <span className="text-xs text-success">Configured</span>
        ) : (
          <span className="text-xs text-muted">Not configured</span>
        )}
      </span>
      {editing ? (
        <input
          type="password"
          name={name}
          value={clear ? '__CLEAR__' : value}
          onChange={(e) => {
            setClear(false)
            setValue(e.target.value)
          }}
          placeholder={isSet ? 'Leave blank to keep current key' : ''}
          className="mt-2 block w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-gold focus:outline-none"
        />
      ) : (
        <div className="mt-2 flex items-center gap-2">
          <input
            type="text"
            value="••••••••••••••••"
            readOnly
            className="block flex-1 rounded-lg border border-border bg-background/40 px-3 py-2 text-sm text-muted"
          />
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background hover:text-foreground"
          >
            Update
          </button>
        </div>
      )}
      <p className="mt-2 text-xs text-muted">
        Leave blank to use the platform default. Provide a Places API key here only if you want to bill Google directly.
      </p>
      {editing && isSet ? (
        <button
          type="button"
          onClick={() => setClear(true)}
          className="mt-1 text-xs text-danger hover:underline"
        >
          Clear stored key
        </button>
      ) : null}
      {error ? <p className="mt-1 text-xs text-danger">{error}</p> : null}
    </label>
  )
}

function SelectField({
  label,
  name,
  defaultValue,
  help,
  options,
  fieldErrors,
}: {
  label: string
  name: string
  defaultValue: string
  help: string
  options: { value: string; label: string }[]
  fieldErrors?: Record<string, string>
}) {
  const err = fieldErrors?.[name]
  return (
    <label className="block">
      <span className="block text-sm font-medium text-foreground">{label}</span>
      <select
        name={name}
        defaultValue={defaultValue}
        className="mt-2 block w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-gold focus:outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <p className="mt-2 text-xs text-muted">{help}</p>
      {err ? <p className="mt-1 text-xs text-danger">{err}</p> : null}
    </label>
  )
}
