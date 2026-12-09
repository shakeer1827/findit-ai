import { CheckCircle2, Download } from 'lucide-react'
import { usePwa } from '../lib/pwa'
import { Button } from './ui'

export function InstallAppButton({
  variant = 'outline',
  size = 'sm',
  label = 'Download App',
  hideWhenInstalled = false,
  className = '',
}: {
  variant?: 'primary' | 'secondary' | 'mint' | 'outline' | 'danger' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
  label?: string
  hideWhenInstalled?: boolean
  className?: string
}) {
  const { isInstalled, triggerInstall } = usePwa()

  if (hideWhenInstalled && isInstalled) return null

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      onClick={triggerInstall}
      className={className}
      aria-label={isInstalled ? 'FindIt AI app installed' : `${label} for your device`}
    >
      {isInstalled ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <Download className="h-4 w-4" />}
      <span>{isInstalled ? 'App Installed' : label}</span>
    </Button>
  )
}
