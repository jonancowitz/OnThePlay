import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import PageAppendix from '../components/PageAppendix'
import TournamentFinder, { filterAndSortEvents, useTournamentFinder } from '../features/tournament-finder'
import { minPlayersOf, sourceLabel } from '../lib'
import type { EventIndexRow, EventsIndex, Filters } from '../types'

function sourceMatch(eventSource: string, filter: Filters['source']) {
  if (filter === 'all') return true
  if (filter === 'mtgo') return eventSource === 'MTGO'
  return eventSource === 'MELEE' || eventSource === 'TOPDECK' || eventSource === 'CARDSREALM'
}

export default function Events({ filters, since, until }: { filters: Filters; since?: string; until?: string }) {
  const { search } = useLocation()
  const [index, setIndex] = useState<EventsIndex | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { query, pairings, sort, setQuery, setPairings, setSort } = useTournamentFinder()

  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${import.meta.env.BASE_URL}data/events.json`, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<EventsIndex>
      })
      .then(setIndex)
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e))
      })
    return () => ctrl.abort()
  }, [])

  const minPlayers = minPlayersOf(filters.size)
  const rows = useMemo(() => {
    const events = index?.events ?? []
    const matched = events.filter((e: EventIndexRow) => {
      if (since && e.date < since) return false
      if (until && e.date > until) return false
      if (!sourceMatch(e.source, filters.source)) return false
      if (minPlayers && e.player_count < minPlayers) return false
      return true
    })
    return filterAndSortEvents(matched, query, pairings, sort)
  }, [index, since, until, filters.source, minPlayers, query, pairings, sort])

  if (error) {
    return (
      <div role="alert" className="rounded-lg border border-bad/50 bg-bad/10 p-4 text-sm">
        Could not load <code>data/events.json</code> ({error}).
      </div>
    )
  }
  if (!index) return <div className="p-8 text-center text-dim">Loading events…</div>

  return (
    <PageAppendix sections={[{ id: 'section-tournaments', label: 'Tournaments' }]}>
    <section id="section-tournaments" className="appendix-target rounded-xl border border-line bg-panel p-4">
      <h2 className="text-base font-semibold">Tournaments</h2>
      <p className="mt-0.5 text-xs text-dim">
        Open an event to see every player&apos;s full 75. Events with pairings also show that event&apos;s matchup matrix.
        The list follows the current time window, source, and player floor.
      </p>
      <TournamentFinder
        query={query}
        pairings={pairings}
        sort={sort}
        onQuery={setQuery}
        onPairings={setPairings}
        onSort={setSort}
      />
      <p className="mt-2 text-xs text-dim" data-testid="event-count">
        {rows.length.toLocaleString()} {rows.length === 1 ? 'event' : 'events'}
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm" data-testid="event-table">
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-dim">
              <th className="px-3 py-2 font-medium">Date</th>
              <th className="px-3 py-2 font-medium">Event</th>
              <th className="px-3 py-2 font-medium">Source</th>
              <th className="px-3 py-2 font-medium">Players</th>
              <th className="px-3 py-2 font-medium">Pairings</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className="border-b border-line/60 hover:bg-panel-2/60">
                <td className="px-3 py-2 tabular-nums text-dim">{e.date}</td>
                <td className="px-3 py-2">
                  <Link to={{ pathname: `/event/${e.id}`, search }} className="font-medium text-accent hover:underline">
                    {e.name}
                  </Link>
                </td>
                <td className="px-3 py-2">{sourceLabel(e.source)}</td>
                <td className="px-3 py-2 tabular-nums">{e.player_count}</td>
                <td className="px-3 py-2">{e.has_pairings ? 'Yes' : 'Lists only'}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-dim">
                  No events match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
    </PageAppendix>
  )
}
