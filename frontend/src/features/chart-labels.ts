import { useEffect, useState } from 'react'

export interface Box {
  l: number
  t: number
  r: number
  b: number
}

export interface Leader {
  x1: number
  y1: number
  x2: number
  y2: number
}

let measureCtx: CanvasRenderingContext2D | null | undefined

function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (measureCtx === undefined) {
    measureCtx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  }
  return measureCtx
}

export function measureTextWidth(text: string, font: string, fallbackCharWidth: number, pad = 6): number {
  const ctx = getMeasureCtx()
  if (!ctx) return Math.ceil(text.length * fallbackCharWidth) + pad
  ctx.font = font
  return Math.ceil(ctx.measureText(text).width) + pad
}

export function overlaps(a: Box, b: Box, pad = 2): boolean {
  return a.l < b.r + pad && a.r + pad > b.l && a.t < b.b + pad && a.b + pad > b.t
}

function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
}

export function segmentsCross(a: Leader, b: Leader): boolean {
  const d1 = orient(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1)
  const d2 = orient(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2)
  const d3 = orient(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1)
  const d4 = orient(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2)
  return d1 * d2 < 0 && d3 * d4 < 0
}

export function segmentHitsBox(line: Leader, box: Box): boolean {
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

export function distToSegment(px: number, py: number, line: Leader): number {
  const vx = line.x2 - line.x1
  const vy = line.y2 - line.y1
  const len2 = vx * vx + vy * vy || 1
  const t = Math.max(0, Math.min(1, ((px - line.x1) * vx + (py - line.y1) * vy) / len2))
  return Math.hypot(px - (line.x1 + t * vx), py - (line.y1 + t * vy))
}

export function useFontsVersion(): number {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const fonts = document.fonts
    if (!fonts) return
    let active = true
    const bump = () => {
      if (active) setVersion((v) => v + 1)
    }
    void fonts.ready.then(bump)
    fonts.addEventListener?.('loadingdone', bump)
    return () => {
      active = false
      fonts.removeEventListener?.('loadingdone', bump)
    }
  }, [])
  return version
}
