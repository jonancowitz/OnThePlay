import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { imageFor } from '../cardImages'
import { highImpactRows, IMPACT_MIN_DECKS, IMPACT_MIN_GAP, IMPACT_MIN_GAMES, type HighImpactRow } from '../features/high-impact'
import { hoverPreviewEnabled, pct } from '../lib'
import type { Archetype, HighImpactExportRow } from '../types'
import CardNameArt from './CardNameArt'
import CardPreview, { type CardHover, type PreviewCard } from './CardPreview'
import ScrollHint from './ScrollHint'

const BLAST_PAIR_ROWS = new Set([
  'Pyroblast / Red Elemental Blast',
  'Hydroblast / Blue Elemental Blast',
])
const SHOW = 20

function previewCards(card: string, images: Record<string, string>): PreviewCard[] {
  const names = BLAST_PAIR_ROWS.has(card) ? card.split(' / ') : card.split(' + ')
  return names.map((name) => ({ name, image_uri: imageFor(name, images) }))
}

export default function HighImpactCards({
  rows: exported,
  archetypes,
  images,
}: {
  rows: HighImpactExportRow[] | undefined
  archetypes: Archetype[]
  images: Record<string, string>
}) {
  const { search } = useLocation()
  const [hover, setHover] = useState<CardHover | null>(null)
  const rows = highImpactRows(exported, archetypes)
  const shown = rows.slice(0, SHOW)

  if (exported === undefined) {
    return (
      <div role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim" data-testid="high-impact-missing">
        This window file does not include package-checked high-impact cards yet.
      </div>
    )
  }

  if (shown.length === 0) {
    return (
      <div role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim" data-testid="high-impact-empty">
        No card still wins at least {pct(IMPACT_MIN_GAP, 0)} more often when lists that are otherwise the same play it, with at least {IMPACT_MIN_GAMES} games and {IMPACT_MIN_DECKS} decks on each side.
      </div>
    )
  }

  const show = (card: string, x: number, y: number) => {
    if (!hoverPreviewEnabled()) return
    setHover({ x, y, cards: previewCards(card, images) })
  }

  return (
    <div className="relative" data-testid="high-impact-cards">
      <ScrollHint />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-dim">
              <th scope="col" className="min-w-40 px-3 py-2 font-medium">Card</th>
              <th scope="col" className="px-3 py-2 font-medium">Deck</th>
              <th scope="col" className="px-3 py-2 font-medium">Without</th>
              <th scope="col" className="px-3 py-2 font-medium">With</th>
              <th scope="col" className="px-3 py-2 font-medium">Gap</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row, index) => (
              <ImpactRow
                key={`${row.archetypeId}-${row.card}-${row.board}`}
                row={row}
                search={search}
                images={images}
                tone={index % 2 === 1 ? 'panel2' : 'panel'}
                onHover={show}
                onLeave={() => setHover(null)}
              />
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > SHOW && (
        <p className="mt-2 px-3 text-xs text-dim">Showing the {SHOW} largest gaps of {rows.length}.</p>
      )}
      <CardPreview hover={hover} />
    </div>
  )
}

function ImpactRow({
  row,
  search,
  images,
  tone,
  onHover,
  onLeave,
}: {
  row: HighImpactRow
  search: string
  images: Record<string, string>
  tone: 'panel' | 'panel2'
  onHover: (card: string, x: number, y: number) => void
  onLeave: () => void
}) {
  return (
    <tr className="border-b border-line/60">
      <td
        className="min-w-40 cursor-default px-3 py-2 font-medium"
        data-testid="high-impact-card"
        onMouseEnter={(e) => onHover(row.card, e.clientX, e.clientY)}
        onMouseMove={(e) => onHover(row.card, e.clientX, e.clientY)}
        onMouseLeave={onLeave}
      >
        <CardNameArt card={row.card} images={images} tone={tone}>
          {row.card}
          <span className="ml-1 whitespace-nowrap text-[11px] font-normal text-dim">
            {row.packageCards ? 'package' : row.board === 'side' ? 'side' : 'main'}
          </span>
        </CardNameArt>
      </td>
      <td className="px-3 py-2">
        <Link to={{ pathname: `/archetype/${row.archetypeId}`, search }} className="text-accent hover:underline">
          {row.archetypeName}
        </Link>
      </td>
      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
        {pct(row.withoutRate)}
        <div className="text-[11px] text-dim">n={row.withoutN} · {row.withoutDecks} decks</div>
      </td>
      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
        {pct(row.withRate)}
        <div className="text-[11px] text-dim">n={row.withN} · {row.withDecks} decks</div>
      </td>
      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-good">+{(row.gap * 100).toFixed(1)} pts</td>
    </tr>
  )
}
