import { useEffect, useMemo, useRef, useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { SnapDot, useSnappedChartHover } from '../features/chart-snap'
import { pct } from '../lib'
import { THEME } from '../theme'
import type { EventSize, Source } from '../types'
import {
  matchRate,
  rankedDecks,
  sliceOf,
  pointsForRange,
  rollingMatchRate,
  usesWinRateSmoothing,
  completeWeekCount,
  type TrendWeeks,
  type WeeklyFile,
} from '../weekly'
import ChartRange from './ChartRange'

const THIN_N = 40

export default function DeckTrendChart({
  data,
  archetypeId,
  source,
  size,
  names,
}: {
  data: WeeklyFile
  archetypeId: string
  source: Source
  size: EventSize
  names: Record<string, string>
}) {
  const [range, setRange] = useState<TrendWeeks>(12)
  const [compareId, setCompareId] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const picker = useRef<HTMLDivElement>(null)
  const snap = useSnappedChartHover()
  const hovered = snap.hovered
  const points = pointsForRange(data, range)
  const ranked = rankedDecks(points, source, size).filter((deck) => deck.id !== archetypeId)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      if (picker.current && !picker.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const rows = useMemo(() => {
    const smooth = usesWinRateSmoothing(range) && !!data.days?.length
    const days = data.days ?? []
    return points.map((point) => {
      const slice = sliceOf(point, source, size)
      const decks = slice?.decks ?? 0
      const share = decks ? (slice?.decks_by_archetype[archetypeId] ?? 0) / decks : 0
      const rate = smooth
        ? rollingMatchRate(days, point.key, source, size, archetypeId)
        : matchRate(slice, archetypeId)
      const row: Record<string, string | number | null> = {
        label: point.label,
        share,
        rate: rate.rate,
        n: rate.n,
      }
      if (compareId) {
        row.compareShare = decks ? (slice?.decks_by_archetype[compareId] ?? 0) / decks : 0
        const other = smooth
          ? rollingMatchRate(days, point.key, source, size, compareId)
          : matchRate(slice, compareId)
        row.compareRate = other.rate
        row.compareN = other.n
      }
      return row
    })
  }, [points, source, size, archetypeId, compareId, range, data.days])

  const compareName = compareId ? names[compareId] ?? compareId : null

  return (
    <div data-testid="deck-trend" ref={picker}>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <ChartRange value={range} onChange={setRange} smoothDaily availableWeeks={completeWeekCount(data)} />
        <div className="relative">
          <button
            type="button"
            data-testid="deck-compare"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            className="rounded-full border border-line bg-panel-2 px-3 py-0.5 font-mono text-[11px] text-ink hover:border-accent"
          >
            Compare with {compareName ?? 'none'}
          </button>
          {open && (
            <div
              role="listbox"
              data-testid="deck-compare-menu"
              className="absolute left-0 z-30 mt-1 max-h-72 w-64 overflow-y-auto rounded-2xl border border-line bg-panel p-1 shadow-xl"
            >
              <button
                type="button"
                role="option"
                className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left text-xs hover:bg-panel-2"
                onClick={() => {
                  setCompareId(null)
                  setOpen(false)
                }}
              >
                None
              </button>
              {ranked.map((deck) => (
                <button
                  key={deck.id}
                  type="button"
                  role="option"
                  data-testid={`deck-compare-${deck.id}`}
                  className={`flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left text-xs hover:bg-panel-2 ${
                    compareId === deck.id ? 'text-accent' : ''
                  }`}
                  onClick={() => {
                    setCompareId(deck.id)
                    setOpen(false)
                  }}
                >
                  <span>{names[deck.id] ?? deck.id}</span>
                  <span className="tabular-nums text-dim">{pct(deck.share)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="relative h-[320px] w-full" ref={snap.root}>
        <ResponsiveContainer>
          <LineChart
            data={rows}
            margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
            onMouseMove={snap.onMouseMove}
            onMouseLeave={snap.onMouseLeave}
            onTouchMove={snap.onTouchMove}
            onTouchStart={snap.onTouchStart}
          >
            <CartesianGrid stroke={THEME.line} vertical={false} />
            <XAxis dataKey="label" tick={{ fill: THEME.dim, fontSize: 11 }} axisLine={{ stroke: THEME.line }} tickLine={false} minTickGap={16} />
            <YAxis
              yAxisId="share"
              domain={[0, 'auto']}
              tickFormatter={(value: number) => pct(value, 0)}
              tick={{ fill: THEME.under, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={42}
            />
            <YAxis
              yAxisId="rate"
              orientation="right"
              domain={[0.2, 0.9]}
              tickFormatter={(value: number) => pct(value, 0)}
              tick={{ fill: THEME.good, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={42}
            />
            <ReferenceLine yAxisId="rate" y={0.5} stroke={THEME.dim} strokeDasharray="4 4" />
            <Tooltip
              position={snap.position ? { y: snap.position.y } : undefined}
              offset={14}
              cursor={{ stroke: THEME.dim, strokeWidth: 1 }}
              isAnimationActive={false}
              content={({ active, payload, label }) => {
                if (!active || !hovered || !payload?.length) return null
                const item = payload.find((entry) => String(entry.dataKey) === hovered)
                if (!item) return null
                const row = item.payload
                const lines: Record<string, { label: string; value: string; color: string }> = {
                  share: { label: 'Share', value: pct(Number(row.share)), color: THEME.under },
                  rate: { label: 'Win rate', value: `${row.rate == null ? '–' : pct(Number(row.rate))} · n=${row.n}`, color: THEME.good },
                  compareShare: { label: `${compareName} share`, value: pct(Number(row.compareShare)), color: THEME.accent },
                  compareRate: { label: `${compareName} win rate`, value: `${row.compareRate == null ? '–' : pct(Number(row.compareRate))} · n=${row.compareN}`, color: THEME.bad },
                }
                const line = lines[hovered]
                if (!line) return null
                return (
                  <div className="rounded-xl border border-line bg-panel px-3 py-2 text-xs shadow-xl" data-testid="deck-trend-tooltip">
                    <div className="font-mono text-dim">{label}</div>
                    <div className="mt-0.5 flex justify-between gap-4">
                      <span style={{ color: line.color }}>{line.label}</span>
                      <span className="tabular-nums">{line.value}</span>
                    </div>
                  </div>
                )
              }}
            />
            <Line
              yAxisId="share"
              type="monotone"
              dataKey="share"
              stroke={THEME.under}
              strokeWidth={hovered === 'share' ? 3.2 : 2.4}
              strokeOpacity={hovered && hovered !== 'share' ? 0.25 : 1}
              dot={(props) => <SnapDot cx={props.cx} cy={props.cy} fill={THEME.under} series="share" index={props.index} />}
              activeDot={hovered === 'share' ? { r: 6 } : false}
              isAnimationActive={false}
            />
            <Line yAxisId="share" type="monotone" dataKey="share" stroke="transparent" strokeWidth={28} dot={false} activeDot={false} legendType="none" tooltipType="none" isAnimationActive={false} />
            <Line
              yAxisId="rate"
              type="monotone"
              dataKey="rate"
              stroke={THEME.good}
              strokeWidth={hovered === 'rate' ? 3.2 : 2.4}
              strokeOpacity={hovered && hovered !== 'rate' ? 0.25 : 1}
              connectNulls={false}
              isAnimationActive={false}
              activeDot={hovered === 'rate' ? { r: 6 } : false}
              dot={(props) => {
                const n = Number(props.payload?.n ?? 0)
                if (props.value == null) return null
                return <SnapDot cx={props.cx} cy={props.cy} fill={THEME.good} opacity={n >= THIN_N ? 1 : 0.45} series="rate" index={props.index} />
              }}
            />
            <Line yAxisId="rate" type="monotone" dataKey="rate" stroke="transparent" strokeWidth={28} dot={false} activeDot={false} legendType="none" tooltipType="none" connectNulls={false} isAnimationActive={false} />
            {compareId && (
              <>
                <Line
                  yAxisId="share"
                  type="monotone"
                  dataKey="compareShare"
                  stroke={THEME.accent}
                  strokeWidth={hovered === 'compareShare' ? 3 : 2.2}
                  strokeOpacity={hovered && hovered !== 'compareShare' ? 0.25 : 1}
                  strokeDasharray="6 4"
                  dot={(props) => <SnapDot cx={props.cx} cy={props.cy} fill={THEME.accent} series="compareShare" index={props.index} />}
                  activeDot={hovered === 'compareShare' ? { r: 6 } : false}
                  isAnimationActive={false}
                />
                <Line yAxisId="share" type="monotone" dataKey="compareShare" stroke="transparent" strokeWidth={28} dot={false} activeDot={false} legendType="none" tooltipType="none" isAnimationActive={false} />
                <Line
                  yAxisId="rate"
                  type="monotone"
                  dataKey="compareRate"
                  stroke={THEME.bad}
                  strokeWidth={hovered === 'compareRate' ? 3 : 2.2}
                  strokeOpacity={hovered && hovered !== 'compareRate' ? 0.25 : 1}
                  strokeDasharray="6 4"
                  connectNulls={false}
                  dot={(props) => (props.value == null ? null : <SnapDot cx={props.cx} cy={props.cy} fill={THEME.bad} series="compareRate" index={props.index} />)}
                  activeDot={hovered === 'compareRate' ? { r: 6 } : false}
                  isAnimationActive={false}
                />
                <Line yAxisId="rate" type="monotone" dataKey="compareRate" stroke="transparent" strokeWidth={28} dot={false} activeDot={false} legendType="none" tooltipType="none" connectNulls={false} isAnimationActive={false} />
              </>
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[11px] text-dim">
        <span className="text-under">Meta share, left axis</span>
        <span className="text-good">Win rate, right axis</span>
        {compareName && <span>Dashed lines are {compareName}</span>}
      </div>
    </div>
  )
}
