import { useEffect, useState } from 'react'

export interface DisplayLabel {
  label: string
  ruleName: string
}

interface DisplayNamesFile {
  labels?: Record<string, { rule_name?: string; display_label?: string | null }>
}

// One fixed label set (the pipeline's 60-day, all-events vote), so a deck's name never
// changes with the time window or the player floor. Loaded once per page load.
let pending: Promise<Record<string, DisplayLabel>> | null = null

function load(): Promise<Record<string, DisplayLabel>> {
  pending ??= fetch(`${import.meta.env.BASE_URL}data/display_names.json`)
    .then((r) => (r.ok ? (r.json() as Promise<DisplayNamesFile>) : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((file) => {
      const out: Record<string, DisplayLabel> = {}
      for (const [slug, entry] of Object.entries(file.labels ?? {})) {
        const label = entry.display_label?.trim()
        if (label) out[slug] = { label, ruleName: entry.rule_name ?? label }
      }
      return out
    })
    .catch(() => ({}))
  return pending
}

export function useDisplayNames(): { labels: Record<string, DisplayLabel>; ready: boolean } {
  const [labels, setLabels] = useState<Record<string, DisplayLabel> | null>(null)
  useEffect(() => {
    let live = true
    load().then((l) => live && setLabels(l))
    return () => {
      live = false
    }
  }, [])
  return { labels: labels ?? {}, ready: labels !== null }
}
