import { minPlayersOf } from '../lib'
import type { EventSize, Filters, Source } from '../types'

export default function EmptyState({
  size,
  source,
  setFilter,
}: {
  size: EventSize
  file: string
  source: Source
  setFilter?: <K extends keyof Filters>(key: K, value: Filters[K]) => void
}) {
  const min = minPlayersOf(size)
  const sourceBit = source === 'all' ? '' : ` for ${source === 'mtgo' ? 'MTGO' : 'Paper'}`
  return (
    <div data-testid="empty-state" role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-10 text-center">
      <h2 className="text-base font-semibold">{min ? `No ${min}+ player events in this window${sourceBit}` : `No data in this window${sourceBit}`}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-dim">
        {min
          ? `This window has no archetypes for events with at least ${min} players. Try a longer time window, a smaller event size, another source, or switch Event Size to All.`
          : `This window has no archetypes. Try a longer time window or another source.`}
      </p>
      {setFilter && (
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {min && (
            <button
              type="button"
              onClick={() => setFilter('size', 'all')}
              className="rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs font-medium text-ink hover:border-accent"
            >
              Show all event sizes
            </button>
          )}
          <button
            type="button"
            onClick={() => setFilter('window', 'last_30d')}
            className="rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs font-medium text-ink hover:border-accent"
          >
            Last 30 Days
          </button>
        </div>
      )}
    </div>
  )
}
