'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import { BrandLogo } from '@/components/BrandLogo'
import { GoogleAuthButton } from '@/components/GoogleAuthButton'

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

const productHighlights = [
  {
    title: 'Receipt capture that feels guided',
    description: 'Employees can upload, extract, and finish claim details in one calm flow.',
  },
  {
    title: 'Admin review with real visibility',
    description: 'Track approvals, edit decisions, and notify staff without leaving the dashboard.',
  },
  {
    title: 'Realtime updates built in',
    description: 'Notification state and claim progress stay visible while the work is happening.',
  },
]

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

const getNoticeFromHref = (href: string) => {
  if (!href) {
    return ''
  }

  const url = new URL(href)

  if (url.searchParams.get('reset') === '1') {
    return 'Password updated. Sign in with your new password.'
  }

  if (url.searchParams.get('verified') === '1') {
    return 'Email verified. Sign in to open your claim workspace.'
  }

  return ''
}

export default function LoginPage() {
  const browserHref = useSyncExternalStore(subscribeToLocation, getBrowserHref, () => '')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const { signIn, signInWithGoogle, user, loading: authLoading, error: authError } = useAuth()
  const router = useRouter()
  const notice = useMemo(() => getNoticeFromHref(browserHref), [browserHref])
  const displayError = error || authError || ''

  useEffect(() => {
    if (!authLoading && user) {
      router.push('/dashboard')
    }
  }, [authLoading, router, user])

  useEffect(() => {
    if (!browserHref || !notice) return

    const url = new URL(browserHref)
    url.searchParams.delete('verified')
    url.searchParams.delete('reset')
    const nextSearch = url.searchParams.toString()
    window.history.replaceState(
      null,
      '',
      `${url.pathname}${nextSearch ? `?${nextSearch}` : ''}${url.hash}`
    )
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, [browserHref, notice])

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      await signIn(email.trim().toLowerCase(), password)
      router.push('/dashboard')
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Login failed'))
    } finally {
      setLoading(false)
    }
  }

  const handleGoogleSignIn = async () => {
    setError('')
    setGoogleLoading(true)

    try {
      await signInWithGoogle()
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to start Google sign-in'))
      setGoogleLoading(false)
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden px-4 py-8 sm:px-6 sm:py-10 lg:px-10">
      <div className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-7xl gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="surface-card-dark animate-rise flex flex-col items-center justify-center p-5 sm:items-stretch sm:justify-between sm:p-8 lg:p-10">
          <div className="relative z-10 max-w-3xl">
            <div className="flex flex-col items-center gap-6 sm:items-start">
              <BrandLogo size="md" />
              <span className="eyebrow hidden sm:inline-flex">Claim Processing Studio</span>
            </div>
            <h1 className="section-title mt-6 hidden font-semibold text-white sm:block">
              Claim operations that feel deliberate, fast, and easier to trust.
            </h1>
            <p className="body-copy mt-5 hidden max-w-2xl text-base sm:block sm:text-lg">
              This workspace is designed for teams that want receipt capture, OCR review,
              approvals, and notifications to feel like one continuous product instead of four
              disconnected screens.
            </p>
          </div>

          <div className="relative z-10 mt-8 hidden gap-4 sm:grid lg:grid-cols-3">
            {productHighlights.map((highlight, index) => (
              <article
                key={highlight.title}
                className={`stat-tile-dark animate-rise ${
                  index === 0 ? 'animate-delay-1' : 'animate-delay-2'
                }`}
              >
                <p className="text-sm font-semibold text-white">{highlight.title}</p>
                <p className="mt-2 text-sm leading-6 text-white/68">{highlight.description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="surface-card animate-rise animate-delay-1 flex flex-col justify-between p-6 sm:p-8 lg:p-10">
          <div>
            <span className="eyebrow">Secure Sign In</span>
            <h2 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl">
              Welcome back
            </h2>
            <p className="body-copy mt-3 max-w-xl">
              Sign in with your claim-processing account to jump back into the dashboard.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link href="/signup" className="secondary-button">
                Create Account
              </Link>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <div className="space-y-3">
              <GoogleAuthButton
                label={googleLoading ? 'Redirecting to Google...' : 'Continue with Google'}
                disabled={loading || googleLoading}
                onClick={() => void handleGoogleSignIn()}
              />
              <p className="text-center text-sm text-[var(--page-ink-soft)]">
                Use Google for faster access if your account is already linked.
              </p>
            </div>

            <div className="divider-glow" />

            <div>
              <label htmlFor="email" className="form-label">
                Email Address
              </label>
              <input
                type="email"
                id="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="field-input"
                placeholder="employee@company.com"
              />
            </div>

            <div>
              <label htmlFor="password" className="form-label">
                Password
              </label>
              <input
                type="password"
                id="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="field-input"
                placeholder="Enter your password"
              />
              <div className="mt-3 flex justify-end">
                <Link
                  href={
                    email.trim()
                      ? `/reset-password?email=${encodeURIComponent(email.trim().toLowerCase())}`
                      : '/reset-password'
                  }
                  className="text-sm font-medium text-[var(--accent-strong)] transition hover:text-[var(--page-ink)]"
                >
                  Forgot password?
                </Link>
              </div>
            </div>

            {notice && (
              <div className="rounded-[22px] border border-[rgba(17,101,71,0.18)] bg-[var(--success-soft)] px-4 py-3 text-sm font-medium text-[var(--success-text)]">
                {notice}
              </div>
            )}

            {displayError && (
              <div className="rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
                {displayError}
              </div>
            )}

            <button type="submit" disabled={loading} className="primary-button w-full">
              {loading ? 'Signing in...' : 'Open Dashboard'}
            </button>
          </form>

          <div className="mt-8">
            <div className="divider-glow" />
            <div className="mt-6 rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-[rgba(244,248,255,0.96)] px-4 py-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]">
              <p className="text-sm font-semibold text-[var(--page-ink)]">Need a real account?</p>
              <p className="body-copy mt-2 text-sm">
                New users can register an employee or system admin account, verify the inbox email
                from Supabase, and then sign in with the same credentials.
              </p>
              <Link href="/signup" className="primary-button mt-4 w-full">
                Open Sign Up
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
