import { toPng } from 'html-to-image'
import type { Archetype, DatasetBlock, EventSize, Filters, MinPlayers, PresetData, PresetId, Record3, Source } from './types'

export const MIN_N = 15
export const BUY_URL = 'https://example.com/buy-this-75'

export const NA = '–'

export const pct = (x: number | null | undefined, digits = 1) =>
  x === null || x === undefined ? NA : `${(x * 100).toFixed(digits)}%`

type Rated = { win_rate: number | null; ci_low: number | null; ci_high: number | null }

export const hasRate = <T extends Rated>(r: T): r is T & { win_rate: number; ci_low: number; ci_high: number } =>
  r.win_rate !== null && r.ci_low !== null && r.ci_high !== null

export const winRateWithCi = (r: Rated) => (hasRate(r) ? `${pct(r.win_rate)} ± ${pct((r.ci_high - r.ci_low) / 2)}` : NA)

export const NOTABLE_GOOD = 0.55
export const NOTABLE_BAD = 0.45

export function wilsonInterval(successes: number, n: number, z = 1.96): { low: number; high: number } | null {
  if (n <= 0) return null
  const p = successes / n
  const z2 = z * z
  const denom = 1 + z2 / n
  const center = (p + z2 / (2 * n)) / denom
  const margin = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom
  return { low: Math.max(0, center - margin), high: Math.min(1, center + margin) }
}

export type Representation = 'over' | 'under'

export interface RepresentationFlag {
  kind: Representation
  observed: number
  expected: number
  games: number
  fieldGames: number
}

export function matchupFieldGames(archetype: Archetype): number {
  return Object.entries(archetype.matchups).reduce((sum, [oid, m]) => (oid === archetype.id ? sum : sum + m.n), 0)
}

export function representationFlag(
  archetype: Archetype,
  opponent: Archetype | undefined,
  matchup: Record3,
): RepresentationFlag | null {
  if (!opponent || matchup.n < MIN_N || !hasRate(matchup)) return null
  if (matchup.win_rate < NOTABLE_GOOD && matchup.win_rate > NOTABLE_BAD) return null
  const fieldGames = matchupFieldGames(archetype)
  if (fieldGames < MIN_N) return null
  const expected = opponent.meta_share
  if (expected === null || expected === undefined) return null
  const interval = wilsonInterval(matchup.n, fieldGames)
  if (!interval) return null
  const observed = matchup.n / fieldGames
  if (interval.high < expected) return { kind: 'under', observed, expected, games: matchup.n, fieldGames }
  if (interval.low > expected) return { kind: 'over', observed, expected, games: matchup.n, fieldGames }
  return null
}

export function representationLabel(flag: RepresentationFlag): string {
  const side = flag.kind === 'over' ? 'Over-represented' : 'Under-represented'
  return `${side}: ${pct(flag.observed)} of games vs ${pct(flag.expected)} meta share`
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
