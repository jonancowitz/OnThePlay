import { useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { SnapDot, useSnappedChartHover } from '../features/chart-snap'
import { pct } from '../lib'
import { THEME } from '../theme'
import type { EventSize, Source } from '../types'
import {
  OTHER_COLOR,
  TREND_COLORS,
  rankedDecks,
  sliceOf,
  pointsForRange,
  type TrendWeeks,
  type WeeklyFile,
} from '../weekly'

const TOP = 16

export default function MetaShareTrend({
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
  const navigate = useNavigate()
  const { search } = useLocation()
  const snap = useSnappedChartHover()
  const hovered = snap.hovered
  const points = pointsForRange(data, range)
  const ranked = rankedDecks(points, source, size)
  const top = ranked.slice(0, TOP)
  const rows = useMemo(() => {
    return points.map((point) => {
      const slice = sliceOf(point, source, size)
      const decks = slice?.decks ?? 0
      const row: Record<string, string | number> = { label: point.label, decks }
      let named = 0
      for (const deck of top) {
        const count = slice?.decks_by_archetype[deck.id] ?? 0
        named += count
        row[deck.id] = decks ? count / decks : 0
      }
      row.other = decks ? (decks - named) / decks : 0
      return row
    })
  }, [points, source, size, top])

  if (!points.length || !top.length) {
    return <p className="p-4 text-sm text-dim">No stored events in this chart range for the current source and size.</p>
  }

  return (
    <div data-testid="meta-share-trend">
      <div className="h-[340px] w-full" ref={snap.root}>
        <ResponsiveContainer>
          <AreaChart
            data={rows}
            margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
            onMouseMove={snap.onMouseMove}
            onMouseLeave={snap.onMouseLeave}
            onTouchMove={snap.onTouchMove}
            onTouchStart={snap.onTouchStart}
          >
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
            <Tooltip
              position={snap.position ? { y: snap.position.y } : undefined}
              offset={14}
              cursor={{ stroke: THEME.dim, strokeWidth: 1 }}
              isAnimationActive={false}
              content={({ active, payload, label }) => {
                if (!active || !hovered || !payload?.length) return null
                const item = payload.find((entry) => String(entry.dataKey) === hovered)
                if (!item) return null
                const decks = item.payload?.decks
                return (
                  <div className="rounded-xl border border-line bg-panel px-3 py-2 text-xs shadow-xl" data-testid="meta-share-tooltip">
                    <div className="font-mono text-dim">{label}{decks ? ` · ${decks} decks` : ''}</div>
                    <div className="mt-0.5 flex justify-between gap-4">
                      <span style={{ color: item.color }}>{hovered === 'other' ? 'Other' : names[hovered] ?? hovered}</span>
                      <span className="tabular-nums">{pct(Number(item.value))}</span>
                    </div>
                  </div>
                )
              }}
            />
            <Area
              type="linear"
              dataKey="other"
              stackId="share"
              stroke={OTHER_COLOR}
              fill={OTHER_COLOR}
              fillOpacity={hovered && hovered !== 'other' ? 0.35 : 0.9}
              dot={(props) => <SnapDot cx={props.cx} cy={props.cy} fill="transparent" series="other" index={props.index} r={5} />}
              activeDot={hovered === 'other' ? { r: 6 } : false}
              isAnimationActive={false}
            />
            {top.map((deck, index) => (
              <Area
                key={deck.id}
                type="linear"
                dataKey={deck.id}
                stackId="share"
                stroke={TREND_COLORS[index % TREND_COLORS.length]}
                fill={TREND_COLORS[index % TREND_COLORS.length]}
                fillOpacity={hovered && hovered !== deck.id ? 0.35 : 0.92}
                dot={(props) => (
                  <SnapDot
                    cx={props.cx}
                    cy={props.cy}
                    fill="transparent"
                    series={deck.id}
                    index={props.index}
                    r={5}
                  />
                )}
                activeDot={hovered === deck.id ? { r: 6 } : false}
                isAnimationActive={false}
                style={{ cursor: 'pointer' }}
                onClick={() => navigate({ pathname: `/archetype/${deck.id}`, search })}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 px-1 text-[11px]">
        {top.map((deck, index) => (
          <li key={deck.id} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: TREND_COLORS[index % TREND_COLORS.length] }} />
            {names[deck.id] ?? deck.id}
          </li>
        ))}
        <li className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: OTHER_COLOR }} />
          Other
        </li>
      </ul>
    </div>
  )
}
