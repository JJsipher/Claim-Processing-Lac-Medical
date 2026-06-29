import type { ClaimStatus } from './claims'

export const pendingApprovalStatus: ClaimStatus = 'Pending Approval'

export const getClaimTransitionOptions = ({
  currentStatus,
  isCurrentApprover,
}: {
  currentStatus: ClaimStatus
  isCurrentApprover: boolean
}) => {
  if (currentStatus !== pendingApprovalStatus || !isCurrentApprover) {
    return [] as ClaimStatus[]
  }

  return ['Approved', 'Rejected'] as ClaimStatus[]
}

export const canTransitionClaimStatus = ({
  currentStatus,
  targetStatus,
  isCurrentApprover,
}: {
  currentStatus: ClaimStatus
  targetStatus: ClaimStatus
  isCurrentApprover: boolean
}) =>
  getClaimTransitionOptions({
    currentStatus,
    isCurrentApprover,
  }).includes(targetStatus)

export const getClaimTransitionActionLabel = ({
  targetStatus,
}: {
  currentStatus: ClaimStatus
  targetStatus: ClaimStatus
}) => {
  if (targetStatus === 'Approved') {
    return 'Approve'
  }

  if (targetStatus === 'Rejected') {
    return 'Reject'
  }

  return targetStatus
}

export const getClaimStageDescription = ({
  status,
  currentApprovalStep,
  currentApproverDepartment,
  currentApproverEmail,
}: {
  status: ClaimStatus
  currentApprovalStep?: number | null
  currentApproverDepartment?: string | null
  currentApproverEmail?: string | null
}) => {
  if (status === pendingApprovalStatus) {
    const approverLabel =
      currentApproverDepartment?.trim() ||
      currentApproverEmail?.trim() ||
      'the assigned reviewer'

    if (typeof currentApprovalStep === 'number' && currentApprovalStep > 0) {
      return `Waiting on approval step ${currentApprovalStep} with ${approverLabel}`
    }

    return `Waiting on approval with ${approverLabel}`
  }

  if (status === 'Approved') {
    return 'Final approval recorded'
  }

  return 'Rejected - no further approval needed'
}
