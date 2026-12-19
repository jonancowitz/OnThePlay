import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table'
import { useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { MIN_N, money, pct, tierFor, trendLabel, winRateWithCi } from '../lib'
import type { Archetype, Source } from '../types'

type Row = Archetype & { tier: number }
const col = createColumnHelper<Row>()

const TIER_STYLE: Record<number, string> = {
  1: 'bg-good/15 text-good',
  2: 'bg-accent/15 text-accent',
  3: 'bg-panel-2 text-dim',
  4: 'bg-bad/15 text-bad',
}

function Trend({ delta }: { delta: number | null | undefined }) {
  if (delta === null || delta === undefined) return <span className="text-dim">–</span>
  const cls = delta > 0.0005 ? 'text-good' : delta < -0.0005 ? 'text-bad' : 'text-dim'
  return <span className={`tabular-nums ${cls}`}>{trendLabel(delta)}</span>
}

export default function TierTable({ archetypes, source }: { archetypes: Archetype[]; source: Source }) {
  const { search } = useLocation()
  const rows = useMemo<Row[]>(() => archetypes.map((a) => ({ ...a, tier: tierFor(a.ev) })), [archetypes])
  const [sorting, setSorting] = useState<SortingState>([{ id: 'meta_share', desc: true }])
  const priceCurrency = source === 'mtgo' ? 'tix' : 'usd'

  const columns = useMemo(
    () => [
      col.accessor('name', {
        header: 'Archetype',
        cell: (c) => (
          <Link to={{ pathname: `/archetype/${c.row.original.id}`, search }} className="font-medium text-accent hover:underline">
            {c.getValue()}
          </Link>
        ),
      }),
      col.accessor('meta_share', {
        header: 'Meta Share',
        cell: (c) => (
          <span>
            {pct(c.getValue())}
            <span className="ml-2 text-xs">
              <Trend delta={c.row.original.meta_share_delta} />
            </span>
          </span>
        ),
      }),
      col.accessor('tier', {
        header: 'Tier',
        cell: (c) => (
          <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${TIER_STYLE[c.getValue()]}`}>
            T{c.getValue()}
          </span>
        ),
      }),
      col.accessor((r) => r.win_rate ?? undefined, {
        id: 'win_rate',
        sortUndefined: 'last',
        header: 'Win Rate',
        cell: (c) => <span className="tabular-nums">{winRateWithCi(c.row.original)}</span>,
      }),
      col.accessor((r) => r.conversion_rate ?? undefined, {
        id: 'conversion_rate',
        sortUndefined: 'last',
        header: 'Top 8 conversion',
        cell: (c) => {
          const a = c.row.original
          if (a.conversion_rate === null || a.conversion_rate === undefined) {
            return <span className="text-dim">–</span>
          }
          return (
            <span>
              {pct(a.conversion_rate)}
              <span className="ml-1 text-xs text-dim">
                ({a.conversion_top8 ?? 0}/{a.conversion_n ?? 0})
              </span>
            </span>
          )
        },
      }),
      col.accessor((r) => r.deck_count ?? 0, {
        id: 'deck_count',
        header: 'Decks',
        cell: (c) => c.getValue().toLocaleString(),
      }),
      col.accessor((r) => (priceCurrency === 'tix' ? r.price_tix : r.price_usd) ?? undefined, {
        id: 'price',
        sortUndefined: 'last',
        header: 'Price (est.)',
        cell: (c) => {
          const a = c.row.original
          if (source === 'all') {
            return (
              <span>
                {money(a.price_usd, 'usd')}
                <span className="ml-1 text-xs text-dim">{money(a.price_tix, 'tix')}</span>
              </span>
            )
          }
          return money(priceCurrency === 'tix' ? a.price_tix : a.price_usd, priceCurrency)
        },
      }),
      col.accessor((r) => r.ev ?? undefined, {
        id: 'ev',
        sortUndefined: 'last',
        header: 'Field-Weighted EV',
        cell: (c) => pct(c.getValue()),
      }),
      col.accessor('bad_matchups_45', {
        header: 'Bad Matchups (<45%)',
        cell: (c) => (
          <span className={c.getValue() >= 3 ? 'text-bad' : ''}>
            {c.getValue()}
            <span className="ml-1 text-xs text-dim">({c.row.original.bad_matchups_40} &lt;40%)</span>
          </span>
        ),
      }),
      col.accessor('n', {
        header: 'Sample (n)',
        cell: (c) => (
          <span className={c.getValue() < MIN_N * 8 ? 'text-dim' : ''}>{c.getValue().toLocaleString()}</span>
        ),
      }),
    ],
    [search, source, priceCurrency],
  )

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="tier-table">
        <thead>
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id} className="border-b border-line text-left text-xs uppercase tracking-wider text-dim">
              {hg.headers.map((h) => {
                const dir = h.column.getIsSorted()
                return (
                  <th key={h.id} className="px-3 py-2 font-medium" aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}>
                    <button type="button" onClick={h.column.getToggleSortingHandler()} className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-ink">
                      {flexRender(h.column.columnDef.header, h.getContext())}
                      <span aria-hidden className="w-3 text-accent">{dir === 'asc' ? '▲' : dir === 'desc' ? '▼' : ''}</span>
                    </button>
                  </th>
                )
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((r) => (
            <tr key={r.id} className="border-b border-line/60 hover:bg-panel-2/60">
              {r.getVisibleCells().map((c) => (
                <td key={c.id} className="px-3 py-2 tabular-nums">
                  {flexRender(c.column.columnDef.cell, c.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 px-3 text-xs text-dim" data-testid="tier-notes">
        Meta share trend is the change versus the prior window of the same length. Top 8 conversion is the share of
        this archetype&apos;s decks that finished in the event top 8, using stored standings; decks from events with no
        standings are left out of the sample, which is shown as top-8 finishes / decks with a standing. Price is an
        estimate of the representative 75 from Scryfall bulk data (paper USD, and MTGO tix when Source is All or MTGO).
        The estimate is blank when any card in that 75 has no price. Tier by field-weighted EV: T1 ≥ 52%, T2 ≥ 50%,
        T3 ≥ 47%, T4 below.
      </p>
    </div>
  )
}
