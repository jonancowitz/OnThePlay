import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  CartesianGrid,
  Cell,
  ErrorBar,
  LabelList,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts'
import { hasRate, pct, winRateWithCi } from '../lib'
import { THEME } from '../theme'
import type { Archetype } from '../types'

type Quadrant = 'tier1' | 'under' | 'over' | 'fringe'
const QUAD_COLOR: Record<Quadrant, string> = {
  tier1: THEME.good,
  under: THEME.under,
  over: THEME.bad,
  fringe: THEME.dim,
}

interface Point {
  id: string
  name: string
  x: number
  y: number
  err: [number, number]
  quad: Quadrant
  src: Archetype
}

interface LabelPlace {
  dx: number
  dy: number
  left: boolean
  lines: string[]
  extra?: boolean
}

interface Box {
  l: number
  t: number
  r: number
  b: number
}

function TooltipBody({ active, payload }: TooltipContentProps) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload as Point
  return (
    <div className="rounded-2xl border border-line bg-bg/95 px-3 py-2 text-xs shadow-xl">
      <div className="mb-1 text-sm font-semibold">{p.name}</div>
      <div>Meta share: {pct(p.src.meta_share)}</div>
      <div>Win rate: {winRateWithCi(p.src)}</div>
      <div>95% CI: {pct(p.src.ci_low)} to {pct(p.src.ci_high)}</div>
      <div>n = {p.src.n}</div>
    </div>
  )
}

const HOVER_COLOR = THEME.accent
const Y_PAD = 2

type DotProps = { cx?: number; cy?: number; fill?: string; payload?: Point }

function Dot({ cx = 0, cy = 0, fill, payload }: DotProps) {
  return (
    <g data-point-id={payload?.id}>
      <circle cx={cx} cy={cy} r={11} fill="transparent" />
      <rect className="scatter-mark" x={cx - 4} y={cy - 4} width={8} height={8} fill={fill} />
    </g>
  )
}

function HoverDot({ cx = 0, cy = 0 }: DotProps) {
  return <rect x={cx - 6} y={cy - 6} width={12} height={12} fill={HOVER_COLOR} stroke="#fff" strokeWidth={1.5} style={{ pointerEvents: 'none' }} />
}

function overlaps(a: Box, b: Box, pad = 2) {
  return a.l < b.r + pad && a.r + pad > b.l && a.t < b.b + pad && a.b + pad > b.t
}

function stemObstacles(svg: SVGSVGElement, origin: DOMRect): Box[] {
  const boxes: Box[] = []
  for (const line of svg.querySelectorAll('.recharts-errorBar line')) {
    const box = screenBox(line, origin)
    const vertical = box.b - box.t >= box.r - box.l
    if (vertical) {
      const x = (box.l + box.r) / 2
      boxes.push({ l: x - 7, t: box.t - 2, r: x + 7, b: box.b + 2 })
    } else {
      const y = (box.t + box.b) / 2
      boxes.push({ l: box.l - 2, t: y - 5, r: box.r + 2, b: y + 5 })
    }
  }
  return boxes
}

function markObstacles(svg: SVGSVGElement, origin: DOMRect): Box[] {
  const boxes: Box[] = []
  for (const mark of svg.querySelectorAll('[data-point-id] .scatter-mark')) {
    const box = screenBox(mark, origin)
    boxes.push({ l: box.l - 6, t: box.t - 6, r: box.r + 6, b: box.b + 6 })
  }
  return boxes
}

function fittedDomain(points: Point[]) {
  const yLows = points.flatMap((p) => [p.y, p.y - p.err[0]])
  const yHighs = points.flatMap((p) => [p.y, p.y + p.err[1]])
  const yMin = Math.max(0, Math.floor(Math.min(...yLows, 45) / 5) * 5 - 5)
  const peak = Math.max(...yHighs, 50)
  const yMax = Math.min(100, Math.ceil(peak + Y_PAD))
  return { yMin, yMax: Math.max(yMax, yMin + 10) }
}

function axisTicks(yMin: number, yMax: number) {
  const start = Math.ceil(yMin / 5) * 5
  const ticks: number[] = []
  for (let v = start; v <= yMax; v += 5) ticks.push(v)
  if (!ticks.includes(yMin)) ticks.unshift(yMin)
  if (!ticks.includes(yMax)) ticks.push(yMax)
  return ticks
}

function screenBox(el: Element, origin: DOMRect): Box {
  const box = el.getBoundingClientRect()
  return { l: box.left - origin.left, t: box.top - origin.top, r: box.right - origin.left, b: box.bottom - origin.top }
}

function measureLine(name: string, fontSize: number) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return name.length * fontSize * 0.62
  ctx.font = `${fontSize}px Inter, ui-sans-serif, system-ui, sans-serif`
  return Math.ceil(ctx.measureText(name).width) + 8
}

function wrapName(name: string): string[] | null {
  const parts = name.split(' ')
  if (parts.length < 2) return null
  let best: string[] | null = null
  let bestWidth = Infinity
  for (let i = 1; i < parts.length; i++) {
    const lines = [parts.slice(0, i).join(' '), parts.slice(i).join(' ')]
    const width = Math.max(lines[0].length, lines[1].length)
    if (width < bestWidth) {
      best = lines
      bestWidth = width
    }
  }
  return best
}

function measureLabel(lines: string[], fontSize: number) {
  return {
    width: Math.max(...lines.map((line) => measureLine(line, fontSize))),
    height: lines.length * (fontSize + 2) + 4,
  }
}

interface Leader {
  x1: number
  y1: number
  x2: number
  y2: number
}

function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
}

function segmentsCross(a: Leader, b: Leader) {
  const d1 = orient(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1)
  const d2 = orient(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2)
  const d3 = orient(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1)
  const d4 = orient(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2)
  return d1 * d2 < 0 && d3 * d4 < 0
}

function segmentHitsBox(line: Leader, box: Box) {
  const inside = (x: number, y: number) => x >= box.l && x <= box.r && y >= box.t && y <= box.b
  if (inside(line.x1, line.y1) || inside(line.x2, line.y2)) return true
  const edges: Leader[] = [
    { x1: box.l, y1: box.t, x2: box.r, y2: box.t },
    { x1: box.r, y1: box.t, x2: box.r, y2: box.b },
    { x1: box.r, y1: box.b, x2: box.l, y2: box.b },
    { x1: box.l, y1: box.b, x2: box.l, y2: box.t },
  ]
  return edges.some((edge) => segmentsCross(line, edge))
}

function labelBox(cx: number, cy: number, dx: number, dy: number, left: boolean, width: number, height: number, lines = 1): Box {
  const x = cx + dx
  const y = cy + dy
  const bottom = y + 3 + (lines - 1) * 13
  return left
    ? { l: x - width, t: y - height + 2 + (lines - 1) * 13, r: x, b: bottom }
    : { l: x, t: y - height + 2 + (lines - 1) * 13, r: x + width, b: bottom }
}

function leaderFor(cx: number, cy: number, box: Box, left: boolean): Leader {
  const anchorX = left ? box.r + 3 : box.l - 3
  const anchorY = (box.t + box.b) / 2
  const vx = anchorX - cx
  const vy = anchorY - cy
  const len = Math.hypot(vx, vy) || 1
  return { x1: cx + (vx / len) * 7, y1: cy + (vy / len) * 7, x2: anchorX, y2: anchorY }
}

function distToSegment(px: number, py: number, line: Leader) {
  const vx = line.x2 - line.x1
  const vy = line.y2 - line.y1
  const len2 = vx * vx + vy * vy || 1
  const t = Math.max(0, Math.min(1, ((px - line.x1) * vx + (py - line.y1) * vy) / len2))
  return Math.hypot(px - (line.x1 + t * vx), py - (line.y1 + t * vy))
}

function extraSlots(): [number, number, boolean][] {
  const out: [number, number, boolean][] = []
  const seen = new Set<string>()
  const add = (dx: number, dy: number, left: boolean) => {
    const key = `${dx},${dy},${left ? 1 : 0}`
    if (seen.has(key)) return
    seen.add(key)
    out.push([dx, dy, left])
  }
  for (const dist of [56, 70, 84, 98]) {
    for (let deg = 0; deg < 360; deg += 20) {
      const rad = (deg * Math.PI) / 180
      const dx = Math.round(Math.cos(rad) * dist)
      const dy = Math.round(Math.sin(rad) * dist)
      if (dx > 4) add(dx, dy, false)
      else if (dx < -4) add(dx, dy, true)
      else {
        add(8, dy, false)
        add(-8, dy, true)
      }
    }
  }
  return out
}

function layoutLabels(svg: SVGSVGElement, points: Point[], fontSize: number): Record<string, LabelPlace> {
  const origin = svg.getBoundingClientRect()
  const placed: { box: Box; line: Leader }[] = []
  const obstacles: Box[] = []
  const centers = new Map<string, { cx: number; cy: number }>()

  obstacles.push(...stemObstacles(svg, origin), ...markObstacles(svg, origin))
  for (const mark of svg.querySelectorAll('[data-point-id]')) {
    const id = mark.getAttribute('data-point-id')
    const markEl = mark.querySelector('.scatter-mark')
    if (!id || !markEl) continue
    const box = screenBox(markEl, origin)
    centers.set(id, { cx: (box.l + box.r) / 2, cy: (box.t + box.b) / 2 })
  }
  for (const label of svg.querySelectorAll('.recharts-label')) {
    obstacles.push(screenBox(label, origin))
  }

  const slots: [number, number, boolean][] = [
    [18, 4, false], [-18, 4, true],
    [18, -14, false], [-18, -14, true],
    [18, 16, false], [-18, 16, true],
    [10, -20, false], [-10, -20, true],
    [10, 22, false], [-10, 22, true],
    [0, -22, false], [0, 24, false],
    [26, -18, false], [-26, -18, true],
    [26, 20, false], [-26, 20, true],
    [28, 4, false], [-28, 4, true],
    [16, -30, false], [-16, -30, true],
    [16, 32, false], [-16, 32, true],
    [22, -40, false], [-22, -40, true],
    [22, 42, false], [-22, 42, true],
    [36, -24, false], [-36, -24, true],
    [36, 26, false], [-36, 26, true],
    [40, 4, false], [-40, 4, true],
    [12, -48, false], [-12, -48, true],
    [12, 50, false], [-12, 50, true],
    [28, -52, false], [-28, -52, true],
    [28, 54, false], [-28, 54, true],
    [48, -16, false], [-48, -16, true],
    [48, 18, false], [-48, 18, true],
  ]
  const ranked = [...points].sort((a, b) => b.src.meta_share - a.src.meta_share || b.src.n - a.src.n)
  const next: Record<string, LabelPlace> = {}
  const width = origin.width
  const height = origin.height

  const fits = (box: Box, line: Leader) => {
    if (box.l < 4 || box.r > width - 4 || box.t < 4 || box.b > height - 10) return false
    if (placed.some((other) => overlaps(box, other.box, 6))) return false
    if (obstacles.some((other) => overlaps(box, other, 2))) return false
    if (Math.hypot(line.x2 - line.x1, line.y2 - line.y1) < 12) return false
    if (placed.some((other) => segmentsCross(line, other.line) || segmentHitsBox(line, other.box))) return false
    if (placed.some((other) => segmentHitsBox(other.line, box))) return false
    return true
  }

  for (const p of ranked) {
    const center = centers.get(p.id)
    if (!center) continue
    const { cx, cy } = center
    const wrapped = wrapName(p.name)
    const variants = (wrapped && p.name.length > 14 ? [wrapped, [p.name]] : [[p.name], wrapped]).filter((lines): lines is string[] => !!lines)
    let chosen: { place: LabelPlace; box: Box; line: Leader } | null = null
    for (const lines of variants) {
      const text = measureLabel(lines, fontSize)
      for (const [dx, dy, left] of slots) {
        const box = labelBox(cx, cy, dx, dy, left, text.width, text.height, lines.length)
        const line = leaderFor(cx, cy, box, left)
        if (!fits(box, line)) continue
        chosen = { place: { dx, dy, left, lines }, box, line }
        break
      }
      if (chosen) break
    }
    if (!chosen) continue
    next[p.id] = chosen.place
    placed.push({ box: chosen.box, line: chosen.line })
  }
  return next
}

function readLeader(svg: SVGSVGElement, leader: Element, origin: DOMRect): Leader {
  const ctm = (leader as SVGGraphicsElement).getScreenCTM()
  const toScreen = (x: number, y: number) => {
    if (!ctm) return { x, y }
    const pt = svg.createSVGPoint()
    pt.x = x
    pt.y = y
    const mapped = pt.matrixTransform(ctm)
    return { x: mapped.x - origin.left, y: mapped.y - origin.top }
  }
  const start = toScreen(Number(leader.getAttribute('x1')), Number(leader.getAttribute('y1')))
  const end = toScreen(Number(leader.getAttribute('x2')), Number(leader.getAttribute('y2')))
  return { x1: start.x, y1: start.y, x2: end.x, y2: end.y }
}

function placeFromBox(cx: number, cy: number, left: number, top: number, width: number, height: number, lines: number, onLeft: boolean): LabelPlace {
  const y = top + height - 2 - (lines - 1) * 13
  return {
    dx: onLeft ? left + width - cx : left - cx,
    dy: y - cy,
    left: onLeft,
    lines: [],
    extra: true,
  }
}

function placeKey(id: string, place: LabelPlace) {
  return `${id}:${place.dx.toFixed(1)}:${place.dy.toFixed(1)}:${place.left ? 1 : 0}:${place.lines.join('|')}`
}

function layoutExtraLabels(svg: SVGSVGElement, points: Point[], fontSize: number, kept: Record<string, LabelPlace>, banned = new Set<string>()): Record<string, LabelPlace> {
  const origin = svg.getBoundingClientRect()
  const placed: { box: Box; line: Leader }[] = []
  const obstacles: Box[] = []
  const centers = new Map<string, { cx: number; cy: number }>()
  const width = origin.width
  const height = origin.height

  obstacles.push(...stemObstacles(svg, origin), ...markObstacles(svg, origin))
  for (const mark of svg.querySelectorAll('[data-point-id]')) {
    const id = mark.getAttribute('data-point-id')
    const markEl = mark.querySelector('.scatter-mark')
    if (!id || !markEl) continue
    const box = screenBox(markEl, origin)
    centers.set(id, { cx: (box.l + box.r) / 2, cy: (box.t + box.b) / 2 })
  }
  for (const label of svg.querySelectorAll('.recharts-label')) {
    obstacles.push(screenBox(label, origin))
  }
  for (const node of svg.querySelectorAll('[data-label-id]')) {
    const id = node.getAttribute('data-label-id')
    const leader = id ? svg.querySelector(`[data-leader-id="${CSS.escape(id)}"]`) : null
    if (!id || !leader || !kept[id]) continue
    placed.push({ box: screenBox(node, origin), line: readLeader(svg, leader, origin) })
  }

  const ranked = [...points].sort((a, b) => b.src.meta_share - a.src.meta_share || b.src.n - a.src.n)
  const extra: Record<string, LabelPlace> = {}

  const fits = (id: string, cx: number, cy: number, box: Box, line: Leader) => {
    if (box.l < 3 || box.r > width - 3 || box.t < 3 || box.b > height - 8) return false
    const hit = { l: box.l - 2, t: box.t - 1, r: box.r + 2, b: box.b + 1 }
    if (placed.some((other) => overlaps(hit, other.box, 6))) return false
    if (obstacles.some((other) => overlaps(hit, other, 2))) return false
    const len = Math.hypot(line.x2 - line.x1, line.y2 - line.y1)
    if (len < 14 || len > 112) return false
    if (placed.some((other) => segmentsCross(line, other.line) || segmentHitsBox(line, other.box))) return false
    if (placed.some((other) => segmentHitsBox(other.line, hit))) return false
    for (const [otherId, other] of centers) {
      if (otherId === id) continue
      if (distToSegment(other.cx, other.cy, line) < 7) return false
    }
    const lx = (box.l + box.r) / 2
    const ly = (box.t + box.b) / 2
    const own = Math.hypot(lx - cx, ly - cy)
    for (const [otherId, other] of centers) {
      if (otherId === id) continue
      if (Math.hypot(lx - other.cx, ly - other.cy) + 8 < own) return false
    }
    return true
  }

  for (const p of ranked) {
    if (kept[p.id]) continue
    const center = centers.get(p.id)
    if (!center) continue
    const { cx, cy } = center
    const wrapped = wrapName(p.name)
    const variants = (wrapped ? [wrapped, [p.name]] : [[p.name]]).filter((lines): lines is string[] => !!lines)
    let chosen: { place: LabelPlace; box: Box; line: Leader; score: number } | null = null
    for (const lines of variants) {
      const text = measureLabel(lines, fontSize)
      const candidates: { box: Box; left: boolean }[] = []
      for (const [dx, dy, left] of extraSlots()) {
        candidates.push({ box: labelBox(cx, cy, dx, dy, left, text.width, text.height, lines.length), left })
      }
      for (let top = 4; top <= height - text.height - 8; top += 7) {
        for (let leftEdge = 4; leftEdge <= width - text.width - 4; leftEdge += 7) {
          const box = { l: leftEdge, t: top, r: leftEdge + text.width, b: top + text.height }
          const nearestX = Math.max(box.l, Math.min(cx, box.r))
          const nearestY = Math.max(box.t, Math.min(cy, box.b))
          if (Math.hypot(nearestX - cx, nearestY - cy) > 112) continue
          const mid = (box.l + box.r) / 2
          candidates.push({ box, left: mid < cx })
        }
      }
      for (const candidate of candidates) {
        const place = placeFromBox(cx, cy, candidate.box.l, candidate.box.t, text.width, text.height, lines.length, candidate.left)
        const box = labelBox(cx, cy, place.dx, place.dy, place.left, text.width, text.height, lines.length)
        const line = leaderFor(cx, cy, box, place.left)
        if (banned.has(placeKey(p.id, { ...place, lines }))) continue
        if (!fits(p.id, cx, cy, box, line)) continue
        const len = Math.hypot(line.x2 - line.x1, line.y2 - line.y1)
        const score = len + (lines.length > 1 ? 0 : 6)
        if (!chosen || score < chosen.score) chosen = { place: { ...place, lines }, box, line, score }
      }
    }
    if (!chosen) continue
    extra[p.id] = chosen.place
    placed.push({ box: chosen.box, line: chosen.line })
  }
  return extra
}

export default function ScatterPlot({
  archetypes: all,
  scaleArchetypes,
}: {
  archetypes: Archetype[]
  scaleArchetypes?: Archetype[]
}) {
  const navigate = useNavigate()
  const { search } = useLocation()
  const [hoverId, setHoverId] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 960, height: 540 })
  const [labelPos, setLabelPos] = useState<Record<string, LabelPlace>>({})
  const archetypes = all.filter(hasRate)
  // Search hides points, but quadrant split and colors stay on the unsearched field.
  const scaleFrom = scaleArchetypes ?? all
  const scalePoints = scaleFrom.filter(hasRate)
  const avgShare = 1 / scaleFrom.length
  const points: Point[] = archetypes.map((a) => {
    const hi = a.meta_share >= avgShare
    const strong = a.win_rate >= 0.5
    return {
      id: a.id,
      name: a.name,
      x: a.meta_share * 100,
      y: a.win_rate * 100,
      err: [(a.win_rate - a.ci_low) * 100, (a.ci_high - a.win_rate) * 100],
      quad: hi ? (strong ? 'tier1' : 'over') : strong ? 'under' : 'fringe',
      src: a,
    }
  })

  const fitted = useMemo(
    () => (points.length ? fittedDomain(points) : { yMin: 30, yMax: 70 }),
    [points],
  )
  const [autoZoom, setAutoZoom] = useState(true)
  const [yMinUser, setYMinUser] = useState(fitted.yMin)
  const [yMaxUser, setYMaxUser] = useState(fitted.yMax)
  const yMin = autoZoom ? fitted.yMin : Math.min(yMinUser, yMaxUser - 5)
  const yMax = autoZoom ? fitted.yMax : Math.max(yMaxUser, yMin + 5)
  const yTicks = axisTicks(yMin, yMax)
  const xMid = avgShare * 100

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  const byId = new Map(points.map((p) => [p.id, p]))
  const hovered = points.find((p) => p.id === hoverId)
  const narrow = size.width < 640
  const rightmost = Math.max(...scalePoints.map((a) => a.meta_share * 100), 1)
  const xMax = narrow ? Math.ceil(rightmost + 0.6) : Math.ceil(rightmost + 2)
  const fontSize = narrow ? 10 : 11
  const pointKey = points.map((p) => `${p.id}:${p.x}:${p.y}:${p.err[0]}:${p.err[1]}:${p.name}`).join('|')

  useLayoutEffect(() => {
    const root = wrapRef.current
    if (!root) return
    if (narrow) {
      setLabelPos((prev) => (Object.keys(prev).length ? {} : prev))
      return
    }
    let cancelled = false
    const run = () => {
      if (cancelled) return
      const svg = root.querySelector('svg')
      if (!svg || !root.querySelector('[data-point-id]') || !root.querySelector('.recharts-errorBar line')) {
        requestAnimationFrame(run)
        return
      }
      const next = layoutLabels(svg, points, fontSize)
      setLabelPos((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
      const prune = (live: SVGSVGElement, current: Record<string, LabelPlace>) => {
        const origin = live.getBoundingClientRect()
        const stems = stemObstacles(live, origin)
        const marks = markObstacles(live, origin)
        const kept: { box: Box; line: Leader }[] = []
        const pruned: Record<string, LabelPlace> = {}
        const ranked = [...points].sort((a, b) => b.src.meta_share - a.src.meta_share || b.src.n - a.src.n)
        const order = [...ranked.filter((p) => current[p.id] && !current[p.id].extra), ...ranked.filter((p) => current[p.id]?.extra)]
        for (const p of order) {
          const node = live.querySelector(`[data-label-id="${CSS.escape(p.id)}"]`)
          const leader = live.querySelector(`[data-leader-id="${CSS.escape(p.id)}"]`)
          if (!node || !leader || !current[p.id]) continue
          const box = screenBox(node, origin)
          const padded = { l: box.l - 2, t: box.t - 2, r: box.r + 2, b: box.b + 2 }
          const line = readLeader(live, leader, origin)
          if (kept.some((other) => overlaps(padded, other.box, 4))) continue
          if (stems.some((stem) => overlaps(padded, stem, 0))) continue
          if (marks.some((mark) => overlaps(padded, mark, 0))) continue
          if (kept.some((other) => segmentsCross(line, other.line) || segmentHitsBox(line, other.box) || segmentHitsBox(other.line, padded))) continue
          pruned[p.id] = current[p.id]
          kept.push({ box: padded, line })
        }
        return pruned
      }
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (cancelled) return
        const live = root.querySelector('svg')
        if (!live) return
        const pruned = prune(live as SVGSVGElement, next)
        setLabelPos((prev) => (JSON.stringify(prev) === JSON.stringify(pruned) ? prev : pruned))
        const banned = new Set<string>()
        const attemptExtra = (current: Record<string, LabelPlace>, round: number) => {
          requestAnimationFrame(() => requestAnimationFrame(() => {
            if (cancelled) return
            const again = root.querySelector('svg')
            if (!again) return
            const extra = layoutExtraLabels(again as SVGSVGElement, points, fontSize, current, banned)
            if (!Object.keys(extra).length || round >= 4) {
              setLabelPos((prev) => (JSON.stringify(prev) === JSON.stringify(current) ? prev : current))
              return
            }
            const merged = { ...current, ...extra }
            setLabelPos(merged)
            requestAnimationFrame(() => requestAnimationFrame(() => {
              if (cancelled) return
              const last = root.querySelector('svg')
              if (!last) return
              const settled = prune(last as SVGSVGElement, merged)
              let dropped = false
              for (const [id, place] of Object.entries(extra)) {
                if (settled[id]) continue
                banned.add(placeKey(id, place))
                dropped = true
              }
              if (dropped && round < 3) attemptExtra(settled, round + 1)
              else setLabelPos((prev) => (JSON.stringify(prev) === JSON.stringify(settled) ? prev : settled))
            }))
          }))
        }
        attemptExtra(pruned, 0)
      }))
    }
    run()
    return () => {
      cancelled = true
    }
  }, [pointKey, fontSize, narrow, size.width, size.height, yMin, yMax, xMax])

  const quadLabel = (text: string, color: string) => ({
    value: text,
    fill: color,
    fontSize: size.width < 640 ? 11 : 13,
    fontWeight: 600,
    opacity: 0.85,
  })

  const setManualMin = (value: number) => {
    setAutoZoom(false)
    setYMinUser(value)
    setYMaxUser((prev) => Math.max(autoZoom ? fitted.yMax : prev, value + 5))
  }
  const setManualMax = (value: number) => {
    setAutoZoom(false)
    setYMaxUser(value)
    setYMinUser((prev) => Math.min(autoZoom ? fitted.yMin : prev, value - 5))
  }

  return (
    <div className="w-full" data-testid="scatter-chart">
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-dim" data-testid="scatter-legend">
        <span><span className="mr-1 inline-block h-2 w-2 bg-good" />Above-average share, 50%+ wins</span>
        <span><span className="mr-1 inline-block h-2 w-2 bg-under" />Underplayed and strong</span>
        <span><span className="mr-1 inline-block h-2 w-2 bg-bad" />Overplayed</span>
        <span><span className="mr-1 inline-block h-2 w-2 bg-dim" />Fringe</span>
      </div>
      <div
        className="mb-3 flex flex-col gap-2 rounded-2xl border border-line bg-panel-2/40 px-3 py-2 sm:flex-row sm:flex-wrap sm:items-center"
        data-testid="scatter-zoom"
      >
        <div className="flex items-center justify-between gap-2 sm:justify-start">
          <span className="text-[11px] font-medium uppercase tracking-wider text-dim">Y-axis zoom</span>
          <button
            type="button"
            data-testid="scatter-zoom-auto"
            aria-pressed={autoZoom}
            onClick={() => {
              setAutoZoom(true)
              setYMinUser(fitted.yMin)
              setYMaxUser(fitted.yMax)
            }}
            className={`rounded-full border px-2.5 py-1 font-mono text-xs ${
              autoZoom ? 'border-accent bg-accent text-bg font-semibold' : 'border-line bg-panel text-dim hover:text-ink'
            }`}
          >
            Auto
          </button>
        </div>
        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-dim">
          <span className="w-10 shrink-0">Low</span>
          <input
            type="range"
            min={0}
            max={45}
            step={1}
            value={yMin}
            data-testid="scatter-ymin"
            aria-label="Win-rate axis minimum"
            onChange={(e) => setManualMin(Number(e.target.value))}
            className="h-8 w-full min-w-[8rem] accent-accent"
          />
          <span className="w-10 shrink-0 tabular-nums text-ink">{yMin}%</span>
        </label>
        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-dim">
          <span className="w-10 shrink-0">High</span>
          <input
            type="range"
            min={50}
            max={100}
            step={1}
            value={yMax}
            data-testid="scatter-ymax"
            aria-label="Win-rate axis maximum"
            onChange={(e) => setManualMax(Number(e.target.value))}
            className="h-8 w-full min-w-[8rem] accent-accent"
          />
          <span className="w-10 shrink-0 tabular-nums text-ink">{yMax}%</span>
        </label>
      </div>
      <div ref={wrapRef} className="h-[max(540px,calc(100vh-330px))] w-full overflow-hidden rounded-2xl border border-line">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 12, right: 24, bottom: 28, left: 8 }}>
          <CartesianGrid stroke={THEME.line} strokeDasharray="3 3" />
          <ReferenceArea x1={xMid} x2={xMax} y1={50} y2={yMax} fill={THEME.good} fillOpacity={0.05} ifOverflow="hidden" label={size.width < 640 ? undefined : { ...quadLabel('Popular / Winning', THEME.good), position: 'insideTopRight' }} />
          <ReferenceArea x1={0} x2={xMid} y1={50} y2={yMax} fill={THEME.under} fillOpacity={0.05} ifOverflow="hidden" label={size.width < 640 ? undefined : { ...quadLabel('Underplayed / Strong', THEME.under), position: 'insideTopLeft' }} />
          <ReferenceArea x1={xMid} x2={xMax} y1={yMin} y2={50} fill={THEME.bad} fillOpacity={0.05} ifOverflow="hidden" label={size.width < 640 ? undefined : { ...quadLabel('Overplayed', THEME.bad), position: 'insideBottomRight' }} />
          <ReferenceArea x1={0} x2={xMid} y1={yMin} y2={50} fill={THEME.dim} fillOpacity={0.04} ifOverflow="hidden" label={size.width < 640 ? undefined : { ...quadLabel('Fringe', THEME.dim), position: 'insideBottomLeft' }} />
          <ReferenceLine y={50} stroke={THEME.accent} strokeDasharray="4 4" />
          <ReferenceLine x={xMid} stroke={THEME.dim} strokeDasharray="4 4" />
          <XAxis
            type="number"
            dataKey="x"
            name="Meta share"
            domain={[0, xMax]}
            tickFormatter={(v: number) => `${v}%`}
            stroke={THEME.dim}
            label={{ value: 'Meta share', position: 'insideBottom', offset: -14, fill: THEME.dim, fontSize: 12 }}
          />
          <YAxis
            type="number"
            dataKey="y"
            name="Win rate"
            domain={[yMin, yMax]}
            ticks={yTicks}
            allowDataOverflow
            tickFormatter={(v: number) => `${v}%`}
            stroke={THEME.dim}
            label={{ value: 'Win rate (95% CI)', angle: -90, position: 'insideLeft', offset: 12, fill: THEME.dim, fontSize: 12, style: { textAnchor: 'middle' } }}
          />
          <Tooltip content={TooltipBody} cursor={{ strokeDasharray: '3 3', stroke: THEME.dim }} isAnimationActive={false} />
          <Scatter
            data={points}
            isAnimationActive={false}
            onClick={(p: unknown) => {
              const hit = p as { id?: string; payload?: { id?: string } }
              const id = hit.payload?.id ?? hit.id
              if (id) navigate({ pathname: `/archetype/${id}`, search })
            }}
            style={{ cursor: 'pointer' }}
            shape={(props: unknown) => <Dot {...(props as DotProps)} />}
            onMouseEnter={(p: unknown) => {
              const hit = p as { id?: string; payload?: { id?: string } }
              setHoverId(hit.payload?.id ?? hit.id ?? null)
            }}
            onMouseLeave={() => setHoverId(null)}
          >
            {points.map((p) => (
              <Cell key={p.id} fill={QUAD_COLOR[p.quad]} />
            ))}
            <ErrorBar dataKey="err" direction="y" stroke={THEME.stem} strokeWidth={1.5} width={6} isAnimationActive={false} />
            <LabelList
              dataKey="id"
              content={(props) => {
                const { x, y, value } = props as { x: number; y: number; value: string }
                const pt = byId.get(String(value))
                const place = pt ? labelPos[pt.id] : undefined
                if (narrow || !pt || !place) return null
                const labelX = Number(x) + place.dx
                const labelY = Number(y) + place.dy
                const anchorX = place.left ? labelX + 3 : labelX - 3
                const anchorY = labelY - fontSize * 0.35
                const vx = anchorX - Number(x)
                const vy = anchorY - Number(y)
                const len = Math.hypot(vx, vy) || 1
                const startX = Number(x) + (vx / len) * 7
                const startY = Number(y) + (vy / len) * 7
                return (
                  <g>
                    <line
                      x1={startX}
                      y1={startY}
                      x2={anchorX}
                      y2={anchorY}
                      stroke={THEME.stem}
                      strokeWidth={1.15}
                      opacity={0.9}
                      pointerEvents="none"
                      data-testid="scatter-leader"
                      data-leader-id={pt.id}
                    />
                    <text
                      x={labelX}
                      y={labelY}
                      textAnchor={place.left ? 'end' : 'start'}
                      fill={THEME.ink}
                      fontSize={fontSize}
                      stroke={THEME.bg}
                      strokeWidth={3}
                      paintOrder="stroke"
                      data-testid="scatter-label"
                      data-label-id={pt.id}
                    >
                      {(place.lines ?? [pt.name]).map((line, i) => (
                        <tspan key={line} x={labelX} dy={i === 0 ? 0 : fontSize + 2}>
                          {line}
                        </tspan>
                      ))}
                    </text>
                  </g>
                )
              }}
            />
          </Scatter>
          {hovered && (
            <Scatter
              key={`hover-${hovered.id}`}
              data={[hovered]}
              isAnimationActive={false}
              tooltipType="none"
              legendType="none"
              shape={(props: unknown) => <HoverDot {...(props as DotProps)} />}
              style={{ pointerEvents: 'none' }}
            >
              <ErrorBar dataKey="err" direction="y" stroke={HOVER_COLOR} strokeWidth={2.5} width={9} isAnimationActive={false} />
              {!narrow && !labelPos[hovered.id] && (
                <LabelList
                  dataKey="name"
                  content={(props) => {
                    const { x, y } = props as { x: number; y: number }
                    return (
                      <text x={Number(x) + 11} y={Number(y) + 4} fill={HOVER_COLOR} fontSize={12} fontWeight={600} style={{ pointerEvents: 'none' }}>
                        {hovered.name}
                      </text>
                    )
                  }}
                />
              )}
            </Scatter>
          )}
        </ScatterChart>
      </ResponsiveContainer>
      </div>
    </div>
  )
}
