import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import EmptyState from './components/EmptyState'
import FilterBar from './components/FilterBar'
import CopyViewLink from './features/copy-view-link'
import { useWindowShortcuts } from './features/window-shortcuts'
import Matchups from './pages/Matchups'
import Overview from './pages/Overview'
import ArchetypeDetail from './pages/ArchetypeDetail'
import Events from './pages/Events'
import EventDetail from './pages/EventDetail'
import { useFilters, usePresetData } from './state'

const navCls = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
    isActive ? 'bg-panel-2 text-ink' : 'text-dim hover:text-ink'
  }`

export default function App() {
  const { filters, setFilter } = useFilters()
  const { data, view, error, loading, file } = usePresetData(filters)
  const { search, pathname } = useLocation()
  const eventRoute = pathname.startsWith('/event')
  useWindowShortcuts((window) => setFilter('window', window))

  return (
    <div className="mx-auto flex min-h-screen max-w-[1760px] flex-col gap-5 px-4 py-5">
      <header data-testid="app-header" className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-xl font-semibold tracking-tight">
            On<span className="text-accent">The</span>Play
          </h1>
          <span className="rounded bg-panel-2 px-2 py-0.5 text-xs uppercase tracking-wider text-dim">Pauper</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <nav className="flex gap-1" aria-label="Primary">
            <NavLink to={{ pathname: '/', search }} end className={navCls}>
              Overview
            </NavLink>
            <NavLink to={{ pathname: '/matchups', search }} className={navCls}>
              Matchup matrix
            </NavLink>
            <NavLink to={{ pathname: '/events', search }} className={navCls}>
              Tournaments
            </NavLink>
          </nav>
          <CopyViewLink />
        </div>
      </header>

      <div className="flex items-stretch gap-5">
        <div id="page-appendix-desktop-slot" className="relative hidden w-64 shrink-0 lg:block" />
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <FilterBar filters={filters} setFilter={setFilter} file={file} generatedAt={data?.generated_at} block={view?.block} />

          {error && (
            <div role="alert" className="rounded-lg border border-bad/50 bg-bad/10 p-4 text-sm">
              Could not load <code>data/{file}.json</code> ({error}).
            </div>
          )}
          {loading && !eventRoute && <div className="p-8 text-center text-dim">Loading {file}…</div>}

          {view && view.archetypes.length === 0 && !eventRoute && pathname !== '/events' && (
            <EmptyState size={view.size} file={file} source={filters.source} setFilter={setFilter} />
          )}

          <Routes>
            {view && view.archetypes.length > 0 && (
              <>
                <Route path="/" element={<Overview data={view} />} />
                <Route path="/matchups" element={<Matchups data={view} />} />
                <Route path="/archetype/:id" element={<ArchetypeDetail data={view} />} />
              </>
            )}
            <Route
              path="/events"
              element={<Events filters={filters} since={view?.block.window?.since ?? data?.window?.since} until={view?.block.window?.until ?? data?.window?.until} />}
            />
            <Route path="/event/:id" element={<EventDetail />} />
            <Route path="*" element={view && view.archetypes.length > 0 ? <div className="p-8 text-dim">Page not found.</div> : null} />
          </Routes>

          <footer className="mt-auto pt-6 text-xs text-dim">
            Win rates exclude draws. Intervals are 95% Wilson score. Mirrors are excluded from every aggregate.
          </footer>
        </div>
      </div>
    </div>
  )
}
