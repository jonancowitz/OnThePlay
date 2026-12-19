/**
 * Feature: color identity filter
 * Keeps archetypes whose color identity includes every selected color.
 * Remove: delete this file and the color wiring in Overview.tsx.
 */
import { useSearchParams } from 'react-router-dom'
import type { Archetype } from '../types'

const COLORS = [
  { id: 'W', label: 'W', title: 'White' },
  { id: 'U', label: 'U', title: 'Blue' },
  { id: 'B', label: 'B', title: 'Black' },
  { id: 'R', label: 'R', title: 'Red' },
  { id: 'G', label: 'G', title: 'Green' },
] as const

export function useColorFilter() {
  const [params, setParams] = useSearchParams()
  const selected = (params.get('colors') ?? '')
    .toUpperCase()
    .split('')
    .filter((c) => COLORS.some((x) => x.id === c))
  const setSelected = (nextColors: string[]) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        const value = COLORS.map((c) => c.id)
          .filter((id) => nextColors.includes(id))
          .join('')
        if (value) next.set('colors', value)
        else next.delete('colors')
        return next
      },
      { replace: true },
    )
  return { selected, setSelected }
}

export function matchesColors(archetype: Archetype, selected: string[]) {
  if (!selected.length) return true
  const identity = archetype.color_identity || ''
  return selected.every((c) => identity.includes(c))
}

export default function ColorFilter({ selected, onChange }: { selected: string[]; onChange: (next: string[]) => void }) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label="Color identity" data-testid="color-filter">
      {COLORS.map((c) => {
        const on = selected.includes(c.id)
        return (
          <button
            key={c.id}
            type="button"
            title={c.title}
            aria-pressed={on}
            onClick={() => onChange(on ? selected.filter((x) => x !== c.id) : [...selected, c.id])}
            className={`h-7 w-7 rounded-md border text-xs font-semibold ${
              on ? 'border-accent bg-accent text-bg' : 'border-line bg-panel-2 text-dim hover:text-ink'
            }`}
          >
            {c.label}
          </button>
        )
      })}
    </div>
  )
}
