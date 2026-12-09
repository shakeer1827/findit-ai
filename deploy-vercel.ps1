# FindIt AI - One-Command Vercel Production Deploy Script
$ErrorActionPreference = "Stop"

Write-Host "1. Checking Vercel CLI login..." -ForegroundColor Cyan
cmd /c "vercel whoami >nul 2>&1"
if ($LASTEXITCODE -ne 0) {
  Write-Host "Please complete Vercel login in the browser..." -ForegroundColor Yellow
  vercel login
}

Write-Host "2. Linking project 'findit-ai'..." -ForegroundColor Cyan
vercel link --project findit-ai --yes

function Sync-EnvFile {
  param([string]$Path, [string[]]$Keys)
  if (!(Test-Path $Path)) { return }
  $lines = Get-Content $Path
  foreach ($line in $lines) {
    if ($line -match '^\s*#' -or $line -notmatch '=') { continue }
    $parts = $line -split '=', 2
    $key = $parts[0].Trim()
    $val = $parts[1].Trim()
    if ($Keys -contains $key -and $val -ne '') {
      Write-Host "   Setting Vercel env: $key" -ForegroundColor DarkGray
      $val | vercel env add $key production --force | Out-Null
    }
  }
}

Write-Host "3. Syncing environment variables from frontend/.env and backend/.env..." -ForegroundColor Cyan
Sync-EnvFile -Path "frontend\.env" -Keys @("VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY")
Sync-EnvFile -Path "backend\.env" -Keys @(
  "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_JWT_SECRET", "GEMINI_API_KEY", "GEMINI_MODEL",
  "RESEND_API_KEY", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "EMAIL_FROM"
)
"same-origin" | vercel env add VITE_API_BASE_URL production --force | Out-Null

Write-Host "4. Deploying FindIt AI (Frontend + FastAPI Backend) to Vercel Production..." -ForegroundColor Cyan
vercel --prod --yes

Write-Host ""
Write-Host "DONE! Copy the Production URL printed above and add '<URL>/dashboard' to Supabase -> Authentication -> URL Configuration -> Redirect URLs." -ForegroundColor Green
