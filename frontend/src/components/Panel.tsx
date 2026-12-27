import { useRef, useState, type ReactNode } from 'react'
import { exportPng } from '../lib'

interface Props {
  id?: string
  title: string
  subtitle?: ReactNode
  exportName?: string
  repeatTitle?: boolean
  children: ReactNode
  actions?: ReactNode
}

export default function Panel({ id, title, subtitle, exportName, repeatTitle = true, children, actions }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const onExport = async () => {
    if (!ref.current) return
    setBusy(true)
    setErr(null)
    try {
      await exportPng(ref.current, `${exportName}.png`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section id={id} className={`min-w-0 rounded-2xl border border-line bg-panel p-3${id ? ' scroll-mt-5' : ''}`}>
      <div className="mb-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <h2 className="font-mono text-sm font-semibold uppercase leading-snug tracking-wide">{title}</h2>
          {(actions || exportName) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              {actions}
              {exportName && (
                <button
                  type="button"
                  onClick={onExport}
                  disabled={busy}
                  className="whitespace-nowrap rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs font-medium text-ink transition-colors hover:border-accent disabled:opacity-50"
                >
                  {busy ? 'Exporting…' : 'Export PNG'}
                </button>
              )}
            </div>
          )}
        </div>
        {subtitle && <p className="mt-1 text-xs leading-snug text-dim">{subtitle}</p>}
      </div>
      {err && <p role="alert" className="mb-2 text-xs text-bad">{err}</p>}
      <div ref={ref} className="overflow-visible bg-panel p-1">
        {exportName && repeatTitle && <div className="mb-2 px-1 font-mono text-sm font-semibold">{title} <span className="font-normal text-dim">· OnThePlay Pauper</span></div>}
        {children}
      </div>
    </section>
  )
}
