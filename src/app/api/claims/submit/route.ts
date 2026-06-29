import { createClient } from '@supabase/supabase-js'
import {
  buildClaimTypeThresholdMap,
  getClaimTypeThresholdViolation,
  getClaimTypeThresholdViolationMessage,
} from '@/lib/claim-type-thresholds'
import {
  maxClaimFlowSteps,
  normalizeClaimApprovalFlow,
  type ClaimApprovalFlowRecord,
} from '@/lib/claim-flows'
import { getNextEligibleApprovalStep } from '@/lib/approval-routing'
import {
  canUseClaimWorkspace,
  getClaimWorkspaceIdentity,
  getUserDepartmentAccessById,
  hasDepartmentAccess,
} from '@/lib/department-access'
import { getExistingClaimGroup, reserveClaimGroup, type ClaimGroupRecord } from '@/lib/report-groups'
import { listClaimTypes } from '@/lib/server-claim-types'
import { supabaseServer } from '@/lib/supabase'

type SubmitClaimItem = {
  employeeId?: string
  employeeName?: string
  employeeEmail?: string
  phone?: string
  claimTitle?: string
  claimType?: string
  claimDate?: string
  amount?: number
  imageUrl?: string
  extractedText?: string
}

type SubmitClaimRequest = SubmitClaimItem & {
  claimId?: string
  claims?: SubmitClaimItem[]
  draftIds?: string[]
}

type NormalizedSubmitClaimItem = {
  employeeId: string
  employeeName: string
  employeeEmail: string
  phone: string
  claimTitle: string
  claimType: string
  claimDate: string
  normalizedClaimDate: string
  amount: number
  imageUrl: string
  extractedText: string
}

type ClaimApprovalFlowStepRow = {
  id: string
  step_order: number
  approver_email: string
  approver_department: string
}

type ClaimApprovalFlowRow = ClaimApprovalFlowRecord & {
  claim_approval_flow_steps?: ClaimApprovalFlowStepRow[]
}

class ValidationError extends Error {}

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

const monthMap: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
}

const normalizeYear = (value: number) => {
  if (value >= 100) {
    return value
  }

  return value >= 70 ? 1900 + value : 2000 + value
}

const toIsoDate = (year: number, month: number, day: number) => {
  const normalizedYear = normalizeYear(year)
  const candidate = new Date(Date.UTC(normalizedYear, month - 1, day))

  if (
    candidate.getUTCFullYear() !== normalizedYear ||
    candidate.getUTCMonth() !== month - 1 ||
    candidate.getUTCDate() !== day
  ) {
    return null
  }

  return `${normalizedYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

const normalizeClaimDate = (value: string) => {
  const normalized = value.trim().replace(/,/g, ' ').replace(/\s+/g, ' ')

  if (!normalized) {
    return null
  }

  const isoMatch = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (isoMatch) {
    return toIsoDate(
      Number.parseInt(isoMatch[1], 10),
      Number.parseInt(isoMatch[2], 10),
      Number.parseInt(isoMatch[3], 10)
    )
  }

  const dayFirstNumericMatch = normalized.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/)
  if (dayFirstNumericMatch) {
    return toIsoDate(
      Number.parseInt(dayFirstNumericMatch[3], 10),
      Number.parseInt(dayFirstNumericMatch[2], 10),
      Number.parseInt(dayFirstNumericMatch[1], 10)
    )
  }

  const dayMonthNameMatch = normalized.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{2,4})$/)
  if (dayMonthNameMatch) {
    const month = monthMap[dayMonthNameMatch[2].toLowerCase()]
    if (!month) {
      return null
    }

    return toIsoDate(
      Number.parseInt(dayMonthNameMatch[3], 10),
      month,
      Number.parseInt(dayMonthNameMatch[1], 10)
    )
  }

  const monthNameDayMatch = normalized.match(/^([A-Za-z]+)\s+(\d{1,2})\s+(\d{2,4})$/)
  if (monthNameDayMatch) {
    const month = monthMap[monthNameDayMatch[1].toLowerCase()]
    if (!month) {
      return null
    }

    return toIsoDate(
      Number.parseInt(monthNameDayMatch[3], 10),
      month,
      Number.parseInt(monthNameDayMatch[2], 10)
    )
  }

  return null
}

const getRequestedClaims = (body: SubmitClaimRequest) => {
  if (Array.isArray(body.claims) && body.claims.length > 0) {
    return body.claims
  }

  return [body]
}

const getRequestedDraftIds = (body: SubmitClaimRequest) => {
  const draftIds = new Set<string>()

  for (const draftId of body.draftIds || []) {
    const trimmedDraftId = draftId.trim()
    if (trimmedDraftId) {
      draftIds.add(trimmedDraftId)
    }
  }

  return [...draftIds]
}

const normalizeClaimItem = (claim: SubmitClaimItem): NormalizedSubmitClaimItem => {
  const employeeId = claim.employeeId?.trim() || ''
  const employeeName = claim.employeeName?.trim() || ''
  const employeeEmail = claim.employeeEmail?.trim().toLowerCase() || ''
  const phone = claim.phone?.trim() || ''
  const claimTitle = claim.claimTitle?.trim() || ''
  const claimType = claim.claimType?.trim() || ''
  const claimDate = claim.claimDate?.trim() || ''
  const amount = claim.amount
  const imageUrl = claim.imageUrl?.trim() || ''
  const extractedText = claim.extractedText?.trim() || ''

  if (!employeeId || !employeeName || !employeeEmail || !phone || !claimTitle || !claimType || !claimDate) {
    throw new ValidationError('Claim details are incomplete.')
  }

  if (typeof amount !== 'number' || Number.isNaN(amount) || amount <= 0) {
    throw new ValidationError('Claim amount must be a valid number.')
  }

  const normalizedClaimDate = normalizeClaimDate(claimDate)

  if (!normalizedClaimDate) {
    throw new ValidationError(
      'Issue date must be a valid date like 2026-05-04, 04/05/2026, or 4 May 2026.'
    )
  }

  return {
    employeeId,
    employeeName,
    employeeEmail,
    phone,
    claimTitle,
    claimType,
    claimDate,
    normalizedClaimDate,
    amount,
    imageUrl,
    extractedText,
  }
}

const getActiveClaimApprovalFlow = async (department: string) => {
  const adminClient = supabaseServer()
  const { data, error } = await adminClient
    .from('claim_approval_flows')
    .select(
      'id, name, source_department, is_active, configured_by_email, created_at, updated_at, claim_approval_flow_steps(id, flow_id, step_order, approver_email, approver_department, created_at, updated_at)'
    )
    .eq('source_department', department)
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    throw error
  }

  if (!data) {
    return null
  }

  const flow = normalizeClaimApprovalFlow(data as ClaimApprovalFlowRow)
  return flow.steps.length > 0 ? flow : null
}

const getStartingClaimItemNumber = async (claimId: string) => {
  const adminClient = supabaseServer()
  const { data, error } = await adminClient
    .from('claims')
    .select('claim_item_number')
    .eq('claim_id', claimId)

  if (error) {
    throw error
  }

  const largestItemNumber =
    data?.reduce((max, claim) => Math.max(max, claim.claim_item_number || 0), 0) ?? 0

  return largestItemNumber + 1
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

    if (authError || !user?.email) {
      return Response.json({ error: 'Your session is invalid or expired.' }, { status: 401 })
    }

    const body = (await request.json()) as SubmitClaimRequest
    const normalizedClaims = getRequestedClaims(body).map((claim) => normalizeClaimItem(claim))
    const requestedDraftIds = getRequestedDraftIds(body)

    if (normalizedClaims.length === 0) {
      return Response.json({ error: 'Add at least one claim before submitting.' }, { status: 400 })
    }

    const claimTypes = await listClaimTypes()
    const validClaimTypes = new Set(claimTypes.map((claimType) => claimType.name))
    const claimTypeThresholdMap = buildClaimTypeThresholdMap(claimTypes)
    const hasInvalidClaimType = normalizedClaims.some((claim) => !validClaimTypes.has(claim.claimType))

    if (hasInvalidClaimType) {
      return Response.json({ error: 'Please choose a valid claim type.' }, { status: 400 })
    }

    const thresholdViolation = normalizedClaims
      .map((claim) =>
        getClaimTypeThresholdViolation({
          claimType: claim.claimType,
          amount: claim.amount,
          thresholdMap: claimTypeThresholdMap,
        })
      )
      .find((violation) => violation !== null)

    if (thresholdViolation) {
      return Response.json(
        { error: getClaimTypeThresholdViolationMessage(thresholdViolation) },
        { status: 400 }
      )
    }

    const requestedClaimId = body.claimId?.trim() || ''
    const employeeEmail = normalizedClaims[0].employeeEmail
    const employeeId = normalizedClaims[0].employeeId

    if (employeeEmail !== user.email.toLowerCase()) {
      return Response.json({ error: 'You can only submit claims for your own account.' }, { status: 403 })
    }

    if (
      normalizedClaims.some(
        (claim) => claim.employeeEmail !== employeeEmail || claim.employeeId !== employeeId
      )
    ) {
      return Response.json(
        { error: 'Every claim in the submission must belong to the same account profile.' },
        { status: 400 }
      )
    }

    const profile = await getUserDepartmentAccessById(user.id)

    if (!profile) {
      return Response.json({ error: 'Your account profile could not be found.' }, { status: 404 })
    }

    if (!canUseClaimWorkspace(profile)) {
      return Response.json(
        { error: 'Your account is not allowed to submit claims through this flow.' },
        { status: 403 }
      )
    }

    if (
      profile.email.toLowerCase() !== employeeEmail ||
      getClaimWorkspaceIdentity(profile) !== employeeId
    ) {
      return Response.json(
        { error: 'Claim details do not match the signed-in account profile.' },
        { status: 403 }
      )
    }

    const employeeDepartment = profile.department?.trim() || ''

    if (!employeeDepartment) {
      return Response.json(
        { error: 'Your account profile does not have a department assignment yet.' },
        { status: 403 }
      )
    }

    if (!hasDepartmentAccess(profile.departments, employeeDepartment)) {
      return Response.json(
        { error: 'Your account is not assigned access to submit claims for this department.' },
        { status: 403 }
      )
    }

    const adminClient = supabaseServer()

    let claimGroup: ClaimGroupRecord | null = null
    let createdNewGroup = false

    if (requestedClaimId) {
      claimGroup = await getExistingClaimGroup(requestedClaimId)

      if (!claimGroup) {
        return Response.json(
          { error: `Claim ID ${requestedClaimId} could not be found.` },
          { status: 404 }
        )
      }

      if (
        claimGroup.employee_email.toLowerCase() !== employeeEmail ||
        claimGroup.employee_id !== employeeId ||
        claimGroup.department !== employeeDepartment
      ) {
        return Response.json(
          {
            error:
              'You can only add claims to Claim IDs that belong to your own account and department.',
          },
          { status: 403 }
        )
      }
    } else {
      claimGroup = await reserveClaimGroup({
        employeeId,
        employeeName: normalizedClaims[0].employeeName,
        employeeEmail,
        department: employeeDepartment,
        reportName: normalizedClaims[0].claimTitle,
        reportPurpose: '',
        reportStatus: 'draft',
      })
      createdNewGroup = true
    }

    const startingClaimItemNumber = await getStartingClaimItemNumber(claimGroup.claim_id)
    const activeApprovalFlow = await getActiveClaimApprovalFlow(employeeDepartment)
    const reviewedAt = new Date().toISOString()

    if (!activeApprovalFlow) {
      return Response.json(
        {
          error:
            'No active claim approval flow is configured for your department yet. Ask your manager to configure one first.',
        },
        { status: 409 }
      )
    }

    if (activeApprovalFlow.steps.length === 0 || activeApprovalFlow.steps.length > maxClaimFlowSteps) {
      return Response.json(
        {
          error:
            'The active claim approval flow for your department is incomplete. Ask your manager to review it before you submit.',
        },
        { status: 409 }
      )
    }

    const firstApprovalStep = getNextEligibleApprovalStep(
      activeApprovalFlow.steps,
      employeeEmail,
      1
    )

    if (!firstApprovalStep) {
      return Response.json(
        {
          error:
            'The active claim approval flow routes back only to the submitting user. Ask your manager to add another approver before you submit.',
        },
        { status: 409 }
      )
    }

    if (requestedDraftIds.length > 0) {
      const { data: matchingDrafts, error: draftLookupError } = await adminClient
        .from('claim_drafts')
        .select('id, employee_email, department, claim_group_id')
        .in('id', requestedDraftIds)

      if (draftLookupError) {
        throw draftLookupError
      }

      const foundDraftIds = new Set((matchingDrafts || []).map((draft) => draft.id))
      const missingDraftIds = requestedDraftIds.filter((draftId) => !foundDraftIds.has(draftId))

      if (missingDraftIds.length > 0) {
        return Response.json(
          { error: 'One or more saved drafts could not be found anymore.' },
          { status: 404 }
        )
      }

      const foreignDrafts = (matchingDrafts || []).filter(
        (draft) =>
          draft.employee_email.toLowerCase() !== employeeEmail || draft.department !== employeeDepartment
      )

      if (foreignDrafts.length > 0) {
        return Response.json(
          { error: 'You can only submit drafts that belong to your own account and department.' },
          { status: 403 }
        )
      }

      if (requestedClaimId) {
        const mismatchedReportDrafts = (matchingDrafts || []).filter(
          (draft) => draft.claim_group_id && draft.claim_group_id !== claimGroup.id
        )

        if (mismatchedReportDrafts.length > 0) {
          return Response.json(
            {
              error:
                'One or more selected drafts belong to a different report workspace. Open the matching report before submitting them.',
            },
            { status: 409 }
          )
        }
      }
    }

    const insertRows = normalizedClaims.map((claim, index) => ({
      claim_group_id: claimGroup.id,
      claim_id: claimGroup.claim_id,
      claim_item_number: startingClaimItemNumber + index,
      employee_id: claim.employeeId,
      employee_name: claim.employeeName,
      employee_email: claim.employeeEmail,
      department: employeeDepartment,
      phone: claim.phone,
      claim_title: claim.claimTitle,
      claim_type: claim.claimType,
      claim_date: claim.normalizedClaimDate,
      amount: claim.amount,
      image_url: claim.imageUrl,
      raw_extracted_text: claim.extractedText,
      approval_flow_id: activeApprovalFlow.id,
      current_approval_step: firstApprovalStep.stepOrder,
      current_approver_email: firstApprovalStep.approverEmail,
      current_approver_department: firstApprovalStep.approverDepartment,
      status: 'Pending Approval',
      notified: false,
      updated_at: reviewedAt,
    }))

    const { data: insertedClaims, error: insertError } = await adminClient
      .from('claims')
      .insert(insertRows)
      .select('id, claim_item_number')

    if (insertError) {
      if (createdNewGroup && claimGroup?.id) {
        await adminClient.from('claim_groups').delete().eq('id', claimGroup.id)
      }

      throw insertError
    }

    const { error: groupTouchError } = await adminClient
      .from('claim_groups')
      .update({
        updated_at: reviewedAt,
        report_status: 'submitted',
      })
      .eq('id', claimGroup.id)

    if (groupTouchError) {
      throw groupTouchError
    }

    if (requestedDraftIds.length > 0) {
      const { error: deleteDraftsError } = await adminClient
        .from('claim_drafts')
        .delete()
        .in('id', requestedDraftIds)

      if (deleteDraftsError) {
        throw deleteDraftsError
      }
    }

    return Response.json({
      claimId: claimGroup.claim_id,
      submittedCount: normalizedClaims.length,
      consumedDraftIds: requestedDraftIds,
      submittedClaimRowIds: insertedClaims?.map((claim) => claim.id) || [],
      submittedClaimItemNumbers:
        insertedClaims?.map((claim) => claim.claim_item_number).filter((value) => value != null) || [],
    })
  } catch (error) {
    if (error instanceof ValidationError) {
      return Response.json({ error: error.message }, { status: 400 })
    }

    return Response.json(
      { error: getErrorMessage(error, 'Failed to submit the claim.') },
      { status: 500 }
    )
  }
}
