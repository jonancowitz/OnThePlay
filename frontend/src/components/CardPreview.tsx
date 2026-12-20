import { useState } from 'react'

export interface PreviewCard {
  name: string
  image_uri?: string
}

export interface CardHover {
  x: number
  y: number
  cards: PreviewCard[]
}

const CARD_W = 244
const GAP = 8

function previewWidth(count: number) {
  if (count <= 1) return CARD_W
  const max = Math.max(160, window.innerWidth - 24)
  const sideBySide = count * CARD_W + (count - 1) * GAP
  if (sideBySide <= max) return sideBySide
  return Math.min(CARD_W, max)
}

export default function CardPreview({ hover }: { hover: CardHover | null }) {
  const [failed, setFailed] = useState<string[]>([])
  if (!hover) return null
  const cards = hover.cards.filter((c) => c.image_uri)
  if (cards.length === 0) return null

  const width = previewWidth(cards.length)
  const stacked = cards.length > 1 && width < cards.length * CARD_W + (cards.length - 1) * GAP
  const cardW = stacked ? width : CARD_W
  const height = stacked ? cards.length * Math.round(cardW * 1.4) + (cards.length - 1) * GAP : Math.round(cardW * 1.4)
  const flip = hover.x > window.innerWidth - width - 56
  const unclampedLeft = flip ? hover.x - width - 16 : hover.x + 16
  const left = Math.max(8, Math.min(unclampedLeft, window.innerWidth - width - 8))

  return (
    <div
      data-testid="card-preview"
      className={`pointer-events-none fixed z-50 overflow-hidden ${stacked ? 'flex flex-col' : 'flex'}`}
      style={{
        left,
        top: Math.max(8, Math.min(hover.y - 40, window.innerHeight - height - 8)),
        width,
        gap: cards.length > 1 ? GAP : 0,
      }}
    >
      {cards.map((card) => (
        <div
          key={card.name}
          className="overflow-hidden rounded-[14px] border border-line bg-bg shadow-2xl"
          style={{ width: cardW }}
        >
          {failed.includes(card.name) ? (
            <div className="p-4 text-xs text-dim">Preview unavailable for {card.name}.</div>
          ) : (
            <img
              src={card.image_uri}
              alt={card.name}
              className="block h-auto w-full"
              referrerPolicy="no-referrer"
              onError={() => setFailed((prev) => (prev.includes(card.name) ? prev : [...prev, card.name]))}
            />
          )}
        </div>
      ))}
    </div>
  )
}
