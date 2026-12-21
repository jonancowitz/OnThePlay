import type { EliminationTree } from '../features/elim-tree'
import type { EventPlayer } from '../types'

function seat(
  name: string,
  winner: string,
  players: Map<string, EventPlayer>,
): { name: string; deck: string | null; won: boolean } {
  const player = players.get(name)
  return {
    name,
    deck: player?.archetype ?? null,
    won: name === winner,
  }
}

export default function TournamentTree({
  tree,
  players,
}: {
  tree: EliminationTree
  players: EventPlayer[]
}) {
  const byName = new Map(players.map((player) => [player.player, player]))
  const swissNote =
    tree.omittedSwissRounds > 0
      ? ` Drawn from the stored top ${tree.size} rounds. The ${tree.omittedSwissRounds} earlier Swiss ${tree.omittedSwissRounds === 1 ? 'round is' : 'rounds are'} not a tree.`
      : ` Drawn from the stored top ${tree.size} pairings.`

  return (
    <div data-testid="tournament-tree">
      <p className="mb-2 text-xs text-dim">{swissNote.trim()}</p>
      <p className="mb-3 text-[11px] text-dim">Scroll sideways if a round is cut off.</p>
      <div className="overflow-x-auto pb-2">
        <div className="flex min-w-max items-stretch gap-4">
          {tree.rounds.map((round) => (
            <div key={round.round} className="flex w-52 flex-col">
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-dim">{round.label}</p>
              <div className="flex flex-1 flex-col justify-around gap-3">
                {round.matches.map((match) => {
                  const a = seat(match.playerA, match.winner, byName)
                  const b = seat(match.playerB, match.winner, byName)
                  return (
                    <article
                      key={`${match.round}-${match.playerA}-${match.playerB}`}
                      className="rounded-2xl border border-line bg-panel-2/50"
                      data-testid="tree-match"
                    >
                      {[a, b].map((side) => (
                        <div
                          key={side.name}
                          className={`border-b border-line/70 px-3 py-2 last:border-b-0 ${
                            side.won ? 'bg-good/10' : ''
                          }`}
                        >
                          <p className={`text-sm leading-snug ${side.won ? 'font-semibold text-ink' : 'text-dim'}`}>
                            {side.deck ?? side.name}
                          </p>
                          <p className="text-[11px] leading-snug text-dim">{side.name}</p>
                        </div>
                      ))}
                    </article>
                  )
                })}
              </div>
            </div>
          ))}
          <div className="flex w-40 flex-col">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-dim">Champion</p>
            <div className="flex flex-1 items-center">
              <article className="w-full rounded-2xl border border-good/40 bg-good/10 px-3 py-2" data-testid="tree-champion">
                <p className="text-sm font-semibold leading-snug">
                  {byName.get(tree.rounds[tree.rounds.length - 1].matches[0].winner)?.archetype ??
                    tree.rounds[tree.rounds.length - 1].matches[0].winner}
                </p>
                <p className="text-[11px] leading-snug text-dim">{tree.rounds[tree.rounds.length - 1].matches[0].winner}</p>
              </article>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
