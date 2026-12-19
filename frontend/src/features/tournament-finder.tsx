/**
 * Feature: tournament finder
 * Search, pairings filter, and sort for the tournament list.
 * Remove: delete this file and the finder wiring in Events.tsx.
 */
import { useSearchParams } from 'react-router-dom'
import type { EventIndexRow } from '../types'

export function useTournamentFinder() {
  const [params, setParams] = useSearchParams()
  const query = params.get('eventq') ?? ''
  const pairings = (['all', 'pairings', 'lists'] as PairingFilter[]).includes(params.get('pairings') as PairingFilter)
    ? (params.get('pairings') as PairingFilter)
    : 'all'
  const sort = (['date', 'players', 'name'] as EventSort[]).includes(params.get('esort') as EventSort)
    ? (params.get('esort') as EventSort)
    : 'date'
  const update = (key: string, value: string, fallback: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (!value || value === fallback) next.delete(key)
        else next.set(key, value)
        return next
      },
      { replace: true },
    )
  return {
    query,
    pairings,
    sort,
    setQuery: (value: string) => update('eventq', value, ''),
    setPairings: (value: PairingFilter) => update('pairings', value, 'all'),
    setSort: (value: EventSort) => update('esort', value, 'date'),
  }
}

export type PairingFilter = 'all' | 'pairings' | 'lists'
export type EventSort = 'date' | 'players' | 'name'

export function filterAndSortEvents(
  rows: EventIndexRow[],
  query: string,
  pairings: PairingFilter,
  sort: EventSort,
): EventIndexRow[] {
  const q = query.trim().toLowerCase()
  const filtered = rows.filter((e) => {
    if (pairings === 'pairings' && !e.has_pairings) return false
    if (pairings === 'lists' && e.has_pairings) return false
    if (!q) return true
    return e.name.toLowerCase().includes(q) || e.source.toLowerCase().includes(q) || e.date.includes(q)
  })
  return [...filtered].sort((a, b) => {
    if (sort === 'players') return b.player_count - a.player_count || b.date.localeCompare(a.date)
    if (sort === 'name') return a.name.localeCompare(b.name) || b.date.localeCompare(a.date)
    return b.date.localeCompare(a.date) || b.player_count - a.player_count
  })
}

export default function TournamentFinder({
  query,
  pairings,
  sort,
  onQuery,
  onPairings,
  onSort,
}: {
  query: string
  pairings: PairingFilter
  sort: EventSort
  onQuery: (value: string) => void
  onPairings: (value: PairingFilter) => void
  onSort: (value: EventSort) => void
}) {
  return (
    <div className="mt-3 flex flex-wrap items-end gap-3" data-testid="tournament-finder">
      <label className="flex flex-col gap-1 text-xs text-dim">
        Find event
        <input
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Name, source, or date"
          className="w-52 rounded-md border border-line bg-panel-2 px-2 py-1.5 text-sm text-ink placeholder:text-dim/70"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-dim">
        Pairings
        <select
          value={pairings}
          onChange={(e) => onPairings(e.target.value as PairingFilter)}
          className="rounded-md border border-line bg-panel-2 px-2 py-1.5 text-sm text-ink"
        >
          <option value="all">All events</option>
          <option value="pairings">Pairings only</option>
          <option value="lists">Lists only</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-dim">
        Sort
        <select
          value={sort}
          onChange={(e) => onSort(e.target.value as EventSort)}
          className="rounded-md border border-line bg-panel-2 px-2 py-1.5 text-sm text-ink"
        >
          <option value="date">Newest first</option>
          <option value="players">Most players</option>
          <option value="name">Name</option>
        </select>
      </label>
    </div>
  )
}
