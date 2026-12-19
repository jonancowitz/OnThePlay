/**
 * Feature: unique display names
 * When two archetypes share a Melee label, append the rule name so tables,
 * charts, and matrices stay distinguishable.
 * Remove: delete this file and stop calling uniqueDisplayNames().
 */

export function uniqueDisplayNames<T extends { id: string; name: string; rule_name?: string }>(rows: T[]): T[] {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.name, (counts.get(row.name) ?? 0) + 1)
  return rows.map((row) => {
    if ((counts.get(row.name) ?? 0) < 2) return row
    const tag = row.rule_name && row.rule_name !== row.name ? row.rule_name : row.id
    return { ...row, name: `${row.name} (${tag})` }
  })
}
