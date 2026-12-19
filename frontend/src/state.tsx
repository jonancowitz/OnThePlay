import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useDisplayNames } from './displayNames'
import { blockFor, presetFor } from './lib'
import { MIN_PLAYER_STEPS, type EventSize, type Filters, type PresetData, type PresetId, type Source, type TimeWindow, type View } from './types'

const WINDOWS: TimeWindow[] = ['last_7d', 'last_14d', 'last_30d', 'last_60d']
const SIZES: EventSize[] = ['all', ...MIN_PLAYER_STEPS.map((n) => `${n}plus` as EventSize)]
const SOURCES: Source[] = ['all', 'mtgo', 'paper']

function pick<T extends string>(value: string | null, allowed: T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

export function useFilters() {
  const [params, setParams] = useSearchParams()
  const filters: Filters = {
    window: pick(params.get('window'), WINDOWS, 'last_30d'),
    size: pick(params.get('size'), SIZES, 'all'),
    source: pick(params.get('source'), SOURCES, 'all'),
  }
  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set(key, value)
        return next
      },
      { replace: true },
    )
  }
  return { filters, setFilter }
}

type Loaded = { preset: PresetId; data: PresetData }

export function usePresetData(filters: Filters) {
  const preset = presetFor(filters)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState<{ preset: PresetId; message: string } | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${import.meta.env.BASE_URL}data/${preset}.json`, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<PresetData>
      })
      .then((data) => setLoaded({ preset, data }))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return
        setFailed({ preset, message: e instanceof Error ? e.message : String(e) })
      })
    return () => ctrl.abort()
  }, [preset])

  const size = filters.size
  const { labels, ready: namesReady } = useDisplayNames()
  return useMemo(() => {
    const data = loaded?.preset === preset ? loaded.data : null
    const error = failed?.preset === preset ? failed.message : null
    const block = data ? blockFor(data, size) : null
    const archetypes = (block?.archetypes ?? []).map((a) => {
      const named = labels[a.id]
      return named && named.label !== a.name ? { ...a, name: named.label, rule_name: a.name } : a
    })
    const view: View | null = data && block && namesReady ? { preset, size, block, archetypes } : null
    return { preset, data, view, error, loading: (!data && !error) || (!!data && !namesReady) }
  }, [loaded, failed, preset, size, labels, namesReady])
}
