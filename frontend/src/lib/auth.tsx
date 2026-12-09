import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from './supabase'
import { api } from './api'
import type { PlatformCapabilities, UserProfile } from '../types'

interface AuthContextValue {
  user: User | null
  session: Session | null
  profile: UserProfile | null
  loading: boolean
  supabaseReady: boolean
  capabilities: PlatformCapabilities | null
  refreshProfile: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [capabilities, setCapabilities] = useState<PlatformCapabilities | null>(null)

  const refreshProfile = useCallback(async () => {
    if (!supabase) return
    const { data: sessData } = await supabase.auth.getSession()
    if (!sessData.session) {
      setProfile(null)
      return
    }
    try {
      const me = await api.get<UserProfile>('/api/auth/me')
      setProfile(me)
    } catch {
      // Fallback directly to Supabase profiles table if backend API is temporarily offline
      const { data: row } = await supabase
        .from('profiles')
        .select('id, full_name, email, phone, role, primary_institution_id, avatar_url, theme_preference, notification_preferences')
        .eq('id', sessData.session.user.id)
        .maybeSingle()
      if (row) setProfile(row as UserProfile)
    }
  }, [])

  useEffect(() => {
    api.get<PlatformCapabilities>('/api/auth/capabilities').then(setCapabilities).catch(() => {})

    if (!supabase) {
      setLoading(false)
      return
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setUser(data.session?.user ?? null)
      if (data.session) {
        refreshProfile().finally(() => setLoading(false))
      } else {
        setLoading(false)
      }
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setUser(nextSession?.user ?? null)
      if (nextSession) {
        refreshProfile()
      } else {
        setProfile(null)
      }
    })

    return () => {
      listener.subscription.unsubscribe()
    }
  }, [refreshProfile])

  const signOut = async () => {
    if (supabase) {
      await supabase.auth.signOut()
    }
    setProfile(null)
    setSession(null)
    setUser(null)
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        loading,
        supabaseReady: isSupabaseConfigured,
        capabilities,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
