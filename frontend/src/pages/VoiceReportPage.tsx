import React, { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Mic, MicOff, Search, Sparkles } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import type { Institution } from '../types'
import { AppLayout } from '../components/AppLayout'
import { PublicFieldNotice } from '../components/PublicFieldNotice'
import { Button, Card } from '../components/ui'

interface ParsedVoice {
  item_name: string
  category: string
  brand: string
  colour: string
  location_name: string
  date_iso: string
  approximate_time: string
  distinguishing_marks: string
  description: string
  parser_mode?: string
}

export function VoiceReportPage() {
  const { profile } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [institutionId, setInstitutionId] = useState(profile?.primary_institution_id || '')
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [intent, setIntent] = useState<'report_lost' | 'report_found' | 'search'>('report_lost')
  const [custodyHolderType, setCustodyHolderType] = useState<'with_finder' | 'institution_office'>('institution_office')
  const [custodyLocation, setCustodyLocation] = useState('')
  const [custodyContact, setCustodyContact] = useState('')
  const [formError, setFormError] = useState('')
  const [parsed, setParsed] = useState<ParsedVoice | null>(null)
  const [parsing, setParsing] = useState(false)
  const [saving, setSaving] = useState(false)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null)

  useEffect(() => {
    api.get<Institution[]>('/api/institutions').then((rows) => {
      setInstitutions(rows)
      if (!institutionId && rows.length > 0) setInstitutionId(profile?.primary_institution_id || rows[0].id)
    }).catch(() => {})
  }, [profile?.primary_institution_id])

  const startListening = () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SpeechRec) {
      showToast('Browser speech recognition is unavailable here. Type or upload audio below.', 'error')
      return
    }
    const rec = new SpeechRec()
    rec.lang = 'en-US'
    rec.interimResults = true
    rec.continuous = false
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (event: any) => {
      let text = ''
      for (let i = 0; i < event.results.length; i++) {
        text += event.results[i][0].transcript
      }
      setTranscript(text)
    }
    rec.onerror = () => {
      setListening(false)
      showToast('Microphone permission denied or speech capture stopped.', 'error')
    }
    rec.onend = () => setListening(false)
    recognitionRef.current = rec
    rec.start()
    setListening(true)
  }

  const stopListening = () => {
    recognitionRef.current?.stop()
    setListening(false)
  }

  const handleParse = async () => {
    if (!transcript.trim()) {
      showToast('Speak or enter a description first.', 'error')
      return
    }
    setParsing(true)
    try {
      const res = await api.post<{ structured: ParsedVoice }>('/api/voice/parse', {
        transcript,
        intent,
      })
      setParsed(res.structured)
      showToast('Structured fields extracted — please review before saving.', 'info')
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not parse transcript', 'error')
    } finally {
      setParsing(false)
    }
  }

  const handleConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!parsed) return
    setFormError('')
    if (intent === 'search') {
      navigate(`/search?q=${encodeURIComponent(parsed.item_name || transcript)}`)
      return
    }
    if (intent === 'report_found' && custodyHolderType === 'with_finder' && custodyContact.trim().length < 2) {
      const msg = 'Please add a safe handoff coordination note for verified owners.'
      setFormError(msg)
      showToast(msg, 'error')
      return
    }
    setSaving(true)
    try {
      const endpoint = intent === 'report_lost' ? '/api/lost-items' : '/api/found-items'
      const body =
        intent === 'report_lost'
          ? {
              item_name: parsed.item_name,
              category: parsed.category || 'Other personal belongings',
              brand: parsed.brand || '',
              colour: parsed.colour || '',
              description: parsed.description || transcript,
              distinguishing_marks: parsed.distinguishing_marks || '',
              lost_date: parsed.date_iso || new Date().toISOString().slice(0, 10),
              lost_time_approx: parsed.approximate_time || '',
              location_name: parsed.location_name || 'Campus',
              institution_id: institutionId,
              reported_via: 'voice',
            }
          : {
              item_name: parsed.item_name,
              category: parsed.category || 'Other personal belongings',
              brand: parsed.brand || '',
              colour: parsed.colour || '',
              description: parsed.description || transcript,
              distinguishing_marks: parsed.distinguishing_marks || '',
              found_date: parsed.date_iso || new Date().toISOString().slice(0, 10),
              found_time_approx: parsed.approximate_time || '',
              location_name: parsed.location_name || 'Campus',
              institution_id: institutionId,
              handover_preference: custodyHolderType === 'with_finder' ? 'arrange_collection' : 'institution_office',
              custody_holder_type: custodyHolderType,
              custody_holder_name: custodyHolderType === 'with_finder' ? profile?.full_name || 'Finder' : '',
              custody_location: custodyLocation || parsed.location_name || 'Public campus meetup point',
              custody_contact: custodyHolderType === 'with_finder' ? custodyContact : '',
              reported_via: 'voice',
            }

      await api.post(endpoint, body)
      showToast('Voice report confirmed and saved!', 'success')
      navigate('/my-reports')
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Failed to save voice report'
      setFormError(msg)
      showToast(msg, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <AppLayout
      title="Voice-Based Reporting & Search"
      subtitle="Speak naturally (e.g., 'I lost my blue Skybags backpack near the college library yesterday')."
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'report_lost', label: 'Report Lost Item' },
              { id: 'report_found', label: 'Report Found Item' },
              { id: 'search', label: 'Voice Search' },
            ].map((opt) => (
              <Button
                key={opt.id}
                type="button"
                size="sm"
                variant={intent === opt.id ? 'primary' : 'outline'}
                onClick={() => setIntent(opt.id as typeof intent)}
              >
                {opt.label}
              </Button>
            ))}
          </div>

          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-6 text-center space-y-3">
            <button
              type="button"
              onClick={listening ? stopListening : startListening}
              aria-label={listening ? 'Stop microphone' : 'Start microphone'}
              className={`flex h-16 w-16 items-center justify-center rounded-full shadow-md transition-all ${
                listening
                  ? 'bg-rose-600 text-white animate-pulse'
                  : 'bg-brand-600 hover:bg-brand-700 text-white'
              }`}
            >
              {listening ? <MicOff className="h-7 w-7" /> : <Mic className="h-7 w-7" />}
            </button>
            <p className="text-sm font-semibold">
              {listening ? 'Listening... tap to stop' : 'Tap microphone to speak in English'}
            </p>
            <p className="text-xs text-slate-500">
              Microphone access is used only while recording with your permission.
            </p>
          </div>

          <div>
            <label htmlFor="voice-transcript" className="block text-sm font-medium mb-1">Spoken Transcript (Editable)</label>
            <textarea
              id="voice-transcript"
              rows={3}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder='Try: "I lost my blue Skybags backpack near the college library yesterday."'
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm"
            />
          </div>

          <Button type="button" onClick={handleParse} loading={parsing}>
            <Sparkles className="h-4 w-4" /> Extract Structured Details
          </Button>
        </Card>

        {parsed && (
          <Card className="p-6">
            <form onSubmit={handleConfirmSubmit} className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold">Review &amp; Edit Before Submitting</h3>
                <span className="text-xs text-slate-500">{parsed.parser_mode}</span>
              </div>

              {formError && (
                <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-200">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="voice-name" className="block text-xs font-medium mb-1">Item Name</label>
                  <input
                    id="voice-name"
                    required
                    value={parsed.item_name}
                    onChange={(e) => setParsed({ ...parsed, item_name: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label htmlFor="voice-cat" className="block text-xs font-medium mb-1">Category</label>
                  <input
                    id="voice-cat"
                    value={parsed.category}
                    onChange={(e) => setParsed({ ...parsed, category: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label htmlFor="voice-colour" className="block text-xs font-medium mb-1">Colour</label>
                  <input
                    id="voice-colour"
                    value={parsed.colour}
                    onChange={(e) => setParsed({ ...parsed, colour: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label htmlFor="voice-brand" className="block text-xs font-medium mb-1">Brand</label>
                  <input
                    id="voice-brand"
                    value={parsed.brand}
                    onChange={(e) => setParsed({ ...parsed, brand: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label htmlFor="voice-location" className="block text-xs font-medium mb-1">Location</label>
                  <input
                    id="voice-location"
                    value={parsed.location_name}
                    onChange={(e) => setParsed({ ...parsed, location_name: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label htmlFor="voice-date" className="block text-xs font-medium mb-1">Date</label>
                  <input
                    id="voice-date"
                    type="date"
                    value={parsed.date_iso}
                    onChange={(e) => setParsed({ ...parsed, date_iso: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
              </div>

              {intent !== 'search' && (
                <>
                  <div className="space-y-2">
                    <label htmlFor="voice-desc" className="block text-xs font-medium">Public Description *</label>
                    <PublicFieldNotice />
                    <textarea
                      id="voice-desc"
                      required
                      rows={2}
                      value={parsed.description || transcript}
                      onChange={(e) => setParsed({ ...parsed, description: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="voice-marks" className="block text-xs font-medium mb-1">Distinguishing Marks (Public clue)</label>
                    <input
                      id="voice-marks"
                      value={parsed.distinguishing_marks}
                      onChange={(e) => setParsed({ ...parsed, distinguishing_marks: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                    />
                  </div>
                </>
              )}

              {intent !== 'search' && (
                <div>
                  <label htmlFor="voice-inst" className="block text-xs font-medium mb-1">Institution</label>
                  <select
                    id="voice-inst"
                    value={institutionId}
                    onChange={(e) => setInstitutionId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                  >
                    {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                </div>
              )}

              {intent === 'report_found' && (
                <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4 bg-slate-50/70 dark:bg-slate-900/50">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={custodyHolderType === 'institution_office' ? 'primary' : 'outline'}
                      onClick={() => setCustodyHolderType('institution_office')}
                    >
                      Submitted to Helpdesk / Security Desk
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={custodyHolderType === 'with_finder' ? 'primary' : 'outline'}
                      onClick={() => setCustodyHolderType('with_finder')}
                    >
                      With Me (Finder)
                    </Button>
                  </div>
                  <div>
                    <label htmlFor="voice-custody-loc" className="block text-xs font-medium mb-1">
                      {custodyHolderType === 'with_finder'
                        ? 'Safe Public Handoff Location *'
                        : 'Desk / Room Exact Location *'}
                    </label>
                    <input
                      id="voice-custody-loc"
                      required
                      minLength={2}
                      value={custodyLocation}
                      onChange={(e) => setCustodyLocation(e.target.value)}
                      placeholder={
                        custodyHolderType === 'with_finder'
                          ? 'e.g., Central Library Inquiry Bench'
                          : 'e.g., Main Gate Security Desk, Room 102'
                      }
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                    />
                  </div>
                  {custodyHolderType === 'with_finder' && (
                    <div>
                      <label htmlFor="voice-custody-note" className="block text-xs font-medium mb-1">
                        Safe Handoff Coordination Note *
                      </label>
                      <input
                        id="voice-custody-note"
                        required
                        minLength={2}
                        value={custodyContact}
                        onChange={(e) => setCustodyContact(e.target.value)}
                        placeholder="e.g., Available 10am–4pm via FindIt AI claim chat"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
                      />
                    </div>
                  )}
                </div>
              )}

              <Button type="submit" loading={saving} size="lg">
                {intent === 'search' ? <><Search className="h-4 w-4" /> Search Items Now</> : 'Confirm & Save Report'}
              </Button>
            </form>
          </Card>
        )}
      </div>
    </AppLayout>
  )
}
