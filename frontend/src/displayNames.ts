import { useEffect, useState } from 'react'

export interface DisplayLabel {
  label: string
  ruleName: string
}

interface DisplayNamesFile {
  labels?: Record<string, { rule_name?: string; display_label?: string | null }>
}

// Hand-set labels. These win over display_names.json so a weekly Melee vote
// cannot restore the rule name. Keep archetype keys unchanged.
// mono-green-elves stays Mono-Green Elves. golgari-spy-combo stays Golgari Spy Combo.
export const HARDCODED_DISPLAY_NAMES: Record<string, string> = {
  'mono-red-snacker': 'Mono-Red Madness',
  'boros-snacker': 'Boros Moxite',
  'mono-red-goblins': 'Mono-Red Rally',
  'green-tron': 'Monster Tron',
  affinity: 'Esper Affinity',
  'golgari-lembas': 'Golgari Food',
  tron: 'Pactdoll Tron',
  'mono-blue-flicker': 'UWx Familiars',
  'simic-fog': 'Turbo Fog',
  'mono-black-aristocrats': 'Mono Black Sac',
  'green-ramp': 'Gruul Ponza',
  'golgari-dread-return': 'Dredge',
  'boros-eidolons': 'Inside Out Combo',
}

// One fixed label set (the pipeline's 60-day, all-events vote), so a deck's name never
// changes with the time window or the player floor. Loaded once per page load.
let pending: Promise<Record<string, DisplayLabel>> | null = null

function applyHardcoded(labels: Record<string, DisplayLabel>): Record<string, DisplayLabel> {
  const out = { ...labels }
  for (const [slug, label] of Object.entries(HARDCODED_DISPLAY_NAMES)) {
    const prev = out[slug]
    out[slug] = { label, ruleName: prev?.ruleName ?? label }
  }
  return out
}

function load(): Promise<Record<string, DisplayLabel>> {
  pending ??= fetch(`${import.meta.env.BASE_URL}data/display_names.json`)
    .then((r) => (r.ok ? (r.json() as Promise<DisplayNamesFile>) : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((file) => {
      const out: Record<string, DisplayLabel> = {}
      for (const [slug, entry] of Object.entries(file.labels ?? {})) {
        const label = entry.display_label?.trim()
        if (label) out[slug] = { label, ruleName: entry.rule_name ?? label }
      }
      return applyHardcoded(out)
    })
    .catch(() => applyHardcoded({}))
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
