import React, { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Building2, CheckCircle2, Eye, EyeOff, Lock, Mail, Phone, User } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'
import type { Institution } from '../types'
import { AuthShell } from '../components/AuthShell'
import { Button, Card, ConfigWarningBanner } from '../components/ui'

export function RegisterPage() {
  const { supabaseReady } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()

  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [institutionId, setInstitutionId] = useState('')
  const [role, setRole] = useState<'student_user' | 'finder'>('student_user')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [loading, setLoading] = useState(false)
  const [resending, setResending] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [pendingEmail, setPendingEmail] = useState('')

  useEffect(() => {
    api
      .get<Institution[]>('/api/institutions')
      .then((rows) => {
        if (Array.isArray(rows)) {
          setInstitutions(rows)
          if (rows.length > 0) setInstitutionId(rows[0].id)
        }
      })
      .catch(async () => {
        if (supabase) {
          const { data } = await supabase.from('institutions').select('*').eq('is_verified', true).order('name')
          if (Array.isArray(data) && data.length > 0) {
            setInstitutions(data as Institution[])
            setInstitutionId(data[0].id)
          }
        }
      })
  }, [])

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg('')
    if (!supabase) {
      setErrorMsg('Supabase is not configured yet. Configure frontend/.env first.')
      return
    }
    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.')
      return
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.')
      return
    }
    if (!acceptedTerms) {
      setErrorMsg('Please accept the Terms & Conditions and Privacy Policy.')
      return
    }

    setLoading(true)
    try {
      const cleanEmail = email.trim()
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/login`,
          data: {
            full_name: fullName.trim(),
            phone: phone.trim(),
            institution_id: institutionId || null,
            role,
          },
        },
      })

      if (error) {
        if (error.message.toLowerCase().includes('rate limit')) {
          setErrorMsg(
            'Email sending rate limit reached on Supabase free tier. Wait a few minutes, or disable "Confirm email" in Supabase -> Authentication -> Providers -> Email for instant signup.',
          )
        } else {
          setErrorMsg(error.message)
        }
        return
      }

      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setErrorMsg('An account with this email already exists. Please sign in or reset your password.')
        return
      }

      if (data.session) {
        showToast('Account created and signed in!', 'success')
        navigate('/dashboard')
      } else {
        setPendingEmail(cleanEmail)
        showToast('Account created! Please verify your email to sign in.', 'success')
      }
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Unable to create account right now.')
    } finally {
      setLoading(false)
    }
  }

  const handleResend = async () => {
    if (!supabase || !pendingEmail) return
    setResending(true)
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: pendingEmail,
        options: { emailRedirectTo: `${window.location.origin}/login` },
      })
      if (error) {
        showToast(error.message, 'error')
      } else {
        showToast(`Verification email re-sent to ${pendingEmail}`, 'success')
      }
    } finally {
      setResending(false)
    }
  }

  return (
    <AuthShell
      title="Create your FindIt AI account"
      subtitle="Join your institution's verified lost & found recovery network."
      maxWidth="max-w-lg"
    >
      {!supabaseReady && (
        <ConfigWarningBanner
          title="Supabase Environment Not Connected"
          message="Configure frontend/.env with your Supabase URL and Anon Key before creating accounts."
        />
      )}

      <Card className="p-6 sm:p-7 space-y-4 shadow-md">
          {pendingEmail ? (
            <div className="space-y-4 text-center py-2">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-bold">Account Created — Verify Your Email</h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                We sent a confirmation link to <strong>{pendingEmail}</strong>. Check your inbox and spam folder, click the link, and then sign in.
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
                <Button onClick={() => navigate('/login')}>Go to Sign In</Button>
                <Button variant="outline" loading={resending} onClick={handleResend}>
                  Resend Confirmation Email
                </Button>
              </div>
            </div>
          ) : (
            <>
              {errorMsg && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs font-medium text-rose-700 dark:text-rose-300">
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleRegister} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-name" className="block text-sm font-medium mb-1">Full Name</label>
                    <div className="relative">
                      <User className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        id="reg-name"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Alex Sharma"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2.5 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-phone" className="block text-sm font-medium mb-1">Phone (Optional)</label>
                    <div className="relative">
                      <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        id="reg-phone"
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98XXXXXXXX"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-email" className="block text-sm font-medium mb-1">Email Address</label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      id="reg-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="student@college.edu"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2.5 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-inst" className="block text-sm font-medium mb-1">Institution / Venue</label>
                    <div className="relative">
                      <Building2 className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                      <select
                        id="reg-inst"
                        value={institutionId}
                        onChange={(e) => setInstitutionId(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2.5 text-sm"
                      >
                        {institutions.length === 0 && <option value="">Select Institution (Optional)</option>}
                        {institutions.map((inst) => (
                          <option key={inst.id} value={inst.id}>
                            {inst.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-role" className="block text-sm font-medium mb-1">Primary Role</label>
                    <select
                      id="reg-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value as 'student_user' | 'finder')}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm"
                    >
                      <option value="student_user">Student / Individual User</option>
                      <option value="finder">Campus / Venue Finder</option>
                    </select>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Institution Admin roles are verified &amp; assigned by platform governance.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-password" className="block text-sm font-medium mb-1">Password</label>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        id="reg-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Min 8 characters"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-9 py-2.5 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2.5 top-2.5 text-slate-400"
                        aria-label="Toggle password visibility"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-confirm" className="block text-sm font-medium mb-1">Confirm Password</label>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        id="reg-confirm"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-brand-600"
                  />
                  <span>
                    I accept the{' '}
                    <Link to="/terms" className="text-brand-600 dark:text-indigo-400 underline">
                      Terms &amp; Conditions
                    </Link>{' '}
                    and{' '}
                    <Link to="/privacy" className="text-brand-600 dark:text-indigo-400 underline">
                      Privacy Policy
                    </Link>
                    .
                  </span>
                </label>

                <Button type="submit" loading={loading} className="w-full" size="lg">
                  Create Account
                </Button>
              </form>
            </>
          )}

          <p className="text-center text-xs text-slate-600 dark:text-slate-400">
            Already registered?{' '}
            <Link to="/login" className="font-semibold text-brand-600 dark:text-indigo-400 hover:underline">
              Sign in here
            </Link>
          </p>
        </Card>
      </AuthShell>
  )
}
