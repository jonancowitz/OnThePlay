import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts'
import { pct, record, winRateWithCi } from '../lib'
import type { Record3 } from '../types'

export interface BarRow extends Record3 {
  id: string
  name: string
  value: number
  designation?: string
}

function Body({ active, payload }: TooltipContentProps) {
  if (!active || !payload?.length) return null
  const r = payload[0].payload as BarRow
  return (
    <div className="rounded-lg border border-line bg-bg/95 px-3 py-2 text-xs shadow-xl">
      <div className="mb-1 text-sm font-semibold">vs {r.name}</div>
      <div>{winRateWithCi(r)}</div>
      <div>W-L-D {record(r)} (n = {r.n})</div>
      <div>CI {pct(r.ci_low)} to {pct(r.ci_high)}</div>
      {r.designation && <div className="mt-1 text-warn">{r.designation}</div>}
    </div>
  )
}

export default function MatchupBars({ rows, tone, testId }: { rows: BarRow[]; tone: 'good' | 'bad'; testId: string }) {
  const color = tone === 'good' ? '#34c38f' : '#ef5b6b'
  if (!rows.length) return <p className="text-sm text-dim">Not enough data.</p>
  return (
    <div style={{ height: 40 * rows.length + 36 }} data-testid={testId}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 36, bottom: 4, left: 8 }}>
          <CartesianGrid stroke="#263049" strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} stroke="#93a0ba" fontSize={11} />
          <YAxis type="category" dataKey="name" width={168} stroke="#93a0ba" fontSize={11} tickLine={false} />
          <ReferenceLine x={50} stroke="#93a0ba" strokeDasharray="4 4" />
          <Tooltip content={Body} cursor={{ fill: 'rgb(255 255 255 / 0.04)' }} isAnimationActive={false} />
          <Bar dataKey="value" isAnimationActive={false} radius={[0, 4, 4, 0]} label={{ position: 'right', fill: '#e6ebf5', fontSize: 11, formatter: (v: unknown) => `${Number(v).toFixed(1)}%` }}>
            {rows.map((r) => (
              <Cell key={r.id} fill={color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
