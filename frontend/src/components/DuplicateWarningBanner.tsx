import { AlertTriangle } from 'lucide-react'
import { Link } from 'react-router-dom'

export interface DuplicateWarning {
  id: string
  code: string
  item_name: string
  location_name: string
  date: string
  status: string
  similarity: number
}

export function DuplicateWarningBanner({
  warnings,
  itemType,
}: {
  warnings: DuplicateWarning[]
  itemType: 'lost' | 'found'
}) {
  if (!warnings || warnings.length === 0) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 p-4 space-y-2 text-xs text-amber-900 dark:text-amber-100"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-bold flex items-center gap-1.5">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          Possible Duplicate or Near-Match {itemType === 'lost' ? 'Lost' : 'Found'} Reports Found ({warnings.length})
        </p>
        <Link to="/search" className="font-semibold underline hover:no-underline">
          Browse Search
        </Link>
      </div>
      <p className="text-[11px] opacity-90">
        Review these existing open reports before submitting a duplicate. Authorized staff can also review and link duplicates.
      </p>
      <ul className="space-y-1.5">
        {warnings.map((w) => (
          <li
            key={w.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 dark:bg-slate-900/70 px-3 py-1.5 border border-amber-200 dark:border-amber-900"
          >
            <span>
              <strong className="font-mono">{w.code}</strong> — {w.item_name} ({w.location_name || 'Campus'})
            </span>
            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              {Math.round(w.similarity * 100)}% similar • {w.date}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
