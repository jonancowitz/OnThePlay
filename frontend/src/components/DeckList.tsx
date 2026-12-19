import { useState } from 'react'
import { TYPE_GROUPS, groupFor, useCardTypes, type TypeGroup } from '../cardTypes'
import type { CardEntry } from '../types'

interface Hover {
  x: number
  y: number
  card: CardEntry
}

type Group = { label: string; cards: CardEntry[] }

function Row({ c, onHover }: { c: CardEntry; onHover: (h: Hover | null) => void }) {
  return (
    <li
      data-testid="deck-card"
      className="flex cursor-default gap-2 rounded px-1 py-0.5 hover:bg-panel-2"
      onMouseEnter={(e) => onHover({ x: e.clientX, y: e.clientY, card: c })}
      onMouseMove={(e) => onHover({ x: e.clientX, y: e.clientY, card: c })}
      onMouseLeave={() => onHover(null)}
    >
      <span className="w-4 text-right tabular-nums text-dim">{c.quantity}</span>
      <span>{c.name}</span>
    </li>
  )
}

const qty = (cards: CardEntry[]) => cards.reduce((s, c) => s + c.quantity, 0)

function Section({
  title,
  cards,
  groups,
  note,
  onHover,
}: {
  title: string
  cards: CardEntry[]
  groups?: Group[]
  note?: string
  onHover: (h: Hover | null) => void
}) {
  return (
    <div>
      <h3 className="mb-1 border-b border-line pb-1 text-xs font-semibold uppercase tracking-wider text-dim">
        {title} ({qty(cards)})
        {note && <span className="ml-2 font-normal normal-case tracking-normal text-dim/80">{note}</span>}
      </h3>
      {groups ? (
        <div className="text-sm md:columns-2 md:gap-8" data-testid="main-groups">
          {groups.map((g) => (
            <section key={g.label} className="mb-3 break-inside-avoid" data-testid="type-group" data-group={g.label}>
              <h4 className="mb-0.5 text-[11px] font-semibold uppercase tracking-wider text-accent/90">
                {g.label} <span className="text-dim">({qty(g.cards)})</span>
              </h4>
              <ul>
                {g.cards.map((c) => (
                  <Row key={c.name} c={c} onHover={onHover} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <ul className="text-sm">
          {cards.map((c) => (
            <Row key={c.name} c={c} onHover={onHover} />
          ))}
        </ul>
      )}
    </div>
  )
}

function groupMain(cards: CardEntry[], typeOf: (c: CardEntry) => string | undefined): Group[] {
  const buckets = new Map<TypeGroup, CardEntry[]>()
  for (const c of cards) {
    const g = groupFor(typeOf(c))
    buckets.set(g, [...(buckets.get(g) ?? []), c])
  }
  return TYPE_GROUPS.filter((g) => buckets.has(g)).map((g) => ({
    label: g,
    cards: buckets.get(g)!.sort((x, y) => y.quantity - x.quantity || x.name.localeCompare(y.name)),
  }))
}

export default function DeckList({ main, side }: { main: CardEntry[]; side: CardEntry[] }) {
  const [hover, setHover] = useState<Hover | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const flip = hover ? hover.x > window.innerWidth - 300 : false
  const { typeOf, state } = useCardTypes(main)
  const groups = state === 'ready' ? groupMain(main, typeOf) : undefined
  const note = state === 'loading' ? 'grouping by type…' : state === 'unavailable' ? 'card types unavailable' : undefined

  return (
    <div className="relative grid gap-6 lg:grid-cols-[2fr_1fr]">
      <Section title="Mainboard" cards={main} groups={groups} note={note} onHover={setHover} />
      <Section title="Sideboard" cards={side} onHover={setHover} />
      {hover && hover.card.image_uri && (
        <div
          data-testid="card-preview"
          className="pointer-events-none fixed z-50 w-[244px] overflow-hidden rounded-[14px] border border-line bg-bg shadow-2xl"
          style={{
            left: flip ? hover.x - 244 - 16 : hover.x + 16,
            top: Math.max(8, Math.min(hover.y - 40, window.innerHeight - 350)),
          }}
        >
          {failed === hover.card.name ? (
            <div className="p-4 text-xs text-dim">Preview unavailable for {hover.card.name}.</div>
          ) : (
            <img
              src={hover.card.image_uri}
              alt={hover.card.name}
              className="block h-auto w-full"
              referrerPolicy="no-referrer"
              onError={() => setFailed(hover.card.name)}
            />
          )}
        </div>
      )}
    </div>
  )
}
