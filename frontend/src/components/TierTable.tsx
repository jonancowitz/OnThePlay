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
import { MIN_N, pct, tierFor, winRateWithCi } from '../lib'
import type { Archetype } from '../types'

type Row = Archetype & { tier: number }
const col = createColumnHelper<Row>()

const TIER_STYLE: Record<number, string> = {
  1: 'bg-good/15 text-good',
  2: 'bg-accent/15 text-accent',
  3: 'bg-panel-2 text-dim',
  4: 'bg-bad/15 text-bad',
}

export default function TierTable({ archetypes }: { archetypes: Archetype[] }) {
  const { search } = useLocation()
  const rows = useMemo<Row[]>(() => archetypes.map((a) => ({ ...a, tier: tierFor(a.ev) })), [archetypes])
  const [sorting, setSorting] = useState<SortingState>([{ id: 'ev', desc: true }])

  const columns = useMemo(
    () => [
      col.accessor('tier', {
        header: 'Tier',
        cell: (c) => (
          <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${TIER_STYLE[c.getValue()]}`}>
            T{c.getValue()}
          </span>
        ),
      }),
      col.accessor('name', {
        header: 'Archetype',
        cell: (c) => (
          <Link to={{ pathname: `/archetype/${c.row.original.id}`, search }} className="font-medium text-accent hover:underline">
            {c.getValue()}
          </Link>
        ),
      }),
      col.accessor('meta_share', { header: 'Meta Share %', cell: (c) => pct(c.getValue()) }),
      col.accessor((r) => r.win_rate ?? undefined, {
        id: 'win_rate',
        sortUndefined: 'last',
        header: 'Win Rate',
        cell: (c) => <span className="tabular-nums">{winRateWithCi(c.row.original)}</span>,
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
    [search],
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
      <p className="mt-2 px-3 text-xs text-dim">
        Tier by field-weighted EV: T1 ≥ 52%, T2 ≥ 50%, T3 ≥ 47%, T4 below. EV weights each opponent by meta share, excluding mirrors.
      </p>
    </div>
  )
}
