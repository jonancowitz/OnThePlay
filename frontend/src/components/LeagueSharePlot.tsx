import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts'
import { isSolidLeagueSample, leagueIndex } from '../features/league-share'
import { hoverPreviewEnabled } from '../lib'
import { THEME } from '../theme'
import type { LeagueShareRow } from '../types'

interface Point {
  id: string
  name: string
  x: number
  y: number
  fill: string
  solid: boolean
  src: LeagueShareRow
}

function markColor(row: LeagueShareRow) {
  const gap = ((row.five_oh_share ?? 0) - (row.challenge_share ?? 0)) * 100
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
      <div>Challenge share: {(p.x).toFixed(1)}%</div>
      <div>5-0 share: {(p.y).toFixed(1)}%</div>
      <div>Challenge lists: {p.src.challenge}</div>
      <div>5-0 lists: {p.src.five_oh}</div>
      <div>5-0s vs play: {index === null ? '–' : `${index.toFixed(2)}×`}</div>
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

export default function LeagueSharePlot({ rows }: { rows: LeagueShareRow[] }) {
  const navigate = useNavigate()
  const { search } = useLocation()
  const wrapRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 960, height: 520 })
  const [labels, setLabels] = useState<Record<string, { x: number; y: number; left: boolean; cx: number; cy: number }>>({})
  const [picked, setPicked] = useState<string | null>(null)
  const points: Point[] = useMemo(
    () =>
      rows
        .filter((row) => row.challenge > 0 && row.challenge_share !== null && row.five_oh_share !== null)
        .map((row) => ({
          id: row.id,
          name: row.name,
          x: (row.challenge_share ?? 0) * 100,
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
  const narrow = size.width < 640

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (narrow) {
      setLabels((prev) => (Object.keys(prev).length ? {} : prev))
      return
    }
    let cancelled = false
    const run = () => {
      if (cancelled) return
      const root = wrapRef.current
      const svg = root?.querySelector('svg')
      if (!svg || !root?.querySelector('[data-league-point]')) {
        requestAnimationFrame(run)
        return
      }
      const origin = root.getBoundingClientRect()
      const axisLine = svg.querySelector('.recharts-xAxis .recharts-cartesian-axis-line')
      const axisY = axisLine ? axisLine.getBoundingClientRect().top - origin.top : origin.height - 48
      const markBoxes = [...svg.querySelectorAll('[data-league-point]')].map((node) => {
        const mark = node.querySelector('rect')
        const box = mark?.getBoundingClientRect()
        return {
          id: node.getAttribute('data-league-point') ?? '',
          l: (box?.left ?? 0) - origin.left - 5,
          r: (box?.right ?? 0) - origin.left + 5,
          t: (box?.top ?? 0) - origin.top - 5,
          b: (box?.bottom ?? 0) - origin.top + 5,
          cx: ((box?.left ?? 0) + (box?.right ?? 0)) / 2 - origin.left,
          cy: ((box?.top ?? 0) + (box?.bottom ?? 0)) / 2 - origin.top,
        }
      })
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      if (ctx) ctx.font = '11px "JetBrains Mono", ui-monospace, monospace'
      const textWidth = (name: string) => Math.ceil(ctx?.measureText(name).width ?? name.length * 6.6) + 2
      type Box = { l: number; r: number; t: number; b: number }
      const placed: Box[] = []
      const leaders: { x1: number; y1: number; x2: number; y2: number }[] = []
      const next: Record<string, { x: number; y: number; left: boolean; cx: number; cy: number }> = {}
      const ranked = [...points].filter((p) => p.solid).sort((a, b) => b.src.five_oh - a.src.five_oh || b.src.challenge - a.src.challenge)
      const slots: [number, number, boolean][] = [
        [16, -12, false], [16, 18, false], [-16, -12, true], [-16, 18, true],
        [22, -24, false], [-22, -24, true], [22, 28, false], [-22, 28, true],
        [12, -34, false], [-12, 36, true], [34, 4, false], [-34, 4, true],
        [38, -18, false], [-38, 20, true], [14, 42, false], [-14, -40, true],
        [46, -30, false], [46, 32, false], [10, -48, false], [10, 50, false],
        [54, 4, false], [-22, 48, true], [26, -50, false], [-26, 52, true],
        [64, -12, false], [-64, -12, true], [64, 18, false], [-64, 18, true],
        [18, -62, false], [-18, 64, true], [40, -58, false], [-40, 60, true],
      ]
      const hits = (a: Box, b: Box, pad = 4) => a.l < b.r + pad && a.r + pad > b.l && a.t < b.b + pad && a.b + pad > b.t
      const orient = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
      const crosses = (a: { x1: number; y1: number; x2: number; y2: number }, b: { x1: number; y1: number; x2: number; y2: number }) => {
        const d1 = orient(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1)
        const d2 = orient(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2)
        const d3 = orient(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1)
        const d4 = orient(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2)
        return d1 * d2 < 0 && d3 * d4 < 0
      }
      const segmentHits = (line: { x1: number; y1: number; x2: number; y2: number }, box: Box) => {
        const inside = (x: number, y: number) => x >= box.l && x <= box.r && y >= box.t && y <= box.b
        if (inside(line.x1, line.y1) || inside(line.x2, line.y2)) return true
        const edges = [
          { x1: box.l, y1: box.t, x2: box.r, y2: box.t },
          { x1: box.r, y1: box.t, x2: box.r, y2: box.b },
          { x1: box.r, y1: box.b, x2: box.l, y2: box.b },
          { x1: box.l, y1: box.b, x2: box.l, y2: box.t },
        ]
        return edges.some((edge) => crosses(line, edge))
      }
      const clear = (pointId: string, label: Box, line: { x1: number; y1: number; x2: number; y2: number }) => {
        if (label.l < 56 || label.r > origin.width - 6 || label.t < 6 || label.b > axisY - 6) return false
        if (placed.some((other) => hits(label, other, 5))) return false
        if (markBoxes.some((mark) => hits(label, mark, 2))) return false
        if (placed.some((other) => segmentHits(line, other))) return false
        if (leaders.some((other) => crosses(line, other) || segmentHits(other, label))) return false
        if (markBoxes.some((mark) => mark.id !== pointId && segmentHits(line, { l: mark.l + 3, r: mark.r - 3, t: mark.t + 3, b: mark.b - 3 }))) return false
        return true
      }
      const tryPlace = (point: Point, candidates: [number, number, boolean][]) => {
        const mark = markBoxes.find((item) => item.id === point.id)
        if (!mark) return false
        const width = textWidth(point.name)
        const ordered = point.x < 4 ? [...candidates].sort((a, b) => Number(a[2]) - Number(b[2])) : candidates
        for (const [dx, dy, left] of ordered) {
          const x = mark.cx + dx
          const y = mark.cy + dy
          const label = left ? { l: x - width, r: x, t: y - 12, b: y + 4 } : { l: x, r: x + width, t: y - 12, b: y + 4 }
          const line = { x1: mark.cx, y1: mark.cy, x2: left ? x + 3 : x - 3, y2: y - 3 }
          if (!clear(point.id, label, line)) continue
          placed.push(label)
          leaders.push(line)
          next[point.id] = { x, y, left, cx: mark.cx, cy: mark.cy }
          return true
        }
        return false
      }
      for (const point of ranked) tryPlace(point, slots)
      for (const point of ranked) {
        if (next[point.id]) continue
        const extra: [number, number, boolean][] = []
        for (const dist of [20, 32, 44, 58, 72]) {
          extra.push([dist, -10, false], [dist, 16, false], [-dist, -10, true], [-dist, 16, true], [12, -dist, false], [-12, -dist, true], [12, dist, false], [-12, dist, true])
        }
        tryPlace(point, extra)
      }
      setLabels((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
      requestAnimationFrame(() => {
        if (cancelled || !wrapRef.current) return
        const live = wrapRef.current
        const liveOrigin = live.getBoundingClientRect()
        const kept: Box[] = []
        const pruned: typeof next = {}
        for (const point of ranked) {
          const place = next[point.id]
          const node = live.querySelector(`[data-league-label="${CSS.escape(point.id)}"]`)
          if (!place || !node) continue
          const box = node.getBoundingClientRect()
          const label = { l: box.left - liveOrigin.left - 2, r: box.right - liveOrigin.left + 2, t: box.top - liveOrigin.top - 2, b: box.bottom - liveOrigin.top + 2 }
          const line = { x1: place.cx, y1: place.cy, x2: place.left ? place.x + 3 : place.x - 3, y2: place.y - 3 }
          if (kept.some((other) => hits(label, other, 4))) continue
          if (markBoxes.some((mark) => hits(label, { l: mark.l + 1, r: mark.r - 1, t: mark.t + 1, b: mark.b - 1 }, 3))) continue
          if (markBoxes.some((mark) => mark.id !== point.id && segmentHits(line, { l: mark.l + 4, r: mark.r - 4, t: mark.t + 4, b: mark.b - 4 }))) continue
          kept.push(label)
          pruned[point.id] = place
        }
        setLabels((prev) => (JSON.stringify(prev) === JSON.stringify(pruned) ? prev : pruned))
      })
    }
    run()
    return () => {
      cancelled = true
    }
  }, [narrow, points, size.width, size.height, axisMax])

  if (points.length === 0) {
    return <p className="p-6 text-sm text-dim">No classified challenge lists match this view.</p>
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[11px] text-dim">
        <span><i className="mr-1 inline-block h-2 w-2 bg-good" />5-0 share above challenge share</span>
        <span><i className="mr-1 inline-block h-2 w-2 bg-bad" />5-0 share below challenge share</span>
        <span><i className="mr-1 inline-block h-2 w-2 bg-dim" />Within 0.4 points</span>
        <span><i className="mr-1 inline-block h-2 w-2 bg-dim opacity-40" />Thin sample</span>
      </div>
      <div ref={wrapRef} className="relative z-0 h-[420px] w-full overflow-hidden rounded-2xl border border-line sm:h-[520px]">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 16, right: 24, bottom: 28, left: 8 }}>
            <CartesianGrid stroke={THEME.line} strokeDasharray="3 3" />
            <XAxis
              type="number"
              dataKey="x"
              domain={[0, axisMax]}
              tickFormatter={(v: number) => `${v}%`}
              stroke={THEME.dim}
              label={{ value: 'Challenge share', position: 'insideBottom', offset: -16, fill: THEME.dim, fontSize: 12 }}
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
          </ScatterChart>
        </ResponsiveContainer>
        {!narrow && (
          <svg className="pointer-events-none absolute inset-0 z-0 h-full w-full">
            {points.map((p) => {
              const place = labels[p.id]
              if (!place) return null
              return (
                <g key={p.id}>
                  <line x1={place.cx} y1={place.cy} x2={place.left ? place.x + 3 : place.x - 3} y2={place.y - 3} stroke={THEME.stem} strokeWidth={1} opacity={0.85} />
                  <text
                    data-league-label={p.id}
                    x={place.x}
                    y={place.y}
                    textAnchor={place.left ? 'end' : 'start'}
                    fill={THEME.ink}
                    fontSize={11}
                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                    stroke={THEME.bg}
                    strokeWidth={3}
                    paintOrder="stroke"
                  >
                    {p.name}
                  </text>
                </g>
              )
            })}
          </svg>
        )}
      </div>
    </div>
  )
}
