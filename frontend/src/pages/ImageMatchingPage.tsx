import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, Eye, ShieldCheck, Sparkles } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import type { FoundItem } from '../types'
import { AppLayout } from '../components/AppLayout'
import { ClaimConfirmationModal } from '../components/ClaimConfirmationModal'
import { FoundItemDetailsModal, type PublicFoundItemView } from '../components/FoundItemDetailsModal'
import { ImageDropzone } from '../components/ImageDropzone'
import { Button, Card, ConfigWarningBanner, EmptyState, ErrorRetryCard, StatusBadge } from '../components/ui'

type ImageMatchedItem = PublicFoundItemView & Partial<FoundItem>

interface ImageCompareResponse {
  capabilities: { openclip_available: boolean; opencv_available: boolean; gemini_vision_available?: boolean; embedding_model?: string | null; status: string }
  query_embedding_model: string
  query_dominant_colors: { color: string; ratio: number }[]
  query_detected_labels?: string[]
  note: string
  matches: Array<{
    item_id: string
    visual_score: number
    method: string
    image_url: string
    item: ImageMatchedItem
  }>
}

export function ImageMatchingPage() {
  const { capabilities } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [file, setFile] = useState<File | null>(null)
  const [targetPool, setTargetPool] = useState<'found' | 'lost'>('found')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ImageCompareResponse | null>(null)
  const [selectedDetails, setSelectedDetails] = useState<PublicFoundItemView | null>(null)
  const [pendingClaimItem, setPendingClaimItem] = useState<PublicFoundItemView | null>(null)
  const [creatingClaim, setCreatingClaim] = useState(false)

  const handleCompare = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!file) {
      showToast('Please select or capture an image first.', 'error')
      return
    }
    setLoading(true)
    setError(null)
    try {
      const fd = new FormData()
      fd.append('target_pool', targetPool)
      fd.append('file', file)
      const data = await api.upload<ImageCompareResponse>('/api/matching/image-compare', fd)
      setResult(data)
      showToast('Visual analysis complete', 'success')
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Image comparison failed'
      setError(msg)
      showToast(msg, 'error')
    } finally {
      setLoading(false)
    }
  }

  const confirmStartClaim = async () => {
    if (!pendingClaimItem) return
    setCreatingClaim(true)
    try {
      const res = await api.post<{ claim: { id: string } }>('/api/verification/claims', {
        found_item_id: pendingClaimItem.id,
      })
      showToast('Ownership verification session started', 'success')
      setPendingClaimItem(null)
      navigate(`/verification?claim=${res.claim.id}`)
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not start claim', 'error')
    } finally {
      setCreatingClaim(false)
    }
  }

  return (
    <AppLayout
      title="AI Image Intelligence & Visual Matching"
      subtitle="Upload a photograph to compare visual embeddings and inspect public item details across reports."
    >
      <div className="max-w-4xl mx-auto space-y-6">
        {capabilities && !capabilities.image_ai.openclip_available && !capabilities.image_ai.gemini_vision_available && (
          <ConfigWarningBanner
            title="Deep Vision Model Not Configured"
            message="Visual analysis currently uses OpenCV colour-histogram descriptors only. Configure GEMINI_API_KEY or install open-clip-torch for object & feature matching."
          />
        )}

        {capabilities && (capabilities.image_ai.openclip_available || capabilities.image_ai.gemini_vision_available) && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-3 text-xs text-emerald-900 dark:text-emerald-200">
            <div>
              <p>
                <strong>Active Visual AI Engine:</strong> {capabilities.image_ai.embedding_model}
              </p>
              {!capabilities.image_ai.openclip_available && (
                <p className="text-[11px] opacity-85">
                  OpenCLIP embeddings are not installed locally; comparisons use Gemini Vision + OpenCV colour-histogram descriptors as a fallback estimate.
                </p>
              )}
            </div>
            <StatusBadge status="active" />
          </div>
        )}

        <Card className="p-6">
          <form onSubmit={handleCompare} className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-sm font-medium">Search Against:</label>
              <Button
                type="button"
                size="sm"
                variant={targetPool === 'found' ? 'primary' : 'outline'}
                onClick={() => setTargetPool('found')}
              >
                Found Items Pool
              </Button>
              <Button
                type="button"
                size="sm"
                variant={targetPool === 'lost' ? 'primary' : 'outline'}
                onClick={() => setTargetPool('lost')}
              >
                Lost Items Pool
              </Button>
            </div>

            <ImageDropzone file={file} onSelect={setFile} label="Photograph to Analyze" />

            <Button type="submit" loading={loading} size="lg">
              <Sparkles className="h-4 w-4" /> Analyze &amp; Compare Images
            </Button>
          </form>
        </Card>

        {error && <ErrorRetryCard message={error} onRetry={() => handleCompare()} />}

        {result && (
          <div className="space-y-4">
            <Card className="p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold">Analysis Summary</p>
                <StatusBadge status={result.capabilities.status} />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">{result.note}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                {result.query_dominant_colors.map((c) => (
                  <span key={c.color} className="rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1 text-xs capitalize">
                    {c.color} ({Math.round(c.ratio * 100)}%)
                  </span>
                ))}
                {(result.query_detected_labels || []).map((lbl) => (
                  <span key={lbl} className="rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 px-3 py-1 text-xs capitalize">
                    {lbl}
                  </span>
                ))}
              </div>
            </Card>

            {result.matches.length === 0 ? (
              <EmptyState
                icon={Camera}
                title="No visually similar reports found"
                description="Try combining photo upload inside a full Lost/Found report so Text and Location agents assist."
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {result.matches.map((m) => (
                  <Card key={m.item_id} className="overflow-hidden flex flex-col justify-between">
                    <div>
                      {m.image_url && <img src={m.image_url} alt={m.item.item_name} className="h-44 w-full object-cover" />}
                      <div className="p-4 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-brand-600 dark:text-indigo-400">
                            {Math.round(m.visual_score * 100)}% Visual Similarity Estimate
                          </span>
                          <StatusBadge status={m.item.status} />
                        </div>
                        <h4 className="text-sm font-semibold">{m.item.item_name}</h4>
                        <p className="text-slate-500">
                          {m.item.category} {m.item.colour ? `• ${m.item.colour}` : ''} {m.item.brand ? `• ${m.item.brand}` : ''}
                        </p>
                        <p className="text-slate-500">
                          {m.item.location_name}{m.item.found_date ? ` • ${m.item.found_date}` : ''}
                        </p>
                        {m.item.description && (
                          <p className="text-slate-700 dark:text-slate-300 line-clamp-2">{m.item.description}</p>
                        )}
                        {targetPool === 'found' && (
                          <p className="text-[11px] rounded-lg bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5 text-slate-600 dark:text-slate-300">
                            <strong>Held:</strong> {m.item.held_where_label || 'Institution Lost & Found Office'}
                          </p>
                        )}
                      </div>
                    </div>

                    {targetPool === 'found' && (
                      <div className="px-4 pb-4 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="flex-1"
                          onClick={() =>
                            setSelectedDetails({
                              ...m.item,
                              images: m.image_url ? [{ id: m.item_id, storage_path: '', url: m.image_url }] : m.item.images,
                            })
                          }
                        >
                          <Eye className="h-3.5 w-3.5" /> Details
                        </Button>
                        {m.item.status !== 'successfully_recovered' && m.item.status !== 'closed' && (
                          <Button size="sm" variant="outline" className="flex-1" onClick={() => setPendingClaimItem(m.item)}>
                            <ShieldCheck className="h-3.5 w-3.5" /> Claim
                          </Button>
                        )}
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            )}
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
