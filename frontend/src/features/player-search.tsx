/**
 * Feature: event player search
 * Filters an event's player list by player name or archetype.
 * Remove: delete this file and the search wiring in EventDetail.tsx.
 */
import type { EventPlayer } from '../types'

export function matchesPlayer(player: EventPlayer, query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return player.player.toLowerCase().includes(q) || player.archetype.toLowerCase().includes(q)
}

export default function PlayerSearch({ query, onChange }: { query: string; onChange: (value: string) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs text-dim">
      Find player
      <input
        type="search"
        value={query}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Player or deck"
        data-testid="player-search"
        className="w-40 rounded-md border border-line bg-panel-2 px-2 py-1 text-xs text-ink placeholder:text-dim/70"
      />
    </label>
  )
}
