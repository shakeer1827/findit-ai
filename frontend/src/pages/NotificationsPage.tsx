import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, CheckCheck } from 'lucide-react'
import { api } from '../lib/api'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import type { NotificationItem } from '../types'
import { AppLayout } from '../components/AppLayout'
import { Button, Card, EmptyState, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'

export function NotificationsPage() {
  const { user } = useAuth()
  const { showToast } = useToast()
  const [items, setItems] = useState<NotificationItem[]>([])
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.get<{ unread_count: number; items: NotificationItem[] }>('/api/notifications')
      setItems(Array.isArray(res.items) ? res.items : [])
      setUnread(res.unread_count || 0)
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Could not load notifications'
      setError(msg)
      showToast(msg, 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    if (!supabase || !user) return
    const channel = supabase
      .channel(`notifications:${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        () => load(),
      )
      .subscribe()

    return () => {
      supabase?.removeChannel(channel)
    }
  }, [user?.id])

  const markRead = async (id: string) => {
    await api.post(`/api/notifications/${id}/read`)
    window.dispatchEvent(new Event('findit-notifications-updated'))
    load()
  }

  const markAllRead = async () => {
    await api.post('/api/notifications/read-all')
    showToast('All notifications marked read', 'success')
    window.dispatchEvent(new Event('findit-notifications-updated'))
    load()
  }

  return (
    <AppLayout title="Notification Center" subtitle={`${unread} unread alert(s) • Real-time & email status tracking.`}>
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={markAllRead} disabled={unread === 0}>
            <CheckCheck className="h-4 w-4" /> Mark All Read
          </Button>
        </div>

        {loading ? (
          <div className="space-y-3">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : error ? (
          <ErrorRetryCard message={error} onRetry={load} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="No notifications yet"
            description="Alerts for potential matches, ownership verification updates, QR scans, and recovery schedules appear here."
            action={
              <Link to="/matches">
                <Button size="sm" variant="outline">Check Potential Matches</Button>
              </Link>
            }
          />
        ) : (
          items.map((n) => (
            <Card
              key={n.id}
              hover
              className={`panel-enter p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                n.is_historical
                  ? 'opacity-80 bg-slate-50/70 dark:bg-slate-900/50'
                  : !n.is_read
                    ? 'border-l-4 border-l-brand-600 border-brand-300 dark:border-indigo-700 bg-brand-50/30 dark:bg-indigo-950/20'
                    : ''
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  {!n.is_read && <span className="h-2 w-2 rounded-full bg-brand-600" />}
                  <p className="text-sm font-bold">{n.title}</p>
                  {n.is_historical && (
                    <span className="inline-flex items-center rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Historical {n.resolved_status ? `• ${n.resolved_status.replace(/_/g, ' ')}` : '• Completed'}
                    </span>
                  )}
                  <StatusBadge status={n.email_status} />
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">{n.message}</p>
                <p className="text-[11px] text-slate-400">{new Date(n.created_at).toLocaleString()}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Link
                  to={n.link_path || '/dashboard'}
                  onClick={() => {
                    if (!n.is_read) {
                      api.post(`/api/notifications/${n.id}/read`).then(() => {
                        window.dispatchEvent(new Event('findit-notifications-updated'))
                      }).catch(() => {})
                    }
                  }}
                >
                  <Button size="sm" variant="outline">Open</Button>
                </Link>
                {!n.is_read && (
                  <Button size="sm" variant="ghost" onClick={() => markRead(n.id)}>Mark Read</Button>
                )}
              </div>
            </Card>
          ))
        )}
      </div>
    </AppLayout>
  )
}
