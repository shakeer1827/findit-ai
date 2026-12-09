import { CheckCircle2, Clock, PackageCheck, ShieldCheck, Sparkles, XCircle } from 'lucide-react'

const STEPS = [
  { key: 'reported', label: 'Reported', icon: Clock },
  { key: 'matched', label: 'Matched', icon: Sparkles },
  { key: 'verified', label: 'Verified', icon: ShieldCheck },
  { key: 'ready', label: 'Ready for Collection', icon: PackageCheck },
  { key: 'recovered', label: 'Recovered', icon: CheckCircle2 },
] as const

function resolveStepIndex(claimStatus?: string, recoveryStatus?: string): number {
  const rec = (recoveryStatus || '').toLowerCase()
  const claim = (claimStatus || '').toLowerCase()
  if (rec === 'successfully_recovered' || rec === 'closed') return 4
  if (rec === 'ready_for_collection' || rec === 'collection_scheduled') return 3
  if (claim === 'approved') return 2
  if (claim === 'awaiting_administrator_review' || claim === 'awaiting_verification') return 1
  return 0
}

export function ClaimProgressTracker({
  claimStatus,
  recoveryStatus,
}: {
  claimStatus?: string
  recoveryStatus?: string
}) {
  const normalizedClaim = (claimStatus || '').toLowerCase()
  if (normalizedClaim === 'cancelled' || normalizedClaim === 'rejected') {
    return (
      <div
        className="flex items-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
        role="status"
      >
        <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
        <span>
          {normalizedClaim === 'cancelled'
            ? 'This verification session was cancelled before submission.'
            : 'This claim was not approved after verification review.'}
        </span>
      </div>
    )
  }

  const activeIdx = resolveStepIndex(claimStatus, recoveryStatus)
  const pctWidth = `${Math.round((activeIdx / (STEPS.length - 1)) * 100)}%`

  return (
    <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Recovery Timeline
        </p>
        <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
          Stage {activeIdx + 1} of {STEPS.length}: {STEPS[activeIdx].label}
        </span>
      </div>

      <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden" aria-hidden="true">
        <div
          className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all duration-300"
          style={{ width: pctWidth }}
        />
      </div>

      <ol className="grid grid-cols-2 sm:grid-cols-5 gap-2" aria-label="Recovery timeline stages">
        {STEPS.map((step, idx) => {
          const isComplete = idx < activeIdx || (idx === 4 && activeIdx === 4)
          const isCurrent = idx === activeIdx && !isComplete
          const Icon = step.icon
          return (
            <li
              key={step.key}
              className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-all duration-150 ${
                isComplete
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/90 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                  : isCurrent
                    ? 'border-indigo-400 dark:border-indigo-600 bg-indigo-50/90 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200 font-semibold shadow-xs'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-500'
              }`}
            >
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${
                  isComplete
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : isCurrent
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="leading-tight">{step.label}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
