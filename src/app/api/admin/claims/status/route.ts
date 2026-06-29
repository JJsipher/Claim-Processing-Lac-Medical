import { createClient } from '@supabase/supabase-js'
import { getApprovalWorkspaceAccessByEmail } from '@/lib/approval-access'
import { canTransitionClaimStatus } from '@/lib/claim-approval'
import { normalizeEmail } from '@/lib/claim-flows'
import { getNextEligibleApprovalStep, type ApprovalRoutingStep } from '@/lib/approval-routing'
import { getUserDepartmentAccessById } from '@/lib/department-access'
import { buildClaimStatusMessage, type ClaimStatus } from '@/lib/claims'
import { supabaseServer } from '@/lib/supabase'

type UpdateClaimStatusRequest = {
  claimRowId?: string
  claimRowIds?: string[]
  claimId?: string
  claimIds?: string[]
  status?: ClaimStatus
  rejectionReason?: string | null
}

type ClaimRecord = {
  id: string
  claim_id: string
  claim_item_number: number | null
  employee_email: string
  department: string
  claim_title: string | null
  claim_type: string | null
  amount: number | null
  status: ClaimStatus
  approval_flow_id: string | null
  current_approval_step: number | null
  current_approver_email: string | null
  current_approver_department: string | null
}

type ClaimFlowStepRecord = {
  flow_id: string
  step_order: number
  approver_email: string
  approver_department: string
}

type UpdatedClaimSnapshot = {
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

const allowedTargetStatuses: ClaimStatus[] = ['Approved', 'Rejected']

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

const getAccessToken = (authorizationHeader: string | null) => {
  if (!authorizationHeader?.startsWith('Bearer ')) {
    return null
  }

  return authorizationHeader.slice('Bearer '.length).trim() || null
}

const isNotificationSchemaMismatchError = (error: unknown) => {
  if (typeof error !== 'object' || error === null || !('message' in error)) {
    return false
  }

  const message = (error as { message?: unknown }).message
  return (
    typeof message === 'string' &&
    ((message.includes("Could not find the '") && message.includes("' column of 'notifications'")) ||
      message.includes('column notifications.') ||
      message.includes('invalid input value for enum notification_type') ||
      message.includes('null value in column "type" of relation "notifications"') ||
      message.includes('null value in column "title" of relation "notifications"') ||
      message.includes('null value in column "body" of relation "notifications"') ||
      message.includes('violates foreign key constraint "notifications_user_id_fkey"'))
  )
}

const getNotificationTypeForClaimStatus = (status: ClaimStatus) => {
  if (status === 'Rejected') {
    return 'request_rejected'
  }

  if (status === 'Approved') {
    return 'booking_completed'
  }

  return 'executive_approval'
}

const getNotificationTitleForClaimStatus = (status: ClaimStatus) => {
  if (status === 'Pending Approval') {
    return 'Claim moved to the next approval step'
  }

  if (status === 'Rejected') {
    return 'Claim rejected'
  }

  if (status === 'Approved') {
    return 'Claim approved'
  }

  return 'Claim update'
}

const getRequestedClaimRowIds = (body: UpdateClaimStatusRequest) => {
  const claimRowIds = new Set<string>()

  if (body.claimRowId?.trim()) {
    claimRowIds.add(body.claimRowId.trim())
  }

  for (const claimRowId of body.claimRowIds || []) {
    const trimmedClaimRowId = claimRowId.trim()
    if (trimmedClaimRowId) {
      claimRowIds.add(trimmedClaimRowId)
    }
  }

  return [...claimRowIds]
}

const getRequestedClaimIds = (body: UpdateClaimStatusRequest) => {
  const claimIds = new Set<string>()

  if (body.claimId?.trim()) {
    claimIds.add(body.claimId.trim())
  }

  for (const claimId of body.claimIds || []) {
    const trimmedClaimId = claimId.trim()
    if (trimmedClaimId) {
      claimIds.add(trimmedClaimId)
    }
  }

  return [...claimIds]
}

const createClaimStatusNotification = async ({
  adminClient,
  userId,
  claim,
  status,
  rejectionReason,
}: {
  adminClient: ReturnType<typeof supabaseServer>
  userId: string
  claim: ClaimRecord | UpdatedClaimSnapshot
  status: ClaimStatus
  rejectionReason: string | null
}) => {
  const message = buildClaimStatusMessage({
    claimId: claim.claim_id,
    claimItemNumber: 'claim_item_number' in claim ? claim.claim_item_number : null,
    claimTitle: 'claim_title' in claim ? claim.claim_title : null,
    claimType: 'claim_type' in claim ? claim.claim_type : null,
    amount: 'amount' in claim ? claim.amount : null,
    status,
    rejectionReason,
    currentApprovalStep: claim.current_approval_step,
    currentApproverDepartment: claim.current_approver_department,
    currentApproverEmail: claim.current_approver_email,
  })
  const title = getNotificationTitleForClaimStatus(status)

  const notificationPayload = {
    user_id: userId,
    type: getNotificationTypeForClaimStatus(status),
    title,
    body: message,
    message,
  }

  const notificationPayloadVariants = [
    {
      ...notificationPayload,
      claim_id: claim.claim_id,
    },
    {
      user_id: userId,
      type: notificationPayload.type,
      message,
      claim_id: claim.claim_id,
    },
    {
      user_id: userId,
      type: notificationPayload.type,
      title,
      body: message,
    },
  ]

  let notificationError: unknown = null

  for (const payload of notificationPayloadVariants) {
    const result = await adminClient.from('notifications').insert([payload])

    if (!result.error) {
      notificationError = null
      break
    }

    if (!isNotificationSchemaMismatchError(result.error)) {
      notificationError = result.error
      break
    }

    notificationError = result.error
  }

  if (!notificationError) {
    return {
      notified: true,
      warning: null,
    }
  }

  if (isNotificationSchemaMismatchError(notificationError)) {
    return {
      notified: true,
      warning:
        'The notifications table schema does not match the app yet, so no employee notification was created.',
    }
  }

  throw notificationError
}

const getClaimTransitionError = (claim: ClaimRecord, reviewerEmail: string) => {
  if (claim.status !== 'Pending Approval') {
    return 'This claim already has a final decision and cannot be changed through this workflow.'
  }

  if (!claim.current_approver_email) {
    return 'This claim does not have an assigned reviewer yet. Re-save the active flow or resubmit the claim.'
  }

  if (normalizeEmail(claim.current_approver_email) !== normalizeEmail(reviewerEmail)) {
    return `This claim is currently assigned to ${claim.current_approver_email}, so only that reviewer can act on it.`
  }

  if (!claim.approval_flow_id) {
    return 'This claim is missing its approval flow configuration.'
  }

  if (!claim.current_approval_step || claim.current_approval_step < 1) {
    return 'This claim is missing its current approval step.'
  }

  return null
}

export async function POST(request: Request) {
  try {
    const accessToken = getAccessToken(request.headers.get('authorization'))

    if (!accessToken) {
      return Response.json({ error: 'Missing authorization token.' }, { status: 401 })
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error('Supabase environment variables are not configured correctly.')
    }

    const authClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const {
      data: { user },
      error: authError,
    } = await authClient.auth.getUser(accessToken)

    if (authError || !user) {
      return Response.json({ error: 'Your session is invalid or expired.' }, { status: 401 })
    }

    const body = (await request.json()) as UpdateClaimStatusRequest
    const claimRowIds = getRequestedClaimRowIds(body)
    const claimIds = getRequestedClaimIds(body)
    const targetStatus = body.status
    const rejectionReason =
      targetStatus === 'Rejected' ? body.rejectionReason?.trim() || null : null

    if (
      (claimRowIds.length === 0 && claimIds.length === 0) ||
      !targetStatus ||
      !allowedTargetStatuses.includes(targetStatus)
    ) {
      return Response.json({ error: 'Invalid claim update payload.' }, { status: 400 })
    }

    if (targetStatus === 'Rejected' && !rejectionReason) {
      return Response.json(
        { error: 'A rejection reason is required when rejecting a claim.' },
        { status: 400 }
      )
    }

    const adminProfile = await getUserDepartmentAccessById(user.id)

    if (!adminProfile) {
      return Response.json({ error: 'Your account profile could not be found.' }, { status: 404 })
    }

    if (adminProfile.role === 'super_admin') {
      return Response.json(
        {
          error:
            'Super admins can manage claim flow and claim types, but they cannot approve or reject claims.',
        },
        { status: 403 }
      )
    }

    const reviewerAccess = await getApprovalWorkspaceAccessByEmail(adminProfile.email)

    if (!reviewerAccess.canAccessApprovals) {
      return Response.json(
        { error: 'You are not part of any active approval flow right now.' },
        { status: 403 }
      )
    }

    const adminClient = supabaseServer()

    let claimLookupQuery = adminClient
      .from('claims')
      .select(
        'id, claim_id, claim_item_number, employee_email, department, claim_title, claim_type, amount, status, approval_flow_id, current_approval_step, current_approver_email, current_approver_department'
      )

    claimLookupQuery =
      claimRowIds.length > 0 ? claimLookupQuery.in('id', claimRowIds) : claimLookupQuery.in('claim_id', claimIds)

    const { data: claimRecords, error: claimLookupError } = await claimLookupQuery

    if (claimLookupError) {
      throw claimLookupError
    }

    const matchedClaims = (claimRecords || []) as ClaimRecord[]

    if (
      matchedClaims.some(
        (claim) => !reviewerAccess.reviewerDepartments.includes(claim.department)
      )
    ) {
      return Response.json(
        {
          error:
            'You can only review claims for departments where you are still part of the active approval flow.',
        },
        { status: 403 }
      )
    }

    if (claimRowIds.length > 0) {
      const foundClaimRowIds = new Set(matchedClaims.map((claim) => claim.id))
      const missingClaimRowIds = claimRowIds.filter((claimRowId) => !foundClaimRowIds.has(claimRowId))

      if (missingClaimRowIds.length > 0) {
        return Response.json(
          {
            error:
              missingClaimRowIds.length === 1
                ? 'One claim row was not found.'
                : 'Some claim rows could not be found.',
          },
          { status: 404 }
        )
      }
    } else {
      const foundClaimIds = new Set(matchedClaims.map((claim) => claim.claim_id))
      const missingClaimIds = claimIds.filter((claimId) => !foundClaimIds.has(claimId))

      if (missingClaimIds.length > 0) {
        return Response.json(
          {
            error:
              missingClaimIds.length === 1
                ? `Claim ${missingClaimIds[0]} was not found.`
                : `Claims not found: ${missingClaimIds.join(', ')}.`,
          },
          { status: 404 }
        )
      }
    }

    for (const claim of matchedClaims) {
      const transitionError = getClaimTransitionError(claim, adminProfile.email)
      if (transitionError) {
        return Response.json(
          {
            error:
              matchedClaims.length === 1
                ? transitionError
                : `One or more selected claims cannot be updated. ${transitionError}`,
          },
          { status: 409 }
        )
      }

      if (
        !canTransitionClaimStatus({
          currentStatus: claim.status,
          targetStatus,
          isCurrentApprover: true,
        })
      ) {
        return Response.json(
          {
            error:
              matchedClaims.length === 1
                ? 'Only approve or reject actions are allowed for the current reviewer.'
                : 'One or more selected claims cannot be updated from the current step.',
          },
          { status: 409 }
        )
      }
    }

    const uniqueFlowIds = [
      ...new Set(
        matchedClaims.map((claim) => claim.approval_flow_id).filter((flowId): flowId is string => Boolean(flowId))
      ),
    ]
    const { data: stepRows, error: stepLookupError } = await adminClient
      .from('claim_approval_flow_steps')
      .select('flow_id, step_order, approver_email, approver_department')
      .in('flow_id', uniqueFlowIds)
      .order('step_order', { ascending: true })

    if (stepLookupError) {
      throw stepLookupError
    }

    const stepsByFlowId = new Map<string, ClaimFlowStepRecord[]>()
    for (const step of (stepRows || []) as ClaimFlowStepRecord[]) {
      const currentSteps = stepsByFlowId.get(step.flow_id) || []
      currentSteps.push(step)
      stepsByFlowId.set(step.flow_id, currentSteps)
    }

    const reviewedAt = new Date().toISOString()
    const updatedClaims: UpdatedClaimSnapshot[] = []

    for (const claim of matchedClaims) {
      const flowSteps: ApprovalRoutingStep[] = (stepsByFlowId.get(claim.approval_flow_id || '') || []).map(
        (step) => ({
          stepOrder: step.step_order,
          approverEmail: normalizeEmail(step.approver_email),
          approverDepartment: step.approver_department,
        })
      )
      const nextStep =
        targetStatus === 'Approved'
          ? getNextEligibleApprovalStep(
              flowSteps,
              claim.employee_email,
              (claim.current_approval_step || 0) + 1
            )
          : null

      const resolvedStatus: ClaimStatus = nextStep ? 'Pending Approval' : targetStatus
      const updatePayload = {
        status: resolvedStatus,
        rejection_reason: resolvedStatus === 'Rejected' ? rejectionReason : null,
        reviewed_by: adminProfile.email,
        updated_at: reviewedAt,
        current_approval_step: nextStep ? nextStep.stepOrder : claim.current_approval_step,
        current_approver_email: nextStep ? normalizeEmail(nextStep.approverEmail) : null,
        current_approver_department: nextStep ? nextStep.approverDepartment : null,
      }

      const { error: updateError } = await adminClient.from('claims').update(updatePayload).eq('id', claim.id)

      if (updateError) {
        throw updateError
      }

      updatedClaims.push({
        id: claim.id,
        claim_id: claim.claim_id,
        status: resolvedStatus,
        rejection_reason: resolvedStatus === 'Rejected' ? rejectionReason : null,
        reviewed_by: adminProfile.email,
        current_approval_step: updatePayload.current_approval_step,
        current_approver_email: updatePayload.current_approver_email,
        current_approver_department: updatePayload.current_approver_department,
        notified: claim.status === resolvedStatus ? claim.current_approval_step !== updatePayload.current_approval_step : false,
      })
    }

    let notified = false
    const notifiedClaimRowIds: string[] = []
    const notifiedClaimIds = new Set<string>()
    let notificationWarning: string | null = null

    const employeeEmails = [...new Set(matchedClaims.map((claim) => claim.employee_email))]
    const { data: employeeProfiles, error: employeeProfileError } = await adminClient
      .from('user_profiles')
      .select('id, email')
      .in('email', employeeEmails)

    if (employeeProfileError) {
      throw employeeProfileError
    }

    const employeeProfileByEmail = new Map(
      (employeeProfiles || []).map((profile) => [normalizeEmail(profile.email), profile.id])
    )

    for (const claim of matchedClaims) {
      const updatedClaim = updatedClaims.find((candidate) => candidate.id === claim.id)
      const employeeProfileId = employeeProfileByEmail.get(normalizeEmail(claim.employee_email))

      if (!updatedClaim || !employeeProfileId) {
        continue
      }

      const notificationResult = await createClaimStatusNotification({
        adminClient,
        userId: employeeProfileId,
        claim: {
          ...claim,
          status: updatedClaim.status,
          current_approval_step: updatedClaim.current_approval_step,
          current_approver_email: updatedClaim.current_approver_email,
          current_approver_department: updatedClaim.current_approver_department,
        },
        status: updatedClaim.status,
        rejectionReason: updatedClaim.rejection_reason,
      })

      if (notificationResult.warning && !notificationWarning) {
        notificationWarning = notificationResult.warning
      }

      if (notificationResult.notified) {
        notifiedClaimRowIds.push(claim.id)
        notifiedClaimIds.add(claim.claim_id)
        updatedClaim.notified = true
      }
    }

    if (notifiedClaimRowIds.length > 0) {
      const { error: notifyFlagError } = await adminClient
        .from('claims')
        .update({ notified: true })
        .in('id', notifiedClaimRowIds)

      if (notifyFlagError) {
        throw notifyFlagError
      }

      notified = true
    }

    return Response.json({
      claimId: matchedClaims[0]?.claim_id || claimIds[0] || null,
      claimIds: [...new Set(matchedClaims.map((claim) => claim.claim_id))],
      claimRowId: matchedClaims[0]?.id || claimRowIds[0] || null,
      claimRowIds: matchedClaims.map((claim) => claim.id),
      updatedClaimIds: [...new Set(matchedClaims.map((claim) => claim.claim_id))],
      updatedClaimRowIds: matchedClaims.map((claim) => claim.id),
      status: targetStatus,
      rejectionReason,
      notified,
      notifiedClaimIds: [...notifiedClaimIds],
      notifiedClaimRowIds,
      notificationWarning,
      reviewedBy: adminProfile.email,
      updatedClaims,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to update the claim.') },
      { status: 500 }
    )
  }
}
