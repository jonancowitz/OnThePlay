import { minPlayersOf } from '../lib'
import { MIN_PLAYER_STEPS, type DatasetBlock, type EventSize, type Filters, type Source, type TimeWindow } from '../types'

interface Props {
  filters: Filters
  setFilter: <K extends keyof Filters>(key: K, value: Filters[K]) => void
  file: string
  generatedAt?: string
  block?: DatasetBlock
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-dim">{label}</span>
      <div role="group" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-full border border-line bg-panel p-0.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={`whitespace-nowrap rounded-full px-1.5 py-1 font-mono text-[11px] transition-colors sm:px-2.5 sm:text-xs ${
              value === o.value ? 'bg-accent text-bg font-semibold' : 'text-dim hover:text-ink'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function FilterBar({ filters, setFilter, file, generatedAt, block }: Props) {
  const minPlayers = minPlayersOf(filters.size)
  return (
    <section aria-label="Filters" className="rounded-2xl border border-line bg-panel/60 p-2.5">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <Segmented<TimeWindow>
          label="Time window"
          value={filters.window}
          onChange={(v) => setFilter('window', v)}
          options={[
            { value: 'last_7d', label: 'Last 7 Days' },
            { value: 'last_14d', label: 'Last 14 Days' },
            { value: 'last_30d', label: 'Last 30 Days' },
            { value: 'last_60d', label: 'Last 60 Days' },
          ]}
        />
        <Segmented<EventSize>
          label="Event size (min players)"
          value={filters.size}
          onChange={(v) => setFilter('size', v)}
          options={[
            { value: 'all', label: 'All' },
            ...MIN_PLAYER_STEPS.map((n) => ({ value: `${n}plus` as EventSize, label: `${n}+` })),
          ]}
        />
        <Segmented<Source>
          label="Source"
          value={filters.source}
          onChange={(v) => setFilter('source', v)}
          options={[
            { value: 'all', label: 'All' },
            { value: 'mtgo', label: 'MTGO' },
            { value: 'paper', label: 'Paper' },
          ]}
        />
        <div className="ml-auto text-right font-mono text-[11px] text-dim">
          <div data-testid="dataset-label">
            Dataset: <code className="text-ink">{file}.json</code>
            {minPlayers && <span className="text-ink"> · {minPlayers}+ players</span>}
          </div>
          {block && (block.total_decks !== undefined || block.tournaments !== undefined) && (
            <div data-testid="dataset-counts">
              {block.total_decks !== undefined && `${block.total_decks.toLocaleString()} decks`}
              {block.total_decks !== undefined && block.tournaments !== undefined && ' · '}
              {block.tournaments !== undefined && `${block.tournaments.toLocaleString()} ${block.tournaments === 1 ? 'event' : 'events'}`}
              {block.window?.since && block.window.until && ` · ${block.window.since} to ${block.window.until}`}
              {block.unclassified_share !== undefined && ` · ${(block.unclassified_share * 100).toFixed(1)}% unclassified`}
            </div>
          )}
          {generatedAt && <div>Generated {new Date(generatedAt).toLocaleString()}</div>}
        </div>
      </div>
      {filters.source === 'paper' && (
        <p className="mt-3 text-xs text-dim" data-testid="source-note">
          Paper includes Melee, TopDeck, and CardsRealm events.
        </p>
      )}
      {filters.source === 'mtgo' && (
        <p className="mt-3 text-xs text-dim" data-testid="source-note">
          MTGO 5-0 leagues count toward meta share and deck counts, and stay out of win rates and matchups.
        </p>
      )}
    </section>
  )
}
