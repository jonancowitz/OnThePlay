// Copies the analytics pipeline output (../analytics/out/last_*.json and
// ../analytics/names/display_names.json) into
// public/data/, which is what the app serves. The pipeline is the only source of
// served data; nothing in the frontend generates it.
import { copyFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = join(root, '..', 'analytics', 'out')
const to = join(root, 'public', 'data')
mkdirSync(to, { recursive: true })
for (const preset of ['last_7d', 'last_14d', 'last_30d', 'last_60d']) {
  for (const suffix of ['', '_mtgo', '_paper']) {
    const name = `${preset}${suffix}.json`
    copyFileSync(join(from, name), join(to, name))
    console.log('synced', name)
  }
}

copyFileSync(join(from, 'events.json'), join(to, 'events.json'))
copyFileSync(join(from, 'weekly.json'), join(to, 'weekly.json'))
console.log('synced weekly')
copyFileSync(join(from, 'card_images.json'), join(to, 'card_images.json'))
copyFileSync(join(from, 'appearances.json'), join(to, 'appearances.json'))
const eventsFrom = join(from, 'events')
const eventsTo = join(to, 'events')
rmSync(eventsTo, { recursive: true, force: true })
mkdirSync(eventsTo, { recursive: true })
for (const name of readdirSync(eventsFrom)) {
  if (name.endsWith('.json')) copyFileSync(join(eventsFrom, name), join(eventsTo, name))
}
console.log('synced events')

// Melee display labels (weekly job), keyed by archetype slug; same label for every window.
copyFileSync(join(root, '..', 'analytics', 'names', 'display_names.json'), join(to, 'display_names.json'))
console.log('synced display_names')
