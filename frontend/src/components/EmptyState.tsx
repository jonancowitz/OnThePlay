import { minPlayersOf } from '../lib'
import type { EventSize, Source } from '../types'

export default function EmptyState({ size, file, source }: { size: EventSize; file: string; source: Source }) {
  const min = minPlayersOf(size)
  const sourceBit = source === 'all' ? '' : ` for ${source === 'mtgo' ? 'MTGO' : 'Paper'}`
  return (
    <div data-testid="empty-state" role="status" className="rounded-xl border border-dashed border-line bg-panel/60 p-10 text-center">
      <h2 className="text-base font-semibold">{min ? `No ${min}+ player events in this window${sourceBit}` : `No data in this window${sourceBit}`}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-dim">
        {min
          ? `${file}.json has no archetypes for events with at least ${min} players. Try a longer time window, a smaller event size, another source, or switch Event Size to All.`
          : `${file}.json has no archetypes. Try a longer time window or another source.`}
      </p>
    </div>
  )
}
