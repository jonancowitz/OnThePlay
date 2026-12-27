import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useCardImages } from '../cardImages'
import FormatStaples from '../components/FormatStaples'
import HighImpactCards from '../components/HighImpactCards'
import LeagueSharePlot from '../components/LeagueSharePlot'
import OverviewTrends from '../components/OverviewTrends'
import PageAppendix from '../components/PageAppendix'
import Panel from '../components/Panel'
import ScatterPlot from '../components/ScatterPlot'
import TierTable from '../components/TierTable'
import { useDisplayNames } from '../displayNames'
import ArchetypeSearch, { matchesArchetypeQuery, useArchetypeQuery } from '../features/archetype-search'
import { filterLeagueMetaShare, leagueTrophyCounts, metaLeagueShare, useLeagueShare } from '../features/league-share'
import LowSampleBanner from '../features/low-sample-banner'
import type { View } from '../types'

const SMALL_N = 100

export default function Overview({ data }: { data: View }) {
  const [params, setParams] = useSearchParams()
  const hideSmall = params.get('small') !== 'show'
  const setHideSmall = (hide: boolean) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (hide) next.delete('small')
        else next.set('small', 'show')
        return next
      },
      { replace: true },
    )
  const { query, setQuery } = useArchetypeQuery()
  const clearLocalFilters = () =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('q')
        return next
      },
      { replace: true },
    )
  const big = data.archetypes.filter((a) => a.n >= SMALL_N)
  const sampled = hideSmall && big.length > 0 ? big : data.archetypes
  const shown = sampled.filter((a) => matchesArchetypeQuery(a, query))
  const hidden = data.archetypes.length - sampled.length
  const images = useCardImages()
  const { labels: displayLabels } = useDisplayNames()
  const names = useMemo(() => Object.fromEntries(data.archetypes.map((a) => [a.id, a.name])), [data.archetypes])
  const allNames = useMemo(() => {
    const out: Record<string, string> = {}
    for (const [id, entry] of Object.entries(displayLabels)) out[id] = entry.label
    for (const [id, name] of Object.entries(names)) out[id] = name
    return out
  }, [displayLabels, names])
  const priorKnown = Boolean(data.block.card_census?.prior_lists)
  const league = useLeagueShare(data)
  const leagueTrophies = useMemo(() => (league.data ? leagueTrophyCounts(league.data) : null), [league.data])
  const leagueShare = useMemo(() => {
    if (!league.data) return null
    return filterLeagueMetaShare(metaLeagueShare(data, league.data, allNames), query, (id, name) => {
      const known = data.archetypes.find((a) => a.id === id)
      return matchesArchetypeQuery(
        known ?? { id, name, color_identity: '', meta_share: 0, wins: 0, losses: 0, draws: 0, n: 0, win_rate: null, ci_low: null, ci_high: null, ev: null, bad_matchups_45: 0, bad_matchups_40: 0, matchup_stdev: null, matchups: {}, flex_slots: [], representative_list: { mainboard: [], sideboard: [] } },
        query,
      )
    })
  }, [league.data, allNames, query, data])

  const toggle = (
    <>
      <ArchetypeSearch query={query} onChange={setQuery} />
      <label className="flex items-center gap-1.5 text-xs text-dim">
        <input
          type="checkbox"
          checked={hideSmall}
          onChange={(e) => setHideSmall(e.target.checked)}
          data-testid="hide-small"
          className="accent-accent"
        />
        Hide small samples (n &lt; {SMALL_N})
        {hideSmall && hidden > 0 ? `: ${hidden} hidden` : ''}
        {hideSmall && big.length === 0 ? ': none qualify' : ''}
      </label>
    </>
  )

  return (
    <PageAppendix
      sections={[
        { id: 'section-scatter', label: 'Meta share vs win rate' },
        { id: 'section-league-share', label: 'Meta share vs 5-0 share' },
        { id: 'section-tier-table', label: 'Archetype breakdown' },
        { id: 'section-share-trend', label: 'Meta share over time' },
        { id: 'section-win-rate-trend', label: 'Win rate over time' },
        { id: 'section-staples', label: 'Format staples' },
        { id: 'section-high-impact', label: 'High-impact cards' },
      ]}
    >
    <div className="flex flex-col gap-3">
      <LowSampleBanner total={data.archetypes.length} large={big.length} hideSmall={hideSmall} />
      <Panel
        id="section-scatter"
        title="Meta share vs win rate · stored lists and paired matches"
        subtitle="Meta share uses all stored lists; win rate uses paired matches only (no league 5-0s). Bars are 95% Wilson intervals; dashed lines mark average share and 50%. Hover for details; click to open."
        exportName={`onetheplay-scatter-${data.preset}-${data.size}`}
        repeatTitle={false}
        actions={toggle}
      >
        {shown.length > 0 ? (
          <ScatterPlot archetypes={shown} scaleArchetypes={sampled} />
        ) : (
          <div className="p-6 text-sm text-dim">
            <p>No archetypes match this search.</p>
            <button type="button" onClick={clearLocalFilters} className="mt-3 rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs text-ink hover:border-accent">
              Clear search
            </button>
          </div>
        )}
      </Panel>
      <Panel
        id="section-league-share"
        title="Meta share vs 5-0 share · stored lists and MTGO leagues"
        subtitle="Raw meta share (stored lists in this view) vs published MTGO 5-0 share — not a conversion rate; losses are unpublished. Solid marks: 9+ 5-0s or 25+ lists. Click to open."
        exportName={`onetheplay-league-share-${data.preset}-${data.size}`}
        repeatTitle={false}
        actions={<ArchetypeSearch query={query} onChange={setQuery} />}
      >
        {data.source === 'paper' ? (
          <p className="p-6 text-sm text-dim">Paper events have no MTGO 5-0 lists. Switch Source to All or MTGO to see this chart.</p>
        ) : league.error ? (
          <p className="p-6 text-sm text-dim">Could not load league lists ({league.error}).</p>
        ) : !leagueShare ? (
          <p className="p-6 text-sm text-dim">Loading league lists…</p>
        ) : leagueShare.rows.length === 0 && query.trim() ? (
          <div className="p-6 text-sm text-dim">
            <p>No archetypes match this search.</p>
            <button type="button" onClick={clearLocalFilters} className="mt-3 rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs text-ink hover:border-accent">
              Clear search
            </button>
          </div>
        ) : (
          <>
            <LeagueSharePlot
              rows={leagueShare.rows}
              summary={`${leagueShare.five_oh_lists.toLocaleString()} MTGO 5-0 lists · ${leagueShare.total_lists.toLocaleString()} stored lists`}
            />
            {leagueShare.unplotted.length > 0 && (
              <p className="px-1 pt-2 text-xs text-dim">
                5-0 lists outside this view&apos;s meta-share table:{' '}
                {leagueShare.unplotted.map((row) => `${row.name} (${row.five_oh})`).join(', ')}.
              </p>
            )}
          </>
        )}
      </Panel>
      <Panel id="section-tier-table" title="Archetype breakdown" subtitle={`Click a column header to sort. A break under each group names the rows above it. Showing ${shown.length} of ${data.archetypes.length} archetypes (same small-sample and search filters as the chart). Sample (n) is games, not decks.`}>
        {shown.length > 0 ? (
          <TierTable
            archetypes={shown}
            source={data.source}
            leagueTrophies={leagueTrophies}
            leaguePaper={data.source === 'paper'}
          />
        ) : (
          <div className="p-6 text-sm text-dim">
            <p>No archetypes match this search.</p>
            <button type="button" onClick={clearLocalFilters} className="mt-3 rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs text-ink hover:border-accent">
              Clear search
            </button>
          </div>
        )}
      </Panel>
      <OverviewTrends source={data.source} size={data.size} names={names} />
      <div
        className="grid grid-cols-1 gap-3 min-[1440px]:grid-cols-[minmax(0,46fr)_minmax(0,54fr)] 2xl:grid-cols-2"
        data-testid="card-tables-grid"
      >
        <Panel
          id="section-staples"
          title="Format staples"
          subtitle={
            priorKnown
              ? 'Cards in at least 15% of stored lists in this window and in the prior window of the same length. Copy count is not the test: a common 1-of such as Bojuka Bog still counts. Pyroblast counts with Red Elemental Blast, and Hydroblast with Blue Elemental Blast. Click a card to see which decks play it.'
              : 'Cards in at least 15% of stored lists in this window. The prior window is not in this export, so the long-run check is left blank. Copy count is not the test. Click a card to see which decks play it.'
          }
        >
          <FormatStaples census={data.block.card_census} names={names} images={images} timeWindow={data.preset} />
        </Panel>
        <Panel
          id="section-high-impact"
          title="High-impact cards"
          subtitle="A card counts only when lists that are otherwise the same still win more with it than without it. Cards that travel together are scored as one package. Dual lands and ordinary cantrips are not credited on their own. Both sides need at least 40 games and 20 decks. These are associations from registered 75s, not proof that the card caused the result, and they are not split by matchup. Click a deck to open its flex-slot tables. The same small-sample and search filters as the chart apply."
        >
          <HighImpactCards rows={data.block.high_impact} archetypes={shown} images={images} />
        </Panel>
      </div>
    </div>
    </PageAppendix>
  )
}
