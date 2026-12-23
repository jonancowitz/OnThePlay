import { useEffect, useState } from 'react'
import { imageFor } from '../cardImages'
import { minPlayersOf, sourceMatch } from '../lib'
import { useFilters } from '../state'
import type {
  Appearance,
  AppearancesIndex,
  CardEntry,
  EventDetailData,
  EventPlayer,
  RepresentativeList,
  View,
} from '../types'

export const BEST_FINISH_COUNT = 3

export function rankBestFinishes(rows: Appearance[], limit = BEST_FINISH_COUNT): Appearance[] {
  const ranked = rows.filter((row) => row.standing !== null)
  ranked.sort((a, b) => a.decklist_id - b.decklist_id)
  ranked.sort((a, b) => (b.date || '').localeCompare(a.date || ''))
  ranked.sort((a, b) => (b.player_count ?? 0) - (a.player_count ?? 0))
  ranked.sort((a, b) => (a.standing ?? 10 ** 9) - (b.standing ?? 10 ** 9))
  return ranked.slice(0, limit)
}

export function listIsPublished(player: Pick<EventPlayer, 'mainboard' | 'sideboard'> | null | undefined): boolean {
  if (!player) return false
  return (player.mainboard?.length ?? 0) > 0 || (player.sideboard?.length ?? 0) > 0
}

function withImages(cards: CardEntry[], images: Record<string, string>): CardEntry[] {
  return cards.map((card) => ({
    ...card,
    image_uri: card.image_uri || imageFor(card.name, images),
  }))
}

export function finishFromAppearance(
  row: Appearance,
  player: EventPlayer | null,
  images: Record<string, string>,
  listUnavailable = false,
): RepresentativeList {
  const published = !listUnavailable && listIsPublished(player)
  return {
    mainboard: published && player ? withImages(player.mainboard, images) : [],
    sideboard: published && player ? withImages(player.sideboard, images) : [],
    decklist_id: row.decklist_id,
    player: row.player,
    standing: row.standing,
    player_count: row.player_count,
    published,
    list_unavailable: listUnavailable,
    event: {
      id: row.event_id,
      name: row.event_name ?? undefined,
      date: row.date ?? undefined,
      source: row.source ?? undefined,
      uri: row.uri,
    },
    mainboard_count: published && player ? player.mainboard_count : 0,
    sideboard_count: published && player ? player.sideboard_count : 0,
  }
}

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const text = await response.text()
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error('This file is not in the published data')
  }
}

export interface BestFinishState {
  lists: RepresentativeList[] | null
  error: string | null
}

export function withListImages(list: RepresentativeList, images: Record<string, string>): RepresentativeList {
  return {
    ...list,
    mainboard: withImages(list.mainboard, images),
    sideboard: withImages(list.sideboard, images),
  }
}

export function useBestFinishLists(archetypeId: string, data: View): BestFinishState {
  const { filters } = useFilters()
  const [lists, setLists] = useState<RepresentativeList[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const since = data.block.window?.since
  const until = data.block.window?.until
  const minPlayers = minPlayersOf(filters.size)

  useEffect(() => {
    const ctrl = new AbortController()
    setLists(null)
    setError(null)
    const base = import.meta.env.BASE_URL

    fetchJson<AppearancesIndex>(`${base}data/appearances.json`, ctrl.signal)
      .then(async (appearances) => {
        const scoped = (appearances.by_archetype[archetypeId] ?? []).filter((row) => {
          if (since && (!row.date || row.date < since)) return false
          if (until && (!row.date || row.date > until)) return false
          if (!sourceMatch(row.source, filters.source)) return false
          if (minPlayers) {
            if (row.player_count === null || row.player_count < minPlayers) return false
          }
          return true
        })
        const finishes = rankBestFinishes(scoped)
        const eventIds = [...new Set(finishes.map((row) => row.event_id))]
        const events = await Promise.all(
          eventIds.map(async (eventId) => {
            try {
              return await fetchJson<EventDetailData>(`${base}data/events/${eventId}.json`, ctrl.signal)
            } catch {
              return null
            }
          }),
        )
        const byId = new Map(events.filter((event): event is EventDetailData => event !== null).map((event) => [event.id, event]))
        return finishes.map((row) => {
          const event = byId.get(row.event_id)
          if (!event) return finishFromAppearance(row, null, {}, true)
          const player = event.players.find((entry) => entry.decklist_id === row.decklist_id) ?? null
          return finishFromAppearance(row, player, {})
        })
      })
      .then((next) => {
        if (!ctrl.signal.aborted) setLists(next)
      })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : String(err))
      })

    return () => ctrl.abort()
  }, [archetypeId, since, until, filters.source, minPlayers])

  return { lists, error }
}
