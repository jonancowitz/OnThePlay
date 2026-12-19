import { toPng } from 'html-to-image'
import type { DatasetBlock, EventSize, Filters, MinPlayers, PresetData, PresetId, Record3, Source } from './types'

export const MIN_N = 15
export const BUY_URL = 'https://example.com/buy-this-75'

export const NA = '–'

export const pct = (x: number | null | undefined, digits = 1) =>
  x === null || x === undefined ? NA : `${(x * 100).toFixed(digits)}%`

type Rated = { win_rate: number | null; ci_low: number | null; ci_high: number | null }

export const hasRate = <T extends Rated>(r: T): r is T & { win_rate: number; ci_low: number; ci_high: number } =>
  r.win_rate !== null && r.ci_low !== null && r.ci_high !== null

export const winRateWithCi = (r: Rated) => (hasRate(r) ? `${pct(r.win_rate)} ± ${pct((r.ci_high - r.ci_low) / 2)}` : NA)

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
  return source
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
