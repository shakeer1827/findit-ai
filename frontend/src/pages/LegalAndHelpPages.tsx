import { Link } from 'react-router-dom'
import { HelpCircle, Lock, ShieldCheck } from 'lucide-react'
import { BrandLogo } from '../components/BrandLogo'
import { Card } from '../components/ui'

function PublicDocLayout({
  title,
  icon: Icon,
  children,
}: {
  title: string
  icon: React.ComponentType<{ className?: string }>
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-4">
        <div className="mx-auto max-w-4xl flex items-center justify-between">
          <Link to="/"><BrandLogo /></Link>
          <Link to="/dashboard" className="text-sm font-medium text-brand-600 dark:text-indigo-400 hover:underline">
            Go to App
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-10">
        <Card className="p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-2.5 border-b border-slate-200 dark:border-slate-800 pb-4">
            <Icon className="h-6 w-6 text-brand-600 dark:text-indigo-400" />
            <h1 className="text-2xl font-bold">{title}</h1>
          </div>
          <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {children}
          </div>
        </Card>
      </main>
    </div>
  )
}

export function PrivacyPolicyPage() {
  return (
    <PublicDocLayout title="Privacy Policy" icon={Lock}>
      <p><strong>1. Automatic Redaction &amp; Server-Side Isolation:</strong> FindIt AI never displays finder names, personal emails, phone numbers, exact security storage rooms, or private verification answers on public search cards, maps, AI match previews, or QR recovery pages. Any accidentally typed emails, phone digits, PINs, passwords, or payment/ID card sequences are scrubbed from public text on both submission and API retrieval.</p>
      <p><strong>2. Gated Handoff &amp; Moderated Messaging:</strong> Specific handoff coordinates, storage desks, and collection codes are revealed only after an owner submits verification answers and receives claim approval or administrator authorization. Direct contact between owners and finders uses our moderated, privacy-preserving claim chat—personal numbers are never shared.</p>
      <p><strong>3. Location, Camera &amp; Microphone Permissions:</strong> Browser GPS, camera, and microphone prompts are requested only when you explicitly click a location, QR scan, photo upload, or voice capture button. We never track users continuously in the background.</p>
      <p><strong>4. QR Codes &amp; Security Governance:</strong> QR stickers use unpredictable cryptographic tokens rather than user identifiers. CCTV unattended-object detection prohibits facial recognition and requires institutional administrator authorization before activation.</p>
    </PublicDocLayout>
  )
}

export function TermsPage() {
  return (
    <PublicDocLayout title="Terms & Conditions" icon={ShieldCheck}>
      <p><strong>1. Authorized Use:</strong> FindIt AI assists individuals and participating institutions in recovering lost belongings safely. You must never submit passwords, screen-lock PINs, or full government/payment card numbers in any public field.</p>
      <p><strong>2. Truthful Reporting &amp; Duplicate Prevention:</strong> Submitting false reports, attempting duplicate claims on another owner&apos;s item, or claiming already-recovered belongings is blocked and logged in security audit trails.</p>
      <p><strong>3. AI Scores Are Estimates Only:</strong> AI visual and text scores indicate estimated similarity based on available models—they never prove ownership on their own. Ownership verification and authorized handover confirmation govern every recovery.</p>
    </PublicDocLayout>
  )
}

export function HelpSupportPage() {
  return (
    <PublicDocLayout title="Help & Support" icon={HelpCircle}>
      <p><strong>Reporting a Lost or Found Item:</strong> Keep public descriptions helpful for visual identification (colour, brand, safe marks) without typing phone numbers, emails, or unlock PINs. Private ownership clues stay restricted for claim verification.</p>
      <p><strong>Claiming &amp; Confirming Physical Recovery:</strong> When your ownership claim reaches <em>Ready for Collection</em>, view your private pickup code in <em>Ownership Verification</em> or <em>Recovery History</em>, collect your item, and click <em>Mark as Recovered</em> to archive the case and prevent repeat claims.</p>
      <p><strong>Viewing Past Closed Cases:</strong> Recovered items are hidden from active search and match queues by default. Enable <em>Include recovered &amp; closed items</em> in Smart Search to view archived records.</p>
    </PublicDocLayout>
  )
}
