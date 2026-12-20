import { hasRate } from '../lib'
import type { Archetype } from '../types'

export const IMPACT_MIN_GAMES = 40
export const IMPACT_MIN_DECKS = 20
export const IMPACT_MIN_GAP = 0.05

export interface HighImpactRow {
  card: string
  board: 'main' | 'side'
  archetypeId: string
  archetypeName: string
  withoutRate: number
  withoutN: number
  withoutDecks: number
  withRate: number
  withN: number
  withDecks: number
  gap: number
}

function withCopies(copies: Archetype['flex_slots'][number]['copies']) {
  let n = 0
  let decks = 0
  let weighted = 0
  let ratedN = 0
  for (const [key, cell] of Object.entries(copies)) {
    if (key === '0') continue
    n += cell.n
    decks += cell.decks ?? 0
    if (hasRate(cell)) {
      weighted += cell.win_rate * cell.n
      ratedN += cell.n
    }
  }
  return { n, decks, win_rate: ratedN ? weighted / ratedN : null }
}

export function highImpactRows(archetypes: Archetype[]): HighImpactRow[] {
  const rows: HighImpactRow[] = []
  for (const archetype of archetypes) {
    for (const slot of archetype.flex_slots) {
      const zero = slot.copies['0']
      const played = withCopies(slot.copies)
      if (!zero || !hasRate(zero) || played.win_rate === null) continue
      if (zero.n < IMPACT_MIN_GAMES || played.n < IMPACT_MIN_GAMES) continue
      if ((zero.decks ?? 0) < IMPACT_MIN_DECKS || played.decks < IMPACT_MIN_DECKS) continue
      const gap = played.win_rate - zero.win_rate
      if (gap < IMPACT_MIN_GAP) continue
      rows.push({
        card: slot.card,
        board: slot.board,
        archetypeId: archetype.id,
        archetypeName: archetype.name,
        withoutRate: zero.win_rate,
        withoutN: zero.n,
        withoutDecks: zero.decks ?? 0,
        withRate: played.win_rate,
        withN: played.n,
        withDecks: played.decks,
        gap,
      })
    }
  }
  return rows.sort((a, b) => b.gap - a.gap || a.card.localeCompare(b.card) || a.archetypeName.localeCompare(b.archetypeName))
}
