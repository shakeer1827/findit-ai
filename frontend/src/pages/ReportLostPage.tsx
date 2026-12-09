import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { MapPin, Sparkles } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import type { AgentStepLog, FoundItem, Institution, ItemCategory, LostItem } from '../types'
import { AppLayout } from '../components/AppLayout'
import { AIAgentActivityPanel } from '../components/AIAgentActivityPanel'
import { DuplicateWarningBanner, type DuplicateWarning } from '../components/DuplicateWarningBanner'
import { ImageDropzone } from '../components/ImageDropzone'
import { LocationPickerMap } from '../components/LocationPickerMap'
import { PublicFieldNotice } from '../components/PublicFieldNotice'
import { Button, Card } from '../components/ui'

export function ReportLostPage() {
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
  const [createdReport, setCreatedReport] = useState<LostItem | null>(null)
  const [locationFoundItems, setLocationFoundItems] = useState<Array<FoundItem & { match_score?: number | null }>>([])

  const [form, setForm] = useState({
    item_name: '',
    category: 'Bags',
    brand: '',
    colour: '',
    description: '',
    distinguishing_marks: '',
    lost_date: new Date().toISOString().slice(0, 10),
    lost_time_approx: '',
    location_name: '',
    building_or_zone: '',
    latitude: null as number | null,
    longitude: null as number | null,
    institution_id: profile?.primary_institution_id || '',
    additional_info: '',
    private_verification_notes: '',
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
        item_type: 'lost',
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
    setSubmitting(true)
    try {
      const res = await api.post<{
        item: LostItem
        matching: { agent_steps?: AgentStepLog[]; warnings?: string[]; matches?: unknown[] }
        duplicate_warnings?: DuplicateWarning[]
      }>('/api/lost-items', { ...form, reported_via: 'web' })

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
        }>(`/api/items/lost/${res.item.id}/image`, fd)
        if (imgRes.matching?.agent_steps?.length) finalSteps = imgRes.matching.agent_steps
        if (imgRes.matching?.warnings?.length) finalWarnings = imgRes.matching.warnings
      }

      setCreatedReport(res.item)
      setAgentSteps(finalSteps)
      setAgentWarnings(finalWarnings)
      try {
        const locGroups = await api.get<Array<{ found_items: Array<FoundItem & { match_score?: number | null }> }>>(
          `/api/matching/by-location?lost_item_id=${res.item.id}`,
        )
        setLocationFoundItems(locGroups?.[0]?.found_items || [])
      } catch {
        setLocationFoundItems([])
      }
      showToast(`Lost report ${res.item.report_code} created & analyzed by AI agents!`, 'success')
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Failed to submit lost report'
      setFormError(msg)
      showToast(msg, 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppLayout
      title="Report a Lost Item"
      subtitle="Provide detailed item attributes and private verification clues for AI matching."
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs">
          {[
            { n: '1', label: 'Item & Public Marks' },
            { n: '2', label: 'Pin Lost Location' },
            { n: '3', label: 'Private Proof Clues' },
          ].map((s) => (
            <div key={s.n} className="flex items-center gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 px-3 py-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-bold text-white">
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
                Report Saved — ID: {createdReport.report_code}
              </p>
              <p className="text-xs text-emerald-700 dark:text-emerald-300">
                Our 5-agent matching pipeline has evaluated existing found items.
              </p>
            </div>
            <div className="flex gap-2">
              <Link to="/matches"><Button size="sm"><Sparkles className="h-4 w-4" /> View Matches</Button></Link>
              <Link to="/my-reports"><Button variant="outline" size="sm">My Reports</Button></Link>
            </div>
          </Card>
        )}

        <AIAgentActivityPanel steps={agentSteps} warnings={agentWarnings} />

        <DuplicateWarningBanner warnings={duplicateWarnings} itemType="lost" />

        {createdReport && (
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <MapPin className="h-4 w-4 text-brand-600" />
                Items Found at Your Location / Institution ({locationFoundItems.length})
              </h3>
              <Link to="/matches" className="text-xs font-semibold text-brand-600 dark:text-indigo-400 hover:underline">
                Open Full Matches View
              </Link>
            </div>
            {locationFoundItems.length === 0 ? (
              <p className="text-xs text-slate-500">
                No found items have been reported at this location yet. You will be alerted as soon as a matching item is logged.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {locationFoundItems.map((f) => {
                  const pct = f.match_score !== null && f.match_score !== undefined ? Math.round(f.match_score * 100) : null
                  return (
                    <div key={f.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm">{f.item_name}</span>
                        {pct !== null && (
                          <span className={`rounded-full px-2 py-0.5 font-bold ${pct >= 50 ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                            {pct}% Match
                          </span>
                        )}
                      </div>
                      <p className="text-slate-600 dark:text-slate-400">
                        {f.category} {f.brand ? `• ${f.brand}` : ''} {f.colour ? `• ${f.colour}` : ''}
                      </p>
                      <p className="text-slate-500">
                        Found at: {f.location_name}{f.building_or_zone ? ` (${f.building_or_zone})` : ''} ({f.found_date})
                      </p>
                      {f.description && <p className="text-slate-700 dark:text-slate-300">{f.description}</p>}
                      {f.distinguishing_marks && (
                        <p className="text-slate-500"><strong>Marks:</strong> {f.distinguishing_marks}</p>
                      )}
                      <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-2.5 text-amber-900 dark:text-amber-200 space-y-1.5">
                        <p className="font-semibold">{f.held_where_label || 'Held at Institution Desk'}</p>
                        <p className="text-[11px]">{f.safe_pickup_location || 'Complete ownership verification to receive pickup authorization.'}</p>
                        <Link
                          to="/matches"
                          className="inline-block font-bold underline text-brand-700 dark:text-indigo-300"
                        >
                          Verify Ownership &amp; Claim →
                        </Link>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>
        )}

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
                <label htmlFor="lost-item-name" className="block text-sm font-medium mb-1">Item Name *</label>
                <input
                  id="lost-item-name"
                  required
                  value={form.item_name}
                  onChange={(e) => setForm({ ...form, item_name: e.target.value })}
                  placeholder="e.g., Blue Skybags Backpack"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label htmlFor="lost-category" className="block text-sm font-medium mb-1">Category *</label>
                <select
                  id="lost-category"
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
                <label htmlFor="lost-brand" className="block text-sm font-medium mb-1">Brand</label>
                <input
                  id="lost-brand"
                  value={form.brand}
                  onChange={(e) => setForm({ ...form, brand: e.target.value })}
                  placeholder="e.g., Apple, Skybags"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="lost-colour" className="block text-sm font-medium mb-1">Colour</label>
                <input
                  id="lost-colour"
                  value={form.colour}
                  onChange={(e) => setForm({ ...form, colour: e.target.value })}
                  placeholder="e.g., Navy Blue"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="lost-institution" className="block text-sm font-medium mb-1">Institution *</label>
                <select
                  id="lost-institution"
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
                <label htmlFor="lost-date" className="block text-sm font-medium mb-1">Lost Date *</label>
                <input
                  id="lost-date"
                  type="date"
                  required
                  value={form.lost_date}
                  onChange={(e) => setForm({ ...form, lost_date: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="lost-time" className="block text-sm font-medium mb-1">Approximate Lost Time</label>
                <input
                  id="lost-time"
                  value={form.lost_time_approx}
                  onChange={(e) => setForm({ ...form, lost_time_approx: e.target.value })}
                  placeholder="e.g., Around 2:30 PM"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="lost-location" className="block text-sm font-medium mb-1">Location Name *</label>
                <input
                  id="lost-location"
                  required
                  value={form.location_name}
                  onChange={(e) => setForm({ ...form, location_name: e.target.value })}
                  placeholder="e.g., Central Library 2nd Floor"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="lost-zone" className="block text-sm font-medium mb-1">Building / Zone</label>
                <input
                  id="lost-zone"
                  value={form.building_or_zone}
                  onChange={(e) => setForm({ ...form, building_or_zone: e.target.value })}
                  placeholder="e.g., Block B, Reading Room"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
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
              <label htmlFor="lost-desc" className="block text-sm font-medium">Item Description *</label>
              <PublicFieldNotice />
              <textarea
                id="lost-desc"
                required
                rows={3}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Describe size, material, pockets, or appearance (for phones: wallpaper style, never enter PIN digits)..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm"
              />
              {form.category.toLowerCase().includes('phone') && (
                <p className="text-[11px] text-brand-600 dark:text-indigo-400 mt-1">
                  Phone tip: describe your lockscreen wallpaper theme or case style — never enter passwords, PIN digits, or lock codes.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="lost-marks" className="block text-sm font-medium mb-1">Distinguishing Marks (Public clue)</label>
                <input
                  id="lost-marks"
                  value={form.distinguishing_marks}
                  onChange={(e) => setForm({ ...form, distinguishing_marks: e.target.value })}
                  placeholder="Stickers, keychain, scratches (never enter secrets)..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="lost-private-clue" className="block text-sm font-medium mb-1">Private Verification Clue (Hidden from Public)</label>
                <input
                  id="lost-private-clue"
                  value={form.private_verification_notes}
                  onChange={(e) => setForm({ ...form, private_verification_notes: e.target.value })}
                  placeholder="Non-sensitive detail (e.g., red pouch inside; NO PINs/passwords/card IDs)"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
            </div>

            <ImageDropzone file={imageFile} onSelect={setImageFile} />

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={form.cross_institution_searchable}
                onChange={(e) => setForm({ ...form, cross_institution_searchable: e.target.checked })}
                className="rounded border-slate-300 text-brand-600"
              />
              Allow cross-institution AI matching across partner campuses &amp; transit hubs
            </label>

            <Button type="submit" loading={submitting} size="lg" className="w-full sm:w-auto min-h-[44px]">
              Submit Lost Item Report
            </Button>
          </form>
        </Card>
      </div>
    </AppLayout>
  )
}
