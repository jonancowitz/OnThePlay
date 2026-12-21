import { Link, useSearchParams } from 'react-router-dom'
import type { EventMatchupFlagState } from '../features/event-matchup-flags'
import {
  CONVERSION_TOP,
  EVENT_FLAG_MIN_N,
  bestAndWorstMatchupIds,
  eventGroupFlagLabel,
  finishedAboveExpectedConversion,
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
  flags,
}: {
  archetype: Archetype
  flags: EventMatchupFlagState
}) {
  const [params] = useSearchParams()
  const { best, worst } = bestAndWorstMatchupIds(archetype)
  const search = params.toString() ? `?${params.toString()}` : ''
  const { rows, skippedNoPairings, skippedSmall, error } = flags

  return (
    <Panel
      id="section-event-flags"
      title="Events with over-represented best or worst matchups"
      subtitle="Events where this deck’s best or worst matchups showed up more often than those decks held in the field."
    >
      <ul className="mb-3 flex list-disc flex-col gap-1 pl-4 text-xs text-dim" data-testid="event-flag-rules">
        <li>
          Best and worst matchups are the same top {best.length || 0} and bottom {worst.length || 0} shown above, with at
          least {EVENT_FLAG_MIN_N} matches.
        </li>
        <li>
          An event is flagged only when this deck played at least {EVENT_FLAG_MIN_N} stored non-mirror matches there and
          the event stored pairings.
        </li>
        <li>
          Under each flagged event, a list is linked only when its stored standing is top {CONVERSION_TOP}.
        </li>
      </ul>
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
          className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim"
        >
          No event in this window stored pairings and at least {EVENT_FLAG_MIN_N} matches for this deck, with a higher
          share of its best or worst matchups than those decks held in that event&apos;s field.
        </div>
      )}
      {rows && rows.length > 0 && (
        <ul className="flex flex-col gap-3 text-sm" data-testid="event-flag-list">
          {rows.map((row) => {
            const converting = row.decks.filter((deck) => finishedAboveExpectedConversion(deck.standing))
            const missingStanding = row.decks.filter((deck) => deck.standing === null).length
            const hasStoredStanding = row.decks.some((deck) => deck.standing !== null)
            const groups = row.flags.map((flag) => flag.group)
            return (
              <li key={row.eventId} className="rounded-2xl border border-line bg-panel-2/40 px-3 py-2" data-testid={`event-flag-${row.eventId}`}>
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
                  This deck&apos;s match win rate at this event{' '}
                  {winRateWithCi({ win_rate: row.winRate, ci_low: row.ciLow, ci_high: row.ciHigh })} ·{' '}
                  {row.n.toLocaleString()} matches. Draws count in the match total and stay out of the win rate.
                </div>
                {row.flags.map((flag) =>
                  flag ? (
                    <div key={flag.group} className="mt-1 text-xs text-warn" data-testid={`event-flag-${row.eventId}-${flag.group}`}>
                      {eventGroupFlagLabel(flag)} · {flag.games} of {flag.fieldGames} stored matches
                    </div>
                  ) : null,
                )}
                <div className="mt-2" data-testid={`event-flag-decks-${row.eventId}`}>
                  {converting.length > 0 ? (
                    <>
                    <p className="mb-1 text-xs font-medium text-ink" data-testid={`event-flag-top8-label-${row.eventId}`}>
                      Top 8 Finishes:
                    </p>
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
                    </>
                  ) : (
                    <p className="text-xs text-dim" data-testid={`event-flag-decks-empty-${row.eventId}`}>
                      {hasStoredStanding
                        ? `No stored list of this deck finished in the top ${CONVERSION_TOP} at this event.`
                        : 'Standings were not published.'}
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
            `${skippedSmall.toLocaleString()} paired ${skippedSmall === 1 ? 'event' : 'events'} had fewer than ${EVENT_FLAG_MIN_N} stored matches for this deck.`}
        </p>
      )}
    </Panel>
  )
}
