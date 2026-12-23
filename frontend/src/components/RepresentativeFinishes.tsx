import DeckList from './DeckList'
import type { RepresentativeList } from '../types'

function Provenance({ list }: { list: RepresentativeList }) {
  const ev = list.event
  const when = [ev?.date, ev?.source].filter(Boolean).join(' · ')
  const place = list.standing === null || list.standing === undefined ? null : `#${list.standing}`
  return (
    <span data-testid="list-provenance">
      {place ? <span className="text-ink">{place} </span> : null}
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
          {when ? ` (${when})` : ''}.
        </>
      ) : null}
    </span>
  )
}

function unpublished(list: RepresentativeList): boolean {
  if (list.list_unavailable) return false
  if (list.published === false) return true
  return list.mainboard.length === 0 && list.sideboard.length === 0
}

export default function RepresentativeFinishes({ lists }: { lists: RepresentativeList[] }) {
  return (
    <div className="flex flex-col gap-6" data-testid="representative-finishes">
      {lists.map((list, index) => (
        <article
          key={list.decklist_id ?? `${list.player}-${index}`}
          className="rounded-2xl border border-line bg-panel-2/30 p-3"
          data-testid="representative-finish"
          data-standing={list.standing ?? ''}
          data-published={list.list_unavailable ? 'unavailable' : unpublished(list) ? 'false' : 'true'}
        >
          <p className="mb-3 text-xs text-dim">
            <Provenance list={list} />
          </p>
          {list.list_unavailable ? (
            <p role="alert" className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim" data-testid="unavailable-list">
              Could not load the stored list for this finish.
            </p>
          ) : unpublished(list) ? (
            <p role="status" className="rounded-2xl border border-dashed border-line bg-panel/60 p-4 text-sm text-dim" data-testid="unpublished-list">
              No published list for this finish.
            </p>
          ) : (
            <DeckList main={list.mainboard} side={list.sideboard} />
          )}
        </article>
      ))}
    </div>
  )
}
