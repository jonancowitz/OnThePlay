import type { EventSize, PresetId } from '../types'

export default function EmptyState({ size, preset }: { size: EventSize; preset: PresetId }) {
  const large = size === '64plus'
  return (
    <div data-testid="empty-state" role="status" className="rounded-xl border border-dashed border-line bg-panel/60 p-10 text-center">
      <h2 className="text-base font-semibold">{large ? 'No 64+ player events in this window' : 'No data in this window'}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-dim">
        {large
          ? `${preset}.json has no archetypes for events with at least 64 players. Try a longer time window, or switch Event Size to All.`
          : `${preset}.json has no archetypes. Try a longer time window.`}
      </p>
    </div>
  )
}
