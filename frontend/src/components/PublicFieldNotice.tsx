import { AlertCircle } from 'lucide-react'

export function PublicFieldNotice({
  text = 'Public listing notice: Description and distinguishing marks may be visible to searchers to identify the item. Never enter passwords, PINs, lock codes, emails, phone numbers, or full ID/card numbers.',
}: {
  text?: string
}) {
  return (
    <p
      role="note"
      className="flex items-start gap-2 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/80 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed"
    >
      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
      <span>{text}</span>
    </p>
  )
}
