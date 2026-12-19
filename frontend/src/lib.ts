import { toPng } from 'html-to-image'
import type { DatasetBlock, EventSize, Filters, MinPlayers, PresetData, PresetId, Record3 } from './types'

export const MIN_N = 15
export const BUY_URL = 'https://example.com/buy-this-75'

export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`

export const winRateWithCi = (r: { win_rate: number; ci_low: number; ci_high: number }) =>
  `${pct(r.win_rate)} ± ${pct((r.ci_high - r.ci_low) / 2)}`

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

export function tierFor(ev: number): 1 | 2 | 3 | 4 {
  if (ev >= 0.52) return 1
  if (ev >= 0.5) return 2
  if (ev >= 0.47) return 3
  return 4
}

export function cellColor(winRate: number): string {
  const t = Math.max(-1, Math.min(1, (winRate - 0.5) / 0.2))
  const neutral = [58, 66, 86]
  const target = t < 0 ? [214, 69, 85] : [47, 176, 124]
  const k = Math.abs(t)
  const c = neutral.map((v, i) => Math.round(v + (target[i] - v) * k))
  return `rgb(${c[0]} ${c[1]} ${c[2]})`
}

export async function exportPng(node: HTMLElement, filename: string) {
  const dataUrl = await toPng(node, {
    backgroundColor: '#0a0e16',
    pixelRatio: 2,
    cacheBust: true,
    filter: (el) => !(el instanceof HTMLElement && el.dataset.noexport !== undefined),
  })
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}
