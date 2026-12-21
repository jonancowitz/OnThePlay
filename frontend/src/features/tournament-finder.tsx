/**
 * Feature: tournament finder
 * Search, pairings filter, and sort for the tournament list.
 * Remove: delete this file and the finder wiring in Events.tsx.
 */
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { EventIndexRow } from '../types'

export function useTournamentFinder() {
  const [params, setParams] = useSearchParams()
  const urlQuery = params.get('eventq') ?? ''
  const [query, setQueryState] = useState(urlQuery)
  const ignoreUrlQuery = useRef(false)
  const urlTimer = useRef<number | null>(null)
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

  useEffect(() => {
    if (ignoreUrlQuery.current) {
      if (urlQuery === query) ignoreUrlQuery.current = false
      return
    }
    setQueryState(urlQuery)
  }, [urlQuery, query])

  useEffect(() => () => {
    if (urlTimer.current !== null) window.clearTimeout(urlTimer.current)
  }, [])

  const writeQuery = (value: string) => {
    if (urlTimer.current !== null) window.clearTimeout(urlTimer.current)
    urlTimer.current = window.setTimeout(() => {
      urlTimer.current = null
      update('eventq', value, '')
    }, 200)
  }

  return {
    query,
    pairings,
    sort,
    setQuery: (value: string) => {
      ignoreUrlQuery.current = true
      setQueryState(value)
      writeQuery(value)
    },
    setPairings: (value: PairingFilter) => update('pairings', value, 'all'),
    setSort: (value: EventSort) => update('esort', value, 'date'),
    clear: () => {
      if (urlTimer.current !== null) window.clearTimeout(urlTimer.current)
      urlTimer.current = null
      ignoreUrlQuery.current = true
      setQueryState('')
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.delete('eventq')
          next.delete('pairings')
          next.delete('esort')
          return next
        },
        { replace: true },
      )
    },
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
  onClear,
}: {
  query: string
  pairings: PairingFilter
  sort: EventSort
  onQuery: (value: string) => void
  onPairings: (value: PairingFilter) => void
  onSort: (value: EventSort) => void
  onClear: () => void
}) {
  const filtered = Boolean(query.trim()) || pairings !== 'all' || sort !== 'date'
  return (
    <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end" data-testid="tournament-finder">
      <label className="flex min-w-0 w-full flex-col gap-1 sm:w-auto">
        <span className="text-[11px] font-medium uppercase tracking-wider text-dim">Find event</span>
        <input
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Name, source, or date"
          className="w-full rounded-full border border-line bg-panel-2 px-3 py-1.5 text-sm text-ink placeholder:text-dim/70 sm:w-56"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium uppercase tracking-wider text-dim">Pairings</span>
        <select
          value={pairings}
          onChange={(e) => onPairings(e.target.value as PairingFilter)}
          className="rounded-full border border-line bg-panel-2 px-3 py-1.5 text-sm text-ink"
        >
          <option value="all">All events</option>
          <option value="pairings">Pairings only</option>
          <option value="lists">Lists only</option>
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium uppercase tracking-wider text-dim">Sort</span>
        <select
          value={sort}
          onChange={(e) => onSort(e.target.value as EventSort)}
          className="rounded-full border border-line bg-panel-2 px-3 py-1.5 text-sm text-ink"
        >
          <option value="date">Newest first</option>
          <option value="players">Most players</option>
          <option value="name">Name</option>
        </select>
      </label>
      {filtered && (
        <button
          type="button"
          data-testid="event-finder-clear"
          onClick={onClear}
          className="rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs font-medium text-ink hover:border-accent"
        >
          Clear search
        </button>
      )}
    </div>
  )
}
