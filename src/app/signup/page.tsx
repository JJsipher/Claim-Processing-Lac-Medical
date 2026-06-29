'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { signUpRoleOptions, type SignUpRole } from '@/lib/auth'
import { useAuth } from '@/contexts/AuthContext'
import { BrandLogo } from '@/components/BrandLogo'
import { GoogleAuthButton } from '@/components/GoogleAuthButton'
import { getDepartments } from '@/lib/db'
import { departmentOptions as fallbackDepartmentOptions } from '@/lib/departments'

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

const signUpSteps = [
  {
    title: 'Choose your access role',
    description: 'Pick Employee or System Admin first, then finish the rest of the registration details.',
  },
  {
    title: 'Verify your work email',
    description: 'Supabase sends a confirmation email right after you submit the form.',
  },
  {
    title: 'Open your claim workspace',
    description: 'After verification, you can sign in and start using reports, expenses, and claim tracking.',
  },
]

export default function SignupPage() {
  const [role, setRole] = useState<SignUpRole>('employee')
  const [fullName, setFullName] = useState('')
  const [employeeId, setEmployeeId] = useState('')
  const [department, setDepartment] = useState('')
  const [availableDepartments, setAvailableDepartments] = useState<string[]>([
    ...fallbackDepartmentOptions,
  ])
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [departmentLoadError, setDepartmentLoadError] = useState('')
  const [loading, setLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const { signUp, signInWithGoogle, user, loading: authLoading, error: authError } = useAuth()
  const router = useRouter()
  const displayError = error || authError || ''
  const selectedRoleLabel = role === 'super_admin' ? 'system admin' : 'employee'

  useEffect(() => {
    if (!authLoading && user) {
      router.push('/dashboard')
    }
  }, [authLoading, router, user])

  useEffect(() => {
    let isActive = true

    const loadDepartments = async () => {
      try {
        const departments = await getDepartments()

        if (!isActive) {
          return
        }

        setAvailableDepartments(departments.map((departmentItem) => departmentItem.name))
        setDepartmentLoadError('')
      } catch {
        if (!isActive) {
          return
        }

        setDepartmentLoadError('Using the default department list right now.')
      }
    }

    void loadDepartments()

    return () => {
      isActive = false
    }
  }, [])

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setMessage('')

    if (!role || !fullName.trim() || !department || !email.trim() || !password) {
      setError('Complete every field before submitting your sign-up request.')
      return
    }

    if (availableDepartments.length === 0) {
      setError('No departments are available right now. Ask the system admin to add one first.')
      return
    }

    if (role === 'employee' && !employeeId.trim()) {
      setError('Employee ID is required before creating the account.')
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
      const normalizedEmail = email.trim().toLowerCase()

      await signUp({
        role,
        fullName: fullName.trim(),
        employeeId: employeeId.trim() || undefined,
        department,
        email: normalizedEmail,
        password,
      })

      setMessage(
        `Verification email sent to ${normalizedEmail}. Confirm that message, then sign in to your ${selectedRoleLabel} workspace.`
      )
      setEmployeeId('')
      setPassword('')
      setConfirmPassword('')
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to create account'))
    } finally {
      setLoading(false)
    }
  }

  const handleGoogleSignUp = async () => {
    setError('')
    setMessage('')

    if (!role || !department) {
      setError('Choose a department before continuing with Google.')
      return
    }

    if (availableDepartments.length === 0) {
      setError('No departments are available right now. Ask the system admin to add one first.')
      return
    }

    if (role === 'employee' && !employeeId.trim()) {
      setError('Employee ID is required before continuing with Google.')
      return
    }

    setGoogleLoading(true)

    try {
      await signInWithGoogle({
        role,
        fullName: fullName.trim(),
        employeeId: employeeId.trim() || undefined,
        department,
      })
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to start Google sign-up'))
      setGoogleLoading(false)
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden px-4 py-8 sm:px-6 sm:py-10 lg:px-10">
      <div className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-7xl gap-6 xl:grid-cols-[1.08fr_0.92fr]">
        <section className="surface-card-dark animate-rise flex flex-col justify-between p-6 sm:p-8 lg:p-10">
          <div className="relative z-10 max-w-3xl">
            <div className="flex flex-col items-start gap-6">
              <BrandLogo size="md" />
              <span className="eyebrow">Account Registration</span>
            </div>
            <h1 className="section-title mt-6 font-semibold text-white">
              Create a verified employee or system admin account for testing.
            </h1>
            <p className="body-copy mt-5 max-w-2xl text-base sm:text-lg">
              Public sign-up is enabled right now for testing, so new users can register with
              their work email, role, and department, then verify the address before the account
              can be used.
            </p>
          </div>

          <div className="relative z-10 mt-8 grid gap-4">
            {signUpSteps.map((step, index) => (
              <article
                key={step.title}
                className={`stat-tile-dark animate-rise ${
                  index === 0 ? 'animate-delay-1' : 'animate-delay-2'
                }`}
              >
                <p className="text-sm font-semibold text-white">{step.title}</p>
                <p className="mt-2 text-sm leading-6 text-white/68">{step.description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="surface-card animate-rise animate-delay-1 flex flex-col justify-between p-6 sm:p-8 lg:p-10">
          <div>
            <span className="eyebrow">Sign Up</span>
            <h2 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl">
              Register your account
            </h2>
            <p className="body-copy mt-3 max-w-xl">
              Fill in your role, full name, department, email address, and password. Employee ID
              stays required for employees, while system admin sign-up is open too for testing.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <div>
              <label htmlFor="role" className="form-label">
                Role
              </label>
              <select
                id="role"
                value={role}
                onChange={(event) => setRole(event.target.value as SignUpRole)}
                required
                className="field-select"
              >
                {signUpRoleOptions.map((option) => (
                  <option key={option} value={option}>
                    {option === 'super_admin' ? 'System Admin' : 'Employee'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="full-name" className="form-label">
                Full Name
              </label>
              <input
                id="full-name"
                type="text"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                required
                className="field-input"
                placeholder="Enter your full name"
              />
            </div>

            <div>
              <label htmlFor="employee-id" className="form-label">
                Employee ID {role === 'super_admin' ? '(Optional for system admin)' : ''}
              </label>
              <input
                id="employee-id"
                type="text"
                value={employeeId}
                onChange={(event) => setEmployeeId(event.target.value)}
                required={role === 'employee'}
                className="field-input"
                placeholder={role === 'super_admin' ? 'EMP001 if available' : 'EMP001'}
              />
            </div>

            <div>
              <label htmlFor="department" className="form-label">
                Department Selection
              </label>
              <select
                id="department"
                value={department}
                onChange={(event) => setDepartment(event.target.value)}
                required
                className="field-select"
              >
                <option value="">Choose a department</option>
                {availableDepartments.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              {departmentLoadError && (
                <p className="mt-2 text-sm text-[var(--page-ink-soft)]">{departmentLoadError}</p>
              )}
            </div>

            <div>
              <label htmlFor="email" className="form-label">
                Email Address
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                className="field-input"
                placeholder="you@company.com"
              />
            </div>

            <div className="space-y-3">
              <GoogleAuthButton
                label={googleLoading ? 'Redirecting to Google...' : 'Continue with Google'}
                disabled={loading || googleLoading}
                onClick={() => void handleGoogleSignUp()}
              />
              <p className="text-center text-sm text-[var(--page-ink-soft)]">
                Google sign-up will use the selected role, department, and any employee ID from this form.
              </p>
            </div>

            <div className="divider-glow" />

            <div>
              <label htmlFor="password" className="form-label">
                Password
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                className="field-input"
                placeholder="Create a password"
              />
            </div>

            <div>
              <label htmlFor="confirm-password" className="form-label">
                Confirm Password
              </label>
              <input
                id="confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                className="field-input"
                placeholder="Repeat your password"
              />
            </div>

            {message && (
              <div className="rounded-[22px] border border-[rgba(17,101,71,0.18)] bg-[var(--success-soft)] px-4 py-3 text-sm font-medium text-[var(--success-text)]">
                {message}
              </div>
            )}

            {displayError && (
              <div className="rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
                {displayError}
              </div>
            )}

            <button type="submit" disabled={loading} className="primary-button w-full">
              {loading ? 'Creating account...' : 'Sign Up'}
            </button>
          </form>

          <div className="mt-8">
            <div className="divider-glow" />
            <div className="mt-6 rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-[rgba(244,248,255,0.96)] px-4 py-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]">
              <p className="text-sm font-semibold text-[var(--page-ink)]">Already verified?</p>
              <p className="body-copy mt-2 text-sm">
                Head back to the login page and sign in with the same email and password after you
                confirm the verification email.
              </p>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                <Link href="/login" className="secondary-button w-full">
                  Back To Sign In
                </Link>
                <Link href="/reset-password" className="ghost-button w-full">
                  Forgot Password
                </Link>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
