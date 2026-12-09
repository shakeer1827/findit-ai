import React from 'react'
import { Link } from 'react-router-dom'
import { Lock, MapPin, ShieldCheck } from 'lucide-react'
import { BrandLogo } from './BrandLogo'
import { ThemeToggle } from './ui'

export function AuthShell({
  title,
  subtitle,
  maxWidth = 'max-w-md',
  children,
}: {
  title: string
  subtitle: string
  maxWidth?: 'max-w-md' | 'max-w-lg'
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-slate-50 dark:bg-slate-950">
      {/* Desktop Midnight Network Panel */}
      <div className="hidden lg:flex lg:col-span-5 relative overflow-hidden bg-midnight-950 text-white p-10 flex-col justify-between border-r border-white/10">
        <div
          className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-indigo-600/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 right-0 h-80 w-80 rounded-full bg-emerald-500/15 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10">
          <Link to="/" aria-label="Return to FindIt AI Home">
            <BrandLogo tone="dark" />
          </Link>
        </div>

        <div className="relative z-10 space-y-6 my-auto py-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
            <MapPin className="h-3.5 w-3.5 text-emerald-400" />
            Verified Campus &amp; Hub Network
          </div>
          <h2 className="font-display text-3xl font-extrabold leading-tight">
            Trusted recovery for every lost item.
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed max-w-sm">
            Track reports across participating institutions with transparent AI similarity estimates, private verification checks, and safe desk collection.
          </p>
          <div className="space-y-3 pt-2 text-xs text-slate-300">
            <div className="flex items-start gap-2.5">
              <Lock className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>Private emails, phone numbers, and exact desk codes never appear on public search cards.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
              <span>One-click owner confirmation archives recoveries permanently to block false repeat claims.</span>
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-slate-500">
          &copy; {new Date().getFullYear()} FindIt AI Recovery Network
        </p>
      </div>

      {/* Form Surface */}
      <div className="lg:col-span-7 relative flex flex-col justify-center px-4 py-10 sm:px-8">
        <div className="absolute top-4 right-4 flex items-center gap-2">
          <ThemeToggle />
        </div>

        <div className={`mx-auto w-full ${maxWidth} space-y-6 panel-enter`}>
          <div className="flex flex-col items-center lg:items-start text-center lg:text-left space-y-1.5">
            <div className="lg:hidden mb-2">
              <Link to="/">
                <BrandLogo />
              </Link>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">{title}</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>
          </div>

          {children}
        </div>
      </div>
    </div>
  )
}
