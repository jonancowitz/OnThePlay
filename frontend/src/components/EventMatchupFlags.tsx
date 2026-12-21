import { Link, useSearchParams } from 'react-router-dom'
import type { EventMatchupFlagState } from '../features/event-matchup-flags'
import {
  CONVERSION_TOP,
  EVENT_FLAG_MIN_N,
  bestAndWorstMatchupIds,
  eventGroupFlagLabel,
  finishedAboveExpectedConversion,
  pct,
  winRateWithCi,
} from '../lib'
import type { Appearance, Archetype } from '../types'
import Panel from './Panel'
import ResultEventFlags from './ResultEventFlags'

function finishText(standing: number | null): string {
  return standing === null ? 'Standing not published' : `#${standing}`
}

function recordText(row: Appearance): string {
  if (row.record) return row.record
  if (row.wins === null && row.losses === null && row.draws === null) return 'Record not published'
  return `${row.wins ?? 0}-${row.losses ?? 0}-${row.draws ?? 0}`
}

export default function EventMatchupFlags({
  archetype,
  names,
  flags,
}: {
  archetype: Archetype
  names: Record<string, string>
  flags: EventMatchupFlagState
}) {
  const [params] = useSearchParams()
  const { best, worst } = bestAndWorstMatchupIds(archetype)
  const search = params.toString() ? `?${params.toString()}` : ''
  const { rows, skippedNoPairings, skippedSmall, error } = flags
  const conversionRate = archetype.conversion_rate ?? null
  const conversionTop8 = archetype.conversion_top8 ?? 0
  const conversionN = archetype.conversion_n ?? 0

  const bestNames = best.map((id) => names[id] ?? id)
  const worstNames = worst.map((id) => names[id] ?? id)
  const conversionFigure =
    conversionRate === null
      ? 'Expected conversion –'
      : `Expected conversion ${pct(conversionRate)} · ${conversionTop8}/${conversionN} top-${CONVERSION_TOP} finishes`

  return (
    <Panel
      id="section-event-flags"
      title="Events with over-represented best or worst matchups"
      subtitle="Events where this deck’s best or worst matchups showed up more often than those decks held in the field."
    >
      <p className="mb-3 text-sm font-medium tabular-nums" data-testid="event-flag-conversion">
        {conversionFigure}
      </p>
      <ul className="mb-3 flex list-disc flex-col gap-1 pl-4 text-xs text-dim" data-testid="event-flag-rules">
        <li>
          Best and worst matchups are the same top {best.length || 0} and bottom {worst.length || 0} shown above, with n
          at least {EVENT_FLAG_MIN_N}.
        </li>
        <li>
          An event is flagged only when this deck played at least {EVENT_FLAG_MIN_N} stored non-mirror games there and
          the event stored pairings.
        </li>
        <li>
          The 95% Wilson lower bound for the share of those games against the group must sit above that group&apos;s
          share of classified decks at the event.
        </li>
        <li>Games and opponents come only from matchups the event stored. List-only events are left out.</li>
        <li>The event win rate is a data point, not a claim that the deck played better.</li>
        <li>
          Under each flagged event, a list is linked only when its stored standing is top {CONVERSION_TOP} or better.
        </li>
        <li>Missing standings are left out. Finishes are never inferred.</li>
      </ul>
      <p className="mb-3 text-xs text-dim" data-testid="event-flag-groups">
        Best: {bestNames.length ? bestNames.join(', ') : 'none with enough games'}. Worst:{' '}
        {worstNames.length ? worstNames.join(', ') : 'none with enough games'}.
      </p>
      {error && (
        <p role="alert" className="text-sm text-bad" data-testid="event-flag-error">
          Could not load stored event matchups ({error}).
        </p>
      )}
      {!error && rows === null && <p className="text-sm text-dim">Checking stored event pairings…</p>}
      {rows && rows.length === 0 && (
        <div
          role="status"
          data-testid="event-flag-empty"
          className="rounded-xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim"
        >
          No event in this window stored enough pairings for this deck and showed a clearly higher share of its best or
          worst matchups than those decks held in that event&apos;s field.
        </div>
      )}
      {rows && rows.length > 0 && (
        <ul className="flex flex-col gap-3 text-sm" data-testid="event-flag-list">
          {rows.map((row) => {
            const converting = row.decks.filter((deck) => finishedAboveExpectedConversion(deck.standing))
            const missingStanding = row.decks.filter((deck) => deck.standing === null).length
            const groups = row.flags.map((flag) => flag.group)
            return (
              <li key={row.eventId} className="rounded-lg border border-line bg-panel-2/40 px-3 py-2" data-testid={`event-flag-${row.eventId}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link to={{ pathname: `/event/${row.eventId}`, search }} className="font-medium text-accent hover:underline">
                    {row.eventName}
                  </Link>
                  <span className="text-xs tabular-nums text-dim">
                    {row.date ?? 'Date not published'}
                    {row.playerCount !== null ? ` · ${row.playerCount} players` : ''}
                  </span>
                </div>
                <div className="mt-1 text-xs text-dim">
                  Event win rate {winRateWithCi({ win_rate: row.winRate, ci_low: row.ciLow, ci_high: row.ciHigh })} · n=
                  {row.n.toLocaleString()}
                </div>
                {row.flags.map((flag) =>
                  flag ? (
                    <div key={flag.group} className="mt-1 text-xs text-warn" data-testid={`event-flag-${row.eventId}-${flag.group}`}>
                      {eventGroupFlagLabel(flag)} · {flag.games} of {flag.fieldGames} stored games
                    </div>
                  ) : null,
                )}
                <div className="mt-2" data-testid={`event-flag-decks-${row.eventId}`}>
                  {converting.length > 0 ? (
                    <ul className="flex flex-col gap-1.5">
                      {converting.map((deck) => (
                        <li
                          key={`${deck.event_id}-${deck.decklist_id}`}
                          className="flex flex-wrap items-center gap-1.5 text-xs"
                          data-testid="event-flag-deck"
                        >
                          <Link
                            to={{ pathname: `/event/${row.eventId}`, search }}
                            className="font-medium text-accent hover:underline"
                          >
                            {deck.player || 'Player not published'}
                          </Link>
                          <span className="tabular-nums text-dim">
                            {finishText(deck.standing)} · {recordText(deck)}
                          </span>
                          <ResultEventFlags groups={groups} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-dim" data-testid={`event-flag-decks-empty-${row.eventId}`}>
                      {row.decks.length === 0 || missingStanding === row.decks.length
                        ? 'Standing not published, so no finish is shown.'
                        : `No stored list of this deck finished in the top ${CONVERSION_TOP} at this event.`}
                    </p>
                  )}
                  {converting.length > 0 && missingStanding > 0 && (
                    <p className="mt-1 text-xs text-dim">
                      {missingStanding.toLocaleString()} {missingStanding === 1 ? 'list has' : 'lists have'} no published
                      standing, so {missingStanding === 1 ? 'that finish is' : 'those finishes are'} left out.
                    </p>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {rows && (skippedNoPairings > 0 || skippedSmall > 0) && (
        <p className="mt-3 text-xs text-dim" data-testid="event-flag-gaps">
          {skippedNoPairings > 0 &&
            `${skippedNoPairings.toLocaleString()} ${skippedNoPairings === 1 ? 'event' : 'events'} with this deck stored lists without pairings, so no matchup flag is shown. `}
          {skippedSmall > 0 &&
            `${skippedSmall.toLocaleString()} paired ${skippedSmall === 1 ? 'event' : 'events'} had fewer than ${EVENT_FLAG_MIN_N} stored games for this deck.`}
        </p>
      )}
    </Panel>
  )
}
