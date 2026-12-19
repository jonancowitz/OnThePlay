import { useSearchParams } from 'react-router-dom'
import Panel from '../components/Panel'
import ScatterPlot from '../components/ScatterPlot'
import TierTable from '../components/TierTable'
import type { View } from '../types'

const SMALL_N = 100

export default function Overview({ data }: { data: View }) {
  const [params, setParams] = useSearchParams()
  const hideSmall = params.get('small') !== 'show'
  const setHideSmall = (hide: boolean) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (hide) next.delete('small')
        else next.set('small', 'show')
        return next
      },
      { replace: true },
    )
  const big = data.archetypes.filter((a) => a.n >= SMALL_N)
  const shown = hideSmall && big.length > 0 ? big : data.archetypes
  const hidden = data.archetypes.length - shown.length

  const toggle = (
    <label className="flex items-center gap-2 text-xs text-dim">
      <input
        type="checkbox"
        checked={hideSmall}
        onChange={(e) => setHideSmall(e.target.checked)}
        data-testid="hide-small"
        className="accent-[#6ea8ff]"
      />
      Hide small samples (n &lt; {SMALL_N}){hideSmall && hidden > 0 ? `: ${hidden} hidden` : ''}
    </label>
  )

  return (
    <div className="flex flex-col gap-5">
      <Panel
        title="Meta share vs win rate"
        subtitle="Vertical bars are 95% Wilson intervals (clipped to the plot for very small samples). Quadrants split at average meta share and 50% win rate. Only the most-played decks are labeled; hover any point. Click a point to open the archetype."
        exportName={`onetheplay-scatter-${data.preset}-${data.size}`}
        actions={toggle}
      >
        <ScatterPlot archetypes={shown} />
      </Panel>
      <Panel title="Tier and EV table" subtitle={`Click a column header to sort. Showing ${shown.length} of ${data.archetypes.length} archetypes (same small-sample filter as the chart).`}>
        <TierTable archetypes={shown} source={data.source} />
      </Panel>
    </div>
  )
}
