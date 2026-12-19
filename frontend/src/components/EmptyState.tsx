import { minPlayersOf } from '../lib'
import type { EventSize, PresetId } from '../types'

export default function EmptyState({ size, preset }: { size: EventSize; preset: PresetId }) {
  const min = minPlayersOf(size)
  return (
    <div data-testid="empty-state" role="status" className="rounded-xl border border-dashed border-line bg-panel/60 p-10 text-center">
      <h2 className="text-base font-semibold">{min ? `No ${min}+ player events in this window` : 'No data in this window'}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-dim">
        {min
          ? `${preset}.json has no archetypes for events with at least ${min} players. Try a longer time window, a smaller event size, or switch Event Size to All.`
          : `${preset}.json has no archetypes. Try a longer time window.`}
      </p>
    </div>
  )
}
