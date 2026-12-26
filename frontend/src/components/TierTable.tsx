import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { sortBreakAfter } from '../features/tier-table-breaks'
import { MIN_N, money, pct, tierFor, trendLabel, winRateWithCi } from '../lib'
import type { Archetype, Source } from '../types'
import ScrollHint from './ScrollHint'

type Row = Archetype & { tier: number; league_trophies: number | null; trophy_rate: number | null }
const col = createColumnHelper<Row>()

const TIER_STYLE: Record<number, string> = {
  1: 'bg-good/15 text-good',
  2: 'bg-under/15 text-under',
  3: 'bg-warn/15 text-warn',
  4: 'bg-bad/15 text-bad',
}

const POLARIZED_STDEV = 0.1

const TIER_COLUMN_OPTIONS = [
  { id: 'name', label: 'Archetype', locked: true },
  { id: 'meta_share', label: 'Meta Share', locked: false },
  { id: 'tier', label: 'Tier', locked: false },
  { id: 'win_rate', label: 'Win Rate', locked: false },
  { id: 'ev', label: 'Field-Weighted EV', locked: false },
  { id: 'conversion_rate', label: 'Top 8 conversion', locked: false },
  { id: 'league_trophies', label: 'League Trophies', locked: false },
  { id: 'trophy_rate', label: 'Trophy Rate', locked: false },
  { id: 'bad_matchups_45', label: 'Bad Matchups (<45%)', locked: false },
  { id: 'matchup_stdev', label: 'Matchup flatness', locked: false },
  { id: 'n', label: 'Sample (n)', locked: false },
  { id: 'deck_count', label: 'Decks', locked: false },
  { id: 'price', label: 'Price (est.)', locked: false },
] as const

const DEFAULT_VISIBLE = new Set(TIER_COLUMN_OPTIONS.map((column) => column.id))
const TOGGLEABLE_IDS = TIER_COLUMN_OPTIONS.filter((c) => !c.locked).map((c) => c.id)

function parseVisibleColumns(raw: string | null): Set<string> {
  if (raw === null) return new Set(DEFAULT_VISIBLE)
  const requested = raw
    .split(',')
    .map((id) => id.trim())
    .filter((id) => TOGGLEABLE_IDS.includes(id as (typeof TOGGLEABLE_IDS)[number]))
  return new Set(['name', ...requested])
}

function serializeVisibleColumns(visible: Set<string>): string | null {
  const ids = TOGGLEABLE_IDS.filter((id) => visible.has(id))
  const defaults = TOGGLEABLE_IDS.filter((id) => DEFAULT_VISIBLE.has(id))
  if (ids.length === defaults.length && ids.every((id, i) => id === defaults[i])) return null
  return ids.join(',')
}

function Trend({ delta }: { delta: number | null | undefined }) {
  if (delta === null || delta === undefined) return <span className="text-dim">–</span>
  const cls = delta > 0.0005 ? 'text-good' : delta < -0.0005 ? 'text-bad' : 'text-dim'
  return <span className={`tabular-nums ${cls}`}>{trendLabel(delta)}</span>
}

function ColumnMenu({
  visible,
  onToggle,
}: {
  visible: Set<string>
  onToggle: (id: string, shown: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="flex flex-col items-end" ref={root}>
      <button
        type="button"
        data-testid="tier-column-menu"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((v) => !v)}
        className="rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs font-medium text-ink transition-colors hover:border-accent"
      >
        Columns
      </button>
      {open && (
        <div
          role="menu"
          data-testid="tier-column-menu-panel"
          className="mt-1 max-h-80 w-56 overflow-y-auto rounded-2xl border border-line bg-panel p-2 shadow-xl"
        >
          {TIER_COLUMN_OPTIONS.map((option) => (
            <label
              key={option.id}
              className={`flex items-center gap-2 rounded px-2 py-1.5 text-xs ${option.locked ? 'text-dim' : 'text-ink hover:bg-panel-2'}`}
            >
              <input
                type="checkbox"
                role="menuitemcheckbox"
                data-testid={`tier-col-${option.id}`}
                checked={visible.has(option.id)}
                disabled={option.locked}
                onChange={(e) => onToggle(option.id, e.target.checked)}
                className="accent-accent"
              />
              {option.label}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

export default function TierTable({
  archetypes,
  source,
  leagueTrophies,
  leaguePaper,
}: {
  archetypes: Archetype[]
  source: Source
  leagueTrophies: Record<string, number> | null
  leaguePaper: boolean
}) {
  const { search } = useLocation()
  const [params, setParams] = useSearchParams()
  const rows = useMemo<Row[]>(
    () =>
      archetypes.map((a) => {
        const trophies = leaguePaper || !leagueTrophies ? null : (leagueTrophies[a.id] ?? 0)
        const decks = a.deck_count ?? 0
        const trophy_rate =
          trophies === null || decks <= 0 ? null : (trophies / decks) * 100
        return {
          ...a,
          tier: tierFor(a.ev),
          league_trophies: trophies,
          trophy_rate,
        }
      }),
    [archetypes, leaguePaper, leagueTrophies],
  )
  const [sorting, setSorting] = useState<SortingState>([{ id: 'tier', desc: false }])
  const priceCurrency = source === 'mtgo' ? 'tix' : 'usd'
  const visible = useMemo(() => parseVisibleColumns(params.get('cols')), [params])

  const setColumnVisible = (id: string, shown: boolean) => {
    if (id === 'name') return
    const nextVisible = new Set(visible)
    if (shown) nextVisible.add(id)
    else nextVisible.delete(id)
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        const serialized = serializeVisibleColumns(nextVisible)
        if (serialized === null) next.delete('cols')
        else next.set('cols', serialized)
        return next
      },
      { replace: true },
    )
  }

  const columnVisibility = useMemo<VisibilityState>(() => {
    const vis: VisibilityState = {}
    for (const option of TIER_COLUMN_OPTIONS) vis[option.id] = visible.has(option.id)
    return vis
  }, [visible])

  const columns = useMemo(
    () => [
      col.accessor('name', {
        header: 'Archetype',
        cell: (c) => (
          <Link to={{ pathname: `/archetype/${c.row.original.id}`, search }} className="inline-block max-w-[11rem] whitespace-normal font-medium text-accent hover:underline sm:max-w-none">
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
        sortDescFirst: false,
        cell: (c) => (
          <span className={`inline-block rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${TIER_STYLE[c.getValue()]}`}>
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
      col.accessor((r) => r.ev ?? undefined, {
        id: 'ev',
        sortUndefined: 'last',
        header: 'Field-Weighted EV',
        cell: (c) => pct(c.getValue()),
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
      col.accessor((r) => r.league_trophies ?? undefined, {
        id: 'league_trophies',
        sortUndefined: 'last',
        header: 'League Trophies',
        cell: (c) => {
          const value = c.row.original.league_trophies
          if (value === null || value === undefined) return <span className="text-dim">–</span>
          return <span className="tabular-nums">{value.toLocaleString()}</span>
        },
      }),
      col.accessor((r) => r.trophy_rate ?? undefined, {
        id: 'trophy_rate',
        sortUndefined: 'last',
        header: 'Trophy Rate',
        cell: (c) => {
          const value = c.row.original.trophy_rate
          if (value === null || value === undefined) return <span className="text-dim">–</span>
          return <span className="tabular-nums">{value.toFixed(1)}</span>
        },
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
      col.accessor((r) => r.matchup_stdev ?? undefined, {
        id: 'matchup_stdev',
        sortUndefined: 'last',
        header: 'Matchup flatness',
        cell: (c) => {
          const stdev = c.row.original.matchup_stdev
          if (stdev === null || stdev === undefined) return <span className="text-dim">–</span>
          const polarized = stdev > POLARIZED_STDEV
          return (
            <span>
              {pct(stdev)}
              <span className="ml-1 text-xs text-dim">{polarized ? 'Polarized' : 'Flat'}</span>
            </span>
          )
        },
      }),
      col.accessor('n', {
        header: 'Games (n)',
        cell: (c) => (
          <span className={c.getValue() < MIN_N * 8 ? 'text-dim' : ''}>{c.getValue().toLocaleString()}</span>
        ),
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
                <span className="ml-1 text-xs text-dim">· {money(a.price_tix, 'tix')}</span>
              </span>
            )
          }
          return money(priceCurrency === 'tix' ? a.price_tix : a.price_usd, priceCurrency)
        },
      }),
    ],
    [search, source, priceCurrency],
  )

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, columnVisibility },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  return (
    <div>
      <div className="relative z-30 mb-2 flex justify-end px-1">
        <ColumnMenu visible={visible} onToggle={setColumnVisible} />
      </div>
      {leaguePaper ? (
        <p className="mb-2 px-1 text-xs text-dim" data-testid="tier-paper-trophies">
          Paper events have no MTGO league trophies. League Trophies and Trophy Rate stay blank. Switch Source to All
          or MTGO to see classified MTGO league 5-0 counts.
        </p>
      ) : null}
      <ScrollHint />
      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="tier-table">
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="border-b border-line text-left text-xs uppercase tracking-wider text-dim">
                {hg.headers.map((h) => {
                  const dir = h.column.getIsSorted()
                  return (
                    <th key={h.id} className="px-2 py-1.5 font-medium" aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}>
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
            {table.getRowModel().rows.flatMap((r, index, rows) => {
              const sortId = sorting[0]?.id
              const brk = sortBreakAfter(r.original, rows[index + 1]?.original, sortId, source)
              const visibleCount = r.getVisibleCells().length
              const stripe = index % 2 === 1
              const nodes = [
                <tr
                  key={r.id}
                  data-tier-row={stripe ? 'odd' : 'even'}
                  className={`border-b border-line/60 hover:bg-panel-2/60 ${stripe ? 'bg-panel-2/70' : ''}`}
                >
                  {r.getVisibleCells().map((c) => (
                    <td key={c.id} className={`px-2 py-1.5 tabular-nums ${c.column.id === 'name' ? '' : 'whitespace-nowrap'}`}>
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </td>
                  ))}
                </tr>,
              ]
              if (brk) {
                nodes.push(
                  <tr key={`break-${r.id}-${brk.key}`} data-tier-break="" className="tier-break">
                    <td colSpan={visibleCount} className="px-2 py-1 sm:px-3">
                      <div className="flex items-center gap-2">
                        {brk.label && (
                          <span
                            className={`sticky left-2 z-10 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                              brk.emphasis ? 'bg-[#2a2416] text-accent' : 'bg-panel text-ink'
                            }`}
                          >
                            <span aria-hidden className="text-[9px] leading-none">↑</span>
                            {brk.label}
                          </span>
                        )}
                        <span className={`h-px flex-1 ${brk.emphasis ? 'bg-accent/70' : 'bg-line'}`} />
                      </div>
                    </td>
                  </tr>,
                )
              }
              return nodes
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 px-3 text-xs text-dim" data-testid="tier-notes">
        Meta share trend is the change versus the prior window of the same length. Top 8 conversion is the share of
        this archetype&apos;s decks that finished in the event top 8, using stored standings; decks from events with no
        standings are left out of the sample, which is shown as top-8 finishes / decks with a standing. League Trophies
        counts classified MTGO league 5-0 lists in this time window. Challenge lists stay out of that count. Trophy
        Rate is League Trophies per 100 of that deck&apos;s stored lists. Paper events have no MTGO league trophies, so those columns
        are blank when Source is Paper. Price is an
        estimate of the representative 75 from Scryfall bulk data (paper USD, and MTGO tix when Source is All or MTGO).
        The estimate is blank when any card in that 75 has no price. Tier by field-weighted EV: T1 ≥ 52%, T2 ≥ 50%,
        T3 ≥ 47%, T4 below. Matchup flatness is the spread of matchup win rates: lower means flatter matchups, higher
        means more polarized. Above 10% is Polarized; 10% or below is Flat. A small break under each group names
        that group in the active sort column.
      </p>
    </div>
  )
}
