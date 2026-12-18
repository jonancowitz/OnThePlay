export type PresetId = 'last_7d' | 'last_14d' | 'last_30d' | 'last_60d'

export interface Record3 {
  wins: number
  losses: number
  draws: number
  n: number
  win_rate: number
  ci_low: number
  ci_high: number
}

export interface CopyStat {
  n: number
  win_rate: number
  ci_low: number
  ci_high: number
}

export interface FlexSlot {
  card: string
  board: 'main' | 'side'
  copies: Record<string, CopyStat>
}

export interface CardEntry {
  name: string
  quantity: number
  image_uri?: string
}

export interface Archetype extends Record3 {
  id: string
  name: string
  color_identity: string
  meta_share: number
  ev: number
  bad_matchups_45: number
  bad_matchups_40: number
  matchup_stdev: number
  matchups: Record<string, Record3>
  flex_slots: FlexSlot[]
  representative_list: { mainboard: CardEntry[]; sideboard: CardEntry[] }
}

export interface DatasetBlock {
  window?: { since?: string; until?: string; min_players?: number | null }
  tournaments?: number
  total_decks?: number
  unclassified_share?: number
  archetypes?: Archetype[]
}

export interface PresetData extends DatasetBlock {
  format: string
  preset: PresetId
  generated_at: string
  large_events?: DatasetBlock | null
}

export interface View {
  preset: PresetId
  size: EventSize
  block: DatasetBlock
  archetypes: Archetype[]
}

export type TimeWindow = 'last_7d' | 'last_14d' | 'last_30d' | 'last_60d'
export type EventSize = 'all' | '64plus'
export type Source = 'all' | 'mtgo' | 'paper'

export interface Filters {
  window: TimeWindow
  size: EventSize
  source: Source
}
