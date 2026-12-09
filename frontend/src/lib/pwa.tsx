import React, { createContext, useContext, useEffect, useState } from 'react'
import { CheckCircle2, Download, Monitor, Share, Smartphone, X } from 'lucide-react'
import { Button, Card } from '../components/ui'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

interface PwaContextValue {
  canNativePrompt: boolean
  isInstalled: boolean
  isIos: boolean
  triggerInstall: () => Promise<void>
  openGuide: () => void
}

const PwaContext = createContext<PwaContextValue>({
  canNativePrompt: false,
  isInstalled: false,
  isIos: false,
  triggerInstall: async () => {},
  openGuide: () => {},
})

export function usePwa() {
  return useContext(PwaContext)
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return window.matchMedia?.('(display-mode: standalone)').matches === true || nav.standalone === true
}

function detectIos(): boolean {
  if (typeof window === 'undefined') return false
  return /iPhone|iPad|iPod/i.test(window.navigator.userAgent || '')
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isInstalled, setIsInstalled] = useState<boolean>(detectStandalone)
  const [showGuide, setShowGuide] = useState(false)
  const isIos = detectIos()

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
    }
    const handleInstalled = () => {
      setDeferredPrompt(null)
      setIsInstalled(true)
      setShowGuide(false)
    }
    const media = window.matchMedia?.('(display-mode: standalone)')
    const handleDisplayChange = () => setIsInstalled(detectStandalone())

    window.addEventListener('beforeinstallprompt', handleBeforeInstall)
    window.addEventListener('appinstalled', handleInstalled)
    media?.addEventListener?.('change', handleDisplayChange)

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall)
      window.removeEventListener('appinstalled', handleInstalled)
      media?.removeEventListener?.('change', handleDisplayChange)
    }
  }, [])

  useEffect(() => {
    if (!showGuide) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showGuide])

  const triggerInstall = async () => {
    if (isInstalled) {
      setShowGuide(true)
      return
    }
    if (deferredPrompt) {
      await deferredPrompt.prompt()
      const choice = await deferredPrompt.userChoice.catch(() => ({ outcome: 'dismissed' as const }))
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null)
        setIsInstalled(true)
        return
      }
    }
    setShowGuide(true)
  }

  return (
    <PwaContext.Provider
      value={{
        canNativePrompt: Boolean(deferredPrompt),
        isInstalled,
        isIos,
        triggerInstall,
        openGuide: () => setShowGuide(true),
      }}
    >
      {children}

      {showGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-midnight-950/75 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-app-title"
        >
          <Card className="w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-midnight-950 text-emerald-400">
                  <Download className="h-4 w-4" />
                </div>
                <div>
                  <h2 id="install-app-title" className="text-base font-bold">
                    Install FindIt AI on Device
                  </h2>
                  <p className="text-xs text-slate-500">Works like a native app on Android, iPhone, Windows &amp; Mac</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isInstalled ? (
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-4 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                <span>FindIt AI is already installed and running as a standalone app on this device.</span>
              </div>
            ) : (
              <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
                {isIos ? (
                  <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/30 p-3.5 space-y-1.5">
                    <p className="font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                      <Share className="h-3.5 w-3.5" /> iPhone &amp; iPad (Safari)
                    </p>
                    <ol className="list-decimal list-inside space-y-1">
                      <li>Tap the <strong>Share</strong> icon in Safari&apos;s bottom or top bar.</li>
                      <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                      <li>Tap <strong>Add</strong> — FindIt AI will appear as an app icon on your Home Screen.</li>
                    </ol>
                  </div>
                ) : (
                  <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/30 p-3.5 space-y-1.5">
                    <p className="font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                      <Smartphone className="h-3.5 w-3.5" /> Android (Chrome / Edge)
                    </p>
                    <ol className="list-decimal list-inside space-y-1">
                      <li>Open the browser <strong>Menu (&#8942;)</strong> at the top-right.</li>
                      <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                      <li>Confirm <strong>Install</strong> to add FindIt AI to your phone apps.</li>
                    </ol>
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3.5 space-y-1.5">
                  <p className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Monitor className="h-3.5 w-3.5" /> Windows &amp; Mac Desktop (Chrome / Edge)
                  </p>
                  <p>
                    Click the <strong>Install FindIt AI</strong> icon in the right side of the browser address bar (or browser Menu → <em>Save &amp; Share / Apps → Install FindIt AI</em>).
                  </p>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <Button type="button" size="sm" onClick={() => setShowGuide(false)}>
                Got it
              </Button>
            </div>
          </Card>
        </div>
      )}
    </PwaContext.Provider>
  )
}
