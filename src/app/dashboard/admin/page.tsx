'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { ClaimReceiptPreview } from '@/components/ClaimReceiptPreview'
import {
  pendingApprovalStatus,
  getClaimStageDescription,
  getClaimTransitionOptions,
} from '@/lib/claim-approval'
import {
  claimFlowDepartmentOptions,
  maxClaimFlowSteps,
  normalizeEmail,
  type ClaimApprovalFlow,
  type ClaimApproverOption,
} from '@/lib/claim-flows'
import {
  formatClaimGroupStatusSummary,
  getClaimGroupTitleSummary,
  groupClaimsByClaimId,
  type ClaimGroup,
  type ClaimStatus,
} from '@/lib/claims'
import {
  exportClaimsToCSV,
  getAllClaims,
  getApprovalWorkspaceAccess,
  type ApprovalWorkspaceAccess,
} from '@/lib/db'
import { supabase } from '@/lib/supabase'

interface Claim {
  id: string
  claim_id: string
  claim_item_number: number | null
  department: string
  employee_name: string
  employee_email: string
  phone: string | null
  image_url?: string | null
  claim_title: string | null
  claim_type: string | null
  claim_date: string | null
  amount: number
  date_submitted: string
  status: ClaimStatus
  rejection_reason: string | null
  notified: boolean
  approval_flow_id?: string | null
  current_approval_step?: number | null
  current_approver_email?: string | null
  current_approver_department?: string | null
  reviewed_by: string | null
}

type GroupedClaim = ClaimGroup<Claim>

type UpdatedClaim = {
  id: string
  claim_id: string
  status: ClaimStatus
  rejection_reason: string | null
  reviewed_by: string
  current_approval_step: number | null
  current_approver_email: string | null
  current_approver_department: string | null
  notified: boolean
}

type ClaimStatusUpdateResponse = {
  error?: string
  notified?: boolean
  notifiedClaimIds?: string[]
  notifiedClaimRowIds?: string[]
  reviewedBy?: string
  updatedClaimIds?: string[]
  updatedClaimRowIds?: string[]
  updatedClaims?: UpdatedClaim[]
}

type ClaimFlowResponse = {
  error?: string
  flows?: ClaimApprovalFlow[]
  flow?: ClaimApprovalFlow | null
  approvers?: ClaimApproverOption[]
  manageableDepartments?: string[]
}

type ClaimFlowDraftStep = {
  approverEmail: string
  approverDepartment: string
}

type ClaimFlowDraft = {
  flowId?: string
  name: string
  sourceDepartment: string
  isActive: boolean
  steps: ClaimFlowDraftStep[]
}

const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
})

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

const getStatusClassName = (status: ClaimStatus | string) => {
  if (status === 'Approved') return 'status-badge status-approved'
  if (status === 'Rejected') return 'status-badge status-rejected'
  return 'status-badge status-pending'
}

const formatDate = (value?: string | null) => {
  if (!value) return '-'
  return new Date(value).toLocaleDateString()
}

const formatDateTime = (value?: string | null) => {
  if (!value) return '-'
  return new Date(value).toLocaleString()
}

const createEmptyFlowDraft = (): ClaimFlowDraft => ({
  name: '',
  sourceDepartment: '',
  isActive: true,
  steps: [
    {
      approverEmail: '',
      approverDepartment: '',
    },
  ],
})

const getApproversForDepartment = (
  approvers: ClaimApproverOption[],
  department: string
) =>
  approvers.filter((approver) => approver.departments.includes(department))

export default function AdminDashboard({
  initialReportId = '',
}: {
  initialReportId?: string
}) {
  const { user } = useAuth()
  const router = useRouter()
  const [claims, setClaims] = useState<Claim[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [updatingId, setUpdatingId] = useState<string | null>(null)

  const [filters, setFilters] = useState<{
    status: 'all' | ClaimStatus
    email: string
  }>({
    status: 'all',
    email: '',
  })

  const [activeRejectClaimId, setActiveRejectClaimId] = useState<string | null>(null)
  const [claimRejectionDrafts, setClaimRejectionDrafts] = useState<Record<string, string>>({})
  const [showFlowModal, setShowFlowModal] = useState(false)
  const [flowModalLoading, setFlowModalLoading] = useState(false)
  const [flowModalSaving, setFlowModalSaving] = useState(false)
  const [flowModalError, setFlowModalError] = useState('')
  const [approvalFlows, setApprovalFlows] = useState<ClaimApprovalFlow[]>([])
  const [approverOptions, setApproverOptions] = useState<ClaimApproverOption[]>([])
  const [flowDraft, setFlowDraft] = useState<ClaimFlowDraft>(createEmptyFlowDraft)
  const [approvalAccess, setApprovalAccess] = useState<ApprovalWorkspaceAccess | null>(null)
  const userCanManageFlows = Boolean(approvalAccess?.canManageFlows)

  const loadClaims = async () => {
    try {
      setLoading(true)
      setError('')
      const nextApprovalAccess = await getApprovalWorkspaceAccess()
      setApprovalAccess(nextApprovalAccess)

      if (!nextApprovalAccess.canAccessApprovals) {
        setClaims([])
        router.replace('/dashboard')
        return
      }

      const data = await getAllClaims<Claim>()
      setClaims(data || [])
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to load claims'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!user?.email) {
      return
    }

    let isActive = true

    const syncClaims = async () => {
      try {
        setLoading(true)
        setError('')
        const nextApprovalAccess = await getApprovalWorkspaceAccess()

        if (!isActive) {
          return
        }

        setApprovalAccess(nextApprovalAccess)

        if (!nextApprovalAccess.canAccessApprovals) {
          setClaims([])
          router.replace('/dashboard')
          return
        }

        const data = await getAllClaims<Claim>()
        if (!isActive) return

        setClaims(data || [])
      } catch (error: unknown) {
        if (!isActive) return
        setError(getErrorMessage(error, 'Failed to load claims'))
      } finally {
        if (isActive) {
          setLoading(false)
        }
      }
    }

    void syncClaims()

    return () => {
      isActive = false
    }
  }, [router, user?.email])

  const requestFlowConfig = async (input?: {
    method?: 'GET' | 'POST' | 'DELETE'
    flowId?: string
    body?: unknown
  }) => {
    const {
      data: { session },
    } = await supabase.auth.getSession()

    if (!session?.access_token) {
      throw new Error('Your session expired. Please sign in again.')
    }

    const response = await fetch(
      input?.flowId ? `/api/admin/claim-flows/${encodeURIComponent(input.flowId)}` : '/api/admin/claim-flows',
      {
        method: input?.method || 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: input?.body ? JSON.stringify(input.body) : undefined,
      }
    )

    const result = (await response.json().catch(() => null)) as ClaimFlowResponse | null

    if (!response.ok) {
      throw new Error(result?.error || 'Failed to load the claim flow configuration.')
    }

    return result
  }

  const loadFlowConfiguration = async () => {
    setFlowModalLoading(true)
    setFlowModalError('')

    try {
      const result = await requestFlowConfig()
      setApprovalFlows(result?.flows || [])
      setApproverOptions(result?.approvers || [])
    } catch (error: unknown) {
      setFlowModalError(getErrorMessage(error, 'Failed to load the claim flows.'))
    } finally {
      setFlowModalLoading(false)
    }
  }

  const openFlowModal = async () => {
    setShowFlowModal(true)
    setFlowDraft(createEmptyFlowDraft())
    await loadFlowConfiguration()
  }

  const selectFlowForEditing = (flow: ClaimApprovalFlow) => {
    setFlowDraft({
      flowId: flow.id,
      name: flow.name,
      sourceDepartment: flow.sourceDepartment,
      isActive: flow.isActive,
      steps:
        flow.steps.length > 0
          ? flow.steps.map((step) => ({
              approverEmail: step.approverEmail,
              approverDepartment: step.approverDepartment,
            }))
          : createEmptyFlowDraft().steps,
    })
    setFlowModalError('')
  }

  const resetFlowDraft = () => {
    setFlowDraft(createEmptyFlowDraft())
    setFlowModalError('')
  }

  const saveFlowDraft = async () => {
    setFlowModalSaving(true)
    setFlowModalError('')

    try {
      const result = await requestFlowConfig({
        method: 'POST',
        body: flowDraft,
      })
      setApprovalFlows(result?.flows || [])
      if (result?.flow) {
        selectFlowForEditing(result.flow)
      } else {
        resetFlowDraft()
      }

      const nextApprovalAccess = await getApprovalWorkspaceAccess()
      setApprovalAccess(nextApprovalAccess)

      if (!nextApprovalAccess.canAccessApprovals) {
        setShowFlowModal(false)
        setClaims([])
        router.replace('/dashboard')
        return
      }
    } catch (error: unknown) {
      setFlowModalError(getErrorMessage(error, 'Failed to save the claim flow.'))
    } finally {
      setFlowModalSaving(false)
    }
  }

  const deleteFlowDraft = async (flowId: string) => {
    const confirmed = window.confirm('Delete this claim flow? Pending claims using it must be cleared first.')
    if (!confirmed) {
      return
    }

    setFlowModalSaving(true)
    setFlowModalError('')

    try {
      await requestFlowConfig({
        method: 'DELETE',
        flowId,
      })
      setApprovalFlows((current) => current.filter((flow) => flow.id !== flowId))
      if (flowDraft.flowId === flowId) {
        resetFlowDraft()
      }

      const nextApprovalAccess = await getApprovalWorkspaceAccess()
      setApprovalAccess(nextApprovalAccess)

      if (!nextApprovalAccess.canAccessApprovals) {
        setShowFlowModal(false)
        setClaims([])
        router.replace('/dashboard')
        return
      }
    } catch (error: unknown) {
      setFlowModalError(getErrorMessage(error, 'Failed to delete the claim flow.'))
    } finally {
      setFlowModalSaving(false)
    }
  }

  const normalizedInitialReportId = initialReportId.trim()
  const isDedicatedReviewPage = normalizedInitialReportId.length > 0

  const filteredClaims = useMemo(
    () =>
      claims.filter((claim) => {
        const matchesStatus = filters.status === 'all' || claim.status === filters.status
        const matchesEmail =
          !filters.email || claim.employee_email.toLowerCase().includes(filters.email.toLowerCase())

        return matchesStatus && matchesEmail
      }),
    [claims, filters.email, filters.status]
  )

  const allClaimGroups = useMemo(() => groupClaimsByClaimId(claims), [claims])
  const filteredClaimGroups = useMemo(() => groupClaimsByClaimId(filteredClaims), [filteredClaims])
  const activeClaimGroup = useMemo(
    () =>
      normalizedInitialReportId
        ? allClaimGroups.find((claimGroup) => claimGroup.claim_id === normalizedInitialReportId) || null
        : null,
    [allClaimGroups, normalizedInitialReportId]
  )
  const getTransitionOptionsForClaim = (claim: Claim) =>
    getClaimTransitionOptions({
      currentStatus: claim.status,
      isCurrentApprover:
        normalizeEmail(claim.current_approver_email) === normalizeEmail(user?.email),
    })

  const getActionablePendingClaimRowIds = (claimGroup: GroupedClaim) =>
    claimGroup.claims
      .filter(
        (claim) =>
          claim.status === pendingApprovalStatus &&
          normalizeEmail(claim.current_approver_email) === normalizeEmail(user?.email)
      )
      .map((claim) => claim.id)

  const openClaimGroupReview = (claimId: string) => {
    router.push(`/dashboard/admin/reports/${encodeURIComponent(claimId)}`)
  }

  const renderClaimGroupActions = (claimGroup: GroupedClaim) => {
    const actionablePendingClaimRowIds = getActionablePendingClaimRowIds(claimGroup)
    const approveKey = `group:${claimGroup.claim_id}:Approved`
    const rejectKey = `group:${claimGroup.claim_id}:Rejected`

    return (
      <div className="flex flex-col gap-2">
        <button
          onClick={() => openClaimGroupReview(claimGroup.claim_id)}
          className="secondary-button min-h-11 px-4 sm:w-auto"
        >
          Expand
        </button>
        {actionablePendingClaimRowIds.length > 0 && (
          <>
            <button
              onClick={() =>
                void handleClaimGroupBulkUpdate(claimGroup.claim_id, actionablePendingClaimRowIds, 'Approved')
              }
              disabled={updatingId === approveKey}
              className="primary-button min-h-11 px-4 sm:w-auto"
            >
              {updatingId === approveKey
                ? 'Approving...'
                : `Approve pending (${actionablePendingClaimRowIds.length})`}
            </button>
            <button
              onClick={() =>
                void handleClaimGroupBulkUpdate(claimGroup.claim_id, actionablePendingClaimRowIds, 'Rejected')
              }
              disabled={updatingId === rejectKey}
              className="secondary-button min-h-11 px-4 sm:w-auto"
            >
              {updatingId === rejectKey
                ? 'Rejecting...'
                : `Reject pending (${actionablePendingClaimRowIds.length})`}
            </button>
          </>
        )}
      </div>
    )
  }

  const renderClaimGroupExpenseItems = (claimGroup: GroupedClaim) => (
    <div className="grid gap-4">
        {claimGroup.claims.map((claim) => {
          const transitionOptions = getTransitionOptionsForClaim(claim)
          const canApprove = transitionOptions.includes('Approved')
          const canReject = transitionOptions.includes('Rejected')
          const approveKey = `claim:${claim.id}:Approved`
          const rejectKey = `claim:${claim.id}:Rejected`
          const isClaimUpdating = updatingId === approveKey || updatingId === rejectKey
          const isRejectingClaim = activeRejectClaimId === claim.id
          const rejectionDraft = claimRejectionDrafts[claim.id] ?? claim.rejection_reason ?? ''

          return (
            <div
              key={claim.id}
              className="rounded-[20px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]"
            >
              <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                <div className="space-y-2">
                  <p className="font-semibold text-[var(--page-ink)]">
                    Expense {claim.claim_item_number || 1}
                  </p>
                  <p className="text-sm font-medium text-[var(--page-ink)]">
                    {claim.claim_title || 'Untitled claim'}
                  </p>
                  <p className="text-sm text-[var(--page-ink-soft)]">
                    Claim type {claim.claim_type || 'Unspecified claim'}
                  </p>
                  <p className="text-sm text-[var(--page-ink-soft)]">Contact {claim.phone || '-'}</p>
                  <p className="text-sm text-[var(--page-ink-soft)]">
                    Issue date {formatDate(claim.claim_date)}
                  </p>
                  <p className="text-sm text-[var(--page-ink-soft)]">
                    Department {claim.department}
                  </p>
                  <p className="text-sm text-[var(--page-ink-soft)]">
                    Submitted {formatDateTime(claim.date_submitted)}
                  </p>
                  <p className="text-sm text-[var(--page-ink-soft)]">
                    Stage{' '}
                    {getClaimStageDescription({
                      status: claim.status,
                      currentApprovalStep: claim.current_approval_step,
                      currentApproverDepartment: claim.current_approver_department,
                      currentApproverEmail: claim.current_approver_email,
                    })}
                  </p>
                  <p className="text-sm text-[var(--page-ink-soft)]">
                    Current reviewer {claim.current_approver_email || 'None'}
                  </p>
                  <p className="text-sm text-[var(--page-ink-soft)]">
                    Current reviewer department {claim.current_approver_department || 'None'}
                  </p>
                  <p className="text-sm font-semibold text-[var(--page-ink)]">
                    {currencyFormatter.format(claim.amount)}
                  </p>
                </div>

                <div className="grid gap-3 xl:min-w-[22rem]">
                  <div className="flex flex-wrap gap-2">
                    <span className={getStatusClassName(claim.status)}>{claim.status}</span>

                    <span
                      className={
                        claim.notified ? 'status-badge status-approved' : 'status-badge status-pending'
                      }
                    >
                      {claim.notified ? 'Sent' : 'Waiting'}
                    </span>
                  </div>

                  {isRejectingClaim ? (
                    <div className="rounded-[18px] border border-[rgba(23,43,77,0.08)] bg-[rgba(248,251,255,0.98)] p-3">
                      <label
                        htmlFor={`reject-reason-${claim.id}`}
                        className="form-label mb-2 block text-xs"
                      >
                        Rejection reason
                      </label>
                      <textarea
                        id={`reject-reason-${claim.id}`}
                        value={rejectionDraft}
                        onChange={(e) =>
                          setClaimRejectionDrafts((current) => ({
                            ...current,
                            [claim.id]: e.target.value,
                          }))
                        }
                        placeholder="Explain why this expense is being rejected"
                        className="field-textarea min-h-[96px]"
                      />
                    </div>
                  ) : (
                    <p className="text-sm text-[var(--page-ink-soft)]">
                      Rejection reason: {claim.rejection_reason || '-'}
                    </p>
                  )}

                  {canApprove || canReject ? (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      {canApprove && (
                        <button
                          onClick={() => void handleSingleClaimDecision(claim, 'Approved')}
                          disabled={isClaimUpdating}
                          className="primary-button min-h-11 px-4 sm:w-auto"
                        >
                          {updatingId === approveKey ? 'Approving...' : 'Approve'}
                        </button>
                      )}
                      {canReject && (
                        <>
                          {isRejectingClaim ? (
                            <>
                              <button
                                onClick={() =>
                                  void handleSingleClaimDecision(
                                    claim,
                                    'Rejected',
                                    rejectionDraft
                                  )
                                }
                                disabled={isClaimUpdating}
                                className="secondary-button min-h-11 px-4 sm:w-auto"
                              >
                                {updatingId === rejectKey ? 'Rejecting...' : 'Save rejection'}
                              </button>
                              <button
                                onClick={() => {
                                  setActiveRejectClaimId(null)
                                  setClaimRejectionDrafts((current) => {
                                    const nextDrafts = { ...current }
                                    delete nextDrafts[claim.id]
                                    return nextDrafts
                                  })
                                }}
                                disabled={isClaimUpdating}
                                className="ghost-button min-h-11 px-4 sm:w-auto"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              onClick={() => {
                                setActiveRejectClaimId(claim.id)
                                setClaimRejectionDrafts((current) => ({
                                  ...current,
                                  [claim.id]: current[claim.id] ?? claim.rejection_reason ?? '',
                                }))
                              }}
                              disabled={isClaimUpdating}
                              className="secondary-button min-h-11 px-4 sm:w-auto"
                            >
                              Reject
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm font-medium text-[var(--page-ink-soft)]">
                      Final decision recorded.
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4">
                <ClaimReceiptPreview
                  claimRowId={claim.id}
                  claimTitle={claim.claim_title}
                />
              </div>
            </div>
          )
        })}
    </div>
  )

  const applyClaimUpdates = (updatedClaims: UpdatedClaim[]) => {
    const updatedClaimsById = new Map(updatedClaims.map((claim) => [claim.id, claim]))

    setClaims((prev) =>
      prev.map((currentClaim) => {
        const updatedClaim = updatedClaimsById.get(currentClaim.id)

        if (!updatedClaim) {
          return currentClaim
        }

        return {
          ...currentClaim,
          status: updatedClaim.status,
          rejection_reason: updatedClaim.rejection_reason,
          notified: updatedClaim.notified,
          reviewed_by: updatedClaim.reviewed_by,
          current_approval_step: updatedClaim.current_approval_step,
          current_approver_email: updatedClaim.current_approver_email,
          current_approver_department: updatedClaim.current_approver_department,
        }
      })
    )

    if (updatedClaimsById.has(activeRejectClaimId || '')) {
      setActiveRejectClaimId(null)
    }

    setClaimRejectionDrafts((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([claimRowId]) => !updatedClaimsById.has(claimRowId))
      )
    )
  }

  const requestClaimStatusUpdate = async ({
    claimRowIds,
    status,
    rejectionReason,
  }: {
    claimRowIds: string[]
    status: ClaimStatus
    rejectionReason?: string | null
  }) => {
    const {
      data: { session },
    } = await supabase.auth.getSession()

    if (!session?.access_token) {
      throw new Error('Your session expired. Please sign in again.')
    }

    const response = await fetch('/api/admin/claims/status', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        claimRowId: claimRowIds.length === 1 ? claimRowIds[0] : undefined,
        claimRowIds,
        status,
        rejectionReason: rejectionReason || null,
      }),
    })

    const result = (await response.json().catch(() => null)) as ClaimStatusUpdateResponse | null

    if (!response.ok) {
      throw new Error(result?.error || 'Failed to update claim')
    }

    return result
  }

  const handleSingleClaimDecision = async (
    claim: Claim,
    status: Extract<ClaimStatus, 'Approved' | 'Rejected'>,
    rejectionReasonInput?: string
  ) => {
    let rejectionReason: string | undefined

    if (status === 'Rejected') {
      rejectionReason = rejectionReasonInput?.trim()

      if (!rejectionReason) {
        setError('A rejection reason is required when rejecting an individual expense.')
        return
      }
    }

    setUpdatingId(`claim:${claim.id}:${status}`)
    setError('')

    try {
      const result = await requestClaimStatusUpdate({
        claimRowIds: [claim.id],
        status,
        rejectionReason,
      })

      if (result?.updatedClaims?.length) {
        applyClaimUpdates(result.updatedClaims)
      } else {
        await loadClaims()
      }
    } catch (error: unknown) {
      setError(getErrorMessage(error, `Failed to ${status.toLowerCase()} this expense`))
    } finally {
      setUpdatingId(null)
    }
  }

  const handleClaimGroupBulkUpdate = async (
    claimId: string,
    claimRowIds: string[],
    status: Extract<ClaimStatus, 'Approved' | 'Rejected'>
  ) => {
    if (claimRowIds.length === 0) {
      return
    }

    let rejectionReason: string | undefined

    if (status === 'Rejected') {
      const promptedReason = window.prompt(
        `Enter one rejection reason for all pending items in Claim ID ${claimId}.`
      )

      if (promptedReason === null) {
        return
      }

      rejectionReason = promptedReason.trim()

      if (!rejectionReason) {
        setError('A rejection reason is required when rejecting all pending items.')
        return
      }
    }

    setUpdatingId(`group:${claimId}:${status}`)
    setError('')

    try {
      const result = await requestClaimStatusUpdate({
        claimRowIds,
        status,
        rejectionReason,
      })

      if (result?.updatedClaims?.length) {
        applyClaimUpdates(result.updatedClaims)
      } else {
        await loadClaims()
      }
    } catch (error: unknown) {
      setError(getErrorMessage(error, `Failed to ${status.toLowerCase()} the claim group`))
    } finally {
      setUpdatingId(null)
    }
  }

  const handleExportCSV = async () => {
    try {
      const csv = await exportClaimsToCSV(filteredClaims)
      const blob = new Blob([csv], { type: 'text/csv' })
      const url = window.URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `claims-export-${new Date().toISOString().split('T')[0]}.csv`
      anchor.click()
      window.URL.revokeObjectURL(url)
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to export CSV'))
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center px-4">
        <div className="surface-card animate-rise max-w-md px-8 py-10 text-center">
          <span className="eyebrow">{isDedicatedReviewPage ? 'Report Review' : 'Admin Queue'}</span>
          <h2 className="mt-5 text-3xl font-semibold tracking-tight">
            {isDedicatedReviewPage ? 'Opening report review' : 'Loading claims'}
          </h2>
          <p className="body-copy mt-3">
            {isDedicatedReviewPage
              ? 'Pulling the expenses, receipt previews, and approval state for this report.'
              : 'Pulling the latest review queue, employee submissions, and export data.'}
          </p>
        </div>
      </div>
    )
  }

  if (isDedicatedReviewPage) {
    if (!activeClaimGroup) {
      return (
        <div className="space-y-6">
          <section className="surface-card animate-rise p-6 sm:p-8">
            <span className="eyebrow">Report Review</span>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight">That report could not be opened</h2>
            <p className="body-copy mt-2 max-w-2xl">
              The report may have been deleted, moved out of your department access, or never existed.
              Return to the review dashboard and open another one.
            </p>
            <div className="mt-6">
              <button
                onClick={() => router.push('/dashboard/admin')}
                className="secondary-button sm:w-auto"
              >
                Back to review dashboard
              </button>
            </div>
          </section>
        </div>
      )
    }

    const actionablePendingClaimRowIds = getActionablePendingClaimRowIds(activeClaimGroup)
    const pendingItemCount = activeClaimGroup.claims.filter(
      (claim) => claim.status === pendingApprovalStatus
    ).length
    const approveKey = `group:${activeClaimGroup.claim_id}:Approved`
    const rejectKey = `group:${activeClaimGroup.claim_id}:Rejected`

    return (
      <div className="space-y-6">
        <section className="surface-card animate-rise p-5 sm:p-6">
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  onClick={() => router.push('/dashboard/admin')}
                  className="ghost-button min-h-9 px-4 text-sm sm:w-auto"
                >
                  Back to review dashboard
                </button>
                <span className="status-badge status-pending">{activeClaimGroup.claim_id}</span>
              </div>

              <div className="space-y-4">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-[var(--page-ink)] sm:text-[2rem]">
                    {activeClaimGroup.claims[0]?.employee_name || 'Report review'}
                  </h1>
                  <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                    Review the submitted expenses, receipt images, and approval status for this report.
                  </p>
                </div>

                <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
                  <div className="rounded-[18px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-3 shadow-[0_14px_30px_-26px_rgba(31,45,61,0.12)]">
                    <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-[var(--page-ink-soft)]">
                      Employee
                    </p>
                    <p className="mt-1 text-sm font-medium text-[var(--page-ink)]">
                      {activeClaimGroup.claims[0]?.employee_email || 'No email recorded'}
                    </p>
                  </div>
                  <div className="rounded-[18px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-3 shadow-[0_14px_30px_-26px_rgba(31,45,61,0.12)]">
                    <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-[var(--page-ink-soft)]">
                      Department
                    </p>
                    <p className="mt-1 text-sm leading-6 text-[var(--page-ink-soft)]">
                      {activeClaimGroup.claims[0]?.department || 'No department recorded'}
                    </p>
                  </div>
                  <div className="rounded-[18px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-3 shadow-[0_14px_30px_-26px_rgba(31,45,61,0.12)]">
                    <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-[var(--page-ink-soft)]">
                      Latest submitted
                    </p>
                    <p className="mt-1 text-sm font-medium text-[var(--page-ink)]">
                      {formatDateTime(activeClaimGroup.latestSubmitted)}
                    </p>
                  </div>
                  <div className="rounded-[18px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-3 shadow-[0_14px_30px_-26px_rgba(31,45,61,0.12)]">
                    <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-[var(--page-ink-soft)]">
                      Status summary
                    </p>
                    <p className="mt-1 text-sm leading-6 text-[var(--page-ink-soft)]">
                      {formatClaimGroupStatusSummary(activeClaimGroup)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                {actionablePendingClaimRowIds.length > 0 && (
                  <>
                    <button
                      onClick={() =>
                        void handleClaimGroupBulkUpdate(
                          activeClaimGroup.claim_id,
                          actionablePendingClaimRowIds,
                          'Approved'
                        )
                      }
                      disabled={updatingId === approveKey}
                      className="primary-button min-h-10 px-4 text-sm sm:w-auto"
                    >
                      {updatingId === approveKey
                        ? 'Approving...'
                        : `Approve pending (${actionablePendingClaimRowIds.length})`}
                    </button>
                    <button
                      onClick={() =>
                        void handleClaimGroupBulkUpdate(
                          activeClaimGroup.claim_id,
                          actionablePendingClaimRowIds,
                          'Rejected'
                        )
                      }
                      disabled={updatingId === rejectKey}
                      className="secondary-button min-h-10 px-4 text-sm sm:w-auto"
                    >
                      {updatingId === rejectKey
                        ? 'Rejecting...'
                        : `Reject pending (${actionablePendingClaimRowIds.length})`}
                    </button>
                  </>
                )}
              </div>
            </div>

            <aside className="rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-white p-5 shadow-[0_20px_40px_-30px_rgba(31,45,61,0.14)]">
              <p className="text-[0.72rem] font-semibold uppercase tracking-[0.2em] text-[var(--page-ink-soft)]">
                Summary
              </p>

              <dl className="mt-4 space-y-3">
                <div className="flex items-center justify-between gap-4 border-b border-[rgba(183,200,223,0.1)] pb-3">
                  <dt className="text-sm text-[var(--page-ink-soft)]">Total amount</dt>
                  <dd className="text-base font-semibold text-[var(--page-ink)]">
                    {currencyFormatter.format(activeClaimGroup.totalAmount)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-b border-[rgba(183,200,223,0.1)] pb-3">
                  <dt className="text-sm text-[var(--page-ink-soft)]">Expenses</dt>
                  <dd className="text-base font-semibold text-[var(--page-ink)]">
                    {activeClaimGroup.claimCount}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-b border-[rgba(183,200,223,0.1)] pb-3">
                  <dt className="text-sm text-[var(--page-ink-soft)]">Pending items</dt>
                  <dd className="text-base font-semibold text-[var(--page-ink)]">{pendingItemCount}</dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-sm text-[var(--page-ink-soft)]">Ready for your review</dt>
                  <dd className="text-base font-semibold text-[var(--page-ink)]">
                    {actionablePendingClaimRowIds.length}
                  </dd>
                </div>
              </dl>
            </aside>
          </div>

          {error && (
            <div className="mt-6 rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
              {error}
            </div>
          )}

          <div className="mt-6 border-t border-[rgba(183,200,223,0.12)] pt-6">
            <h3 className="text-lg font-semibold tracking-tight text-[var(--page-ink)] sm:text-xl">
              Expenses
            </h3>
            <div className="mt-5">
              {renderClaimGroupExpenseItems(activeClaimGroup)}
            </div>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <section className="surface-card animate-rise animate-delay-1 p-6 sm:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <span className="eyebrow">Queue Filters</span>
            <h3 className="mt-4 text-3xl font-semibold tracking-tight">Report Review Dashboard</h3>
            <p className="body-copy mt-2">
              Narrow the list, export the current view, and expand a Claim ID into item-level
              decisions.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            {userCanManageFlows && (
              <button onClick={() => void openFlowModal()} className="secondary-button sm:w-auto">
                Claim flow
              </button>
            )}
            <button onClick={() => void loadClaims()} className="secondary-button sm:w-auto">
              Refresh queue
            </button>
            <button onClick={handleExportCSV} className="primary-button sm:w-auto">
              Export CSV
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-6 rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
            {error}
          </div>
        )}

        <div className="mt-8 grid gap-4 lg:grid-cols-[0.42fr_0.58fr]">
          <div>
            <label htmlFor="statusFilter" className="form-label">
              Filter by Status
            </label>
            <select
              id="statusFilter"
              value={filters.status}
              onChange={(e) =>
                setFilters((current) => ({
                  ...current,
                  status: e.target.value as 'all' | ClaimStatus,
                }))
              }
              className="field-select"
            >
              <option value="all">All statuses</option>
              <option value="Pending Approval">Pending approval</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          <div>
            <label htmlFor="emailFilter" className="form-label">
              Filter by Employee Email
            </label>
            <input
              id="emailFilter"
              type="email"
              placeholder="Search employee email"
              value={filters.email}
              onChange={(e) =>
                setFilters((current) => ({
                  ...current,
                  email: e.target.value,
                }))
              }
              className="field-input"
            />
          </div>
        </div>

        <div className="mt-8">
          {filteredClaimGroups.length === 0 ? (
            <div className="empty-state">
              No claims match the current filters. Try widening the status or email search.
            </div>
          ) : (
            <>
              <div className="space-y-4 md:hidden">
                {filteredClaimGroups.map((claimGroup) => {
                  return (
                    <article
                      key={claimGroup.claim_id}
                      className="rounded-[26px] border border-[rgba(23,43,77,0.08)] bg-white p-4 shadow-[0_18px_40px_-30px_rgba(31,45,61,0.14)]"
                    >
                      <div className="flex flex-col gap-4">
                        <div className="space-y-3">
                          <div>
                            <p className="font-mono text-sm font-semibold break-words text-[var(--page-ink)]">
                              {claimGroup.claim_id}
                            </p>
                            <p className="mt-2 text-sm font-medium text-[var(--page-ink)]">
                              {getClaimGroupTitleSummary(claimGroup)}
                            </p>
                            <p className="mt-2 text-base font-semibold text-[var(--page-ink)]">
                              {claimGroup.claims[0]?.employee_name}
                            </p>
                            <p className="mt-2 break-all text-sm text-[var(--page-ink-soft)]">
                              {claimGroup.claims[0]?.employee_email}
                            </p>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <div className="rounded-[18px] bg-[rgba(244,248,255,0.95)] px-3 py-3">
                              <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                                Items
                              </p>
                              <p className="mt-2 text-lg font-semibold text-[var(--page-ink)]">
                                {claimGroup.claimCount}
                              </p>
                            </div>
                            <div className="rounded-[18px] bg-[rgba(244,248,255,0.95)] px-3 py-3">
                              <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                                Total
                              </p>
                              <p className="mt-2 text-lg font-semibold text-[var(--page-ink)]">
                                {currencyFormatter.format(claimGroup.totalAmount)}
                              </p>
                            </div>
                          </div>

                          <div className="rounded-[20px] bg-[rgba(244,248,255,0.95)] px-4 py-4">
                            <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                              Latest submitted
                            </p>
                            <p className="mt-2 text-sm font-medium text-[var(--page-ink)]">
                              {formatDateTime(claimGroup.latestSubmitted)}
                            </p>
                            <p className="mt-4 text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                              Status summary
                            </p>
                            <p className="mt-2 text-sm text-[var(--page-ink)]">
                              {formatClaimGroupStatusSummary(claimGroup)}
                            </p>
                          </div>
                        </div>

                        {renderClaimGroupActions(claimGroup)}
                      </div>
                    </article>
                  )
                })}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Claim ID</th>
                      <th>Employee</th>
                      <th>Items</th>
                      <th>Total Amount</th>
                      <th>Latest Submitted</th>
                      <th>Status Summary</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredClaimGroups.map((claimGroup) => {
                      return (
                        <tr key={claimGroup.claim_id}>
                          <td>
                            <p className="font-mono text-sm font-semibold break-words text-[var(--page-ink)]">
                              {claimGroup.claim_id}
                            </p>
                            <p className="mt-2 text-sm font-medium text-[var(--page-ink)]">
                              {getClaimGroupTitleSummary(claimGroup)}
                            </p>
                            <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                              Open report review
                            </p>
                          </td>
                          <td>
                            <p className="font-semibold text-[var(--page-ink)]">
                              {claimGroup.claims[0]?.employee_name}
                            </p>
                            <p className="mt-2 break-all text-sm text-[var(--page-ink-soft)]">
                              {claimGroup.claims[0]?.employee_email}
                            </p>
                          </td>
                          <td className="text-[var(--page-ink-soft)]">{claimGroup.claimCount}</td>
                          <td className="font-semibold text-[var(--page-ink)]">
                            {currencyFormatter.format(claimGroup.totalAmount)}
                          </td>
                          <td className="text-[var(--page-ink-soft)]">
                            {formatDateTime(claimGroup.latestSubmitted)}
                          </td>
                          <td className="text-[var(--page-ink-soft)]">
                            {formatClaimGroupStatusSummary(claimGroup)}
                          </td>
                          <td>{renderClaimGroupActions(claimGroup)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <p className="mt-6 text-sm text-[var(--page-ink-soft)]">
          Showing {filteredClaimGroups.length} Claim ID{filteredClaimGroups.length === 1 ? '' : 's'} covering{' '}
          {filteredClaims.length} claim item{filteredClaims.length === 1 ? '' : 's'}.
        </p>
      </section>

      {showFlowModal && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[rgba(10,18,30,0.52)] px-4 py-6">
          <div className="surface-card w-full max-w-6xl p-6 sm:p-8">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <span className="eyebrow">Claim Flow Configuration</span>
                <h3 className="mt-4 text-3xl font-semibold tracking-tight">
                  Configure up to {maxClaimFlowSteps} referral steps per approval flow
                </h3>
                <p className="body-copy mt-2 max-w-3xl">
                  Build the path a claim should follow from the submitting department through each
                  email-based reviewer. Only one active flow should normally exist for each source
                  department.
                </p>
              </div>

              <button
                onClick={() => setShowFlowModal(false)}
                className="secondary-button min-h-11 px-4 sm:w-auto"
              >
                Close
              </button>
            </div>

            {flowModalError && (
              <div className="mt-6 rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
                {flowModalError}
              </div>
            )}

            <div className="mt-8 grid gap-6 xl:grid-cols-[0.92fr_1.08fr]">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[var(--page-ink-soft)]">
                      Existing flows
                    </p>
                    <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                      Choose one to edit, or start a fresh routing flow.
                    </p>
                  </div>

                  <button onClick={resetFlowDraft} className="secondary-button min-h-11 px-4 sm:w-auto">
                    New flow
                  </button>
                </div>

                {flowModalLoading ? (
                  <div className="empty-state">Loading current flow configuration...</div>
                ) : approvalFlows.length === 0 ? (
                  <div className="empty-state">
                    No approval flows exist yet. Create the first one on the right.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {approvalFlows.map((flow) => (
                      <article
                        key={flow.id}
                        className={`rounded-[22px] border px-4 py-4 ${
                          flowDraft.flowId === flow.id
                            ? 'border-[rgba(108,144,186,0.3)] bg-[rgba(108,144,186,0.12)]'
                            : 'border-[rgba(23,43,77,0.08)] bg-white shadow-[0_18px_34px_-28px_rgba(31,45,61,0.12)]'
                        }`}
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <p className="font-semibold text-[var(--page-ink)]">{flow.name}</p>
                            <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                              Source department: {flow.sourceDepartment}
                            </p>
                            <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                              {flow.isActive ? 'Active flow' : 'Inactive flow'} - {flow.steps.length} referral
                              {flow.steps.length === 1 ? '' : 's'}
                            </p>
                            <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                              Configured by {flow.configuredByEmail}
                            </p>
                          </div>

                          <div className="flex flex-col gap-2 sm:flex-row">
                            <button
                              onClick={() => selectFlowForEditing(flow)}
                              className="secondary-button min-h-11 px-4 sm:w-auto"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => void deleteFlowDraft(flow.id)}
                              disabled={flowModalSaving}
                              className="secondary-button min-h-11 px-4 sm:w-auto"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-white p-5 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="form-label" htmlFor="flowName">
                      Flow name
                    </label>
                    <input
                      id="flowName"
                      type="text"
                      value={flowDraft.name}
                      onChange={(event) =>
                        setFlowDraft((current) => ({
                          ...current,
                          name: event.target.value,
                        }))
                      }
                      placeholder="Healthcare IT Service standard flow"
                      className="field-input"
                    />
                  </div>

                  <div>
                    <label className="form-label" htmlFor="sourceDepartment">
                      Source department
                    </label>
                    <select
                      id="sourceDepartment"
                      value={flowDraft.sourceDepartment}
                      onChange={(event) =>
                        setFlowDraft((current) => ({
                          ...current,
                          sourceDepartment: event.target.value,
                        }))
                      }
                      className="field-select"
                    >
                      <option value="">Choose department</option>
                      {claimFlowDepartmentOptions.map((department) => (
                        <option key={department} value={department}>
                          {department}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <label className="mt-4 flex items-center gap-3 text-sm font-medium text-[var(--page-ink)]">
                  <input
                    type="checkbox"
                    checked={flowDraft.isActive}
                    onChange={(event) =>
                      setFlowDraft((current) => ({
                        ...current,
                        isActive: event.target.checked,
                      }))
                    }
                  />
                  Make this the active flow for the chosen source department
                </label>

                <div className="mt-6 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[var(--page-ink-soft)]">
                      Referral steps
                    </p>
                    <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                      Each step routes the claim to a specific approver email inside the selected department.
                    </p>
                  </div>

                  <button
                    onClick={() =>
                      setFlowDraft((current) =>
                        current.steps.length >= maxClaimFlowSteps
                          ? current
                          : {
                              ...current,
                              steps: [
                                ...current.steps,
                                {
                                  approverEmail: '',
                                  approverDepartment: '',
                                },
                              ],
                            }
                      )
                    }
                    disabled={flowDraft.steps.length >= maxClaimFlowSteps}
                    className="secondary-button min-h-11 px-4 sm:w-auto"
                  >
                    Add referral
                  </button>
                </div>

                <div className="mt-5 space-y-4">
                  {flowDraft.steps.map((step, index) => (
                    <div
                      key={`${flowDraft.flowId || 'new'}-${index}`}
                      className="rounded-[22px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]"
                    >
                      {(() => {
                        const departmentApprovers = getApproversForDepartment(
                          approverOptions,
                          step.approverDepartment
                        )
                        const selectedApprover =
                          departmentApprovers.find(
                            (approver) => approver.email === step.approverEmail
                          ) ||
                          approverOptions.find((approver) => approver.email === step.approverEmail)

                        return (
                          <>
                            <div className="flex items-center justify-between gap-3">
                              <p className="font-semibold text-[var(--page-ink)]">
                                Referral {index + 1}
                              </p>
                              {flowDraft.steps.length > 1 && (
                                <button
                                  onClick={() =>
                                    setFlowDraft((current) => ({
                                      ...current,
                                      steps: current.steps.filter((_, stepIndex) => stepIndex !== index),
                                    }))
                                  }
                                  className="secondary-button min-h-11 px-4 sm:w-auto"
                                >
                                  Remove
                                </button>
                              )}
                            </div>

                            <div className="mt-4 grid gap-4 sm:grid-cols-2">
                              <div>
                                <label className="form-label" htmlFor={`approverDepartment-${index}`}>
                                  Approver department
                                </label>
                                <select
                                  id={`approverDepartment-${index}`}
                                  value={step.approverDepartment}
                                  onChange={(event) =>
                                    setFlowDraft((current) => ({
                                      ...current,
                                      steps: current.steps.map((currentStep, stepIndex) => {
                                        if (stepIndex !== index) {
                                          return currentStep
                                        }

                                        const nextDepartment = event.target.value
                                        const nextDepartmentApprovers = getApproversForDepartment(
                                          approverOptions,
                                          nextDepartment
                                        )
                                        const keepsCurrentApprover = nextDepartmentApprovers.some(
                                          (approver) => approver.email === currentStep.approverEmail
                                        )

                                        return {
                                          ...currentStep,
                                          approverDepartment: nextDepartment,
                                          approverEmail: keepsCurrentApprover ? currentStep.approverEmail : '',
                                        }
                                      }),
                                    }))
                                  }
                                  className="field-select"
                                >
                                  <option value="">Choose department</option>
                                  {claimFlowDepartmentOptions.map((department) => (
                                    <option key={department} value={department}>
                                      {department}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label className="form-label" htmlFor={`approverEmail-${index}`}>
                                  Approver name and email
                                </label>
                                <select
                                  id={`approverEmail-${index}`}
                                  value={step.approverEmail}
                                  onChange={(event) =>
                                    setFlowDraft((current) => ({
                                      ...current,
                                      steps: current.steps.map((currentStep, stepIndex) =>
                                        stepIndex === index
                                          ? { ...currentStep, approverEmail: event.target.value }
                                          : currentStep
                                      ),
                                    }))
                                  }
                                  disabled={!step.approverDepartment}
                                  className="field-select"
                                >
                                  <option value="">
                                    {step.approverDepartment
                                      ? 'Choose approver from department'
                                      : 'Choose department first'}
                                  </option>
                                  {departmentApprovers.map((approver) => (
                                    <option key={approver.id} value={approver.email}>
                                      {approver.name} - {approver.email}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <p className="mt-3 text-xs text-[var(--page-ink-soft)]">
                              {step.approverDepartment
                                ? departmentApprovers.length > 0
                                  ? `Available approvers from ${step.approverDepartment}: ${departmentApprovers
                                      .slice(0, 4)
                                      .map((approver) => approver.name)
                                      .join(', ')}`
                                  : `No users are assigned to ${step.approverDepartment} yet.`
                                : 'Pick a department first, then choose an approver from that department only.'}
                            </p>

                            {selectedApprover && step.approverDepartment && (
                              <p className="mt-2 text-xs text-[var(--page-ink-soft)]">
                                Selected approver: {selectedApprover.name} ({selectedApprover.email})
                              </p>
                            )}
                          </>
                        )
                      })()}
                    </div>
                  ))}
                </div>

                <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
                  <button onClick={resetFlowDraft} className="secondary-button min-h-11 px-4 sm:w-auto">
                    Reset form
                  </button>
                  <button
                    onClick={() => void saveFlowDraft()}
                    disabled={flowModalSaving}
                    className="primary-button min-h-11 px-4 sm:w-auto"
                  >
                    {flowModalSaving ? 'Saving flow...' : flowDraft.flowId ? 'Save flow changes' : 'Create flow'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
