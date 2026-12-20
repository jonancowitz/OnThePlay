import { Link, useLocation, useParams } from 'react-router-dom'
import DeckList from '../components/DeckList'
import MatchupBars, { type BarRow } from '../components/MatchupBars'
import Panel from '../components/Panel'
import RecentResults from '../components/RecentResults'
import { BUY_URL, MIN_N, hasRate, pct, representationFlag, representationLabel, tierFor, winRateWithCi } from '../lib'
import type { Archetype, CopyStat, RepresentativeList, View } from '../types'

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel-2/50 px-4 py-3">
      <div className="text-[11px] uppercase tracking-wider text-dim">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-dim">{sub}</div>}
    </div>
  )
}

function FlexCell({ s }: { s?: CopyStat }) {
  if (!s) return <td className="px-3 py-2 text-dim">–</td>
  const low = s.n < MIN_N || s.win_rate === null
  return (
    <td className="px-3 py-1.5" data-kind={low ? 'low' : 'ok'}>
      <div
        className={`rounded-md px-2 py-1 ${low ? 'hatch-readable' : ''}`}
        title={low ? `Low sample (n < ${MIN_N})` : undefined}
      >
        <div className="font-medium tabular-nums text-ink">{pct(s.win_rate)}</div>
        <div className="whitespace-nowrap text-[11px] tabular-nums text-dim">
          {s.win_rate === null ? 'no decisive games' : `${pct(s.ci_low, 0)} to ${pct(s.ci_high, 0)}`}
        </div>
        <div className="whitespace-nowrap text-[11px] tabular-nums text-dim">n={s.n}</div>
      </div>
    </td>
  )
}

const BLAST_PAIR_ROWS = new Set([
  'Pyroblast / Red Elemental Blast',
  'Hydroblast / Blue Elemental Blast',
])

function copyColumns(slots: Archetype['flex_slots']) {
  const observed = slots.flatMap((s) => Object.keys(s.copies).map(Number))
  const blastFloor = slots.some((s) => BLAST_PAIR_ROWS.has(s.card)) ? 8 : 4
  const maxCopy = Math.max(blastFloor, 4, ...observed)
  return Array.from({ length: maxCopy + 1 }, (_, i) => i)
}

function FlexTable({ slots, testId }: { slots: Archetype['flex_slots']; testId: string }) {
  const columns = copyColumns(slots)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid={testId}>
        <thead>
          <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-dim">
            <th className="px-3 py-2 font-medium">Card</th>
            {columns.map((c) => (
              <th key={c} className="whitespace-nowrap px-3 py-2 font-medium">
                {c} {c === 1 ? 'copy' : 'copies'}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {slots.map((s) => (
            <tr key={`${s.card}-${s.board}`} className="border-b border-line/60">
              <td className="px-3 py-2 font-medium">{s.card}</td>
              {columns.map((c) => (
                <FlexCell key={c} s={s.copies[String(c)]} />
              ))}
            </tr>
          ))}
          {slots.length === 0 && (
            <tr>
              <td colSpan={columns.length + 1} className="px-3 py-4 text-dim">
                No flex slots for this board.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

function Provenance({ list }: { list: RepresentativeList }) {
  const ev = list.event
  const when = [ev?.date, ev?.source].filter(Boolean).join(' · ')
  return (
    <span data-testid="list-provenance">
      {list.player || ev?.name ? (
        <>
          A real list{list.player ? <> played by <span className="text-ink">{list.player}</span></> : null}
          {ev?.name ? (
            <>
              {' '}at{' '}
              {ev.uri ? (
                <a href={ev.uri} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                  {ev.name}
                </a>
              ) : (
                <span className="text-ink">{ev.name}</span>
              )}
            </>
          ) : null}
          {when ? ` (${when})` : ''}.{' '}
        </>
      ) : null}
      Hover a card to preview it (images load from Scryfall).
    </span>
  )
}

export default function ArchetypeDetail({ data }: { data: View }) {
  const { id } = useParams()
  const { search } = useLocation()
  const a: Archetype | undefined = data.archetypes.find((x) => x.id === id)

  if (!a) {
    return (
      <div className="rounded-xl border border-line bg-panel p-6">
        <p className="mb-2">No archetype “{id}” in this dataset.</p>
        <Link to={{ pathname: '/', search }} className="text-accent hover:underline">
          Back to overview
        </Link>
      </div>
    )
  }

  const byId = Object.fromEntries(data.archetypes.map((x) => [x.id, x]))
  const names = Object.fromEntries(data.archetypes.map((x) => [x.id, x.name]))
  const rows: BarRow[] = Object.entries(a.matchups)
    .flatMap(([oid, m]) => {
      if (oid === a.id || m.n < MIN_N || !hasRate(m)) return []
      const flag = representationFlag(a, byId[oid], m)
      return [{ ...m, id: oid, name: names[oid] ?? oid, value: m.win_rate * 100, designation: flag ? representationLabel(flag) : undefined }]
    })
  const best = [...rows].sort((x, y) => y.value - x.value).slice(0, 5)
  const worst = [...rows].sort((x, y) => x.value - y.value).slice(0, 5)
  const ignored = Object.keys(a.matchups).filter((k) => k !== a.id && a.matchups[k].n < MIN_N).length
  const flagged = rows.filter((r) => r.designation)
  const mainSlots = a.flex_slots.filter((s) => s.board === 'main')
  const sideSlots = a.flex_slots.filter((s) => s.board === 'side')
  const flexSubtitle = `Win rate by number of copies played, with 95% Wilson interval and sample size. Hatched cells have n < ${MIN_N}. Ordinary cards use copy counts 0-4. Pyroblast counts with Red Elemental Blast, and Hydroblast with Blue Elemental Blast; those combined pairs show columns through 8, or higher if a list has more combined copies.`

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to={{ pathname: '/', search }} className="text-xs text-dim hover:text-ink">
            ← Overview
          </Link>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight" data-testid="archetype-title">
            {a.name} <span className="ml-1 rounded bg-panel-2 px-2 py-0.5 align-middle text-xs font-normal text-dim">{a.color_identity}</span>
          </h2>
          {a.rule_name && (
            <p className="mt-0.5 text-xs text-dim" data-testid="rule-name">
              Melee label. Classified by the rule “{a.rule_name}”.
            </p>
          )}
        </div>
        <a
          href={BUY_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="buy-button"
          className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-bg transition-opacity hover:opacity-90"
        >
          Buy this 75
        </a>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Meta share" value={pct(a.meta_share)} />
        <Stat label="Win rate" value={winRateWithCi(a)} sub={`n = ${a.n.toLocaleString()}`} />
        <Stat label="Field-weighted EV" value={pct(a.ev)} sub={`Tier ${tierFor(a.ev)}`} />
        <Stat
          label="Bad matchups vs top 10"
          value={`${a.bad_matchups_45} under 45%`}
          sub={`${a.bad_matchups_40} under 40% · top 10 decks only`}
        />
        <Stat label="Matchup spread" value={`σ ${pct(a.matchup_stdev)}`} sub={a.matchup_stdev === null ? 'Too few matchups' : a.matchup_stdev > 0.1 ? 'Polarized' : 'Flat'} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Best matchups" subtitle={`Top ${best.length} by win rate. Matchups with n < ${MIN_N} are left out (${ignored} hidden).`}>
          <MatchupBars rows={best} tone="good" testId="best-bars" />
        </Panel>
        <Panel
          title="Worst matchups"
          subtitle={`Bottom ${worst.length} by win rate. Matchups with n < ${MIN_N} are left out (${ignored} hidden). Includes decks outside the top 10, which the bad-matchup card does not count. Hover a bar for the exact record and interval.`}
        >
          <MatchupBars rows={worst} tone="bad" testId="worst-bars" />
        </Panel>
      </div>

      <Panel
        title="Matchup field share"
        subtitle="A notably good matchup is 55% or better, and a notably bad one is 45% or worse, with n at least 15. The flag compares how often this deck faced that opponent with the opponent's meta share in the current window, source, and event size. A flag appears only when the 95% Wilson interval for that observed share leaves the opponent's meta share outside the interval."
      >
        {flagged.length === 0 ? (
          <p className="text-sm text-dim" data-testid="representation-empty">
            No notably good or bad matchup has a field share that clearly differs from that opponent&apos;s meta share in this sample.
          </p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm" data-testid="representation-list">
            {flagged
              .slice()
              .sort((x, y) => y.n - x.n)
              .map((r) => (
                <li key={r.id} data-testid={`representation-${r.id}`}>
                  <span className="font-medium">vs {r.name}</span>
                  <span className="text-dim"> · {pct(r.win_rate)} · n={r.n}</span>
                  <div className="text-xs text-warn">{r.designation}</div>
                </li>
              ))}
          </ul>
        )}
      </Panel>

      <RecentResults archetypeId={a.id} data={data} />

      <Panel title="Representative 75" subtitle={<Provenance list={a.representative_list} />}>
        <DeckList main={a.representative_list.mainboard} side={a.representative_list.sideboard} />
      </Panel>

      <Panel title="Flex-slot impact: Mainboard" subtitle={flexSubtitle}>
        <FlexTable slots={mainSlots} testId="flex-table-main" />
      </Panel>

      <Panel title="Flex-slot impact: Sideboard" subtitle={flexSubtitle}>
        <FlexTable slots={sideSlots} testId="flex-table-side" />
      </Panel>
    </div>
  )
}
