import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface AppendixSection {
  id: string
  label: string
}

function currentSectionId(sections: AppendixSection[]): string {
  const first = sections[0]?.id ?? ''
  if (window.scrollY <= 8) return first
  const marker = Math.round(window.innerHeight * 0.32)
  let current = first
  for (const section of sections) {
    const el = document.getElementById(section.id)
    if (!el) continue
    if (el.getBoundingClientRect().top <= marker) current = section.id
  }
  return current
}

export default function PageAppendix({
  sections,
  spread = 'full',
  children,
}: {
  sections: AppendixSection[]
  spread?: 'full' | 'half'
  children: ReactNode
}) {
  const sectionKey = useMemo(() => sections.map((s) => `${s.id}:${s.label}`).join('|'), [sections])
  const [activeId, setActiveId] = useState(sections[0]?.id ?? '')
  const [desktopSlot, setDesktopSlot] = useState<HTMLElement | null>(null)
  const navRef = useRef<HTMLElement>(null)

  useEffect(() => {
    setDesktopSlot(document.getElementById('page-appendix-desktop-slot'))
  }, [])

  useEffect(() => {
    const update = () => setActiveId(currentSectionId(sections))
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [sectionKey, sections])

  useEffect(() => {
    const fit = () => {
      const nav = navRef.current
      if (!nav) return
      const top = Math.max(20, nav.getBoundingClientRect().top)
      nav.style.height = `${Math.max(160, window.innerHeight - top - 20)}px`
    }
    fit()
    window.addEventListener('scroll', fit, { passive: true })
    window.addEventListener('resize', fit)
    return () => {
      window.removeEventListener('scroll', fit)
      window.removeEventListener('resize', fit)
    }
  }, [desktopSlot])

  const jump = (id: string) => {
    const el = document.getElementById(id)
    if (!el) return
    setActiveId(id)
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const current = sections.find((s) => s.id === activeId) ?? sections[0]

  const rail = (
    <aside className="hidden h-full lg:block" data-testid="page-appendix">
      <nav
        ref={navRef}
        aria-label="On this page"
        className="sticky top-5 flex flex-col overflow-y-auto rounded-xl border border-line bg-panel p-3"
      >
        <p className="text-[11px] font-medium uppercase tracking-wider text-dim">On this page</p>
        <p className="mt-1 text-sm font-medium text-ink" data-testid="appendix-current">
          {current?.label ?? '—'}
        </p>
        <ol className={`mt-3 flex flex-col justify-evenly ${spread === 'half' ? 'h-1/2' : 'min-h-0 flex-1'}`}>
          {sections.map((section) => {
            const active = section.id === current?.id
            return (
              <li key={section.id} className="w-full">
                <button
                  type="button"
                  data-testid={`appendix-link-${section.id}`}
                  aria-current={active ? 'location' : undefined}
                  onClick={() => jump(section.id)}
                  className={`w-full rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                    active ? 'bg-panel-2 font-medium text-ink' : 'text-dim hover:bg-panel-2/70 hover:text-ink'
                  }`}
                >
                  {section.label}
                </button>
              </li>
            )
          })}
        </ol>
      </nav>
    </aside>
  )

  return (
    <>
      {children}
      {desktopSlot ? createPortal(rail, desktopSlot) : null}
    </>
  )
}
