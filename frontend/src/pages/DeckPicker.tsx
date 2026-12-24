import { Link, useLocation, useSearchParams } from 'react-router-dom'
import PageAppendix from '../components/PageAppendix'
import Panel from '../components/Panel'
import ScrollHint from '../components/ScrollHint'
import LowSampleBanner from '../features/low-sample-banner'
import {
  DEFAULT_PICKER_WEIGHTS,
  PICKER_PARAM_COPY,
  PICKER_PARAMS,
  PICKER_PRESETS,
  PICKER_SMALL_N,
  PICKER_WEIGHT_MAX,
  parsePickerWeights,
  pickerPriceCurrency,
  rankDecks,
  weightsMatch,
  type PickerParam,
  type PickerWeights,
} from '../features/deck-picker'
import { money, pct } from '../lib'
import type { View } from '../types'

function writeWeights(params: URLSearchParams, weights: PickerWeights) {
  for (const key of PICKER_PARAMS) {
    const query = PICKER_PARAM_COPY[key].query
    if (weights[key] === DEFAULT_PICKER_WEIGHTS[key]) params.delete(query)
    else params.set(query, String(weights[key]))
  }
}

export default function DeckPicker({ data }: { data: View }) {
  const { search } = useLocation()
  const [params, setParams] = useSearchParams()
  const weights = parsePickerWeights(params)
  const hideSmall = params.get('small') !== 'show'
  const currency = pickerPriceCurrency(data.source)

  const setHideSmall = (hide: boolean) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (hide) next.delete('small')
        else next.set('small', 'show')
        return next
      },
      { replace: true },
    )

  const setWeights = (nextWeights: PickerWeights) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        writeWeights(next, nextWeights)
        return next
      },
      { replace: true },
    )

  const setWeight = (key: PickerParam, value: number) => setWeights({ ...weights, [key]: value })

  const big = data.archetypes.filter((a) => a.n >= PICKER_SMALL_N)
  const sampled = hideSmall && big.length > 0 ? big : data.archetypes
  const hidden = data.archetypes.length - sampled.length
  const result = rankDecks(sampled, weights, data.source)
  const activePreset = PICKER_PRESETS.find((preset) => weightsMatch(preset.weights, weights))

  const hideToggle = (
    <label className="flex items-center gap-2 whitespace-nowrap text-xs text-dim">
      <input
        type="checkbox"
        checked={hideSmall}
        onChange={(e) => setHideSmall(e.target.checked)}
        data-testid="picker-hide-small"
        className="accent-accent shrink-0"
      />
      Hide small samples (n &lt; {PICKER_SMALL_N})
      {hideSmall && hidden > 0 ? `: ${hidden} hidden` : ''}
      {hideSmall && big.length === 0 ? ': none qualify' : ''}
    </label>
  )

  return (
    <PageAppendix
      sections={[
        { id: 'section-picker-weights', label: 'Weights' },
        { id: 'section-picker-rank', label: 'Ranked decks' },
      ]}
    >
      <div className="flex flex-col gap-3">
        <LowSampleBanner total={data.archetypes.length} large={big.length} hideSmall={hideSmall} />
        <Panel
          id="section-picker-weights"
          title="Deck picker"
          subtitle="Weight spice, win rate, cost, bad matchups, and matchup flatness. Each metric is scaled against the decks in this view, then averaged by those weights. Time window, event size, and source still choose the data."
          actions={hideToggle}
        >
          <div className="flex flex-col gap-3 px-1">
            <div className="flex flex-wrap gap-1.5" data-testid="picker-presets">
              {PICKER_PRESETS.map((preset) => {
                const active = activePreset?.id === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`picker-preset-${preset.id}`}
                    aria-pressed={active}
                    onClick={() => setWeights(preset.weights)}
                    className={`rounded-full px-2.5 py-1 font-mono text-xs transition-colors ${
                      active ? 'bg-accent font-semibold text-bg' : 'border border-line bg-panel-2 text-dim hover:text-ink'
                    }`}
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {PICKER_PARAMS.map((key) => {
                const copy = PICKER_PARAM_COPY[key]
                return (
                  <label
                    key={key}
                    className="flex flex-col gap-1.5 rounded-2xl border border-line bg-panel-2/70 p-2.5"
                    data-testid={`picker-weight-${key}`}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink">
                        {copy.label}
                      </span>
                      <span className="font-mono text-sm tabular-nums text-accent" data-testid={`picker-weight-value-${key}`}>
                        {weights[key]}
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={PICKER_WEIGHT_MAX}
                      step={1}
                      value={weights[key]}
                      onChange={(e) => setWeight(key, Number(e.target.value))}
                      aria-valuemin={0}
                      aria-valuemax={PICKER_WEIGHT_MAX}
                      aria-valuenow={weights[key]}
                      aria-label={copy.label}
                      data-testid={`picker-slider-${key}`}
                      className="w-full accent-accent"
                    />
                    <span className="text-[11px] leading-snug text-dim">{copy.hint}</span>
                  </label>
                )
              })}
            </div>
            <p className="text-xs text-dim" data-testid="picker-score-note">
              Score is 0–100. Spice uses meta share, win rate uses the published win rate, cost uses the
              representative-75 estimate ({currency === 'tix' ? 'MTGO tix' : 'paper USD'}
              {data.source === 'all' ? ' when Source is All or Paper' : ''}), bad matchups counts top-10
              opponents under 45%, and flatness uses matchup spread. A weight of 0 drops that metric. A
              missing metric scores 0 for that weight, so a thin deck cannot climb on an unpublished win
              rate or matchup sample. If no deck in this view published a weighted metric, that metric is
              left out of the average. Bad matchups stay blank when matchup spread is unpublished. Ties go
              to the higher win rate, then the lower meta share.
            </p>
          </div>
        </Panel>

        <Panel
          id="section-picker-rank"
          title="Ranked decks"
          subtitle={
            result.weightTotal === 0
              ? 'Raise at least one weight to rank decks.'
              : `Showing ${result.ranked.length} of ${sampled.length} archetypes in this view, highest score first.${
                  result.unusedParams.length > 0
                    ? ` ${result.unusedParams.map((key) => PICKER_PARAM_COPY[key].label).join(' and ')} ${
                        result.unusedParams.length === 1 ? 'is' : 'are'
                      } unused here because no deck published ${result.unusedParams.length === 1 ? 'it' : 'them'}.`
                    : ''
                }${
                  result.omittedCount > 0
                    ? ` ${result.omittedCount} ${result.omittedCount === 1 ? 'deck has' : 'decks have'} a missing metric scored as 0.`
                    : ''
                }`
          }
        >
          {result.weightTotal === 0 ? (
            <p className="p-4 text-sm text-dim" data-testid="picker-empty-weights">
              Every weight is 0, so there is no ranking.
            </p>
          ) : result.ranked.length === 0 ? (
            <p className="p-4 text-sm text-dim" data-testid="picker-empty">
              No decks in this view have a published value for the current weights.
            </p>
          ) : (
            <>
              <ScrollHint>Scroll sideways to see every picker column.</ScrollHint>
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="picker-table">
                  <thead>
                    <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-dim">
                      <th className="px-2 py-1.5 font-medium sm:px-3">Rank</th>
                      <th className="px-2 py-1.5 font-medium sm:px-3">Deck</th>
                      <th className="px-2 py-1.5 font-medium sm:px-3">Score</th>
                      <th className="px-2 py-1.5 font-medium sm:px-3">Spice</th>
                      <th className="px-2 py-1.5 font-medium sm:px-3">Win rate</th>
                      <th className="px-2 py-1.5 font-medium sm:px-3">Cost</th>
                      <th className="px-2 py-1.5 font-medium sm:px-3">Bad matchups</th>
                      <th className="px-2 py-1.5 font-medium sm:px-3">Flatness</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.ranked.map((row, index) => {
                      const a = row.archetype
                      const stripe = index % 2 === 1
                      return (
                        <tr
                          key={a.id}
                          data-testid={`picker-row-${a.id}`}
                          data-rank={index + 1}
                          className={`border-b border-line/60 hover:bg-panel-2/60 ${stripe ? 'bg-panel-2/70' : ''}`}
                        >
                          <td className="px-2 py-1.5 font-mono tabular-nums text-dim sm:px-3">{index + 1}</td>
                          <td className="px-2 py-1.5 sm:px-3">
                            <Link
                              to={{ pathname: `/archetype/${a.id}`, search }}
                              className="font-medium text-accent hover:underline"
                            >
                              {a.name}
                            </Link>
                          </td>
                          <td className="px-2 py-1.5 sm:px-3">
                            <div className="flex min-w-[7.5rem] items-center gap-2">
                              <span className="w-10 font-mono tabular-nums text-ink" data-testid={`picker-score-${a.id}`}>
                                {row.score.toFixed(1)}
                              </span>
                              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
                                <span
                                  className="block h-full rounded-full bg-accent"
                                  style={{ width: `${Math.max(0, Math.min(100, row.score))}%` }}
                                />
                              </span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 font-mono tabular-nums sm:px-3">
                            {pct(a.meta_share)}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 font-mono tabular-nums sm:px-3">
                            {a.win_rate === null ? <span className="text-dim">–</span> : pct(a.win_rate)}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 font-mono tabular-nums sm:px-3">
                            {data.source === 'all' ? (
                              <span>
                                {money(a.price_usd, 'usd')}
                                <span className="ml-1 text-xs text-dim">· {money(a.price_tix, 'tix')}</span>
                              </span>
                            ) : (
                              money(row.price, currency)
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 font-mono tabular-nums sm:px-3">
                            {a.matchup_stdev === null ? (
                              <span className="text-dim">–</span>
                            ) : (
                              <>
                                {a.bad_matchups_45}
                                <span className="ml-1 text-xs text-dim">({a.bad_matchups_40} &lt;40%)</span>
                              </>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 font-mono tabular-nums sm:px-3">
                            {a.matchup_stdev === null ? (
                              <span className="text-dim">–</span>
                            ) : (
                              <span>
                                {pct(a.matchup_stdev)}
                                <span className="ml-1 text-xs text-dim">
                                  {a.matchup_stdev > 0.1 ? 'Polarized' : 'Flat'}
                                </span>
                              </span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {result.skipped.length > 0 && (
            <p className="mt-2 px-3 text-xs text-dim" data-testid="picker-skipped">
              Left out {result.skipped.length} {result.skipped.length === 1 ? 'deck' : 'decks'} with no
              published weighted metric:{' '}
              {result.skipped.map((row) => `${row.name} (${row.reason})`).join(', ')}.
            </p>
          )}
        </Panel>
      </div>
    </PageAppendix>
  )
}
