import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, FileText, History, Lock, PackageCheck, ShieldCheck, X } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import { AppLayout } from '../components/AppLayout'
import { ClaimProgressTracker } from '../components/ClaimProgressTracker'
import { Button, Card, EmptyState, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'

interface RecoveryRecord {
  id: string
  claim_id?: string
  status: string
  viewer_role?: 'owner' | 'finder' | 'admin'
  recovered_by_label?: string
  can_mark_recovered?: boolean
  confirmation_code: string
  collection_location: string
  collection_scheduled_at?: string | null
  recovered_at?: string | null
  handover_method: string
  notes: string
  found_item?: { found_code: string; item_name: string; category: string; custody_location?: string }
}

export function RecoveryHistoryPage() {
  const { profile } = useAuth()
  const { showToast } = useToast()
  const [records, setRecords] = useState<RecoveryRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'all' | 'active' | 'history'>('all')

  const [confirmTarget, setConfirmTarget] = useState<RecoveryRecord | null>(null)
  const [confirmChecked, setConfirmChecked] = useState(false)
  const [confirmNote, setConfirmNote] = useState('')
  const [confirming, setConfirming] = useState(false)

  const [receiptTarget, setReceiptTarget] = useState<RecoveryRecord | null>(null)
  const [receiptLoading, setReceiptLoading] = useState(false)
  const [receiptError, setReceiptError] = useState('')
  const [receiptData, setReceiptData] = useState<{
    record: {
      status: string
      handover_method: string
      recovered_at?: string | null
      recovered_by_label?: string
      confirmation_code?: string
      collection_location?: string
      found_item?: { found_code: string; item_name: string; category: string }
    }
    history: Array<{
      id: string
      action: string
      previous_status?: string
      new_status?: string
      close_reason?: string
      created_at: string
    }>
  } | null>(null)

  useEffect(() => {
    if (!confirmTarget && !receiptTarget) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (receiptTarget) setReceiptTarget(null)
      else if (confirmTarget && !confirming) setConfirmTarget(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmTarget, confirming, receiptTarget])

  const openReceiptHistory = async (rec: RecoveryRecord) => {
    setReceiptTarget(rec)
    setReceiptLoading(true)
    setReceiptError('')
    setReceiptData(null)
    try {
      const data = await api.get<typeof receiptData>(`/api/recovery/${rec.id}/history`)
      setReceiptData(data)
    } catch (err: unknown) {
      setReceiptError((err as Error).message || 'Could not load recovery receipt & audit history.')
    } finally {
      setReceiptLoading(false)
    }
  }

  const isAdmin = profile?.role === 'institution_admin' || profile?.role === 'super_admin'

  const load = () => {
    setLoading(true)
    setError('')
    api
      .get<RecoveryRecord[]>('/api/recovery')
      .then((rows) => setRecords(Array.isArray(rows) ? rows : []))
      .catch((err: unknown) => setError((err as Error).message || 'Could not load recovery history.'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  const updateStatus = async (id: string, status: string) => {
    try {
      await api.patch(`/api/recovery/${id}`, { status })
      showToast(`Recovery updated to ${status.replace(/_/g, ' ')}`, 'success')
      load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Update failed', 'error')
    }
  }

  const handleConfirmRecovered = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!confirmTarget || !confirmChecked) {
      showToast('Please confirm that you physically received the item.', 'error')
      return
    }
    setConfirming(true)
    try {
      await api.post(`/api/recovery/${confirmTarget.id}/confirm-recovered`, {
        confirm_physical_receipt: true,
        note: confirmNote.trim(),
      })
      showToast('Item marked as Recovered and saved to History!', 'success')
      setConfirmTarget(null)
      setConfirmChecked(false)
      setConfirmNote('')
      load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not confirm recovery', 'error')
    } finally {
      setConfirming(false)
    }
  }

  const activeRecords = records.filter((r) => r.status === 'ready_for_collection' || r.status === 'collection_scheduled')
  const completedRecords = records.filter((r) => r.status === 'successfully_recovered' || r.status === 'closed')
  const visibleRecords = tab === 'active' ? activeRecords : tab === 'history' ? completedRecords : records

  return (
    <AppLayout
      title="Recovery & Collection History"
      subtitle="View your private collection codes, confirm physical pickup once received, and track completed recoveries."
    >
      <div className="space-y-5">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Recovery view filter">
          <Button
            role="tab"
            aria-selected={tab === 'all'}
            size="sm"
            variant={tab === 'all' ? 'primary' : 'outline'}
            onClick={() => setTab('all')}
          >
            All Records{loading ? '' : ` (${records.length})`}
          </Button>
          <Button
            role="tab"
            aria-selected={tab === 'active'}
            size="sm"
            variant={tab === 'active' ? 'primary' : 'outline'}
            onClick={() => setTab('active')}
          >
            Ready / Scheduled{loading ? '' : ` (${activeRecords.length})`}
          </Button>
          <Button
            role="tab"
            aria-selected={tab === 'history'}
            size="sm"
            variant={tab === 'history' ? 'primary' : 'outline'}
            onClick={() => setTab('history')}
          >
            Completed History{loading ? '' : ` (${completedRecords.length})`}
          </Button>
        </div>

        {error && <ErrorRetryCard message={error} onRetry={load} />}

        {loading ? (
          <div className="space-y-4">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : !error && visibleRecords.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title={
              tab === 'history'
                ? 'No completed recoveries in history yet'
                : tab === 'active'
                  ? 'No active collections awaiting pickup'
                  : 'No recovery or collection records yet'
            }
            description="Once ownership verification passes or is approved by staff, your collection code, safe pickup location, and Mark as Recovered option appear here."
            action={
              <div className="flex flex-wrap gap-2 justify-center">
                <Link to="/verification">
                  <Button variant="outline" size="sm">
                    <FileText className="h-4 w-4" /> Check Claims
                  </Button>
                </Link>
                <Link to="/matches">
                  <Button size="sm">
                    <PackageCheck className="h-4 w-4" /> Explore Matches
                  </Button>
                </Link>
              </div>
            }
          />
        ) : (
          <div className="space-y-4 panel-enter">
            {visibleRecords.map((rec) => {
              const canSeePrivatePickup = rec.viewer_role === 'owner' || rec.viewer_role === 'admin' || (!rec.viewer_role && isAdmin)
              const canMarkRecovered =
                (rec.can_mark_recovered ?? (canSeePrivatePickup && (rec.status === 'ready_for_collection' || rec.status === 'collection_scheduled')))

              return (
                <Card
                  key={rec.id}
                  hover
                  className={`p-5 space-y-4 border-l-4 ${
                    rec.status === 'successfully_recovered'
                      ? 'border-l-emerald-500'
                      : canMarkRecovered
                        ? 'border-l-indigo-500'
                        : 'border-l-slate-300 dark:border-l-slate-700'
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        {canSeePrivatePickup && rec.confirmation_code ? (
                          <span className="font-mono text-xs font-bold text-brand-600 dark:text-indigo-400">
                            Collection Code: {rec.confirmation_code}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500">
                            <Lock className="h-3 w-3" /> Collection code private to verified owner &amp; staff
                          </span>
                        )}
                        <StatusBadge status={rec.status} />
                      </div>
                      <h3 className="text-base font-bold">
                        {rec.found_item?.item_name || 'Recovered Item'} ({rec.found_item?.found_code || 'N/A'})
                      </h3>

                      {canSeePrivatePickup ? (
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          Pickup Instructions / Location:{' '}
                          <strong>{rec.collection_location || rec.found_item?.custody_location || 'Institution Lost & Found Office'}</strong>
                          {' '}• Method: {rec.handover_method.replace(/_/g, ' ')}
                        </p>
                      ) : (
                        <p className="text-xs text-slate-500">
                          You reported this found item. The verified owner can collect and mark it recovered directly — no follow-up update is required from you.
                        </p>
                      )}

                      {canSeePrivatePickup && rec.collection_scheduled_at && (
                        <p className="text-xs text-indigo-600 dark:text-indigo-400">
                          Scheduled Pickup: {new Date(rec.collection_scheduled_at).toLocaleString()}
                        </p>
                      )}

                      {rec.status === 'successfully_recovered' && rec.recovered_at && (
                        <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          Recovered on {new Date(rec.recovered_at).toLocaleString()}
                          {rec.recovered_by_label ? ` • Confirmed by ${rec.recovered_by_label}` : ''}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {canMarkRecovered && (
                        <Button
                          size="sm"
                          variant="mint"
                          onClick={() => {
                            setConfirmTarget(rec)
                            setConfirmChecked(false)
                            setConfirmNote('')
                          }}
                        >
                          <ShieldCheck className="h-4 w-4" /> Mark as Recovered
                        </Button>
                      )}
                      {rec.claim_id &&
                        canSeePrivatePickup &&
                        (rec.status === 'ready_for_collection' || rec.status === 'collection_scheduled') && (
                          <Link to={`/verification?claim=${rec.claim_id}`}>
                            <Button size="sm" variant="outline">Schedule / Message</Button>
                          </Link>
                        )}
                      {(rec.status === 'successfully_recovered' || rec.status === 'closed') && (
                        <Button size="sm" variant="outline" onClick={() => openReceiptHistory(rec)}>
                          <History className="h-4 w-4" /> Receipt &amp; History
                        </Button>
                      )}
                      {isAdmin && rec.status === 'ready_for_collection' && (
                        <Button size="sm" variant="outline" onClick={() => updateStatus(rec.id, 'collection_scheduled')}>
                          Mark Scheduled
                        </Button>
                      )}
                    </div>
                  </div>
                  <ClaimProgressTracker claimStatus="approved" recoveryStatus={rec.status} />
                </Card>
              )
            })}
          </div>
        )}
      </div>

      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-recovery-title"
        >
          <Card className="w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="confirm-recovery-title" className="text-base font-bold">
                  Confirm Item Physically Received
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {confirmTarget.found_item?.item_name || 'Item'} ({confirmTarget.found_item?.found_code || ''})
                </p>
              </div>
              <button
                type="button"
                onClick={() => !confirming && setConfirmTarget(null)}
                aria-label="Close confirmation dialog"
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmRecovered} className="space-y-4 text-xs">
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Marking this item as <strong>Recovered</strong> updates your lost report, linked claim, and recovery record together and archives this case in Completed History.
              </p>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmChecked}
                  onChange={(e) => setConfirmChecked(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-brand-600"
                />
                <span className="font-medium text-slate-800 dark:text-slate-100">
                  I confirm that I have physically received my item and verified it is mine.
                </span>
              </label>

              <div>
                <label htmlFor="recovery-confirm-note" className="block font-medium mb-1">
                  Optional Handover Note
                </label>
                <input
                  id="recovery-confirm-note"
                  value={confirmNote}
                  onChange={(e) => setConfirmNote(e.target.value)}
                  placeholder="e.g., Collected from Library Front Desk in good condition"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <Button type="button" variant="outline" disabled={confirming} onClick={() => setConfirmTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" loading={confirming} disabled={!confirmChecked}>
                  Confirm &amp; Mark Recovered
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {receiptTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-history-title"
        >
          <Card className="w-full max-w-lg p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h2 id="receipt-history-title" className="text-base font-bold">
                  Recovery Receipt &amp; Audit History
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {receiptTarget.found_item?.item_name || 'Recovered Item'} ({receiptTarget.found_item?.found_code || 'N/A'})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptTarget(null)}
                aria-label="Close receipt dialog"
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {receiptLoading ? (
              <SkeletonCard />
            ) : receiptError ? (
              <ErrorRetryCard message={receiptError} onRetry={() => openReceiptHistory(receiptTarget)} />
            ) : receiptData ? (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-emerald-900 dark:text-emerald-200">Completed Recovery Receipt (Read-Only)</span>
                    <StatusBadge status={receiptData.record.status} />
                  </div>
                  <p className="text-emerald-800 dark:text-emerald-300">
                    <strong>Confirmed by:</strong> {receiptData.record.recovered_by_label || 'Verified Owner'}
                  </p>
                  {receiptData.record.recovered_at && (
                    <p className="text-emerald-800 dark:text-emerald-300">
                      <strong>Recovery Date:</strong> {new Date(receiptData.record.recovered_at).toLocaleString()}
                    </p>
                  )}
                  <p className="text-emerald-800 dark:text-emerald-300">
                    <strong>Handover Method:</strong> {receiptData.record.handover_method.replace(/_/g, ' ')}
                  </p>
                  {receiptData.record.confirmation_code && (
                    <p className="font-mono font-bold text-emerald-900 dark:text-emerald-100">
                      Receipt Code: {receiptData.record.confirmation_code}
                    </p>
                  )}
                  {receiptData.record.collection_location && (
                    <p className="text-emerald-800 dark:text-emerald-300">
                      <strong>Collection Location:</strong> {receiptData.record.collection_location}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="font-bold uppercase text-slate-500">Status-Change Audit Trail</p>
                  {receiptData.history.length === 0 ? (
                    <p className="text-slate-500">No additional status-change audit events recorded.</p>
                  ) : (
                    <ul className="space-y-2 max-h-56 overflow-y-auto">
                      {receiptData.history.map((h) => (
                        <li key={h.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold capitalize">{h.action.replace(/_/g, ' ')}</span>
                            <span className="text-[11px] text-slate-400">{new Date(h.created_at).toLocaleString()}</span>
                          </div>
                          {h.previous_status && h.new_status && (
                            <p className="text-slate-600 dark:text-slate-300">
                              {h.previous_status.replace(/_/g, ' ')} → <strong>{h.new_status.replace(/_/g, ' ')}</strong>
                            </p>
                          )}
                          {h.close_reason && <p className="text-slate-500">Reason: {h.close_reason}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}

            <div className="flex justify-end">
              <Button type="button" variant="outline" size="sm" onClick={() => setReceiptTarget(null)}>
                Close
              </Button>
            </div>
          </Card>
        </div>
      )}
    </AppLayout>
  )
}
