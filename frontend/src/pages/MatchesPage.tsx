import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle, Camera, CheckCircle2, Flag, MapPin, PlusCircle, ShieldCheck, Sparkles, X } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import type { FoundItem, LostItem, PotentialMatch } from '../types'
import { AppLayout } from '../components/AppLayout'
import { ClaimConfirmationModal } from '../components/ClaimConfirmationModal'
import { CustodyLocationCard } from '../components/CustodyLocationCard'
import { Button, Card, EmptyState, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'

interface AgentLogRow {
  id: string
  pipeline_run_id: string
  agent_name: string
  status: string
  duration_ms: number
  error_message: string
  created_at: string
}

interface LocationGroup {
  lost_item: Partial<LostItem>
  found_items: Array<
    FoundItem & {
      institution?: { id: string; name: string; city?: string } | null
      distance_km?: number | null
      same_institution?: boolean
      match_score?: number | null
      match_tier?: string | null
    }
  >
}

export function MatchesPage() {
  const { profile, capabilities } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const isAdmin = profile?.role === 'institution_admin' || profile?.role === 'super_admin'
  const [mineOnly, setMineOnly] = useState(true)
  const [matches, setMatches] = useState<PotentialMatch[]>([])
  const [locationGroups, setLocationGroups] = useState<LocationGroup[]>([])
  const [logs, setLogs] = useState<AgentLogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [locError, setLocError] = useState<string | null>(null)
  const activeTab: 'ai' | 'location' = searchParams.get('tab') === 'location' ? 'location' : 'ai'
  const switchTab = (next: 'ai' | 'location') => {
    setSearchParams({ tab: next }, { replace: true })
  }
  const [pendingClaim, setPendingClaim] = useState<{
    foundItemId: string
    lostItemId?: string
    matchId?: string
    itemName: string
    itemCode?: string
  } | null>(null)
  const [creatingClaim, setCreatingClaim] = useState(false)
  const [badMatchTarget, setBadMatchTarget] = useState<PotentialMatch | null>(null)
  const [badMatchReason, setBadMatchReason] = useState('Not my item — different model or markings')
  const [reportingBad, setReportingBad] = useState(false)

  const loadData = async (scopeMineOnly = mineOnly) => {
    setLoading(true)
    setError(null)
    setLocError(null)
    try {
      const [mRes, locRes, logRes] = await Promise.allSettled([
        api.get<PotentialMatch[]>(`/api/matching/list?mine_only=${scopeMineOnly}`),
        api.get<LocationGroup[]>('/api/matching/by-location'),
        api.get<AgentLogRow[]>('/api/matching/agent-logs?limit=20'),
      ])
      if (mRes.status === 'rejected') {
        setError((mRes.reason as Error)?.message || 'Could not load AI matches')
        setMatches([])
      } else {
        setMatches(Array.isArray(mRes.value) ? mRes.value : [])
      }
      if (locRes.status === 'rejected') {
        setLocError((locRes.reason as Error)?.message || 'Could not load location-based matches')
        setLocationGroups([])
      } else {
        setLocationGroups(Array.isArray(locRes.value) ? locRes.value : [])
      }
      setLogs(logRes.status === 'fulfilled' && Array.isArray(logRes.value) ? logRes.value : [])
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Could not load matches'
      setError(msg)
      showToast(msg, 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData(mineOnly)
  }, [mineOnly])

  useEffect(() => {
    if (!badMatchTarget || reportingBad) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBadMatchTarget(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [badMatchTarget, reportingBad])

  const confirmAndStartVerification = async () => {
    if (!pendingClaim) return
    setCreatingClaim(true)
    try {
      const res = await api.post<{ claim: { id: string } }>('/api/verification/claims', {
        found_item_id: pendingClaim.foundItemId,
        lost_item_id: pendingClaim.lostItemId,
        match_id: pendingClaim.matchId,
      })
      showToast('Ownership verification session started', 'success')
      setPendingClaim(null)
      navigate(`/verification?claim=${res.claim.id}`)
    } catch (err: unknown) {
      showToast((err as Error).message || 'Unable to start verification', 'error')
    } finally {
      setCreatingClaim(false)
    }
  }

  const submitBadMatch = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!badMatchTarget) return
    setReportingBad(true)
    try {
      await api.post(`/api/matching/${badMatchTarget.id}/report-bad`, {
        reason: badMatchReason.trim() || 'Incorrect match reported by user',
      })
      showToast('Match dismissed and feedback recorded', 'info')
      setBadMatchTarget(null)
      await loadData(mineOnly)
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not report bad match', 'error')
    } finally {
      setReportingBad(false)
    }
  }

  const locationCount = locationGroups.reduce((acc, g) => acc + g.found_items.length, 0)

  return (
    <AppLayout
      title="Potential Matches & Location Discovery"
      subtitle="AI match scores are guidance only — all public found-item details are visible below. Verify ownership to unlock exact pickup & custody instructions."
    >
      <div className="space-y-6">
        {capabilities && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Active AI Engines:</strong>{' '}
              {capabilities.image_ai.openclip_available
                ? 'OpenCLIP ViT-B-32 + OpenCV Vision, Text NLP, Location Proximity'
                : capabilities.image_ai.gemini_vision_available
                  ? `OpenCLIP unavailable locally — ${capabilities.image_ai.embedding_model} visual fallback + Text & Location agents`
                  : capabilities.image_ai.opencv_available
                    ? 'OpenCLIP & Gemini Vision unavailable — OpenCV colour-histogram fallback + Text & Location agents'
                    : 'Visual embeddings unavailable — Text, Attributes & Location matching active'}
            </span>
            <span className="text-[11px] text-slate-500">Visual models run only when reports include photos.</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Match discovery views">
            <Button
              role="tab"
              aria-selected={activeTab === 'ai'}
              variant={activeTab === 'ai' ? 'primary' : 'outline'}
              onClick={() => switchTab('ai')}
            >
              <Sparkles className="h-4 w-4" /> AI Matches{loading ? ' (Loading)' : ` (${matches.length})`}
            </Button>
            <Button
              role="tab"
              aria-selected={activeTab === 'location'}
              variant={activeTab === 'location' ? 'primary' : 'outline'}
              onClick={() => switchTab('location')}
            >
              <MapPin className="h-4 w-4" /> Found at Your Location{loading ? ' (Loading)' : ` (${locationCount})`}
            </Button>
          </div>

          {isAdmin && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setMineOnly((v) => !v)}
            >
              {mineOnly ? 'Showing: My Matches' : 'Showing: Institution Queue'}
            </Button>
          )}
        </div>

        {activeTab === 'ai' ? (
          loading ? (
            <div className="space-y-4">
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : error ? (
            <ErrorRetryCard message={error} onRetry={() => loadData(mineOnly)} />
          ) : matches.length === 0 ? (
            <EmptyState
              icon={Sparkles}
              title="No potential matches identified yet"
              description="Submit lost or found reports and our 5-agent matching engine will rank potential matches here. You can also check the 'Found at Your Location' tab."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link to="/report-lost"><Button size="sm"><PlusCircle className="h-4 w-4" /> Report Lost Item</Button></Link>
                  <Link to="/search"><Button size="sm" variant="outline">Browse Found Items</Button></Link>
                </div>
              }
            />
          ) : (
            <div className="space-y-4 panel-enter">
              {matches.map((m) => {
                const pct = Math.round(m.overall_score * 100)
                const isPhone = (m.found_item?.category || '').toLowerCase().includes('phone')
                return (
                  <Card key={m.id} hover className="p-5 space-y-4">
                    {/* Photo First -> Match Percentage Second -> Reasons & Status */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start border-b border-slate-100 dark:border-slate-800 pb-4">
                      <div className="sm:col-span-4">
                        {m.found_item?.images?.[0]?.url ? (
                          <img
                            src={m.found_item.images[0].url}
                            alt={m.found_item.item_name || 'Found item photograph'}
                            className="h-44 w-full object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                          />
                        ) : (
                          <div className="h-44 w-full rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex flex-col items-center justify-center text-center p-4">
                            <Camera className="h-6 w-6 text-slate-400 mb-1.5" />
                            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                              {m.found_item?.category || 'Reported Item'}
                            </p>
                            <p className="text-[11px] text-slate-400 mt-0.5">No photo uploaded by finder</p>
                          </div>
                        )}
                      </div>

                      <div className="sm:col-span-8 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-3 py-1 text-base font-extrabold text-indigo-700 dark:text-indigo-300">
                                {pct}% Match Estimate
                              </span>
                              <StatusBadge status={m.match_tier} />
                              <StatusBadge status={m.found_item?.status || m.status} />
                            </div>
                            <h3 className="text-base font-bold text-slate-900 dark:text-white">
                              {m.found_item?.item_name || 'Matched Found Item'} ({m.found_item?.found_code})
                            </h3>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setBadMatchTarget(m)
                                setBadMatchReason('Not my item — different colour, brand, or markings')
                              }}
                            >
                              <Flag className="h-3.5 w-3.5" /> Report Bad Match
                            </Button>
                            {m.found_item?.status !== 'successfully_recovered' && m.found_item?.status !== 'closed' ? (
                              <Button
                                size="sm"
                                onClick={() =>
                                  setPendingClaim({
                                    foundItemId: m.found_item_id,
                                    lostItemId: m.lost_item_id,
                                    matchId: m.id,
                                    itemName: m.found_item?.item_name || 'Matched Item',
                                    itemCode: m.found_item?.found_code,
                                  })
                                }
                              >
                                <ShieldCheck className="h-4 w-4" /> Verify &amp; Claim
                              </Button>
                            ) : (
                              <span className="inline-flex items-center rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                                Closed / Recovered
                              </span>
                            )}
                          </div>
                        </div>

                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{m.explanation}</p>

                        {(m.matching_reasons || []).length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {m.matching_reasons.slice(0, 4).map((reason, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/50 px-2 py-1 text-[11px] text-emerald-800 dark:text-emerald-300"
                              >
                                <CheckCircle2 className="h-3 w-3 shrink-0" /> {reason}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3.5 space-y-1">
                        <p className="font-bold uppercase text-slate-500">Your Lost Report ({m.lost_item?.report_code})</p>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{m.lost_item?.item_name}</p>
                        <p className="text-slate-600 dark:text-slate-400">
                          {m.lost_item?.category} • {m.lost_item?.colour || 'N/A'} • {m.lost_item?.location_name}
                        </p>
                      </div>

                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3.5 space-y-1.5">
                        <p className="font-bold uppercase text-slate-500">Found Details ({m.found_item?.found_code})</p>
                        <p className="text-slate-600 dark:text-slate-400">
                          {m.found_item?.category} • {m.found_item?.colour || 'N/A'} {m.found_item?.brand ? `• ${m.found_item.brand}` : ''}
                        </p>
                        <p className="text-slate-600 dark:text-slate-400">
                          Found Location: <strong>{m.found_item?.location_name}</strong>
                          {m.found_item?.building_or_zone ? ` (${m.found_item.building_or_zone})` : ''}
                          {m.found_item?.found_date ? ` (${m.found_item.found_date})` : ''}
                        </p>
                        {m.found_item?.description && (
                          <p className="text-slate-700 dark:text-slate-200">
                            <strong>Description:</strong> {m.found_item.description}
                          </p>
                        )}
                        {m.found_item?.distinguishing_marks && (
                          <p className="text-slate-600 dark:text-slate-300">
                            <strong>Distinguishing Marks:</strong> {m.found_item.distinguishing_marks}
                          </p>
                        )}
                        {m.is_verified_owner && m.found_item?.custody_details ? (
                          <div className="mt-2">
                            <CustodyLocationCard
                              custody={m.found_item.custody_details}
                              isPhone={isPhone}
                            />
                          </div>
                        ) : (
                          <div className="mt-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-2.5 text-amber-900 dark:text-amber-200 space-y-1">
                            <p className="font-semibold">
                              Currently Held: {m.found_item?.held_where_label || 'Institution Lost & Found Office'}
                            </p>
                            <p className="text-[11px]">
                              {m.found_item?.safe_pickup_location || 'Click Verify & Claim to answer quick non-sensitive ownership questions and unlock exact pickup authorization.'}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Signal Breakdown */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                      {[
                        { label: 'Image (30%)', val: m.signal_breakdown?.image },
                        { label: 'Description (25%)', val: m.signal_breakdown?.description },
                        { label: 'Attributes (20%)', val: m.signal_breakdown?.attributes },
                        { label: 'Location (15%)', val: m.signal_breakdown?.location },
                        { label: 'Timeline (10%)', val: m.signal_breakdown?.datetime },
                      ].map((sig) => (
                        <div key={sig.label} className="rounded-xl border border-slate-200 dark:border-slate-800 p-2">
                          <p className="text-[11px] text-slate-500">{sig.label}</p>
                          <p className="text-sm font-bold mt-0.5">
                            {sig.val === null || sig.val === undefined ? 'N/A' : `${Math.round(sig.val * 100)}%`}
                          </p>
                        </div>
                      ))}
                    </div>

                    {(m.signal_breakdown?.models_used?.length || m.signal_breakdown?.unavailable_components?.length) ? (
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/40 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                        {m.signal_breakdown.models_used && m.signal_breakdown.models_used.length > 0 && (
                          <span>
                            <strong>Models run:</strong> {m.signal_breakdown.models_used.join(', ')}
                          </span>
                        )}
                        {m.signal_breakdown.unavailable_components && m.signal_breakdown.unavailable_components.length > 0 && (
                          <span className="text-amber-700 dark:text-amber-400">
                            <strong>Unavailable / Skipped:</strong> {m.signal_breakdown.unavailable_components.join(', ')}
                          </span>
                        )}
                      </div>
                    ) : null}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="space-y-1">
                        <p className="font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Strongest Matching Signals
                        </p>
                        {(m.matching_reasons || []).map((r, i) => (
                          <p key={i} className="text-slate-600 dark:text-slate-400">• {r}</p>
                        ))}
                      </div>
                      {(m.conflicting_flags || []).length > 0 && (
                        <div className="space-y-1">
                          <p className="font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1">
                            <AlertTriangle className="h-3.5 w-3.5" /> Missing / Conflicting Signals
                          </p>
                          {m.conflicting_flags.map((c, i) => (
                            <p key={i} className="text-slate-600 dark:text-slate-400">• {c}</p>
                          ))}
                        </div>
                      )}
                    </div>
                  </Card>
                )
              })}
            </div>
          )
        ) : loading ? (
          <div className="space-y-4">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : locError ? (
          <ErrorRetryCard message={locError} onRetry={() => loadData(mineOnly)} />
        ) : locationGroups.length === 0 ? (
          <EmptyState
            icon={MapPin}
            title="No active lost reports to match by location"
            description="Report a lost item first and all found items from that same institution or location will be listed here."
            action={
              <Link to="/report-lost">
                <Button size="sm"><PlusCircle className="h-4 w-4" /> Report Lost Item</Button>
              </Link>
            }
          />
        ) : (
          <div className="space-y-6">
            {locationGroups.map((group) => (
              <Card key={group.lost_item.id} className="p-5 space-y-4">
                <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
                  <p className="text-xs font-bold uppercase text-brand-600 dark:text-indigo-400">
                    For Your Lost Report ({group.lost_item.report_code})
                  </p>
                  <h3 className="text-base font-bold">
                    {group.lost_item.item_name} — {group.lost_item.location_name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Showing all {group.found_items.length} found item(s) reported in the same institution/location:
                  </p>
                </div>

                {group.found_items.length === 0 ? (
                  <p className="text-xs text-slate-500">No items have been reported found at this location yet.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {group.found_items.map((f) => {
                      const pct = f.match_score !== null && f.match_score !== undefined ? Math.round(f.match_score * 100) : null
                      return (
                        <div key={f.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="font-mono text-[11px] text-slate-500">{f.found_code}</span>
                              <h4 className="text-sm font-bold">{f.item_name}</h4>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {pct !== null && (
                                <span className="rounded-full px-2 py-0.5 font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                  {pct}% Guidance
                                </span>
                              )}
                              <StatusBadge status={f.status} />
                            </div>
                          </div>

                          <p className="text-slate-600 dark:text-slate-400">
                            {f.category} {f.brand ? `• ${f.brand}` : ''} {f.colour ? `• ${f.colour}` : ''}
                          </p>
                          <p className="text-slate-500">
                            Found at: <strong>{f.location_name}</strong>{f.building_or_zone ? ` (${f.building_or_zone})` : ''} ({f.found_date})
                            {f.institution?.name ? ` • ${f.institution.name}` : ''}
                          </p>
                          {f.description && (
                            <p className="text-slate-700 dark:text-slate-300">{f.description}</p>
                          )}
                          {f.distinguishing_marks && (
                            <p className="text-slate-500"><strong>Marks:</strong> {f.distinguishing_marks}</p>
                          )}
                          <p className="rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 p-2 text-indigo-900 dark:text-indigo-200">
                            <strong>{f.held_where_label || 'Held at Institution Desk'}:</strong>{' '}
                            {f.safe_pickup_location || 'Verify ownership below to receive pickup authorization and exact handoff details.'}
                          </p>
                          {f.images?.[0]?.url && (
                            <img src={f.images[0].url} alt={f.item_name} className="h-32 w-full object-cover rounded-lg" />
                          )}
                          {f.status !== 'successfully_recovered' && f.status !== 'closed' && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="w-full"
                              onClick={() =>
                                setPendingClaim({
                                  foundItemId: f.id,
                                  lostItemId: group.lost_item.id,
                                  itemName: f.item_name,
                                  itemCode: f.found_code,
                                })
                              }
                            >
                              <ShieldCheck className="h-3.5 w-3.5" /> Claim / Verify This Item
                            </Button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}

        {logs.length > 0 && (
          <Card className="p-5 space-y-3">
            <h3 className="text-sm font-bold">Recent Multi-Agent Pipeline Logs</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3">Agent</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Duration</th>
                    <th className="py-2">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.slice(0, 10).map((log) => (
                    <tr key={log.id} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="py-2 pr-3 font-medium">{log.agent_name}</td>
                      <td className="py-2 pr-3"><StatusBadge status={log.status} /></td>
                      <td className="py-2 pr-3">{log.duration_ms}ms</td>
                      <td className="py-2 text-slate-500">{log.error_message || 'Completed cleanly'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>

      <ClaimConfirmationModal
        open={Boolean(pendingClaim)}
        itemName={pendingClaim?.itemName || ''}
        itemCode={pendingClaim?.itemCode}
        loading={creatingClaim}
        onConfirm={confirmAndStartVerification}
        onCancel={() => !creatingClaim && setPendingClaim(null)}
      />

      {badMatchTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bad-match-title"
        >
          <Card className="w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 id="bad-match-title" className="text-base font-bold">Report a Bad AI Match</h2>
              <button
                type="button"
                onClick={() => !reportingBad && setBadMatchTarget(null)}
                aria-label="Close bad match dialog"
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitBadMatch} className="space-y-3 text-xs">
              <p className="text-slate-600 dark:text-slate-300">
                Dismissing this suggestion removes it from your active matches and records feedback for your reports.
              </p>
              <div>
                <label htmlFor="bad-match-reason" className="block font-medium mb-1">Reason *</label>
                <select
                  id="bad-match-reason"
                  value={badMatchReason}
                  onChange={(e) => setBadMatchReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                >
                  <option value="Not my item — different colour, brand, or markings">Not my item — different colour, brand, or markings</option>
                  <option value="Wrong location or date">Wrong location or date</option>
                  <option value="Different item type">Different item type</option>
                  <option value="Already recovered elsewhere">Already recovered elsewhere</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" disabled={reportingBad} onClick={() => setBadMatchTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="danger" loading={reportingBad}>
                  Dismiss Match
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </AppLayout>
  )
}
