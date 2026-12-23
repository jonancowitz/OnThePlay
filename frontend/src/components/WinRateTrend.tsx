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
  usesDailyWinRateSmoothing,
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
  const points = pointsForRange(data, range)
  const top = rankedDecks(points, source, size).slice(0, TOP)
  const smooth = usesDailyWinRateSmoothing(range) && !!data.days?.length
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

  if (!points.length || !top.length) {
    return <p className="p-4 text-sm text-dim">No stored events in this chart range for the current source and size.</p>
  }

  return (
    <div data-testid="win-rate-trend">
      <div className="h-[640px] w-full">
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={THEME.line} vertical={false} />
            <XAxis dataKey="label" tick={{ fill: THEME.dim, fontSize: 11 }} axisLine={{ stroke: THEME.line }} tickLine={false} minTickGap={16} />
            <YAxis
              domain={[0, 1]}
              tickFormatter={(value: number) => pct(value, 0)}
              tick={{ fill: THEME.dim, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={42}
            />
            <ReferenceLine y={0.5} stroke={THEME.ink} strokeOpacity={0.45} />
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null
                return (
                  <div className="rounded-xl border border-line bg-panel px-3 py-2 text-xs shadow-xl">
                    <div className="font-mono text-dim">{label}</div>
                    {payload.map((item) => {
                      const id = String(item.dataKey)
                      const n = Number(item.payload?.[`${id}__n`] ?? 0)
                      return (
                        <div key={id} className="mt-0.5 flex justify-between gap-4">
                          <span style={{ color: item.color }}>{names[id] ?? id}</span>
                          <span className="tabular-nums">{item.value == null ? '–' : pct(Number(item.value))} · n={n}</span>
                        </div>
                      )
                    })}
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
                strokeWidth={2}
                dot={(props) => {
                  const n = Number(props.payload?.[`${deck.id}__n`] ?? 0)
                  if (props.cx == null || props.cy == null || props.value == null) return null
                  return <circle cx={props.cx} cy={props.cy} r={3} fill={TREND_COLORS[index % TREND_COLORS.length]} opacity={n >= THIN_N ? 1 : 0.4} />
                }}
                connectNulls={false}
                isAnimationActive={false}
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
