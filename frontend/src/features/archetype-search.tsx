/**
 * Feature: archetype search
 * Filters the overview chart and table by display name, rule name, or slug.
 * Remove: delete this file and the search wiring in Overview.tsx.
 */
import { useSearchParams } from 'react-router-dom'
import type { Archetype } from '../types'

export function useArchetypeQuery() {
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const setQuery = (value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value.trim()) next.set('q', value)
        else next.delete('q')
        return next
      },
      { replace: true },
    )
  return { query, setQuery }
}

export function matchesArchetypeQuery(archetype: Archetype, query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [archetype.name, archetype.rule_name, archetype.id, archetype.color_identity]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(q))
}

export default function ArchetypeSearch({ query, onChange }: { query: string; onChange: (value: string) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs text-dim">
      Find deck
      <input
        type="search"
        value={query}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Name or colors"
        data-testid="archetype-search"
        className="w-40 rounded-full border border-line bg-panel-2 px-2.5 py-1 text-xs text-ink placeholder:text-dim/70"
      />
    </label>
  )
}
