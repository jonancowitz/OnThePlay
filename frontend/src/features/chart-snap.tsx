import { useCallback, useRef, useState, type MouseEvent, type TouchEvent } from 'react'
import type { MouseHandlerDataParam } from 'recharts'

function parseIndex(value: MouseHandlerDataParam['activeTooltipIndex']): number | null {
  if (value == null) return null
  const index = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(index) && index >= 0 ? index : null
}

export function SnapDot({
  cx,
  cy,
  fill,
  opacity = 1,
  series,
  index,
  r = 3,
}: {
  cx?: number
  cy?: number
  fill: string
  opacity?: number
  series: string
  index?: number
  r?: number
}) {
  if (cx == null || cy == null || index == null) return null
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      fill={fill}
      opacity={opacity}
      data-series={series}
      data-index={index}
      pointerEvents="none"
    />
  )
}

export function useSnappedChartHover() {
  const root = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const [position, setPosition] = useState<{ x: number; y: number } | undefined>()
  const clear = useCallback(() => {
    setHovered(null)
    setPosition(undefined)
  }, [])

  const snap = useCallback(
    (indexValue: MouseHandlerDataParam['activeTooltipIndex'], clientY: number) => {
      const index = parseIndex(indexValue)
      const host = root.current
      if (index == null || !host) {
        clear()
        return
      }
      const box = host.getBoundingClientRect()
      const nodes = [...host.querySelectorAll<SVGCircleElement>(`circle[data-index="${index}"][data-series]`)]
      let best: { series: string; dist: number; x: number; y: number } | null = null
      for (const node of nodes) {
        const series = node.dataset.series
        if (!series) continue
        const rect = node.getBoundingClientRect()
        const cx = rect.left + rect.width / 2
        const cy = rect.top + rect.height / 2
        const dist = Math.abs(cy - clientY)
        if (!best || dist < best.dist) best = { series, dist, x: cx - box.left, y: cy - box.top }
      }
      if (!best) {
        clear()
        return
      }
      setHovered(best.series)
      setPosition({ x: best.x, y: best.y })
    },
    [clear],
  )

  const onMouseMove = useCallback(
    (state: MouseHandlerDataParam, event: MouseEvent) => {
      snap(state.activeTooltipIndex ?? state.activeIndex, event.clientY)
    },
    [snap],
  )

  const onTouchMove = useCallback(
    (state: MouseHandlerDataParam, event: TouchEvent) => {
      const touch = event.touches[0] ?? event.changedTouches[0]
      if (!touch) return
      snap(state.activeTooltipIndex ?? state.activeIndex, touch.clientY)
    },
    [snap],
  )

  return {
    root,
    hovered,
    position,
    onMouseMove,
    onMouseLeave: clear,
    onTouchMove,
    onTouchStart: onTouchMove,
  }
}
