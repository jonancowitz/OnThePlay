/**
 * Feature: low-sample banner
 * Warns when the current view has no archetype with n >= 100, or when the
 * hide-small filter cannot hide anything.
 * Remove: delete this file and the banner in Overview.tsx.
 */

export default function LowSampleBanner({
  total,
  large,
  hideSmall,
}: {
  total: number
  large: number
  hideSmall: boolean
}) {
  if (total === 0) return null
  if (large > 0 && !(hideSmall && large === total)) return null
  if (large === total) return null
  const allSmall = large === 0
  return (
    <div
      role="status"
      data-testid="low-sample-banner"
      className="rounded-2xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-ink"
    >
      {allSmall
        ? `Every archetype in this view has fewer than 100 games. Win rates and tiers are noisy; treat this as a sketch of the field.`
        : `${total - large} archetypes have fewer than 100 games.`}
    </div>
  )
}
