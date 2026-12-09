import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  FileText,
  Mic,
  MonitorSmartphone,
  PackageCheck,
  QrCode,
  RotateCcw,
  Search,
} from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import type { Institution } from '../types'
import { AppLayout } from '../components/AppLayout'
import { BrandLogo } from '../components/BrandLogo'
import { Button, Card, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'

export function SmartKioskConfigPage() {
  const { profile } = useAuth()
  const { showToast } = useToast()
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [kiosks, setKiosks] = useState<Array<{ id: string; kiosk_name: string; building_location: string; status: string }>>([])
  const [requests, setRequests] = useState<Array<{ id: string; resource_name: string; status: string; module_type: string }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [instId, setInstId] = useState(profile?.primary_institution_id || '')
  const [resourceName, setResourceName] = useState('')
  const [locationDesc, setLocationDesc] = useState('')

  const isAdmin = profile?.role === 'institution_admin' || profile?.role === 'super_admin'

  const load = () => {
    setLoading(true)
    setError('')
    Promise.all([
      api.get<typeof kiosks>('/api/kiosk/list'),
      api.get<typeof requests>('/api/access-requests'),
    ])
      .then(([kRows, rRows]) => {
        setKiosks(Array.isArray(kRows) ? kRows : [])
        setRequests(Array.isArray(rRows) ? rRows.filter((r) => r.module_type === 'kiosk') : [])
      })
      .catch((err: unknown) => setError((err as Error).message || 'Could not load kiosk status.'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
    api.get<Institution[]>('/api/institutions').then((insts) => {
      setInstitutions(insts)
      if (!instId && insts.length > 0) setInstId(profile?.primary_institution_id || insts[0].id)
    }).catch(() => {})
  }, [profile?.primary_institution_id])

  const submitKioskRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await api.post('/api/access-requests', {
        institution_id: instId,
        module_type: 'kiosk',
        resource_name: resourceName,
        location_description: locationDesc,
        justification: 'Campus lobby touchscreen terminal for instant lost & found reporting.',
        privacy_compliance_confirmed: true,
      })
      showToast('Kiosk deployment request submitted to college management', 'success')
      setResourceName('')
      setLocationDesc('')
      load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Request failed', 'error')
    }
  }

  return (
    <AppLayout
      title="Smart Kiosk Management"
      subtitle="Deploy authorized campus touchscreen terminals and launch fullscreen kiosk mode."
    >
      <div className="space-y-6">
        <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold">Fullscreen Touchscreen Kiosk Interface</h3>
            <p className="text-xs text-slate-500">
              High-contrast touch UI with 60-second inactivity reset and zero prior user data retention.
            </p>
          </div>
          <Link to="/kiosk-mode">
            <Button size="lg">
              <MonitorSmartphone className="h-4 w-4" /> Launch Kiosk Mode
            </Button>
          </Link>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-4">
            <h3 className="text-base font-bold">Request Kiosk Terminal Authorization</h3>
            <form onSubmit={submitKioskRequest} className="space-y-3">
              <div>
                <label htmlFor="kiosk-inst" className="block text-xs font-medium mb-1">Institution *</label>
                <select
                  id="kiosk-inst"
                  value={instId}
                  onChange={(e) => setInstId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                >
                  {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="kiosk-name" className="block text-xs font-medium mb-1">Kiosk Terminal Name *</label>
                <input
                  id="kiosk-name"
                  required
                  value={resourceName}
                  onChange={(e) => setResourceName(e.target.value)}
                  placeholder="Kiosk Terminal Name (e.g., Main Gate Kiosk 01)"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label htmlFor="kiosk-loc" className="block text-xs font-medium mb-1">Building / Entrance Location *</label>
                <input
                  id="kiosk-loc"
                  required
                  value={locationDesc}
                  onChange={(e) => setLocationDesc(e.target.value)}
                  placeholder="Building / Entrance Location"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm min-h-[42px]"
                />
              </div>
              <Button type="submit" className="min-h-[42px]">Submit Kiosk Authorization Request</Button>
            </form>
          </Card>

          <Card className="p-6 space-y-3">
            <h3 className="text-base font-bold">Registered Terminals &amp; Requests</h3>
            {loading ? (
              <SkeletonCard />
            ) : error ? (
              <ErrorRetryCard message={error} onRetry={load} />
            ) : requests.length === 0 && kiosks.length === 0 ? (
              <p className="text-xs text-slate-500">No kiosk requests or registered terminals yet.</p>
            ) : null}
            {requests.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs">
                <span className="font-semibold">{r.resource_name}</span>
                <div className="flex items-center gap-2">
                  <StatusBadge status={r.status} />
                  {isAdmin && r.status === 'pending' && (
                    <Button
                      size="sm"
                      onClick={() =>
                        api
                          .post(`/api/access-requests/${r.id}/review`, { status: 'approved', review_notes: 'Approved' })
                          .then(() => {
                            showToast('Kiosk request approved', 'success')
                            load()
                          })
                          .catch((err: unknown) => showToast((err as Error).message || 'Approval failed', 'error'))
                      }
                    >
                      Approve
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {kiosks.map((k) => (
              <div key={k.id} className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 text-xs">
                <div>
                  <p className="font-bold">{k.kiosk_name}</p>
                  <p className="text-slate-500">{k.building_location}</p>
                </div>
                <StatusBadge status={k.status} />
              </div>
            ))}
          </Card>
        </div>
      </div>
    </AppLayout>
  )
}

export function KioskModePage() {
  const [statusCode, setStatusCode] = useState('')
  const [statusResult, setStatusResult] = useState<{ type: string; item_name: string; status: string; location_name: string } | null>(null)
  const [statusErr, setStatusErr] = useState('')
  const [secondsLeft, setSecondsLeft] = useState(60)

  useEffect(() => {
    const resetTimer = () => setSecondsLeft(60)
    window.addEventListener('pointerdown', resetTimer)
    window.addEventListener('keydown', resetTimer)
    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setStatusCode('')
          setStatusResult(null)
          setStatusErr('')
          return 60
        }
        return prev - 1
      })
    }, 1000)
    return () => {
      clearInterval(id)
      window.removeEventListener('pointerdown', resetTimer)
      window.removeEventListener('keydown', resetTimer)
    }
  }, [])

  const checkStatus = async (e: React.FormEvent) => {
    e.preventDefault()
    setStatusErr('')
    setStatusResult(null)
    try {
      const res = await api.get<typeof statusResult>(`/api/kiosk/status/${statusCode.trim()}`)
      setStatusResult(res)
    } catch (err: unknown) {
      setStatusErr((err as Error).message || 'Report code not found.')
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white p-6 sm:p-10 flex flex-col justify-between">
      <header className="flex items-center justify-between gap-4">
        <BrandLogo />
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-slate-800 px-3 py-1 text-xs text-slate-300 inline-flex items-center gap-1.5">
            <RotateCcw className="h-3.5 w-3.5" /> Auto-reset in {secondsLeft}s
          </span>
          <Link to="/dashboard" className="text-xs text-slate-400 hover:text-white underline">
            Exit Kiosk
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl w-full py-8 space-y-8">
        <div className="text-center space-y-2">
          <h1 className="text-3xl sm:text-5xl font-extrabold">Campus Lost &amp; Found Kiosk</h1>
          <p className="text-slate-300 text-base sm:text-lg">
            Tap an option below. No personal data is retained after your session resets.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <Link
            to="/report-lost"
            className="flex flex-col items-center justify-center gap-3 rounded-3xl bg-brand-600 hover:bg-brand-500 p-8 sm:p-12 text-center shadow-lg transition-colors"
          >
            <FileText className="h-12 w-12" />
            <span className="text-2xl sm:text-3xl font-extrabold">I LOST SOMETHING</span>
            <span className="text-sm text-indigo-100">Report a lost item or upload a photo</span>
          </Link>

          <Link
            to="/report-found"
            className="flex flex-col items-center justify-center gap-3 rounded-3xl bg-emerald-600 hover:bg-emerald-500 p-8 sm:p-12 text-center shadow-lg transition-colors"
          >
            <PackageCheck className="h-12 w-12" />
            <span className="text-2xl sm:text-3xl font-extrabold">I FOUND SOMETHING</span>
            <span className="text-sm text-emerald-100">Log a found item for safe handover</span>
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Link to="/search" className="flex flex-col items-center gap-2 rounded-2xl bg-slate-900 border border-slate-800 p-5 hover:border-slate-600">
            <Search className="h-7 w-7 text-indigo-400" />
            <span className="text-sm font-bold text-center">Search Items</span>
          </Link>
          <Link to="/qr-scan" className="flex flex-col items-center gap-2 rounded-2xl bg-slate-900 border border-slate-800 p-5 hover:border-slate-600">
            <QrCode className="h-7 w-7 text-indigo-400" />
            <span className="text-sm font-bold text-center">Scan QR Code</span>
          </Link>
          <Link to="/voice-report" className="flex flex-col items-center gap-2 rounded-2xl bg-slate-900 border border-slate-800 p-5 hover:border-slate-600">
            <Mic className="h-7 w-7 text-indigo-400" />
            <span className="text-sm font-bold text-center">Voice Report</span>
          </Link>
          <Link to="/image-matching" className="flex flex-col items-center gap-2 rounded-2xl bg-slate-900 border border-slate-800 p-5 hover:border-slate-600">
            <MonitorSmartphone className="h-7 w-7 text-indigo-400" />
            <span className="text-sm font-bold text-center">Submit Photo</span>
          </Link>
        </div>

        {/* Public Non-Sensitive Recovery Status Check */}
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3">
          <label htmlFor="kiosk-status-code" className="block text-sm font-bold">
            Check Recovery Status by Report Code
          </label>
          <form onSubmit={checkStatus} className="flex flex-col sm:flex-row gap-3">
            <input
              id="kiosk-status-code"
              value={statusCode}
              onChange={(e) => setStatusCode(e.target.value)}
              placeholder="Enter code (e.g., LST-A1B2C3 or FND-D4E5F6)"
              className="flex-1 rounded-xl bg-slate-950 border border-slate-700 px-4 py-3 text-base text-white"
            />
            <Button type="submit" size="lg">Check Status</Button>
          </form>
          {statusErr && <p role="alert" className="text-xs text-rose-400">{statusErr}</p>}
          {statusResult && (
            <div role="status" className="rounded-xl bg-slate-800 p-4 flex items-center justify-between gap-2">
              <div>
                <p className="font-bold">{statusResult.item_name}</p>
                <p className="text-xs text-slate-300">{statusResult.location_name}</p>
              </div>
              <StatusBadge status={statusResult.status} />
            </div>
          )}
        </div>
      </main>

      <footer className="text-center text-xs text-slate-500">
        FindIt AI Kiosk Terminal • Privacy-Protected Session
      </footer>
    </div>
  )
}
