import { useEffect, useMemo, useState, type ReactNode } from 'react'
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
  children,
}: {
  sections: AppendixSection[]
  children: ReactNode
}) {
  const sectionKey = useMemo(() => sections.map((s) => `${s.id}:${s.label}`).join('|'), [sections])
  const [activeId, setActiveId] = useState(sections[0]?.id ?? '')
  const [desktopSlot, setDesktopSlot] = useState<HTMLElement | null>(null)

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
        aria-label="On this page"
        className="sticky top-5 max-h-[calc(100vh-2.5rem)] overflow-y-auto rounded-xl border border-line bg-panel p-3"
      >
        <p className="px-2 text-[11px] font-medium uppercase tracking-wider text-dim">On this page</p>
        <ul className="mt-2 flex flex-col gap-0.5">
          {sections.map((section) => {
            const active = section.id === current?.id
            return (
              <li key={section.id}>
                <button
                  type="button"
                  data-testid={`appendix-link-${section.id}`}
                  data-current={active ? 'true' : undefined}
                  aria-current={active ? 'location' : undefined}
                  onClick={() => jump(section.id)}
                  className={`w-full rounded-md border-l-2 px-2 py-1.5 text-left text-sm leading-snug transition-colors ${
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
          <span className="text-[11px] font-medium uppercase tracking-wider text-dim">On this page</span>
          <select
            aria-label="On this page"
            value={current?.id ?? ''}
            onChange={(e) => jump(e.target.value)}
            className="rounded-lg border border-line bg-panel-2 px-3 py-1.5 text-sm text-ink"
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
