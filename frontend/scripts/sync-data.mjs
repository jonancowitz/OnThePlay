// Copies the analytics pipeline output (../analytics/out/last_*.json and
// ../analytics/names/display_names.json) into
// public/data/, which is what the app serves. The pipeline is the only source of
// served data; nothing in the frontend generates it.
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = join(root, '..', 'analytics', 'out')
const to = join(root, 'public', 'data')
mkdirSync(to, { recursive: true })
for (const preset of ['last_7d', 'last_14d', 'last_30d', 'last_60d']) {
  copyFileSync(join(from, `${preset}.json`), join(to, `${preset}.json`))
  console.log('synced', preset)
}

// Melee display labels (weekly job), keyed by archetype slug; same label for every window.
copyFileSync(join(root, '..', 'analytics', 'names', 'display_names.json'), join(to, 'display_names.json'))
console.log('synced display_names')
