import { useMemo, useState } from 'react'
import { imageFor } from '../cardImages'
import { MIN_N, hasRate, hoverPreviewEnabled, pct } from '../lib'
import type { ColorGroup, SideboardAgainstRow } from '../types'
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

export default function SideboardAgainst({
  rows,
  hiddenCount,
  usualWinRate,
  images,
}: {
  rows: SideboardAgainstRow[] | undefined
  hiddenCount?: number
  usualWinRate: number | null
  images: Record<string, string>
}) {
  const [hover, setHover] = useState<CardHover | null>(null)
  const shown = useMemo(
    () => (rows ?? []).filter((row) => row.n >= MIN_N && hasRate(row)),
    [rows],
  )
  const hidden = hiddenCount ?? (rows ?? []).filter((row) => row.n < MIN_N || !hasRate(row)).length
  const grouped = COLOR_ORDER.map((group) => ({
    group,
    rows: shown.filter((row) => row.color_group === group),
  })).filter((bucket) => bucket.rows.length > 0)

  if (rows === undefined) {
    return (
      <div
        role="status"
        className="rounded-xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim"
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
        className="rounded-xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim"
        data-testid="sideboard-against-empty"
      >
        No opponent sideboard card has n ≥ {MIN_N} paired matches against this deck
        {hidden ? ` (${hidden} thinner samples hidden)` : ''}.
      </div>
    )
  }

  const usualOpp = usualWinRate === null ? null : 1 - usualWinRate
  const show = (card: string, x: number, y: number) => {
    if (!hoverPreviewEnabled()) return
    setHover({ x, y, cards: previewCards(card, images) })
  }

  return (
    <div className="relative flex flex-col gap-5" data-testid="sideboard-against">
      <p className="text-xs text-dim">
        Ranked inside each color by lift: opponent win rate with that registered sideboard card, minus
        opponents&apos; usual win rate against this deck
        {usualOpp === null ? '' : ` (${pct(usualOpp)})`}. Cards with n &lt; {MIN_N} are left out
        ({hidden} hidden).
      </p>
      {grouped.map(({ group, rows: groupRows }) => (
        <section key={group} data-testid={`sideboard-against-${group}`}>
          <h3 className="mb-2 border-b border-line pb-1 text-xs font-semibold uppercase tracking-wider text-accent/90">
            {COLOR_LABEL[group]} <span className="font-normal text-dim">({groupRows.length})</span>
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-dim">
                  <th className="px-2 py-2 font-medium sm:px-3">Card</th>
                  <th className="w-[7.5rem] px-2 py-2 font-medium sm:w-36 sm:px-3">Opp. win rate</th>
                  <th className="w-[5.5rem] px-2 py-2 font-medium sm:w-28 sm:px-3">Vs usual</th>
                </tr>
              </thead>
              <tbody>
                {groupRows.map((row) => (
                  <tr key={row.card} className="border-b border-line/60">
                    <td
                      className="cursor-default break-words px-2 py-2 font-medium hover:bg-panel-2 sm:px-3"
                      data-testid="sideboard-against-card"
                      onMouseEnter={(e) => show(row.card, e.clientX, e.clientY)}
                      onMouseMove={(e) => show(row.card, e.clientX, e.clientY)}
                      onMouseLeave={() => setHover(null)}
                    >
                      {row.card}
                    </td>
                    <td className="px-2 py-2 sm:px-3">
                      <div className="font-medium tabular-nums">{pct(row.win_rate)}</div>
                      <div className="whitespace-nowrap text-[11px] tabular-nums text-dim">
                        {pct(row.ci_low, 0)} to {pct(row.ci_high, 0)}
                      </div>
                      <div className="whitespace-nowrap text-[11px] tabular-nums text-dim">n={row.n}</div>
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
