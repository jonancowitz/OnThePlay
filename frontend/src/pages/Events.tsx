import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import PageAppendix from '../components/PageAppendix'
import Panel from '../components/Panel'
import TournamentFinder, { filterAndSortEvents, useTournamentFinder } from '../features/tournament-finder'
import { minPlayersOf, sourceLabel } from '../lib'
import type { EventIndexRow, EventsIndex, Filters } from '../types'

function sourceMatch(eventSource: string, filter: Filters['source']) {
  if (filter === 'all') return true
  if (filter === 'mtgo') return eventSource === 'MTGO'
  return eventSource === 'MELEE' || eventSource === 'TOPDECK' || eventSource === 'CARDSREALM'
}

function pairingsLabel(hasPairings: boolean) {
  return hasPairings ? 'Pairings' : 'Lists only'
}

export default function Events({ filters, since, until }: { filters: Filters; since?: string; until?: string }) {
  const { search } = useLocation()
  const [index, setIndex] = useState<EventsIndex | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { query, pairings, sort, setQuery, setPairings, setSort, clear } = useTournamentFinder()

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

  const finderActive = Boolean(query.trim()) || pairings !== 'all' || sort !== 'date'

  return (
    <PageAppendix sections={[{ id: 'section-tournaments', label: 'Tournaments' }]}>
      <Panel
        id="section-tournaments"
        title="Tournaments"
        subtitle="Open an event to see every player's full 75. Events with pairings also show that event's matchup matrix, and a bracket when the stored rounds form one. The list follows the current time window, source, and player floor."
      >
        <TournamentFinder
          query={query}
          pairings={pairings}
          sort={sort}
          onQuery={setQuery}
          onPairings={setPairings}
          onSort={setSort}
          onClear={clear}
        />
        <p className="mt-2 text-xs text-dim" data-testid="event-count">
          {rows.length.toLocaleString()} {rows.length === 1 ? 'event' : 'events'}
        </p>
        {rows.length === 0 ? (
          <div
            role="status"
            data-testid="event-empty"
            className="mt-3 rounded-xl border border-dashed border-line bg-panel/60 p-6 text-center"
          >
            <h3 className="text-base font-semibold">No events match these filters</h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-dim">
              Try a longer time window, a smaller event size, another source, or clear the event search.
            </p>
            {finderActive && (
              <button
                type="button"
                onClick={clear}
                className="mt-4 rounded-md border border-line bg-panel-2 px-3 py-1.5 text-xs font-medium text-ink hover:border-accent"
              >
                Clear search
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="mt-3 flex flex-col gap-2 md:hidden" data-testid="event-cards">
              {rows.map((e) => (
                <article key={e.id} className="rounded-lg border border-line bg-panel-2/40 px-3 py-2 text-sm">
                  <Link to={{ pathname: `/event/${e.id}`, search }} className="font-medium text-accent hover:underline">
                    {e.name}
                  </Link>
                  <div className="mt-1 text-xs text-dim">
                    {e.date}
                    {' · '}
                    {sourceLabel(e.source)}
                    {' · '}
                    {e.player_count.toLocaleString()} {e.player_count === 1 ? 'player' : 'players'}
                    {' · '}
                    {pairingsLabel(e.has_pairings)}
                  </div>
                </article>
              ))}
            </div>
            <div className="mt-3 hidden overflow-x-auto md:block">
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
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-dim">{e.date}</td>
                      <td className="px-3 py-2">
                        <Link to={{ pathname: `/event/${e.id}`, search }} className="font-medium text-accent hover:underline">
                          {e.name}
                        </Link>
                      </td>
                      <td className="px-3 py-2">{sourceLabel(e.source)}</td>
                      <td className="px-3 py-2 tabular-nums">{e.player_count}</td>
                      <td className="px-3 py-2">{pairingsLabel(e.has_pairings)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Panel>
    </PageAppendix>
  )
}
