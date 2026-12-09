import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, Eye, Filter, RotateCcw, Search, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import type { FoundItem, Institution, ItemCategory } from '../types'
import { AppLayout } from '../components/AppLayout'
import { ClaimConfirmationModal } from '../components/ClaimConfirmationModal'
import { FoundItemDetailsModal, type PublicFoundItemView } from '../components/FoundItemDetailsModal'
import { Button, Card, EmptyState, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'

type SearchRow = PublicFoundItemView & Partial<FoundItem> & {
  item_type: 'lost' | 'found'
  report_code?: string
  lost_date?: string
}

export function SearchPage() {
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [categories, setCategories] = useState<ItemCategory[]>([])
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [results, setResults] = useState<SearchRow[]>([])
  const [totalAvailable, setTotalAvailable] = useState<number>(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedDetails, setSelectedDetails] = useState<PublicFoundItemView | null>(null)
  const [pendingClaimItem, setPendingClaimItem] = useState<PublicFoundItemView | null>(null)
  const [creatingClaim, setCreatingClaim] = useState(false)

  const initialFilters = {
    q: '',
    category: '',
    colour: '',
    brand: '',
    institution_id: '',
    location: '',
    status: '',
    date_from: '',
    date_to: '',
    sort_by: 'newest',
    include_resolved: false,
  }

  const [filters, setFilters] = useState(initialFilters)

  const runSearch = async (overrideFilters = filters) => {
    setLoading(true)
    setError(null)
    const params = new URLSearchParams()
    params.set('item_type', 'found')
    Object.entries(overrideFilters).forEach(([k, v]) => {
      if (k === 'include_resolved') {
        if (v) params.set('include_resolved', 'true')
        return
      }
      if (typeof v === 'string' && v) params.set(k, v)
    })
    try {
      const data = await api.get<{ count: number; total_available?: number; results: SearchRow[] }>(`/api/search?${params.toString()}`)
      const rows = Array.isArray(data?.results) ? data.results : []
      setResults(rows)
      setTotalAvailable(typeof data?.total_available === 'number' ? data.total_available : rows.length)
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Search failed'
      setError(msg)
      showToast(msg, 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    api.get<ItemCategory[]>('/api/categories').then((c) => {
      if (Array.isArray(c)) setCategories(c)
    }).catch(() => {})
    api.get<Institution[]>('/api/institutions').then((i) => {
      if (Array.isArray(i)) setInstitutions(i)
    }).catch(() => {})
    runSearch()
  }, [])

  const confirmStartClaim = async () => {
    if (!pendingClaimItem) return
    setCreatingClaim(true)
    try {
      const res = await api.post<{ claim: { id: string } }>('/api/verification/claims', { found_item_id: pendingClaimItem.id })
      showToast('Verification session created', 'success')
      setPendingClaimItem(null)
      navigate(`/verification?claim=${res.claim.id}`)
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not start claim', 'error')
    } finally {
      setCreatingClaim(false)
    }
  }

  const clearFilters = () => {
    setFilters(initialFilters)
    runSearch(initialFilters)
  }

  return (
    <AppLayout
      title="Smart Search & Filter (Found Items)"
      subtitle="Browse all reported found items across institutions so you can identify, verify, and collect your belonging."
    >
      <div className="space-y-6">
        <Card className="p-5">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              runSearch()
            }}
            className="space-y-4"
          >
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  value={filters.q}
                  onChange={(e) => setFilters({ ...filters, q: e.target.value })}
                  placeholder="Search found items by name, brand, colour, code, or description..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <Button type="submit" loading={loading}>
                <Filter className="h-4 w-4" /> Apply Filters
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label htmlFor="filter-category" className="sr-only">Category</label>
                <select
                  id="filter-category"
                  value={filters.category}
                  onChange={(e) => setFilters({ ...filters, category: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[40px] hover:border-indigo-400 transition-colors"
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
              </div>

              <div>
                <label htmlFor="filter-institution" className="sr-only">Institution</label>
                <select
                  id="filter-institution"
                  value={filters.institution_id}
                  onChange={(e) => setFilters({ ...filters, institution_id: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[40px] hover:border-indigo-400 transition-colors"
                >
                  <option value="">All Institutions</option>
                  {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
              </div>

              <div>
                <label htmlFor="filter-status" className="sr-only">Status</label>
                <select
                  id="filter-status"
                  value={filters.status}
                  onChange={(e) => setFilters({ ...filters, status: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[40px] hover:border-indigo-400 transition-colors"
                >
                  <option value="">All Statuses</option>
                  <option value="reported_found">Reported Found</option>
                  <option value="searching_for_match">Searching for Match</option>
                  <option value="potential_match_identified">Potential Match</option>
                  <option value="ready_for_collection">Ready for Collection</option>
                  <option value="collection_scheduled">Collection Scheduled</option>
                  <option value="successfully_recovered">Recovered</option>
                </select>
              </div>

              <div>
                <label htmlFor="filter-date-from" className="sr-only">Found Date From</label>
                <input
                  id="filter-date-from"
                  type="date"
                  aria-label="Found date from"
                  value={filters.date_from}
                  onChange={(e) => setFilters({ ...filters, date_from: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[40px] hover:border-indigo-400 transition-colors"
                />
              </div>

              <div>
                <label htmlFor="filter-date-to" className="sr-only">Found Date To</label>
                <input
                  id="filter-date-to"
                  type="date"
                  aria-label="Found date to"
                  value={filters.date_to}
                  onChange={(e) => setFilters({ ...filters, date_to: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[40px] hover:border-indigo-400 transition-colors"
                />
              </div>

              <input
                aria-label="Colour filter"
                value={filters.colour}
                onChange={(e) => setFilters({ ...filters, colour: e.target.value })}
                placeholder="Colour filter"
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[40px] hover:border-indigo-400 transition-colors"
              />
              <input
                aria-label="Brand filter"
                value={filters.brand}
                onChange={(e) => setFilters({ ...filters, brand: e.target.value })}
                placeholder="Brand filter"
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[40px] hover:border-indigo-400 transition-colors"
              />
              <input
                aria-label="Location filter"
                value={filters.location}
                onChange={(e) => setFilters({ ...filters, location: e.target.value })}
                placeholder="Location keyword"
                className="sm:col-span-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[40px] hover:border-indigo-400 transition-colors"
              />
              <select
                aria-label="Sort order"
                value={filters.sort_by}
                onChange={(e) => setFilters({ ...filters, sort_by: e.target.value })}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[40px] hover:border-indigo-400 transition-colors"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label htmlFor="include-resolved" className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  id="include-resolved"
                  type="checkbox"
                  checked={filters.include_resolved}
                  onChange={(e) => {
                    const next = { ...filters, include_resolved: e.target.checked }
                    setFilters(next)
                    runSearch(next)
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Include recovered &amp; closed items (historical archive — claiming disabled)
              </label>
              {!loading && !error && (
                <p className="text-xs text-slate-500" aria-live="polite">
                  Showing <strong>{results.length}</strong> matching found item{results.length === 1 ? '' : 's'} (out of {totalAvailable} accessible {filters.include_resolved ? 'total' : 'active'} found items).
                </p>
              )}
            </div>
          </form>
        </Card>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => <SkeletonCard key={n} />)}
          </div>
        ) : error ? (
          <ErrorRetryCard message={error} onRetry={() => runSearch()} />
        ) : results.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No found items match your filters"
            description="Try clearing keywords or filters to view all recently reported found belongings."
            action={
              <Button size="sm" variant="outline" onClick={clearFilters}>
                <RotateCcw className="h-4 w-4" /> Clear All Filters
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 panel-enter">
            {results.map((r) => (
              <Card key={r.id} hover className="overflow-hidden flex flex-col justify-between group">
                <div>
                  {r.images?.[0]?.url ? (
                    <img
                      src={r.images[0].url}
                      alt={r.item_name}
                      className="h-40 w-full object-cover bg-slate-100 transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="h-32 w-full bg-gradient-to-br from-slate-100 to-indigo-50/60 dark:from-slate-800 dark:to-indigo-950/30 border-b border-slate-200/80 dark:border-slate-800 flex flex-col items-center justify-center text-slate-400">
                      <Camera className="h-6 w-6 mb-1" />
                      <span className="text-[11px] font-medium">{r.category} • No photo uploaded</span>
                    </div>
                  )}
                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                        Found • {r.found_code}
                      </span>
                      <StatusBadge status={r.status} />
                    </div>
                    <h3 className="text-sm font-bold group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                      {r.item_name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {r.category} • {r.colour || 'N/A'} {r.brand ? `• ${r.brand}` : ''}
                    </p>
                    {r.description && (
                      <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-2">{r.description}</p>
                    )}
                    {r.distinguishing_marks && (
                      <p className="text-[11px] text-slate-500">
                        <strong>Marks:</strong> {r.distinguishing_marks}
                      </p>
                    )}
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {r.location_name}{r.building_or_zone ? ` (${r.building_or_zone})` : ''} • {r.found_date}
                    </p>
                    <p className="text-[11px] rounded-lg bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5 text-slate-600 dark:text-slate-300">
                      <strong>Held:</strong> {r.held_where_label || 'Institution Lost & Found Office'}
                    </p>
                  </div>
                </div>
                <div className="px-4 pb-4 flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" className="flex-1" onClick={() => setSelectedDetails(r)}>
                    <Eye className="h-3.5 w-3.5" /> Details
                  </Button>
                  {r.status !== 'successfully_recovered' && r.status !== 'closed' ? (
                    <Button size="sm" variant="outline" className="flex-1" onClick={() => setPendingClaimItem(r)}>
                      <ShieldCheck className="h-3.5 w-3.5" /> Claim &amp; Verify
                    </Button>
                  ) : (
                    <span className="flex-1 inline-flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-500">
                      Recovered — Historical Only
                    </span>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <FoundItemDetailsModal
        item={selectedDetails}
        onClose={() => setSelectedDetails(null)}
        onStartClaim={(item) => {
          setSelectedDetails(null)
          setPendingClaimItem(item)
        }}
      />

      <ClaimConfirmationModal
        open={Boolean(pendingClaimItem)}
        itemName={pendingClaimItem?.item_name || ''}
        itemCode={pendingClaimItem?.found_code}
        loading={creatingClaim}
        onConfirm={confirmStartClaim}
        onCancel={() => !creatingClaim && setPendingClaimItem(null)}
      />
    </AppLayout>
  )
}
