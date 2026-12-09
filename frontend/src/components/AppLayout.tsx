import React, { useEffect, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import {
  Bell,
  Bluetooth,
  Building2,
  Camera,
  CheckCircle2,
  FileText,
  HelpCircle,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Mic,
  MonitorSmartphone,
  PackageCheck,
  QrCode,
  ScanLine,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api } from '../lib/api'
import { BrandLogo } from './BrandLogo'
import { InstallAppButton } from './InstallAppButton'
import { ThemeToggle } from './ui'

interface NavItem {
  label: string
  to: string
  icon: React.ComponentType<{ className?: string }>
  roles?: string[]
}

const NAV_SECTIONS: { heading: string; items: NavItem[] }[] = [
  {
    heading: 'Core Workspace',
    items: [
      { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
      { label: 'Report Lost Item', to: '/report-lost', icon: FileText },
      { label: 'Report Found Item', to: '/report-found', icon: PackageCheck },
      { label: 'Smart Search', to: '/search', icon: Search },
      { label: 'My Reports', to: '/my-reports', icon: History },
    ],
  },
  {
    heading: 'AI & Intelligence',
    items: [
      { label: 'Potential Matches', to: '/matches', icon: Sparkles },
      { label: 'AI Image Matching', to: '/image-matching', icon: Camera },
      { label: 'Voice Reporting', to: '/voice-report', icon: Mic },
      { label: 'Interactive Map', to: '/map', icon: MapPin },
      { label: 'Ownership Verification', to: '/verification', icon: ShieldCheck },
      { label: 'Recovery History', to: '/recovery', icon: CheckCircle2 },
    ],
  },
  {
    heading: 'Smart Ecosystem',
    items: [
      { label: 'QR Registration', to: '/qr-register', icon: QrCode },
      { label: 'QR Scanner', to: '/qr-scan', icon: ScanLine },
      { label: 'Bluetooth Trackers', to: '/bluetooth', icon: Bluetooth },
      { label: 'CCTV Management', to: '/cctv', icon: Camera },
      { label: 'Smart Kiosk', to: '/kiosk', icon: MonitorSmartphone },
      { label: 'Institution Network', to: '/institutions', icon: Building2 },
    ],
  },
  {
    heading: 'Management & Account',
    items: [
      { label: 'Institution Dashboard', to: '/institution-dashboard', icon: Building2, roles: ['institution_admin', 'super_admin'] },
      { label: 'Admin Dashboard', to: '/admin', icon: ShieldCheck, roles: ['institution_admin', 'super_admin'] },
      { label: 'Notifications', to: '/notifications', icon: Bell },
      { label: 'Profile', to: '/profile', icon: User },
      { label: 'Settings', to: '/settings', icon: Settings },
      { label: 'Help & Support', to: '/help', icon: HelpCircle },
    ],
  },
]

export function AppLayout({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle?: string
  children: React.ReactNode
}) {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)

  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  useEffect(() => {
    const refreshNotifs = () => {
      api
        .get<{ unread_count: number }>('/api/notifications')
        .then((res) => setUnreadCount(res.unread_count || 0))
        .catch(() => {})
    }
    refreshNotifs()
    window.addEventListener('findit-notifications-updated', refreshNotifs)
    return () => window.removeEventListener('findit-notifications-updated', refreshNotifs)
  }, [])

  const handleLogout = async () => {
    await signOut()
    navigate('/login')
  }

  const filterByRole = (items: NavItem[]) =>
    items.filter((i) => !i.roles || (profile && i.roles.includes(profile.role)))

  const SidebarContent = (
    <div className="flex h-full flex-col justify-between bg-midnight-900 text-slate-200">
      <div className="space-y-6 overflow-y-auto px-3 py-4">
        <div className="px-2">
          <Link to="/dashboard" onClick={() => setMobileOpen(false)}>
            <BrandLogo tone="dark" />
          </Link>
        </div>

        <nav className="space-y-5" aria-label="Main navigation">
          {NAV_SECTIONS.map((sec) => {
            const visible = filterByRole(sec.items)
            if (visible.length === 0) return null
            return (
              <div key={sec.heading}>
                <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {sec.heading}
                </p>
                <div className="space-y-0.5">
                  {visible.map((item) => {
                    const Icon = item.icon
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        onClick={() => setMobileOpen(false)}
                        className={({ isActive }) =>
                          `flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-150 ${
                            isActive
                              ? 'bg-indigo-500/20 text-white border-l-2 border-emerald-400 shadow-xs'
                              : 'text-slate-300 hover:bg-white/[0.06] hover:text-white hover:translate-x-0.5'
                          }`
                        }
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.to === '/notifications' && unreadCount > 0 && (
                          <span className="rounded-full bg-emerald-500 px-1.5 py-0.2 text-[10px] font-bold text-slate-950">
                            {unreadCount > 9 ? '9+' : unreadCount}
                          </span>
                        )}
                      </NavLink>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </nav>
      </div>

      <div className="border-t border-white/10 p-3 space-y-2 bg-midnight-950/60">
        <InstallAppButton
          variant="outline"
          size="sm"
          label="Download App"
          hideWhenInstalled
          className="w-full border-emerald-400/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 hover:text-white hover:border-emerald-400"
        />
        <div className="flex items-center gap-2.5 rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-emerald-500 text-xs font-bold text-white">
            {(profile?.full_name || 'U').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white">
              {profile?.full_name || 'Signed in User'}
            </p>
            <p className="truncate text-[11px] capitalize text-slate-400">
              {(profile?.role || 'student_user').replace(/_/g, ' ')}
            </p>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 transition-colors"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-xl focus:bg-brand-600 focus:px-3.5 focus:py-2 focus:text-xs focus:font-bold focus:text-white"
      >
        Skip to main content
      </a>
      {/* Desktop Sidebar (1024px+) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-white/10 bg-midnight-900">
        {SidebarContent}
      </aside>

      {/* Mobile & Tablet Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-midnight-950/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-midnight-900 border-r border-white/10">
            <button
              onClick={() => setMobileOpen(false)}
              aria-label="Close menu"
              className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-300 hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                aria-expanded={mobileOpen}
                className="lg:hidden inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                  {title}
                </h1>
                {subtitle && (
                  <p className="hidden sm:block truncate text-xs text-slate-500 dark:text-slate-400">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <InstallAppButton
                variant="outline"
                size="sm"
                label="Download App"
                hideWhenInstalled
                className="hidden sm:inline-flex"
              />
              <Link
                to="/search"
                className="hidden md:inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Search className="h-3.5 w-3.5" />
                Quick Search
              </Link>
              <ThemeToggle />
              <Link
                to="/notifications"
                aria-label="Notifications"
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </Link>
            </div>
          </div>
        </header>

        <main id="main-content" className="panel-enter flex-1 px-4 py-6 sm:px-6 lg:px-8 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
          {children}
        </main>

        {/* Mobile Bottom Navigation (< 768px) */}
        <nav
          aria-label="Mobile bottom navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-midnight-950/95 backdrop-blur px-2 py-1.5 flex items-center justify-around"
        >
          {[
            { label: 'Home', to: '/dashboard', icon: LayoutDashboard },
            { label: 'Search', to: '/search', icon: Search },
            { label: 'Lost', to: '/report-lost', icon: FileText },
            { label: 'Matches', to: '/matches', icon: Sparkles },
            { label: 'QR Scan', to: '/qr-scan', icon: ScanLine },
          ].map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                    isActive
                      ? 'text-emerald-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </NavLink>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
