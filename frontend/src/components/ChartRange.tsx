import { TREND_WEEK_CHOICES, type TrendWeeks } from '../weekly'

export default function ChartRange({
  value,
  onChange,
  smoothDaily = false,
  availableWeeks,
}: {
  value: TrendWeeks
  onChange: (weeks: TrendWeeks) => void
  smoothDaily?: boolean
  availableWeeks?: number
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
          {weeks} weeks{smoothDaily && (weeks === 4 || weeks === 8) ? '*' : ''}
        </button>
      ))}
      <span className="text-[11px] text-accent">Chart range is separate from the page time window.</span>
      {availableWeeks !== undefined && availableWeeks < value && (
        <span className="text-[11px] text-dim" data-testid="chart-range-available">
          Showing {availableWeeks} complete {availableWeeks === 1 ? 'week' : 'weeks'}.
        </span>
      )}
      {smoothDaily && value === 4 && (
        <span className="text-[11px] text-accent" data-testid="daily-wr-smooth-note">
          * Daily win rates use a 5-day rolling window.
        </span>
      )}
      {smoothDaily && value === 8 && (
        <span className="text-[11px] text-accent" data-testid="daily-wr-smooth-note">
          * Two-day win rates use a 5-day rolling window.
        </span>
      )}
    </div>
  )
}
