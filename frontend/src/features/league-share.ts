import { useEffect, useState } from 'react'
import { minPlayersOf } from '../lib'
import type { AppearancesIndex, LeagueShare, LeagueShareRow, View } from '../types'

const SOLID_FIVE = 9
const SOLID_CHALLENGE = 25

export function isSolidLeagueSample(row: LeagueShareRow) {
  return row.five_oh >= SOLID_FIVE || row.challenge >= SOLID_CHALLENGE
}

export function leagueIndex(row: LeagueShareRow) {
  if (!row.challenge_share) return null
  return (row.five_oh_share ?? 0) / row.challenge_share
}

function isMtgoLeague(source: string, name: string) {
  return source === 'MTGO' && name.toLowerCase().includes('league')
}

export function leagueShareFromAppearances(
  appearances: AppearancesIndex,
  view: View,
): LeagueShare {
  const since = view.block.window?.since
  const until = view.block.window?.until
  const minPlayers = minPlayersOf(view.size)
  const five = new Map<string, number>()
  const challenge = new Map<string, number>()
  const names = new Map<string, string>()
  for (const archetype of view.archetypes) names.set(archetype.id, archetype.name)

  for (const [id, rows] of Object.entries(appearances.by_archetype)) {
    for (const row of rows) {
      if (row.source !== 'MTGO' || !row.date) continue
      const day = row.date.slice(0, 10)
      if (since && day < since) continue
      if (until && day > until) continue
      names.set(id, names.get(id) ?? id)
      if (isMtgoLeague(row.source, row.event_name ?? '')) {
        five.set(id, (five.get(id) ?? 0) + 1)
        continue
      }
      if (minPlayers && (row.player_count ?? 0) < minPlayers) continue
      challenge.set(id, (challenge.get(id) ?? 0) + 1)
    }
  }

  const fiveTotal = [...five.values()].reduce((sum, n) => sum + n, 0)
  const challengeTotal = [...challenge.values()].reduce((sum, n) => sum + n, 0)
  const ids = [...new Set([...five.keys(), ...challenge.keys()])].sort((a, b) => {
    return (five.get(b) ?? 0) - (five.get(a) ?? 0) || (challenge.get(b) ?? 0) - (challenge.get(a) ?? 0) || a.localeCompare(b)
  })
  const rows: LeagueShareRow[] = []
  const noChallenge: LeagueShareRow[] = []
  for (const id of ids) {
    const n5 = five.get(id) ?? 0
    const nc = challenge.get(id) ?? 0
    const row: LeagueShareRow = {
      id,
      name: names.get(id) ?? id,
      five_oh: n5,
      challenge: nc,
      five_oh_share: fiveTotal ? n5 / fiveTotal : null,
      challenge_share: challengeTotal ? nc / challengeTotal : null,
    }
    if (nc <= 0) noChallenge.push(row)
    else rows.push(row)
  }
  return {
    five_oh_lists: fiveTotal,
    challenge_lists: challengeTotal,
    unclassified_five_oh: 0,
    unclassified_challenge: 0,
    rows,
    no_challenge: noChallenge,
  }
}

export function useLeagueShare(view: View) {
  const exported = view.block.league_share
  const [fallback, setFallback] = useState<LeagueShare | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (view.source === 'paper' || exported) {
      setFallback(null)
      setError(null)
      return
    }
    const ctrl = new AbortController()
    fetch(`${import.meta.env.BASE_URL}data/appearances.json`, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<AppearancesIndex>
      })
      .then((data) => {
        setFallback(leagueShareFromAppearances(data, view))
        setError(null)
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return
        setError(e instanceof Error ? e.message : String(e))
      })
    return () => ctrl.abort()
  }, [exported, view.source, view.size, view.preset, view.block.window?.since, view.block.window?.until, view.archetypes])

  if (view.source === 'paper') return { data: null, error: null, paper: true }
  return { data: exported ?? fallback, error, paper: false }
}

export function leagueTrophyCounts(share: LeagueShare): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const row of [...share.rows, ...share.no_challenge]) {
    counts[row.id] = row.five_oh
  }
  return counts
}

export function namedLeagueShare(share: LeagueShare, names: Record<string, string>): LeagueShare {
  const rename = (row: LeagueShareRow) => ({ ...row, name: names[row.id] ?? row.name })
  return { ...share, rows: share.rows.map(rename), no_challenge: share.no_challenge.map(rename) }
}

export function filterLeagueShare(share: LeagueShare, query: string, match: (id: string, name: string) => boolean) {
  if (!query.trim()) return share
  return {
    ...share,
    rows: share.rows.filter((row) => match(row.id, row.name)),
    no_challenge: share.no_challenge.filter((row) => match(row.id, row.name)),
  }
}
