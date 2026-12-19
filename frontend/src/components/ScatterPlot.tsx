import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  CartesianGrid,
  Cell,
  ErrorBar,
  LabelList,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts'
import { hasRate, pct, winRateWithCi } from '../lib'
import type { Archetype } from '../types'

type Quadrant = 'tier1' | 'under' | 'over' | 'fringe'
const QUAD_COLOR: Record<Quadrant, string> = {
  tier1: '#34c38f',
  under: '#6ea8ff',
  over: '#ef5b6b',
  fringe: '#93a0ba',
}

interface Point {
  id: string
  name: string
  x: number
  y: number
  err: [number, number]
  quad: Quadrant
  left: boolean
  labeled: boolean
  labelDy: number
  src: Archetype
}

function TooltipBody({ active, payload }: TooltipContentProps) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload as Point
  return (
    <div className="rounded-lg border border-line bg-bg/95 px-3 py-2 text-xs shadow-xl">
      <div className="mb-1 text-sm font-semibold">{p.name}</div>
      <div>Meta share: {pct(p.src.meta_share)}</div>
      <div>Win rate: {winRateWithCi(p.src)}</div>
      <div>95% CI: {pct(p.src.ci_low)} to {pct(p.src.ci_high)}</div>
      <div>n = {p.src.n}</div>
    </div>
  )
}

const LABELED = 6
const HOVER_COLOR = '#ff8a1f'

type DotProps = { cx?: number; cy?: number; fill?: string }

function Dot({ cx = 0, cy = 0, fill }: DotProps) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={11} fill="transparent" />
      <circle cx={cx} cy={cy} r={4.5} fill={fill} />
    </g>
  )
}

function HoverDot({ cx = 0, cy = 0 }: DotProps) {
  return <circle cx={cx} cy={cy} r={7} fill={HOVER_COLOR} stroke="#fff" strokeWidth={1.5} style={{ pointerEvents: 'none' }} />
}

export default function ScatterPlot({ archetypes: all }: { archetypes: Archetype[] }) {
  const navigate = useNavigate()
  const { search } = useLocation()
  const [hoverId, setHoverId] = useState<string | null>(null)
  const archetypes = all.filter(hasRate)
  const avgShare = 1 / all.length
  const labelShare = [...archetypes].sort((x, y) => y.meta_share - x.meta_share)[Math.min(LABELED, archetypes.length) - 1]?.meta_share ?? 0
  const points: Point[] = archetypes.map((a) => {
    const hi = a.meta_share >= avgShare
    const strong = a.win_rate >= 0.5
    return {
      id: a.id,
      name: a.name,
      x: a.meta_share * 100,
      y: a.win_rate * 100,
      err: [(a.win_rate - a.ci_low) * 100, (a.ci_high - a.win_rate) * 100],
      quad: hi ? (strong ? 'tier1' : 'over') : strong ? 'under' : 'fringe',
      left: false,
      labeled: a.meta_share >= labelShare,
      labelDy: 4,
      src: a,
    }
  })
  const labeled = points.filter((p) => p.labeled).sort((a, b) => b.src.meta_share - a.src.meta_share)
  labeled.forEach((p, i) => {
    const close = labeled.filter((q, j) => j !== i && Math.abs(q.x - p.x) < 3.2 && Math.abs(q.y - p.y) < 3.2)
    p.left = close.some((q) => q.x > p.x + 0.05)
    if (close.length) p.labelDy = [-14, 18, -24, 28][i % 4]
  })

  const byName = new Map(points.map((p) => [p.name, p]))
  const hovered = points.find((p) => p.id === hoverId)
  const yLows = points.flatMap((p) => [p.y, p.y - p.err[0]])
  const yMin = Math.max(0, Math.floor(Math.min(...yLows, 45) / 5) * 5 - 5)
  const yMax = 103
  const yTickMax = 100
  const yTicks = Array.from({ length: (yTickMax - yMin) / 5 + 1 }, (_, i) => yMin + i * 5)
  const xMax = Math.ceil(Math.max(...points.map((p) => p.x)) + 2)
  const xMid = avgShare * 100

  const quadLabel = (text: string, color: string) => ({
    value: text,
    fill: color,
    fontSize: 13,
    fontWeight: 600,
    opacity: 0.85,
  })

  return (
    <div className="w-full" data-testid="scatter-chart">
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-dim" data-testid="scatter-legend">
        <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-good" />Above-average share, 50%+ wins</span>
        <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-accent" />Underplayed and strong</span>
        <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-bad" />Overplayed</span>
        <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-dim" />Fringe</span>
      </div>
      <div className="h-[max(540px,calc(100vh-330px))] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 12, right: 24, bottom: 28, left: 8 }}>
          <CartesianGrid stroke="#263049" strokeDasharray="3 3" />
          <ReferenceArea x1={xMid} x2={xMax} y1={50} y2={yMax} fill="#34c38f" fillOpacity={0.05} ifOverflow="hidden" label={{ ...quadLabel('Popular / Winning', '#34c38f'), position: 'insideTopRight' }} />
          <ReferenceArea x1={0} x2={xMid} y1={50} y2={yMax} fill="#6ea8ff" fillOpacity={0.05} ifOverflow="hidden" label={{ ...quadLabel('Underplayed / Strong', '#6ea8ff'), position: 'insideTopLeft' }} />
          <ReferenceArea x1={xMid} x2={xMax} y1={yMin} y2={50} fill="#ef5b6b" fillOpacity={0.05} ifOverflow="hidden" label={{ ...quadLabel('Overplayed', '#ef5b6b'), position: 'insideBottomRight' }} />
          <ReferenceArea x1={0} x2={xMid} y1={yMin} y2={50} fill="#93a0ba" fillOpacity={0.04} ifOverflow="hidden" label={{ ...quadLabel('Fringe', '#93a0ba'), position: 'insideBottomLeft' }} />
          <ReferenceLine y={50} stroke="#93a0ba" strokeDasharray="4 4" />
          <ReferenceLine x={xMid} stroke="#93a0ba" strokeDasharray="4 4" />
          <XAxis
            type="number"
            dataKey="x"
            name="Meta share"
            domain={[0, xMax]}
            tickFormatter={(v: number) => `${v}%`}
            stroke="#93a0ba"
            label={{ value: 'Meta share', position: 'insideBottom', offset: -14, fill: '#93a0ba', fontSize: 12 }}
          />
          <YAxis
            type="number"
            dataKey="y"
            name="Win rate"
            domain={[yMin, yMax]}
            ticks={yTicks}
            allowDataOverflow
            tickFormatter={(v: number) => `${v}%`}
            stroke="#93a0ba"
            label={{ value: 'Win rate (95% CI)', angle: -90, position: 'insideLeft', offset: 12, fill: '#93a0ba', fontSize: 12, style: { textAnchor: 'middle' } }}
          />
          <Tooltip content={TooltipBody} cursor={{ strokeDasharray: '3 3', stroke: '#93a0ba' }} isAnimationActive={false} />
          <Scatter
            data={points}
            isAnimationActive={false}
            onClick={(p: unknown) => {
              const hit = p as { id?: string; payload?: { id?: string } }
              const id = hit.payload?.id ?? hit.id
              if (id) navigate({ pathname: `/archetype/${id}`, search })
            }}
            style={{ cursor: 'pointer' }}
            shape={(props: unknown) => <Dot {...(props as DotProps)} />}
            onMouseEnter={(p: unknown) => {
              const hit = p as { id?: string; payload?: { id?: string } }
              setHoverId(hit.payload?.id ?? hit.id ?? null)
            }}
            onMouseLeave={() => setHoverId(null)}
          >
            {points.map((p) => (
              <Cell key={p.id} fill={QUAD_COLOR[p.quad]} />
            ))}
            <ErrorBar dataKey="err" direction="y" stroke="#cbd5e8" strokeWidth={1.5} width={6} isAnimationActive={false} />
            <LabelList
              dataKey="name"
              content={(props) => {
                const { x, y, value } = props as { x: number; y: number; value: string }
                const pt = byName.get(value)
                if (!pt?.labeled) return null
                return (
                  <text
                    x={Number(x) + (pt.left ? -9 : 9)}
                    y={Number(y) + pt.labelDy}
                    textAnchor={pt.left ? 'end' : 'start'}
                    fill="#e6ebf5"
                    fontSize={11}
                    stroke="#0a0e16"
                    strokeWidth={3}
                    paintOrder="stroke"
                  >
                    {pt.name}
                  </text>
                )
              }}
            />
          </Scatter>
          {hovered && (
            <Scatter
              key={`hover-${hovered.id}`}
              data={[hovered]}
              isAnimationActive={false}
              tooltipType="none"
              legendType="none"
              shape={(props: unknown) => <HoverDot {...(props as DotProps)} />}
              style={{ pointerEvents: 'none' }}
            >
              <ErrorBar dataKey="err" direction="y" stroke={HOVER_COLOR} strokeWidth={2.5} width={9} isAnimationActive={false} />
              {!hovered.labeled && (
                <LabelList
                  dataKey="name"
                  content={(props) => {
                    const { x, y } = props as { x: number; y: number }
                    return (
                      <text x={Number(x) + 11} y={Number(y) + 4} fill={HOVER_COLOR} fontSize={12} fontWeight={600} style={{ pointerEvents: 'none' }}>
                        {hovered.name}
                      </text>
                    )
                  }}
                />
              )}
            </Scatter>
          )}
        </ScatterChart>
      </ResponsiveContainer>
      </div>
    </div>
  )
}
