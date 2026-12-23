import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { imageFor, useCardImages } from '../cardImages'
import CardNameArt from '../components/CardNameArt'
import CardPreview, { type CardHover, type PreviewCard } from '../components/CardPreview'
import DeckTrendChart from '../components/DeckTrendChart'
import EventMatchupFlags from '../components/EventMatchupFlags'
import MatchupBars, { type BarRow } from '../components/MatchupBars'
import PageAppendix from '../components/PageAppendix'
import Panel from '../components/Panel'
import RecentResults from '../components/RecentResults'
import RepresentativeFinishes from '../components/RepresentativeFinishes'
import SideboardAgainst from '../components/SideboardAgainst'
import { useDisplayNames } from '../displayNames'
import { useEventMatchupFlags } from '../features/event-matchup-flags'
import { useBestFinishLists, withListImages } from '../features/representative-finishes'
import { BUY_URL, MIN_N, flexImpactColor, hasRate, hoverPreviewEnabled, pct, tierFor, winRateWithCi } from '../lib'
import type { Archetype, CopyStat, View } from '../types'
import { useWeeklyTrends } from '../weekly'

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-panel-2/50 px-3 py-2">
      <div className="font-mono text-[10px] uppercase tracking-wider text-dim">{label}</div>
      <div className="mt-0.5 font-mono text-base font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-dim">{sub}</div>}
    </div>
  )
}

const FLEX_COPY_COL = 'min-w-[7.25rem] px-3 py-1.5'
const FLEX_COPY_BOX = 'flex h-full min-h-[3.625rem] w-full flex-col justify-center rounded-lg px-2 py-1'

function FlexCell({ s, deckWinRate }: { s?: CopyStat; deckWinRate: number | null }) {
  if (!s) {
    return (
      <td className={`${FLEX_COPY_COL} h-px`} data-kind="empty">
        <div className={`${FLEX_COPY_BOX} items-center bg-panel-2/70 text-dim`}>–</div>
      </td>
    )
  }
  const low = s.n < MIN_N || s.win_rate === null
  const color = flexImpactColor(s.win_rate, deckWinRate)
  const vsDeck = color === undefined ? 'none' : (s.win_rate as number) > (deckWinRate as number) ? 'above' : 'below'
  return (
    <td className={`${FLEX_COPY_COL} h-px`} data-kind={low ? 'low' : 'ok'} data-vs-deck={vsDeck}>
      <div
        className={`${FLEX_COPY_BOX} ${low ? 'hatch-readable' : color ? '' : 'bg-panel-2/70'}`}
        style={color ? { backgroundColor: color } : undefined}
        title={s.win_rate === null ? 'No decisive games' : low ? `Low sample (n < ${MIN_N})` : undefined}
      >
        <div className="font-medium tabular-nums text-ink">{pct(s.win_rate)}</div>
        <div className={`whitespace-nowrap text-[11px] tabular-nums ${color ? 'text-ink/80' : 'text-dim'}`}>
          {s.win_rate === null ? 'no decisive' : `${pct(s.ci_low, 0)} to ${pct(s.ci_high, 0)}`}
        </div>
        <div className={`whitespace-nowrap text-[11px] tabular-nums ${color ? 'text-ink/80' : 'text-dim'}`}>n={s.n}</div>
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

function previewCards(card: string, images: Record<string, string>): PreviewCard[] {
  const names = BLAST_PAIR_ROWS.has(card) ? card.split(' / ') : [card]
  return names.map((name) => ({ name, image_uri: imageFor(name, images) }))
}

function FlexTable({
  slots,
  testId,
  images,
  deckWinRate,
}: {
  slots: Archetype['flex_slots']
  testId: string
  images: Record<string, string>
  deckWinRate: number | null
}) {
  const columns = copyColumns(slots)
  const [hover, setHover] = useState<CardHover | null>(null)
  const show = (card: string, x: number, y: number) => {
    if (!hoverPreviewEnabled()) return
    setHover({ x, y, cards: previewCards(card, images) })
  }
  return (
    <div className="relative">
      <p className="mb-2 text-[11px] text-dim">Hover a card name to preview it. Scroll sideways if a copy count is cut off.</p>
      <div className="overflow-x-auto">
        <table className="text-sm" data-testid={testId}>
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-dim">
              <th className="min-w-40 px-3 py-2 font-medium">Card</th>
              {columns.map((c) => (
                <th key={c} className={`${FLEX_COPY_COL} whitespace-nowrap py-2 font-medium`}>
                  {c} {c === 1 ? 'copy' : 'copies'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slots.map((s, index) => (
              <tr key={`${s.card}-${s.board}`} className="border-b border-line/60">
                <td
                  className="h-px min-w-40 cursor-default px-3 py-2 font-medium"
                  data-testid="flex-card"
                  onMouseEnter={(e) => show(s.card, e.clientX, e.clientY)}
                  onMouseMove={(e) => show(s.card, e.clientX, e.clientY)}
                  onMouseLeave={() => setHover(null)}
                >
                  <CardNameArt card={s.card} images={images} tone={index % 2 === 1 ? 'panel2' : 'panel'}>
                    {s.card}
                  </CardNameArt>
                </td>
                {columns.map((c) => (
                  <FlexCell key={c} s={s.copies[String(c)]} deckWinRate={deckWinRate} />
                ))}
              </tr>
            ))}
            {slots.length === 0 && (
              <tr>
                <td colSpan={columns.length + 1} className="px-3 py-4">
                  <div role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-center text-sm text-dim">
                    No flex slots for this board.
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <CardPreview hover={hover} />
    </div>
  )
}

export default function ArchetypeDetail({ data }: { data: View }) {
  const { id } = useParams()
  const { search } = useLocation()
  const a: Archetype | undefined = data.archetypes.find((x) => x.id === id)

  if (!a) {
    return (
      <div role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-10 text-center">
        <h2 className="text-base font-semibold">No archetype “{id}” in this dataset</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-dim">
          This deck is not in the current time window, event size, or source. Try another filter, or go back to the overview.
        </p>
        <Link
          to={{ pathname: '/', search }}
          className="mt-4 inline-block rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs font-medium text-ink hover:border-accent"
        >
          Back to overview
        </Link>
      </div>
    )
  }

  return <LoadedArchetype archetype={a} data={data} />
}

function LoadedArchetype({ archetype: a, data }: { archetype: Archetype; data: View }) {
  const { search } = useLocation()
  const images = useCardImages()
  const names = Object.fromEntries(data.archetypes.map((x) => [x.id, x.name]))
  const { labels } = useDisplayNames()
  const trendNames = { ...names }
  for (const [id, label] of Object.entries(labels)) trendNames[id] = label.label
  const weekly = useWeeklyTrends()
  const eventFlags = useEventMatchupFlags(a, data)
  const finishes = useBestFinishLists(a.id, data)
  const rows: BarRow[] = Object.entries(a.matchups)
    .flatMap(([oid, m]) => {
      if (oid === a.id || m.n < MIN_N || !hasRate(m)) return []
      return [{ ...m, id: oid, name: names[oid] ?? oid, value: m.win_rate * 100 }]
    })
  const best = [...rows].sort((x, y) => y.value - x.value).slice(0, 5)
  const worst = [...rows].sort((x, y) => x.value - y.value).slice(0, 5)
  const ignored = Object.keys(a.matchups).filter((k) => k !== a.id && a.matchups[k].n < MIN_N).length
  const mainSlots = a.flex_slots.filter((s) => s.board === 'main')
  const sideSlots = a.flex_slots.filter((s) => s.board === 'side')
  const flexSubtitle = `Win rate by number of copies played, with 95% Wilson interval and sample size. Green cells beat this deck's win rate; red cells trail it. A larger gap is a stronger color. Cells with no comparison stay uncolored. Hatched cells have n < ${MIN_N}. Ordinary cards use copy counts 0-4. Pyroblast counts with Red Elemental Blast, and Hydroblast with Blue Elemental Blast; those combined pairs show columns through 8, or higher if a list has more combined copies. Hover a card name to preview it.`

  return (
    <PageAppendix
      sections={[
        { id: 'section-summary', label: 'Summary' },
        { id: 'section-deck-trend', label: 'Share and win rate over time' },
        { id: 'section-best-matchups', label: 'Best matchups' },
        { id: 'section-worst-matchups', label: 'Worst matchups' },
        { id: 'section-event-flags', label: 'Event matchup flags' },
        { id: 'section-representative-75', label: 'Representative 75' },
        { id: 'section-flex-main', label: 'Flex-slot impact: Mainboard' },
        { id: 'section-flex-side', label: 'Flex-slot impact: Sideboard' },
        { id: 'section-sideboard-against', label: 'Sideboard cards against' },
        { id: 'section-recent-results', label: 'Recent results' },
      ]}
    >
    <div className="flex flex-col gap-3">
      <div id="section-summary" className="appendix-target flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to={{ pathname: '/', search }} className="text-xs text-dim hover:text-ink">
            ← Overview
          </Link>
          <h2 className="mt-1 font-mono text-2xl font-semibold tracking-tight" data-testid="archetype-title">
            {a.name} <span className="ml-1 rounded-full border border-line px-2 py-0.5 align-middle font-mono text-xs font-normal text-dim">{a.color_identity}</span>
          </h2>
          {a.rule_name && (
            <p className="mt-0.5 text-xs text-dim" data-testid="rule-name">
              Display name. Classified by the rule “{a.rule_name}”.
            </p>
          )}
        </div>
        <a
          href={BUY_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="buy-button"
          className="rounded-full bg-accent px-4 py-1.5 font-mono text-sm font-semibold text-bg transition-opacity hover:opacity-90"
        >
          Buy this 75
        </a>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Meta share" value={pct(a.meta_share)} />
        <Stat label="Win rate" value={winRateWithCi(a)} sub={`n = ${a.n.toLocaleString()}`} />
        <Stat label="Field-weighted EV" value={pct(a.ev)} sub={`Tier ${tierFor(a.ev)}`} />
        <div data-testid="archetype-conversion">
          <Stat
            label="Expected conversion"
            value={pct(a.conversion_rate)}
            sub={
              a.conversion_rate === null || a.conversion_rate === undefined
                ? undefined
                : `${a.conversion_top8 ?? 0}/${a.conversion_n ?? 0} top-8 finishes`
            }
          />
        </div>
        <Stat
          label="Bad matchups vs top 10"
          value={`${a.bad_matchups_45} under 45%`}
          sub={`${a.bad_matchups_40} under 40% · top 10 decks only`}
        />
        <Stat label="Matchup spread" value={`σ ${pct(a.matchup_stdev)}`} sub={a.matchup_stdev === null ? 'Too few matchups' : a.matchup_stdev > 0.1 ? 'Polarized' : 'Flat'} />
      </div>
      </div>

      <Panel
        id="section-deck-trend"
        title="Share and win rate over time"
        subtitle="One chart. Meta share is the left axis. Match win rate is the right axis. Twelve weeks uses complete weeks. Eight weeks uses two-day points, with win rates smoothed over a 5-day window. Four weeks uses daily points, with win rates smoothed over a 5-day window. Compare with adds one other deck, listed by meta share."
      >
        {weekly.error && <p className="p-4 text-sm text-dim">Could not load weekly trends ({weekly.error}).</p>}
        {!weekly.error && !weekly.data && <p className="p-4 text-sm text-dim">Loading weekly trends…</p>}
        {weekly.data && (
          <DeckTrendChart data={weekly.data} archetypeId={a.id} source={data.source} size={data.size} names={trendNames} />
        )}
      </Panel>

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel id="section-best-matchups" title="Best matchups" subtitle={`Top ${best.length} by win rate. Matchups with n < ${MIN_N} are left out (${ignored} hidden).`}>
          <MatchupBars rows={best} tone="good" testId="best-bars" />
        </Panel>
        <Panel
          id="section-worst-matchups"
          title="Worst matchups"
          subtitle={`Bottom ${worst.length} by win rate. Matchups with n < ${MIN_N} are left out (${ignored} hidden). Includes decks outside the top 10, which the bad-matchup card does not count. Hover a bar for the exact record and interval.`}
        >
          <MatchupBars rows={worst} tone="bad" testId="worst-bars" />
        </Panel>
      </div>

      <EventMatchupFlags archetype={a} flags={eventFlags} />

      <Panel
        id="section-representative-75"
        title="Representative 75"
        subtitle="The 75s of this deck's three best stored finishes in the current window. A better standing ranks first; ties go to the larger event, then the more recent date. Incomplete lists stay in. A finish with no published list is labeled here and is never filled in. Hover a card to preview it (images load from Scryfall)."
      >
        {finishes.error && (
          <p role="alert" className="text-sm text-bad" data-testid="representative-error">
            Could not load the best finishes ({finishes.error}).
          </p>
        )}
        {!finishes.error && !finishes.lists && <p className="text-sm text-dim">Loading the best finishes…</p>}
        {finishes.lists && finishes.lists.length === 0 && (
          <p role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim" data-testid="representative-empty">
            No stored standing for this deck in the current window, so no finish is ranked.
          </p>
        )}
        {finishes.lists && finishes.lists.length > 0 && (
          <RepresentativeFinishes lists={finishes.lists.map((list) => withListImages(list, images))} />
        )}
      </Panel>

      <Panel id="section-flex-main" title="Flex-slot impact: Mainboard" subtitle={flexSubtitle}>
        <FlexTable slots={mainSlots} testId="flex-table-main" images={images} deckWinRate={a.win_rate} />
      </Panel>

      <Panel id="section-flex-side" title="Flex-slot impact: Sideboard" subtitle={flexSubtitle}>
        <FlexTable slots={sideSlots} testId="flex-table-side" images={images} deckWinRate={a.win_rate} />
      </Panel>

      <Panel
        id="section-sideboard-against"
        title="Sideboard cards against this deck"
        subtitle={`Opponent registered sideboard cards in paired matches against ${a.name}, grouped by card color. Effectiveness is the opponent's match win rate with that card, ranked by how much that beats the same opponent deck's win rate without the card. Both sides need n ≥ 15. Draws count in n and stay out of the win rate. Mirrors and list-only events are excluded. These are registered 75s, not the cards brought in after sideboarding.`}
      >
        <SideboardAgainst rows={a.sideboard_against} hiddenCount={a.sideboard_against_hidden} images={images} />
      </Panel>

      <RecentResults archetypeId={a.id} data={data} flagsByEvent={eventFlags.groupsByEvent} flagError={eventFlags.error} />
    </div>
    </PageAppendix>
  )
}
