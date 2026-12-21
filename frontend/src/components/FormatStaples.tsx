import { useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { imageFor } from '../cardImages'
import { hoverPreviewEnabled, pct } from '../lib'
import type { CardCensus, CardCensusRow, TimeWindow } from '../types'
import CardPreview, { type CardHover, type PreviewCard } from './CardPreview'
import ScrollHint from './ScrollHint'

const STAPLE_RATE = 0.15
const BLAST_PAIR_ROWS = new Set([
  'Pyroblast / Red Elemental Blast',
  'Hydroblast / Blue Elemental Blast',
])

function previewCards(card: string, images: Record<string, string>): PreviewCard[] {
  const names = BLAST_PAIR_ROWS.has(card) ? card.split(' / ') : [card]
  return names.map((name) => ({ name, image_uri: imageFor(name, images) }))
}

function boardLabel(row: CardCensusRow): string {
  if (row.main_decks && row.side_decks) return 'Main and side'
  if (row.side_decks) return 'Sideboard'
  return 'Mainboard'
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
    <div className="relative" data-testid="format-staples">
      <ScrollHint />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-dim">
              <th scope="col" className="px-3 py-2 font-medium">Card</th>
              <th scope="col" className="px-3 py-2 font-medium">{headers.current}</th>
              <th scope="col" className="px-3 py-2 font-medium">{headers.prior}</th>
              <th scope="col" className="px-3 py-2 font-medium">Avg copies</th>
              <th scope="col" className="px-3 py-2 font-medium">Board</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const expanded = open === row.card
              return (
                <FragmentRow
                  key={row.card}
                  row={row}
                  expanded={expanded}
                  names={names}
                  search={search}
                  onToggle={() => setOpen(expanded ? null : row.card)}
                  onHover={show}
                  onLeave={() => setHover(null)}
                />
              )
            })}
          </tbody>
        </table>
      </div>
      <CardPreview hover={hover} />
    </div>
  )
}

function FragmentRow({
  row,
  expanded,
  names,
  search,
  onToggle,
  onHover,
  onLeave,
}: {
  row: CardCensusRow
  expanded: boolean
  names: Record<string, string>
  search: string
  onToggle: () => void
  onHover: (card: string, x: number, y: number) => void
  onLeave: () => void
}) {
  return (
    <>
      <tr className="border-b border-line/60">
        <td className="px-3 py-2">
          <button
            type="button"
            onClick={() => {
              onLeave()
              onToggle()
            }}
            data-testid="staple-card"
            aria-expanded={expanded}
            className="cursor-pointer text-left font-medium hover:text-accent"
            onMouseEnter={(e) => onHover(row.card, e.clientX, e.clientY)}
            onMouseMove={(e) => onHover(row.card, e.clientX, e.clientY)}
            onMouseLeave={onLeave}
          >
            {row.card}
          </button>
        </td>
        <td className="whitespace-nowrap px-3 py-2 tabular-nums">
          {pct(row.play_rate)}
          <span className="ml-1 text-[11px] text-dim">{row.decks} lists</span>
        </td>
        <td className="whitespace-nowrap px-3 py-2 tabular-nums">
          {row.prior_play_rate === null || row.prior_play_rate === undefined ? '–' : pct(row.prior_play_rate)}
        </td>
        <td className="whitespace-nowrap px-3 py-2 tabular-nums">{row.avg_copies === null ? '–' : row.avg_copies.toFixed(2)}</td>
        <td className="whitespace-nowrap px-3 py-2 text-dim">{boardLabel(row)}</td>
      </tr>
      {expanded && (
        <tr className="border-b border-line/60 bg-panel-2/40" data-testid="staple-detail">
          <td colSpan={5} className="px-3 py-3 text-sm">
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
          </td>
        </tr>
      )}
    </>
  )
}
