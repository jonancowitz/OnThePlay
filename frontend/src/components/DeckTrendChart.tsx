import { useEffect, useMemo, useRef, useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { pct } from '../lib'
import { THEME } from '../theme'
import type { EventSize, Source } from '../types'
import {
  matchRate,
  rankedDecks,
  sliceOf,
  pointsForRange,
  rollingMatchRate,
  usesDailyWinRateSmoothing,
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
  const root = useRef<HTMLDivElement>(null)
  const points = pointsForRange(data, range)
  const ranked = rankedDecks(points, source, size).filter((deck) => deck.id !== archetypeId)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false)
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
    const smooth = usesDailyWinRateSmoothing(range) && !!data.days?.length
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
    <div data-testid="deck-trend" ref={root}>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <ChartRange value={range} onChange={setRange} smoothDaily />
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
      <div className="relative h-[320px] w-full">
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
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
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null
                const row = payload[0]?.payload
                return (
                  <div className="rounded-xl border border-line bg-panel px-3 py-2 text-xs shadow-xl">
                    <div className="font-mono text-dim">{label}</div>
                    <div className="mt-1 text-under">Share {pct(Number(row.share))}</div>
                    <div className="text-good">Win rate {row.rate == null ? '–' : pct(Number(row.rate))} · n={row.n}</div>
                    {compareId && (
                      <>
                        <div className="mt-1 text-accent">{compareName} share {pct(Number(row.compareShare))}</div>
                        <div className="text-bad">{compareName} win rate {row.compareRate == null ? '–' : pct(Number(row.compareRate))} · n={row.compareN}</div>
                      </>
                    )}
                  </div>
                )
              }}
            />
            <Line yAxisId="share" type="monotone" dataKey="share" stroke={THEME.under} strokeWidth={2.4} dot={{ r: 3 }} isAnimationActive={false} />
            <Line
              yAxisId="rate"
              type="monotone"
              dataKey="rate"
              stroke={THEME.good}
              strokeWidth={2.4}
              connectNulls={false}
              isAnimationActive={false}
              dot={(props) => {
                const n = Number(props.payload?.n ?? 0)
                if (props.cx == null || props.cy == null || props.value == null) return null
                return <circle cx={props.cx} cy={props.cy} r={3} fill={THEME.good} opacity={n >= THIN_N ? 1 : 0.45} />
              }}
            />
            {compareId && (
              <>
                <Line yAxisId="share" type="monotone" dataKey="compareShare" stroke={THEME.accent} strokeWidth={2.2} strokeDasharray="6 4" dot={{ r: 3 }} isAnimationActive={false} />
                <Line yAxisId="rate" type="monotone" dataKey="compareRate" stroke={THEME.bad} strokeWidth={2.2} strokeDasharray="6 4" connectNulls={false} dot={{ r: 3 }} isAnimationActive={false} />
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
