import type { Archetype, HighImpactExportRow } from '../types'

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
  packageCards: string[] | null
}

export function highImpactRows(
  exported: HighImpactExportRow[] | undefined,
  archetypes: Archetype[],
): HighImpactRow[] {
  if (!exported) return []
  const names = Object.fromEntries(archetypes.map((a) => [a.id, a.name]))
  const allowed = new Set(archetypes.map((a) => a.id))
  return exported
    .filter((row) => allowed.has(row.archetype_id) && row.gap !== null && row.without_rate !== null && row.with_rate !== null)
    .map((row) => ({
      card: row.card,
      board: row.board,
      archetypeId: row.archetype_id,
      archetypeName: names[row.archetype_id] ?? row.archetype_id,
      withoutRate: row.without_rate as number,
      withoutN: row.without_n,
      withoutDecks: row.without_decks,
      withRate: row.with_rate as number,
      withN: row.with_n,
      withDecks: row.with_decks,
      gap: row.gap as number,
      packageCards: row.package,
    }))
    .sort((a, b) => b.gap - a.gap || a.card.localeCompare(b.card) || a.archetypeName.localeCompare(b.archetypeName))
}
