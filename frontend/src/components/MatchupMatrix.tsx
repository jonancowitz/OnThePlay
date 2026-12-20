import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { MIN_N, cellColor, pct, record } from '../lib'
import type { Archetype, Record3 } from '../types'

interface Hover {
  x: number
  y: number
  row: Archetype
  col: Archetype
  cell?: Record3
}

export default function MatchupMatrix({ archetypes, minN = MIN_N }: { archetypes: Archetype[]; minN?: number }) {
  const { search } = useLocation()
  const [hover, setHover] = useState<Hover | null>(null)
  const ordered = [...archetypes].sort((a, b) => b.meta_share - a.meta_share)
  const compact = ordered.length >= 16
  const cellW = compact ? 'w-[52px]' : 'w-[64px]'
  const showN = !compact || minN <= 1 || ordered.length <= 16

  return (
    <div className="relative">
      <p className="mb-2 text-[11px] text-dim">Hatched cells are low sample.</p>
      <p className="mb-2 text-[11px] text-dim" data-noexport>
        Hover a cell for the record and interval. Scroll sideways if a column is cut off.
      </p>
      <div className="overflow-x-auto pb-2">
        <table className="border-separate border-spacing-1 text-xs" data-testid="matchup-matrix">
          <thead>
            <tr>
              <th className="min-w-40 text-left align-bottom font-normal text-dim">
                <span className="block pb-1">Row deck vs column deck</span>
              </th>
              {ordered.map((c) => (
                <th key={c.id} scope="col" className={`${cellW} px-1 pb-1 text-center align-bottom font-medium leading-tight text-ink ${compact ? 'min-w-[52px] text-[10px]' : 'min-w-[64px] text-[11px]'}`}>
                  {c.name}
                  <span className="mt-0.5 block text-[10px] font-normal text-dim">{pct(c.meta_share, 0)} share</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ordered.map((r) => (
              <tr key={r.id}>
                <th scope="row" className="pr-2 text-right font-medium">
                  <Link to={{ pathname: `/archetype/${r.id}`, search }} className="text-accent hover:underline">
                    {r.name}
                  </Link>
                </th>
                {ordered.map((c) => {
                  const mirror = r.id === c.id
                  const cell = r.matchups[c.id]
                  const low = !mirror && (!cell || cell.n < minN || cell.win_rate === null)
                  const thinEvent = minN <= 1 && !!cell && cell.n < 3
                  const base = `flex ${compact ? 'h-[42px] w-[52px] text-[11px]' : 'h-[50px] w-[64px] text-[13px]'} flex-col items-center justify-center rounded-md font-semibold tabular-nums`
                  const handlers = {
                    onMouseEnter: (e: React.MouseEvent) => setHover({ x: e.clientX, y: e.clientY, row: r, col: c, cell }),
                    onMouseMove: (e: React.MouseEvent) => setHover((h) => (h ? { ...h, x: e.clientX, y: e.clientY } : h)),
                    onMouseLeave: () => setHover(null),
                  }
                  return (
                    <td key={c.id} className="p-0">
                      {mirror ? (
                        <div
                          {...handlers}
                          data-testid={`cell-${r.id}-${c.id}`}
                          data-kind="mirror"
                          className={`${base} mirror-cell border border-dashed border-line text-[10px] font-medium text-dim`}
                        >
                          mirror
                        </div>
                      ) : cell ? (
                        <div
                          {...handlers}
                          data-testid={`cell-${r.id}-${c.id}`}
                          data-kind={low ? 'low' : 'ok'}
                          className={`${base} ${low || thinEvent ? 'hatch hatch-low' : ''}`}
                          style={{ backgroundColor: cellColor(cell.win_rate) }}
                        >
                          <span>{pct(cell.win_rate, 0)}</span>
                          {showN && <span className="text-[10px] font-semibold text-ink">n={cell.n}</span>}
                        </div>
                      ) : (
                        <div {...handlers} data-kind="empty" className={`${base} bg-panel-2 text-dim`}>
                          –
                        </div>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-dim">
        <div className="flex items-center gap-2">
          <span>Win rate</span>
          <span className="h-3 w-40 rounded" style={{ background: `linear-gradient(90deg, ${cellColor(0.3)}, ${cellColor(0.5)}, ${cellColor(0.7)})` }} />
          <span>30% → 50% → 70%</span>
        </div>
        {minN > 1 && (
          <div className="flex items-center gap-2">
            <span className="hatch hatch-low inline-block h-4 w-6 rounded" style={{ backgroundColor: cellColor(0.5) }} />
            <span>n &lt; {minN}: low sample, do not trust</span>
          </div>
        )}
        <div className="flex items-center gap-2">
          <span className="mirror-cell inline-block h-4 w-6 rounded border border-dashed border-line" />
          <span>Mirror: excluded from all aggregates</span>
        </div>
      </div>

      {hover && (
        <div
          role="tooltip"
          data-testid="matrix-tooltip"
          data-noexport
          className="pointer-events-none fixed z-50 w-60 rounded-lg border border-line bg-bg/95 px-3 py-2 text-xs shadow-xl"
          style={{
            left: Math.min(hover.x + 14, window.innerWidth - 260),
            top: Math.min(hover.y + 14, window.innerHeight - 180),
          }}
        >
          <div className="mb-1 text-sm font-semibold">
            {hover.row.name} <span className="font-normal text-dim">vs</span> {hover.col.name}
          </div>
          {hover.row.id === hover.col.id ? (
            <div className="text-dim">Mirror match. Excluded from win rate, EV and matchup counts.</div>
          ) : hover.cell ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
              <dt className="text-dim">W-L-D</dt>
              <dd className="tabular-nums">{record(hover.cell)}</dd>
              <dt className="text-dim">Sample</dt>
              <dd className="tabular-nums">n = {hover.cell.n}</dd>
              <dt className="text-dim">Win rate</dt>
              <dd className="tabular-nums">{pct(hover.cell.win_rate)}</dd>
              <dt className="text-dim">95% Wilson CI</dt>
              <dd className="tabular-nums">{pct(hover.cell.ci_low)} to {pct(hover.cell.ci_high)}</dd>
              {hover.cell.n < minN && (
                <dd className="col-span-2 mt-1 font-medium text-amber-300">Low sample (n &lt; {minN}). Interval is very wide.</dd>
              )}
            </dl>
          ) : (
            <div className="text-dim">No games recorded.</div>
          )}
        </div>
      )}
    </div>
  )
}
