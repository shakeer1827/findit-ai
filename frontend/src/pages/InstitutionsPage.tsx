import React, { useEffect, useState } from 'react'
import { Building2, CheckCircle2, Globe, Lock } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import type { Institution } from '../types'
import { AppLayout } from '../components/AppLayout'
import { Button, Card, EmptyState, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'

export function InstitutionsPage() {
  const { profile } = useAuth()
  const { showToast } = useToast()
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [transfers, setTransfers] = useState<Array<{ id: string; status: string; notes: string; created_at: string }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    name: '',
    code: '',
    institution_type: 'college',
    city: '',
    state: '',
    contact_office_name: 'Lost & Found Helpdesk',
  })

  const isSuperAdmin = profile?.role === 'super_admin'
  const canRegisterInstitution = profile?.role === 'institution_admin' || profile?.role === 'super_admin'

  const load = () => {
    setLoading(true)
    setError('')
    const instPath = canRegisterInstitution ? '/api/institutions?include_unverified=true' : '/api/institutions'
    Promise.all([
      api.get<Institution[]>(instPath),
      api.get<typeof transfers>('/api/institutions/transfers').catch(() => [] as typeof transfers),
    ])
      .then(([insts, trans]) => {
        setInstitutions(Array.isArray(insts) ? insts : [])
        setTransfers(Array.isArray(trans) ? trans : [])
      })
      .catch((err: unknown) => setError((err as Error).message || 'Failed to load institutions.'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [canRegisterInstitution])

  const registerInstitution = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await api.post('/api/institutions', form)
      showToast('Institution registered! Pending Super Admin verification.', 'success')
      setForm({ name: '', code: '', institution_type: 'college', city: '', state: '', contact_office_name: 'Lost & Found Helpdesk' })
      load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not register institution', 'error')
    } finally {
      setSaving(false)
    }
  }

  const verifyInst = async (id: string) => {
    try {
      await api.post(`/api/institutions/${id}/verify?verified=true`)
      showToast('Institution verified on the network', 'success')
      load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Verification failed', 'error')
    }
  }

  return (
    <AppLayout
      title="Multi-Institution Network"
      subtitle="Verified colleges, universities, hospitals, malls, and transit hubs participating in cross-campus recovery."
    >
      <div className="space-y-6">
        {error && <ErrorRetryCard message={error} onRetry={load} />}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 p-6 space-y-4">
            {canRegisterInstitution ? (
              <>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Globe className="h-5 w-5 text-brand-600" /> Register Participating Institution
                </h3>
                <form onSubmit={registerInstitution} className="space-y-3">
                  <div>
                    <label htmlFor="inst-name" className="block text-xs font-medium mb-1">Institution Name *</label>
                    <input
                      id="inst-name"
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="Institution Name"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="inst-code" className="block text-xs font-medium mb-1">Unique Code *</label>
                      <input
                        id="inst-code"
                        required
                        value={form.code}
                        onChange={(e) => setForm({ ...form, code: e.target.value })}
                        placeholder="e.g., RVCE-BLR"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="inst-type" className="block text-xs font-medium mb-1">Type</label>
                      <select
                        id="inst-type"
                        value={form.institution_type}
                        onChange={(e) => setForm({ ...form, institution_type: e.target.value })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      >
                        <option value="college">College</option>
                        <option value="university">University</option>
                        <option value="school">School</option>
                        <option value="mall">Shopping Mall</option>
                        <option value="airport">Airport</option>
                        <option value="railway">Railway Station</option>
                        <option value="hospital">Hospital</option>
                        <option value="event">Event / Exhibition</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="inst-city" className="block text-xs font-medium mb-1">City</label>
                      <input
                        id="inst-city"
                        value={form.city}
                        onChange={(e) => setForm({ ...form, city: e.target.value })}
                        placeholder="City"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="inst-state" className="block text-xs font-medium mb-1">State</label>
                      <input
                        id="inst-state"
                        value={form.state}
                        onChange={(e) => setForm({ ...form, state: e.target.value })}
                        placeholder="State"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <Button type="submit" loading={saving} className="w-full">Submit Institution Registration</Button>
                </form>
              </>
            ) : (
              <div className="space-y-3 py-2">
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                  <Lock className="h-5 w-5 text-brand-600" />
                  <h3 className="text-base font-bold">Institution Onboarding Governance</h3>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Only authorized <strong>Institution Administrators</strong> and <strong>Platform Super Administrators</strong> can register or modify participating institutions.
                </p>
                <p className="text-xs text-slate-500">
                  Your current role ({(profile?.role || 'student_user').replace(/_/g, ' ')}) can browse all verified network hubs and request cross-institution recovery through your campus desk.
                </p>
              </div>
            )}
          </Card>

          <div className="lg:col-span-7 space-y-4">
            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <SkeletonCard />
                <SkeletonCard />
              </div>
            ) : institutions.length === 0 ? (
              <EmptyState
                icon={Building2}
                title="No verified institutions available"
                description="Participating institutions will appear here once verified by platform administrators."
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {institutions.map((inst) => (
                  <Card key={inst.id} hover className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-slate-500">{inst.code}</span>
                      {inst.is_verified ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Verified
                        </span>
                      ) : (
                        <StatusBadge status="pending" />
                      )}
                    </div>
                    <h4 className="text-sm font-bold flex items-center gap-1.5">
                      <Building2 className="h-4 w-4 text-brand-600 shrink-0" /> {inst.name}
                    </h4>
                    <p className="text-xs text-slate-500 capitalize">
                      {inst.institution_type} • {inst.city || 'Network Hub'}
                    </p>
                    {isSuperAdmin && !inst.is_verified && (
                      <Button size="sm" variant="mint" onClick={() => verifyInst(inst.id)}>Verify Institution</Button>
                    )}
                  </Card>
                ))}
              </div>
            )}

            <Card className="p-5 space-y-2">
              <h3 className="text-sm font-bold">Cross-Institution Transfer Requests ({transfers.length})</h3>
              {transfers.length === 0 ? (
                <p className="text-xs text-slate-500">No cross-institution item transfers active.</p>
              ) : (
                transfers.map((t) => (
                  <div key={t.id} className="flex items-center justify-between text-xs border-b border-slate-100 dark:border-slate-800 py-2">
                    <span>{t.notes || 'Cross-campus recovery transfer'}</span>
                    <StatusBadge status={t.status} />
                  </div>
                ))
              )}
            </Card>
          </div>
        </div>
      </div>
    </AppLayout>
  )
}
