import { useEffect, useState } from 'react'
import type { EventSize, Source } from './types'

export interface WeeklyMatch {
  wins: number
  losses: number
}

export interface WeeklySlice {
  decks: number
  decks_by_archetype: Record<string, number>
  matches: Record<string, WeeklyMatch>
}

export interface WeeklyWeek {
  start: string
  end: string
  partial: boolean
  slices: Record<string, WeeklySlice>
}

export interface WeeklyDay {
  date: string
  slices: Record<string, WeeklySlice>
}

export interface TrendPoint {
  key: string
  label: string
  slices: Record<string, WeeklySlice>
}

export interface WeeklyFile {
  generated_at: string
  window: { since?: string; until?: string; days?: number }
  weeks: WeeklyWeek[]
  days?: WeeklyDay[]
}

export const TREND_COLORS = [
  '#e0b14a',
  '#6ea8ff',
  '#3dbe7a',
  '#e15b64',
  '#c084fc',
  '#fb923c',
  '#2dd4bf',
  '#f472b6',
  '#a3e635',
  '#f97316',
  '#38bdf8',
  '#fb7185',
  '#34d399',
  '#a78bfa',
  '#fdba74',
  '#67e8f9',
] as const

export const OTHER_COLOR = '#5c6770'
export const TREND_WEEK_CHOICES = [4, 8, 12] as const
export type TrendWeeks = (typeof TREND_WEEK_CHOICES)[number]

export function sliceKey(source: Source, size: EventSize): string {
  return `${source}|${size}`
}

export function useWeeklyTrends(): { data: WeeklyFile | null; error: string | null } {
  const [data, setData] = useState<WeeklyFile | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${import.meta.env.BASE_URL}data/weekly.json`, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<WeeklyFile>
      })
      .then((payload) => setData(payload))
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e))
      })
    return () => ctrl.abort()
  }, [])

  return { data, error }
}

export function completeWeeks(weeks: WeeklyWeek[]): WeeklyWeek[] {
  return weeks.filter((week) => !week.partial)
}

export function completeWeekCount(data: WeeklyFile): number {
  return completeWeeks(data.weeks).length
}

export function pointsForRange(data: WeeklyFile, count: TrendWeeks): TrendPoint[] {
  const weeks = completeWeeks(data.weeks)
  const chosen = weeks.slice(Math.max(0, weeks.length - count))
  if (count === 12 || !data.days?.length || !chosen.length) {
    return chosen.map((week) => ({ key: week.start, label: weekLabel(week), slices: week.slices }))
  }
  const start = chosen[0].start
  const end = chosen[chosen.length - 1].end
  const days = data.days.filter((day) => day.date >= start && day.date <= end)
  if (count === 4) {
    return days.map((day) => ({ key: day.date, label: dayLabel(day.date), slices: day.slices }))
  }
  const buckets: TrendPoint[] = []
  for (let i = 0; i < days.length; i += 2) {
    const group = days.slice(i, i + 2)
    buckets.push({
      key: group[0].date,
      label: dayLabel(group[0].date),
      slices: mergeSlices(group.map((day) => day.slices)),
    })
  }
  return buckets
}

function mergeSlices(groups: Record<string, WeeklySlice>[]): Record<string, WeeklySlice> {
  const out: Record<string, WeeklySlice> = {}
  for (const slices of groups) {
    for (const [key, slice] of Object.entries(slices)) {
      const slot = out[key] ?? { decks: 0, decks_by_archetype: {}, matches: {} }
      slot.decks += slice.decks
      for (const [id, count] of Object.entries(slice.decks_by_archetype)) {
        slot.decks_by_archetype[id] = (slot.decks_by_archetype[id] ?? 0) + count
      }
      for (const [id, rec] of Object.entries(slice.matches)) {
        const prev = slot.matches[id] ?? { wins: 0, losses: 0 }
        slot.matches[id] = { wins: prev.wins + rec.wins, losses: prev.losses + rec.losses }
      }
      out[key] = slot
    }
  }
  return out
}

export function sliceOf(point: { slices: Record<string, WeeklySlice> }, source: Source, size: EventSize): WeeklySlice | null {
  return point.slices[sliceKey(source, size)] ?? null
}

export function rankedDecks(points: { slices: Record<string, WeeklySlice> }[], source: Source, size: EventSize): { id: string; decks: number; share: number }[] {
  const totals = new Map<string, number>()
  let decks = 0
  for (const point of points) {
    const slice = sliceOf(point, source, size)
    if (!slice) continue
    decks += slice.decks
    for (const [id, count] of Object.entries(slice.decks_by_archetype)) {
      if (id === 'unclassified') continue
      totals.set(id, (totals.get(id) ?? 0) + count)
    }
  }
  return [...totals.entries()]
    .map(([id, count]) => ({ id, decks: count, share: decks ? count / decks : 0 }))
    .sort((a, b) => b.decks - a.decks || a.id.localeCompare(b.id))
}

export function weekLabel(week: WeeklyWeek): string {
  const [, month, day] = week.start.split('-')
  return `${Number(month)}/${Number(day)}`
}

export function dayLabel(iso: string): string {
  const [, month, day] = iso.split('-')
  return `${Number(month)}/${Number(day)}`
}

export function matchRate(slice: WeeklySlice | null, id: string): { rate: number | null; n: number } {
  const rec = slice?.matches[id]
  if (!rec) return { rate: null, n: 0 }
  const n = rec.wins + rec.losses
  return { rate: n ? rec.wins / n : null, n }
}

export const DAILY_WR_RADIUS = 2

export function usesWinRateSmoothing(range: TrendWeeks): boolean {
  return range === 4 || range === 8
}

export function rollingMatchRate(
  days: WeeklyDay[],
  date: string,
  source: Source,
  size: EventSize,
  id: string,
  radius = DAILY_WR_RADIUS,
): { rate: number | null; n: number } {
  const center = Date.parse(`${date}T00:00:00Z`)
  if (Number.isNaN(center)) return { rate: null, n: 0 }
  const span = radius * 86_400_000
  let wins = 0
  let losses = 0
  for (const day of days) {
    const stamp = Date.parse(`${day.date}T00:00:00Z`)
    if (Number.isNaN(stamp) || Math.abs(stamp - center) > span) continue
    const rec = sliceOf(day, source, size)?.matches[id]
    if (!rec) continue
    wins += rec.wins
    losses += rec.losses
  }
  const n = wins + losses
  return { rate: n ? wins / n : null, n }
}
