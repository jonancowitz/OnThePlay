import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { resultFlagHover, type MatchupGroup } from '../lib'

function FlagGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" className="block">
      <path
        d="M3 1.5v13"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path d="M3.8 2.2h8.4l-1.8 3.1 1.8 3.1H3.8z" fill="currentColor" />
    </svg>
  )
}

function ResultEventFlag({ group }: { group: MatchupGroup }) {
  const text = resultFlagHover(group)
  const tipId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState({ left: 8, top: 8 })
  const pinned = useRef(false)

  const place = () => {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    const width = Math.min(288, window.innerWidth - 16)
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
    const below = rect.bottom + 6
    const top = below + 72 > window.innerHeight ? Math.max(8, rect.top - 78) : below
    setCoords({ left, top })
  }

  const show = (pin: boolean) => {
    pinned.current = pin
    place()
    setOpen(true)
  }

  const hide = () => {
    pinned.current = false
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide()
    }
    const onPointer = (event: PointerEvent) => {
      if (!pinned.current) return
      if (buttonRef.current?.contains(event.target as Node)) return
      hide()
    }
    const onReposition = () => place()
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('scroll', onReposition, true)
    window.addEventListener('resize', onReposition)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('scroll', onReposition, true)
      window.removeEventListener('resize', onReposition)
    }
  }, [open])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-testid={`results-flag-${group}`}
        aria-label={text}
        aria-describedby={open ? tipId : undefined}
        className={`inline-flex h-6 w-6 items-center justify-center rounded ${
          group === 'best' ? 'text-bad' : 'text-good'
        }`}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse' && !pinned.current) show(false)
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse' && !pinned.current) hide()
        }}
        onFocus={() => {
          if (!pinned.current) show(false)
        }}
        onBlur={() => {
          if (!pinned.current) hide()
        }}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          if (open && pinned.current) hide()
          else show(true)
        }}
      >
        <FlagGlyph />
      </button>
      {open &&
        createPortal(
          <div
            id={tipId}
            role="tooltip"
            data-testid={`results-flag-tip-${group}`}
            className="fixed z-50 max-w-[18rem] rounded-2xl border border-line bg-bg/95 px-3 py-2 text-xs text-ink shadow-xl"
            style={{ left: coords.left, top: coords.top }}
          >
            {text}
          </div>,
          document.body,
        )}
    </>
  )
}

export default function ResultEventFlags({ groups }: { groups: MatchupGroup[] | undefined }) {
  if (!groups || groups.length === 0) return null
  return (
    <span className="inline-flex items-center gap-0.5" data-testid="results-event-flags">
      {groups.includes('best') && <ResultEventFlag group="best" />}
      {groups.includes('worst') && <ResultEventFlag group="worst" />}
    </span>
  )
}
