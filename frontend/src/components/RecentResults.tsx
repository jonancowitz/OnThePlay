import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { minPlayersOf, sourceLabel, sourceMatch, type MatchupGroup } from '../lib'
import { useFilters } from '../state'
import {
  MIN_PLAYER_STEPS,
  type Appearance,
  type AppearancesIndex,
  type EventSize,
  type PlacementFilter,
  type View,
} from '../types'
import Panel from './Panel'
import ResultEventFlags from './ResultEventFlags'

const PLACEMENTS: PlacementFilter[] = ['all', 'win', 'top4', 'top8', 'top16', 'top32', 'unpublished']
const SIZES: EventSize[] = ['all', ...MIN_PLAYER_STEPS.map((n) => `${n}plus` as EventSize)]

const PLACEMENT_MAX: Record<Exclude<PlacementFilter, 'all' | 'unpublished'>, number> = {
  win: 1,
  top4: 4,
  top8: 8,
  top16: 16,
  top32: 32,
}

function pick<T extends string>(value: string | null, allowed: T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

function placementLabel(value: PlacementFilter): string {
  if (value === 'all') return 'All finishes'
  if (value === 'win') return '1st place'
  if (value === 'unpublished') return 'Standing not published'
  return `Top ${PLACEMENT_MAX[value]}`
}

function finishText(standing: number | null): string {
  return standing === null ? 'Standing not published' : `#${standing}`
}

function recordText(row: Appearance): string {
  if (row.record) return row.record
  if (row.wins === null && row.losses === null && row.draws === null) return 'Record not published'
  return `${row.wins ?? 0}-${row.losses ?? 0}-${row.draws ?? 0}`
}

function playerCountText(count: number | null): string {
  return count === null ? 'Player count not published' : count.toLocaleString()
}

function matchesPlacement(row: Appearance, place: PlacementFilter): boolean {
  if (place === 'all') return true
  if (place === 'unpublished') return row.standing === null
  if (row.standing === null) return false
  return row.standing <= PLACEMENT_MAX[place]
}

export default function RecentResults({
  archetypeId,
  data,
  flagsByEvent,
  flagError,
}: {
  archetypeId: string
  data: View
  flagsByEvent: Map<number, MatchupGroup[]>
  flagError: string | null
}) {
  const { filters, setFilter } = useFilters()
  const [params, setParams] = useSearchParams()
  const place = pick(params.get('place'), PLACEMENTS, 'all')
  const [index, setIndex] = useState<AppearancesIndex | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${import.meta.env.BASE_URL}data/appearances.json`, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<AppearancesIndex>
      })
      .then(setIndex)
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e))
      })
    return () => ctrl.abort()
  }, [])

  const setPlace = (value: PlacementFilter) => {
    setParams(
      (prev) => {
        const hash = window.location.hash
        const live = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : ''
        const next = new URLSearchParams(live || prev)
        if (value === 'all') next.delete('place')
        else next.set('place', value)
        return next
      },
      { replace: true },
    )
  }

  const since = data.block.window?.since
  const until = data.block.window?.until
  const minPlayers = minPlayersOf(filters.size)

  const scoped = useMemo(() => {
    const rows = index?.by_archetype[archetypeId] ?? []
    return rows.filter((row) => {
      if (since && (!row.date || row.date < since)) return false
      if (until && (!row.date || row.date > until)) return false
      if (!sourceMatch(row.source, filters.source)) return false
      if (minPlayers) {
        if (row.player_count === null || row.player_count < minPlayers) return false
      }
      return true
    })
  }, [index, archetypeId, since, until, filters.source, minPlayers])

  const missingStanding = scoped.filter((row) => row.standing === null).length
  const missingRecord = scoped.filter((row) => row.record === null && row.wins === null && row.losses === null && row.draws === null).length
  const missingPlayers = scoped.filter((row) => row.player_count === null).length
  const hiddenForStanding = place !== 'all' && place !== 'unpublished' ? scoped.filter((row) => row.standing === null).length : 0
  const hiddenForSize =
    minPlayers === null ? 0 : (index?.by_archetype[archetypeId] ?? []).filter((row) => {
      if (since && (!row.date || row.date < since)) return false
      if (until && (!row.date || row.date > until)) return false
      if (!sourceMatch(row.source, filters.source)) return false
      return row.player_count === null
    }).length

  const rows = useMemo(() => scoped.filter((row) => matchesPlacement(row, place)), [scoped, place])

  const subtitle = (
    <>
      Every stored appearance of this deck in the current time window and source, not a short sample.
      Tournament size uses the event&apos;s published player count. Placement uses the stored standing.
      Missing fields are labeled; finishes are never inferred from a record.
      A red flag marks an event where this deck&apos;s best matchups were over-represented.
      A green flag marks an event where its worst matchups were over-represented.
      Flags use the same pairing rule as the flagged-events section and do not depend on standing or top-8 finish.
    </>
  )

  return (
    <Panel id="section-recent-results" title="Recent results" subtitle={subtitle}>
      <div className="mb-3 flex flex-wrap items-end gap-x-6 gap-y-3" data-testid="results-filters">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-dim">Tournament size (player count)</span>
          <select
            data-testid="results-size-filter"
            aria-label="Tournament size (player count)"
            value={filters.size}
            onChange={(e) => setFilter('size', e.target.value as EventSize)}
            className="rounded-full border border-line bg-panel-2 px-3 py-1.5 text-sm text-ink"
          >
            {SIZES.map((size) => (
              <option key={size} value={size}>
                {size === 'all' ? 'All player counts' : `${size.replace('plus', '')}+ players`}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-dim">Deck placement</span>
          <select
            data-testid="results-place-filter"
            aria-label="Deck placement"
            value={place}
            onChange={(e) => setPlace(e.target.value as PlacementFilter)}
            className="rounded-full border border-line bg-panel-2 px-3 py-1.5 text-sm text-ink"
          >
            {PLACEMENTS.map((value) => (
              <option key={value} value={value}>
                {placementLabel(value)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <p role="alert" className="text-sm text-bad" data-testid="results-error">
          Could not load stored results (<code>data/appearances.json</code>: {error}).
        </p>
      )}
      {flagError && (
        <p role="alert" className="mb-2 text-sm text-bad" data-testid="results-flag-error">
          Could not check event matchup flags ({flagError}).
        </p>
      )}
      {!error && !index && <p className="text-sm text-dim">Loading recent results…</p>}

      {index && (
        <>
          <p className="mb-2 text-xs text-dim" data-testid="results-count">
            {rows.length.toLocaleString()} {rows.length === 1 ? 'appearance' : 'appearances'}
            {since && until ? ` · ${since} to ${until}` : ''}
            {filters.source !== 'all' ? ` · ${filters.source === 'mtgo' ? 'MTGO' : 'Paper'}` : ''}
            {minPlayers ? ` · ${minPlayers}+ players` : ''}
            {place !== 'all' ? ` · ${placementLabel(place)}` : ''}
          </p>
          {(missingStanding > 0 || missingRecord > 0 || missingPlayers > 0 || hiddenForStanding > 0 || hiddenForSize > 0) && (
            <p className="mb-2 text-xs text-dim" data-testid="results-gaps">
              {missingStanding > 0 && `${missingStanding.toLocaleString()} of these lists have no published standing. `}
              {missingRecord > 0 && `${missingRecord.toLocaleString()} have no published record. `}
              {hiddenForStanding > 0 &&
                `${hiddenForStanding.toLocaleString()} ${hiddenForStanding === 1 ? 'list is' : 'lists are'} left out of this placement filter because standing was not published. `}
              {hiddenForSize > 0 &&
                `${hiddenForSize.toLocaleString()} ${hiddenForSize === 1 ? 'list is' : 'lists are'} left out of this size filter because player count was not published.`}
            </p>
          )}
          <div className="flex flex-col gap-2 md:hidden" data-testid="results-cards">
            {rows.map((row) => (
              <article key={`${row.event_id}-${row.decklist_id}`} className="rounded-2xl border border-line bg-panel-2/40 px-3 py-2 text-sm" data-testid="results-row" data-event-id={row.event_id}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{row.player || 'Player not published'}</span>
                  <span className={`tabular-nums ${row.standing === null ? 'text-dim' : ''}`}>{finishText(row.standing)}</span>
                </div>
                <div className="mt-1 text-xs text-dim">
                  {row.date ?? 'Date not published'}
                  {' · '}
                  {row.source ? sourceLabel(row.source) : 'Source not published'}
                  {' · '}
                  {playerCountText(row.player_count)}
                  {row.player_count === null ? '' : ' players'}
                  {' · '}
                  {recordText(row)}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {row.event_name ? (
                    <Link
                      to={{ pathname: `/event/${row.event_id}`, search: params.toString() ? `?${params.toString()}` : '' }}
                      className="font-medium text-accent hover:underline"
                    >
                      {row.event_name}
                    </Link>
                  ) : (
                    <span className="text-dim">Event name not published</span>
                  )}
                  <ResultEventFlags groups={flagsByEvent.get(row.event_id)} />
                </div>
              </article>
            ))}
            {rows.length === 0 && (
              <div role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-center text-sm text-dim">
                No stored appearances match these filters.
              </div>
            )}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm" data-testid="results-table">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-dim">
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Event</th>
                  <th className="px-3 py-2 font-medium">Source</th>
                  <th className="px-3 py-2 font-medium">Players</th>
                  <th className="px-3 py-2 font-medium">Player</th>
                  <th className="px-3 py-2 font-medium">Finish</th>
                  <th className="px-3 py-2 font-medium">Record</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.event_id}-${row.decklist_id}`} className="border-b border-line/60" data-testid="results-row" data-event-id={row.event_id}>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-dim">{row.date ?? 'Date not published'}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {row.event_name ? (
                          <Link
                            to={{ pathname: `/event/${row.event_id}`, search: params.toString() ? `?${params.toString()}` : '' }}
                            className="font-medium text-accent hover:underline"
                          >
                            {row.event_name}
                          </Link>
                        ) : (
                          <span className="text-dim">Event name not published</span>
                        )}
                        <ResultEventFlags groups={flagsByEvent.get(row.event_id)} />
                      </div>
                    </td>
                    <td className="px-3 py-2">{row.source ? sourceLabel(row.source) : 'Source not published'}</td>
                    <td className="px-3 py-2 tabular-nums">{playerCountText(row.player_count)}</td>
                    <td className="px-3 py-2">{row.player || 'Player not published'}</td>
                    <td className={`px-3 py-2 tabular-nums ${row.standing === null ? 'text-dim' : ''}`}>{finishText(row.standing)}</td>
                    <td className={`px-3 py-2 tabular-nums ${row.record ? '' : 'text-dim'}`}>{recordText(row)}</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-4">
                      <div role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-center text-sm text-dim">
                        No stored appearances match these filters.
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  )
}
