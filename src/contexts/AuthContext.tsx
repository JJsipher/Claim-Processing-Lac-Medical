'use client'

import type { Session } from '@supabase/supabase-js'
import React, { createContext, useContext, useState, useEffect } from 'react'
import type { GoogleProvisionInput, SignUpInput } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { getUserDepartments, getUserProfile } from '@/lib/db'

interface User {
  id: string
  email: string
  name: string
  role: 'employee' | 'super_admin'
  employee_id?: string
  department?: string
  departments: string[]
}

interface AuthContextType {
  user: User | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<void>
  signInWithGoogle: (input?: GoogleProvisionInput) => Promise<void>
  signUp: (input: SignUpInput) => Promise<void>
  requestPasswordReset: (email: string) => Promise<void>
  updatePassword: (password: string) => Promise<void>
  signOut: () => Promise<void>
  error: string | null
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)
const googleProvisionStorageKey = 'claim-processing.google-provision'

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message) {
    return error.message
  }

  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message.length > 0) {
      return message
    }
  }

  return fallback
}

const buildUserFromSession = async (session: Session): Promise<User> => {
  const email = session.user.email

  if (!email) {
    throw new Error('Authenticated user is missing an email address.')
  }

  const [profile, assignedDepartments] = await Promise.all([
    getUserProfile(email),
    getUserDepartments(session.user.id),
  ])
  const metadataDepartment =
    typeof session.user.user_metadata?.department === 'string' &&
    session.user.user_metadata.department.trim().length > 0
      ? session.user.user_metadata.department.trim()
      : undefined
  const profileDepartment =
    'department' in profile && typeof profile.department === 'string' && profile.department.trim().length > 0
      ? profile.department.trim()
      : undefined
  const departments = [
    ...new Set(
      [profileDepartment, metadataDepartment, ...assignedDepartments]
        .map((department) => department?.trim() || '')
        .filter((department) => department.length > 0)
    ),
  ]

  return {
    id: session.user.id,
    email,
    name: profile.name,
    role: profile.role,
    employee_id: profile.employee_id,
    department: profileDepartment || metadataDepartment,
    departments,
  }
}

const isGoogleSession = (session: Session) => {
  const provider =
    typeof session.user.app_metadata?.provider === 'string'
      ? session.user.app_metadata.provider
      : ''

  if (provider === 'google') {
    return true
  }

  return (
    Array.isArray(session.user.identities) &&
    session.user.identities.some((identity) => identity?.provider === 'google')
  )
}

const readPendingGoogleProvision = () => {
  if (typeof window === 'undefined') {
    return null
  }

  const rawValue = window.sessionStorage.getItem(googleProvisionStorageKey)

  if (!rawValue) {
    return null
  }

  try {
    return JSON.parse(rawValue) as GoogleProvisionInput
  } catch {
    return null
  }
}

const clearPendingGoogleProvision = () => {
  if (typeof window === 'undefined') {
    return
  }

  window.sessionStorage.removeItem(googleProvisionStorageKey)
}

const provisionGoogleProfile = async (session: Session) => {
  const pendingProvision = readPendingGoogleProvision()

  const response = await fetch('/api/auth/oauth-profile', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(pendingProvision || {}),
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
      }
    | null

  if (!response.ok) {
    throw new Error(result?.error || 'Failed to prepare your Google account profile.')
  }

  clearPendingGoogleProvision()
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let isMounted = true

    const syncUser = async (session: Session | null) => {
      if (!isMounted) return

      if (!session?.user) {
        setUser(null)
        setError(null)
        setLoading(false)
        return
      }

      try {
        const nextUser = await buildUserFromSession(session)
        if (!isMounted) return

        if (isGoogleSession(session)) {
          clearPendingGoogleProvision()
        }

        setUser(nextUser)
        setError(null)
      } catch (error) {
        if (!isMounted) return

        if (isGoogleSession(session)) {
          try {
            await provisionGoogleProfile(session)
            const nextUser = await buildUserFromSession(session)

            if (!isMounted) return

            setUser(nextUser)
            setError(null)
            return
          } catch (googleProvisionError) {
            if (!isMounted) return

            console.error('Google profile provisioning failed:', googleProvisionError)
            setUser(null)
            setError(
              getErrorMessage(
                googleProvisionError,
                'Failed to finish your Google account setup.'
              )
            )
            setLoading(false)
            return
          }
        }

        console.error('Profile load failed:', error)
        setUser(null)
        setError(getErrorMessage(error, 'Failed to load your account profile.'))
      } finally {
        if (isMounted) {
          setLoading(false)
        }
      }
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      void syncUser(session)
    })

    return () => {
      isMounted = false
      subscription.unsubscribe()
    }
  }, [])

  const signIn = async (email: string, password: string) => {
    try {
      setError(null)
      setLoading(true)
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      })

      if (error) throw error
    } catch (error) {
      setLoading(false)
      const message = getErrorMessage(error, 'Failed to sign in.')
      setError(message)
      throw new Error(message)
    }
  }

  const signInWithGoogle = async (input?: GoogleProvisionInput) => {
    try {
      setError(null)
      setLoading(true)

      if (typeof window === 'undefined') {
        throw new Error('Google sign-in is only available in the browser.')
      }

      if (input) {
        window.sessionStorage.setItem(googleProvisionStorageKey, JSON.stringify(input))
      } else {
        clearPendingGoogleProvision()
      }

      const redirectTo = `${window.location.origin}/login?oauth=1`
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
        },
      })

      if (error) throw error
    } catch (error) {
      setLoading(false)
      const message = getErrorMessage(error, 'Failed to start Google sign-in.')
      setError(message)
      throw new Error(message)
    }
  }

  const signUp = async (input: SignUpInput) => {
    try {
      setError(null)
      const response = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(input),
      })

      const result = (await response.json().catch(() => null)) as
        | {
            error?: string
          }
        | null

      if (!response.ok) {
        throw new Error(result?.error || 'Failed to sign up.')
      }
    } catch (error) {
      const message = getErrorMessage(error, 'Failed to sign up.')
      setError(message)
      throw new Error(message)
    }
  }

  const requestPasswordReset = async (email: string) => {
    try {
      setError(null)

      if (typeof window === 'undefined') {
        throw new Error('Password reset is only available in the browser.')
      }

      const normalizedEmail = email.trim().toLowerCase()
      const redirectTo = `${window.location.origin}/reset-password`

      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo,
      })

      if (error) throw error
    } catch (error) {
      const message = getErrorMessage(error, 'Failed to send the password reset email.')
      setError(message)
      throw new Error(message)
    }
  }

  const updatePassword = async (password: string) => {
    try {
      setError(null)
      const { error } = await supabase.auth.updateUser({ password })

      if (error) throw error
    } catch (error) {
      const message = getErrorMessage(error, 'Failed to update the password.')
      setError(message)
      throw new Error(message)
    }
  }

  const signOut = async () => {
    try {
      setError(null)
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      setUser(null)
    } catch (error) {
      const message = getErrorMessage(error, 'Failed to sign out.')
      setError(message)
      throw new Error(message)
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        signIn,
        signInWithGoogle,
        signUp,
        requestPasswordReset,
        updatePassword,
        signOut,
        error,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
