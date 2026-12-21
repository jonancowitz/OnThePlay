import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import DeckList from '../components/DeckList'
import MatchupMatrix from '../components/MatchupMatrix'
import PageAppendix from '../components/PageAppendix'
import Panel from '../components/Panel'
import TournamentTree from '../components/TournamentTree'
import { useDisplayNames } from '../displayNames'
import PlayerSearch, { matchesPlayer } from '../features/player-search'
import { uniqueDisplayNames } from '../features/unique-display-names'
import { checkEliminationTree } from '../features/elim-tree'
import { sourceLabel } from '../lib'
import type { CardEntry, EventDetailData, EventPlayer } from '../types'

function withImages(cards: CardEntry[], images: Record<string, string>): CardEntry[] {
  return cards.map((c) => ({ ...c, image_uri: c.image_uri || images[c.name] || images[c.name.split(' // ')[0]] || '' }))
}

function PlayerList({ player, images, open, onToggle }: { player: EventPlayer; images: Record<string, string>; open: boolean; onToggle: () => void }) {
  const place = player.standing !== null ? `#${player.standing}` : null
  return (
    <article className="rounded-2xl border border-line bg-panel-2/40" data-testid="event-player">
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full px-4 py-3 text-left">
        {place && <span className="mb-0.5 block text-[11px] tabular-nums text-dim">{place}</span>}
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-lg font-semibold tracking-tight" data-testid="event-player-deck">
              {player.archetype}
            </span>
            {player.record ? (
              <span className="mt-0.5 block text-base font-semibold tabular-nums" data-testid="event-player-record">
                {player.record}
              </span>
            ) : (
              <span className="mt-0.5 block text-sm text-dim">No record</span>
            )}
          </span>
          <span className="shrink-0 pt-1 text-right text-sm text-dim" data-testid="event-player-pilot">
            {player.player}
          </span>
        </span>
      </button>
      {open && (
        <div className="border-t border-line px-4 py-3">
          <DeckList main={withImages(player.mainboard, images)} side={withImages(player.sideboard, images)} />
        </div>
      )}
    </article>
  )
}

export default function EventDetail() {
  const { id } = useParams()
  const { search } = useLocation()
  const { labels } = useDisplayNames()
  const [event, setEvent] = useState<EventDetailData | null>(null)
  const [images, setImages] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [expandAll, setExpandAll] = useState(false)
  const [playerQuery, setPlayerQuery] = useState('')

  useEffect(() => {
    setExpandAll(false)
    setOpenId(null)
    setEvent(null)
    setError(null)
    const ctrl = new AbortController()
    Promise.all([
      fetch(`${import.meta.env.BASE_URL}data/events/${id}.json`, { signal: ctrl.signal }).then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const text = await r.text()
        try {
          return JSON.parse(text) as EventDetailData
        } catch {
          throw new Error('This event is not in the published data')
        }
      }),
      fetch(`${import.meta.env.BASE_URL}data/card_images.json`, { signal: ctrl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : {}))
        .catch(() => ({})),
    ])
      .then(([doc, imgs]) => {
        setEvent(doc)
        setImages(imgs)
        setOpenId(doc.players[0]?.decklist_id ?? null)
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e))
      })
    return () => ctrl.abort()
  }, [id])

  const archetypes = useMemo(() => {
    return uniqueDisplayNames(
      (event?.archetypes ?? []).map((a) => {
        const named = labels[a.id]
        return named && named.label !== a.name ? { ...a, name: named.label, rule_name: a.name } : a
      }),
    )
  }, [event, labels])

  const namedPlayers = useMemo(() => {
    return (event?.players ?? []).map((p) => ({
      ...p,
      archetype: (p.archetype_id && labels[p.archetype_id]?.label) || p.archetype,
    }))
  }, [event, labels])

  const visiblePlayers = useMemo(() => {
    return namedPlayers.filter((p) => matchesPlayer(p, playerQuery))
  }, [namedPlayers, playerQuery])

  const treeCheck = useMemo(
    () => checkEliminationTree(event?.pairings, event?.match_count ?? 0),
    [event],
  )

  if (error) {
    return (
      <div role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-10 text-center">
        <h2 className="text-base font-semibold">Could not load this event</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-dim">{error}.</p>
        <Link
          to={{ pathname: '/events', search }}
          className="mt-4 inline-block rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs font-medium text-ink hover:border-accent"
        >
          Back to tournaments
        </Link>
      </div>
    )
  }
  if (!event) return <div className="p-8 text-center text-dim">Loading event…</div>

  const tree = treeCheck.tree
  const sections = [
    { id: 'section-event', label: 'Event' },
    { id: 'section-player-75s', label: 'Player 75s' },
    ...(tree ? [{ id: 'section-bracket', label: 'Bracket' }] : []),
    { id: 'section-event-matrix', label: event.has_pairings ? 'Event matchup matrix' : 'Pairings' },
  ]

  return (
    <PageAppendix sections={sections}>
    <div className="flex flex-col gap-3">
      <div id="section-event" className="appendix-target">
        <Link to={{ pathname: '/events', search }} className="text-xs text-dim hover:text-ink">
          ← Tournaments
        </Link>
        <h2 className="mt-1 font-mono text-2xl font-semibold tracking-tight" data-testid="event-title">
          {event.name}
        </h2>
        <p className="mt-1 text-sm text-dim" data-testid="event-meta">
          {event.date} · {sourceLabel(event.source)} · {event.player_count} players · {event.players.length} lists
          {event.uri ? (
            <>
              {' · '}
              <a href={event.uri} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap text-accent hover:underline">
                Source page
              </a>
            </>
          ) : null}
        </p>
      </div>

      <Panel
        id="section-player-75s"
        title="Player 75s"
        subtitle="Each list is the deck that player registered. Standing and record are shown when the event published them."
        actions={
          <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
            <PlayerSearch query={playerQuery} onChange={setPlayerQuery} />
            <button
              type="button"
              className="rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs font-medium text-ink hover:border-accent"
              onClick={() => {
                if (expandAll) {
                  setExpandAll(false)
                  setOpenId(null)
                } else {
                  setExpandAll(true)
                }
              }}
            >
              {expandAll ? 'Collapse lists' : 'Show every 75'}
            </button>
          </div>
        }
      >
        <p className="mb-2 text-xs text-dim" data-testid="player-count">
          {visiblePlayers.length.toLocaleString()} of {namedPlayers.length.toLocaleString()}{' '}
          {namedPlayers.length === 1 ? 'list' : 'lists'}
        </p>
        <div className="flex flex-col gap-2" data-testid="event-players">
          {visiblePlayers.length === 0 && (
            <div role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-6 text-center">
              <h3 className="text-base font-semibold">No players match this search</h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-dim">Try a player name or a deck name from this event.</p>
              <button
                type="button"
                onClick={() => setPlayerQuery('')}
                className="mt-4 rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs font-medium text-ink hover:border-accent"
              >
                Clear search
              </button>
            </div>
          )}
          {visiblePlayers.map((p) => (
            <PlayerList
              key={p.decklist_id}
              player={p}
              images={images}
              open={expandAll || openId === p.decklist_id}
              onToggle={() => setOpenId((cur) => (cur === p.decklist_id ? null : p.decklist_id))}
            />
          ))}
        </div>
      </Panel>

      {tree ? (
        <Panel
          id="section-bracket"
          title="Bracket"
          subtitle="Single-elimination rounds rebuilt only from stored pairings. Missing matches are left blank rather than filled in."
        >
          <TournamentTree tree={tree} players={namedPlayers} />
        </Panel>
      ) : event.has_pairings ? (
        <div
          id="section-bracket-missing"
          data-testid="no-bracket"
          className="appendix-target rounded-2xl border border-dashed border-line bg-panel/60 p-4"
        >
          <h2 className="text-base font-semibold">Bracket</h2>
          <p className="mt-1 text-sm text-dim">{treeCheck.reason}</p>
        </div>
      ) : null}

      {event.has_pairings ? (
        <Panel
          id="section-event-matrix"
          title="Event matchup matrix"
          subtitle="Win rates from this event's published pairings only. Mirrors are marked and excluded from the other cells. Cells with fewer than 3 games are hatched."
          exportName={`onetheplay-event-${event.id}-matrix`}
        >
          {archetypes.length > 0 ? (
            <MatchupMatrix archetypes={archetypes} minN={1} />
          ) : (
            <p className="text-sm text-dim">No classified decks in this event.</p>
          )}
        </Panel>
      ) : (
        <div id="section-event-matrix" data-testid="no-pairings" className="appendix-target rounded-2xl border border-dashed border-line bg-panel/60 p-4">
          <h2 className="text-base font-semibold">Pairings</h2>
          <p className="mt-1 text-sm text-dim">
            {event.pairing_note ?? 'This event published decklists without round pairings, so no matchup matrix is shown.'}
          </p>
        </div>
      )}
    </div>
    </PageAppendix>
  )
}
