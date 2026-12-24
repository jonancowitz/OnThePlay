import { useMemo, useState } from 'react'
import { useDisplayNames } from '../displayNames'
import type { EventSize, Source } from '../types'
import { completeWeekCount, useWeeklyTrends, type TrendWeeks } from '../weekly'
import ChartRange from './ChartRange'
import MetaShareTrend from './MetaShareTrend'
import Panel from './Panel'
import WinRateTrend from './WinRateTrend'

export default function OverviewTrends({
  source,
  size,
  names,
}: {
  source: Source
  size: EventSize
  names: Record<string, string>
}) {
  const { data, error } = useWeeklyTrends()
  const { labels } = useDisplayNames()
  const [shareRange, setShareRange] = useState<TrendWeeks>(12)
  const [rateRange, setRateRange] = useState<TrendWeeks>(12)
  const labelNames = useMemo(() => {
    const out = { ...names }
    for (const [id, label] of Object.entries(labels)) out[id] = label.label
    return out
  }, [labels, names])

  return (
    <>
      <Panel
        id="section-share-trend"
        title="Meta share over time"
        subtitle="Each point adds up to 100%. Other sits on the bottom. The top 16 decks by share in this chart range stack above it. Twelve weeks uses complete weeks. Eight weeks uses two-day points. Four weeks uses daily points. Incomplete weeks are left off."
      >
        <div className="mb-2 px-1">
          <ChartRange value={shareRange} onChange={setShareRange} availableWeeks={data ? completeWeekCount(data) : undefined} />
        </div>
        {error && <p className="p-4 text-sm text-dim">Could not load weekly trends ({error}).</p>}
        {!error && !data && <p className="p-4 text-sm text-dim">Loading weekly trends…</p>}
        {data && <MetaShareTrend data={data} source={source} size={size} range={shareRange} names={labelNames} />}
      </Panel>
      <Panel
        id="section-win-rate-trend"
        title="Win rate over time"
        subtitle="Match win rate for the top 9 decks in this chart range. Draws and mirrors are left out. Fainter dots are points under 40 games. The pale line is 50%. Twelve weeks uses complete weeks. Eight weeks uses two-day points, with win rates smoothed over a 5-day window. Four weeks uses daily points, with win rates smoothed over a 5-day window."
      >
        <div className="mb-2 px-1">
          <ChartRange value={rateRange} onChange={setRateRange} smoothDaily availableWeeks={data ? completeWeekCount(data) : undefined} />
        </div>
        {error && <p className="p-4 text-sm text-dim">Could not load weekly trends ({error}).</p>}
        {!error && !data && <p className="p-4 text-sm text-dim">Loading weekly trends…</p>}
        {data && <WinRateTrend data={data} source={source} size={size} range={rateRange} names={labelNames} />}
      </Panel>
    </>
  )
}
