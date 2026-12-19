import MatchupMatrix from '../components/MatchupMatrix'
import Panel from '../components/Panel'
import type { View } from '../types'

export default function Matchups({ data }: { data: View }) {
  return (
    <Panel
      title="Matchup matrix"
      subtitle="Each cell is the row deck's win rate against the column deck (draws excluded). Hover for the exact record and Wilson interval. Decks are ordered by meta share."
      exportName={`onetheplay-matrix-${data.preset}-${data.size}`}
    >
      <MatchupMatrix archetypes={data.archetypes} />
    </Panel>
  )
}
