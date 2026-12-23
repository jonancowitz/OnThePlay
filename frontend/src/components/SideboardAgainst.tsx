import { useMemo, useState } from 'react'
import { imageFor } from '../cardImages'
import { MIN_N, hasRate, hoverPreviewEnabled, pct } from '../lib'
import type { ColorGroup, SideboardAgainstRow } from '../types'
import CardNameArt from './CardNameArt'
import CardPreview, { type CardHover, type PreviewCard } from './CardPreview'

const COLOR_ORDER: ColorGroup[] = ['W', 'U', 'B', 'R', 'G', 'M', 'C']

const COLOR_LABEL: Record<ColorGroup, string> = {
  W: 'White',
  U: 'Blue',
  B: 'Black',
  R: 'Red',
  G: 'Green',
  M: 'Multicolor',
  C: 'Colorless',
}

const BLAST_PAIR_ROWS = new Set([
  'Pyroblast / Red Elemental Blast',
  'Hydroblast / Blue Elemental Blast',
])

function previewCards(card: string, images: Record<string, string>): PreviewCard[] {
  const names = BLAST_PAIR_ROWS.has(card) ? card.split(' / ') : [card]
  return names.map((name) => ({ name, image_uri: imageFor(name, images) }))
}

function liftLabel(lift: number | null): string {
  if (lift === null) return '–'
  const pts = lift * 100
  const sign = pts > 0 ? '+' : ''
  return `${sign}${pts.toFixed(1)} pts`
}

function hasComparableSample(row: SideboardAgainstRow): boolean {
  return row.n >= MIN_N && row.without_n >= MIN_N && hasRate(row) && row.without_win_rate !== null && row.lift !== null
}

export default function SideboardAgainst({
  rows,
  hiddenCount,
  images,
}: {
  rows: SideboardAgainstRow[] | undefined
  hiddenCount?: number
  images: Record<string, string>
}) {
  const [hover, setHover] = useState<CardHover | null>(null)
  const shown = useMemo(
    () => (rows ?? []).filter(hasComparableSample),
    [rows],
  )
  const hidden = hiddenCount ?? (rows ?? []).filter((row) => !hasComparableSample(row)).length
  const grouped = COLOR_ORDER.map((group) => ({
    group,
    rows: shown.filter((row) => row.color_group === group),
  })).filter((bucket) => bucket.rows.length > 0)

  if (rows === undefined) {
    return (
      <div
        role="status"
        className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim"
        data-testid="sideboard-against-missing"
      >
        This window file does not include opponent sideboard results.
      </div>
    )
  }

  if (shown.length === 0) {
    return (
      <div
        role="status"
        className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim"
        data-testid="sideboard-against-empty"
      >
        No opponent sideboard card has n ≥ {MIN_N} paired matches both with and without the card
        against this deck{hidden ? ` (${hidden} thinner samples hidden)` : ''}.
      </div>
    )
  }

  const show = (card: string, x: number, y: number) => {
    if (!hoverPreviewEnabled()) return
    setHover({ x, y, cards: previewCards(card, images) })
  }

  return (
    <div className="relative flex flex-col gap-3" data-testid="sideboard-against">
      <p className="text-xs text-dim">
        Ranked inside each color by lift: opponent win rate with that registered sideboard card, minus
        the same opponent deck&apos;s win rate without it. Both sides need n ≥ {MIN_N}{' '}
        ({hidden} hidden).
      </p>
      {grouped.map(({ group, rows: groupRows }) => (
        <section key={group} data-testid={`sideboard-against-${group}`}>
          <h3 className="mb-2 border-b border-line pb-1 text-xs font-semibold uppercase tracking-wider text-accent/90">
            {COLOR_LABEL[group]} <span className="font-normal text-dim">({groupRows.length})</span>
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm sm:table-fixed">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-dim">
                  <th className="min-w-40 px-2 py-2 font-medium sm:w-[22rem] sm:px-3">Card</th>
                  <th className="w-[7.5rem] px-2 py-2 font-medium sm:w-36 sm:px-3">With card</th>
                  <th className="w-[7.5rem] px-2 py-2 font-medium sm:w-36 sm:px-3">Without</th>
                  <th className="w-[5.5rem] px-2 py-2 font-medium sm:w-28 sm:px-3">Vs without</th>
                </tr>
              </thead>
              <tbody>
                {groupRows.map((row, index) => (
                  <tr key={row.card} className="border-b border-line/60">
                    <td
                      className="min-w-40 cursor-default break-words px-2 py-2 font-medium sm:px-3"
                      data-testid="sideboard-against-card"
                      onMouseEnter={(e) => show(row.card, e.clientX, e.clientY)}
                      onMouseMove={(e) => show(row.card, e.clientX, e.clientY)}
                      onMouseLeave={() => setHover(null)}
                    >
                      <CardNameArt card={row.card} images={images} tone={index % 2 === 1 ? 'panel2' : 'panel'}>
                        {row.card}
                      </CardNameArt>
                    </td>
                    <td className="px-2 py-2 sm:px-3">
                      <div className="font-medium tabular-nums">{pct(row.win_rate)}</div>
                      <div className="whitespace-nowrap text-[11px] tabular-nums text-dim">
                        {pct(row.ci_low, 0)} to {pct(row.ci_high, 0)}
                      </div>
                      <div className="whitespace-nowrap text-[11px] tabular-nums text-dim">n={row.n}</div>
                    </td>
                    <td className="px-2 py-2 sm:px-3">
                      <div className="font-medium tabular-nums">{pct(row.without_win_rate)}</div>
                      <div className="whitespace-nowrap text-[11px] tabular-nums text-dim">
                        {pct(row.without_ci_low, 0)} to {pct(row.without_ci_high, 0)}
                      </div>
                      <div className="whitespace-nowrap text-[11px] tabular-nums text-dim">n={row.without_n}</div>
                    </td>
                    <td className={`whitespace-nowrap px-2 py-2 tabular-nums sm:px-3 ${row.lift !== null && row.lift > 0 ? 'text-good' : row.lift !== null && row.lift < 0 ? 'text-bad' : ''}`}>
                      {liftLabel(row.lift)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      <CardPreview hover={hover} />
    </div>
  )
}
