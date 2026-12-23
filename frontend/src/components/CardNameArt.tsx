import type { ReactNode } from 'react'
import { artCropFor, artName } from '../cardImages'

export default function CardNameArt({
  card,
  images,
  children,
  tone = 'panel',
}: {
  card: string
  images: Record<string, string>
  children: ReactNode
  tone?: 'panel' | 'panel2'
}) {
  const src = artCropFor(artName(card), images)
  if (!src) return <>{children}</>

  return (
    <span className={`card-name-art card-name-art--${tone}`}>
      <span
        className="card-name-art__art"
        style={{ backgroundImage: `url("${src}")` }}
        aria-hidden="true"
      />
      <span className="card-name-art__fade" aria-hidden="true" />
      <span className="card-name-art__label">{children}</span>
    </span>
  )
}
