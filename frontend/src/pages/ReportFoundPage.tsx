import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import type { AgentStepLog, FoundItem, Institution, ItemCategory } from '../types'
import { AppLayout } from '../components/AppLayout'
import { AIAgentActivityPanel } from '../components/AIAgentActivityPanel'
import { DuplicateWarningBanner, type DuplicateWarning } from '../components/DuplicateWarningBanner'
import { ImageDropzone } from '../components/ImageDropzone'
import { LocationPickerMap } from '../components/LocationPickerMap'
import { PublicFieldNotice } from '../components/PublicFieldNotice'
import { Button, Card } from '../components/ui'

export function ReportFoundPage() {
  const { profile } = useAuth()
  const { showToast } = useToast()
  const [categories, setCategories] = useState<ItemCategory[]>([])
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [agentSteps, setAgentSteps] = useState<AgentStepLog[]>([])
  const [agentWarnings, setAgentWarnings] = useState<string[]>([])
  const [duplicateWarnings, setDuplicateWarnings] = useState<DuplicateWarning[]>([])
  const [createdReport, setCreatedReport] = useState<FoundItem | null>(null)

  const [form, setForm] = useState({
    item_name: '',
    category: 'Bags',
    brand: '',
    colour: '',
    description: '',
    distinguishing_marks: '',
    found_date: new Date().toISOString().slice(0, 10),
    found_time_approx: '',
    location_name: '',
    building_or_zone: '',
    latitude: null as number | null,
    longitude: null as number | null,
    institution_id: profile?.primary_institution_id || '',
    handover_preference: 'institution_office' as FoundItem['handover_preference'],
    custody_holder_type: 'institution_office' as 'with_finder' | 'police_station' | 'institution_office',
    custody_holder_name: '',
    custody_location: '',
    custody_contact: '',
    additional_info: '',
    cross_institution_searchable: true,
  })

  useEffect(() => {
    api.get<ItemCategory[]>('/api/categories').then((cats) => {
      if (Array.isArray(cats)) setCategories(cats)
    }).catch(() => {})
    api.get<Institution[]>('/api/institutions').then((insts) => {
      if (!Array.isArray(insts)) return
      setInstitutions(insts)
      if (!form.institution_id && insts.length > 0) {
        setForm((f) => ({ ...f, institution_id: profile?.primary_institution_id || insts[0].id }))
      }
    }).catch(() => {})
  }, [profile?.primary_institution_id])

  useEffect(() => {
    if (!form.institution_id || form.item_name.trim().length < 3) {
      setDuplicateWarnings([])
      return
    }
    const timer = setTimeout(() => {
      const qs = new URLSearchParams({
        item_type: 'found',
        item_name: form.item_name.trim(),
        category: form.category,
        institution_id: form.institution_id,
        location_name: form.location_name.trim(),
        brand: form.brand.trim(),
        colour: form.colour.trim(),
      })
      api
        .get<DuplicateWarning[]>(`/api/items/check-duplicates?${qs.toString()}`)
        .then((rows) => setDuplicateWarnings(Array.isArray(rows) ? rows : []))
        .catch(() => {})
    }, 550)
    return () => clearTimeout(timer)
  }, [form.item_name, form.category, form.institution_id, form.location_name, form.brand, form.colour])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError('')
    if (!form.institution_id) {
      const msg = 'Please select an institution.'
      setFormError(msg)
      showToast(msg, 'error')
      return
    }
    if (form.custody_holder_type === 'with_finder' && form.custody_contact.trim().length < 2) {
      const msg = 'Please provide a safe handoff coordination note for verified owners.'
      setFormError(msg)
      showToast(msg, 'error')
      return
    }
    if (form.custody_holder_type === 'police_station' && form.custody_holder_name.trim().length < 2) {
      const msg = 'Please enter the Police Station Name.'
      setFormError(msg)
      showToast(msg, 'error')
      return
    }
    if (form.custody_location.trim().length < 2) {
      const msg =
        form.custody_holder_type === 'with_finder'
          ? 'Please enter a safe public handoff location.'
          : form.custody_holder_type === 'police_station'
            ? 'Please enter the police station location.'
            : 'Please enter the exact desk or room location.'
      setFormError(msg)
      showToast(msg, 'error')
      return
    }
    setSubmitting(true)
    try {
      const res = await api.post<{
        item: FoundItem
        matching: { agent_steps?: AgentStepLog[]; warnings?: string[] }
        duplicate_warnings?: DuplicateWarning[]
      }>('/api/found-items', { ...form, reported_via: 'web' })

      let finalSteps = res.matching?.agent_steps || []
      let finalWarnings = res.matching?.warnings || []
      if (Array.isArray(res.duplicate_warnings) && res.duplicate_warnings.length > 0) {
        setDuplicateWarnings(res.duplicate_warnings)
      }

      if (imageFile) {
        const fd = new FormData()
        fd.append('file', imageFile)
        const imgRes = await api.upload<{
          matching?: { agent_steps?: AgentStepLog[]; warnings?: string[] }
        }>(`/api/items/found/${res.item.id}/image`, fd)
        if (imgRes.matching?.agent_steps?.length) finalSteps = imgRes.matching.agent_steps
        if (imgRes.matching?.warnings?.length) finalWarnings = imgRes.matching.warnings
      }

      setCreatedReport(res.item)
      setAgentSteps(finalSteps)
      setAgentWarnings(finalWarnings)
      showToast(`Found report ${res.item.found_code} recorded!`, 'success')
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Failed to submit found report'
      setFormError(msg)
      showToast(msg, 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppLayout
      title="Report a Found Item"
      subtitle="Log found belongings securely without exposing private owner or finder contacts."
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs">
          {[
            { n: '1', label: 'Item & Photo' },
            { n: '2', label: 'Found Location Pin' },
            { n: '3', label: 'Protected Custody' },
          ].map((s) => (
            <div key={s.n} className="flex items-center gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 px-3 py-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
                {s.n}
              </span>
              <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">{s.label}</span>
            </div>
          ))}
        </div>

        {createdReport && (
          <Card className="p-5 border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                Found Report Saved — ID: {createdReport.found_code}
              </p>
              <p className="text-xs text-emerald-700 dark:text-emerald-300">
                AI agents have checked open lost reports and notified potential owners safely.
              </p>
            </div>
            <Link to="/matches"><Button size="sm"><Sparkles className="h-4 w-4" /> View Matches</Button></Link>
          </Card>
        )}

        <AIAgentActivityPanel steps={agentSteps} warnings={agentWarnings} />

        <DuplicateWarningBanner warnings={duplicateWarnings} itemType="found" />

        <Card className="p-6">
          <form onSubmit={handleSubmit} className="space-y-5">
            {formError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-200"
              >
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="found-item-name" className="block text-sm font-medium mb-1">Found Item Name *</label>
                <input
                  id="found-item-name"
                  required
                  value={form.item_name}
                  onChange={(e) => setForm({ ...form, item_name: e.target.value })}
                  placeholder="e.g., Black Leather Wallet"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="found-category" className="block text-sm font-medium mb-1">Category *</label>
                <select
                  id="found-category"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                >
                  {(categories.length
                    ? categories.map((c) => c.name)
                    : ['Identification cards', 'Mobile phones', 'Laptops', 'Chargers', 'Wallets', 'Watches', 'Bags', 'Books', 'Keys', 'Water bottles', 'Earphones', 'Clothing', 'Jewellery', 'Other personal belongings']
                  ).map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="found-brand" className="block text-sm font-medium mb-1">Brand</label>
                <input
                  id="found-brand"
                  value={form.brand}
                  onChange={(e) => setForm({ ...form, brand: e.target.value })}
                  placeholder="e.g., Fossil"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="found-colour" className="block text-sm font-medium mb-1">Colour</label>
                <input
                  id="found-colour"
                  value={form.colour}
                  onChange={(e) => setForm({ ...form, colour: e.target.value })}
                  placeholder="e.g., Black"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="found-institution" className="block text-sm font-medium mb-1">Institution *</label>
                <select
                  id="found-institution"
                  required
                  value={form.institution_id}
                  onChange={(e) => setForm({ ...form, institution_id: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                >
                  {institutions.map((i) => (
                    <option key={i.id} value={i.id}>{i.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="found-date" className="block text-sm font-medium mb-1">Found Date *</label>
                <input
                  id="found-date"
                  type="date"
                  required
                  value={form.found_date}
                  onChange={(e) => setForm({ ...form, found_date: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="found-time" className="block text-sm font-medium mb-1">Approximate Found Time</label>
                <input
                  id="found-time"
                  value={form.found_time_approx}
                  onChange={(e) => setForm({ ...form, found_time_approx: e.target.value })}
                  placeholder="e.g., 4:15 PM"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="found-location" className="block text-sm font-medium mb-1">Found Location *</label>
              <input
                id="found-location"
                required
                value={form.location_name}
                onChange={(e) => setForm({ ...form, location_name: e.target.value })}
                placeholder="e.g., Cafeteria Table 4 or Majestic Bus Stand Platform 2"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <LocationPickerMap
              locationName={form.location_name}
              latitude={form.latitude}
              longitude={form.longitude}
              onChange={({ locationName, latitude, longitude }) =>
                setForm((prev) => ({ ...prev, location_name: locationName || prev.location_name, latitude, longitude }))
              }
            />

            <div className="space-y-2">
              <label htmlFor="found-description" className="block text-sm font-medium">Description *</label>
              <PublicFieldNotice />
              <textarea
                id="found-description"
                required
                rows={3}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Describe visible details without posting sensitive ID/card numbers, PINs, or private contacts..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="found-marks" className="block text-sm font-medium">Distinguishing Marks (Optional public clue)</label>
              <input
                id="found-marks"
                value={form.distinguishing_marks}
                onChange={(e) => setForm({ ...form, distinguishing_marks: e.target.value })}
                placeholder="Visible stickers, keychain, or wear marks (avoid private codes or card digits)..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4 bg-slate-50/70 dark:bg-slate-900/50">
              <label className="block text-sm font-semibold">
                Where Is This Found Item Held Right Now? *
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {[
                  { id: 'with_finder', title: 'With Me (Finder)', desc: 'I have it safely until owner verifies' },
                  { id: 'police_station', title: 'Police Station', desc: 'Handed over to nearest police station' },
                  { id: 'institution_office', title: 'Campus / Venue Desk', desc: 'Submitted to security or helpdesk' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        custody_holder_type: opt.id as typeof form.custody_holder_type,
                        handover_preference: opt.id === 'with_finder' ? 'arrange_collection' : 'institution_office',
                        custody_holder_name:
                          opt.id === 'with_finder' ? form.custody_holder_name || profile?.full_name || '' : form.custody_holder_name,
                      })
                    }
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      form.custody_holder_type === opt.id
                        ? 'border-brand-600 bg-brand-50 dark:bg-indigo-950/40'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <p className="text-xs font-bold">{opt.title}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</p>
                  </button>
                ))}
              </div>

              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {form.custody_holder_type === 'with_finder'
                  ? 'Desk / room fields are not required when holding the item yourself. Provide a safe public campus or transit handoff location.'
                  : form.custody_holder_type === 'police_station'
                    ? 'Enter the police station name and address where the item was handed over.'
                    : 'Enter the helpdesk or security office desk/room location where the item is stored.'}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <label htmlFor="custody_holder_name" className="block text-xs font-medium mb-1">
                    {form.custody_holder_type === 'with_finder'
                      ? 'Finder Name (Shown ONLY after owner verifies) *'
                      : form.custody_holder_type === 'police_station'
                        ? 'Police Station Name *'
                        : 'Helpdesk / Office Name'}
                  </label>
                  <input
                    id="custody_holder_name"
                    required={form.custody_holder_type !== 'institution_office'}
                    value={form.custody_holder_name}
                    onChange={(e) => setForm({ ...form, custody_holder_name: e.target.value })}
                    placeholder={
                      form.custody_holder_type === 'with_finder'
                        ? 'Your full name'
                        : form.custody_holder_type === 'police_station'
                          ? 'e.g., Majestic Bus Stand Police Outpost'
                          : 'e.g., Bestiu University Security Desk'
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="custody_location" className="block text-xs font-medium mb-1">
                    {form.custody_holder_type === 'with_finder'
                      ? 'Public Handoff / Meetup Location *'
                      : form.custody_holder_type === 'police_station'
                        ? 'Police Station Exact Location / Address *'
                        : 'Desk / Room Exact Location *'}
                  </label>
                  <input
                    id="custody_location"
                    required
                    minLength={2}
                    value={form.custody_location}
                    onChange={(e) => setForm({ ...form, custody_location: e.target.value })}
                    placeholder={
                      form.custody_holder_type === 'with_finder'
                        ? 'e.g., Library Main Gate Counter or Bus Stand Inquiry Booth'
                        : form.custody_holder_type === 'police_station'
                          ? 'e.g., Platform 1 Police Outpost, Majestic Bus Stand'
                          : 'e.g., Main Gate Security Room 102'
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>

              {form.custody_holder_type === 'with_finder' && (
                <div>
                  <label htmlFor="custody_contact" className="block text-xs font-medium mb-1">
                    Safe Handoff Coordination Note (No private phone numbers required) *
                  </label>
                  <input
                    id="custody_contact"
                    required
                    value={form.custody_contact}
                    onChange={(e) => setForm({ ...form, custody_contact: e.target.value })}
                    placeholder="e.g., Available 9am–5pm near Main Inquiry Counter; coordinate via FindIt AI claim chat"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
              )}
            </div>

            <ImageDropzone file={imageFile} onSelect={setImageFile} label="Upload Found Item Photo (Recommended, max 5MB)" />

            <Button type="submit" loading={submitting} size="lg" className="w-full sm:w-auto min-h-[44px]">
              Submit Found Item Report
            </Button>
          </form>
        </Card>
      </div>
    </AppLayout>
  )
}
