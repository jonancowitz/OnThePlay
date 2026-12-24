/**
 * Deck picker score from metrics the window files already publish.
 * Each weighted parameter is min-max scaled across the current candidate set,
 * then combined as a weighted average. Higher is a better pick.
 */
import type { Archetype, Source } from '../types'

export const PICKER_WEIGHT_MAX = 10
export const PICKER_SMALL_N = 100

export const PICKER_PARAMS = ['spice', 'wr', 'cost', 'bad', 'flat'] as const
export type PickerParam = (typeof PICKER_PARAMS)[number]

export type PickerWeights = Record<PickerParam, number>

export const DEFAULT_PICKER_WEIGHTS: PickerWeights = {
  spice: 5,
  wr: 5,
  cost: 5,
  bad: 5,
  flat: 5,
}

export const PICKER_PRESETS: { id: string; label: string; weights: PickerWeights }[] = [
  { id: 'balanced', label: 'Balanced', weights: { spice: 5, wr: 5, cost: 5, bad: 5, flat: 5 } },
  { id: 'win', label: 'Win first', weights: { spice: 1, wr: 10, cost: 2, bad: 4, flat: 3 } },
  { id: 'budget', label: 'Budget', weights: { spice: 3, wr: 4, cost: 10, bad: 3, flat: 2 } },
  { id: 'spice', label: 'Spice', weights: { spice: 10, wr: 4, cost: 3, bad: 2, flat: 2 } },
  { id: 'safe', label: 'Safe field', weights: { spice: 2, wr: 5, cost: 2, bad: 10, flat: 8 } },
]

export const PICKER_PARAM_COPY: Record<
  PickerParam,
  { label: string; hint: string; query: string }
> = {
  spice: {
    label: 'Spice (fringe)',
    hint: 'Lower meta share scores higher.',
    query: 'spice',
  },
  wr: {
    label: 'Win rate',
    hint: 'Higher win rate scores higher.',
    query: 'wr',
  },
  cost: {
    label: 'Cost',
    hint: 'Lower estimated 75 price scores higher.',
    query: 'cost',
  },
  bad: {
    label: 'Bad matchups',
    hint: 'Fewer top-10 opponents under 45% scores higher.',
    query: 'bad',
  },
  flat: {
    label: 'Matchup flatness',
    hint: 'Lower matchup spread scores higher.',
    query: 'flat',
  },
}

export function clampWeight(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(PICKER_WEIGHT_MAX, Math.round(value)))
}

export function parsePickerWeights(params: URLSearchParams): PickerWeights {
  const next = { ...DEFAULT_PICKER_WEIGHTS }
  for (const key of PICKER_PARAMS) {
    const raw = params.get(PICKER_PARAM_COPY[key].query)
    if (raw === null || raw === '') continue
    const parsed = Number(raw)
    if (Number.isFinite(parsed)) next[key] = clampWeight(parsed)
  }
  return next
}

export function weightsMatch(a: PickerWeights, b: PickerWeights): boolean {
  return PICKER_PARAMS.every((key) => a[key] === b[key])
}

export function pickerPrice(archetype: Archetype, source: Source): number | null {
  if (source === 'mtgo') return archetype.price_tix ?? null
  return archetype.price_usd ?? null
}

export function pickerPriceCurrency(source: Source): 'usd' | 'tix' {
  return source === 'mtgo' ? 'tix' : 'usd'
}

function minMax(values: number[]): { min: number; max: number } | null {
  if (values.length === 0) return null
  return { min: Math.min(...values), max: Math.max(...values) }
}

/** 0–1 scale. A tied field scores 0.5 so a zero-spread metric does not invent a winner. */
export function scaleHigherBetter(value: number, min: number, max: number): number {
  if (max === min) return 0.5
  return (value - min) / (max - min)
}

export function scaleLowerBetter(value: number, min: number, max: number): number {
  return 1 - scaleHigherBetter(value, min, max)
}

export interface PickerComponents {
  spice: number | null
  wr: number | null
  cost: number | null
  bad: number | null
  flat: number | null
}

export interface RankedDeck {
  archetype: Archetype
  score: number
  components: PickerComponents
  price: number | null
  omitted: PickerParam[]
}

export interface PickerResult {
  ranked: RankedDeck[]
  skipped: { id: string; name: string; reason: string }[]
  omittedCount: number
  unusedParams: PickerParam[]
  weightTotal: number
}

function rawMetric(archetype: Archetype, key: PickerParam, source: Source): number | null {
  if (key === 'spice') return archetype.meta_share
  if (key === 'wr') return archetype.win_rate
  if (key === 'cost') return pickerPrice(archetype, source)
  // Bad-matchup counts and matchup spread use the same top-10 cells. A null
  // spread means that sample is too thin, so a published 0 is not a clean sheet.
  if (key === 'bad') return archetype.matchup_stdev === null ? null : archetype.bad_matchups_45
  return archetype.matchup_stdev
}

function scaleMetric(key: PickerParam, value: number, range: { min: number; max: number }): number {
  if (key === 'wr') return scaleHigherBetter(value, range.min, range.max)
  return scaleLowerBetter(value, range.min, range.max)
}

export function rankDecks(archetypes: Archetype[], weights: PickerWeights, source: Source): PickerResult {
  const weightTotal = PICKER_PARAMS.reduce((sum, key) => sum + weights[key], 0)
  const skipped: PickerResult['skipped'] = []

  if (archetypes.length === 0 || weightTotal === 0) {
    return { ranked: [], skipped, omittedCount: 0, unusedParams: [], weightTotal }
  }

  const ranges = Object.fromEntries(
    PICKER_PARAMS.map((key) => {
      const values = archetypes
        .map((archetype) => rawMetric(archetype, key, source))
        .filter((value): value is number => value !== null)
      return [key, minMax(values)]
    }),
  ) as Record<PickerParam, { min: number; max: number } | null>

  const unusedParams = PICKER_PARAMS.filter((key) => weights[key] > 0 && ranges[key] === null)
  const activeWeight = PICKER_PARAMS.reduce(
    (sum, key) => sum + (ranges[key] === null ? 0 : weights[key]),
    0,
  )

  if (activeWeight === 0) {
    return { ranked: [], skipped, omittedCount: 0, unusedParams, weightTotal }
  }

  const ranked: RankedDeck[] = []
  let omittedCount = 0

  for (const archetype of archetypes) {
    const price = pickerPrice(archetype, source)
    const components: PickerComponents = {
      spice: null,
      wr: null,
      cost: null,
      bad: null,
      flat: null,
    }
    const omitted: PickerParam[] = []
    let publishedWeight = 0
    let weighted = 0

    for (const key of PICKER_PARAMS) {
      if (weights[key] === 0 || ranges[key] === null) continue
      const raw = rawMetric(archetype, key, source)
      const range = ranges[key]
      if (raw === null || range === null) {
        omitted.push(key)
        components[key] = 0
        continue
      }
      const scaled = scaleMetric(key, raw, range)
      components[key] = scaled
      publishedWeight += weights[key]
      weighted += weights[key] * scaled
    }

    if (publishedWeight === 0) {
      skipped.push({
        id: archetype.id,
        name: archetype.name,
        reason: omitted.length > 0 ? `no published ${omitted.map((key) => PICKER_PARAM_COPY[key].label.toLowerCase()).join(', ')}` : 'no weighted metrics',
      })
      continue
    }

    if (omitted.length > 0) omittedCount += 1
    ranked.push({
      archetype,
      score: (weighted / activeWeight) * 100,
      components,
      price,
      omitted,
    })
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    const wrA = a.archetype.win_rate ?? -1
    const wrB = b.archetype.win_rate ?? -1
    if (wrB !== wrA) return wrB - wrA
    if (a.archetype.meta_share !== b.archetype.meta_share) {
      return a.archetype.meta_share - b.archetype.meta_share
    }
    return a.archetype.name.localeCompare(b.archetype.name)
  })

  return { ranked, skipped, omittedCount, unusedParams, weightTotal }
}
