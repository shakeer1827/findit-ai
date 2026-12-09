import React, { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useTheme } from '../lib/theme'
import { useToast } from '../lib/toast'
import type { Institution } from '../types'
import { AppLayout } from '../components/AppLayout'
import { InstallAppButton } from '../components/InstallAppButton'
import { Button, Card, ErrorRetryCard, StatusBadge } from '../components/ui'

export function ProfilePage() {
  const { profile, refreshProfile } = useAuth()
  const { showToast } = useToast()
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [instError, setInstError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [fullName, setFullName] = useState(profile?.full_name || '')
  const [phone, setPhone] = useState(profile?.phone || '')
  const [institutionId, setInstitutionId] = useState(profile?.primary_institution_id || '')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setFullName(profile?.full_name || '')
    setPhone(profile?.phone || '')
    setInstitutionId(profile?.primary_institution_id || '')
  }, [profile])

  const loadInstitutions = () => {
    setInstError(null)
    api.get<Institution[]>('/api/institutions')
      .then((rows) => setInstitutions(Array.isArray(rows) ? rows : []))
      .catch((err: unknown) => setInstError((err as Error)?.message || 'Could not load institutions list'))
  }

  useEffect(() => {
    loadInstitutions()
  }, [])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setSaveError(null)
    try {
      await api.patch('/api/auth/me', {
        full_name: fullName,
        phone,
        primary_institution_id: institutionId || null,
      })
      await refreshProfile()
      showToast('Profile updated!', 'success')
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Could not update profile'
      setSaveError(msg)
      showToast(msg, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <AppLayout title="User Profile" subtitle="Manage your identity, institution membership, and contact privacy.">
      <div className="max-w-2xl mx-auto">
        <Card className="p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-base font-bold">{profile?.full_name}</h3>
              <p className="text-xs text-slate-500">{profile?.email}</p>
            </div>
            <StatusBadge status={profile?.role || 'student_user'} />
          </div>

          {instError && <ErrorRetryCard message={instError} onRetry={loadInstitutions} />}
          {saveError && (
            <p role="alert" className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {saveError}
            </p>
          )}
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label htmlFor="profile-name" className="block text-sm font-medium mb-1">Full Name</label>
              <input
                id="profile-name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="profile-phone" className="block text-sm font-medium mb-1">Private Phone Number (Never Exposed Publicly)</label>
              <input
                id="profile-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="profile-inst" className="block text-sm font-medium mb-1">Primary Institution</label>
              <select
                id="profile-inst"
                value={institutionId}
                onChange={(e) => setInstitutionId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                <option value="">None selected</option>
                {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </div>

            <Button type="submit" loading={saving} className="min-h-[44px]">Save Profile Changes</Button>
          </form>
        </Card>
      </div>
    </AppLayout>
  )
}

export function SettingsPage() {
  const { profile, capabilities, refreshProfile } = useAuth()
  const { theme, setTheme } = useTheme()
  const { showToast } = useToast()
  const [prefs, setPrefs] = useState({
    in_app: profile?.notification_preferences?.in_app ?? true,
    email: profile?.notification_preferences?.email ?? true,
    match_alerts: profile?.notification_preferences?.match_alerts ?? true,
  })

  const savePrefs = async () => {
    try {
      await api.patch('/api/auth/me', {
        theme_preference: theme,
        notification_preferences: prefs,
      })
      await refreshProfile()
      showToast('Preferences saved', 'success')
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not save preferences', 'error')
    }
  }

  return (
    <AppLayout title="Settings & Service Status" subtitle="Customize theme, notification delivery, and inspect AI backend capabilities.">
      <div className="max-w-3xl mx-auto space-y-6">
        <Card className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-emerald-200/80 dark:border-emerald-900/60">
          <div className="space-y-1">
            <h3 className="text-base font-bold">Download FindIt AI on This Device</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Install FindIt AI to your phone Home Screen or computer desktop so it opens full-screen as an app.
            </p>
          </div>
          <InstallAppButton variant="mint" size="sm" label="Download / Install App" />
        </Card>

        <Card className="p-6 space-y-4">
          <h3 className="text-base font-bold">Appearance Theme</h3>
          <div className="flex gap-3">
            <Button variant={theme === 'light' ? 'primary' : 'outline'} onClick={() => setTheme('light')}>
              Light Theme
            </Button>
            <Button variant={theme === 'dark' ? 'primary' : 'outline'} onClick={() => setTheme('dark')}>
              Dark Theme
            </Button>
          </div>
        </Card>

        <Card className="p-6 space-y-4">
          <h3 className="text-base font-bold">Notification Preferences</h3>
          <div className="space-y-2 text-sm">
            {[
              { key: 'in_app', label: 'In-app real-time notifications' },
              { key: 'email', label: 'Email notifications (when mail service is configured)' },
              { key: 'match_alerts', label: 'AI potential-match notifications' },
            ].map((row) => (
              <label key={row.key} className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs[row.key as keyof typeof prefs]}
                  onChange={(e) => setPrefs({ ...prefs, [row.key]: e.target.checked })}
                />
                <span>{row.label}</span>
              </label>
            ))}
          </div>
          <Button onClick={savePrefs}>Save Settings</Button>
        </Card>

        {capabilities && (
          <Card className="p-6 space-y-3">
            <h3 className="text-base font-bold">Live Backend AI &amp; Integration Status</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex justify-between">
                <span>Supabase Auth &amp; DB</span>
                <StatusBadge status={capabilities.supabase_configured ? 'active' : 'degraded'} />
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex justify-between">
                <span>Gemini LLM API</span>
                <StatusBadge status={capabilities.gemini_configured ? 'active' : 'degraded'} />
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2">
                <div>
                  <span>OpenCLIP Visual Embeddings</span>
                  {!capabilities.image_ai.openclip_available && (
                    <p className="text-[11px] text-slate-500">
                      {capabilities.image_ai.gemini_vision_available
                        ? 'Unavailable locally — Gemini Vision + OpenCV colour-histogram fallback active'
                        : 'Unavailable locally — OpenCV colour-histogram fallback active'}
                    </p>
                  )}
                </div>
                <StatusBadge status={capabilities.image_ai.openclip_available ? 'active' : 'degraded'} />
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2">
                <div>
                  <span>Active Image Fallback ({capabilities.image_ai.embedding_model || 'OpenCV'})</span>
                  <p className="text-[11px] text-slate-500">
                    Used when photos are uploaded; skipped truthfully when reports have no photo.
                  </p>
                </div>
                <StatusBadge status={capabilities.image_ai.gemini_vision_available || capabilities.image_ai.opencv_available ? 'active' : 'degraded'} />
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex justify-between">
                <span>Email Delivery</span>
                <StatusBadge status={capabilities.email_configured ? 'active' : 'degraded'} />
              </div>
            </div>
          </Card>
        )}
      </div>
    </AppLayout>
  )
}
