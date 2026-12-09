import React from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Loader2,
  Moon,
  RefreshCw,
  Sparkles,
  Sun,
} from 'lucide-react'
import { useTheme } from '../lib/theme'

export function Card({
  children,
  className = '',
  id,
  hover = false,
}: {
  children: React.ReactNode
  className?: string
  id?: string
  hover?: boolean
}) {
  return (
    <div
      id={id}
      className={`rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-200 ${
        hover
          ? 'hover:-translate-y-0.5 hover:shadow-lg hover:shadow-indigo-500/10 hover:border-indigo-300 dark:hover:border-indigo-500/80'
          : ''
      } ${className}`}
    >
      {children}
    </div>
  )
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'mint' | 'outline' | 'danger' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  ...props
}: ButtonProps) {
  const variants = {
    primary:
      'bg-brand-600 hover:bg-indigo-700 text-white shadow-sm hover:shadow-md hover:shadow-indigo-500/25 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2',
    secondary:
      'bg-midnight-900 hover:bg-midnight-800 text-white dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white shadow-sm hover:shadow-md focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2',
    mint:
      'bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold shadow-sm hover:shadow-md hover:shadow-emerald-500/25 focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2',
    outline:
      'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 hover:border-indigo-400 dark:hover:border-indigo-500 hover:text-indigo-700 dark:hover:text-indigo-300 text-slate-700 dark:text-slate-200 focus-visible:ring-2 focus-visible:ring-indigo-500',
    danger: 'bg-rose-600 hover:bg-rose-700 text-white shadow-sm hover:shadow-md hover:shadow-rose-500/25 focus-visible:ring-2 focus-visible:ring-rose-500',
    ghost: 'hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-indigo-700 dark:hover:text-indigo-300 text-slate-700 dark:text-slate-300 focus-visible:ring-2 focus-visible:ring-indigo-500',
  }
  const sizes = {
    sm: 'h-9 px-3 text-xs',
    md: 'h-10 px-4 text-sm',
    lg: 'h-12 px-5 text-base',
  }

  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-all duration-150 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
}

const STATUS_LABELS: Record<string, string> = {
  reported_lost: 'Reported Lost',
  reported_found: 'Reported Found',
  searching_for_match: 'Reported',
  potential_match_identified: 'Match Found',
  pending_review: 'Match Found',
  awaiting_verification: 'Ownership Verification',
  awaiting_ownership_verification: 'Ownership Verification',
  awaiting_administrator_review: 'Staff Review',
  approved: 'Ready for Collection',
  ready_for_collection: 'Ready for Collection',
  collection_scheduled: 'Pickup Scheduled',
  successfully_recovered: 'Recovered',
  verified: 'Recovered',
  rejected: 'Rejected',
  rejected_claim: 'Rejected',
  closed: 'Closed',
  dismissed: 'Dismissed',
}

export function StatusBadge({ status }: { status: string }) {
  const normalized = (status || '').toLowerCase()
  const label = STATUS_LABELS[normalized] || status.replace(/_/g, ' ')
  let tone = 'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
  let Icon: React.ComponentType<{ className?: string }> = Archive

  if (
    normalized === 'successfully_recovered' ||
    normalized === 'verified' ||
    normalized === 'completed' ||
    normalized === 'active'
  ) {
    tone = 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
    Icon = CheckCircle2
  } else if (
    normalized.includes('strong') ||
    normalized.includes('ready') ||
    normalized.includes('scheduled') ||
    normalized === 'approved' ||
    normalized === 'potential_match_identified' ||
    normalized === 'searching_for_match' ||
    normalized === 'reported_found'
  ) {
    tone = 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800'
    Icon = Sparkles
  } else if (
    normalized.includes('pending') ||
    normalized.includes('awaiting') ||
    normalized.includes('possible') ||
    normalized === 'low_confidence' ||
    normalized === 'degraded'
  ) {
    tone = 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
    Icon = Clock
  } else if (
    normalized === 'reported_lost' ||
    normalized.includes('rejected') ||
    normalized === 'failed' ||
    normalized === 'revoked'
  ) {
    tone = 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
    Icon = AlertCircle
  }

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme()
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
      className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
    >
      {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
    </button>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40 px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 mb-3">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function SkeletonCard() {
  return (
    <div className="animate-pulse rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
      <div className="h-4 w-1/3 rounded bg-slate-200 dark:bg-slate-800" />
      <div className="h-3 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
      <div className="h-8 w-full rounded bg-slate-100 dark:bg-slate-800/60" />
    </div>
  )
}

export function ConfigWarningBanner({
  title,
  message,
}: {
  title: string
  message: string
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-sm text-amber-900 dark:text-amber-200">
      <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
      <div>
        <p className="font-semibold">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed opacity-90">{message}</p>
      </div>
    </div>
  )
}

export function ErrorRetryCard({
  message,
  onRetry,
}: {
  message: string
  onRetry?: () => void
}) {
  return (
    <div
      role="alert"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm text-rose-800 dark:text-rose-200"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
        <div>
          <p className="font-semibold">Unable to load data</p>
          <p className="text-xs opacity-90 mt-0.5">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </Button>
      )}
    </div>
  )
}
