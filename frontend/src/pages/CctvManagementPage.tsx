import React, { useEffect, useState } from 'react'
import { Camera, ShieldAlert, Sparkles } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import type { Institution } from '../types'
import { AppLayout } from '../components/AppLayout'
import { ImageDropzone } from '../components/ImageDropzone'
import { Button, Card, ConfigWarningBanner, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'

interface AccessReq {
  id: string
  institution_id: string
  module_type: string
  resource_name: string
  location_description: string
  status: string
}

interface CameraRow {
  id: string
  camera_name: string
  location_name: string
  mode: string
  is_authorized: boolean
}

interface DetectionEvent {
  id: string
  detected_category: string
  confidence: number
  is_demo_sample: boolean
  review_status: string
  detected_at: string
}

export function CctvManagementPage() {
  const { profile } = useAuth()
  const { showToast } = useToast()
  const isAdmin = profile?.role === 'institution_admin' || profile?.role === 'super_admin'

  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [requests, setRequests] = useState<AccessReq[]>([])
  const [cameras, setCameras] = useState<CameraRow[]>([])
  const [detections, setDetections] = useState<DetectionEvent[]>([])
  const [frameFile, setFrameFile] = useState<File | null>(null)
  const [selectedCamId, setSelectedCamId] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [reqForm, setReqForm] = useState({
    institution_id: profile?.primary_institution_id || '',
    resource_name: '',
    location_description: '',
    justification: '',
    privacy_compliance_confirmed: false,
  })

  const [camForm, setCamForm] = useState({
    access_request_id: '',
    camera_name: '',
    location_name: '',
    mode: 'demo_sample' as 'demo_sample' | 'authorized_live',
  })

  const loadAll = async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const reqRows = await api.get<AccessReq[]>('/api/access-requests')
      setRequests(Array.isArray(reqRows) ? reqRows.filter((r) => r.module_type === 'cctv') : [])
      if (isAdmin) {
        const [cams, dets] = await Promise.all([
          api.get<CameraRow[]>('/api/cctv/cameras'),
          api.get<DetectionEvent[]>('/api/cctv/detections'),
        ])
        setCameras(Array.isArray(cams) ? cams : [])
        if (Array.isArray(cams) && cams.length > 0 && !selectedCamId) setSelectedCamId(cams[0].id)
        setDetections(Array.isArray(dets) ? dets : [])
      }
    } catch (err: unknown) {
      setLoadError((err as Error)?.message || 'Could not load CCTV governance data')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
    api.get<Institution[]>('/api/institutions').then((insts) => {
      setInstitutions(insts)
      if (!reqForm.institution_id && insts.length > 0) {
        setReqForm((f) => ({ ...f, institution_id: profile?.primary_institution_id || insts[0].id }))
      }
    }).catch(() => {})
  }, [profile?.primary_institution_id, isAdmin])

  const submitAccessRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await api.post('/api/access-requests', { ...reqForm, module_type: 'cctv' })
      showToast('Management access request submitted for college/institution approval', 'success')
      setReqForm({ ...reqForm, resource_name: '', location_description: '', justification: '' })
      loadAll()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Request failed', 'error')
    }
  }

  const reviewRequest = async (id: string, status: 'approved' | 'rejected') => {
    try {
      await api.post(`/api/access-requests/${id}/review`, { status, review_notes: `Reviewed by ${profile?.role}` })
      showToast(`Request ${status}`, 'success')
      loadAll()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Review failed', 'error')
    }
  }

  const registerCamera = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await api.post('/api/cctv/cameras', {
        ...camForm,
        institution_id: reqForm.institution_id || profile?.primary_institution_id,
      })
      showToast('Authorized CCTV module registered!', 'success')
      loadAll()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Camera registration failed', 'error')
    }
  }

  const analyzeSampleFrame = async () => {
    if (!selectedCamId || !frameFile) {
      showToast('Select a registered camera and a permitted sample frame first.', 'error')
      return
    }
    try {
      const fd = new FormData()
      fd.append('is_demo_sample', 'true')
      fd.append('file', frameFile)
      const res = await api.upload<{ detections: unknown[] }>(`/api/cctv/cameras/${selectedCamId}/analyze-frame`, fd)
      showToast(`Frame analyzed: ${res.detections.length} unattended item candidate(s) found.`, 'info')
      loadAll()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Frame analysis failed', 'error')
    }
  }

  const convertEvent = async (id: string) => {
    try {
      await api.post(`/api/cctv/detections/${id}/convert`)
      showToast('Converted detection into a Found Item report!', 'success')
      loadAll()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Conversion failed', 'error')
    }
  }

  const approvedCctvReqs = requests.filter((r) => r.status === 'approved')

  return (
    <AppLayout
      title="CCTV Unattended Item Detection & Governance"
      subtitle="Requires formal College/Institution Management approval. Facial recognition is permanently disabled."
    >
      <div className="space-y-6">
        <ConfigWarningBanner
          title="Institutional Authorization & Privacy Policy"
          message="No live CCTV streams are accessed without an APPROVED Management Access Request. When physical RTSP streams are offline, administrators may run clearly labeled Demo Sample Frame analysis only."
        />

        {/* Step 1: Request College Management Access */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 p-6 space-y-4">
            <h3 className="text-base font-bold flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-brand-600" />
              Request College Management CCTV Access
            </h3>
            <form onSubmit={submitAccessRequest} className="space-y-3">
              <div>
                <label htmlFor="cctv-req-inst" className="block text-xs font-medium mb-1">Institution *</label>
                <select
                  id="cctv-req-inst"
                  required
                  value={reqForm.institution_id}
                  onChange={(e) => setReqForm({ ...reqForm, institution_id: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                >
                  {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="cctv-req-name" className="block text-xs font-medium mb-1">Camera / Zone Name *</label>
                <input
                  id="cctv-req-name"
                  required
                  value={reqForm.resource_name}
                  onChange={(e) => setReqForm({ ...reqForm, resource_name: e.target.value })}
                  placeholder="Camera / Zone Name (e.g., Library Lobby Cam 01)"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="cctv-req-loc" className="block text-xs font-medium mb-1">Physical Placement &amp; Notice Status *</label>
                <input
                  id="cctv-req-loc"
                  required
                  value={reqForm.location_description}
                  onChange={(e) => setReqForm({ ...reqForm, location_description: e.target.value })}
                  placeholder="Physical placement & public notice status"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="cctv-req-just" className="block text-xs font-medium mb-1">Justification *</label>
                <textarea
                  id="cctv-req-just"
                  required
                  rows={2}
                  value={reqForm.justification}
                  onChange={(e) => setReqForm({ ...reqForm, justification: e.target.value })}
                  placeholder="Why is unattended-belonging detection needed here?"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm"
                />
              </div>
              <label htmlFor="cctv-req-privacy" className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  id="cctv-req-privacy"
                  type="checkbox"
                  checked={reqForm.privacy_compliance_confirmed}
                  onChange={(e) => setReqForm({ ...reqForm, privacy_compliance_confirmed: e.target.checked })}
                />
                I confirm this feed will be used strictly for unattended object recovery with zero facial recognition.
              </label>
              <Button type="submit" className="w-full">Submit Access Request to Management</Button>
            </form>
          </Card>

          <Card className="lg:col-span-7 p-6 space-y-3">
            <h3 className="text-base font-bold">Management Authorization Queue</h3>
            {loading ? (
              <SkeletonCard />
            ) : loadError ? (
              <ErrorRetryCard message={loadError} onRetry={loadAll} />
            ) : requests.length === 0 ? (
              <p className="text-xs text-slate-500">No CCTV authorization requests submitted yet.</p>
            ) : (
              <div className="space-y-2.5">
                {requests.map((r) => (
                  <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold">{r.resource_name}</p>
                      <p className="text-xs text-slate-500">{r.location_description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={r.status} />
                      {isAdmin && r.status === 'pending' && (
                        <>
                          <Button size="sm" onClick={() => reviewRequest(r.id, 'approved')}>Approve</Button>
                          <Button size="sm" variant="danger" onClick={() => reviewRequest(r.id, 'rejected')}>Reject</Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Admin Camera Registration & Sample Frame Analyzer */}
        {isAdmin && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-5 p-6 space-y-4">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Camera className="h-5 w-5 text-brand-600" /> Register Authorized Camera
              </h3>
              <form onSubmit={registerCamera} className="space-y-3">
                <div>
                  <label htmlFor="cctv-cam-req" className="block text-xs font-medium mb-1">Approved Access Request *</label>
                  <select
                    id="cctv-cam-req"
                    required
                    value={camForm.access_request_id}
                    onChange={(e) => setCamForm({ ...camForm, access_request_id: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                  >
                    <option value="">Select Approved Access Request...</option>
                    {approvedCctvReqs.map((r) => <option key={r.id} value={r.id}>{r.resource_name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="cctv-cam-name" className="block text-xs font-medium mb-1">Camera Label *</label>
                  <input
                    id="cctv-cam-name"
                    required
                    value={camForm.camera_name}
                    onChange={(e) => setCamForm({ ...camForm, camera_name: e.target.value })}
                    placeholder="Camera Label"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="cctv-cam-loc" className="block text-xs font-medium mb-1">Location *</label>
                  <input
                    id="cctv-cam-loc"
                    required
                    value={camForm.location_name}
                    onChange={(e) => setCamForm({ ...camForm, location_name: e.target.value })}
                    placeholder="Location"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm"
                  />
                </div>
                <Button type="submit" disabled={!approvedCctvReqs.length} className="w-full">
                  Activate Camera Integration
                </Button>
              </form>
            </Card>

            <Card className="lg:col-span-7 p-6 space-y-4">
              <h3 className="text-base font-bold">Analyze Permitted Sample Frame (Demo Mode)</h3>
              <div>
                <label htmlFor="cctv-analyze-cam" className="block text-xs font-medium mb-1">Registered Camera</label>
                <select
                  id="cctv-analyze-cam"
                  value={selectedCamId}
                  onChange={(e) => setSelectedCamId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                >
                  <option value="">Select Registered Camera...</option>
                  {cameras.map((c) => <option key={c.id} value={c.id}>{c.camera_name} ({c.mode})</option>)}
                </select>
              </div>
              <ImageDropzone file={frameFile} onSelect={setFrameFile} label="Upload Sample Still Frame" />
              <Button onClick={analyzeSampleFrame} disabled={!selectedCamId || !frameFile}>
                <Sparkles className="h-4 w-4" /> Run Unattended Object Detection
              </Button>

              {detections.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-bold">Detection History</p>
                  {detections.slice(0, 5).map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs">
                      <div>
                        <span className="font-semibold capitalize">{d.detected_category}</span> ({Math.round(d.confidence * 100)}%)
                        {d.is_demo_sample && <span className="ml-2 text-amber-600 font-bold">[DEMO SAMPLE]</span>}
                      </div>
                      {d.review_status === 'pending' ? (
                        <Button size="sm" variant="outline" onClick={() => convertEvent(d.id)}>
                          Convert to Found Report
                        </Button>
                      ) : (
                        <StatusBadge status={d.review_status} />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}
      </div>
    </AppLayout>
  )
}
