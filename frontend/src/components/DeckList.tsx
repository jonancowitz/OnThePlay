import { useState } from 'react'
import type { CardEntry } from '../types'

interface Hover {
  x: number
  y: number
  card: CardEntry
}

function Section({ title, cards, onHover }: { title: string; cards: CardEntry[]; onHover: (h: Hover | null) => void }) {
  const total = cards.reduce((s, c) => s + c.quantity, 0)
  return (
    <div>
      <h3 className="mb-1 border-b border-line pb-1 text-xs font-semibold uppercase tracking-wider text-dim">
        {title} ({total})
      </h3>
      <ul className="text-sm">
        {cards.map((c) => (
          <li
            key={c.name}
            data-testid="deck-card"
            className="flex cursor-default gap-2 rounded px-1 py-0.5 hover:bg-panel-2"
            onMouseEnter={(e) => onHover({ x: e.clientX, y: e.clientY, card: c })}
            onMouseMove={(e) => onHover({ x: e.clientX, y: e.clientY, card: c })}
            onMouseLeave={() => onHover(null)}
          >
            <span className="w-4 text-right tabular-nums text-dim">{c.quantity}</span>
            <span>{c.name}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function DeckList({ main, side }: { main: CardEntry[]; side: CardEntry[] }) {
  const [hover, setHover] = useState<Hover | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const flip = hover ? hover.x > window.innerWidth - 300 : false

  return (
    <div className="relative grid gap-6 sm:grid-cols-[3fr_2fr]">
      <Section title="Mainboard" cards={main} onHover={setHover} />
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
