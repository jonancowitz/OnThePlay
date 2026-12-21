import type { Source } from '../types'

export type TierBreakRow = {
  name: string
  meta_share: number
  tier: number
  win_rate: number | null
  ev: number | null
  conversion_rate?: number | null
  bad_matchups_45: number
  matchup_stdev?: number | null
  n: number
  deck_count?: number
  price_usd?: number | null
  price_tix?: number | null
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

function numericBreak(
  prev: number | null | undefined,
  curr: number | null | undefined,
  step: number,
  labelFor: (band: number) => string,
  emphasisLine?: number,
  emphasisLabel?: string,
): SortBreak | null {
  if (curr === null || curr === undefined) {
    if (prev === null || prev === undefined) return null
    return { key: MISSING, label: 'No value', emphasis: false }
  }
  if (prev === null || prev === undefined) {
    return { key: `value:${bucket(curr, step)}`, label: labelFor(bucket(curr, step)), emphasis: false }
  }
  const prevBand = bucket(prev, step)
  const currBand = bucket(curr, step)
  const emphasis = emphasisLine !== undefined && crossed(prev, curr, emphasisLine)
  if (prevBand === currBand && !emphasis) return null
  const bandLabel = labelFor(currBand)
  return {
    key: emphasis ? `line:${emphasisLine}` : `band:${currBand}`,
    label:
      emphasis && emphasisLabel && emphasisLabel !== bandLabel
        ? `${emphasisLabel} · ${bandLabel}`
        : emphasis
          ? (emphasisLabel ?? bandLabel)
          : bandLabel,
    emphasis,
  }
}

function priceOf(row: TierBreakRow, source: Source): number | null {
  const value = source === 'mtgo' ? row.price_tix : row.price_usd
  return value === null || value === undefined ? null : value
}

function letterOf(name: string): string {
  const ch = name.trim().charAt(0).toUpperCase()
  return /[A-Z]/.test(ch) ? ch : '#'
}

export function sortBreakBetween(
  prev: TierBreakRow | undefined,
  curr: TierBreakRow,
  columnId: string | undefined,
  source: Source,
): SortBreak | null {
  if (!prev || !columnId) return null

  switch (columnId) {
    case 'tier': {
      if (prev.tier === curr.tier) return null
      return { key: `tier:${curr.tier}`, label: `T${curr.tier}`, emphasis: true }
    }
    case 'win_rate':
      return numericBreak(
        prev.win_rate,
        curr.win_rate,
        0.05,
        (band) => pctBandLabel(Math.round(band * 100), 5),
        0.5,
        '50%',
      )
    case 'ev':
      return numericBreak(
        prev.ev,
        curr.ev,
        0.05,
        (band) => pctBandLabel(Math.round(band * 100), 5),
        0.5,
        '50%',
      )
    case 'meta_share':
      // Live shares run from under 1% to a little over 12%. A 2-point band
      // separates the few high-share decks from the long 1–4% tail.
      return numericBreak(prev.meta_share, curr.meta_share, 0.02, (band) =>
        pctBandLabel(Math.round(band * 100), 2),
      )
    case 'conversion_rate':
      return numericBreak(prev.conversion_rate, curr.conversion_rate, 0.1, (band) =>
        pctBandLabel(Math.round(band * 100), 10),
      )
    case 'bad_matchups_45': {
      if (prev.bad_matchups_45 === curr.bad_matchups_45) return null
      return {
        key: `bad:${curr.bad_matchups_45}`,
        label: `${curr.bad_matchups_45} bad`,
        emphasis: false,
      }
    }
    case 'matchup_stdev':
      // Stdev runs from about 4% to 22%. A 2-point band stays readable, and
      // 10% is the existing Flat / Polarized line.
      return numericBreak(
        prev.matchup_stdev,
        curr.matchup_stdev,
        0.02,
        (band) => pctBandLabel(Math.round(band * 100), 2),
        0.1,
        '10%',
      )
    case 'n':
      return numericBreak(prev.n, curr.n, 500, (band) => countBandLabel(band, 500, 'games'))
    case 'deck_count':
      return numericBreak(prev.deck_count ?? 0, curr.deck_count ?? 0, 100, (band) =>
        countBandLabel(band, 100, 'decks'),
      )
    case 'price': {
      const tix = source === 'mtgo'
      return numericBreak(priceOf(prev, source), priceOf(curr, source), 25, (band) =>
        tix ? `${band}+ tix` : `$${band}+`,
      )
    }
    case 'name': {
      const prevLetter = letterOf(prev.name)
      const currLetter = letterOf(curr.name)
      if (prevLetter === currLetter) return null
      return { key: `letter:${currLetter}`, label: currLetter, emphasis: false }
    }
    default:
      return null
  }
}
