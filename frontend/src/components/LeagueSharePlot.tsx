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
      const origin = svg.getBoundingClientRect()
      const axisLine = svg.querySelector('.recharts-xAxis .recharts-cartesian-axis-line')
      const axisY = axisLine ? axisLine.getBoundingClientRect().top - origin.top : origin.height - 48
      const marks = [...svg.querySelectorAll('[data-league-point] rect')].map((mark) => {
        const box = mark.getBoundingClientRect()
        return {
          l: box.left - origin.left - 2,
          r: box.right - origin.left + 2,
          t: box.top - origin.top - 2,
          b: box.bottom - origin.top + 2,
        }
      })
      const placed: { l: number; r: number; t: number; b: number }[] = []
      const next: Record<string, { x: number; y: number; left: boolean; cx: number; cy: number }> = {}
      const ranked = [...points].filter((p) => p.solid).sort((a, b) => b.src.five_oh - a.src.five_oh || b.src.challenge - a.src.challenge)
      const slots: [number, number, boolean][] = [
        [14, -10, false], [14, 16, false], [-14, -10, true], [-14, 16, true],
        [20, -22, false], [-20, -22, true], [20, 26, false], [-20, 26, true],
        [10, -32, false], [-10, 34, true], [32, 4, false], [-32, 4, true],
        [36, -16, false], [-36, 18, true], [12, 40, false], [-12, -38, true],
        [44, -28, false], [44, 30, false], [8, -46, false], [8, 48, false],
        [52, 4, false], [-20, 46, true], [24, -48, false], [-24, 50, true],
      ]
      const hits = (a: { l: number; r: number; t: number; b: number }, b: { l: number; r: number; t: number; b: number }) =>
        a.l < b.r + 3 && a.r + 3 > b.l && a.t < b.b + 2 && a.b + 2 > b.t
      for (const point of ranked) {
        const mark = svg.querySelector(`[data-league-point="${point.id}"] rect`)
        if (!mark) continue
        const box = mark.getBoundingClientRect()
        const cx = box.left + box.width / 2 - origin.left
        const cy = box.top + box.height / 2 - origin.top
        const width = point.name.length * 6.6
        const ordered = point.x < 4 ? [...slots].sort((a, b) => Number(a[2]) - Number(b[2])) : slots
        for (const [dx, dy, left] of ordered) {
          const x = cx + dx
          const y = cy + dy
          const label = left
            ? { l: x - width, r: x, t: y - 11, b: y + 3 }
            : { l: x, r: x + width, t: y - 11, b: y + 3 }
          if (label.l < 56 || label.r > origin.width - 4 || label.t < 4 || label.b > axisY - 4) continue
          if (placed.some((other) => hits(label, other))) continue
          if (marks.some((other) => hits(label, other))) continue
          placed.push(label)
          next[point.id] = { x, y, left, cx, cy }
          break
        }
      }
      for (const point of ranked) {
        if (next[point.id]) continue
        const mark = svg.querySelector(`[data-league-point="${point.id}"] rect`)
        if (!mark) continue
        const box = mark.getBoundingClientRect()
        const cx = box.left + box.width / 2 - origin.left
        const cy = box.top + box.height / 2 - origin.top
        const width = point.name.length * 6.6
        for (const dist of [18, 28, 40, 54, 70]) {
          let placedNow = false
          for (const [dx, dy, left] of [[dist, -8, false], [dist, 14, false], [-dist, -8, true], [-dist, 14, true], [10, -dist, false], [10, dist, false]] as [number, number, boolean][]) {
            const x = cx + dx
            const y = cy + dy
            const label = left
              ? { l: x - width, r: x, t: y - 11, b: y + 3 }
              : { l: x, r: x + width, t: y - 11, b: y + 3 }
            if (label.l < 56 || label.r > origin.width - 4 || label.t < 4 || label.b > axisY - 4) continue
            if (placed.some((other) => hits(label, other))) continue
            if (marks.some((other) => hits(label, other))) continue
            placed.push(label)
            next[point.id] = { x, y, left, cx, cy }
            placedNow = true
            break
          }
          if (placedNow) break
        }
      }
      setLabels((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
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
