import { useEffect } from 'react'
import { Building2, Calendar, MapPin, ShieldCheck, Tag, X } from 'lucide-react'
import type { FoundItem } from '../types'
import { CustodyLocationCard } from './CustodyLocationCard'
import { Button, Card, StatusBadge } from './ui'

export type PublicFoundItemView = Partial<FoundItem> & {
  id: string
  item_name: string
  category: string
  location_name: string
  status: string
}

export function FoundItemDetailsModal({
  item,
  onClose,
  onStartClaim,
}: {
  item: PublicFoundItemView | null
  onClose: () => void
  onStartClaim?: (item: PublicFoundItemView) => void
}) {
  useEffect(() => {
    if (!item) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item, onClose])

  if (!item) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="found-item-modal-title"
    >
      <Card className="w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              {item.found_code && (
                <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  {item.found_code}
                </span>
              )}
              <StatusBadge status={item.status} />
            </div>
            <h2 id="found-item-modal-title" className="text-lg font-bold mt-1">
              {item.item_name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close item details"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {item.images?.[0]?.url && (
          <img
            src={item.images[0].url}
            alt={item.item_name}
            className="h-56 w-full object-cover rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100"
          />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 space-y-1.5">
            <p className="font-semibold text-slate-500 uppercase flex items-center gap-1">
              <Tag className="h-3.5 w-3.5" /> Item Attributes
            </p>
            <p><strong>Category:</strong> {item.category}</p>
            <p><strong>Brand:</strong> {item.brand || 'Not specified'}</p>
            <p><strong>Colour:</strong> {item.colour || 'Not specified'}</p>
            <p><strong>Distinguishing Marks:</strong> {item.distinguishing_marks || 'None listed'}</p>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 space-y-1.5">
            <p className="font-semibold text-slate-500 uppercase flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5" /> Location &amp; Custody
            </p>
            <p>
              <strong>Found Location:</strong> {item.location_name}
              {item.building_or_zone ? ` (${item.building_or_zone})` : ''}
            </p>
            {item.found_date && (
              <p className="flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                <span><strong>Found Date:</strong> {item.found_date}{item.found_time_approx ? ` • ${item.found_time_approx}` : ''}</span>
              </p>
            )}
            {item.institution?.name && (
              <p className="flex items-center gap-1">
                <Building2 className="h-3.5 w-3.5 text-slate-400" />
                <span><strong>Institution:</strong> {item.institution.name}</span>
              </p>
            )}
            <p><strong>Currently Held:</strong> {item.held_where_label || 'Institution Lost & Found Office'}</p>
            <p className="text-slate-600 dark:text-slate-300">
              <strong>Safe Pickup Guidance:</strong> {item.safe_pickup_location || 'Complete ownership verification to unlock exact pickup instructions.'}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 text-xs space-y-1">
          <p className="font-semibold text-slate-500 uppercase">Public Description</p>
          <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
            {item.description || 'No additional description provided.'}
          </p>
        </div>

        {item.custody_details && (
          <CustodyLocationCard
            custody={item.custody_details}
            isPhone={(item.category || '').toLowerCase().includes('phone')}
          />
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-between sm:items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <p className="text-[11px] text-slate-500">
            Private contact info and exact storage rooms stay hidden until ownership verification or admin approval.
          </p>
          <div className="flex gap-2 justify-end">
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
            {onStartClaim && item.status !== 'successfully_recovered' && item.status !== 'closed' && (
              <Button type="button" onClick={() => onStartClaim(item)}>
                <ShieldCheck className="h-4 w-4" /> Verify Ownership &amp; Claim
              </Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  )
}
