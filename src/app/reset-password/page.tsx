'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import { supabase } from '@/lib/supabase'
import { BrandLogo } from '@/components/BrandLogo'

const subscribeToLocation = (callback: () => void) => {
  if (typeof window === 'undefined') {
    return () => {}
  }

  window.addEventListener('hashchange', callback)
  window.addEventListener('popstate', callback)

  return () => {
    window.removeEventListener('hashchange', callback)
    window.removeEventListener('popstate', callback)
  }
}

const getBrowserHref = () => {
  if (typeof window === 'undefined') {
    return ''
  }

  return window.location.href
}

const getRecoveryModeFromHref = (href: string) => {
  if (!href) {
    return false
  }

  const currentUrl = new URL(href)
  const hashParams = new URLSearchParams(currentUrl.hash.replace(/^#/, ''))
  return hashParams.get('type') === 'recovery' || hashParams.has('access_token')
}

const getSearchEmailFromHref = (href: string) => {
  if (!href) {
    return ''
  }

  const currentUrl = new URL(href)
  return currentUrl.searchParams.get('email')?.trim().toLowerCase() || ''
}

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

export default function ResetPasswordPage() {
  const browserHref = useSyncExternalStore(subscribeToLocation, getBrowserHref, () => '')
  const [emailOverride, setEmailOverride] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [actionNotice, setActionNotice] = useState('')
  const [loading, setLoading] = useState(false)
  const [didReceiveRecoveryEvent, setDidReceiveRecoveryEvent] = useState(false)
  const { requestPasswordReset, updatePassword, signOut } = useAuth()
  const router = useRouter()
  const email = emailOverride ?? getSearchEmailFromHref(browserHref)
  const isRecoveryMode = didReceiveRecoveryEvent || getRecoveryModeFromHref(browserHref)
  const notice = useMemo(() => {
    if (actionNotice) {
      return actionNotice
    }

    if (isRecoveryMode) {
      return 'Recovery link confirmed. Set a new password for your account.'
    }

    return ''
  }, [actionNotice, isRecoveryMode])

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setDidReceiveRecoveryEvent(true)
        setError('')
      }
    })

    return () => {
      subscription.unsubscribe()
    }
  }, [])

  const handleSendResetEmail = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setActionNotice('')

    if (!email.trim()) {
      setError('Enter the email address tied to your claim account.')
      return
    }

    setLoading(true)

    try {
      const normalizedEmail = email.trim().toLowerCase()
      await requestPasswordReset(normalizedEmail)
      setActionNotice(
        `Password reset email sent to ${normalizedEmail}. Open that message and follow the link to choose a new password.`
      )
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to send the password reset email.'))
    } finally {
      setLoading(false)
    }
  }

  const handleUpdatePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setActionNotice('')

    if (!password || !confirmPassword) {
      setError('Enter and confirm your new password.')
      return
    }

    if (password.length < 6) {
      setError('Use a password with at least 6 characters.')
      return
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setLoading(true)

    try {
      await updatePassword(password)

      try {
        await signOut()
      } catch {
        // The password change is still the important part if sign-out cleanup fails.
      }

      router.push('/login?reset=1')
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to update the password.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden px-4 py-8 sm:px-6 sm:py-10 lg:px-10">
      <div className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl gap-6 xl:grid-cols-[1.05fr_0.95fr]">
        <section className="surface-card-dark animate-rise flex flex-col justify-between p-6 sm:p-8 lg:p-10">
          <div className="relative z-10 max-w-3xl">
            <div className="flex flex-col items-start gap-6">
              <BrandLogo size="md" />
              <span className="eyebrow">Account Recovery</span>
            </div>
            <h1 className="section-title mt-6 font-semibold text-white">
              Reset access without losing your claim workspace.
            </h1>
            <p className="body-copy mt-5 max-w-2xl text-base sm:text-lg">
              Send a recovery email, follow the secure Supabase link, and set a new password before
              returning to the dashboard.
            </p>
          </div>

          <div className="relative z-10 mt-8 grid gap-4">
            <article className="stat-tile-dark animate-rise animate-delay-1">
              <p className="text-sm font-semibold text-white">Step 1</p>
              <p className="mt-2 text-sm leading-6 text-white/68">
                Request a reset email with the same address you use to sign in.
              </p>
            </article>
            <article className="stat-tile-dark animate-rise animate-delay-2">
              <p className="text-sm font-semibold text-white">Step 2</p>
              <p className="mt-2 text-sm leading-6 text-white/68">
                Open the email and follow the recovery link back into this app.
              </p>
            </article>
            <article className="stat-tile-dark animate-rise animate-delay-2">
              <p className="text-sm font-semibold text-white">Step 3</p>
              <p className="mt-2 text-sm leading-6 text-white/68">
                Choose a new password, then sign in again with the updated credentials.
              </p>
            </article>
          </div>
        </section>

        <section className="surface-card animate-rise animate-delay-1 flex flex-col justify-between p-6 sm:p-8 lg:p-10">
          <div>
            <span className="eyebrow">
              {isRecoveryMode ? 'Choose New Password' : 'Forgot Password'}
            </span>
            <h2 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl">
              {isRecoveryMode ? 'Create a replacement password' : 'Send recovery email'}
            </h2>
            <p className="body-copy mt-3 max-w-xl">
              {isRecoveryMode
                ? 'You are in the secure password recovery flow now. Enter a new password below to finish the reset.'
                : 'We will send a secure password reset link to your email so you can choose a new password.'}
            </p>
          </div>

          <form
            onSubmit={isRecoveryMode ? handleUpdatePassword : handleSendResetEmail}
            className="mt-8 space-y-5"
          >
            {isRecoveryMode ? (
              <>
                <div>
                  <label htmlFor="password" className="form-label">
                    New Password
                  </label>
                  <input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    className="field-input"
                    placeholder="Create a new password"
                  />
                </div>

                <div>
                  <label htmlFor="confirmPassword" className="form-label">
                    Confirm New Password
                  </label>
                  <input
                    id="confirmPassword"
                    type="password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    required
                    className="field-input"
                    placeholder="Repeat the new password"
                  />
                </div>
              </>
            ) : (
              <div>
                <label htmlFor="email" className="form-label">
                  Email Address
                </label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmailOverride(event.target.value)}
                  required
                  className="field-input"
                  placeholder="employee@company.com"
                />
              </div>
            )}

            {notice && (
              <div className="rounded-[22px] border border-[rgba(17,101,71,0.18)] bg-[var(--success-soft)] px-4 py-3 text-sm font-medium text-[var(--success-text)]">
                {notice}
              </div>
            )}

            {error && (
              <div className="rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
                {error}
              </div>
            )}

            <button type="submit" disabled={loading} className="primary-button w-full">
              {loading
                ? isRecoveryMode
                  ? 'Saving password...'
                  : 'Sending email...'
                : isRecoveryMode
                  ? 'Save New Password'
                  : 'Send Reset Email'}
            </button>
          </form>

          <div className="mt-8">
            <div className="divider-glow" />
            <div className="mt-6 rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-[rgba(244,248,255,0.96)] px-4 py-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]">
              <p className="text-sm font-semibold text-[var(--page-ink)]">Back to access</p>
              <p className="body-copy mt-2 text-sm">
                If you remember the password after all, head back to sign in or create a new
                account if you do not have one yet.
              </p>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                <Link href="/login" className="secondary-button w-full">
                  Back To Sign In
                </Link>
                <Link href="/signup" className="ghost-button w-full">
                  Open Sign Up
                </Link>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
