import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Bell,
  CheckCircle2,
  Clock,
  FileText,
  PackageCheck,
  Search,
  Sparkles,
} from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { AppLayout } from '../components/AppLayout'
import { Button, Card, EmptyState, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'
import type { FoundItem, LostItem, NotificationItem, PotentialMatch } from '../types'

interface DashboardSummary {
  stats: {
    total_lost_reports: number
    total_found_reports: number
    potential_matches: number
    successfully_recovered: number
    pending_claims: number
  }
  my_lost_reports: LostItem[]
  my_found_reports: FoundItem[]
  potential_matches: PotentialMatch[]
  notifications: NotificationItem[]
  recent_lost: LostItem[]
  recent_found: FoundItem[]
  pending_verification: Array<{ id: string; status: string; verification_score: number; created_at: string }>
  recoveries: Array<{ id: string; owner_id?: string; status: string; confirmation_code: string; collection_location: string }>
}

export function DashboardPage() {
  const { profile } = useAuth()
  const [data, setData] = useState<DashboardSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = () => {
    setLoading(true)
    setError('')
    api
      .get<DashboardSummary>('/api/dashboard/summary')
      .then(setData)
      .catch((err) => setError(err.message || 'Could not load dashboard summary.'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  const stats = data?.stats
  const myLost = data?.my_lost_reports || []
  const myFound = data?.my_found_reports || []
  const potentialMatches = data?.potential_matches || []
  const notifications = data?.notifications || []
  const readyOwnerPickups = (data?.recoveries || []).filter(
    (r) => (!r.owner_id || r.owner_id === profile?.id) && (r.status === 'ready_for_collection' || r.status === 'collection_scheduled'),
  )

  return (
    <AppLayout
      title={`Welcome, ${profile?.full_name || 'User'}`}
      subtitle={profile?.institution?.name || 'Multi-Institution Lost & Found Workspace'}
    >
      <div className="space-y-6">
        {/* Primary Actions — Midnight Command Strip */}
        <Card className="bg-midnight-900 text-white border-white/10 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-md">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300 mb-1">
              <Sparkles className="h-3.5 w-3.5" />
              Recovery Network Console
            </div>
            <h2 className="text-lg font-extrabold text-white">Quick Recovery Actions</h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Report an item, search across participating campuses, or check live AI similarity estimates.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link to="/report-lost">
              <Button className="bg-indigo-600 hover:bg-indigo-500 text-white">
                <FileText className="h-4 w-4 text-rose-300" /> I Lost Something
              </Button>
            </Link>
            <Link to="/report-found">
              <Button variant="mint">
                <PackageCheck className="h-4 w-4" /> I Found Something
              </Button>
            </Link>
            <Link to="/search">
              <Button
                variant="outline"
                className="border-white/20 bg-white/5 text-slate-100 hover:bg-white/10 hover:text-white hover:border-indigo-400"
              >
                <Search className="h-4 w-4" /> Search Found Items
              </Button>
            </Link>
          </div>
        </Card>

        {error && <ErrorRetryCard message={error} onRetry={load} />}

        {!loading && !error && readyOwnerPickups.length > 0 && (
          <Card className="border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                {readyOwnerPickups.length} Item{readyOwnerPickups.length === 1 ? '' : 's'} Ready for Pickup
              </p>
              <p className="text-xs text-emerald-800 dark:text-emerald-300">
                View your private collection code and safe pickup instructions, then tap <strong>Mark as Recovered</strong> once collected.
              </p>
            </div>
            <Link to="/recovery" className="shrink-0">
              <Button size="sm" variant="mint">Open Recovery &amp; Mark Recovered</Button>
            </Link>
          </Card>
        )}

        {/* Real Database Statistics */}
        {loading ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            {[1, 2, 3, 4, 5].map((n) => <SkeletonCard key={n} />)}
          </div>
        ) : !error ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {[
              { label: 'My Lost Reports', value: stats?.total_lost_reports ?? 0, icon: FileText, tone: 'text-rose-600', accent: 'border-t-2 border-t-rose-500', to: '/my-reports' },
              { label: 'My Found Reports', value: stats?.total_found_reports ?? 0, icon: PackageCheck, tone: 'text-indigo-600', accent: 'border-t-2 border-t-indigo-500', to: '/my-reports' },
              { label: 'Potential Matches', value: stats?.potential_matches ?? 0, icon: Sparkles, tone: 'text-indigo-600', accent: 'border-t-2 border-t-indigo-500', to: '/matches' },
              { label: 'Recovered Items', value: stats?.successfully_recovered ?? 0, icon: CheckCircle2, tone: 'text-emerald-600', accent: 'border-t-2 border-t-emerald-500', to: '/recovery' },
              { label: 'Pending Claims', value: stats?.pending_claims ?? 0, icon: Clock, tone: 'text-amber-600', accent: 'border-t-2 border-t-amber-500', to: '/verification' },
            ].map((s) => {
              const Icon = s.icon
              return (
                <Link key={s.label} to={s.to} className="block focus:outline-none focus:ring-2 focus:ring-brand-500 rounded-2xl">
                  <Card hover className={`p-4 ${s.accent}`}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{s.label}</span>
                      <Icon className={`h-4 w-4 ${s.tone}`} />
                    </div>
                    <p className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">{s.value}</p>
                  </Card>
                </Link>
              )
            })}
          </div>
        ) : null}

        {/* Two-column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* My Lost & Found Reports */}
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">My Recent Reports</h3>
              <Link to="/my-reports" className="text-xs font-semibold text-brand-600 dark:text-indigo-400 hover:underline">
                View all
              </Link>
            </div>
            {loading ? (
              <SkeletonCard />
            ) : (!myLost.length && !myFound.length) ? (
              <EmptyState
                icon={FileText}
                title="No reports submitted yet"
                description="When you report a lost or found item, it will appear here with live AI matching status."
              />
            ) : (
              <div className="space-y-2.5">
                {myLost.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{item.item_name}</p>
                      <p className="text-xs text-slate-500 truncate">
                        Lost • {item.report_code} • {item.location_name}
                      </p>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>
                ))}
                {myFound.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{item.item_name}</p>
                      <p className="text-xs text-slate-500 truncate">
                        Found • {item.found_code} • {item.location_name}
                      </p>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Potential Matches & Notifications */}
          <div className="space-y-6">
            <Card className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">AI Potential Matches</h3>
                <Link to="/matches" className="text-xs font-semibold text-brand-600 dark:text-indigo-400 hover:underline">
                  Explore matches
                </Link>
              </div>
              {!potentialMatches.length ? (
                <p className="text-xs text-slate-500 py-4 text-center">No potential matches detected yet.</p>
              ) : (
                <div className="space-y-2">
                  {potentialMatches.map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 p-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-indigo-700 dark:text-indigo-300">
                          {Math.round(m.overall_score * 100)}% AI Similarity Estimate
                        </p>
                        <p className="text-slate-500 line-clamp-1 mt-0.5">{m.explanation}</p>
                      </div>
                      <StatusBadge status={m.match_tier} />
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  <Bell className="h-4 w-4 text-brand-600" /> Recent Notifications
                </h3>
                <Link to="/notifications" className="text-xs font-semibold text-brand-600 dark:text-indigo-400 hover:underline">
                  Open center
                </Link>
              </div>
              {!notifications.length ? (
                <p className="text-xs text-slate-500 py-3 text-center">You are all caught up.</p>
              ) : (
                <div className="space-y-2">
                  {notifications.slice(0, 4).map((n) => (
                    <Link
                      key={n.id}
                      to={n.link_path || '/notifications'}
                      onClick={() => {
                        if (!n.is_read) {
                          api.post(`/api/notifications/${n.id}/read`).then(() => {
                            window.dispatchEvent(new Event('findit-notifications-updated'))
                          }).catch(() => {})
                        }
                      }}
                      className={`block rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors ${
                        n.is_historical ? 'opacity-75 bg-slate-50/60 dark:bg-slate-900/40' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold truncate">{n.title}</p>
                        {n.is_historical ? (
                          <span className="shrink-0 rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                            {n.resolved_status ? n.resolved_status.replace(/_/g, ' ') : 'Resolved'}
                          </span>
                        ) : !n.is_read ? (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-brand-600" aria-label="Unread notification" />
                        ) : null}
                      </div>
                      <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">{n.message}</p>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>

        {/* Network Recently Reported Items */}
        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-bold">Recently Reported Across Participating Institutions</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {[...(data?.recent_found || []).map((f) => ({ ...f, kind: 'Found' })), ...(data?.recent_lost || []).map((l) => ({ ...l, kind: 'Lost' }))]
              .slice(0, 6)
              .map((item) => (
                <div key={item.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-brand-300 dark:hover:border-indigo-700 hover:shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-brand-600 dark:text-indigo-400">
                      {item.kind} • {item.category}
                    </span>
                    <StatusBadge status={item.status} />
                  </div>
                  <p className="text-sm font-semibold truncate">{item.item_name}</p>
                  <p className="text-xs text-slate-500 truncate">{item.location_name}</p>
                </div>
              ))}
          </div>
        </Card>
      </div>
    </AppLayout>
  )
}
