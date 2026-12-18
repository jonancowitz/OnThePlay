import type { EventSize, Filters, PresetId, Source, TimeWindow } from '../types'

interface Props {
  filters: Filters
  setFilter: <K extends keyof Filters>(key: K, value: Filters[K]) => void
  preset: PresetId
  generatedAt?: string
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
      <span className="text-[11px] font-medium uppercase tracking-wider text-dim">{label}</span>
      <div role="group" aria-label={label} className="inline-flex rounded-lg border border-line bg-panel p-0.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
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

export default function FilterBar({ filters, setFilter, preset, generatedAt }: Props) {
  const is64Plus = filters.size === '64plus'
  return (
    <section aria-label="Filters" className="rounded-xl border border-line bg-panel/60 p-3">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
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
          label="Event size"
          value={filters.size}
          onChange={(v) => setFilter('size', v)}
          options={[
            { value: 'all', label: 'All' },
            { value: '64plus', label: '64+' },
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
        <div className="ml-auto text-right text-xs text-dim">
          <div>
            Dataset: <code className="text-ink">{preset}.json</code>
          </div>
          {generatedAt && <div>Generated {new Date(generatedAt).toLocaleString()}</div>}
        </div>
      </div>
      {(is64Plus || filters.source !== 'all') && (
        <ul className="mt-3 space-y-1 text-xs text-dim">
          {is64Plus && (
            <li data-testid="size-note">
              The 64+ dataset is a single pre-computed file, so changing the time window does not change the data yet.
            </li>
          )}
          {filters.source !== 'all' && (
            <li data-testid="source-note">
              Source filtering is not available yet: the current data is not split by source, so all sources are shown.
            </li>
          )}
        </ul>
      )}
    </section>
  )
}
