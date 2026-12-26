import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  CartesianGrid,
  Cell,
  DefaultZIndexes,
  ErrorBar,
  ReferenceArea,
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
import { hasRate, pct, winRateWithCi } from '../lib'
import { THEME } from '../theme'
import type { Archetype } from '../types'

type Quadrant = 'tier1' | 'under' | 'over' | 'fringe'
const QUAD_COLOR: Record<Quadrant, string> = {
  tier1: THEME.good,
  under: THEME.under,
  over: THEME.bad,
  fringe: THEME.dim,
}

interface Point {
  id: string
  name: string
  x: number
  y: number
  err: [number, number]
  quad: Quadrant
  src: Archetype
}

interface PlacedLabel {
  id: string
  labelX: number
  labelY: number
  left: boolean
  lines: string[]
  line: Leader
}

function TooltipBody({ active, payload }: TooltipContentProps) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload as Point
  return (
    <div className="rounded-2xl border border-line bg-bg/95 px-3 py-2 text-xs shadow-xl">
      <div className="mb-1 text-sm font-semibold">{p.name}</div>
      <div>Meta share: {pct(p.src.meta_share)}</div>
      <div>Win rate: {winRateWithCi(p.src)}</div>
      <div>95% CI: {pct(p.src.ci_low)} to {pct(p.src.ci_high)}</div>
      <div>n = {p.src.n}</div>
    </div>
  )
}

const HOVER_COLOR = THEME.accent
const Y_PAD = 2

type DotProps = { cx?: number; cy?: number; fill?: string; payload?: Point }

function Dot({ cx = 0, cy = 0, fill, payload }: DotProps) {
  return (
    <g data-point-id={payload?.id}>
      <circle cx={cx} cy={cy} r={11} fill="transparent" />
      <rect className="scatter-mark" x={cx - 4} y={cy - 4} width={8} height={8} fill={fill} />
    </g>
  )
}

function HoverDot({ cx = 0, cy = 0 }: DotProps) {
  return <rect x={cx - 6} y={cy - 6} width={12} height={12} fill={HOVER_COLOR} stroke="#fff" strokeWidth={1.5} style={{ pointerEvents: 'none' }} />
}

function fittedDomain(points: Point[]) {
  const yLows = points.flatMap((p) => [p.y, p.y - p.err[0]])
  const yHighs = points.flatMap((p) => [p.y, p.y + p.err[1]])
  const yMin = Math.max(0, Math.floor(Math.min(...yLows, 45) / 5) * 5 - 5)
  const peak = Math.max(...yHighs, 50)
  const yMax = Math.min(100, Math.ceil(peak + Y_PAD))
  return { yMin, yMax: Math.max(yMax, yMin + 10) }
}

function axisTicks(yMin: number, yMax: number) {
  const start = Math.ceil(yMin / 5) * 5
  const ticks: number[] = []
  for (let v = start; v <= yMax; v += 5) ticks.push(v)
  if (!ticks.includes(yMin)) ticks.unshift(yMin)
  if (!ticks.includes(yMax)) ticks.push(yMax)
  return ticks
}

function wrapName(name: string): string[] | null {
  const parts = name.split(' ')
  if (parts.length < 2) return null
  let best: string[] | null = null
  let bestWidth = Infinity
  for (let i = 1; i < parts.length; i++) {
    const lines = [parts.slice(0, i).join(' '), parts.slice(i).join(' ')]
    const width = Math.max(lines[0].length, lines[1].length)
    if (width < bestWidth) {
      best = lines
      bestWidth = width
    }
  }
  return best
}

function measureLabel(lines: string[], fontSize: number) {
  const font = `${fontSize}px Inter, ui-sans-serif, system-ui, sans-serif`
  const lineStep = fontSize + 2
  return {
    width: Math.max(...lines.map((line) => measureTextWidth(line, font, fontSize * 0.62, 8))),
    height: fontSize + 5 + (lines.length - 1) * lineStep,
  }
}

function labelBox(labelX: number, labelY: number, left: boolean, width: number, lines: number, fontSize: number): Box {
  const lineStep = fontSize + 2
  const t = labelY - fontSize - 1
  const b = labelY + (lines - 1) * lineStep + 4
  return left ? { l: labelX - width, t, r: labelX, b } : { l: labelX, t, r: labelX + width, b }
}

function leaderFor(cx: number, cy: number, box: Box, left: boolean): Leader {
  const anchorX = left ? box.r + 3 : box.l - 3
  const anchorY = (box.t + box.b) / 2
  const vx = anchorX - cx
  const vy = anchorY - cy
  const len = Math.hypot(vx, vy) || 1
  return { x1: cx + (vx / len) * 6.5, y1: cy + (vy / len) * 6.5, x2: anchorX, y2: anchorY }
}

const PRIMARY_SLOTS: [number, number, boolean][] = [
  [18, 4, false], [-18, 4, true],
  [18, -14, false], [-18, -14, true],
  [18, 16, false], [-18, 16, true],
  [10, -20, false], [-10, -20, true],
  [10, 22, false], [-10, 22, true],
  [0, -22, false], [0, 24, false],
  [26, -18, false], [-26, -18, true],
  [26, 20, false], [-26, 20, true],
  [28, 4, false], [-28, 4, true],
  [16, -30, false], [-16, -30, true],
  [16, 32, false], [-16, 32, true],
  [22, -40, false], [-22, -40, true],
  [22, 42, false], [-22, 42, true],
  [36, -24, false], [-36, -24, true],
  [36, 26, false], [-36, 26, true],
  [40, 4, false], [-40, 4, true],
  [12, -48, false], [-12, -48, true],
  [12, 50, false], [-12, 50, true],
  [28, -52, false], [-28, -52, true],
  [28, 54, false], [-28, 54, true],
  [48, -16, false], [-48, -16, true],
  [48, 18, false], [-48, 18, true],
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
  for (const dist of [56, 70, 84, 98]) {
    for (let deg = 0; deg < 360; deg += 20) {
      const rad = (deg * Math.PI) / 180
      const dx = Math.round(Math.cos(rad) * dist)
      const dy = Math.round(Math.sin(rad) * dist)
      if (dx > 4) add(dx, dy, false)
      else if (dx < -4) add(dx, dy, true)
      else {
        add(8, dy, false)
        add(-8, dy, true)
      }
    }
  }
  return out
})()

function ScatterLabels({
  points,
  hovered,
  xMid,
  xMax,
  yMin,
  yMax,
}: {
  points: Point[]
  hovered?: Point
  xMid: number
  xMax: number
  yMin: number
  yMax: number
}) {
  const xScale = useXAxisScale()
  const yScale = useYAxisScale()
  const plotArea = usePlotArea()
  const chartWidth = useChartWidth()
  const fontsVersion = useFontsVersion()
  const fontSize = 11

  const { items, placedIds } = useMemo(() => {
    void fontsVersion
    if (!xScale || !yScale || !plotArea || !chartWidth || chartWidth < 640) {
      return { items: [] as PlacedLabel[], placedIds: new Set<string>() }
    }
    const plotLeft = plotArea.x
    const plotRight = plotArea.x + plotArea.width
    const plotTop = plotArea.y
    const plotBottom = plotArea.y + plotArea.height

    const centers = new Map<string, { cx: number; cy: number }>()
    const obstacles: Box[] = []

    for (const p of points) {
      const cx = xScale(p.x)
      const cy = yScale(p.y)
      if (cx == null || cy == null || !Number.isFinite(cx) || !Number.isFinite(cy)) continue

      const rawTop = yScale(p.y + p.err[1])
      const rawBot = yScale(p.y - p.err[0])
      if (rawTop != null && rawBot != null && Number.isFinite(rawTop) && Number.isFinite(rawBot)) {
        const stemLo = Math.min(rawTop, rawBot)
        const stemHi = Math.max(rawTop, rawBot)
        if (stemHi >= plotTop && stemLo <= plotBottom) {
          const clampedTop = Math.max(plotTop, stemLo)
          const clampedBot = Math.min(plotBottom, stemHi)
          obstacles.push({ l: cx - 7, t: clampedTop - 2, r: cx + 7, b: clampedBot + 2 })
          if (stemLo >= plotTop && stemLo <= plotBottom) {
            obstacles.push({ l: cx - 5, t: stemLo - 5, r: cx + 5, b: stemLo + 5 })
          }
          if (stemHi >= plotTop && stemHi <= plotBottom) {
            obstacles.push({ l: cx - 5, t: stemHi - 5, r: cx + 5, b: stemHi + 5 })
          }
        }
      }

      if (cx < plotLeft - 2 || cx > plotRight + 2 || cy < plotTop - 2 || cy > plotBottom + 2) continue
      centers.set(p.id, { cx, cy })
      obstacles.push({ l: cx - 10, t: cy - 10, r: cx + 10, b: cy + 10 })
    }

    const quadFont = '600 13px Inter, ui-sans-serif, system-ui, sans-serif'
    const quadW = (label: string) => measureTextWidth(label, quadFont, 7.8, 18)
    if (yMax > 50 && xMid > 0) {
      obstacles.push({ l: plotLeft, t: plotTop, r: plotLeft + quadW('Underplayed / Strong'), b: plotTop + 28 })
    }
    if (yMax > 50 && xMid < xMax) {
      obstacles.push({ l: plotRight - quadW('Popular / Winning'), t: plotTop, r: plotRight, b: plotTop + 28 })
    }
    if (yMin < 50 && xMid > 0) {
      obstacles.push({ l: plotLeft, t: plotBottom - 28, r: plotLeft + quadW('Fringe'), b: plotBottom })
    }
    if (yMin < 50 && xMid < xMax) {
      obstacles.push({ l: plotRight - quadW('Overplayed'), t: plotBottom - 28, r: plotRight, b: plotBottom })
    }

    const placed: { box: Box; line: Leader }[] = []
    const out: PlacedLabel[] = []
    const ids = new Set<string>()
    const ranked = [...points]
      .filter((p) => centers.has(p.id))
      .sort((a, b) => b.src.meta_share - a.src.meta_share || b.src.n - a.src.n)

    const fitsPrimary = (id: string, box: Box, line: Leader) => {
      if (box.l < plotLeft + 4 || box.r > plotRight - 4 || box.t < plotTop + 4 || box.b > plotBottom - 6) return false
      if (placed.some((other) => overlaps(box, other.box, 6))) return false
      if (obstacles.some((other) => overlaps(box, other, 2))) return false
      if (Math.hypot(line.x2 - line.x1, line.y2 - line.y1) < 10) return false
      if (placed.some((other) => segmentsCross(line, other.line) || segmentHitsBox(line, other.box))) return false
      if (placed.some((other) => segmentHitsBox(other.line, box))) return false
      for (const [otherId, other] of centers) {
        if (otherId === id) continue
        if (distToSegment(other.cx, other.cy, line) < 7.5) return false
      }
      return true
    }

    for (const p of ranked) {
      const center = centers.get(p.id)
      if (!center) continue
      const { cx, cy } = center
      const wrapped = wrapName(p.name)
      const variants = (wrapped && p.name.length > 14 ? [wrapped, [p.name]] : [[p.name], wrapped]).filter(
        (lines): lines is string[] => !!lines,
      )
      let chosen: { item: PlacedLabel; box: Box; line: Leader } | null = null
      for (const lines of variants) {
        const text = measureLabel(lines, fontSize)
        for (const [dx, dy, left] of PRIMARY_SLOTS) {
          const labelX = cx + dx
          const labelY = cy + dy
          const box = labelBox(labelX, labelY, left, text.width, lines.length, fontSize)
          const line = leaderFor(cx, cy, box, left)
          if (!fitsPrimary(p.id, box, line)) continue
          chosen = { item: { id: p.id, labelX, labelY, left, lines, line }, box, line }
          break
        }
        if (chosen) break
      }
      if (!chosen) continue
      ids.add(p.id)
      out.push(chosen.item)
      placed.push({ box: chosen.box, line: chosen.line })
    }

    const fitsExtra = (id: string, cx: number, cy: number, box: Box, line: Leader) => {
      if (box.l < plotLeft + 4 || box.r > plotRight - 4 || box.t < plotTop + 4 || box.b > plotBottom - 6) return false
      const hit = { l: box.l - 2, t: box.t - 1, r: box.r + 2, b: box.b + 1 }
      if (placed.some((other) => overlaps(hit, other.box, 6))) return false
      if (obstacles.some((other) => overlaps(hit, other, 2))) return false
      const len = Math.hypot(line.x2 - line.x1, line.y2 - line.y1)
      if (len < 12 || len > 112) return false
      if (placed.some((other) => segmentsCross(line, other.line) || segmentHitsBox(line, other.box))) return false
      if (placed.some((other) => segmentHitsBox(other.line, hit))) return false
      for (const [otherId, other] of centers) {
        if (otherId === id) continue
        if (distToSegment(other.cx, other.cy, line) < 7.5) return false
      }
      const lx = (box.l + box.r) / 2
      const ly = (box.t + box.b) / 2
      const own = Math.hypot(lx - cx, ly - cy)
      for (const [otherId, other] of centers) {
        if (otherId === id) continue
        if (Math.hypot(lx - other.cx, ly - other.cy) + 8 < own) return false
      }
      return true
    }

    for (const p of ranked) {
      if (ids.has(p.id)) continue
      const center = centers.get(p.id)
      if (!center) continue
      const { cx, cy } = center
      const wrapped = wrapName(p.name)
      const variants = (wrapped ? [wrapped, [p.name]] : [[p.name]]).filter((lines): lines is string[] => !!lines)
      let chosen: { item: PlacedLabel; box: Box; line: Leader; score: number } | null = null
      for (const lines of variants) {
        const text = measureLabel(lines, fontSize)
        const candidates: { labelX: number; labelY: number; left: boolean }[] = []
        for (const [dx, dy, left] of EXTRA_SLOTS) {
          candidates.push({ labelX: cx + dx, labelY: cy + dy, left })
        }
        const minTop = Math.max(plotTop + 4, Math.floor(cy - 112))
        const maxTop = Math.min(plotBottom - text.height - 6, Math.ceil(cy + 112))
        const minLeft = Math.max(plotLeft + 4, Math.floor(cx - 112 - text.width))
        const maxLeft = Math.min(plotRight - text.width - 4, Math.ceil(cx + 112))
        for (let top = minTop; top <= maxTop; top += 7) {
          for (let leftEdge = minLeft; leftEdge <= maxLeft; leftEdge += 7) {
            const nearestX = Math.max(leftEdge, Math.min(cx, leftEdge + text.width))
            const nearestY = Math.max(top, Math.min(cy, top + text.height))
            if (Math.hypot(nearestX - cx, nearestY - cy) > 112) continue
            const left = leftEdge + text.width / 2 < cx
            candidates.push({
              labelX: left ? leftEdge + text.width : leftEdge,
              labelY: top + fontSize + 1,
              left,
            })
          }
        }
        for (const candidate of candidates) {
          const box = labelBox(candidate.labelX, candidate.labelY, candidate.left, text.width, lines.length, fontSize)
          const line = leaderFor(cx, cy, box, candidate.left)
          if (!fitsExtra(p.id, cx, cy, box, line)) continue
          const len = Math.hypot(line.x2 - line.x1, line.y2 - line.y1)
          const score = len + (lines.length > 1 ? 0 : 6)
          if (!chosen || score < chosen.score) {
            chosen = {
              item: { id: p.id, labelX: candidate.labelX, labelY: candidate.labelY, left: candidate.left, lines, line },
              box,
              line,
              score,
            }
          }
        }
      }
      if (!chosen) continue
      ids.add(p.id)
      out.push(chosen.item)
      placed.push({ box: chosen.box, line: chosen.line })
    }

    return { items: out, placedIds: ids }
  }, [points, xScale, yScale, plotArea, chartWidth, xMid, xMax, yMin, yMax, fontsVersion])

  const hoverCoords = useMemo(() => {
    if (!hovered || placedIds.has(hovered.id) || !xScale || !yScale || !plotArea || !chartWidth || chartWidth < 640) {
      return null
    }
    const cx = xScale(hovered.x)
    const cy = yScale(hovered.y)
    if (cx == null || cy == null || !Number.isFinite(cx) || !Number.isFinite(cy)) return null
    const left = cx + 140 > plotArea.x + plotArea.width
    return { x: left ? cx - 11 : cx + 11, y: cy + 4, left, name: hovered.name }
  }, [hovered, placedIds, xScale, yScale, plotArea, chartWidth])

  if (items.length === 0 && !hoverCoords) return null

  return (
    <ZIndexLayer zIndex={DefaultZIndexes.label}>
      <g pointerEvents="none">
        {items.map((item) => (
          <g key={item.id}>
            <line
              x1={item.line.x1}
              y1={item.line.y1}
              x2={item.line.x2}
              y2={item.line.y2}
              stroke={THEME.stem}
              strokeWidth={1.15}
              opacity={0.9}
              data-testid="scatter-leader"
              data-leader-id={item.id}
            />
            <text
              x={item.labelX}
              y={item.labelY}
              textAnchor={item.left ? 'end' : 'start'}
              fill={THEME.ink}
              fontSize={fontSize}
              stroke={THEME.bg}
              strokeWidth={3}
              paintOrder="stroke"
              data-testid="scatter-label"
              data-label-id={item.id}
            >
              {item.lines.map((line, i) => (
                <tspan key={i} x={item.labelX} dy={i === 0 ? 0 : fontSize + 2}>
                  {line}
                </tspan>
              ))}
            </text>
          </g>
        ))}
        {hoverCoords && (
          <text
            x={hoverCoords.x}
            y={hoverCoords.y}
            textAnchor={hoverCoords.left ? 'end' : 'start'}
            fill={HOVER_COLOR}
            fontSize={12}
            fontWeight={600}
            stroke={THEME.bg}
            strokeWidth={3}
            paintOrder="stroke"
          >
            {hoverCoords.name}
          </text>
        )}
      </g>
    </ZIndexLayer>
  )
}

export default function ScatterPlot({
  archetypes: all,
  scaleArchetypes,
}: {
  archetypes: Archetype[]
  scaleArchetypes?: Archetype[]
}) {
  const navigate = useNavigate()
  const { search } = useLocation()
  const [hoverId, setHoverId] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 960, height: 540 })

  const scaleFrom = scaleArchetypes ?? all
  const avgShare = scaleFrom.length > 0 ? 1 / scaleFrom.length : 0
  const points: Point[] = useMemo(
    () =>
      all.filter(hasRate).map((a) => {
        const hi = a.meta_share >= avgShare
        const strong = a.win_rate >= 0.5
        return {
          id: a.id,
          name: a.name,
          x: a.meta_share * 100,
          y: a.win_rate * 100,
          err: [(a.win_rate - a.ci_low) * 100, (a.ci_high - a.win_rate) * 100],
          quad: hi ? (strong ? 'tier1' : 'over') : strong ? 'under' : 'fringe',
          src: a,
        }
      }),
    [all, avgShare],
  )
  const scalePoints = useMemo(() => scaleFrom.filter(hasRate), [scaleFrom])

  const fitted = useMemo(
    () => (points.length ? fittedDomain(points) : { yMin: 30, yMax: 70 }),
    [points],
  )
  const [autoZoom, setAutoZoom] = useState(true)
  const [yMinUser, setYMinUser] = useState(fitted.yMin)
  const [yMaxUser, setYMaxUser] = useState(fitted.yMax)
  const yMin = autoZoom ? fitted.yMin : Math.min(yMinUser, yMaxUser - 5)
  const yMax = autoZoom ? fitted.yMax : Math.max(yMaxUser, yMin + 5)
  const yTicks = axisTicks(yMin, yMax)
  const xMid = avgShare * 100

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  const hovered = points.find((p) => p.id === hoverId)
  const narrow = size.width < 640
  const rightmost = Math.max(...scalePoints.map((a) => a.meta_share * 100), 1)
  const xMax = narrow ? Math.ceil(rightmost + 0.6) : Math.ceil(rightmost + 2)

  const quadLabel = (text: string, color: string) => ({
    value: text,
    fill: color,
    fontSize: narrow ? 11 : 13,
    fontWeight: 600,
    opacity: 0.85,
  })

  const setManualMin = (value: number) => {
    setAutoZoom(false)
    setYMinUser(value)
    setYMaxUser((prev) => Math.max(autoZoom ? fitted.yMax : prev, value + 5))
  }
  const setManualMax = (value: number) => {
    setAutoZoom(false)
    setYMaxUser(value)
    setYMinUser((prev) => Math.min(autoZoom ? fitted.yMin : prev, value - 5))
  }

  return (
    <div className="w-full" data-testid="scatter-chart">
      <div className="mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-dim" data-testid="scatter-legend">
        <span><span className="mr-1 inline-block h-2 w-2 bg-good" />Above-average share, 50%+ wins</span>
        <span><span className="mr-1 inline-block h-2 w-2 bg-under" />Underplayed and strong</span>
        <span><span className="mr-1 inline-block h-2 w-2 bg-bad" />Overplayed</span>
        <span><span className="mr-1 inline-block h-2 w-2 bg-dim" />Fringe</span>
      </div>
      <div
        className="mb-2 flex flex-col gap-1.5 rounded-2xl border border-line bg-panel-2/40 px-3 py-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2"
        data-testid="scatter-zoom"
      >
        <div className="flex items-center justify-between gap-2 sm:justify-start">
          <span className="text-[11px] font-medium uppercase tracking-wider text-dim">Y-axis zoom</span>
          <button
            type="button"
            data-testid="scatter-zoom-auto"
            aria-pressed={autoZoom}
            onClick={() => {
              setAutoZoom(true)
              setYMinUser(fitted.yMin)
              setYMaxUser(fitted.yMax)
            }}
            className={`rounded-full border px-2.5 py-0.5 font-mono text-xs ${
              autoZoom ? 'border-accent bg-accent text-bg font-semibold' : 'border-line bg-panel text-dim hover:text-ink'
            }`}
          >
            Auto
          </button>
        </div>
        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-dim">
          <span className="w-10 shrink-0">Low</span>
          <input
            type="range"
            min={0}
            max={45}
            step={1}
            value={yMin}
            data-testid="scatter-ymin"
            aria-label="Win-rate axis minimum"
            onChange={(e) => setManualMin(Number(e.target.value))}
            className="h-7 w-full min-w-[8rem] accent-accent sm:h-6"
          />
          <span className="w-10 shrink-0 tabular-nums text-ink">{yMin}%</span>
        </label>
        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-dim">
          <span className="w-10 shrink-0">High</span>
          <input
            type="range"
            min={50}
            max={100}
            step={1}
            value={yMax}
            data-testid="scatter-ymax"
            aria-label="Win-rate axis maximum"
            onChange={(e) => setManualMax(Number(e.target.value))}
            className="h-7 w-full min-w-[8rem] accent-accent sm:h-6"
          />
          <span className="w-10 shrink-0 tabular-nums text-ink">{yMax}%</span>
        </label>
      </div>
      <div ref={wrapRef} className="h-[max(540px,calc(100vh-330px))] w-full overflow-hidden rounded-2xl border border-line">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 12, right: 24, bottom: 28, left: 8 }}>
            <CartesianGrid stroke={THEME.line} strokeDasharray="3 3" />
            <ReferenceArea x1={xMid} x2={xMax} y1={50} y2={yMax} fill={THEME.good} fillOpacity={0.05} ifOverflow="hidden" label={narrow ? undefined : { ...quadLabel('Popular / Winning', THEME.good), position: 'insideTopRight' }} />
            <ReferenceArea x1={0} x2={xMid} y1={50} y2={yMax} fill={THEME.under} fillOpacity={0.05} ifOverflow="hidden" label={narrow ? undefined : { ...quadLabel('Underplayed / Strong', THEME.under), position: 'insideTopLeft' }} />
            <ReferenceArea x1={xMid} x2={xMax} y1={yMin} y2={50} fill={THEME.bad} fillOpacity={0.05} ifOverflow="hidden" label={narrow ? undefined : { ...quadLabel('Overplayed', THEME.bad), position: 'insideBottomRight' }} />
            <ReferenceArea x1={0} x2={xMid} y1={yMin} y2={50} fill={THEME.dim} fillOpacity={0.04} ifOverflow="hidden" label={narrow ? undefined : { ...quadLabel('Fringe', THEME.dim), position: 'insideBottomLeft' }} />
            <ReferenceLine y={50} stroke={THEME.accent} strokeDasharray="4 4" />
            <ReferenceLine x={xMid} stroke={THEME.dim} strokeDasharray="4 4" />
            <XAxis
              type="number"
              dataKey="x"
              name="Meta share"
              domain={[0, xMax]}
              tickFormatter={(v: number) => `${v}%`}
              stroke={THEME.dim}
              label={{ value: 'Meta share', position: 'insideBottom', offset: -14, fill: THEME.dim, fontSize: 12 }}
            />
            <YAxis
              type="number"
              dataKey="y"
              name="Win rate"
              domain={[yMin, yMax]}
              ticks={yTicks}
              allowDataOverflow
              tickFormatter={(v: number) => `${v}%`}
              stroke={THEME.dim}
              label={{ value: 'Win rate (95% CI)', angle: -90, position: 'insideLeft', offset: 12, fill: THEME.dim, fontSize: 12, style: { textAnchor: 'middle' } }}
            />
            <Tooltip
              content={TooltipBody}
              cursor={{ strokeDasharray: '3 3', stroke: THEME.dim }}
              isAnimationActive={false}
              wrapperStyle={{ zIndex: 20, outline: 'none' }}
            />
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
              <ErrorBar dataKey="err" direction="y" stroke={THEME.stem} strokeWidth={1.5} width={6} isAnimationActive={false} />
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
              </Scatter>
            )}
            <ScatterLabels points={points} hovered={hovered} xMid={xMid} xMax={xMax} yMin={yMin} yMax={yMax} />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
