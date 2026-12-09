import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  Backpack,
  Building2,
  Camera,
  CheckCircle2,
  ChevronDown,
  KeyRound,
  Lock,
  MapPin,
  Mic,
  Network,
  PackageCheck,
  QrCode,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react'
import { api } from '../lib/api'
import type { Institution, PlatformCapabilities } from '../types'
import { BrandLogo } from '../components/BrandLogo'
import { InstallAppButton } from '../components/InstallAppButton'
import { Button, Card, ThemeToggle } from '../components/ui'

const FEATURES = [
  {
    icon: Camera,
    title: 'Visual Attribute Matching',
    desc: 'OpenCLIP & OpenCV analyze uploaded photos alongside colour, brand, and distinguishing marks for transparent similarity estimates.',
  },
  {
    icon: Network,
    title: '5-Agent Recovery Pipeline',
    desc: 'Image, Text, Location, Matching, and Notification agents work in sequence with auditable logs and automatic fallbacks.',
  },
  {
    icon: MapPin,
    title: 'Location & Campus Proximity',
    desc: 'Pin lost or found items on OpenStreetMap so belongings found near the same building, transit bay, or counter rank highest.',
  },
  {
    icon: Mic,
    title: 'Natural Voice Reporting',
    desc: 'Speak naturally to draft a structured report or search query—AI extracts category, colour, brand, and place for your review.',
  },
  {
    icon: QrCode,
    title: 'Cryptographic QR Tags',
    desc: 'Attach tamper-resistant QR stickers to bags, keys, or devices. Finders notify you securely without seeing personal contacts.',
  },
  {
    icon: Building2,
    title: 'Multi-Institution Network',
    desc: 'Connect campuses, hospitals, malls, and transit stations with strict role boundaries and coordinated item handovers.',
  },
]

const TIMELINE_STEPS = [
  { step: 'Reported', detail: 'Lost or found report logged with safe public marks & pin' },
  { step: 'Matched', detail: 'Location proximity + attributes rank candidate matches' },
  { step: 'Verified', detail: 'Claimant proves ownership without exposing PINs or cards' },
  { step: 'Ready for Collection', detail: 'Private collection code & pickup desk unlocked to owner' },
  { step: 'Recovered', detail: 'Owner confirms physical pickup; item archived cleanly' },
]

const FAQS = [
  {
    q: 'Does FindIt AI expose my phone number, email, or exact storage room publicly?',
    a: 'Never. Public search cards redact emails, phone numbers, and PINs automatically. Exact custody rooms, finder notes, and collection codes unlock only to the verified owner and authorized staff.',
  },
  {
    q: 'How does FindIt AI prevent false claims and repeat claims on recovered items?',
    a: 'Claimants answer safe, non-sensitive ownership questions reviewed before pickup approval. Once the owner confirms physical receipt, both report and claim lock permanently unless an admin reopens them with an audit reason.',
  },
  {
    q: 'How are college CCTV cameras, kiosks, and Bluetooth trackers managed?',
    a: 'Hardware integrations stay disabled until College or Institution Management approves a formal access request. Facial recognition is permanently disabled, and simulated modes are explicitly marked.',
  },
  {
    q: 'Are AI match scores treated as proof of ownership?',
    a: 'No. Every score is an explainable similarity estimate showing which signals actually ran. Ownership verification and authorized handover always govern physical return.',
  },
]

export function LandingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0)
  const [institutions, setInstitutions] = useState<Institution[] | null>(null)
  const [capabilities, setCapabilities] = useState<PlatformCapabilities | null>(null)

  useEffect(() => {
    api
      .get<Institution[]>('/api/institutions')
      .then((rows) => setInstitutions(Array.isArray(rows) ? rows : []))
      .catch(() => setInstitutions([]))
    api
      .get<PlatformCapabilities>('/api/auth/capabilities')
      .then((caps) => setCapabilities(caps))
      .catch(() => setCapabilities(null))
  }, [])

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Midnight Anchor Header */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-midnight-950/95 backdrop-blur-md text-slate-100">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link to="/" aria-label="FindIt AI Home">
            <BrandLogo tone="dark" />
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300" aria-label="Landing navigation">
            <a href="#how-it-works" className="hover:text-emerald-300 transition-colors">How It Works</a>
            <a href="#features" className="hover:text-emerald-300 transition-colors">Capabilities</a>
            <a href="#network" className="hover:text-emerald-300 transition-colors">Network</a>
            <a href="#security" className="hover:text-emerald-300 transition-colors">Privacy</a>
            <a href="#faq" className="hover:text-emerald-300 transition-colors">FAQ</a>
          </nav>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <InstallAppButton
              variant="outline"
              size="sm"
              label="Download App"
              hideWhenInstalled
              className="hidden sm:inline-flex border-white/20 bg-white/5 text-slate-200 hover:bg-white/10 hover:text-white hover:border-emerald-400"
            />
            <Link to="/login">
              <Button variant="ghost" size="sm" className="text-slate-200 hover:bg-white/10 hover:text-white">
                Log In
              </Button>
            </Link>
            <Link to="/register">
              <Button variant="mint" size="sm">Get Started</Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Deep Midnight Recovery Network Hero */}
      <section className="relative overflow-hidden bg-midnight-950 text-white border-b border-white/10">
        {/* Subtle Luminous Indigo & Mint Radial Glows + Recovery Network Pin SVG Motif */}
        <div
          className="pointer-events-none absolute -top-32 -left-24 h-96 w-96 rounded-full bg-indigo-600/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-32 right-0 h-96 w-96 rounded-full bg-emerald-500/15 blur-3xl"
          aria-hidden="true"
        />
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
          viewBox="0 0 1200 620"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M140 160 C320 120, 420 260, 620 220 C820 180, 920 340, 1080 260"
            stroke="url(#netGrad)"
            strokeWidth="1.5"
            className="network-line-flow"
          />
          <path
            d="M210 470 C420 360, 560 440, 760 320 C910 230, 1020 420, 1130 430"
            stroke="url(#netGrad2)"
            strokeWidth="1.5"
            className="network-line-flow"
          />
          <circle cx="140" cy="160" r="5" fill="#818CF8" />
          <circle cx="620" cy="220" r="6" fill="#34D399" />
          <circle cx="620" cy="220" r="16" stroke="#34D399" strokeWidth="1.2" className="pin-pulse-ring" />
          <circle cx="1080" cy="260" r="5" fill="#818CF8" />
          <circle cx="760" cy="320" r="5" fill="#34D399" />
          <defs>
            <linearGradient id="netGrad" x1="140" y1="160" x2="1080" y2="260" gradientUnits="userSpaceOnUse">
              <stop stopColor="#6366F1" />
              <stop offset="1" stopColor="#34D399" />
            </linearGradient>
            <linearGradient id="netGrad2" x1="210" y1="470" x2="1130" y2="430" gradientUnits="userSpaceOnUse">
              <stop stopColor="#34D399" />
              <stop offset="1" stopColor="#6366F1" />
            </linearGradient>
          </defs>
        </svg>

        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-14 pb-16 sm:pt-20 sm:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 space-y-6 panel-enter">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-semibold text-emerald-300">
                <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                <span>FindIt AI Recovery Network</span>
              </div>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.35rem] font-extrabold tracking-tight text-white leading-[1.08]">
                Reconnect Lost Belongings{' '}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-300 via-indigo-200 to-emerald-300">
                  With Verified Owners.
                </span>
              </h1>

              <p className="text-base sm:text-lg text-slate-300 max-w-2xl leading-relaxed">
                Report a lost or found item in under a minute. Multi-agent matching, location proximity,
                and privacy-safe ownership verification route belongings back to their owners across campuses and public hubs.
              </p>

              {/* Two Unmistakable Primary Actions */}
              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <Link to="/report-lost">
                  <Button size="lg" className="bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 px-6">
                    <AlertCircle className="h-4 w-4 text-rose-300" />
                    I Lost Something
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link to="/report-found">
                  <Button variant="mint" size="lg" className="px-6">
                    <PackageCheck className="h-4 w-4" />
                    I Found Something
                  </Button>
                </Link>
                <Link to="/search">
                  <Button
                    variant="outline"
                    size="lg"
                    className="border-white/20 bg-white/5 text-slate-100 hover:bg-white/10 hover:text-white hover:border-indigo-400"
                  >
                    <Search className="h-4 w-4" /> Browse Found Items
                  </Button>
                </Link>
                <InstallAppButton
                  variant="outline"
                  size="lg"
                  label="Download App"
                  hideWhenInstalled
                  className="border-emerald-400/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20 hover:text-white hover:border-emerald-400"
                />
              </div>

              {/* Subtle Item Motif Strip */}
              <div className="flex flex-wrap items-center gap-5 pt-4 border-t border-white/10 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5 text-indigo-300" /> Phones &amp; Tech
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Backpack className="h-3.5 w-3.5 text-emerald-300" /> Bags &amp; IDs
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-indigo-300" /> Keys &amp; Wallets
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Private contacts hidden until verified
                </span>
              </div>
            </div>

            {/* Real-Data Live Network Activity & Recovery Journey Card */}
            <div className="lg:col-span-5 panel-enter">
              <div className="rounded-2xl border border-white/15 bg-midnight-900/90 p-5 sm:p-6 shadow-2xl space-y-5">
                <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="pin-pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
                    </span>
                    <span className="text-sm font-bold text-white">Live Recovery Network</span>
                  </div>
                  <span className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-200">
                    {institutions === null
                      ? 'Checking hubs…'
                      : `${institutions.length} Verified Hub${institutions.length === 1 ? '' : 's'}`}
                  </span>
                </div>

                {/* Real Verified Institutions Connected */}
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Connected Institutions &amp; Runtime Status
                  </p>
                  {institutions === null ? (
                    <div className="h-14 rounded-xl bg-white/5 animate-pulse" />
                  ) : institutions.length === 0 ? (
                    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-slate-300">
                      Sign in or register a verified campus desk to connect your institution node.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {institutions.slice(0, 4).map((inst) => (
                        <span
                          key={inst.id}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-200"
                        >
                          <MapPin className="h-3 w-3 text-emerald-400" />
                          <span>{inst.name}</span>
                        </span>
                      ))}
                      {institutions.length > 4 && (
                        <span className="inline-flex items-center rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-indigo-300">
                          +{institutions.length - 4} more
                        </span>
                      )}
                    </div>
                  )}

                  {capabilities && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                      <span className="inline-flex items-center gap-1 rounded-md bg-white/5 px-2 py-1 text-slate-300 border border-white/10">
                        <Sparkles className="h-3 w-3 text-indigo-400" />
                        Vision: {capabilities.image_ai.openclip_available ? 'OpenCLIP' : capabilities.image_ai.gemini_vision_available ? 'Gemini + OpenCV' : 'OpenCV Histogram'}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-white/5 px-2 py-1 text-slate-300 border border-white/10">
                        <Lock className="h-3 w-3 text-emerald-400" />
                        {capabilities.supabase_configured ? 'RLS Auth Connected' : 'Local Check Mode'}
                      </span>
                    </div>
                  )}
                </div>

                {/* 5-Stage Recovery Journey */}
                <div className="space-y-2 pt-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    End-to-End Recovery Journey
                  </p>
                  <ol className="space-y-2">
                    {TIMELINE_STEPS.map((row, idx) => (
                      <li
                        key={row.step}
                        className="flex items-start gap-2.5 rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2.5"
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-[11px] font-bold text-emerald-300 border border-emerald-400/30 mt-0.5">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">{row.step}</p>
                          <p className="text-[11px] text-slate-400 leading-snug">{row.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works — Clean Light Surface */}
      <section id="how-it-works" className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <span className="text-xs font-bold uppercase tracking-wider text-brand-600 dark:text-indigo-400">
              Guided Recovery Flow
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold mt-1">How It Works</h2>
            <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-400">
              From reporting an item in seconds to verified handover and one-click recovery confirmation.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              { n: '01', title: 'Report & Pin Location', desc: 'Log lost or found belongings via form, voice, QR scan, or kiosk terminal with campus map pin.' },
              { n: '02', title: 'Explainable Matching', desc: 'Image, Text, and Location agents score candidate matches with clear model attribution.' },
              { n: '03', title: 'Verify Ownership Privately', desc: 'Answer non-sensitive checks; contact details, pickup codes, and storage desks stay hidden until authorized.' },
              { n: '04', title: 'Collect & Confirm Recovery', desc: 'Pick up at a safe desk or meetup point, tap Mark as Recovered, and lock the item permanently.' },
            ].map((item) => (
              <Card key={item.n} hover className="p-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-brand-600 dark:text-indigo-400">STEP {item.n}</span>
                  <MapPin className="h-4 w-4 text-emerald-500" />
                </div>
                <h3 className="text-base font-bold">{item.title}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{item.desc}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* AI-Powered Network Features */}
      <section id="features" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
        <div className="max-w-2xl mb-10">
          <span className="text-xs font-bold uppercase tracking-wider text-brand-600 dark:text-indigo-400">
            Platform Architecture
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold mt-1">Built for Trustworthy Scale</h2>
          <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-400">
            Designed for universities, schools, malls, hospitals, airports, and transit hubs.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {FEATURES.map((f) => {
            const Icon = f.icon
            return (
              <Card key={f.title} hover className="p-6 space-y-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-brand-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900/60">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="text-base font-bold">{f.title}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{f.desc}</p>
              </Card>
            )
          })}
        </div>
      </section>

      {/* Multi-Institution & Privacy Protection */}
      <section id="network" className="border-y border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-2 gap-8">
          <Card className="p-6 space-y-3">
            <div className="flex items-center gap-2 text-brand-600 dark:text-indigo-400 font-semibold text-sm">
              <Building2 className="h-4 w-4" />
              Multi-Institution Network
            </div>
            <h3 className="text-xl font-bold">Connected Campuses &amp; Public Hubs</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              A student visiting another campus or transit hub can recover belongings across participating institutions.
              Strict role isolation lets each institution control visibility, approvals, and transfers.
            </p>
            <div className="pt-1 flex flex-wrap gap-4">
              <Link to="/kiosk-mode" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 dark:text-indigo-400 hover:underline">
                Launch Fullscreen Smart Kiosk <ArrowRight className="h-4 w-4" />
              </Link>
              <Link to="/qr-scan" className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
                Scan QR Tag <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </Card>

          <Card id="security" className="p-6 space-y-3 border-emerald-200/80 dark:border-emerald-900/60">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
              <Lock className="h-4 w-4" />
              Privacy Protection by Default
            </div>
            <h3 className="text-xl font-bold">Protected Before &amp; After Verification</h3>
            <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                Emails, phone numbers, PINs, and card digits are scrubbed automatically on submit &amp; retrieval.
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                Finder names, storage rooms, and collection codes remain hidden until claim verification passes.
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                Zero facial recognition on CCTV feeds; GPS, camera, and mic prompt only on your explicit action.
              </li>
            </ul>
          </Card>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-16">
        <h2 className="text-2xl sm:text-3xl font-extrabold text-center mb-8">Frequently Asked Questions</h2>
        <div className="space-y-3">
          {FAQS.map((item, idx) => (
            <Card key={item.q} className="overflow-hidden">
              <button
                type="button"
                aria-expanded={openFaq === idx}
                onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                className="flex w-full items-center justify-between px-5 py-4 text-left text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <span>{item.q}</span>
                <ChevronDown className={`h-4 w-4 shrink-0 transition-transform duration-150 ${openFaq === idx ? 'rotate-180' : ''}`} />
              </button>
              {openFaq === idx && (
                <div className="panel-enter px-5 pb-4 text-sm text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-3">
                  {item.a}
                </div>
              )}
            </Card>
          ))}
        </div>
      </section>

      {/* Midnight Footer */}
      <footer className="border-t border-white/10 bg-midnight-950 text-slate-300 py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <BrandLogo tone="dark" />
          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-400">
            <Link to="/privacy" className="hover:text-emerald-300 transition-colors">Privacy Policy</Link>
            <Link to="/terms" className="hover:text-emerald-300 transition-colors">Terms &amp; Conditions</Link>
            <Link to="/help" className="hover:text-emerald-300 transition-colors">Help &amp; Support</Link>
            <Link to="/qr-scan" className="hover:text-emerald-300 transition-colors">Scan QR Tag</Link>
            <Link to="/kiosk-mode" className="hover:text-emerald-300 transition-colors">Kiosk Mode</Link>
            <InstallAppButton
              variant="ghost"
              size="sm"
              label="Download App"
              className="text-emerald-300 hover:bg-white/10 hover:text-emerald-200"
            />
          </div>
          <p className="text-xs text-slate-500">&copy; {new Date().getFullYear()} FindIt AI Recovery Network</p>
        </div>
      </footer>
    </div>
  )
}
