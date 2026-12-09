import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Edit3, History, PlusCircle, RefreshCw, X, XCircle } from 'lucide-react'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import type { FoundItem, LostItem } from '../types'
import { AppLayout } from '../components/AppLayout'
import { PublicFieldNotice } from '../components/PublicFieldNotice'
import { Button, Card, EmptyState, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'

interface AuditEntry {
  id: string
  action: string
  metadata?: {
    previous_status?: string
    new_status?: string
    close_reason?: string
    changed_fields?: string[]
  }
  created_at: string
}

export function MyReportsPage() {
  const { showToast } = useToast()
  const [tab, setTab] = useState<'lost' | 'found'>('lost')
  const [lost, setLost] = useState<LostItem[]>([])
  const [found, setFound] = useState<FoundItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [editingItem, setEditingItem] = useState<(LostItem | FoundItem) | null>(null)
  const [editForm, setEditForm] = useState({ item_name: '', brand: '', colour: '', location_name: '', description: '' })
  const [savingEdit, setSavingEdit] = useState(false)

  const [closingId, setClosingId] = useState<string | null>(null)
  const [closeReason, setCloseReason] = useState('')
  const [savingClose, setSavingClose] = useState(false)
  const [recoverTarget, setRecoverTarget] = useState<{ type: 'lost' | 'found'; id: string; itemName: string } | null>(null)
  const [savingRecover, setSavingRecover] = useState(false)

  const [historyItem, setHistoryItem] = useState<{ code: string; entries: AuditEntry[] } | null>(null)
  const [loadingHistory, setLoadingHistory] = useState(false)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const [l, f] = await Promise.all([
        api.get<LostItem[]>('/api/lost-items?mine_only=true'),
        api.get<FoundItem[]>('/api/found-items?mine_only=true'),
      ])
      setLost(Array.isArray(l) ? l : [])
      setFound(Array.isArray(f) ? f : [])
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Could not load reports'
      setError(msg)
      showToast(msg, 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const openEdit = (item: LostItem | FoundItem) => {
    setEditingItem(item)
    setEditForm({
      item_name: item.item_name || '',
      brand: item.brand || '',
      colour: item.colour || '',
      location_name: item.location_name || '',
      description: item.description || '',
    })
  }

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingItem) return
    setSavingEdit(true)
    try {
      await api.patch(`/api/${tab}-items/${editingItem.id}`, editForm)
      showToast('Report details updated and logged', 'success')
      setEditingItem(null)
      await load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Update failed', 'error')
    } finally {
      setSavingEdit(false)
    }
  }

  const confirmMarkRecovered = async () => {
    if (!recoverTarget) return
    setSavingRecover(true)
    try {
      const reason =
        recoverTarget.type === 'lost'
          ? 'Owner confirmed physical pickup'
          : 'Finder confirmed item handover to owner'
      await api.patch(`/api/${recoverTarget.type}-items/${recoverTarget.id}`, {
        status: 'successfully_recovered',
        close_reason: reason,
      })
      showToast(
        recoverTarget.type === 'lost' ? 'Item marked as recovered' : 'Item marked as handed over',
        'success',
      )
      setRecoverTarget(null)
      await load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Status update failed', 'error')
    } finally {
      setSavingRecover(false)
    }
  }

  const confirmCloseReport = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!closingId) return
    setSavingClose(true)
    try {
      await api.patch(`/api/${tab}-items/${closingId}`, {
        status: 'closed',
        close_reason: closeReason.trim() || 'Closed by reporter',
      })
      showToast('Report closed with audit reason', 'success')
      setClosingId(null)
      setCloseReason('')
      await load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Close failed', 'error')
    } finally {
      setSavingClose(false)
    }
  }

  const viewHistory = async (type: 'lost' | 'found', id: string, code: string) => {
    setLoadingHistory(true)
    setHistoryItem({ code, entries: [] })
    try {
      const rows = await api.get<AuditEntry[]>(`/api/items/${type}/${id}/history`)
      setHistoryItem({ code, entries: Array.isArray(rows) ? rows : [] })
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not load audit trail', 'error')
      setHistoryItem(null)
    } finally {
      setLoadingHistory(false)
    }
  }

  const rerunMatching = async (type: 'lost' | 'found', id: string) => {
    try {
      const res = await api.post<{ matches: unknown[] }>('/api/matching/run', { item_type: type, item_id: id })
      showToast(`AI pipeline finished: ${res.matches?.length || 0} candidate match(es) scored`, 'info')
    } catch (err: unknown) {
      showToast((err as Error).message || 'Matching failed', 'error')
    }
  }

  const items = tab === 'lost' ? lost : found

  return (
    <AppLayout title="My Reports" subtitle="Edit submitted items, mark items recovered or handed over, close with reason, and inspect status audit trails.">
      <div className="space-y-5">
        <div className="flex gap-2" role="tablist" aria-label="Report type tabs">
          <Button
            role="tab"
            aria-selected={tab === 'lost'}
            variant={tab === 'lost' ? 'primary' : 'outline'}
            onClick={() => setTab('lost')}
          >
            Lost Reports{loading ? ' (Loading)' : ` (${lost.length})`}
          </Button>
          <Button
            role="tab"
            aria-selected={tab === 'found'}
            variant={tab === 'found' ? 'primary' : 'outline'}
            onClick={() => setTab('found')}
          >
            Found Reports{loading ? ' (Loading)' : ` (${found.length})`}
          </Button>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : error ? (
          <ErrorRetryCard message={error} onRetry={load} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={XCircle}
            title={`No ${tab} reports yet`}
            description={`Submit a ${tab} item report to start AI matching across your institution network.`}
            action={
              <Link to={tab === 'lost' ? '/report-lost' : '/report-found'}>
                <Button size="sm">
                  <PlusCircle className="h-4 w-4" />
                  {tab === 'lost' ? 'Report a Lost Item' : 'Report a Found Item'}
                </Button>
              </Link>
            }
          />
        ) : (
          <div key={tab} className="grid grid-cols-1 md:grid-cols-2 gap-4 panel-enter">
            {items.map((item) => {
              const code = 'report_code' in item ? item.report_code : item.found_code
              const dt = 'lost_date' in item ? item.lost_date : item.found_date
              const isOpen = item.status !== 'closed' && item.status !== 'successfully_recovered'
              return (
                <Card key={item.id} hover className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-mono text-slate-500">{code}</span>
                      <h3 className="text-base font-bold">{item.item_name}</h3>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{item.description}</p>
                  <p className="text-xs text-slate-500">
                    {item.category} • {item.colour || 'Unspecified colour'} • {item.location_name} • {dt}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {isOpen && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => rerunMatching(tab, item.id)}>
                          <RefreshCw className="h-3.5 w-3.5" /> Re-run Match
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => openEdit(item)}>
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setRecoverTarget({ type: tab, id: item.id, itemName: item.item_name })}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {tab === 'lost' ? 'Mark Recovered' : 'Mark Handed Over'}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setClosingId(item.id)}>
                          Close
                        </Button>
                      </>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => viewHistory(tab, item.id, code)}>
                      <History className="h-3.5 w-3.5" /> History
                    </Button>
                  </div>
                </Card>
              )
            })}
          </div>
        )}
      </div>

      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" role="dialog" aria-modal="true" aria-labelledby="edit-report-title">
          <Card className="w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="edit-report-title" className="text-base font-bold">Edit Report Details</h2>
              <button type="button" onClick={() => setEditingItem(null)} aria-label="Close edit dialog" className="p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={saveEdit} className="space-y-3">
              <div>
                <label htmlFor="edit-name" className="block text-xs font-medium mb-1">Item Name *</label>
                <input id="edit-name" required value={editForm.item_name} onChange={(e) => setEditForm({ ...editForm, item_name: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-brand" className="block text-xs font-medium mb-1">Brand</label>
                  <input id="edit-brand" value={editForm.brand} onChange={(e) => setEditForm({ ...editForm, brand: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label htmlFor="edit-colour" className="block text-xs font-medium mb-1">Colour</label>
                  <input id="edit-colour" value={editForm.colour} onChange={(e) => setEditForm({ ...editForm, colour: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm" />
                </div>
              </div>
              <div>
                <label htmlFor="edit-location" className="block text-xs font-medium mb-1">Location *</label>
                <input id="edit-location" required value={editForm.location_name} onChange={(e) => setEditForm({ ...editForm, location_name: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm" />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="edit-desc" className="block text-xs font-medium">Description *</label>
                <PublicFieldNotice />
                <textarea id="edit-desc" required rows={3} value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setEditingItem(null)}>Cancel</Button>
                <Button type="submit" loading={savingEdit}>Save Changes</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {recoverTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" role="dialog" aria-modal="true" aria-labelledby="recover-report-title">
          <Card className="w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="recover-report-title" className="text-base font-bold">
                {recoverTarget.type === 'lost' ? 'Confirm Physical Recovery' : 'Confirm Item Handover'}
              </h2>
              <button
                type="button"
                onClick={() => !savingRecover && setRecoverTarget(null)}
                aria-label="Close confirmation dialog"
                className="p-1 text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {recoverTarget.type === 'lost'
                ? `Please confirm you have physically received "${recoverTarget.itemName}". Once confirmed, this report is archived and no further claims can be opened.`
                : `Please confirm "${recoverTarget.itemName}" has been handed over to its verified owner or institution desk.`}
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setRecoverTarget(null)} disabled={savingRecover}>
                Cancel
              </Button>
              <Button type="button" loading={savingRecover} onClick={confirmMarkRecovered}>
                <CheckCircle2 className="h-4 w-4" /> Confirm &amp; Archive
              </Button>
            </div>
          </Card>
        </div>
      )}

      {closingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" role="dialog" aria-modal="true" aria-labelledby="close-report-title">
          <Card className="w-full max-w-md p-6 space-y-4">
            <h2 id="close-report-title" className="text-base font-bold">Close Report with Reason</h2>
            <form onSubmit={confirmCloseReport} className="space-y-3">
              <div>
                <label htmlFor="close-reason" className="block text-xs font-medium mb-1">Reason for Closing *</label>
                <input
                  id="close-reason"
                  required
                  value={closeReason}
                  onChange={(e) => setCloseReason(e.target.value)}
                  placeholder="e.g., Item located at home / Duplicate entry / Turned in"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setClosingId(null)}>Cancel</Button>
                <Button type="submit" variant="danger" loading={savingClose}>Confirm Close</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {historyItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" role="dialog" aria-modal="true" aria-labelledby="history-title">
          <Card className="w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="history-title" className="text-base font-bold">Status Audit Trail — {historyItem.code}</h2>
              <button type="button" onClick={() => setHistoryItem(null)} aria-label="Close audit history" className="p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            {loadingHistory ? (
              <SkeletonCard />
            ) : historyItem.entries.length === 0 ? (
              <p className="text-xs text-slate-500">No audit history entries recorded for this report yet.</p>
            ) : (
              <ul className="space-y-2 max-h-72 overflow-y-auto text-xs">
                {historyItem.entries.map((entry) => (
                  <li key={entry.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold capitalize">{entry.action.replace(/_/g, ' ')}</span>
                      <span className="text-[11px] text-slate-400">{new Date(entry.created_at).toLocaleString()}</span>
                    </div>
                    {entry.metadata?.previous_status && entry.metadata?.new_status && (
                      <p className="text-slate-600 dark:text-slate-300">
                        Status: {entry.metadata.previous_status} → <strong>{entry.metadata.new_status}</strong>
                      </p>
                    )}
                    {entry.metadata?.close_reason && (
                      <p className="text-slate-500">Reason: {entry.metadata.close_reason}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </AppLayout>
  )
}
