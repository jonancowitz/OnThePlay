import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface AppendixSection {
  id: string
  label: string
}

function scrollRoot(): HTMLElement | Window {
  const el = document.getElementById('app-scroll')
  if (!el) return window
  const overflow = getComputedStyle(el).overflowY
  if (overflow === 'auto' || overflow === 'scroll') return el
  return window
}

function scrollTopOf(root: HTMLElement | Window): number {
  return root === window ? window.scrollY : (root as HTMLElement).scrollTop
}

function viewportHeight(root: HTMLElement | Window): number {
  return root === window ? window.innerHeight : (root as HTMLElement).clientHeight
}

function currentSectionId(sections: AppendixSection[]): string {
  const first = sections[0]?.id ?? ''
  const root = scrollRoot()
  if (scrollTopOf(root) <= 8) return first
  const marker = Math.round(viewportHeight(root) * 0.32)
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
  const [phoneSlot, setPhoneSlot] = useState<HTMLElement | null>(null)

  useEffect(() => {
    setPhoneSlot(document.getElementById('page-appendix-phone-slot'))
  }, [])

  useEffect(() => {
    const update = () => setActiveId(currentSectionId(sections))
    const pane = document.getElementById('app-scroll')
    update()
    pane?.addEventListener('scroll', update, { passive: true })
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      pane?.removeEventListener('scroll', update)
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

  const links = (
    <ol className="flex flex-col gap-0.5">
      {sections.map((section) => {
        const active = section.id === current?.id
        return (
          <li key={section.id}>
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
  )

  const phoneBar = (
    <nav
      aria-label="On this page"
      data-testid="page-appendix-phone"
      className="border-t border-line bg-panel px-3 py-1.5 lg:hidden"
    >
      <div className="flex items-center gap-2">
        <p className="max-w-[38%] shrink-0 truncate text-[11px] text-dim">
          Now: <span className="font-medium text-ink" data-testid="appendix-current-phone">{current?.label ?? '—'}</span>
        </p>
        <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
        {sections.map((section) => {
          const active = section.id === current?.id
          return (
            <button
              key={section.id}
              type="button"
              data-testid={`appendix-phone-link-${section.id}`}
              aria-current={active ? 'location' : undefined}
              onClick={() => jump(section.id)}
              className={`shrink-0 rounded-md border px-2.5 py-1 text-xs transition-colors ${
                active ? 'border-accent bg-panel-2 font-medium text-ink' : 'border-line bg-panel-2/60 text-dim'
              }`}
            >
              {section.label}
            </button>
          )
        })}
        </div>
      </div>
    </nav>
  )

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch lg:gap-5">
      <div className="min-w-0 flex-1">{children}</div>

      <aside className="hidden w-52 shrink-0 self-stretch lg:block" data-testid="page-appendix">
        <nav aria-label="On this page" className="sticky top-5 max-h-[calc(100vh-2.5rem)] overflow-y-auto rounded-xl border border-line bg-panel p-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-dim">On this page</p>
          <p className="mt-1 text-sm font-medium text-ink" data-testid="appendix-current">
            {current?.label ?? '—'}
          </p>
          <div className="mt-3">{links}</div>
        </nav>
      </aside>

      {phoneSlot ? createPortal(phoneBar, phoneSlot) : null}
    </div>
  )
}
