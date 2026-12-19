export type PresetId = 'last_7d' | 'last_14d' | 'last_30d' | 'last_60d'

export interface Record3 {
  wins: number
  losses: number
  draws: number
  n: number
  win_rate: number | null
  ci_low: number | null
  ci_high: number | null
}

export interface CopyStat {
  n: number
  decks?: number
  win_rate: number | null
  ci_low: number | null
  ci_high: number | null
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
  type_line?: string
}

export interface RepresentativeEvent {
  name?: string
  date?: string
  source?: string
  uri?: string | null
}

export interface RepresentativeList {
  mainboard: CardEntry[]
  sideboard: CardEntry[]
  decklist_id?: number
  player?: string | null
  event?: RepresentativeEvent | null
  mainboard_count?: number
  sideboard_count?: number
}

export interface Archetype extends Record3 {
  id: string
  name: string
  rule_name?: string
  color_identity: string
  meta_share: number
  deck_count?: number
  ev: number | null
  bad_matchups_45: number
  bad_matchups_40: number
  matchup_stdev: number | null
  mirror_matches?: number
  matchups: Record<string, Record3>
  flex_slots: FlexSlot[]
  representative_list: RepresentativeList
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
  min_players_blocks?: Partial<Record<string, DatasetBlock | null>>
}

export interface View {
  preset: PresetId
  size: EventSize
  block: DatasetBlock
  archetypes: Archetype[]
}

export type TimeWindow = 'last_7d' | 'last_14d' | 'last_30d' | 'last_60d'
export const MIN_PLAYER_STEPS = [16, 32, 64, 128, 256] as const
export type MinPlayers = (typeof MIN_PLAYER_STEPS)[number]
export type EventSize = 'all' | `${MinPlayers}plus`
export type Source = 'all' | 'mtgo' | 'paper'

export interface Filters {
  window: TimeWindow
  size: EventSize
  source: Source
}
