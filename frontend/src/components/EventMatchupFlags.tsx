import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  EVENT_FLAG_MIN_N,
  bestAndWorstMatchupIds,
  eventGroupFlag,
  eventGroupFlagLabel,
  minPlayersOf,
  sourceMatch,
  winRateWithCi,
} from '../lib'
import { useFilters } from '../state'
import type { AppearancesIndex, Archetype, EventDetailData, EventsIndex, View } from '../types'
import Panel from './Panel'

interface FlaggedEvent {
  eventId: number
  eventName: string
  date: string | null
  source: string | null
  playerCount: number | null
  winRate: number | null
  ciLow: number | null
  ciHigh: number | null
  n: number
  flags: ReturnType<typeof eventGroupFlag>[]
}

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json() as Promise<T>
}

export default function EventMatchupFlags({
  archetype,
  data,
  names,
}: {
  archetype: Archetype
  data: View
  names: Record<string, string>
}) {
  const { filters } = useFilters()
  const [params] = useSearchParams()
  const [rows, setRows] = useState<FlaggedEvent[] | null>(null)
  const [skippedNoPairings, setSkippedNoPairings] = useState(0)
  const [skippedSmall, setSkippedSmall] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const { best, worst } = useMemo(() => bestAndWorstMatchupIds(archetype), [archetype])
  const since = data.block.window?.since
  const until = data.block.window?.until
  const minPlayers = minPlayersOf(filters.size)
  const search = params.toString() ? `?${params.toString()}` : ''

  useEffect(() => {
    const ctrl = new AbortController()
    setRows(null)
    setError(null)
    setSkippedNoPairings(0)
    setSkippedSmall(0)

    const base = import.meta.env.BASE_URL
    Promise.all([
      fetchJson<EventsIndex>(`${base}data/events.json`, ctrl.signal),
      fetchJson<AppearancesIndex>(`${base}data/appearances.json`, ctrl.signal),
    ])
      .then(async ([eventsIndex, appearances]) => {
        const eventById = Object.fromEntries(eventsIndex.events.map((event) => [event.id, event]))
        const appearancesForDeck = (appearances.by_archetype[archetype.id] ?? []).filter((row) => {
          if (since && (!row.date || row.date < since)) return false
          if (until && (!row.date || row.date > until)) return false
          if (!sourceMatch(row.source, filters.source)) return false
          if (minPlayers) {
            if (row.player_count === null || row.player_count < minPlayers) return false
          }
          return true
        })
        const eventIds = [...new Set(appearancesForDeck.map((row) => row.event_id))]
        let noPairings = 0
        const pairedIds: number[] = []
        for (const eventId of eventIds) {
          const indexed = eventById[eventId]
          const appearance = appearancesForDeck.find((row) => row.event_id === eventId)
          const hasPairings = indexed?.has_pairings ?? appearance?.has_pairings ?? false
          if (!hasPairings) {
            noPairings += 1
            continue
          }
          pairedIds.push(eventId)
        }

        const docs = await Promise.all(
          pairedIds.map(async (eventId) => {
            try {
              return await fetchJson<EventDetailData>(`${base}data/events/${eventId}.json`, ctrl.signal)
            } catch {
              return null
            }
          }),
        )

        let small = 0
        const flagged: FlaggedEvent[] = []
        for (const doc of docs) {
          if (!doc) continue
          if (!doc.has_pairings) {
            noPairings += 1
            continue
          }
          const eventDeck = doc.archetypes.find((item) => item.id === archetype.id)
          if (!eventDeck) continue
          const fieldGames = Object.entries(eventDeck.matchups).reduce(
            (sum, [oid, matchup]) => (oid === archetype.id ? sum : sum + matchup.n),
            0,
          )
          if (fieldGames < EVENT_FLAG_MIN_N) {
            small += 1
            continue
          }
          const flags = [
            eventGroupFlag('best', best, eventDeck.matchups, doc.archetypes, archetype.id),
            eventGroupFlag('worst', worst, eventDeck.matchups, doc.archetypes, archetype.id),
          ].filter((flag): flag is NonNullable<typeof flag> => flag !== null)
          if (flags.length === 0) continue
          flagged.push({
            eventId: doc.id,
            eventName: doc.name,
            date: doc.date,
            source: doc.source,
            playerCount: doc.player_count,
            winRate: eventDeck.win_rate,
            ciLow: eventDeck.ci_low,
            ciHigh: eventDeck.ci_high,
            n: eventDeck.n,
            flags,
          })
        }

        flagged.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.eventId - a.eventId)
        if (!ctrl.signal.aborted) {
          setSkippedNoPairings(noPairings)
          setSkippedSmall(small)
          setRows(flagged)
        }
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e))
      })

    return () => ctrl.abort()
  }, [archetype.id, best, worst, since, until, filters.source, minPlayers])

  const bestNames = best.map((id) => names[id] ?? id)
  const worstNames = worst.map((id) => names[id] ?? id)
  const subtitle = (
    <>
      Best and worst matchups are the same top {best.length || 0} and bottom {worst.length || 0} shown above, using
      this window&apos;s matchups with n at least {EVENT_FLAG_MIN_N}. An event is flagged only when that deck played at
      least {EVENT_FLAG_MIN_N} stored non-mirror games there, the event stored pairings, and the 95% Wilson lower bound
      for the share of those games against the best or worst group is above that group&apos;s share of classified decks
      at the event. Games and opponents come only from matchups the event stored. List-only events are left out. The
      event win rate is a data point, not a claim that the deck played better.
    </>
  )

  return (
    <Panel id="section-event-flags" title="Events with over-represented best or worst matchups" subtitle={subtitle}>
      <p className="mb-3 text-xs text-dim" data-testid="event-flag-groups">
        Best: {bestNames.length ? bestNames.join(', ') : 'none with enough games'}. Worst:{' '}
        {worstNames.length ? worstNames.join(', ') : 'none with enough games'}.
      </p>
      {error && (
        <p role="alert" className="text-sm text-bad" data-testid="event-flag-error">
          Could not load stored event matchups ({error}).
        </p>
      )}
      {!error && rows === null && <p className="text-sm text-dim">Checking stored event pairings…</p>}
      {rows && rows.length === 0 && (
        <div
          role="status"
          data-testid="event-flag-empty"
          className="rounded-xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim"
        >
          No event in this window stored enough pairings for this deck and showed a clearly higher share of its best or
          worst matchups than those decks held in that event&apos;s field.
        </div>
      )}
      {rows && rows.length > 0 && (
        <ul className="flex flex-col gap-3 text-sm" data-testid="event-flag-list">
          {rows.map((row) => (
            <li key={row.eventId} className="rounded-lg border border-line bg-panel-2/40 px-3 py-2" data-testid={`event-flag-${row.eventId}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link to={{ pathname: `/event/${row.eventId}`, search }} className="font-medium text-accent hover:underline">
                  {row.eventName}
                </Link>
                <span className="text-xs tabular-nums text-dim">
                  {row.date ?? 'Date not published'}
                  {row.playerCount !== null ? ` · ${row.playerCount} players` : ''}
                </span>
              </div>
              <div className="mt-1 text-xs text-dim">
                Event win rate {winRateWithCi({ win_rate: row.winRate, ci_low: row.ciLow, ci_high: row.ciHigh })} · n=
                {row.n.toLocaleString()}
              </div>
              {row.flags.map((flag) =>
                flag ? (
                  <div key={flag.group} className="mt-1 text-xs text-warn" data-testid={`event-flag-${row.eventId}-${flag.group}`}>
                    {eventGroupFlagLabel(flag)} · {flag.games} of {flag.fieldGames} stored games
                  </div>
                ) : null,
              )}
            </li>
          ))}
        </ul>
      )}
      {rows && (skippedNoPairings > 0 || skippedSmall > 0) && (
        <p className="mt-3 text-xs text-dim" data-testid="event-flag-gaps">
          {skippedNoPairings > 0 &&
            `${skippedNoPairings.toLocaleString()} ${skippedNoPairings === 1 ? 'event' : 'events'} with this deck stored lists without pairings, so no matchup flag is shown. `}
          {skippedSmall > 0 &&
            `${skippedSmall.toLocaleString()} paired ${skippedSmall === 1 ? 'event' : 'events'} had fewer than ${EVENT_FLAG_MIN_N} stored games for this deck.`}
        </p>
      )}
    </Panel>
  )
}
