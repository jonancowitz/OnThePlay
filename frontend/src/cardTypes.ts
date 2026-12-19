import { useEffect, useState } from 'react'
import type { CardEntry } from './types'

export const TYPE_GROUPS = ['Creature', 'Planeswalker', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Land', 'Other'] as const
export type TypeGroup = (typeof TYPE_GROUPS)[number]

const SCRYFALL_COLLECTION = 'https://api.scryfall.com/cards/collection'
const cache = new Map<string, string>()
const key = (name: string) => name.toLowerCase()

// Card type comes from `type_line` on the card when the data has it; otherwise it is
// looked up once per deck from Scryfall's free collection endpoint and cached.
export function groupFor(typeLine: string | undefined): TypeGroup {
  if (!typeLine) return 'Other'
  const front = typeLine.split('//')[0]
  if (/\bLand\b/.test(front)) return 'Land'
  if (/\bCreature\b/.test(front)) return 'Creature'
  if (/\bPlaneswalker\b/.test(front)) return 'Planeswalker'
  if (/\bInstant\b/.test(front)) return 'Instant'
  if (/\bSorcery\b/.test(front)) return 'Sorcery'
  if (/\bArtifact\b/.test(front)) return 'Artifact'
  if (/\bEnchantment\b/.test(front)) return 'Enchantment'
  return 'Other'
}

async function lookup(names: string[]) {
  const missing = names.filter((n) => !cache.has(key(n)))
  for (let i = 0; i < missing.length; i += 75) {
    const batch = missing.slice(i, i + 75)
    const res = await fetch(SCRYFALL_COLLECTION, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ identifiers: batch.map((name) => ({ name })) }),
    })
    if (!res.ok) throw new Error(`Scryfall ${res.status}`)
    const body = (await res.json()) as { data: { name: string; type_line?: string }[] }
    for (const c of body.data) {
      if (!c.type_line) continue
      cache.set(key(c.name), c.type_line)
      cache.set(key(c.name.split(' // ')[0]), c.type_line)
    }
    for (const n of batch) if (!cache.has(key(n))) cache.set(key(n), '')
  }
}

export type TypeState = 'ready' | 'loading' | 'unavailable'

export function useCardTypes(cards: CardEntry[]): { typeOf: (c: CardEntry) => string | undefined; state: TypeState } {
  const names = cards.filter((c) => !c.type_line).map((c) => c.name)
  const id = names.join('|')
  const [, bump] = useState(0)
  const [failed, setFailed] = useState<string | null>(null)
  const pending = names.some((n) => !cache.has(key(n)))

  useEffect(() => {
    if (!id || !pending || failed === id) return
    let live = true
    lookup(id.split('|'))
      .then(() => live && bump((x) => x + 1))
      .catch(() => live && setFailed(id))
    return () => {
      live = false
    }
  }, [id, pending, failed])

  const typeOf = (c: CardEntry) => c.type_line ?? (cache.get(key(c.name)) || undefined)
  const state: TypeState = !pending ? 'ready' : failed === id ? 'unavailable' : 'loading'
  return { typeOf, state }
}
