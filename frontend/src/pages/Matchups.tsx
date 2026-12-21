import { useSearchParams } from 'react-router-dom'
import MatchupMatrix from '../components/MatchupMatrix'
import PageAppendix from '../components/PageAppendix'
import Panel from '../components/Panel'
import type { View } from '../types'

const TOP_OPTIONS = [8, 12, 16, 24, 0]

export default function Matchups({ data }: { data: View }) {
  const [params, setParams] = useSearchParams()
  const parsed = Number(params.get('top'))
  const top = TOP_OPTIONS.includes(parsed) && params.has('top') ? parsed : 16
  const setTop = (n: number) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('top', String(n))
        return next
      },
      { replace: true },
    )
  const byShare = [...data.archetypes].sort((a, b) => b.meta_share - a.meta_share)
  const shown = top === 0 ? byShare : byShare.slice(0, top)

  const picker = (
    <label className="flex items-center gap-2 text-xs text-dim">
      Decks shown
      <select
        value={top === 0 || top >= data.archetypes.length ? 0 : top}
        onChange={(e) => setTop(Number(e.target.value))}
        data-testid="matrix-top"
        className="rounded-full border border-line bg-panel-2 px-2.5 py-1 font-mono text-xs text-ink"
      >
        {TOP_OPTIONS.filter((n) => n === 0 || n < data.archetypes.length).map((n) => (
          <option key={n} value={n}>
            {n === 0 ? `All ${data.archetypes.length}` : `Top ${n} by share`}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <PageAppendix sections={[{ id: 'section-matrix', label: 'Matchup matrix' }]}>
      <Panel
        id="section-matrix"
        title="Matchup matrix"
        subtitle="Each cell is the row deck's win rate against the column deck (draws excluded). Hover for the exact record and Wilson interval. Decks are ordered by meta share."
        exportName={`onetheplay-matrix-${data.preset}-${data.size}`}
        actions={picker}
      >
        <MatchupMatrix archetypes={shown} />
      </Panel>
    </PageAppendix>
  )
}
