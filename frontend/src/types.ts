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

export type ColorGroup = 'W' | 'U' | 'B' | 'R' | 'G' | 'M' | 'C'

export interface SideboardAgainstRow extends Record3 {
  card: string
  colors: string
  color_group: ColorGroup
  lift: number | null
  without_wins: number
  without_losses: number
  without_draws: number
  without_n: number
  without_win_rate: number | null
  without_ci_low: number | null
  without_ci_high: number | null
}

export interface CardEntry {
  name: string
  quantity: number
  image_uri?: string
  type_line?: string
}

export interface RepresentativeEvent {
  id?: number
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
  standing?: number | null
  player_count?: number | null
  published?: boolean
  list_unavailable?: boolean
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
  meta_share_prior?: number | null
  meta_share_delta?: number | null
  deck_count?: number
  conversion_top8?: number
  conversion_n?: number
  conversion_rate?: number | null
  price_usd?: number | null
  price_tix?: number | null
  ev: number | null
  bad_matchups_45: number
  bad_matchups_40: number
  matchup_stdev: number | null
  mirror_matches?: number
  matchups: Record<string, Record3>
  flex_slots: FlexSlot[]
  sideboard_against?: SideboardAgainstRow[]
  sideboard_against_hidden?: number
  representative_list: RepresentativeList
  representative_lists?: RepresentativeList[]
}

export interface CardCensusArchetype {
  id: string
  decks: number
  play_rate: number | null
}

export interface CardCensusRow {
  card: string
  decks: number
  play_rate: number | null
  prior_decks: number | null
  prior_play_rate: number | null
  avg_copies: number | null
  main_decks: number
  side_decks: number
  archetypes: CardCensusArchetype[]
}

export interface CardCensus {
  lists: number
  prior_lists: number | null
  cards: CardCensusRow[]
}

export interface HighImpactExportRow {
  card: string
  board: 'main' | 'side'
  archetype_id: string
  without_rate: number | null
  without_n: number
  without_decks: number
  with_rate: number | null
  with_n: number
  with_decks: number
  gap: number | null
  package: string[] | null
}

export interface LeagueShareRow {
  id: string
  name: string
  five_oh: number
  challenge: number
  five_oh_share: number | null
  challenge_share: number | null
}

export interface LeagueShare {
  five_oh_lists: number
  challenge_lists: number
  unclassified_five_oh: number
  unclassified_challenge: number
  rows: LeagueShareRow[]
  no_challenge: LeagueShareRow[]
}

export interface DatasetBlock {
  window?: { since?: string; until?: string; min_players?: number | null; source?: string }
  prior_window?: { since?: string; until?: string } | null
  tournaments?: number
  total_decks?: number
  unclassified_share?: number
  archetypes?: Archetype[]
  card_census?: CardCensus
  high_impact?: HighImpactExportRow[]
  league_share?: LeagueShare | null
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
  source: Source
  file: string
  block: DatasetBlock
  archetypes: Archetype[]
}

export interface EventIndexRow {
  id: number
  name: string
  source: string
  date: string
  player_count: number
  has_pairings: boolean
  deck_count: number
  uri?: string | null
}

export interface EventsIndex {
  format: string
  generated_at: string
  window: { since: string; until: string; days: number }
  events: EventIndexRow[]
}

export interface EventPlayer {
  decklist_id: number
  player: string
  standing: number | null
  wins: number | null
  losses: number | null
  draws: number | null
  record: string | null
  archetype_id: string | null
  archetype: string
  mainboard: CardEntry[]
  sideboard: CardEntry[]
  mainboard_count: number
  sideboard_count: number
}

export interface Appearance {
  decklist_id: number
  player: string | null
  standing: number | null
  wins: number | null
  losses: number | null
  draws: number | null
  record: string | null
  event_id: number
  event_name: string | null
  date: string | null
  source: string | null
  player_count: number | null
  has_pairings: boolean
  uri?: string | null
}

export interface AppearancesIndex {
  format: string
  generated_at: string
  window: { since: string; until: string; days: number }
  classified_appearances: number
  missing_standing: number
  missing_record: number
  missing_player_count: number
  by_archetype: Record<string, Appearance[]>
}

export type PlacementFilter = 'all' | 'win' | 'top4' | 'top8' | 'top16' | 'top32' | 'unpublished'

export interface EventPairing {
  round: number
  player_a: string | null
  player_b: string | null
  winner: string | null
  is_draw: boolean
}

export interface EventDetailData {
  id: number
  name: string
  source: string
  date: string
  player_count: number
  has_pairings: boolean
  uri?: string | null
  pairing_note: string | null
  match_count: number
  pairings?: EventPairing[]
  players: EventPlayer[]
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
