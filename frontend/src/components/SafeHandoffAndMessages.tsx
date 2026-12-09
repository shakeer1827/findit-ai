import React, { useEffect, useState } from 'react'
import { CalendarClock, MessageSquare, Send, ShieldAlert } from 'lucide-react'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { Button, Card } from './ui'

interface ClaimMessage {
  id: string
  sender_label: string
  is_self: boolean
  message: string
  redacted: boolean
  created_at: string
}

export function SafeHandoffAndMessages({
  claimId,
  claimStatus,
  effectiveStatus,
  defaultMeetupPoint = '',
  scheduledAt = '',
  onScheduled,
}: {
  claimId: string
  claimStatus: string
  effectiveStatus?: string
  defaultMeetupPoint?: string
  scheduledAt?: string | null
  onScheduled?: () => void
}) {
  const { showToast } = useToast()
  const [meetupPoint, setMeetupPoint] = useState(defaultMeetupPoint)
  const [pickupTime, setPickupTime] = useState(scheduledAt ? scheduledAt.slice(0, 16) : '')
  const [coordNote, setCoordNote] = useState('')
  const [scheduling, setScheduling] = useState(false)

  const [messages, setMessages] = useState<ClaimMessage[]>([])
  const [loadingMsgs, setLoadingMsgs] = useState(true)
  const [draft, setDraft] = useState('')
  const [sendingMsg, setSendingMsg] = useState(false)

  useEffect(() => {
    setMeetupPoint(defaultMeetupPoint)
  }, [defaultMeetupPoint, claimId])

  useEffect(() => {
    setPickupTime(scheduledAt ? scheduledAt.slice(0, 16) : '')
  }, [scheduledAt, claimId])

  const loadMessages = async () => {
    setLoadingMsgs(true)
    try {
      const rows = await api.get<ClaimMessage[]>(`/api/verification/claims/${claimId}/messages`)
      setMessages(Array.isArray(rows) ? rows : [])
    } catch {
      setMessages([])
    } finally {
      setLoadingMsgs(false)
    }
  }

  useEffect(() => {
    if (claimId) loadMessages()
  }, [claimId])

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!meetupPoint.trim() || !pickupTime) {
      showToast('Select a public campus meetup location and pickup time.', 'error')
      return
    }
    setScheduling(true)
    try {
      await api.post(`/api/verification/claims/${claimId}/schedule`, {
        public_meetup_point: meetupPoint.trim(),
        scheduled_at: new Date(pickupTime).toISOString(),
        coordination_note: coordNote.trim(),
      })
      showToast('Safe campus handoff scheduled without exposing private contacts.', 'success')
      setCoordNote('')
      onScheduled?.()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not schedule handoff', 'error')
    } finally {
      setScheduling(false)
    }
  }

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.trim()) return
    setSendingMsg(true)
    try {
      const res = await api.post<ClaimMessage>(`/api/verification/claims/${claimId}/messages`, {
        message: draft.trim(),
      })
      if (res.redacted) {
        showToast('Sent — phone numbers, emails, or secret digits were automatically redacted.', 'info')
      }
      setDraft('')
      await loadMessages()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Failed to send coordination message', 'error')
    } finally {
      setSendingMsg(false)
    }
  }

  const statusValue = (effectiveStatus || claimStatus || '').toLowerCase()
  const isCompletedOrClosed = ['cancelled', 'rejected', 'closed', 'successfully_recovered'].includes(statusValue)
  const canSchedule = claimStatus === 'approved' && !isCompletedOrClosed

  return (
    <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
      {isCompletedOrClosed && (
        <div
          role="status"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300"
        >
          Coordination &amp; handoff scheduling are closed because this claim is <strong>{statusValue.replace(/_/g, ' ')}</strong>.
        </div>
      )}

      {canSchedule && (
        <Card className="p-4 space-y-3 bg-indigo-50/40 dark:bg-indigo-950/20 border-indigo-200 dark:border-indigo-900">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h4 className="text-sm font-bold">Schedule Safe Campus / Public Handoff</h4>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Agree on a public campus security desk or supervised meeting point and pickup window without sharing personal phone numbers or emails.
          </p>
          <form onSubmit={handleSchedule} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={`meetup-${claimId}`} className="block text-xs font-medium mb-1">
                Public Campus Meeting Point *
              </label>
              <input
                id={`meetup-${claimId}`}
                required
                value={meetupPoint}
                onChange={(e) => setMeetupPoint(e.target.value)}
                placeholder="e.g., Central Library Helpdesk / Main Gate Security"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[40px]"
              />
            </div>
            <div>
              <label htmlFor={`pickup-time-${claimId}`} className="block text-xs font-medium mb-1">
                Pickup Date &amp; Time *
              </label>
              <input
                id={`pickup-time-${claimId}`}
                required
                type="datetime-local"
                value={pickupTime}
                onChange={(e) => setPickupTime(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[40px]"
              />
            </div>
            <div className="sm:col-span-2 flex flex-col sm:flex-row gap-2">
              <input
                aria-label="Handoff coordination note"
                value={coordNote}
                onChange={(e) => setCoordNote(e.target.value)}
                placeholder="Optional safe note (e.g., wearing blue jacket, bring student ID — no phone numbers)"
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[40px]"
              />
              <Button type="submit" size="sm" loading={scheduling} className="min-h-[40px]">
                Save Handoff Time
              </Button>
            </div>
          </form>
        </Card>
      )}

      {(!isCompletedOrClosed || messages.length > 0) && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-brand-600 dark:text-indigo-400" />
              <h4 className="text-sm font-bold">
                {isCompletedOrClosed ? 'Archived Coordination Log (Read-Only)' : 'Moderated Safe Coordination Chat'}
              </h4>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300">
              <ShieldAlert className="h-3.5 w-3.5" /> Auto-redacts phones, emails &amp; PINs
            </span>
          </div>

          <div
            className="max-h-56 overflow-y-auto space-y-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3 border border-slate-200 dark:border-slate-800"
            aria-live="polite"
          >
            {loadingMsgs ? (
              <p className="text-xs text-slate-500">Loading coordination messages…</p>
            ) : messages.length === 0 ? (
              <p className="text-xs text-slate-500">
                No messages yet. Coordinate a public desk meetup or ask safe non-sensitive questions here.
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl px-3 py-2 text-xs ${
                    m.is_self
                      ? 'ml-6 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800'
                      : 'mr-6 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 mb-0.5">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {m.sender_label} {m.is_self ? '(You)' : ''}
                    </span>
                    <span>{m.created_at ? new Date(m.created_at).toLocaleString() : ''}</span>
                  </div>
                  <p className="text-slate-800 dark:text-slate-100">{m.message}</p>
                </div>
              ))
            )}
          </div>

          {!isCompletedOrClosed && (
            <form onSubmit={handleSendMessage} className="flex flex-col sm:flex-row gap-2">
              <label htmlFor={`chat-${claimId}`} className="sr-only">
                Moderated coordination message
              </label>
              <input
                id={`chat-${claimId}`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Write a safe pickup message (private contacts are auto-redacted)..."
                maxLength={600}
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs min-h-[42px]"
              />
              <Button type="submit" size="sm" loading={sendingMsg} className="min-h-[42px]">
                <Send className="h-3.5 w-3.5" /> Send
              </Button>
            </form>
          )}
        </Card>
      )}
    </div>
  )
}
