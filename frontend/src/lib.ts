import { toPng } from 'html-to-image'
import type { Archetype, DatasetBlock, EventSize, Filters, MinPlayers, PresetData, PresetId, Record3, Source } from './types'

export const MIN_N = 15

export function hoverPreviewEnabled() {
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches
}
export const BUY_URL = 'https://example.com/buy-this-75'

export const NA = '–'

export const pct = (x: number | null | undefined, digits = 1) =>
  x === null || x === undefined ? NA : `${(x * 100).toFixed(digits)}%`

type Rated = { win_rate: number | null; ci_low: number | null; ci_high: number | null }

export const hasRate = <T extends Rated>(r: T): r is T & { win_rate: number; ci_low: number; ci_high: number } =>
  r.win_rate !== null && r.ci_low !== null && r.ci_high !== null

export const winRateWithCi = (r: Rated) => (hasRate(r) ? `${pct(r.win_rate)} ± ${pct((r.ci_high - r.ci_low) / 2)}` : NA)

export function wilsonInterval(successes: number, n: number, z = 1.96): { low: number; high: number } | null {
  if (n <= 0) return null
  const p = successes / n
  const z2 = z * z
  const denom = 1 + z2 / n
  const center = (p + z2 / (2 * n)) / denom
  const margin = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom
  return { low: Math.max(0, center - margin), high: Math.min(1, center + margin) }
}

export const EVENT_FLAG_MIN_N = MIN_N
export const BEST_WORST_COUNT = 5

export type MatchupGroup = 'best' | 'worst'

export interface RankedMatchup {
  id: string
  win_rate: number
  n: number
}

export interface EventGroupFlag {
  group: MatchupGroup
  observed: number
  expected: number
  games: number
  fieldGames: number
  opponentIds: string[]
}

export function rankedMatchups(archetype: Archetype, minN = MIN_N): RankedMatchup[] {
  return Object.entries(archetype.matchups).flatMap(([oid, m]) => {
    if (oid === archetype.id || m.n < minN || !hasRate(m)) return []
    return [{ id: oid, win_rate: m.win_rate, n: m.n }]
  })
}

export function bestAndWorstMatchupIds(archetype: Archetype, count = BEST_WORST_COUNT): { best: string[]; worst: string[] } {
  const rows = rankedMatchups(archetype)
  return {
    best: [...rows].sort((x, y) => y.win_rate - x.win_rate).slice(0, count).map((r) => r.id),
    worst: [...rows].sort((x, y) => x.win_rate - y.win_rate).slice(0, count).map((r) => r.id),
  }
}

function storedGroupGames(matchups: Record<string, Record3>, opponentIds: string[]): number {
  return opponentIds.reduce((sum, oid) => sum + (matchups[oid]?.n ?? 0), 0)
}

function eventFieldShare(
  eventArchetypes: { id: string; deck_count?: number }[],
  opponentIds: string[],
): number | null {
  const total = eventArchetypes.reduce((sum, a) => sum + (a.deck_count ?? 0), 0)
  if (total <= 0) return null
  const group = opponentIds.reduce((sum, oid) => {
    const found = eventArchetypes.find((a) => a.id === oid)
    return sum + (found?.deck_count ?? 0)
  }, 0)
  return group / total
}

export function eventGroupFlag(
  group: MatchupGroup,
  opponentIds: string[],
  eventMatchups: Record<string, Record3>,
  eventArchetypes: { id: string; deck_count?: number }[],
  deckId: string,
  minN = EVENT_FLAG_MIN_N,
): EventGroupFlag | null {
  if (opponentIds.length === 0) return null
  const fieldGames = Object.entries(eventMatchups).reduce((sum, [oid, m]) => (oid === deckId ? sum : sum + m.n), 0)
  if (fieldGames < minN) return null
  const expected = eventFieldShare(eventArchetypes, opponentIds)
  if (expected === null) return null
  const games = storedGroupGames(eventMatchups, opponentIds)
  const interval = wilsonInterval(games, fieldGames)
  if (!interval) return null
  if (interval.low <= expected) return null
  return {
    group,
    observed: games / fieldGames,
    expected,
    games,
    fieldGames,
    opponentIds,
  }
}

export function eventGroupFlagLabel(flag: EventGroupFlag): string {
  const group = flag.group === 'best' ? 'Best matchups' : 'Worst matchups'
  return `${group} over-represented: ${pct(flag.observed)} of this deck's stored games vs ${pct(flag.expected)} of the event field`
}

export const BEST_MATCHUP_RESULT_FLAG_HOVER =
  'This deck performed well at an event where its best matchups were over-represented.'
export const WORST_MATCHUP_RESULT_FLAG_HOVER =
  'This deck performed well at an event where its worst matchups were over-represented.'

export function resultFlagHover(group: MatchupGroup): string {
  return group === 'best' ? BEST_MATCHUP_RESULT_FLAG_HOVER : WORST_MATCHUP_RESULT_FLAG_HOVER
}

export const CONVERSION_TOP = 8

export function finishedAboveExpectedConversion(standing: number | null): boolean {
  return standing !== null && standing <= CONVERSION_TOP
}

export const record = (r: Record3) => `${r.wins}-${r.losses}-${r.draws}`

export function minPlayersOf(size: EventSize): MinPlayers | null {
  return size === 'all' ? null : (Number(size.replace('plus', '')) as MinPlayers)
}

export function blockFor(data: PresetData, size: EventSize): DatasetBlock {
  const min = minPlayersOf(size)
  if (min === null) return data
  return data.min_players_blocks?.[String(min)] ?? (min === 64 ? data.large_events : null) ?? {}
}

export function presetFor(f: Filters): PresetId {
  return f.window
}

export function dataFileFor(f: Filters): string {
  return f.source === 'all' ? f.window : `${f.window}_${f.source}`
}

export function paperOrMtgo(source: string): Source {
  return source === 'MTGO' ? 'mtgo' : 'paper'
}

export function sourceLabel(source: string): string {
  if (source === 'MELEE') return 'Melee'
  if (source === 'TOPDECK') return 'TopDeck'
  if (source === 'CARDSREALM') return 'CardsRealm'
  return source
}

export function sourceMatch(eventSource: string | null | undefined, filter: Source): boolean {
  if (filter === 'all') return true
  if (!eventSource) return false
  if (filter === 'mtgo') return eventSource === 'MTGO'
  return eventSource === 'MELEE' || eventSource === 'TOPDECK' || eventSource === 'CARDSREALM'
}

export function trendLabel(delta: number | null | undefined): string {
  if (delta === null || delta === undefined) return NA
  const pts = delta * 100
  const sign = pts > 0 ? '+' : ''
  return `${sign}${pts.toFixed(1)} pts`
}

export function money(value: number | null | undefined, currency: 'usd' | 'tix'): string {
  if (value === null || value === undefined) return NA
  return currency === 'usd' ? `$${value.toFixed(0)}` : `${value.toFixed(1)} tix`
}

export function tierFor(ev: number | null): 1 | 2 | 3 | 4 {
  if (ev === null) return 4
  if (ev >= 0.52) return 1
  if (ev >= 0.5) return 2
  if (ev >= 0.47) return 3
  return 4
}

export function cellColor(winRate: number | null): string {
  if (winRate === null) return 'rgb(42 49 68)'
  const t = Math.max(-1, Math.min(1, (winRate - 0.5) / 0.2))
  const neutral = [58, 66, 86]
  const target = t < 0 ? [214, 69, 85] : [47, 176, 124]
  const k = Math.abs(t)
  const c = neutral.map((v, i) => Math.round(v + (target[i] - v) * k))
  return `rgb(${c[0]} ${c[1]} ${c[2]})`
}

/** Full-strength flex-slot color at a 12-point gap from the deck win rate. */
export const FLEX_GAP_FULL = 0.12

export function flexImpactColor(
  cellWinRate: number | null | undefined,
  deckWinRate: number | null | undefined,
): string | undefined {
  if (cellWinRate === null || cellWinRate === undefined) return undefined
  if (deckWinRate === null || deckWinRate === undefined) return undefined
  const delta = cellWinRate - deckWinRate
  if (delta === 0) return undefined
  const t = Math.max(-1, Math.min(1, delta / FLEX_GAP_FULL))
  const k = Math.abs(t)
  // Any nonzero gap gets a faint tint; a larger gap is stronger.
  const alpha = 0.16 + 0.56 * k
  return t < 0 ? `rgb(239 91 107 / ${alpha.toFixed(3)})` : `rgb(52 195 143 / ${alpha.toFixed(3)})`
}

export async function exportPng(node: HTMLElement, filename: string) {
  const scrollers = [...node.querySelectorAll<HTMLElement>('*')].filter((el) => el.scrollWidth > el.clientWidth + 1)
  const previous = scrollers.map((el) => ({ el, overflow: el.style.overflow, width: el.style.width }))
  for (const el of scrollers) {
    el.style.overflow = 'visible'
    el.style.width = `${el.scrollWidth}px`
  }
  let dataUrl: string
  try {
    dataUrl = await toPng(node, {
      backgroundColor: '#0a0e16',
      pixelRatio: 2,
      cacheBust: true,
      width: Math.max(node.scrollWidth, node.clientWidth),
      height: Math.max(node.scrollHeight, node.clientHeight),
      filter: (el) => !(el instanceof HTMLElement && el.dataset.noexport !== undefined),
    })
  } finally {
    for (const item of previous) {
      item.el.style.overflow = item.overflow
      item.el.style.width = item.width
    }
  }
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}
