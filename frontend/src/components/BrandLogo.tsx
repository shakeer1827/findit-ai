export function BrandLogo({
  compact = false,
  tone = 'auto',
}: {
  compact?: boolean
  tone?: 'auto' | 'light' | 'dark'
}) {
  const titleColor =
    tone === 'dark'
      ? 'text-white'
      : tone === 'light'
        ? 'text-slate-900'
        : 'text-slate-900 dark:text-white'
  const subColor =
    tone === 'dark'
      ? 'text-emerald-300/90'
      : tone === 'light'
        ? 'text-slate-500'
        : 'text-slate-500 dark:text-slate-400'

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-brand-600 to-slate-900 text-white shadow-sm ring-1 ring-white/15">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M12 21s-6-5.2-6-10.2A6 6 0 0 1 18 10.8C18 15.8 12 21 12 21Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="10.5" r="2.2" fill="#34D399" />
          <path d="M5 5.5 7.5 7.5M19 5.5 16.5 7.5" stroke="#A5B4FC" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </div>
      {!compact && (
        <div className="leading-tight">
          <span className={`font-display text-lg font-extrabold tracking-tight ${titleColor}`}>
            FindIt <span className="text-indigo-400">AI</span>
          </span>
          <p className={`text-[10px] font-semibold uppercase tracking-[0.14em] ${subColor}`}>
            Recovery Network
          </p>
        </div>
      )}
    </div>
  )
}
