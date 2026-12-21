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
    <label className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-none">
      <span className="text-[11px] font-medium uppercase tracking-wider text-dim">Find player</span>
      <input
        type="search"
        value={query}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Player or deck"
        data-testid="player-search"
        className="w-full rounded-full border border-line bg-panel-2 px-3 py-1.5 text-sm text-ink placeholder:text-dim/70 sm:w-44"
      />
    </label>
  )
}
