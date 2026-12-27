import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface AppendixSection {
  id: string
  label: string
}

function currentSectionId(sections: AppendixSection[]): string {
  const first = sections[0]?.id ?? ''
  if (window.scrollY <= 8) return first
  const last = sections[sections.length - 1]
  const scrollBottom = window.scrollY + window.innerHeight
  const docHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)
  if (last && scrollBottom >= docHeight - 8) return last.id
  const marker = Math.round(window.innerHeight * 0.32)
  let current = first
  for (const section of sections) {
    const el = document.getElementById(section.id)
    if (!el) continue
    if (el.getBoundingClientRect().top <= marker) current = section.id
  }
  const lastEl = last ? document.getElementById(last.id) : null
  if (last && lastEl) {
    const lastTop = lastEl.getBoundingClientRect().top
    if (lastTop < window.innerHeight && lastTop > marker) return last.id
  }
  return current
}

function rowPartnerIds(sections: AppendixSection[], targetId: string): Set<string> {
  const active = new Set<string>([targetId])
  const targetEl = document.getElementById(targetId)
  if (!targetEl) return active
  const targetTop = targetEl.getBoundingClientRect().top
  for (const section of sections) {
    if (section.id === targetId) continue
    const el = document.getElementById(section.id)
    if (!el) continue
    if (Math.abs(el.getBoundingClientRect().top - targetTop) <= 8) {
      active.add(section.id)
    }
  }
  return active
}

export default function PageAppendix({
  sections,
  children,
}: {
  sections: AppendixSection[]
  children: ReactNode
}) {
  const sectionKey = useMemo(() => sections.map((s) => `${s.id}:${s.label}`).join('|'), [sections])
  const [activeId, setActiveId] = useState(sections[0]?.id ?? '')
  const [activeIds, setActiveIds] = useState<Set<string>>(() => new Set(sections[0] ? [sections[0].id] : []))
  const [desktopSlot, setDesktopSlot] = useState<HTMLElement | null>(null)
  const jumpingTo = useRef<string | null>(null)

  useEffect(() => {
    setDesktopSlot(document.getElementById('page-appendix-desktop-slot'))
  }, [])

  useEffect(() => {
    const update = () => {
      const next = currentSectionId(sections)
      if (jumpingTo.current) {
        const partners = rowPartnerIds(sections, jumpingTo.current)
        if (partners.has(next)) jumpingTo.current = null
        else {
          setActiveId(jumpingTo.current)
          setActiveIds(partners)
          return
        }
      }
      setActiveId(next)
      setActiveIds(rowPartnerIds(sections, next))
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [sectionKey, sections])

  const jump = (id: string) => {
    const el = document.getElementById(id)
    if (!el) return
    jumpingTo.current = id
    setActiveId(id)
    setActiveIds(rowPartnerIds(sections, id))
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    window.setTimeout(() => {
      if (jumpingTo.current === id) jumpingTo.current = null
    }, 1500)
  }

  const current = sections.find((s) => s.id === activeId) ?? sections[0]

  const rail = (
    <aside className="hidden h-full lg:block" data-testid="page-appendix">
      <nav
        aria-label="On this page"
        className="sticky top-3 max-h-[calc(100vh-1.5rem)] overflow-y-auto rounded-2xl border border-line bg-panel p-2"
      >
        <p className="px-2 font-mono text-[10px] font-medium uppercase tracking-wider text-dim">On this page</p>
        <ul className="mt-1.5 flex flex-col gap-0.5">
          {sections.map((section) => {
            const active = activeIds.has(section.id)
            return (
              <li key={section.id}>
                <button
                  type="button"
                  data-testid={`appendix-link-${section.id}`}
                  data-current={active ? 'true' : undefined}
                  aria-current={active ? 'location' : undefined}
                  onClick={() => jump(section.id)}
                  className={`w-full rounded-full border-l-2 px-2 py-1 text-left text-xs leading-snug transition-colors ${
                    active
                      ? 'border-accent bg-panel-2 font-medium text-ink'
                      : 'border-transparent text-dim hover:bg-panel-2/70 hover:text-ink'
                  }`}
                >
                  {section.label}
                </button>
              </li>
            )
          })}
        </ul>
        <span className="sr-only" data-testid="appendix-current">
          {current?.label ?? ''}
        </span>
      </nav>
    </aside>
  )

  return (
    <>
      {sections.length > 1 && (
        <label className="flex flex-col gap-1 lg:hidden" data-testid="page-appendix-mobile">
          <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-dim">On this page</span>
          <select
            aria-label="On this page"
            value={current?.id ?? ''}
            onChange={(e) => jump(e.target.value)}
            className="rounded-full border border-line bg-panel-2 px-3 py-1.5 text-sm text-ink"
          >
            {sections.map((section) => (
              <option key={section.id} value={section.id}>
                {section.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {children}
      {desktopSlot ? createPortal(rail, desktopSlot) : null}
    </>
  )
}
