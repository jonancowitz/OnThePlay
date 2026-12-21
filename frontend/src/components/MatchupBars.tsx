import { useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts'
import { pct, record, winRateWithCi } from '../lib'
import { THEME } from '../theme'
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
    <div className="rounded-2xl border border-line bg-bg/95 px-3 py-2 text-xs shadow-xl">
      <div className="mb-1 text-sm font-semibold">vs {r.name}</div>
      <div>{winRateWithCi(r)}</div>
      <div>W-L-D {record(r)} (n = {r.n})</div>
      <div>CI {pct(r.ci_low)} to {pct(r.ci_high)}</div>
      {r.designation && <div className="mt-1 text-warn">{r.designation}</div>}
    </div>
  )
}

function useNarrowChart() {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640)
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 640)
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return narrow
}

function AxisTick({
  x = 0,
  y = 0,
  payload,
  width,
}: {
  x?: number | string
  y?: number | string
  payload?: { value?: string }
  width: number
}) {
  const label = String(payload?.value ?? '')
  const max = Math.max(10, Math.floor((width - 8) / 6.4))
  const text = label.length > max ? `${label.slice(0, max - 1)}…` : label
  return (
    <text x={x} y={y} dy={4} textAnchor="end" fill={THEME.dim} fontSize={11} fontFamily="JetBrains Mono, ui-monospace, monospace">
      {text}
      <title>{label}</title>
    </text>
  )
}

export default function MatchupBars({ rows, tone, testId }: { rows: BarRow[]; tone: 'good' | 'bad'; testId: string }) {
  const color = tone === 'good' ? THEME.good : THEME.bad
  const narrow = useNarrowChart()
  const axisWidth = narrow ? 124 : 168
  if (!rows.length) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim" data-testid={testId}>
        Not enough matchups with n ≥ 15 to draw this chart.
      </div>
    )
  }
  return (
    <div className="overflow-visible" style={{ height: 40 * rows.length + 36 }} data-testid={testId}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 40, bottom: 4, left: 8 }}>
          <CartesianGrid stroke={THEME.line} strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} stroke={THEME.dim} fontSize={11} />
          <YAxis
            type="category"
            dataKey="name"
            width={axisWidth}
            stroke={THEME.dim}
            fontSize={11}
            tickLine={false}
            tick={(props) => <AxisTick x={props.x} y={props.y} payload={props.payload} width={axisWidth} />}
          />
          <ReferenceLine x={50} stroke={THEME.accent} strokeDasharray="4 4" />
          <Tooltip content={Body} cursor={{ fill: 'rgb(255 255 255 / 0.04)' }} isAnimationActive={false} />
          <Bar dataKey="value" isAnimationActive={false} radius={[0, 8, 8, 0]} label={{ position: 'right', fill: THEME.ink, fontSize: 11, formatter: (v: unknown) => `${Number(v).toFixed(1)}%` }}>
            {rows.map((r) => (
              <Cell key={r.id} fill={color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
