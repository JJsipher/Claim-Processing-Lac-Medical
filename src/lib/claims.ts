export type ClaimStatus = 'Pending Approval' | 'Approved' | 'Rejected'

export const claimStatusOptions: ClaimStatus[] = ['Pending Approval', 'Approved', 'Rejected']

export const isPendingClaimStatus = (status: string) => status === 'Pending Approval'

export const getClaimStatusTone = (status: string) => {
  if (status === 'Approved') {
    return 'approved'
  }

  if (status === 'Rejected') {
    return 'rejected'
  }

  return 'pending'
}

type ClaimRowLike = {
  claim_id: string
  claim_item_number?: number | null
  date_submitted: string
  amount: number
  status: string
}

export type ClaimGroup<T extends ClaimRowLike> = {
  claim_id: string
  claims: T[]
  claimCount: number
  totalAmount: number
  latestSubmitted: string
  pendingCount: number
  approvedCount: number
  rejectedCount: number
}

const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
})

const toTimestamp = (value?: string | null) => {
  if (!value) {
    return 0
  }

  const timestamp = new Date(value).getTime()
  return Number.isFinite(timestamp) ? timestamp : 0
}

export const groupClaimsByClaimId = <T extends ClaimRowLike>(claims: T[]): ClaimGroup<T>[] =>
  Object.values(
    claims.reduce<Record<string, ClaimGroup<T>>>((accumulator, claim) => {
      const currentGroup = accumulator[claim.claim_id] || {
        claim_id: claim.claim_id,
        claims: [],
        claimCount: 0,
        totalAmount: 0,
        latestSubmitted: claim.date_submitted,
        pendingCount: 0,
        approvedCount: 0,
        rejectedCount: 0,
      }

      currentGroup.claims.push(claim)
      currentGroup.claimCount += 1
      currentGroup.totalAmount += claim.amount

      if (claim.status === 'Approved') {
        currentGroup.approvedCount += 1
      } else if (claim.status === 'Rejected') {
        currentGroup.rejectedCount += 1
      } else {
        currentGroup.pendingCount += 1
      }

      if (toTimestamp(claim.date_submitted) > toTimestamp(currentGroup.latestSubmitted)) {
        currentGroup.latestSubmitted = claim.date_submitted
      }

      accumulator[claim.claim_id] = currentGroup
      return accumulator
    }, {})
  )
    .map((group) => ({
      ...group,
      claims: [...group.claims].sort((left, right) => {
        const dateDifference = toTimestamp(right.date_submitted) - toTimestamp(left.date_submitted)
        if (dateDifference !== 0) {
          return dateDifference
        }

        return (left.claim_item_number || 0) - (right.claim_item_number || 0)
      }),
    }))
    .sort((left, right) => toTimestamp(right.latestSubmitted) - toTimestamp(left.latestSubmitted))

export const formatClaimGroupStatusSummary = (
  group: Pick<ClaimGroup<ClaimRowLike>, 'pendingCount' | 'approvedCount' | 'rejectedCount'>
) => {
  const parts: string[] = []

  if (group.pendingCount > 0) {
    parts.push(`${group.pendingCount} pending`)
  }

  if (group.approvedCount > 0) {
    parts.push(`${group.approvedCount} approved`)
  }

  if (group.rejectedCount > 0) {
    parts.push(`${group.rejectedCount} rejected`)
  }

  return parts.join(' - ') || 'No status yet'
}

export const getClaimGroupTitleSummary = <
  T extends ClaimRowLike & { claim_title?: string | null }
>(
  group: Pick<ClaimGroup<T>, 'claims'>
) => {
  const titles = group.claims
    .map((claim) => claim.claim_title?.trim() || '')
    .filter((title): title is string => title.length > 0)
    .filter((title, index, collection) => collection.indexOf(title) === index)

  if (titles.length === 0) {
    return 'Untitled claim'
  }

  if (titles.length === 1) {
    return titles[0]
  }

  return `${titles[0]} + ${titles.length - 1} more`
}

export const buildClaimStatusMessage = ({
  claimId,
  claimItemNumber,
  claimTitle,
  claimType,
  amount,
  status,
  rejectionReason,
  currentApprovalStep,
  currentApproverDepartment,
  currentApproverEmail,
}: {
  claimId: string
  claimItemNumber?: number | null
  claimTitle?: string | null
  claimType?: string | null
  amount?: number | null
  status: ClaimStatus | string
  rejectionReason?: string | null
  currentApprovalStep?: number | null
  currentApproverDepartment?: string | null
  currentApproverEmail?: string | null
}) => {
  const descriptorParts: string[] = []

  if (typeof claimItemNumber === 'number' && Number.isFinite(claimItemNumber) && claimItemNumber > 0) {
    descriptorParts.push(`item ${claimItemNumber}`)
  }

  if (typeof claimTitle === 'string' && claimTitle.trim().length > 0) {
    descriptorParts.push(claimTitle.trim())
  }

  if (typeof claimType === 'string' && claimType.trim().length > 0) {
    descriptorParts.push(claimType.trim())
  }

  if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) {
    descriptorParts.push(currencyFormatter.format(amount))
  }

  const claimLabel = descriptorParts.length > 0 ? `${claimId} (${descriptorParts.join(' - ')})` : claimId

  if (status === 'Pending Approval') {
    const approverLabel =
      currentApproverDepartment?.trim() ||
      currentApproverEmail?.trim() ||
      'the assigned reviewer'
    const stepLabel =
      typeof currentApprovalStep === 'number' && currentApprovalStep > 0
        ? `approval step ${currentApprovalStep}`
        : 'the next approval step'

    return `Your claim ${claimLabel} is now waiting on ${stepLabel} with ${approverLabel}.`
  }

  if (status === 'Approved') {
    return `Your claim ${claimLabel} has been fully approved.`
  }

  if (status === 'Rejected') {
    return `Your claim ${claimLabel} has been rejected${
      rejectionReason ? ` with reason: ${rejectionReason}` : ''
    }. No further approval steps will run.`
  }

  return `Your claim ${claimLabel} has been updated to ${status}.`
}
