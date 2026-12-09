import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Mail } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useToast } from '../lib/toast'
import { AuthShell } from '../components/AuthShell'
import { Button, Card } from '../components/ui'

export function ForgotPasswordPage() {
  const { showToast } = useToast()
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg('')
    if (!supabase) {
      setErrorMsg('Supabase is not configured yet.')
      return
    }
    setLoading(true)
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/login`,
    })
    setLoading(false)
    if (error) {
      setErrorMsg(error.message)
      return
    }
    setSent(true)
    showToast('Password recovery email sent', 'success')
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your account email and we will send a secure password recovery link."
      maxWidth="max-w-md"
    >
      <Card className="p-6 space-y-4 shadow-md">
          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-800 p-3 text-xs text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {sent ? (
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-4 text-sm text-emerald-800 dark:text-emerald-200">
              Recovery link dispatched to <strong>{email}</strong>. Check your inbox and spam folder.
            </div>
          ) : (
            <form onSubmit={handleReset} className="space-y-4">
              <div>
                <label htmlFor="reset-email" className="block text-sm font-medium mb-1">Email Address</label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    id="reset-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@university.edu"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>
              <Button type="submit" loading={loading} className="w-full" size="lg">
                Send Recovery Link
              </Button>
            </form>
          )}

          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 dark:text-indigo-400 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
          </Link>
        </Card>
      </AuthShell>
  )
}
