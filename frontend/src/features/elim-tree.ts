/**
 * Rebuild a single-elimination bracket from stored pairings.
 * Swiss rounds are not a tree. Missing pairing rows, draws, or winners that
 * do not advance are left out; nothing is invented.
 */
import type { EventPairing } from '../types'

export interface TreeMatch {
  round: number
  playerA: string
  playerB: string
  winner: string
}

export interface TreeRound {
  round: number
  label: string
  matches: TreeMatch[]
}

export interface EliminationTree {
  size: number
  rounds: TreeRound[]
  omittedSwissRounds: number
}

export interface TreeCheck {
  tree: EliminationTree | null
  reason: string | null
}

function roundLabel(playersInRound: number): string {
  if (playersInRound === 2) return 'Final'
  if (playersInRound === 4) return 'Semifinals'
  if (playersInRound === 8) return 'Quarterfinals'
  if (playersInRound === 16) return 'Round of 16'
  return `Round of ${playersInRound}`
}

function groupByRound(pairings: EventPairing[]): Map<number, EventPairing[]> {
  const rounds = new Map<number, EventPairing[]>()
  for (const pairing of pairings) {
    const list = rounds.get(pairing.round) ?? []
    list.push(pairing)
    rounds.set(pairing.round, list)
  }
  return rounds
}

function asMatch(pairing: EventPairing): TreeMatch | null {
  if (!pairing.player_a || !pairing.player_b || pairing.is_draw || !pairing.winner) return null
  if (pairing.winner !== pairing.player_a && pairing.winner !== pairing.player_b) return null
  return {
    round: pairing.round,
    playerA: pairing.player_a,
    playerB: pairing.player_b,
    winner: pairing.winner,
  }
}

function uniquePlayers(matches: TreeMatch[]): Set<string> | null {
  const seen = new Set<string>()
  for (const match of matches) {
    if (seen.has(match.playerA) || seen.has(match.playerB)) return null
    seen.add(match.playerA)
    seen.add(match.playerB)
  }
  return seen
}

function orderFeeders(prev: TreeMatch[], next: TreeMatch[]): TreeMatch[] | null {
  const byWinner = new Map<string, TreeMatch>()
  for (const match of prev) byWinner.set(match.winner, match)
  const ordered: TreeMatch[] = []
  const used = new Set<TreeMatch>()
  for (const match of next) {
    const feedA = byWinner.get(match.playerA)
    const feedB = byWinner.get(match.playerB)
    if (!feedA || !feedB || feedA === feedB || used.has(feedA) || used.has(feedB)) return null
    ordered.push(feedA, feedB)
    used.add(feedA)
    used.add(feedB)
  }
  return ordered.length === prev.length ? ordered : null
}

export function checkEliminationTree(pairings: EventPairing[] | undefined, matchCount = 0): TreeCheck {
  const rows = pairings ?? []
  if (rows.length === 0) {
    if (matchCount > 0) {
      return {
        tree: null,
        reason: `This event recorded ${matchCount} matches, but the page data has no pairing rows, so a bracket cannot be drawn.`,
      }
    }
    return { tree: null, reason: 'This event stored no round pairings, so a bracket cannot be drawn.' }
  }

  const grouped = groupByRound(rows)
  const roundNumbers = [...grouped.keys()].sort((a, b) => a - b)
  const lastRound = roundNumbers[roundNumbers.length - 1]
  const lastRows = grouped.get(lastRound) ?? []
  if (lastRows.length !== 1) {
    return {
      tree: null,
      reason: `The last stored round has ${lastRows.length} matches, not a single final, so these pairings are not a single-elimination tree.`,
    }
  }

  const tailRounds: number[] = [lastRound]
  let expected = 2
  for (let i = roundNumbers.length - 2; i >= 0; i -= 1) {
    const round = roundNumbers[i]
    const count = grouped.get(round)?.length ?? 0
    if (count !== expected) break
    tailRounds.unshift(round)
    expected *= 2
  }
  if (tailRounds.length < 2) {
    return {
      tree: null,
      reason: 'Only a final is stored, without the earlier elimination rounds needed to draw a tree.',
    }
  }

  const parsedRounds: TreeMatch[][] = []
  for (const round of tailRounds) {
    const matches: TreeMatch[] = []
    for (const pairing of grouped.get(round) ?? []) {
      const match = asMatch(pairing)
      if (!match) {
        return {
          tree: null,
          reason: `Round ${round} is missing a player name, a winner, or has a draw, so a bracket cannot be drawn from the stored rows.`,
        }
      }
      matches.push(match)
    }
    if (!uniquePlayers(matches)) {
      return {
        tree: null,
        reason: `Round ${round} lists the same player in two matches, so a bracket cannot be drawn.`,
      }
    }
    parsedRounds.push(matches)
  }

  const ordered: TreeMatch[][] = Array.from({ length: parsedRounds.length }, () => [])
  ordered[ordered.length - 1] = parsedRounds[parsedRounds.length - 1]
  for (let i = parsedRounds.length - 2; i >= 0; i -= 1) {
    const feeders = orderFeeders(parsedRounds[i], ordered[i + 1])
    if (!feeders) {
      return {
        tree: null,
        reason: `Winners of round ${tailRounds[i]} do not match the players of round ${tailRounds[i + 1]}, so a tree cannot be drawn without inventing pairings.`,
      }
    }
    ordered[i] = feeders
  }

  const size = ordered[0].length * 2
  const omittedSwissRounds = roundNumbers.length - tailRounds.length
  return {
    tree: {
      size,
      omittedSwissRounds,
      rounds: ordered.map((matches, index) => ({
        round: tailRounds[index],
        label: roundLabel(matches.length * 2),
        matches,
      })),
    },
    reason: null,
  }
}

export function buildEliminationTree(pairings: EventPairing[] | undefined, matchCount = 0): EliminationTree | null {
  return checkEliminationTree(pairings, matchCount).tree
}
