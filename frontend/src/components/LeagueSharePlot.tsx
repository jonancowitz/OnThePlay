import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  CartesianGrid,
  Cell,
  DefaultZIndexes,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZIndexLayer,
  useChartWidth,
  usePlotArea,
  useXAxisScale,
  useYAxisScale,
  type TooltipContentProps,
} from 'recharts'
import {
  distToSegment,
  measureTextWidth,
  overlaps,
  segmentHitsBox,
  segmentsCross,
  useFontsVersion,
  type Box,
  type Leader,
} from '../features/chart-labels'
import { isSolidLeagueSample, leagueIndex, type LeagueMetaRow } from '../features/league-share'
import { hoverPreviewEnabled } from '../lib'
import { THEME } from '../theme'

interface Point {
  id: string
  name: string
  x: number
  y: number
  fill: string
  solid: boolean
  src: LeagueMetaRow
}

interface PlacedLabel {
  id: string
  name: string
  x: number
  y: number
  left: boolean
  line: Leader
}

const LEAGUE_FONT = '11px "JetBrains Mono", ui-monospace, monospace'

const PRIMARY_SLOTS: [number, number, boolean][] = [
  [16, -12, false], [16, 18, false], [-16, -12, true], [-16, 18, true],
  [22, -24, false], [-22, -24, true], [22, 28, false], [-22, 28, true],
  [12, -34, false], [-12, 36, true], [34, 4, false], [-34, 4, true],
  [38, -18, false], [-38, 20, true], [14, 42, false], [-14, -40, true],
  [46, -30, false], [46, 32, false], [10, -48, false], [10, 50, false],
  [54, 4, false], [-22, 48, true], [26, -50, false], [-26, 52, true],
  [64, -12, false], [-64, -12, true], [64, 18, false], [-64, 18, true],
  [18, -62, false], [-18, 64, true], [40, -58, false], [-40, 60, true],
]

const EXTRA_SLOTS: [number, number, boolean][] = (() => {
  const out: [number, number, boolean][] = []
  const seen = new Set<string>()
  const add = (dx: number, dy: number, left: boolean) => {
    const key = `${dx},${dy},${left ? 1 : 0}`
    if (seen.has(key)) return
    seen.add(key)
    out.push([dx, dy, left])
  }
  for (const dist of [20, 32, 44, 58, 72, 86]) {
    add(dist, -10, false)
    add(dist, 16, false)
    add(-dist, -10, true)
    add(-dist, 16, true)
    add(12, -dist, false)
    add(-12, -dist, true)
    add(12, dist, false)
    add(-12, dist, true)
    for (let deg = 0; deg < 360; deg += 30) {
      const rad = (deg * Math.PI) / 180
      const dx = Math.round(Math.cos(rad) * dist)
      const dy = Math.round(Math.sin(rad) * dist)
      if (dx > 4) add(dx, dy, false)
      else if (dx < -4) add(dx, dy, true)
    }
  }
  return out
})()

function markColor(row: LeagueMetaRow) {
  const gap = ((row.five_oh_share ?? 0) - row.meta_share) * 100
  if (Math.abs(gap) < 0.4) return THEME.dim
  return gap > 0 ? THEME.good : THEME.bad
}

function TooltipBody({ active, payload }: TooltipContentProps) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload as Point
  const index = leagueIndex(p.src)
  return (
    <div className="rounded-2xl border border-line bg-bg px-3 py-2 text-xs text-ink shadow-xl">
      <div className="mb-1 text-sm font-semibold">{p.name}</div>
      <div>Meta share: {p.x.toFixed(1)}%</div>
      <div>5-0 share: {p.y.toFixed(1)}%</div>
      <div>Stored lists: {p.src.lists.toLocaleString()}</div>
      <div>5-0 lists: {p.src.five_oh.toLocaleString()}</div>
      <div>5-0s vs meta: {index === null ? '–' : `${index.toFixed(2)}×`}</div>
    </div>
  )
}

function Dot({ cx = 0, cy = 0, fill, payload }: { cx?: number; cy?: number; fill?: string; payload?: Point }) {
  return (
    <g data-league-point={payload?.id}>
      <circle cx={cx} cy={cy} r={11} fill="transparent" />
      <rect
        x={cx - 4}
        y={cy - 4}
        width={8}
        height={8}
        fill={fill}
        opacity={payload?.solid ? 1 : 0.38}
      />
    </g>
  )
}

function LeagueLabels({ points }: { points: Point[] }) {
  const xScale = useXAxisScale()
  const yScale = useYAxisScale()
  const plotArea = usePlotArea()
  const chartWidth = useChartWidth()
  const fontsVersion = useFontsVersion()

  const items = useMemo<PlacedLabel[]>(() => {
    void fontsVersion
    if (!xScale || !yScale || !plotArea || !chartWidth || chartWidth < 640) return []
    const plotLeft = plotArea.x
    const plotRight = plotArea.x + plotArea.width
    const plotTop = plotArea.y
    const plotBottom = plotArea.y + plotArea.height

    const marks: { id: string; cx: number; cy: number; box: Box }[] = []
    const markById = new Map<string, { cx: number; cy: number }>()
    for (const p of points) {
      const cx = xScale(p.x)
      const cy = yScale(p.y)
      if (cx == null || cy == null || !Number.isFinite(cx) || !Number.isFinite(cy)) continue
      if (cx < plotLeft - 2 || cx > plotRight + 2 || cy < plotTop - 2 || cy > plotBottom + 2) continue
      markById.set(p.id, { cx, cy })
      marks.push({ id: p.id, cx, cy, box: { l: cx - 9, r: cx + 9, t: cy - 9, b: cy + 9 } })
    }

    const refLabelObstacle: Box = {
      l: plotRight - 144,
      r: plotRight,
      t: plotBottom - 26,
      b: plotBottom,
    }

    const placed: Box[] = []
    const leaders: Leader[] = []
    const out: PlacedLabel[] = []
    const placedIds = new Set<string>()
    const ranked = [...points]
      .filter((p) => p.solid && markById.has(p.id))
      .sort((a, b) => b.src.five_oh - a.src.five_oh || b.src.lists - a.src.lists)

    const clear = (pointId: string, label: Box, line: Leader) => {
      if (label.l < plotLeft + 6 || label.r > plotRight - 4 || label.t < plotTop + 4 || label.b > plotBottom - 6) return false
      if (overlaps(label, refLabelObstacle, 2)) return false
      if (placed.some((other) => overlaps(label, other, 5))) return false
      if (marks.some((mark) => overlaps(label, mark.box, 2))) return false
      if (placed.some((other) => segmentHitsBox(line, other))) return false
      if (leaders.some((other) => segmentsCross(line, other) || segmentHitsBox(other, label))) return false
      if (marks.some((mark) => mark.id !== pointId && distToSegment(mark.cx, mark.cy, line) < 7.5)) return false
      return true
    }

    const tryPlace = (point: Point, candidates: [number, number, boolean][]) => {
      const mark = markById.get(point.id)
      if (!mark) return false
      const width = measureTextWidth(point.name, LEAGUE_FONT, 6.8, 6)
      const ordered = point.x < 4 ? [...candidates].sort((a, b) => Number(a[2]) - Number(b[2])) : candidates
      for (const [dx, dy, left] of ordered) {
        const x = mark.cx + dx
        const y = mark.cy + dy
        const label: Box = left
          ? { l: x - width, r: x, t: y - 12, b: y + 4 }
          : { l: x, r: x + width, t: y - 12, b: y + 4 }
        const line: Leader = { x1: mark.cx, y1: mark.cy, x2: left ? x + 3 : x - 3, y2: y - 4 }
        if (!clear(point.id, label, line)) continue
        placed.push(label)
        leaders.push(line)
        placedIds.add(point.id)
        out.push({ id: point.id, name: point.name, x, y, left, line })
        return true
      }
      return false
    }

    for (const point of ranked) tryPlace(point, PRIMARY_SLOTS)
    for (const point of ranked) {
      if (placedIds.has(point.id)) continue
      tryPlace(point, EXTRA_SLOTS)
    }
    return out
  }, [points, xScale, yScale, plotArea, chartWidth, fontsVersion])

  if (items.length === 0) return null

  return (
    <>
      <ZIndexLayer zIndex={DefaultZIndexes.line}>
        <g pointerEvents="none">
          {items.map((item) => (
            <line
              key={item.id}
              data-league-leader={item.id}
              x1={item.line.x1}
              y1={item.line.y1}
              x2={item.line.x2}
              y2={item.line.y2}
              stroke={THEME.stem}
              strokeWidth={1}
              opacity={0.85}
            />
          ))}
        </g>
      </ZIndexLayer>
      <ZIndexLayer zIndex={DefaultZIndexes.label}>
        <g pointerEvents="none">
          {items.map((item) => (
            <text
              key={item.id}
              data-league-label={item.id}
              x={item.x}
              y={item.y}
              textAnchor={item.left ? 'end' : 'start'}
              fill={THEME.ink}
              fontSize={11}
              fontFamily="JetBrains Mono, ui-monospace, monospace"
              stroke={THEME.bg}
              strokeWidth={3}
              paintOrder="stroke"
            >
              {item.name}
            </text>
          ))}
        </g>
      </ZIndexLayer>
    </>
  )
}

export default function LeagueSharePlot({ rows, summary }: { rows: LeagueMetaRow[]; summary?: string }) {
  const navigate = useNavigate()
  const { search } = useLocation()
  const [picked, setPicked] = useState<string | null>(null)
  const points: Point[] = useMemo(
    () =>
      rows
        .filter((row) => row.meta_share > 0 && row.five_oh_share !== null)
        .map((row) => ({
          id: row.id,
          name: row.name,
          x: row.meta_share * 100,
          y: (row.five_oh_share ?? 0) * 100,
          fill: markColor(row),
          solid: isSolidLeagueSample(row),
          src: row,
        })),
    [rows],
  )
  const axisMax = useMemo(() => {
    const peak = Math.max(8, ...points.flatMap((p) => [p.x, p.y]))
    return Math.ceil(peak + 1)
  }, [points])

  if (points.length === 0) {
    return <p className="p-6 text-sm text-dim">No classified MTGO 5-0 lists match this view.</p>
  }

  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-[11px] text-dim" data-testid="league-share-legend">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span><i className="mr-1 inline-block h-2 w-2 bg-good" />5-0 share above meta share</span>
          <span><i className="mr-1 inline-block h-2 w-2 bg-bad" />5-0 share below meta share</span>
          <span><i className="mr-1 inline-block h-2 w-2 bg-dim" />Within 0.4 points</span>
          <span><i className="mr-1 inline-block h-2 w-2 bg-dim opacity-40" />Thin sample</span>
        </div>
        {summary && <span className="font-mono text-[11px] text-dim" data-testid="league-share-summary">{summary}</span>}
      </div>
      <div className="relative z-0 h-[420px] w-full overflow-hidden rounded-2xl border border-line sm:h-[520px]">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 16, right: 24, bottom: 28, left: 8 }}>
            <CartesianGrid stroke={THEME.line} strokeDasharray="3 3" />
            <XAxis
              type="number"
              dataKey="x"
              domain={[0, axisMax]}
              tickFormatter={(v: number) => `${v}%`}
              stroke={THEME.dim}
              label={{ value: 'Meta share', position: 'insideBottom', offset: -16, fill: THEME.dim, fontSize: 12 }}
            />
            <YAxis
              type="number"
              dataKey="y"
              domain={[0, axisMax]}
              tickFormatter={(v: number) => `${v}%`}
              stroke={THEME.dim}
              width={48}
              label={{ value: '5-0 share', angle: -90, position: 'insideLeft', offset: 8, fill: THEME.dim, fontSize: 12 }}
            />
            <ReferenceLine
              segment={[{ x: 0, y: 0 }, { x: axisMax, y: axisMax }]}
              stroke={THEME.accent}
              strokeDasharray="5 5"
              label={{ value: 'as often as played', fill: THEME.accent, fontSize: 12, position: 'insideBottomRight' }}
            />
            <Tooltip
              content={TooltipBody}
              cursor={{ strokeDasharray: '3 3', stroke: THEME.dim }}
              isAnimationActive={false}
              trigger={hoverPreviewEnabled() ? 'hover' : 'click'}
              wrapperStyle={{ zIndex: 20, outline: 'none' }}
            />
            <Scatter
              data={points}
              isAnimationActive={false}
              shape={(props: unknown) => <Dot {...(props as { cx?: number; cy?: number; fill?: string; payload?: Point })} />}
              onClick={(p: unknown) => {
                const hit = p as { id?: string; payload?: { id?: string } }
                const id = hit.payload?.id ?? hit.id
                if (!id) return
                if (!hoverPreviewEnabled() && picked !== id) {
                  setPicked(id)
                  return
                }
                setPicked(null)
                navigate({ pathname: `/archetype/${id}`, search })
              }}
              style={{ cursor: 'pointer' }}
            >
              {points.map((p) => (
                <Cell key={p.id} fill={p.fill} />
              ))}
            </Scatter>
            <LeagueLabels points={points} />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
