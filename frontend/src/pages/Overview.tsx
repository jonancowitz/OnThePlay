import Panel from '../components/Panel'
import ScatterPlot from '../components/ScatterPlot'
import TierTable from '../components/TierTable'
import type { PresetData } from '../types'

export default function Overview({ data }: { data: PresetData }) {
  return (
    <div className="flex flex-col gap-5">
      <Panel
        title="Meta share vs win rate"
        subtitle="Vertical bars are 95% Wilson intervals. Quadrants split at average meta share and 50% win rate. Click a point to open the archetype."
        exportName={`onetheplay-scatter-${data.preset}`}
      >
        <ScatterPlot archetypes={data.archetypes} />
      </Panel>
      <Panel title="Tier and EV table" subtitle="Click a column header to sort.">
        <TierTable archetypes={data.archetypes} />
      </Panel>
    </div>
  )
}
