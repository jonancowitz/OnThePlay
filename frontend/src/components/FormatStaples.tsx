import { useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { imageFor } from '../cardImages'
import { hoverPreviewEnabled, pct } from '../lib'
import type { CardCensus, CardCensusRow, TimeWindow } from '../types'
import CardNameArt from './CardNameArt'
import CardPreview, { type CardHover, type PreviewCard } from './CardPreview'

const STAPLE_RATE = 0.15
const BLAST_PAIR_ROWS = new Set([
  'Pyroblast / Red Elemental Blast',
  'Hydroblast / Blue Elemental Blast',
])

function previewCards(card: string, images: Record<string, string>): PreviewCard[] {
  const names = BLAST_PAIR_ROWS.has(card) ? card.split(' / ') : [card]
  return names.map((name) => ({ name, image_uri: imageFor(name, images) }))
}

function windowDays(timeWindow: TimeWindow): number {
  return Number(timeWindow.replace('last_', '').replace('d', ''))
}

function stapleWindowHeaders(timeWindow: TimeWindow): { current: string; prior: string } {
  const days = windowDays(timeWindow)
  return {
    current: `Past ${days} days`,
    prior: `Prior ${days} days`,
  }
}

function stapleRows(census: CardCensus | undefined): CardCensusRow[] {
  if (!census) return []
  return census.cards.filter((row) => {
    if ((row.play_rate ?? 0) < STAPLE_RATE) return false
    if (row.prior_play_rate === null || row.prior_play_rate === undefined) return true
    return row.prior_play_rate >= STAPLE_RATE
  })
}

function barScale(rows: CardCensusRow[]): number {
  const peak = rows.reduce((max, row) => {
    const current = row.play_rate ?? 0
    const prior = row.prior_play_rate ?? 0
    return Math.max(max, current, prior)
  }, STAPLE_RATE)
  return peak > 0.5 ? 1 : 0.5
}

function rateDelta(row: CardCensusRow): number | null {
  if (row.play_rate === null || row.play_rate === undefined) return null
  if (row.prior_play_rate === null || row.prior_play_rate === undefined) return null
  return row.play_rate - row.prior_play_rate
}

function formatDelta(delta: number): string {
  const pts = delta * 100
  const sign = pts > 0 ? '+' : ''
  return `${sign}${pts.toFixed(1)} pts`
}

function deltaClass(delta: number): string {
  if (delta > 0) return 'text-good'
  if (delta < 0) return 'text-bad'
  return 'text-dim'
}

function clampPct(value: number, scale: number): number {
  if (scale <= 0) return 0
  return Math.max(0, Math.min(100, (value / scale) * 100))
}

export default function FormatStaples({
  census,
  names,
  images,
  timeWindow,
}: {
  census: CardCensus | undefined
  names: Record<string, string>
  images: Record<string, string>
  timeWindow: TimeWindow
}) {
  const { search } = useLocation()
  const [open, setOpen] = useState<string | null>(null)
  const [hover, setHover] = useState<CardHover | null>(null)
  const rows = useMemo(() => stapleRows(census), [census])
  const priorKnown = Boolean(census?.prior_lists)
  const headers = stapleWindowHeaders(timeWindow)
  const scale = useMemo(() => barScale(rows), [rows])

  if (!census) {
    return (
      <div role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim" data-testid="staples-missing">
        This window file does not include a card census yet.
      </div>
    )
  }

  if (rows.length === 0) {
    return (
      <div role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim" data-testid="staples-empty">
        No card is in at least {pct(STAPLE_RATE, 0)} of lists
        {priorKnown ? ' in both this window and the prior window' : ''}.
      </div>
    )
  }

  const show = (card: string, x: number, y: number) => {
    if (!hoverPreviewEnabled()) return
    setHover({ x, y, cards: previewCards(card, images) })
  }

  return (
    <div className="@container relative" data-testid="format-staples">
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11px] text-dim">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2 w-3 rounded-sm bg-accent" aria-hidden="true" />
          {headers.current}
        </span>
        {priorKnown && (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-0.5 bg-ink/80" aria-hidden="true" />
            {headers.prior} tick
          </span>
        )}
        <span>Scale 0–{pct(scale, 0)}</span>
        <span>Faint line is the {pct(STAPLE_RATE, 0)} staple floor</span>
      </div>
      <ul className="flex flex-col">
        {rows.map((row, index) => {
          const expanded = open === row.card
          return (
            <li
              key={row.card}
              className={`border-b border-line/60 ${index % 2 === 1 ? 'bg-panel-2/70' : ''}`}
            >
              <StapleRow
                row={row}
                expanded={expanded}
                scale={scale}
                priorKnown={priorKnown}
                headers={headers}
                images={images}
                tone={index % 2 === 1 ? 'panel2' : 'panel'}
                onToggle={() => setOpen(expanded ? null : row.card)}
                onHover={show}
                onLeave={() => setHover(null)}
              />
              {expanded && (
                <div className="bg-panel-2/40 px-3 py-3 text-sm" data-testid="staple-detail">
                  <div className="text-xs uppercase tracking-wider text-dim">Played by</div>
                  <ul className="mt-2 flex flex-col gap-1">
                    {row.archetypes.slice(0, 12).map((arch) => (
                      <li key={arch.id}>
                        <Link to={{ pathname: `/archetype/${arch.id}`, search }} className="text-accent hover:underline">
                          {names[arch.id] ?? arch.id}
                        </Link>
                        <span className="text-dim">
                          {' '}
                          · {arch.decks} lists · {pct(arch.play_rate)} of that deck
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <CardPreview hover={hover} />
    </div>
  )
}

function StapleRow({
  row,
  expanded,
  scale,
  priorKnown,
  headers,
  images,
  tone,
  onToggle,
  onHover,
  onLeave,
}: {
  row: CardCensusRow
  expanded: boolean
  scale: number
  priorKnown: boolean
  headers: { current: string; prior: string }
  images: Record<string, string>
  tone: 'panel' | 'panel2'
  onToggle: () => void
  onHover: (card: string, x: number, y: number) => void
  onLeave: () => void
}) {
  const delta = rateDelta(row)
  const current = row.play_rate ?? 0
  const prior = row.prior_play_rate
  const barLabel = priorKnown && prior !== null && prior !== undefined
    ? `${row.card}: ${pct(row.play_rate)} in ${headers.current.toLowerCase()}, ${pct(prior)} in ${headers.prior.toLowerCase()}`
    : `${row.card}: ${pct(row.play_rate)} in ${headers.current.toLowerCase()}`

  return (
    <div className="grid grid-cols-1 items-center gap-x-2.5 gap-y-2 px-2 py-2 @min-[420px]:grid-cols-[minmax(9.5rem,13.25rem)_minmax(4.5rem,1fr)_auto] @min-[660px]:grid-cols-[minmax(11rem,17.5rem)_minmax(6rem,1fr)_auto] @min-[660px]:gap-x-3 @min-[660px]:px-3 @min-[750px]:grid-cols-[minmax(11rem,18rem)_minmax(8rem,1fr)_auto]">
      <button
        type="button"
        onClick={() => {
          onLeave()
          onToggle()
        }}
        data-testid="staple-card"
        aria-expanded={expanded}
        className="w-full cursor-pointer text-left font-medium hover:text-accent"
        onMouseEnter={(e) => onHover(row.card, e.clientX, e.clientY)}
        onMouseMove={(e) => onHover(row.card, e.clientX, e.clientY)}
        onMouseLeave={onLeave}
      >
        <CardNameArt card={row.card} images={images} tone={tone}>
          {row.card}
        </CardNameArt>
      </button>
      <div
        className="relative h-2.5 w-full rounded-full bg-bg"
        data-testid="staple-bar"
        role="img"
        aria-label={barLabel}
      >
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-accent"
          style={{ width: `${clampPct(current, scale)}%` }}
        />
        <div
          className="absolute top-[-3px] h-[calc(100%+6px)] w-px bg-line"
          style={{ left: `${clampPct(STAPLE_RATE, scale)}%` }}
          aria-hidden="true"
        />
        {priorKnown && prior !== null && prior !== undefined && (
          <div
            className="absolute top-[-4px] h-[calc(100%+8px)] w-0.5 -translate-x-1/2 bg-ink/85"
            style={{ left: `${clampPct(prior, scale)}%` }}
            data-testid="staple-prior-tick"
            aria-hidden="true"
          />
        )}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-mono text-sm tabular-nums @min-[420px]:grid @min-[420px]:grid-cols-[minmax(3.75rem,auto)_minmax(4.75rem,auto)] @min-[420px]:justify-items-end @min-[420px]:gap-x-2 @min-[420px]:gap-y-0.5 @min-[750px]:flex @min-[750px]:flex-wrap @min-[750px]:items-baseline @min-[750px]:justify-end @min-[750px]:gap-x-3">
        <span data-testid="staple-rate" className="@min-[420px]:contents @min-[750px]:inline">
          <span className="@min-[420px]:order-1 @min-[750px]:order-none">{pct(row.play_rate)}</span>
          <span className="ml-1 text-[11px] text-dim @min-[420px]:order-3 @min-[420px]:ml-0 @min-[750px]:order-none @min-[750px]:ml-1">
            {row.decks} lists
          </span>
        </span>
        {delta === null ? (
          <span className="text-dim @min-[420px]:order-2 @min-[750px]:order-none" data-testid="staple-delta">–</span>
        ) : (
          <span className={`${deltaClass(delta)} @min-[420px]:order-2 @min-[750px]:order-none`} data-testid="staple-delta">
            {formatDelta(delta)}
          </span>
        )}
        <span
          className="text-dim @min-[420px]:order-4 @min-[420px]:text-[11px] @min-[750px]:order-none @min-[750px]:text-sm"
          data-testid="staple-avg-copies"
        >
          <span className="mr-1 text-[11px] uppercase tracking-wider">avg</span>
          {row.avg_copies === null ? '–' : row.avg_copies.toFixed(2)}
        </span>
      </div>
    </div>
  )
}
