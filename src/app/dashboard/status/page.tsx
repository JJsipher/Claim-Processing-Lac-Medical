'use client'

import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import { getClaimStageDescription } from '@/lib/claim-approval'
import { type ClaimStatus } from '@/lib/claims'
import {
  getEmployeeClaims,
  getEmployeeClaimDrafts,
  type ClaimDraftRecord,
} from '@/lib/db'

type StatusClaimRecord = {
  id: string
  claim_id: string
  claim_item_number: number | null
  claim_title: string | null
  claim_type: string | null
  claim_date: string | null
  amount: number
  status: ClaimStatus
  rejection_reason: string | null
  date_submitted: string
  updated_at?: string | null
  current_approval_step?: number | null
  current_approver_department?: string | null
  current_approver_email?: string | null
}

const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
})

const formatDateTime = (value?: string | null) => {
  if (!value) return 'Just now'
  return new Date(value).toLocaleString()
}

const sortByLatestActivity = <T extends { date_submitted?: string | null; updated_at?: string | null; created_at?: string | null }>(
  items: T[]
) =>
  [...items].sort((left, right) => {
    const rightTime = new Date(
      right.updated_at || right.date_submitted || right.created_at || 0
    ).getTime()
    const leftTime = new Date(
      left.updated_at || left.date_submitted || left.created_at || 0
    ).getTime()

    return rightTime - leftTime
  })

function StatusSection({
  title,
  description,
  count,
  children,
}: {
  title: string
  description: string
  count: number
  children: React.ReactNode
}) {
  return (
    <section className="surface-card animate-rise flex min-h-[24rem] flex-col p-6 sm:p-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
            {title}
          </p>
          <p className="mt-2 text-sm text-[var(--page-ink-soft)]">{description}</p>
        </div>
        <div className="rounded-full border border-[rgba(23,43,77,0.08)] bg-[rgba(244,248,255,0.96)] px-3 py-1.5 text-sm font-semibold text-[var(--page-ink)]">
          {count}
        </div>
      </div>

      <div className="mt-6 flex-1 overflow-y-auto pr-1">{children}</div>
    </section>
  )
}

export default function StatusPage() {
  const { user } = useAuth()
  const router = useRouter()
  const [claims, setClaims] = useState<StatusClaimRecord[]>([])
  const [drafts, setDrafts] = useState<ClaimDraftRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadStatusData = useEffectEvent(async () => {
    if (!user?.email) {
      return
    }

    try {
      setLoading(true)
      setError('')

      const [claimData, draftData] = await Promise.all([
        getEmployeeClaims(user.email),
        getEmployeeClaimDrafts(),
      ])

      setClaims((claimData as StatusClaimRecord[]) || [])
      setDrafts((draftData as ClaimDraftRecord[]) || [])
    } catch (error: unknown) {
      if (error instanceof Error && error.message) {
        setError(error.message)
      } else {
        setError('Failed to load expense status data.')
      }
    } finally {
      setLoading(false)
    }
  })

  useEffect(() => {
    if (!user?.email) {
      return
    }

    let isActive = true

    const runLoad = async () => {
      if (!isActive) return
      await loadStatusData()
    }

    void runLoad()

    const handleWindowFocus = () => {
      void runLoad()
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void runLoad()
      }
    }

    window.addEventListener('focus', handleWindowFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      isActive = false
      window.removeEventListener('focus', handleWindowFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [user?.email])

  const approvedClaims = useMemo(
    () => sortByLatestActivity(claims.filter((claim) => claim.status === 'Approved')),
    [claims]
  )
  const rejectedClaims = useMemo(
    () => sortByLatestActivity(claims.filter((claim) => claim.status === 'Rejected')),
    [claims]
  )
  const pendingClaims = useMemo(
    () => sortByLatestActivity(claims.filter((claim) => claim.status === 'Pending Approval')),
    [claims]
  )
  const standaloneDrafts = useMemo(
    () => sortByLatestActivity(drafts.filter((draft) => !draft.claim_group_id)),
    [drafts]
  )

  const openReport = (claimId: string) => {
    router.push(`/dashboard/reports/${encodeURIComponent(claimId)}`)
  }

  const openExpenses = () => {
    router.push('/dashboard/expenses')
  }

  const renderApprovedClaimList = (items: StatusClaimRecord[], emptyMessage: string) => {
    if (items.length === 0) {
      return <div className="empty-state">{emptyMessage}</div>
    }

    return (
      <div className="space-y-3">
        {items.map((claim) => (
          <article
            key={claim.id}
            className="rounded-[22px] border border-[rgba(23,43,77,0.08)] bg-white p-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]"
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <p className="font-semibold text-[var(--page-ink)]">
                  {claim.claim_title || `Expense ${claim.claim_item_number || 1}`}
                </p>
                <p className="mt-3 text-sm text-[var(--page-ink-soft)]">
                  Final approval date: {formatDateTime(claim.updated_at || claim.date_submitted)}
                  <span className="mx-2 text-[rgba(110,127,150,0.5)]">•</span>
                  Amount: {currencyFormatter.format(claim.amount)}
                </p>
              </div>

              <div className="flex flex-col gap-2 lg:items-end">
                <button
                  onClick={() => openReport(claim.claim_id)}
                  className="secondary-button h-6 min-h-0 gap-1 px-2 py-0 text-[10px] font-semibold leading-none sm:w-auto"
                >
                  Open
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    )
  }

  const renderRejectedClaimList = (items: StatusClaimRecord[], emptyMessage: string) => {
    if (items.length === 0) {
      return <div className="empty-state">{emptyMessage}</div>
    }

    return (
      <div className="space-y-3">
        {items.map((claim) => (
          <article
            key={claim.id}
            className="rounded-[22px] border border-[rgba(23,43,77,0.08)] bg-white p-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]"
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <p className="font-semibold text-[var(--page-ink)]">
                  {claim.claim_title || `Expense ${claim.claim_item_number || 1}`}
                </p>
                <p className="mt-3 text-sm text-[var(--page-ink-soft)]">
                  Rejection reason: {claim.rejection_reason || 'No reason recorded'}
                </p>
              </div>

              <div className="flex flex-col gap-2 lg:items-end">
                <button
                  onClick={() => openReport(claim.claim_id)}
                  className="secondary-button h-6 min-h-0 gap-1 px-2 py-0 text-[10px] font-semibold leading-none sm:w-auto"
                >
                  Open
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    )
  }

  const renderPendingClaimList = (items: StatusClaimRecord[], emptyMessage: string) => {
    if (items.length === 0) {
      return <div className="empty-state">{emptyMessage}</div>
    }

    return (
      <div className="space-y-3">
        {items.map((claim) => (
          <article
            key={claim.id}
            className="rounded-[22px] border border-[rgba(23,43,77,0.08)] bg-white p-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]"
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <p className="font-semibold text-[var(--page-ink)]">
                  {claim.claim_title || `Expense ${claim.claim_item_number || 1}`}
                </p>
                <p className="mt-3 text-sm text-[var(--page-ink-soft)]">
                  Approval stage:{' '}
                  {getClaimStageDescription({
                    status: claim.status,
                    currentApprovalStep: claim.current_approval_step,
                    currentApproverDepartment: claim.current_approver_department,
                    currentApproverEmail: claim.current_approver_email,
                  })}
                </p>
              </div>

              <div className="flex flex-col gap-2 lg:items-end">
                <button
                  onClick={() => openReport(claim.claim_id)}
                  className="secondary-button h-6 min-h-0 gap-1 px-2 py-0 text-[10px] font-semibold leading-none sm:w-auto"
                >
                  Open
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    )
  }

  const renderStandaloneDraftList = () => {
    if (standaloneDrafts.length === 0) {
      return <div className="empty-state">No expenses are waiting outside a report.</div>
    }

    return (
      <div className="space-y-3">
        {standaloneDrafts.map((draft, index) => (
          <article
            key={draft.id}
            className="rounded-[22px] border border-[rgba(23,43,77,0.08)] bg-white p-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]"
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <p className="font-semibold text-[var(--page-ink)]">
                  {draft.claim_title || `Expense ${index + 1}`}
                </p>
              </div>

              <div className="flex flex-col gap-2 lg:items-end">
                <button
                  onClick={openExpenses}
                  className="secondary-button min-h-9 px-3 text-sm sm:w-auto"
                >
                  Open expenses
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <section className="surface-card animate-rise p-6 sm:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <span className="eyebrow">Status</span>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight sm:text-[2rem]">
              Expense status overview
            </h1>
            <p className="body-copy mt-2 max-w-3xl">
              Track approved, rejected, pending, and not-yet-added expenses from one place.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <button onClick={openExpenses} className="primary-button sm:w-auto">
              Open expenses
            </button>
            <button onClick={() => router.push('/dashboard/employee')} className="secondary-button sm:w-auto">
              Open reports
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-6 rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
            {error}
          </div>
        )}
      </section>

      {loading ? (
        <section className="surface-card animate-rise animate-delay-1 p-6 sm:p-8">
          <div className="empty-state">Loading expense status sections...</div>
        </section>
      ) : (
        <div className="grid gap-6 xl:auto-rows-fr xl:grid-cols-2">
          <StatusSection
            title="Approved Expenses"
            description="Expenses that were submitted through reports and fully approved."
            count={approvedClaims.length}
          >
            {renderApprovedClaimList(
              approvedClaims,
              'No approved expenses from submitted reports yet.'
            )}
          </StatusSection>

          <StatusSection
            title="Rejected Expenses"
            description="Expenses that were submitted through reports and rejected."
            count={rejectedClaims.length}
          >
            {renderRejectedClaimList(
              rejectedClaims,
              'No rejected expenses from submitted reports yet.'
            )}
          </StatusSection>

          <StatusSection
            title="Not In Report"
            description="Expenses saved by the user but not yet added into any report."
            count={standaloneDrafts.length}
          >
            {renderStandaloneDraftList()}
          </StatusSection>

          <StatusSection
            title="Pending Expenses"
            description="Expenses from submitted reports that are still moving through approval."
            count={pendingClaims.length}
          >
            {renderPendingClaimList(
              pendingClaims,
              'No pending expenses from submitted reports right now.'
            )}
          </StatusSection>
        </div>
      )}
    </div>
  )
}
