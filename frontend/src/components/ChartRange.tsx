import { TREND_WEEK_CHOICES, type TrendWeeks } from '../weekly'

export default function ChartRange({
  value,
  onChange,
}: {
  value: TrendWeeks
  onChange: (weeks: TrendWeeks) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="chart-range">
      <span className="font-mono text-[11px] text-dim">Chart range</span>
      {TREND_WEEK_CHOICES.map((weeks) => (
        <button
          key={weeks}
          type="button"
          data-testid={`chart-range-${weeks}`}
          aria-pressed={value === weeks}
          onClick={() => onChange(weeks)}
          className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
            value === weeks ? 'bg-accent text-bg' : 'border border-line text-dim hover:text-ink'
          }`}
        >
          {weeks} weeks
        </button>
      ))}
      <span className="text-[11px] text-accent">This chart has its own range. The page time window does not change it.</span>
    </div>
  )
}
