import type { Source } from '../types'

export type TierBreakRow = {
  name: string
  meta_share: number
  tier: number
  win_rate: number | null
  ev: number | null
  conversion_rate?: number | null
  league_trophies?: number | null
  trophy_rate?: number | null
  bad_matchups_45: number
  matchup_stdev?: number | null
  n: number
  deck_count?: number
  price_usd?: number | null
  price_tix?: number | null
}

export type SortGroup = {
  key: string
  label: string
}

export type SortBreak = {
  key: string
  label: string | null
  emphasis: boolean
}

const MISSING = 'missing'

function bucket(value: number, step: number): number {
  return Math.floor(value / step + 1e-9) * step
}

function crossed(prev: number, curr: number, line: number): boolean {
  return (prev >= line && curr < line) || (prev < line && curr >= line)
}

function pctBandLabel(lowPct: number, stepPct: number): string {
  if (lowPct <= 0) return `<${stepPct}%`
  return `${lowPct}%+`
}

function countBandLabel(low: number, step: number, noun: string): string {
  if (low <= 0) return `<${step} ${noun}`
  return `${low.toLocaleString()}+ ${noun}`
}

function numericGroup(
  value: number | null | undefined,
  step: number,
  labelFor: (band: number) => string,
): SortGroup {
  if (value === null || value === undefined) return { key: MISSING, label: 'No value' }
  const band = bucket(value, step)
  return { key: `band:${band}`, label: labelFor(band) }
}

function priceOf(row: TierBreakRow, source: Source): number | null {
  const value = source === 'mtgo' ? row.price_tix : row.price_usd
  return value === null || value === undefined ? null : value
}

function letterOf(name: string): string {
  const ch = name.trim().charAt(0).toUpperCase()
  return /[A-Z]/.test(ch) ? ch : '#'
}

function emphasisLineFor(columnId: string | undefined): number | undefined {
  if (columnId === 'win_rate' || columnId === 'ev') return 0.5
  if (columnId === 'matchup_stdev') return 0.1
  return undefined
}

function numericValue(row: TierBreakRow, columnId: string, source: Source): number | null | undefined {
  switch (columnId) {
    case 'win_rate':
      return row.win_rate
    case 'ev':
      return row.ev
    case 'meta_share':
      return row.meta_share
    case 'conversion_rate':
      return row.conversion_rate
    case 'league_trophies':
      return row.league_trophies
    case 'trophy_rate':
      return row.trophy_rate
    case 'matchup_stdev':
      return row.matchup_stdev
    case 'n':
      return row.n
    case 'deck_count':
      return row.deck_count ?? 0
    case 'price':
      return priceOf(row, source)
    default:
      return undefined
  }
}

export function sortGroupFor(
  row: TierBreakRow,
  columnId: string | undefined,
  source: Source,
): SortGroup | null {
  if (!columnId) return null

  switch (columnId) {
    case 'tier':
      return { key: `tier:${row.tier}`, label: `T${row.tier}` }
    case 'win_rate':
    case 'ev':
      return numericGroup(numericValue(row, columnId, source), 0.05, (band) =>
        pctBandLabel(Math.round(band * 100), 5),
      )
    case 'meta_share':
      // Live shares run from under 1% to a little over 12%. A 2-point band
      // separates the few high-share decks from the long 1–4% tail.
      return numericGroup(row.meta_share, 0.02, (band) => pctBandLabel(Math.round(band * 100), 2))
    case 'conversion_rate':
      return numericGroup(row.conversion_rate, 0.1, (band) => pctBandLabel(Math.round(band * 100), 10))
    case 'league_trophies':
      // Live last-30-day counts run from 0 to a little over 60. A 10-trophy
      // band keeps the high-count decks apart from the long low-count tail.
      return numericGroup(row.league_trophies, 10, (band) => countBandLabel(band, 10, 'trophies'))
    case 'trophy_rate':
      // Last-30-day rates run from under 100 to a little under 1,000. A
      // 100-point band matches that spread.
      return numericGroup(row.trophy_rate, 100, (band) => countBandLabel(band, 100, 'rate'))
    case 'bad_matchups_45':
      return { key: `bad:${row.bad_matchups_45}`, label: `${row.bad_matchups_45} bad` }
    case 'matchup_stdev':
      // Stdev runs from about 4% to 22%. A 2-point band stays readable, and
      // 10% is the existing Flat / Polarized line.
      return numericGroup(row.matchup_stdev, 0.02, (band) => pctBandLabel(Math.round(band * 100), 2))
    case 'n':
      return numericGroup(row.n, 500, (band) => countBandLabel(band, 500, 'games'))
    case 'deck_count':
      return numericGroup(row.deck_count ?? 0, 100, (band) => countBandLabel(band, 100, 'decks'))
    case 'price': {
      const tix = source === 'mtgo'
      return numericGroup(priceOf(row, source), 25, (band) => (tix ? `${band}+ tix` : `$${band}+`))
    }
    case 'name': {
      const letter = letterOf(row.name)
      return { key: `letter:${letter}`, label: letter }
    }
    default:
      return null
  }
}

export function sortBreakAfter(
  row: TierBreakRow,
  next: TierBreakRow | undefined,
  columnId: string | undefined,
  source: Source,
): SortBreak | null {
  const group = sortGroupFor(row, columnId, source)
  if (!group || !columnId) return null
  if (!next) {
    return { key: group.key, label: group.label, emphasis: false }
  }
  const nextGroup = sortGroupFor(next, columnId, source)
  const line = emphasisLineFor(columnId)
  const prevValue = numericValue(row, columnId, source)
  const nextValue = numericValue(next, columnId, source)
  const emphasis =
    line !== undefined &&
    prevValue !== null &&
    prevValue !== undefined &&
    nextValue !== null &&
    nextValue !== undefined &&
    crossed(prevValue, nextValue, line)
  if ((!nextGroup || nextGroup.key === group.key) && !emphasis) return null
  return { key: group.key, label: group.label, emphasis }
}
