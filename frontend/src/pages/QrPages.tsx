import React, { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import jsQR from 'jsqr'
import { Camera, CameraOff, Download, Printer, QrCode, ScanLine, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import type { Institution } from '../types'
import { AppLayout } from '../components/AppLayout'
import { Button, Card, EmptyState, ErrorRetryCard, SkeletonCard } from '../components/ui'

interface QrItem {
  id: string
  secure_token: string
  item_name: string
  category: string
  brand: string
  colour: string
  scan_count: number
  scan_url: string
  qr_image_base64: string
}

export function QrRegistrationPage() {
  const { profile } = useAuth()
  const { showToast } = useToast()
  const [items, setItems] = useState<QrItem[]>([])
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    item_name: '',
    category: 'Bags',
    brand: '',
    colour: '',
    description: '',
    recovery_instructions: 'Please hand over to the nearest institution Lost & Found desk.',
    institution_id: profile?.primary_institution_id || '',
  })

  const load = () => {
    setLoading(true)
    setLoadError('')
    api
      .get<QrItem[]>('/api/qr/my')
      .then((rows) => setItems(Array.isArray(rows) ? rows : []))
      .catch((err: unknown) => setLoadError((err as Error).message || 'Could not load your QR tags.'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
    api.get<Institution[]>('/api/institutions').then((insts) => {
      setInstitutions(insts)
      if (!form.institution_id && insts.length > 0) {
        setForm((f) => ({ ...f, institution_id: profile?.primary_institution_id || insts[0].id }))
      }
    }).catch(() => {})
  }, [profile?.primary_institution_id])

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError('')
    setSaving(true)
    try {
      await api.post('/api/qr/register', form)
      showToast('Cryptographic QR tag generated!', 'success')
      setForm({ ...form, item_name: '', brand: '', colour: '', description: '' })
      load()
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Could not generate QR tag'
      setFormError(msg)
      showToast(msg, 'error')
    } finally {
      setSaving(false)
    }
  }

  const downloadQr = (item: QrItem) => {
    const link = document.createElement('a')
    link.href = `data:image/png;base64,${item.qr_image_base64}`
    link.download = `findit-qr-${item.item_name.replace(/\s+/g, '-').toLowerCase()}.png`
    link.click()
  }

  return (
    <AppLayout
      title="QR Code Belonging Tags"
      subtitle="Attach unpredictable QR tags to belongings. Finders can alert you without ever seeing your personal contact details."
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-5 p-6">
          <h3 className="text-base font-bold mb-4">Register New QR Tag</h3>
          <form onSubmit={handleRegister} className="space-y-3.5">
            {formError && (
              <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
                {formError}
              </div>
            )}
            <div>
              <label htmlFor="qr-item-name" className="block text-xs font-medium mb-1">Item Name *</label>
              <input
                id="qr-item-name"
                required
                value={form.item_name}
                onChange={(e) => setForm({ ...form, item_name: e.target.value })}
                placeholder="Item Name (e.g., Dell Laptop / Backpack)"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[42px]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="qr-category" className="block text-xs font-medium mb-1">Category *</label>
                <input
                  id="qr-category"
                  required
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  placeholder="Category"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label htmlFor="qr-colour" className="block text-xs font-medium mb-1">Colour</label>
                <input
                  id="qr-colour"
                  value={form.colour}
                  onChange={(e) => setForm({ ...form, colour: e.target.value })}
                  placeholder="Colour"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
            </div>
            <div>
              <label htmlFor="qr-inst" className="block text-xs font-medium mb-1">Institution *</label>
              <select
                id="qr-inst"
                required
                value={form.institution_id}
                onChange={(e) => setForm({ ...form, institution_id: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
              >
                {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="qr-instructions" className="block text-xs font-medium mb-1">Safe Recovery Instructions</label>
              <textarea
                id="qr-instructions"
                rows={2}
                value={form.recovery_instructions}
                onChange={(e) => setForm({ ...form, recovery_instructions: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
              />
            </div>
            <Button type="submit" loading={saving} className="w-full min-h-[44px]">
              <QrCode className="h-4 w-4" /> Generate Secure QR Code
            </Button>
          </form>
        </Card>

        <div className="lg:col-span-7 space-y-4">
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : loadError ? (
            <ErrorRetryCard message={loadError} onRetry={load} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={QrCode}
              title="No QR tags created yet"
              description="Generate a tag for your backpack, laptop, wallet, or water bottle and print it as a sticker."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {items.map((item) => (
                <Card key={item.id} className="p-4 flex flex-col items-center text-center space-y-3">
                  <img
                    src={`data:image/png;base64,${item.qr_image_base64}`}
                    alt={`QR code for ${item.item_name}`}
                    className="h-40 w-40 rounded-xl border border-slate-200 p-1 bg-white"
                  />
                  <div>
                    <p className="text-sm font-bold">{item.item_name}</p>
                    <p className="text-xs text-slate-500">
                      {item.category} • Scans: {item.scan_count}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400 mt-0.5 truncate max-w-[200px]">
                      {item.secure_token}
                    </p>
                  </div>
                  <div className="flex gap-2 w-full">
                    <Button size="sm" variant="outline" className="flex-1" onClick={() => downloadQr(item)}>
                      <Download className="h-3.5 w-3.5" /> PNG
                    </Button>
                    <Button size="sm" variant="outline" className="flex-1" onClick={() => window.print()}>
                      <Printer className="h-3.5 w-3.5" /> Print
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  )
}

export function QrScannerPage() {
  const { token: paramToken } = useParams()
  const { showToast } = useToast()
  const [tokenInput, setTokenInput] = useState(paramToken || '')
  const [lookup, setLookup] = useState<{
    message: string
    item_name: string
    category: string
    brand: string
    colour: string
    recovery_instructions: string
    institution?: { name: string; contact_office_name: string }
  } | null>(null)
  const [foundLocation, setFoundLocation] = useState('')
  const [finderNote, setFinderNote] = useState('')
  const [submittedMsg, setSubmittedMsg] = useState('')
  const [loading, setLoading] = useState(false)
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number | null>(null)

  const stopCamera = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setCameraActive(false)
  }

  const handleLookup = async (tok: string) => {
    const clean = tok.trim().split('/').pop() || ''
    if (!clean) return
    setLoading(true)
    setSubmittedMsg('')
    try {
      const data = await api.get<typeof lookup>(`/api/qr/public/${clean}`)
      setLookup(data)
      setTokenInput(clean)
    } catch (err: unknown) {
      setLookup(null)
      showToast((err as Error).message || 'QR token not recognized', 'error')
    } finally {
      setLoading(false)
    }
  }

  const startCamera = async () => {
    setCameraError('')
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera access is not supported in this browser. Paste the QR token or URL below instead.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      })
      streamRef.current = stream
      setCameraActive(true)
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          videoRef.current.play().catch(() => {})
        }
        const tick = () => {
          const video = videoRef.current
          const canvas = canvasRef.current
          if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth
            canvas.height = video.videoHeight
            const ctx = canvas.getContext('2d')
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
              const code = jsQR(imgData.data, imgData.width, imgData.height)
              if (code && code.data) {
                stopCamera()
                showToast('QR code detected!', 'success')
                handleLookup(code.data)
                return
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick)
        }
        rafRef.current = requestAnimationFrame(tick)
      }, 150)
    } catch {
      setCameraError('Camera permission denied or unavailable. You can paste the QR token or scan URL manually below.')
      stopCamera()
    }
  }

  useEffect(() => {
    if (paramToken) handleLookup(paramToken)
    return () => stopCamera()
  }, [paramToken])

  const handleReportFound = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = tokenInput.trim().split('/').pop() || ''
    setLoading(true)
    try {
      const res = await api.post<{ message: string }>(`/api/qr/public/${clean}/report-found`, {
        found_location: foundLocation,
        finder_note: finderNote,
      })
      setSubmittedMsg(res.message)
      showToast('Registered owner notified securely!', 'success')
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not report found QR item', 'error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AppLayout
      title="QR Recovery Scanner"
      subtitle="Scan or enter a FindIt AI QR token to notify the owner while keeping their identity private."
    >
      <div className="max-w-2xl mx-auto space-y-6">
        <Card className="p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold">Scan QR Sticker with Camera</h2>
              <p className="text-xs text-slate-500">Camera access is only active while scanning with your permission.</p>
            </div>
            {cameraActive ? (
              <Button type="button" variant="danger" size="sm" onClick={stopCamera}>
                <CameraOff className="h-4 w-4" /> Stop Camera
              </Button>
            ) : (
              <Button type="button" variant="outline" size="sm" onClick={startCamera}>
                <Camera className="h-4 w-4" /> Start Camera Scanner
              </Button>
            )}
          </div>

          {cameraError && (
            <div role="alert" className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
              {cameraError}
            </div>
          )}

          {cameraActive && (
            <div className="relative rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 bg-black">
              <video ref={videoRef} playsInline muted className="w-full max-h-72 object-cover" />
              <canvas ref={canvasRef} className="hidden" />
              <p className="text-[11px] text-center text-white bg-slate-900/80 py-1.5">
                Point your camera at a FindIt AI QR sticker...
              </p>
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <label htmlFor="qr-token-input" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Or paste QR token / recovery URL manually
            </label>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                id="qr-token-input"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Paste QR token (e.g., FIA-xxxx) or scan URL..."
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm"
              />
              <Button onClick={() => handleLookup(tokenInput)} loading={loading}>
                <ScanLine className="h-4 w-4" /> Verify QR Tag
              </Button>
            </div>
          </div>
        </Card>

        {lookup && (
          <Card className="p-6 space-y-4 border-brand-300 dark:border-indigo-800">
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-6 w-6 text-brand-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">{lookup.message}</p>
                <p className="text-xs text-slate-500 mt-1">
                  Item: <strong>{lookup.item_name}</strong> ({lookup.category} {lookup.colour ? `• ${lookup.colour}` : ''})
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Instructions: {lookup.recovery_instructions}
                </p>
                {lookup.institution && (
                  <p className="text-xs text-slate-500 mt-0.5">
                    Institution Desk: {lookup.institution.name} — {lookup.institution.contact_office_name}
                  </p>
                )}
              </div>
            </div>

            {submittedMsg ? (
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-4 text-sm text-emerald-800 dark:text-emerald-200">
                {submittedMsg}
              </div>
            ) : (
              <form onSubmit={handleReportFound} className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label htmlFor="qr-found-loc" className="block text-xs font-medium mb-1">Found Location *</label>
                  <input
                    id="qr-found-loc"
                    required
                    value={foundLocation}
                    onChange={(e) => setFoundLocation(e.target.value)}
                    placeholder="Where did you find this item? (e.g., Library Desk)"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label htmlFor="qr-finder-note" className="block text-xs font-medium mb-1">Optional Handoff Note (no phone or email)</label>
                  <textarea
                    id="qr-finder-note"
                    rows={2}
                    value={finderNote}
                    onChange={(e) => setFinderNote(e.target.value)}
                    placeholder="Optional note for the owner (where you left it for collection)"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm"
                  />
                </div>
                <Button type="submit" loading={loading} className="min-h-[42px]">
                  Report as Found &amp; Notify Owner Securely
                </Button>
              </form>
            )}
          </Card>
        )}
      </div>
    </AppLayout>
  )
}
