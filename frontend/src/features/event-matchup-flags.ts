import { useEffect, useMemo, useState } from 'react'
import {
  EVENT_FLAG_MIN_N,
  bestAndWorstMatchupIds,
  eventGroupFlag,
  minPlayersOf,
  sourceMatch,
  type EventGroupFlag,
  type MatchupGroup,
} from '../lib'
import { useFilters } from '../state'
import type { Appearance, AppearancesIndex, Archetype, EventDetailData, EventsIndex, View } from '../types'

export interface FlaggedEvent {
  eventId: number
  eventName: string
  date: string | null
  source: string | null
  playerCount: number | null
  winRate: number | null
  ciLow: number | null
  ciHigh: number | null
  n: number
  flags: EventGroupFlag[]
  decks: Appearance[]
}

export interface EventMatchupFlagState {
  rows: FlaggedEvent[] | null
  skippedNoPairings: number
  skippedSmall: number
  error: string | null
  groupsByEvent: Map<number, MatchupGroup[]>
}

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json() as Promise<T>
}

export function useEventMatchupFlags(archetype: Archetype, data: View): EventMatchupFlagState {
  const { filters } = useFilters()
  const [rows, setRows] = useState<FlaggedEvent[] | null>(null)
  const [skippedNoPairings, setSkippedNoPairings] = useState(0)
  const [skippedSmall, setSkippedSmall] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const { best, worst } = useMemo(() => bestAndWorstMatchupIds(archetype), [archetype])
  const since = data.block.window?.since
  const until = data.block.window?.until
  const minPlayers = minPlayersOf(filters.size)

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
            decks: appearancesForDeck
              .filter((appearance) => appearance.event_id === doc.id)
              .sort((a, b) => (a.standing ?? Number.POSITIVE_INFINITY) - (b.standing ?? Number.POSITIVE_INFINITY) || a.decklist_id - b.decklist_id),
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

  const groupsByEvent = useMemo(() => {
    const map = new Map<number, MatchupGroup[]>()
    for (const row of rows ?? []) {
      map.set(
        row.eventId,
        row.flags.map((flag) => flag.group),
      )
    }
    return map
  }, [rows])

  return { rows, skippedNoPairings, skippedSmall, error, groupsByEvent }
}
