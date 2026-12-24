import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { pct } from '../lib'
import { THEME } from '../theme'
import type { EventSize, Source } from '../types'
import {
  TREND_COLORS,
  matchRate,
  rankedDecks,
  sliceOf,
  pointsForRange,
  rollingMatchRate,
  usesWinRateSmoothing,
  type TrendWeeks,
  type WeeklyFile,
} from '../weekly'

const TOP = 9
const THIN_N = 40

export default function WinRateTrend({
  data,
  source,
  size,
  range,
  names,
}: {
  data: WeeklyFile
  source: Source
  size: EventSize
  range: TrendWeeks
  names: Record<string, string>
}) {
  const [hovered, setHovered] = useState<string | null>(null)
  const points = pointsForRange(data, range)
  const top = rankedDecks(points, source, size).slice(0, TOP)
  const smooth = usesWinRateSmoothing(range) && !!data.days?.length
  const days = data.days ?? []
  const rows = points.map((point) => {
    const slice = sliceOf(point, source, size)
    const row: Record<string, string | number | null> = { label: point.label }
    for (const deck of top) {
      const { rate, n } = smooth
        ? rollingMatchRate(days, point.key, source, size, deck.id)
        : matchRate(slice, deck.id)
      row[deck.id] = rate
      row[`${deck.id}__n`] = n
    }
    return row
  })
  const plotted = rows.flatMap((row) => top.map((deck) => row[deck.id]).filter((value): value is number => typeof value === 'number'))
  const low = plotted.length ? Math.min(0.5, ...plotted) : 0.35
  const high = plotted.length ? Math.max(0.5, ...plotted) : 0.65
  const pad = Math.max(0.04, (high - low) * 0.12)
  const domain: [number, number] = [Math.max(0, low - pad), Math.min(1, high + pad)]

  if (!points.length || !top.length) {
    return <p className="p-4 text-sm text-dim">No stored events in this chart range for the current source and size.</p>
  }

  return (
    <div data-testid="win-rate-trend">
      <div className="h-[360px] w-full">
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={THEME.line} vertical={false} />
            <XAxis dataKey="label" tick={{ fill: THEME.dim, fontSize: 11 }} axisLine={{ stroke: THEME.line }} tickLine={false} minTickGap={16} />
            <YAxis
              domain={domain}
              tickFormatter={(value: number) => pct(value, 0)}
              tick={{ fill: THEME.dim, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={42}
            />
            <ReferenceLine y={0.5} stroke={THEME.ink} strokeOpacity={0.45} />
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !hovered || !payload?.length) return null
                const item = payload.find((entry) => String(entry.dataKey) === hovered)
                if (!item) return null
                const n = Number(item.payload?.[`${hovered}__n`] ?? 0)
                return (
                  <div className="rounded-xl border border-line bg-panel px-3 py-2 text-xs shadow-xl" data-testid="win-rate-tooltip">
                    <div className="font-mono text-dim">{label}</div>
                    <div className="mt-0.5 flex justify-between gap-4">
                      <span style={{ color: item.color }}>{names[hovered] ?? hovered}</span>
                      <span className="tabular-nums">{item.value == null ? '–' : pct(Number(item.value))} · n={n}</span>
                    </div>
                  </div>
                )
              }}
            />
            {top.map((deck, index) => (
              <Line
                key={deck.id}
                type="monotone"
                dataKey={deck.id}
                stroke={TREND_COLORS[index % TREND_COLORS.length]}
                strokeWidth={hovered === deck.id ? 3 : 2}
                strokeOpacity={hovered && hovered !== deck.id ? 0.25 : 1}
                dot={(props) => {
                  const n = Number(props.payload?.[`${deck.id}__n`] ?? 0)
                  if (props.cx == null || props.cy == null || props.value == null) return null
                  return <circle cx={props.cx} cy={props.cy} r={3} fill={TREND_COLORS[index % TREND_COLORS.length]} opacity={n >= THIN_N ? 1 : 0.4} />
                }}
                activeDot={hovered === deck.id ? { r: 5 } : false}
                connectNulls={false}
                isAnimationActive={false}
                onMouseEnter={() => setHovered(deck.id)}
                onMouseLeave={() => setHovered(null)}
              />
            ))}
            {top.map((deck) => (
              <Line
                key={`${deck.id}-hit`}
                type="monotone"
                dataKey={deck.id}
                stroke="transparent"
                strokeWidth={14}
                dot={false}
                activeDot={false}
                legendType="none"
                tooltipType="none"
                connectNulls={false}
                isAnimationActive={false}
                onMouseEnter={() => setHovered(deck.id)}
                onMouseLeave={() => setHovered(null)}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 px-1 text-[11px]">
        {top.map((deck, index) => (
          <li key={deck.id} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: TREND_COLORS[index % TREND_COLORS.length] }} />
            {names[deck.id] ?? deck.id}
          </li>
        ))}
      </ul>
    </div>
  )
}
