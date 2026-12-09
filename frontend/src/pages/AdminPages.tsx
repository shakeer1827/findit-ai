import { useEffect, useState } from 'react'
import { AlertTriangle, Building2, CheckCircle2, ShieldCheck, Sliders, Users } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import { AppLayout } from '../components/AppLayout'
import { Button, Card, EmptyState, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'

interface PendingInstitutionRow {
  id: string
  name: string
  code: string
  institution_type: string
  city: string
  state: string
  contact_office_name: string
}

interface PendingClaimRow {
  id: string
  found_item_id: string
  status: string
  verification_score: number
  ai_recommendation: string
  found_item?: { found_code: string; item_name: string; location_name: string }
}

interface ModerationReportRow {
  id: string
  item_type: 'lost' | 'found'
  code: string
  item_name: string
  category: string
  location_name: string
  status: string
  moderation?: { flag?: string; duplicate_of_id?: string; note?: string } | null
}

interface ModerationQueue {
  pending_institutions: PendingInstitutionRow[]
  pending_claims: PendingClaimRow[]
  reports: ModerationReportRow[]
}

interface AdminOverview {
  metrics: {
    total_users: number
    total_institutions: number
    total_lost_reports: number
    total_found_reports: number
    potential_matches: number
    pending_claims: number
    successful_recoveries: number
    pending_access_requests: number
  }
  recent_audit_logs: Array<{ id: string; action: string; target_table: string; created_at: string }>
  recent_agent_logs: Array<{ id: string; agent_name: string; status: string; duration_ms: number; created_at: string }>
}

interface AdminUserRow {
  id: string
  full_name: string
  email: string
  role: string
  is_active: boolean
}

function AdminDashboardCore({ title, subtitle }: { title: string; subtitle: string }) {
  const { profile } = useAuth()
  const { showToast } = useToast()
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [users, setUsers] = useState<AdminUserRow[]>([])
  const [queue, setQueue] = useState<ModerationQueue>({ pending_institutions: [], pending_claims: [], reports: [] })
  const [queueTab, setQueueTab] = useState<'claims' | 'reports' | 'institutions'>('claims')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [duplicateTargetByReport, setDuplicateTargetByReport] = useState<Record<string, string>>({})
  const [weights, setWeights] = useState({
    image_weight: 0.30,
    description_weight: 0.25,
    attributes_weight: 0.20,
    location_weight: 0.15,
    datetime_weight: 0.10,
    strong_threshold: 0.78,
    possible_threshold: 0.52,
    low_threshold: 0.30,
  })

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const [ov, us, q, w] = await Promise.all([
        api.get<AdminOverview>('/api/admin/overview'),
        api.get<AdminUserRow[]>('/api/admin/users'),
        api.get<ModerationQueue>('/api/admin/moderation-queue'),
        api.get<typeof weights>('/api/matching/weights').catch(() => null),
      ])
      setOverview(ov)
      setUsers(Array.isArray(us) ? us : [])
      if (q) setQueue(q)
      if (w && typeof w.image_weight === 'number') setWeights(w)
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Could not load administration dashboard'
      setError(msg)
      showToast(msg, 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const verifyInstitution = async (instId: string) => {
    try {
      await api.post(`/api/institutions/${instId}/verify`, {})
      showToast('Institution verified and activated', 'success')
      load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Verification failed', 'error')
    }
  }

  const reviewClaim = async (claimId: string, decision: 'approved' | 'rejected') => {
    try {
      await api.post(`/api/verification/claims/${claimId}/review`, {
        decision,
        admin_notes: `Reviewed in moderation queue (${decision})`,
      })
      showToast(`Claim ${decision}`, 'success')
      load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Claim review failed', 'error')
    }
  }

  const moderateReport = async (
    row: ModerationReportRow,
    action: 'flag_suspicious' | 'mark_duplicate' | 'clear_flag',
  ) => {
    try {
      await api.post(`/api/admin/reports/${row.item_type}/${row.id}/moderate`, {
        action,
        duplicate_of_id: duplicateTargetByReport[row.id] || '',
        moderation_note: action === 'mark_duplicate' ? 'Linked as duplicate by staff' : action === 'flag_suspicious' ? 'Flagged for staff inspection' : '',
      })
      showToast(`Report updated (${action.replace(/_/g, ' ')})`, 'success')
      load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Moderation failed', 'error')
    }
  }

  const saveWeights = async () => {
    try {
      await api.put('/api/matching/weights', weights)
      showToast('AI matching weights updated', 'success')
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not update weights', 'error')
    }
  }

  const changeUserRole = async (id: string, role: string) => {
    try {
      await api.patch(`/api/admin/users/${id}/role`, { role })
      showToast('User role updated', 'success')
      load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Role update failed', 'error')
    }
  }

  const m = overview?.metrics

  return (
    <AppLayout title={title} subtitle={subtitle}>
      <div className="space-y-6">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : error ? (
          <ErrorRetryCard message={error} onRetry={load} />
        ) : null}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: 'Registered Users', val: m?.total_users ?? 0, icon: Users, accent: 'border-t-2 border-t-indigo-500' },
            { label: 'Institutions', val: m?.total_institutions ?? 0, icon: Building2, accent: 'border-t-2 border-t-emerald-500' },
            { label: 'Lost / Found Reports', val: `${m?.total_lost_reports ?? 0} / ${m?.total_found_reports ?? 0}`, icon: ShieldCheck, accent: 'border-t-2 border-t-brand-600' },
            { label: 'Pending Claims / Access', val: `${m?.pending_claims ?? 0} / ${m?.pending_access_requests ?? 0}`, icon: Sliders, accent: 'border-t-2 border-t-amber-500' },
          ].map((c) => {
            const Icon = c.icon
            return (
              <Card key={c.label} hover className={`p-4 ${c.accent}`}>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>{c.label}</span>
                  <Icon className="h-4 w-4 text-brand-600" />
                </div>
                <p className="mt-2 text-2xl font-extrabold">{c.val}</p>
              </Card>
            )
          })}
        </div>

        {/* Staff Moderation Queue (Claims, Suspicious/Duplicate Reports, Institution Registrations) */}
        <Card className="p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold">Institution Moderation Queue</h3>
              <p className="text-xs text-slate-500">
                Review escalated claims, suspicious or duplicate reports, and pending institution registrations.
              </p>
            </div>
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Moderation queue sections">
              <Button role="tab" aria-selected={queueTab === 'claims'} size="sm" variant={queueTab === 'claims' ? 'primary' : 'outline'} onClick={() => setQueueTab('claims')}>
                Claims ({queue.pending_claims.length})
              </Button>
              <Button role="tab" aria-selected={queueTab === 'reports'} size="sm" variant={queueTab === 'reports' ? 'primary' : 'outline'} onClick={() => setQueueTab('reports')}>
                Reports &amp; Duplicates ({queue.reports.length})
              </Button>
              {profile?.role === 'super_admin' && (
                <Button role="tab" aria-selected={queueTab === 'institutions'} size="sm" variant={queueTab === 'institutions' ? 'primary' : 'outline'} onClick={() => setQueueTab('institutions')}>
                  Institutions ({queue.pending_institutions.length})
                </Button>
              )}
            </div>
          </div>

          {queueTab === 'claims' ? (
            queue.pending_claims.length === 0 ? (
              <EmptyState icon={CheckCircle2} title="No pending claims awaiting review" description="All ownership verification claims have been processed." />
            ) : (
              <div key="claims" className="space-y-3 panel-enter">
                {queue.pending_claims.map((c) => (
                  <div key={c.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold">{c.found_item?.found_code || 'ITEM'}</span>
                        <StatusBadge status={c.status} />
                      </div>
                      <p className="text-sm font-semibold">{c.found_item?.item_name || 'Claimed Item'}</p>
                      <p className="text-slate-500">
                        Verification Score: {Math.round((c.verification_score || 0) * 100)}% • {c.found_item?.location_name || ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => reviewClaim(c.id, 'approved')}>Approve</Button>
                      <Button size="sm" variant="danger" onClick={() => reviewClaim(c.id, 'rejected')}>Reject</Button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : queueTab === 'reports' ? (
            queue.reports.length === 0 ? (
              <EmptyState icon={AlertTriangle} title="No reports in queue" description="Recent lost and found reports for your scope appear here." />
            ) : (
              <div className="space-y-3">
                {queue.reports.slice(0, 20).map((r) => (
                  <div key={`${r.item_type}-${r.id}`} className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold">{r.code}</span>
                        <StatusBadge status={r.item_type} />
                        <StatusBadge status={r.status} />
                        {r.moderation?.flag && (
                          <span className="rounded-full bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-200">
                            {r.moderation.flag.replace(/_/g, ' ')}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-semibold">{r.item_name}</p>
                      <p className="text-slate-500">{r.category} • {r.location_name}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        aria-label={`Original report code for duplicate link on ${r.code}`}
                        value={duplicateTargetByReport[r.id] || ''}
                        onChange={(e) => setDuplicateTargetByReport({ ...duplicateTargetByReport, [r.id]: e.target.value })}
                        placeholder="Original code (optional)"
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs w-40"
                      />
                      <Button size="sm" variant="outline" onClick={() => moderateReport(r, 'flag_suspicious')}>Flag Suspicious</Button>
                      <Button size="sm" variant="outline" onClick={() => moderateReport(r, 'mark_duplicate')}>Link Duplicate</Button>
                      {r.moderation && (
                        <Button size="sm" variant="ghost" onClick={() => moderateReport(r, 'clear_flag')}>Clear</Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : queue.pending_institutions.length === 0 ? (
            <EmptyState icon={Building2} title="No pending institutions" description="All registered institutions are currently verified." />
          ) : (
            <div className="space-y-3">
              {queue.pending_institutions.map((inst) => (
                <div key={inst.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-xs">
                  <div>
                    <p className="text-sm font-bold">{inst.name} ({inst.code})</p>
                    <p className="text-slate-500 capitalize">{inst.institution_type} • {inst.city}{inst.state ? `, ${inst.state}` : ''} • {inst.contact_office_name}</p>
                  </div>
                  <Button size="sm" onClick={() => verifyInstitution(inst.id)}>Verify &amp; Activate</Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Configurable AI Matching Engine Weights */}
        <Card className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold">Configurable AI Matching Weights</h3>
              <p className="text-xs text-slate-500">Weights must sum to 1.00 (100%).</p>
            </div>
            <Button size="sm" onClick={saveWeights}>Save Weights</Button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            {[
              { key: 'image_weight', label: 'Image' },
              { key: 'description_weight', label: 'Description' },
              { key: 'attributes_weight', label: 'Attributes' },
              { key: 'location_weight', label: 'Location' },
              { key: 'datetime_weight', label: 'Date/Time' },
            ].map((w) => (
              <div key={w.key}>
                <label className="block font-medium mb-1">{w.label}</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  value={weights[w.key as keyof typeof weights]}
                  onChange={(e) => setWeights({ ...weights, [w.key]: parseFloat(e.target.value) || 0 })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                />
              </div>
            ))}
          </div>
        </Card>

        {/* User Governance */}
        <Card className="p-6 space-y-3">
          <h3 className="text-base font-bold">Users &amp; Role Management ({users.length})</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Role</th>
                  {profile?.role === 'super_admin' && <th className="py-2">Change Role</th>}
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-2 pr-3 font-medium">{u.full_name}</td>
                    <td className="py-2 pr-3 text-slate-500">{u.email}</td>
                    <td className="py-2 pr-3"><StatusBadge status={u.role} /></td>
                    {profile?.role === 'super_admin' && (
                      <td className="py-2">
                        <select
                          value={u.role}
                          onChange={(e) => changeUserRole(u.id, e.target.value)}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                        >
                          <option value="student_user">student_user</option>
                          <option value="finder">finder</option>
                          <option value="institution_admin">institution_admin</option>
                          <option value="super_admin">super_admin</option>
                        </select>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Audit & Agent Execution Logs */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-5 space-y-2">
            <h3 className="text-sm font-bold">Recent Security Audit Logs</h3>
            {(overview?.recent_audit_logs || []).map((log) => (
              <div key={log.id} className="flex justify-between text-xs border-b border-slate-100 dark:border-slate-800 py-1.5">
                <span className="font-mono">{log.action}</span>
                <span className="text-slate-500">{new Date(log.created_at).toLocaleString()}</span>
              </div>
            ))}
          </Card>

          <Card className="p-5 space-y-2">
            <h3 className="text-sm font-bold">Recent Multi-Agent Logs</h3>
            {(overview?.recent_agent_logs || []).map((log) => (
              <div key={log.id} className="flex justify-between items-center text-xs border-b border-slate-100 dark:border-slate-800 py-1.5">
                <span>{log.agent_name}</span>
                <div className="flex items-center gap-2">
                  <span>{log.duration_ms}ms</span>
                  <StatusBadge status={log.status} />
                </div>
              </div>
            ))}
          </Card>
        </div>
      </div>
    </AppLayout>
  )
}

export function InstitutionDashboardPage() {
  return (
    <AdminDashboardCore
      title="Institution Administrator Dashboard"
      subtitle="Manage campus lost & found reports, ownership verification approvals, CCTV/kiosk requests, and handovers."
    />
  )
}

export function AdminDashboardPage() {
  return (
    <AdminDashboardCore
      title="Platform Administrator Dashboard"
      subtitle="Platform-wide oversight, multi-institution verification, AI matching weights, and security audit logs."
    />
  )
}
