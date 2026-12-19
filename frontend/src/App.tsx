import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import EmptyState from './components/EmptyState'
import FilterBar from './components/FilterBar'
import Matchups from './pages/Matchups'
import Overview from './pages/Overview'
import ArchetypeDetail from './pages/ArchetypeDetail'
import { useFilters, usePresetData } from './state'

const navCls = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
    isActive ? 'bg-panel-2 text-ink' : 'text-dim hover:text-ink'
  }`

export default function App() {
  const { filters, setFilter } = useFilters()
  const { data, view, error, loading, preset } = usePresetData(filters)
  const { search } = useLocation()

  return (
    <div className="mx-auto flex min-h-screen max-w-[1760px] flex-col gap-5 px-4 py-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-xl font-semibold tracking-tight">
            On<span className="text-accent">The</span>Play
          </h1>
          <span className="rounded bg-panel-2 px-2 py-0.5 text-xs uppercase tracking-wider text-dim">Pauper</span>
        </div>
        <nav className="flex gap-1" aria-label="Primary">
          <NavLink to={{ pathname: '/', search }} end className={navCls}>
            Overview
          </NavLink>
          <NavLink to={{ pathname: '/matchups', search }} className={navCls}>
            Matchup matrix
          </NavLink>
        </nav>
      </header>

      <FilterBar filters={filters} setFilter={setFilter} preset={preset} generatedAt={data?.generated_at} block={view?.block} />

      {error && (
        <div role="alert" className="rounded-lg border border-bad/50 bg-bad/10 p-4 text-sm">
          Could not load <code>data/{preset}.json</code> ({error}).
        </div>
      )}
      {loading && <div className="p-8 text-center text-dim">Loading {preset}…</div>}

      {view && view.archetypes.length === 0 && <EmptyState size={view.size} preset={preset} />}

      {view && view.archetypes.length > 0 && (
        <Routes>
          <Route path="/" element={<Overview data={view} />} />
          <Route path="/matchups" element={<Matchups data={view} />} />
          <Route path="/archetype/:id" element={<ArchetypeDetail data={view} />} />
          <Route path="*" element={<div className="p-8 text-dim">Page not found.</div>} />
        </Routes>
      )}

      <footer className="mt-auto pt-6 text-xs text-dim">
        Win rates exclude draws. Intervals are 95% Wilson score. Mirrors are excluded from every aggregate.
      </footer>
    </div>
  )
}
