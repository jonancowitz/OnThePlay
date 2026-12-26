import { useEffect } from 'react'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import EmptyState from './components/EmptyState'
import FilterBar from './components/FilterBar'
import CopyViewLink from './features/copy-view-link'
import { useWindowShortcuts } from './features/window-shortcuts'
import Matchups from './pages/Matchups'
import Overview from './pages/Overview'
import ArchetypeDetail from './pages/ArchetypeDetail'
import DeckPicker from './pages/DeckPicker'
import Events from './pages/Events'
import EventDetail from './pages/EventDetail'
import { useFilters, usePresetData } from './state'

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

const navCls = ({ isActive }: { isActive: boolean }) =>
  `rounded-full px-3 py-1 font-mono text-xs font-medium transition-colors ${
    isActive ? 'bg-accent text-bg' : 'text-dim hover:text-ink'
  }`

export default function App() {
  const { filters, setFilter } = useFilters()
  const { data, view, error, loading, file } = usePresetData(filters)
  const { search, pathname } = useLocation()
  const eventRoute = pathname.startsWith('/event')
  useWindowShortcuts((window) => setFilter('window', window))

  return (
    <div className="mx-auto flex min-h-screen max-w-[1760px] flex-col gap-3 px-3 py-3 sm:px-4">
      <ScrollToTop />
      <header data-testid="app-header" className="flex flex-wrap items-center justify-between gap-2 pt-1.5">
        <div className="flex items-center gap-2">
          <Link to={{ pathname: '/', search }} className="flex items-center gap-2 hover:underline">
            <img
              src={`${import.meta.env.BASE_URL}logo.svg`}
              alt=""
              width={47}
              height={28}
              className="relative -top-1.5 block h-7 w-auto shrink-0"
            />
            <h1 className="font-mono text-lg font-semibold leading-none tracking-tight text-accent">OnThePlay</h1>
          </Link>
          <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-dim">Pauper</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <nav className="flex gap-1" aria-label="Primary">
            <NavLink to={{ pathname: '/', search }} end className={navCls}>
              Overview
            </NavLink>
            <NavLink to={{ pathname: '/matchups', search }} className={navCls}>
              Matchup matrix
            </NavLink>
            <NavLink to={{ pathname: '/picker', search }} className={navCls}>
              Deck picker
            </NavLink>
            <NavLink to={{ pathname: '/events', search }} className={navCls}>
              Tournaments
            </NavLink>
          </nav>
          <CopyViewLink />
        </div>
      </header>

      <div className="flex items-stretch gap-3">
        <div id="page-appendix-desktop-slot" className="relative hidden w-56 shrink-0 lg:block" />
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <FilterBar filters={filters} setFilter={setFilter} file={file} generatedAt={data?.generated_at} block={view?.block} />

          {error && (
            <div role="alert" className="rounded-2xl border border-bad/50 bg-bad/10 p-3 text-sm">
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
                <Route path="/picker" element={<DeckPicker data={view} />} />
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

          <footer className="mt-auto pt-4 text-xs text-dim">
            Win rates exclude draws. Intervals are 95% Wilson score. Mirrors are excluded from every aggregate.
          </footer>
        </div>
      </div>
    </div>
  )
}
