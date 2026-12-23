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

export interface WeeklyFile {
  generated_at: string
  window: { since?: string; until?: string; days?: number }
  weeks: WeeklyWeek[]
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

export function weeksForRange(weeks: WeeklyWeek[], count: TrendWeeks): WeeklyWeek[] {
  return weeks.slice(Math.max(0, weeks.length - count))
}

export function sliceOf(week: WeeklyWeek, source: Source, size: EventSize): WeeklySlice | null {
  return week.slices[sliceKey(source, size)] ?? null
}

export function rankedDecks(weeks: WeeklyWeek[], source: Source, size: EventSize): { id: string; decks: number; share: number }[] {
  const totals = new Map<string, number>()
  let decks = 0
  for (const week of weeks) {
    const slice = sliceOf(week, source, size)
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
  return `${Number(month)}/${Number(day)}${week.partial ? '*' : ''}`
}

export function matchRate(slice: WeeklySlice | null, id: string): { rate: number | null; n: number } {
  const rec = slice?.matches[id]
  if (!rec) return { rate: null, n: 0 }
  const n = rec.wins + rec.losses
  return { rate: n ? rec.wins / n : null, n }
}
