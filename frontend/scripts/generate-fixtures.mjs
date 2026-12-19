// Deterministic generator for the placeholder JSON in public/data/.
// Fixtures stand in until the analytics pipeline writes real files to the same paths.
// Run: npm run fixtures
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data')
const GENERATED_AT = '2026-12-18T12:00:00Z'

function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function wilson(k, n, z = 1.96) {
  if (n === 0) return { lo: 0, hi: 1 }
  const p = k / n
  const d = 1 + (z * z) / n
  const c = p + (z * z) / (2 * n)
  const m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return { lo: Math.max(0, (c - m) / d), hi: Math.min(1, (c + m) / d) }
}
const r3 = (x) => Math.round(x * 1000) / 1000
const r4 = (x) => Math.round(x * 10000) / 10000

const ARCH = [
  { id: 'kuldotha-red', name: 'Kuldotha Red', color: 'R', share: 0.2 },
  { id: 'affinity', name: 'Affinity', color: 'U', share: 0.15 },
  { id: 'grixis-affinity', name: 'Grixis Affinity', color: 'UBR', share: 0.11 },
  { id: 'broodscale', name: 'Broodscale', color: 'BG', share: 0.09 },
  { id: 'mono-blue-faeries', name: 'Mono-Blue Faeries', color: 'U', share: 0.14 },
  { id: 'jund-wildfire', name: 'Jund Wildfire', color: 'BRG', share: 0.12 },
  { id: 'caw-gates', name: 'Caw-Gates', color: 'WU', share: 0.15 },
  { id: 'bogles', name: 'Bogles', color: 'GW', share: 0.04 },
]

// P[i][j] = win probability of ARCH[i] against ARCH[j], upper triangle only.
const UPPER = {
  0: [null, 0.44, 0.47, 0.58, 0.54, 0.6, 0.52, 0.38],
  1: [null, null, 0.53, 0.55, 0.48, 0.56, 0.5, 0.42],
  2: [null, null, null, 0.51, 0.46, 0.52, 0.49, 0.47],
  3: [null, null, null, null, 0.43, 0.46, 0.55, 0.62],
  4: [null, null, null, null, null, 0.52, 0.47, 0.57],
  5: [null, null, null, null, null, null, 0.45, 0.54],
  6: [null, null, null, null, null, null, null, 0.55],
}

const WINDOW_DAYS = { last_7d: 7, last_14d: 14, last_30d: 30, last_60d: 60 }
const AS_OF = Date.UTC(2026, 11, 17)
const LARGE_SHARE_SHIFT = [0.01, 0.02, -0.01, 0.01, 0.02, -0.02, -0.02, 0.01]

const PRESETS = [
  { preset: 'last_7d', seed: 7, total: 520, shareShift: [0.02, -0.01, 0.01, 0.01, -0.01, 0, -0.02, 0.01], pShift: 0.015 },
  { preset: 'last_14d', seed: 14, total: 1100, shareShift: [0.01, -0.01, 0.01, 0, -0.01, 0.01, -0.01, 0], pShift: 0.01 },
  { preset: 'last_30d', seed: 30, total: 1900, shareShift: [0, 0, 0, 0, 0, 0, 0, 0], pShift: 0 },
  { preset: 'last_60d', seed: 60, total: 3400, shareShift: [-0.02, 0.01, 0, -0.01, 0.02, 0.01, 0, -0.022], pShift: -0.01 },
]

const card = (name, quantity) => ({
  name,
  quantity,
  image_uri: `https://api.scryfall.com/cards/named?format=image&version=normal&exact=${encodeURIComponent(name)}`,
})
const parse = (txt) =>
  txt
    .trim()
    .split('\n')
    .map((l) => {
      const m = l.trim().match(/^(\d+)\s+(.+)$/)
      return card(m[2], Number(m[1]))
    })

const LISTS = {
  'kuldotha-red': {
    main: `4 Lightning Bolt
4 Chain Lightning
4 Burst Lightning
4 Kuldotha Rebirth
4 Goblin Bushwhacker
4 Goblin Blast-Runner
3 Fireblast
4 Skred
4 Mutagenic Growth
3 Goblin Sledder
4 Experimental Synthesizer
2 Rite of Flame
16 Mountain`,
    side: `3 Smash to Smithereens
3 Pyroblast
3 Electrickery
2 Flame Slash
2 Dust to Dust
2 Dragon's Claw`,
  },
  affinity: {
    main: `4 Myr Enforcer
4 Frenzied Goblin
4 Thoughtcast
4 Fall of the Thran
4 Atog
4 Galvanic Blast
4 Refurbished Familiar
4 Bonesplitter
4 Springleaf Drum
4 Ichor Wellspring
4 Ancient Den
5 Island
3 Seat of the Synod
4 Vault of Whispers
4 Great Furnace`,
    side: `3 Hydroblast
3 Dispel
3 Smash to Smithereens
2 Annul
2 Krark-Clan Shaman
2 Electrickery`,
  },
  'grixis-affinity': {
    main: `4 Myr Enforcer
4 Thoughtcast
4 Atog
4 Galvanic Blast
4 Refurbished Familiar
4 Bonesplitter
4 Springleaf Drum
4 Cranial Plating
3 Gurmag Angler
2 Ichor Wellspring
4 Vault of Whispers
4 Great Furnace
4 Seat of the Synod
3 Island
3 Swamp
3 Mountain
2 Tree of Tales`,
    side: `3 Hydroblast
3 Smash to Smithereens
3 Duress
2 Dispel
2 Electrickery
2 Pestilence`,
  },
  broodscale: {
    main: `4 Broodscale
4 Blood Fountain
4 Ruthless Sniper
4 Eldrazi Scion
4 Vampire Gourmand
4 Sprout Swarm
4 Deadly Dispute
4 Lotleth Giant
4 Rancor
4 Troll of Khazad-dum
4 Lead the Stampede
4 Swamp
4 Forest
4 Blossoming Sands
4 Jungle Hollow`,
    side: `3 Nature's Claim
3 Gurmag Angler
3 Pestilence
2 Duress
2 Crypt Rats
2 Gleeful Sabotage`,
  },
  'mono-blue-faeries': {
    main: `4 Spellstutter Sprite
4 Faerie Seer
4 Ninja of the Deep Hours
4 Mulldrifter
4 Counterspell
4 Exclude
4 Mana Leak
4 Brainstorm
4 Ponder
4 Preordain
4 Snuff Out
2 Vapor Snag
4 Faerie Miscreant
2 Faerie Macabre
2 Peek
6 Island`,
    side: `3 Hydroblast
3 Annul
3 Deep Analysis
2 Dispel
2 Echoing Truth
2 Pestilence`,
  },
  'jund-wildfire': {
    main: `4 Wildfire Eternal
4 Lightning Bolt
4 Chainer's Edict
4 Gurmag Angler
4 Roiling Vortex
4 Kuldotha Phoenix
4 Cast Down
4 Counterflux
4 Mulldrifter
4 Rancor
4 Bone Shards
4 Terramorphic Expanse
4 Blood Crypt
4 Stomping Ground
4 Overgrown Tomb`,
    side: `3 Nature's Claim
3 Smash to Smithereens
3 Duress
2 Pestilence
2 Crypt Rats
2 Electrickery`,
  },
  'caw-gates': {
    main: `4 Squadron Hawk
4 Kor Skyfisher
4 Mulldrifter
4 Guardian of the Guildpact
4 Journey to Nowhere
4 Prismatic Strands
4 Counterspell
4 Brainstorm
4 Ponder
4 Preordain
4 Selesnya Guildgate
4 Azorius Guildgate
4 Orzhov Guildgate
4 Plains
4 Island`,
    side: `3 Hydroblast
3 Dust to Dust
3 Rest in Peace
2 Pestilence
2 Disenchant
2 Circle of Protection: Red`,
  },
  bogles: {
    main: `4 Slippery Bogle
4 Gladecover Scout
4 Ethereal Armor
4 Rancor
4 Armadillo Cloak
4 Sheltering Light
4 Vines of Vastwood
4 Mutagenic Growth
4 Utility Knife
4 Daybreak Coronet
4 Winged Shepherd
2 Cloudshift
5 Forest
3 Plains
3 Sunpetal Grove
3 Temple Garden`,
    side: `3 Dust to Dust
3 Nature's Claim
3 Disenchant
2 Gods Willing
2 Rest in Peace
2 Circle of Protection: Red`,
  },
}

const FLEX = {
  'kuldotha-red': [
    ['Lightning Bolt', 'main', [0.04, 0.05, 0.1, 0.2, 0.61], -0.02],
    ['Fireblast', 'main', [0.12, 0.1, 0.2, 0.5, 0.08], 0.015],
    ['Pyroblast', 'side', [0.15, 0.2, 0.3, 0.3, 0.05], 0.0],
  ],
  affinity: [
    ['Galvanic Blast', 'main', [0.05, 0.06, 0.14, 0.22, 0.53], 0.01],
    ['Hydroblast', 'side', [0.2, 0.15, 0.25, 0.35, 0.05], -0.01],
  ],
  'grixis-affinity': [
    ['Gurmag Angler', 'main', [0.07, 0.1, 0.18, 0.45, 0.2], 0.02],
    ['Duress', 'side', [0.2, 0.15, 0.2, 0.4, 0.05], -0.015],
  ],
  broodscale: [
    ['Troll of Khazad-dum', 'main', [0.06, 0.1, 0.15, 0.25, 0.44], 0.0],
    ['Pestilence', 'side', [0.3, 0.2, 0.2, 0.25, 0.05], 0.02],
  ],
  'mono-blue-faeries': [
    ['Counterspell', 'main', [0.03, 0.05, 0.12, 0.2, 0.6], 0.01],
    ['Vapor Snag', 'main', [0.3, 0.1, 0.4, 0.15, 0.05], -0.02],
  ],
  'jund-wildfire': [
    ['Counterflux', 'main', [0.08, 0.1, 0.12, 0.2, 0.5], -0.01],
    ['Electrickery', 'side', [0.25, 0.1, 0.3, 0.3, 0.05], 0.02],
  ],
  'caw-gates': [
    ['Prismatic Strands', 'main', [0.04, 0.08, 0.14, 0.24, 0.5], 0.015],
    ['Rest in Peace', 'side', [0.3, 0.1, 0.35, 0.2, 0.05], 0.0],
  ],
  bogles: [
    ['Utility Knife', 'main', [0.1, 0.15, 0.25, 0.2, 0.3], 0.0],
    ['Dust to Dust', 'side', [0.25, 0.15, 0.4, 0.15, 0.05], 0.02],
  ],
}

function cell(w, l, d) {
  const dec = w + l
  const wr = dec ? w / dec : 0.5
  const { lo, hi } = wilson(w, dec)
  return { wins: w, losses: l, draws: d, n: w + l + d, win_rate: r3(wr), ci_low: r3(lo), ci_high: r3(hi) }
}

function buildArchetypes({ seed, total, shareShift, pShift }) {
  const rand = rng(seed * 7919)
  let shares = ARCH.map((a, i) => Math.max(0.02, a.share + shareShift[i]))
  const sum = shares.reduce((s, x) => s + x, 0)
  shares = shares.map((s) => s / sum)
  const k = ARCH.length

  const rec = Array.from({ length: k }, () => Array.from({ length: k }, () => null))
  for (let i = 0; i < k; i++) {
    for (let j = i; j < k; j++) {
      const mirror = i === j
      const expected = (mirror ? 1 : 2) * shares[i] * shares[j] * total
      const n = Math.max(2, Math.round(expected * (0.85 + rand() * 0.3)))
      const p = mirror ? 0.5 : Math.min(0.9, Math.max(0.1, 0.5 + (UPPER[i][j] - 0.5) * 1.5 + pShift * (i % 2 ? -1 : 1) + (rand() - 0.5) * 0.04))
      let w = 0
      let l = 0
      let d = 0
      for (let g = 0; g < n; g++) {
        if (rand() < 0.025) d++
        else if (rand() < p) w++
        else l++
      }
      if (mirror) {
        const half = Math.floor((w + l) / 2)
        rec[i][i] = { w: half, l: w + l - half, d }
      } else {
        rec[i][j] = { w, l, d }
        rec[j][i] = { w: l, l: w, d }
      }
    }
  }

  const archetypes = ARCH.map((a, i) => {
    let W = 0
    let L = 0
    let D = 0
    const matchups = {}
    const rates = []
    for (let j = 0; j < k; j++) {
      const r = rec[i][j]
      const c = cell(r.w, r.l, r.d)
      matchups[ARCH[j].id] = c
      if (j !== i) {
        W += r.w
        L += r.l
        D += r.d
        if (c.n >= 15) rates.push(c.win_rate)
      }
    }
    const overall = cell(W, L, D)
    let ev = 0
    let norm = 0
    for (let j = 0; j < k; j++) {
      if (j === i) continue
      ev += shares[j] * matchups[ARCH[j].id].win_rate
      norm += shares[j]
    }
    const mean = rates.reduce((s, x) => s + x, 0) / (rates.length || 1)
    const sd = rates.length ? Math.sqrt(rates.reduce((s, x) => s + (x - mean) ** 2, 0) / rates.length) : 0

    const flex_slots = FLEX[a.id].map(([cardName, board, weights, delta]) => {
      const copies = {}
      weights.forEach((wt, c) => {
        const n = Math.max(3, Math.round(overall.n * wt * (0.9 + rand() * 0.2) / 6))
        const trend = (c - 2) * delta
        const p = Math.min(0.85, Math.max(0.15, overall.win_rate + trend + (rand() - 0.5) * 0.05))
        const wins = Math.round(n * p)
        const ci = wilson(wins, n)
        copies[String(c)] = { n, win_rate: r3(wins / n), ci_low: r3(ci.lo), ci_high: r3(ci.hi) }
      })
      return { card: cardName, board, copies }
    })

    const list = LISTS[a.id]
    const main = parse(list.main)
    const side = parse(list.side)
    const sumQ = (xs) => xs.reduce((s, c) => s + c.quantity, 0)
    if (sumQ(main) !== 60 || sumQ(side) !== 15) {
      throw new Error(`${a.id}: list sizes ${sumQ(main)}/${sumQ(side)}`)
    }

    return {
      id: a.id,
      name: a.name,
      color_identity: a.color,
      meta_share: r4(shares[i]),
      wins: W,
      losses: L,
      draws: D,
      n: overall.n,
      win_rate: overall.win_rate,
      ci_low: overall.ci_low,
      ci_high: overall.ci_high,
      ev: r3(ev / norm),
      bad_matchups_45: rates.filter((x) => x < 0.45).length,
      bad_matchups_40: rates.filter((x) => x < 0.4).length,
      matchup_stdev: r3(sd),
      matchups,
      flex_slots,
      representative_list: { mainboard: main, sideboard: side },
    }
  })

  return archetypes
}

function isoDate(ms) {
  return new Date(ms).toISOString().slice(0, 10)
}

function block({ preset, seed, total, shareShift, pShift }, minPlayers, empty = false) {
  const archetypes = empty ? [] : buildArchetypes({ seed, total, shareShift, pShift })
  const decks = empty ? 0 : Math.round(total / 3.4)
  return {
    window: { since: isoDate(AS_OF - (WINDOW_DAYS[preset] - 1) * 86400000), until: isoDate(AS_OF), min_players: minPlayers },
    tournaments: empty ? 0 : Math.max(1, Math.round(decks / (minPlayers ? Math.min(minPlayers, 70) : 24))),
    total_decks: decks,
    unclassified_share: empty ? 0 : r4(minPlayers ? 0.031 : 0.047),
    archetypes,
  }
}

// Share of a window's matches played at events with at least N players, and how
// strongly the field skews toward the large-event meta.
const MIN_PLAYER_STEPS = { 16: [0.8, 0.3], 32: [0.55, 0.6], 64: [0.3, 1], 128: [0.14, 1.4], 256: [0.06, 1.8] }
const MIN_BLOCK_MATCHES = 60

function sizeBlock(p, minPlayers) {
  const [fraction, skew] = MIN_PLAYER_STEPS[minPlayers]
  const total = Math.round(p.total * fraction)
  if (total < MIN_BLOCK_MATCHES) return block({ ...p, total: 0 }, minPlayers, true)
  return block(
    {
      ...p,
      seed: p.seed * (minPlayers === 64 ? 13 : minPlayers),
      total,
      shareShift: p.shareShift.map((x, i) => x + LARGE_SHARE_SHIFT[i] * skew),
      pShift: p.pShift + 0.01 * skew,
    },
    minPlayers,
  )
}

function build(p) {
  const top = block(p, null)
  const blocks = {}
  for (const n of [16, 32, 64, 128, 256]) blocks[String(n)] = sizeBlock(p, n)
  const out = { format: 'pauper', preset: p.preset, generated_at: GENERATED_AT, ...top, large_events: blocks['64'], min_players_blocks: blocks }
  return out
}

mkdirSync(OUT, { recursive: true })
for (const p of PRESETS) {
  writeFileSync(join(OUT, `${p.preset}.json`), JSON.stringify(build(p), null, 1) + '\n')
  console.log('wrote', p.preset)
}
