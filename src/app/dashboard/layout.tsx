'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { SalvationMark } from '@/components/SalvationMark'
import { useAuth } from '@/contexts/AuthContext'
import { getApprovalWorkspaceAccess } from '@/lib/db'

type NavItem = {
  href?: string
  label: string
  badge?: string
  disabled?: boolean
}

const baseNav: NavItem[] = [
  { href: '/dashboard', label: 'Home' },
  { href: '/dashboard/employee', label: 'Reports' },
  { href: '/dashboard/expenses', label: 'Expenses' },
  { href: '/dashboard/status', label: 'Status' },
]

const superAdminNav: NavItem[] = [
  { href: '/dashboard/claim-flow', label: 'Claim Flow' },
  { href: '/dashboard/claim-types', label: 'Claim Types' },
  { href: '/dashboard/departments', label: 'Departments' },
]

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const { user, loading } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const [canAccessApprovals, setCanAccessApprovals] = useState(false)
  const [hasResolvedApprovalAccess, setHasResolvedApprovalAccess] = useState(false)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)

  useEffect(() => {
    if (!loading && !user) {
      router.push('/login')
    }
  }, [user, loading, router])

  useEffect(() => {
    if (!user?.id) {
      return
    }

    let isActive = true

    const loadApprovalAccess = async () => {
      try {
        const access = await getApprovalWorkspaceAccess()

        if (!isActive) {
          return
        }

        setCanAccessApprovals(access.canAccessApprovals)
      } catch {
        if (!isActive) {
          return
        }

        setCanAccessApprovals(false)
      } finally {
        if (isActive) {
          setHasResolvedApprovalAccess(true)
        }
      }
    }

    void loadApprovalAccess()

    return () => {
      isActive = false
    }
  }, [user?.id])

  useEffect(() => {
    if (
      user &&
      hasResolvedApprovalAccess &&
      !canAccessApprovals &&
      pathname.startsWith('/dashboard/admin')
    ) {
      router.replace('/dashboard')
    }
  }, [canAccessApprovals, hasResolvedApprovalAccess, pathname, router, user])

  useEffect(() => {
    if (
      user &&
      user.role !== 'super_admin' &&
      (
        pathname.startsWith('/dashboard/claim-flow') ||
        pathname.startsWith('/dashboard/claim-types') ||
        pathname.startsWith('/dashboard/departments')
      )
    ) {
      router.replace('/dashboard')
    }
  }, [pathname, router, user])

  useEffect(() => {
    if (!user || user.role !== 'super_admin') {
      return
    }

    const isAllowedSuperAdminPath =
      pathname.startsWith('/dashboard/claim-flow') ||
      pathname.startsWith('/dashboard/claim-types') ||
      pathname.startsWith('/dashboard/departments')

    if (!isAllowedSuperAdminPath) {
      router.replace('/dashboard/claim-flow')
    }
  }, [pathname, router, user])

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="surface-card animate-rise max-w-md px-8 py-10 text-center">
          <span className="eyebrow">Loading Workspace</span>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight">Preparing your dashboard</h1>
          <p className="body-copy mt-3">
            Pulling account state, claim context, and notification channels into place.
          </p>
        </div>
      </div>
    )
  }

  if (!user) {
    return null
  }

  const navigation: NavItem[] =
    user.role === 'super_admin'
      ? superAdminNav
      : [
          ...baseNav,
          ...(canAccessApprovals
            ? [{ href: '/dashboard/admin', label: 'Approvals' } satisfies NavItem]
            : []),
        ]
  const departmentLabel = user.department?.trim() || 'Department not set'
  const roleLabel = user.role === 'super_admin' ? 'System Admin' : 'Employee Access'
  const renderNavigationItem = (item: NavItem, options?: { onNavigate?: () => void }) => {
    const isActive = item.href ? pathname === item.href : false

    if (!item.href || item.disabled) {
      return (
        <span
          key={item.label}
          className="workspace-nav-link workspace-nav-link-disabled"
        >
          <span>{item.label}</span>
          {item.badge && <span className="workspace-nav-badge">{item.badge}</span>}
        </span>
      )
    }

    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={options?.onNavigate}
        className={`workspace-nav-link ${isActive ? 'workspace-nav-link-active' : ''}`}
      >
        <span>{item.label}</span>
        {item.badge && <span className="workspace-nav-badge">{item.badge}</span>}
      </Link>
    )
  }

  return (
    <div className="min-h-screen px-3 py-3 sm:px-4 sm:py-4">
      <div className="mx-auto flex min-h-[calc(100vh-1.5rem)] max-w-[1600px] flex-col gap-4 lg:flex-row">
        <aside className="hidden workspace-sidebar animate-rise md:block">
          <div className="workspace-sidebar-brand">
            <SalvationMark />
          </div>

          <nav className="workspace-nav" aria-label="Primary">
            {navigation.map((item) => renderNavigationItem(item))}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <header className="workspace-topbar animate-rise animate-delay-1">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--page-ink-soft)]">
                  LAC Medical
                </p>
                <h1 className="mt-2 text-2xl font-semibold tracking-[-0.05em] text-[var(--page-ink)] sm:text-[2rem]">
                  {user.role === 'super_admin' ? 'System admin center' : 'Claims control center'}
                </h1>
              </div>

              <div className="md:hidden">
                <button
                  type="button"
                  aria-expanded={isMobileMenuOpen}
                  aria-controls="dashboard-mobile-menu"
                  aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                  onClick={() => setIsMobileMenuOpen((current) => !current)}
                  className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-[rgba(23,43,77,0.1)] bg-[linear-gradient(180deg,rgba(255,255,255,0.98),rgba(244,248,255,0.98))] shadow-[0_18px_30px_-24px_rgba(30,55,90,0.2)] transition hover:border-[rgba(47,111,237,0.2)]"
                >
                  <span className="sr-only">Toggle dashboard navigation</span>
                  <span className="flex flex-col gap-1.5">
                    <span className="block h-0.5 w-5 rounded-full bg-[var(--page-ink)]" />
                    <span className="block h-0.5 w-5 rounded-full bg-[var(--page-ink)]" />
                    <span className="block h-0.5 w-5 rounded-full bg-[var(--page-ink)]" />
                  </span>
                </button>
              </div>
            </div>

            {isMobileMenuOpen && (
              <div
                id="dashboard-mobile-menu"
                className="rounded-[22px] border border-[rgba(23,43,77,0.08)] bg-[linear-gradient(180deg,rgba(255,255,255,0.98),rgba(247,250,255,0.98))] p-4 shadow-[0_22px_42px_-34px_rgba(30,55,90,0.22)] md:hidden"
              >
                <nav className="workspace-nav" aria-label="Mobile primary">
                  {navigation.map((item) =>
                    renderNavigationItem(item, {
                      onNavigate: () => setIsMobileMenuOpen(false),
                    })
                  )}
                </nav>

                <div className="mt-4 border-t border-[rgba(23,43,77,0.08)] pt-4">
                  <SignOutButton
                    onAfterSignOut={() => {
                      setIsMobileMenuOpen(false)
                    }}
                  />
                </div>
              </div>
            )}

            <div className="hidden flex-wrap items-center justify-end gap-3 md:flex">
              <div className="workspace-topbar-pill">
                <span className="workspace-topbar-dot" />
                <span>{departmentLabel}</span>
              </div>
              <div className="workspace-topbar-pill">
                <span>{roleLabel}</span>
              </div>
              <SignOutButton />
            </div>
          </header>

          <main className="min-w-0 animate-rise animate-delay-2">{children}</main>
        </div>
      </div>
    </div>
  )
}

function SignOutButton({ onAfterSignOut }: { onAfterSignOut?: () => void }) {
  const { signOut } = useAuth()
  const router = useRouter()

  const handleSignOut = async () => {
    await signOut()
    onAfterSignOut?.()
    router.push('/login')
  }

  return (
    <button onClick={handleSignOut} className="secondary-button min-h-11 px-5 sm:w-auto">
      Sign Out
    </button>
  )
}
