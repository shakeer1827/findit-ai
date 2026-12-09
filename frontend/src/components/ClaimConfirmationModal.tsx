import { useEffect } from 'react'
import { AlertTriangle, ShieldCheck, X } from 'lucide-react'
import { Button, Card } from './ui'

export function ClaimConfirmationModal({
  open,
  itemName,
  itemCode,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean
  itemName: string
  itemCode?: string
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, loading, onCancel])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="claim-confirm-title"
    >
      <Card className="w-full max-w-md p-6 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 id="claim-confirm-title" className="text-base font-bold">
                Start Ownership Verification?
              </h2>
              <p className="text-xs text-slate-500">
                {itemName} {itemCode ? `(${itemCode})` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            aria-label="Close confirmation dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          <p>
            Starting verification creates a claim session and opens a short questionnaire about non-sensitive details (such as brand, marks, wallpaper style, or where it was lost).
          </p>
          <p>
            You can cancel an unsubmitted session at any time before submitting your answers.
          </p>
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              <strong>Safety Reminder:</strong> Never enter passwords, device PIN digits, or full payment/government ID numbers. Those values are never needed or stored.
            </span>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button type="button" onClick={onConfirm} loading={loading}>
            Start Verification Session
          </Button>
        </div>
      </Card>
    </div>
  )
}
