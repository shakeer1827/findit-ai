import { Building2, ExternalLink, MapPin, Shield, UserCheck } from 'lucide-react'
import type { CustodyDetails } from '../types'

export function CustodyLocationCard({
  custody,
  confirmationCode,
  isPhone = false,
}: {
  custody: CustodyDetails
  confirmationCode?: string | null
  isPhone?: boolean
}) {
  const isWithFinder = custody.custody_holder_type === 'with_finder'
  const isPolice = custody.custody_holder_type === 'police_station'

  const Icon = isWithFinder ? UserCheck : isPolice ? Shield : Building2
  const badgeTitle = isWithFinder
    ? 'Held Directly By Finder'
    : isPolice
      ? 'Handed Over to Police Station'
      : 'Submitted to Lost & Found Desk'

  const hasCoords = custody.custody_latitude != null && custody.custody_longitude != null
  const mapsUrl = hasCoords
    ? `https://www.google.com/maps?q=${custody.custody_latitude},${custody.custody_longitude}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${custody.custody_holder_name || ''} ${custody.custody_location}`.trim(),
      )}`

  return (
    <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-4 text-xs text-emerald-950 dark:text-emerald-100 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-bold text-sm text-emerald-800 dark:text-emerald-200">
          <Icon className="h-4 w-4" />
          {badgeTitle}
        </span>
        {confirmationCode && (
          <span className="rounded-full bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 px-2.5 py-0.5 font-mono font-bold">
            Code: {confirmationCode}
          </span>
        )}
      </div>

      {custody.custody_holder_name && (
        <p>
          <strong>{isWithFinder ? 'Finder:' : isPolice ? 'Police Station:' : 'Office / Desk:'}</strong>{' '}
          {custody.custody_holder_name}
        </p>
      )}

      <p className="flex items-start gap-1.5">
        <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-300" />
        <span>
          <strong>Location:</strong> {custody.custody_location}
        </span>
      </p>

      {custody.custody_contact && (
        <p>
          <strong>Handover Contact / Meetup Note:</strong> {custody.custody_contact}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-[11px] opacity-90">
          {isPhone
            ? 'Go to this location and unlock your phone in person to collect it.'
            : 'Visit this location and verify your item in person to collect it.'}
        </p>
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white px-2.5 py-1 text-[11px] font-semibold"
        >
          Open in Maps <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </div>
  )
}
