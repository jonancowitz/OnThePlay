/**
 * Feature: window keyboard shortcuts
 * Keys 1-4 switch Last 7 / 14 / 30 / 60 Days when focus is not in a field.
 * Remove: delete this file and the useWindowShortcuts() call in App.tsx.
 */
import { useEffect } from 'react'
import type { TimeWindow } from '../types'

const KEYS: Record<string, TimeWindow> = {
  '1': 'last_7d',
  '2': 'last_14d',
  '3': 'last_30d',
  '4': 'last_60d',
}

export function useWindowShortcuts(setWindow: (window: TimeWindow) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return
      }
      const next = KEYS[e.key]
      if (!next) return
      e.preventDefault()
      setWindow(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setWindow])
}
