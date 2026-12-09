import React, { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bot, Search, Send, ShieldCheck, XCircle } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import { AppLayout } from '../components/AppLayout'
import { ClaimProgressTracker } from '../components/ClaimProgressTracker'
import { CustodyLocationCard } from '../components/CustodyLocationCard'
import { SafeHandoffAndMessages } from '../components/SafeHandoffAndMessages'
import { Button, Card, EmptyState, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'
import type { CustodyDetails } from '../types'

interface VerificationQuestion {
  id: string
  question_order: number
  question_text: string
  claimant_answer: string
  match_confidence?: number | null
}

interface OwnershipClaim {
  id: string
  found_item_id: string
  status: string
  effective_status?: string
  viewer_role?: 'claimant' | 'finder' | 'admin'
  verification_score: number
  ai_recommendation: string
  admin_notes: string
  confirmation_code?: string | null
  custody_details?: CustodyDetails | null
  recovery?: {
    id: string
    status: string
    confirmation_code: string
    collection_location?: string
    collection_scheduled_at?: string | null
  } | null
  found_item?: { found_code: string; item_name: string; category: string; location_name: string }
  questions: VerificationQuestion[]
}

export function VerificationChatbotPage() {
  const { profile } = useAuth()
  const { showToast } = useToast()
  const [searchParams] = useSearchParams()
  const preselectedId = searchParams.get('claim')

  const [claims, setClaims] = useState<OwnershipClaim[]>([])
  const [claimTab, setClaimTab] = useState<'active' | 'history'>('active')
  const [selectedId, setSelectedId] = useState<string>(preselectedId || '')
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [adminNote, setAdminNote] = useState('')
  const [collectionLocation, setCollectionLocation] = useState('')
  const [pickupBanner, setPickupBanner] = useState<{
    confirmation_code: string
    custody_location: string
    custody_details?: CustodyDetails | null
    message: string
  } | null>(null)

  const isAdmin = profile?.role === 'institution_admin' || profile?.role === 'super_admin'

  const isHistoricalClaim = (c: OwnershipClaim) => {
    const st = (c.effective_status || c.recovery?.status || c.status || '').toLowerCase()
    return ['rejected', 'cancelled', 'closed', 'successfully_recovered'].includes(st)
  }

  const loadClaims = async () => {
    setLoading(true)
    setError(null)
    try {
      const rows = await api.get<OwnershipClaim[]>('/api/verification/claims')
      const safeRows = Array.isArray(rows) ? rows : []
      setClaims(safeRows)
      if (preselectedId) {
        const target = safeRows.find((r) => r.id === preselectedId)
        if (target) {
          setClaimTab(isHistoricalClaim(target) ? 'history' : 'active')
          setSelectedId(target.id)
          return
        }
      }
      const activeList = safeRows.filter((r) => !isHistoricalClaim(r))
      const historyList = safeRows.filter((r) => isHistoricalClaim(r))
      setSelectedId((prev) => {
        if (prev && safeRows.some((r) => r.id === prev)) return prev
        if (activeList.length > 0) return activeList[0].id
        return historyList[0]?.id || ''
      })
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Could not load ownership claims'
      setError(msg)
      showToast(msg, 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadClaims()
  }, [])

  const activeClaims = claims.filter((c) => !isHistoricalClaim(c))
  const historyClaims = claims.filter((c) => isHistoricalClaim(c))
  const tabClaims = claimTab === 'active' ? activeClaims : historyClaims
  const activeClaim = tabClaims.find((c) => c.id === selectedId) || tabClaims[0]

  const hasSensitiveInput = (value: string) => {
    if (/\b(?:\d[ -]?){12,19}\b/.test(value)) return true
    if (/\b(?:pin|passcode|password|cvv)\s*[:=#-]?\s*\d{3,10}\b/i.test(value)) return true
    return false
  }

  const handleSubmitAnswers = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeClaim) return
    const prepared = activeClaim.questions.map((q) => ({
      question_id: q.id,
      answer: (answers[q.id] ?? q.claimant_answer ?? '').trim(),
    }))
    if (prepared.some((item) => hasSensitiveInput(item.answer))) {
      showToast('Do not enter device PINs, passwords, or full card/ID numbers. Describe safe visual traits instead.', 'error')
      return
    }
    setSubmitting(true)
    try {
      const payload = {
        claim_id: activeClaim.id,
        answers: prepared,
      }
      const res = await api.post<{
        status: string
        collection_status?: string
        confirmation_code?: string
        custody_location?: string
        custody_details?: CustodyDetails | null
        message?: string
      }>('/api/verification/submit', payload)
      if (res.collection_status === 'ready_for_collection' && res.custody_location) {
        setPickupBanner({
          confirmation_code: res.confirmation_code || '',
          custody_location: res.custody_location,
          custody_details: res.custody_details,
          message: res.message || 'Ready for collection!',
        })
        showToast('Verification Passed! Exact holder & location unlocked.', 'success')
      } else {
        showToast(res.message || 'Verification answers submitted.', 'info')
      }
      loadClaims()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not submit verification', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleAdminDecision = async (decision: 'approved' | 'rejected') => {
    if (!activeClaim) return
    try {
      await api.post(`/api/verification/claims/${activeClaim.id}/review`, {
        decision,
        admin_notes: adminNote,
        collection_location: collectionLocation,
      })
      showToast(`Claim ${decision}`, 'success')
      loadClaims()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Review failed', 'error')
    }
  }

  const handleCancelClaim = async () => {
    if (!activeClaim || activeClaim.status !== 'awaiting_verification') return
    setCancelling(true)
    try {
      await api.post(`/api/verification/claims/${activeClaim.id}/cancel`, {})
      showToast('Verification session cancelled', 'info')
      setPickupBanner(null)
      await loadClaims()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not cancel verification session', 'error')
    } finally {
      setCancelling(false)
    }
  }

  return (
    <AppLayout
      title="AI Ownership Verification Assistant"
      subtitle="Safe non-sensitive verification screening. Secret details are never revealed; admins confirm final release."
    >
      {loading ? (
        <div className="space-y-4">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : error ? (
        <ErrorRetryCard message={error} onRetry={loadClaims} />
      ) : claims.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No active ownership claims"
          description="Select a potential match or found item in Smart Search to confirm and begin ownership verification."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link to="/matches"><Button size="sm">View Potential Matches</Button></Link>
              <Link to="/search"><Button size="sm" variant="outline"><Search className="h-4 w-4" /> Browse Found Items</Button></Link>
            </div>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Verification queue filter">
            <Button
              role="tab"
              aria-selected={claimTab === 'active'}
              size="sm"
              variant={claimTab === 'active' ? 'primary' : 'outline'}
              onClick={() => {
                setClaimTab('active')
                if (activeClaims[0]) setSelectedId(activeClaims[0].id)
              }}
            >
              Active Verification ({activeClaims.length})
            </Button>
            <Button
              role="tab"
              aria-selected={claimTab === 'history'}
              size="sm"
              variant={claimTab === 'history' ? 'primary' : 'outline'}
              onClick={() => {
                setClaimTab('history')
                if (historyClaims[0]) setSelectedId(historyClaims[0].id)
              }}
            >
              History — Rejected, Cancelled &amp; Recovered ({historyClaims.length})
            </Button>
          </div>

          {tabClaims.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title={claimTab === 'active' ? 'No active claims awaiting verification' : 'No rejected, cancelled, or recovered claim history'}
              description={
                claimTab === 'active'
                  ? 'All current claims are resolved or waiting in History. Search found items or matches to start a new verification session.'
                  : 'Completed, rejected, and cancelled verification sessions will appear here for reference.'
              }
              action={
                claimTab === 'active' && historyClaims.length > 0 ? (
                  <Button size="sm" variant="outline" onClick={() => { setClaimTab('history'); setSelectedId(historyClaims[0].id) }}>
                    View Claim History ({historyClaims.length})
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 panel-enter">
              <div className="lg:col-span-4 space-y-3">
                {tabClaims.map((c) => (
              <button
                key={c.id}
                onClick={() => setSelectedId(c.id)}
                className={`w-full text-left rounded-2xl border p-4 transition-all duration-150 ${
                  activeClaim?.id === c.id
                    ? 'border-brand-600 border-l-4 border-l-brand-600 bg-brand-50/70 dark:bg-indigo-950/30 shadow-xs'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-slate-500">{c.found_item?.found_code}</span>
                  <StatusBadge status={c.effective_status || c.status} />
                </div>
                <p className="mt-1 text-sm font-bold">{c.found_item?.item_name || 'Claimed Item'}</p>
                <p className="text-xs text-slate-500">{c.found_item?.location_name}</p>
              </button>
            ))}
          </div>

          {activeClaim && (
            <div key={activeClaim.id} className="lg:col-span-8 space-y-5 panel-enter">
              <Card className="p-6 space-y-5">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white">
                      <Bot className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold">Verification Assistant</h3>
                      <p className="text-xs text-slate-500">
                        Never enter passwords, PINs, or full government/card numbers.
                      </p>
                    </div>
                  </div>
                  <StatusBadge status={activeClaim.effective_status || activeClaim.status} />
                </div>

                <ClaimProgressTracker
                  claimStatus={activeClaim.status}
                  recoveryStatus={activeClaim.recovery?.status}
                />

                {activeClaim.viewer_role === 'finder' && (
                  <div className="rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 p-3.5 text-xs text-indigo-900 dark:text-indigo-200">
                    You reported this found item. The verified claimant can arrange a safe public pickup and message you below without revealing private phone numbers or emails.
                  </div>
                )}

                {activeClaim.questions.length > 0 && (
                  <form onSubmit={handleSubmitAnswers} className="space-y-4">
                    {activeClaim.questions.map((q) => (
                      <div key={q.id} className="space-y-2">
                        <div className="rounded-2xl rounded-tl-xs bg-slate-100 dark:bg-slate-800 px-4 py-3 text-sm">
                          <span className="text-xs font-bold text-brand-600 dark:text-indigo-400 block mb-0.5">
                            Question {q.question_order}
                          </span>
                          {q.question_text}
                        </div>
                        <label htmlFor={`q-${q.id}`} className="sr-only">
                          Answer for Question {q.question_order}
                        </label>
                        <input
                          id={`q-${q.id}`}
                          required
                          disabled={activeClaim.status !== 'awaiting_verification'}
                          value={answers[q.id] ?? q.claimant_answer ?? ''}
                          onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                          placeholder="Type your answer..."
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm disabled:opacity-70"
                        />
                      </div>
                    ))}

                    {activeClaim.status === 'awaiting_verification' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button type="submit" loading={submitting} disabled={cancelling}>
                          <Send className="h-4 w-4" /> Submit Verification Answers
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          loading={cancelling}
                          disabled={submitting}
                          onClick={handleCancelClaim}
                        >
                          <XCircle className="h-4 w-4" /> Cancel Unsubmitted Session
                        </Button>
                      </div>
                    )}
                  </form>
                )}

                {(pickupBanner || (activeClaim.status === 'approved' && activeClaim.viewer_role !== 'finder' && !isHistoricalClaim(activeClaim))) && (
                  <div className="space-y-3">
                    {(pickupBanner?.custody_details || activeClaim.custody_details) ? (
                      <CustodyLocationCard
                        custody={(pickupBanner?.custody_details || activeClaim.custody_details)!}
                        confirmationCode={pickupBanner?.confirmation_code || activeClaim.confirmation_code}
                        isPhone={(activeClaim.found_item?.category || '').toLowerCase().includes('phone')}
                      />
                    ) : (
                      <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-4 text-sm text-emerald-900 dark:text-emerald-200 space-y-1.5">
                        <p className="font-bold">Ready for Collection — Verify in Person</p>
                        <p>{pickupBanner?.message || 'Your ownership verification passed!'}</p>
                        {pickupBanner?.custody_location && (
                          <p><strong>Location:</strong> {pickupBanner.custody_location}</p>
                        )}
                      </div>
                    )}
                    <div className="flex justify-end">
                      <Link to="/recovery">
                        <Button size="sm" variant="mint">Open Recovery &amp; Mark Recovered</Button>
                      </Link>
                    </div>
                  </div>
                )}

                {isAdmin && activeClaim.status === 'awaiting_administrator_review' && (
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 text-xs space-y-1">
                      <p className="font-bold">Administrator Verification Assessment</p>
                      <p>AI Similarity Score: {Math.round((activeClaim.verification_score || 0) * 100)}% • Recommendation: {activeClaim.ai_recommendation}</p>
                      <p>{activeClaim.admin_notes}</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="admin-collection-loc" className="block text-xs font-medium mb-1">
                          Collection Desk Location
                        </label>
                        <input
                          id="admin-collection-loc"
                          value={collectionLocation}
                          onChange={(e) => setCollectionLocation(e.target.value)}
                          placeholder="Collection desk location"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="admin-review-note" className="block text-xs font-medium mb-1">
                          Administrator Review Note
                        </label>
                        <input
                          id="admin-review-note"
                          value={adminNote}
                          onChange={(e) => setAdminNote(e.target.value)}
                          placeholder="Administrator review note"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => handleAdminDecision('approved')}>Approve &amp; Schedule Handover</Button>
                      <Button variant="danger" onClick={() => handleAdminDecision('rejected')}>Reject Claim</Button>
                    </div>
                  </div>
                )}

                <SafeHandoffAndMessages
                  claimId={activeClaim.id}
                  claimStatus={activeClaim.status}
                  effectiveStatus={activeClaim.effective_status || activeClaim.recovery?.status || activeClaim.status}
                  defaultMeetupPoint={
                    activeClaim.recovery?.collection_location ||
                    activeClaim.custody_details?.custody_location ||
                    pickupBanner?.custody_location ||
                    ''
                  }
                  scheduledAt={activeClaim.recovery?.collection_scheduled_at}
                  onScheduled={loadClaims}
                />
              </Card>
            </div>
          )}
            </div>
          )}
        </div>
      )}
    </AppLayout>
  )
}
