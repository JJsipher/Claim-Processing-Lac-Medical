import { getUserDepartmentAccessById } from '@/lib/department-access'
import { getNextEligibleApprovalStep, type ApprovalRoutingStep } from '@/lib/approval-routing'
import {
  maxClaimFlowSteps,
  normalizeClaimApprovalFlow,
  normalizeEmail,
  type ClaimApprovalFlowRecord,
  type SaveClaimApprovalFlowInput,
} from '@/lib/claim-flows'
import { listDepartmentNames } from '@/lib/server-departments'
import { supabaseServer } from '@/lib/supabase'
import { createClient } from '@supabase/supabase-js'

type UserProfileRow = {
  id: string
  email: string
  name: string
  role: 'employee' | 'super_admin'
  department: string | null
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

const getAccessToken = (authorizationHeader: string | null) => {
  if (!authorizationHeader?.startsWith('Bearer ')) {
    return null
  }

  return authorizationHeader.slice('Bearer '.length).trim() || null
}

const createAuthClient = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Supabase environment variables are not configured correctly.')
  }

  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })
}

const ensureManagerAccess = async (request: Request) => {
  const accessToken = getAccessToken(request.headers.get('authorization'))

  if (!accessToken) {
    return {
      error: Response.json({ error: 'Missing authorization token.' }, { status: 401 }),
    }
  }

  const authClient = createAuthClient()
  const {
    data: { user },
    error: authError,
  } = await authClient.auth.getUser(accessToken)

  if (authError || !user) {
    return {
      error: Response.json({ error: 'Your session is invalid or expired.' }, { status: 401 }),
    }
  }

  const profile = await getUserDepartmentAccessById(user.id)

  if (!profile || profile.role !== 'super_admin') {
    return {
      error: Response.json({ error: 'Only super admins can configure claim flows.' }, { status: 403 }),
    }
  }

  return {
    profile,
  }
}

const getApproverDirectory = async () => {
  const adminClient = supabaseServer()
  const { data: profiles, error: profilesError } = await adminClient
    .from('user_profiles')
    .select('id, email, name, role, department')

  if (profilesError) {
    throw profilesError
  }

  const approverProfiles = ((profiles || []) as UserProfileRow[]).filter(
    (profile) => profile.role === 'employee'
  )

  const { data: assignments, error: assignmentsError } = await adminClient
    .from('user_department_assignments')
    .select('user_id, department')

  if (assignmentsError) {
    throw assignmentsError
  }

  const departmentsByUserId = new Map<string, Set<string>>()

  for (const profile of approverProfiles) {
    departmentsByUserId.set(profile.id, new Set(profile.department ? [profile.department] : []))
  }

  for (const assignment of assignments || []) {
    const currentDepartments = departmentsByUserId.get(assignment.user_id) || new Set<string>()
    if (assignment.department?.trim()) {
      currentDepartments.add(assignment.department.trim())
    }
    departmentsByUserId.set(assignment.user_id, currentDepartments)
  }

  return approverProfiles
    .map((profile) => ({
      id: profile.id,
      email: profile.email,
      name: profile.name,
      departments: [...(departmentsByUserId.get(profile.id) || new Set<string>())]
        .map((department) => department.trim())
        .filter((department) => department.length > 0)
        .sort(),
    }))
    .sort((left, right) => left.name.localeCompare(right.name))
}

const validateFlowInput = async (body: SaveClaimApprovalFlowInput) => {
  const name = body.name?.trim() || ''
  const sourceDepartment = body.sourceDepartment?.trim() || ''
  const allowedDepartments = new Set<string>(await listDepartmentNames())
  const steps = (body.steps || [])
    .map((step) => ({
      approverEmail: normalizeEmail(step.approverEmail),
      approverDepartment: step.approverDepartment?.trim() || '',
    }))
    .filter((step) => step.approverEmail || step.approverDepartment)

  if (!name) {
    throw new Error('Flow name is required.')
  }

  if (!allowedDepartments.has(sourceDepartment)) {
    throw new Error('Choose a valid source department for this flow.')
  }

  if (steps.length === 0) {
    throw new Error('Add at least one approver step to the flow.')
  }

  if (steps.length > maxClaimFlowSteps) {
    throw new Error(`A flow can contain at most ${maxClaimFlowSteps} approval steps.`)
  }

  for (const [index, step] of steps.entries()) {
    if (!step.approverEmail || !step.approverDepartment) {
      throw new Error(`Step ${index + 1} must include both an approver email and department.`)
    }

    if (!allowedDepartments.has(step.approverDepartment)) {
      throw new Error(`Step ${index + 1} has an invalid approver department.`)
    }
  }

  const adminClient = supabaseServer()
  const approverEmails = [...new Set(steps.map((step) => step.approverEmail))]
  const { data: profiles, error: profilesError } = await adminClient
    .from('user_profiles')
    .select('id, email, name, role, department')
    .in('email', approverEmails)

  if (profilesError) {
    throw profilesError
  }

  const profileRows = (profiles || []) as UserProfileRow[]
  const profileByEmail = new Map(profileRows.map((profile) => [normalizeEmail(profile.email), profile]))

  const missingEmails = approverEmails.filter((email) => !profileByEmail.has(email))

  if (missingEmails.length > 0) {
    throw new Error(`No user profile was found for: ${missingEmails.join(', ')}.`)
  }

  const nonEmployeeApprovers = profileRows
    .filter((profile) => profile.role !== 'employee')
    .map((profile) => profile.email)

  if (nonEmployeeApprovers.length > 0) {
    throw new Error(
      `Only employee accounts can be used as approvers. Remove: ${nonEmployeeApprovers.join(', ')}.`
    )
  }

  const { data: assignments, error: assignmentsError } = await adminClient
    .from('user_department_assignments')
    .select('user_id, department')
    .in(
      'user_id',
      profileRows.map((profile) => profile.id)
    )

  if (assignmentsError) {
    throw assignmentsError
  }

  const departmentsByUserId = new Map<string, Set<string>>()

  for (const profile of profileRows) {
    departmentsByUserId.set(profile.id, new Set(profile.department ? [profile.department] : []))
  }

  for (const assignment of assignments || []) {
    const currentDepartments = departmentsByUserId.get(assignment.user_id) || new Set<string>()
    if (assignment.department?.trim()) {
      currentDepartments.add(assignment.department.trim())
    }
    departmentsByUserId.set(assignment.user_id, currentDepartments)
  }

  for (const [index, step] of steps.entries()) {
    const profile = profileByEmail.get(step.approverEmail)

    if (!profile) {
      throw new Error(`Step ${index + 1} must point to an existing user profile.`)
    }

    const departments = departmentsByUserId.get(profile.id) || new Set<string>()
    if (!departments.has(step.approverDepartment)) {
      throw new Error(
        `Step ${index + 1} approver ${step.approverEmail} is not assigned to ${step.approverDepartment}.`
      )
    }
  }

  return {
    name,
    sourceDepartment,
    isActive: body.isActive !== false,
    steps,
  }
}

const listFlows = async () => {
  const adminClient = supabaseServer()
  const { data, error } = await adminClient
    .from('claim_approval_flows')
    .select(
      'id, name, source_department, is_active, configured_by_email, created_at, updated_at, claim_approval_flow_steps(id, flow_id, step_order, approver_email, approver_department, created_at, updated_at)'
    )
    .order('updated_at', { ascending: false })

  if (error) {
    throw error
  }

  return ((data || []) as ClaimApprovalFlowRecord[]).map((flow) => normalizeClaimApprovalFlow(flow))
}

export async function GET(request: Request) {
  try {
    const access = await ensureManagerAccess(request)

    if ('error' in access) {
      return access.error
    }

    const [flows, approvers, departments] = await Promise.all([
      listFlows(),
      getApproverDirectory(),
      listDepartmentNames(),
    ])

    return Response.json({
      flows,
      approvers,
      manageableDepartments: departments,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to load the claim flows.') },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  try {
    const access = await ensureManagerAccess(request)

    if ('error' in access) {
      return access.error
    }

    const body = (await request.json()) as SaveClaimApprovalFlowInput
    const validatedFlow = await validateFlowInput(body)
    const flowId = body.flowId?.trim() || ''
    const adminClient = supabaseServer()
    const now = new Date().toISOString()
    const routingSteps: ApprovalRoutingStep[] = validatedFlow.steps.map((step, index) => ({
      stepOrder: index + 1,
      approverEmail: step.approverEmail,
      approverDepartment: step.approverDepartment,
    }))
    let pendingClaimsForBackfill: Array<{
      id: string
      employee_email: string
      current_approval_step: number | null
    }> = []

    let savedFlowId = flowId

    if (validatedFlow.isActive) {
      const { data: pendingClaims, error: pendingClaimsError } = await adminClient
        .from('claims')
        .select('id, employee_email, current_approval_step')
        .eq('department', validatedFlow.sourceDepartment)
        .eq('status', 'Pending Approval')

      if (pendingClaimsError) {
        throw pendingClaimsError
      }

      pendingClaimsForBackfill = pendingClaims || []

      const hasUnroutablePendingClaim = pendingClaimsForBackfill.some((claim) => {
        const preferredStepOrder =
          typeof claim.current_approval_step === 'number' && claim.current_approval_step > 0
            ? claim.current_approval_step
            : 1

        return !(
          getNextEligibleApprovalStep(routingSteps, claim.employee_email, preferredStepOrder) ||
          getNextEligibleApprovalStep(routingSteps, claim.employee_email, 1)
        )
      })

      if (hasUnroutablePendingClaim) {
        return Response.json(
          {
            error:
              'This flow would leave one or more pending claims with no reviewer after self-approval bypass. Add another approver step before saving.',
          },
          { status: 409 }
        )
      }
    }

    if (savedFlowId) {
      const { data: existingFlow, error: flowLookupError } = await adminClient
        .from('claim_approval_flows')
        .select('id')
        .eq('id', savedFlowId)
        .maybeSingle()

      if (flowLookupError) {
        throw flowLookupError
      }

      if (!existingFlow) {
        return Response.json({ error: 'That claim flow could not be found.' }, { status: 404 })
      }

      const { error: updateFlowError } = await adminClient
        .from('claim_approval_flows')
        .update({
          name: validatedFlow.name,
          source_department: validatedFlow.sourceDepartment,
          is_active: validatedFlow.isActive,
          configured_by_email: access.profile.email,
          updated_at: now,
        })
        .eq('id', savedFlowId)

      if (updateFlowError) {
        throw updateFlowError
      }

      const { error: deleteStepsError } = await adminClient
        .from('claim_approval_flow_steps')
        .delete()
        .eq('flow_id', savedFlowId)

      if (deleteStepsError) {
        throw deleteStepsError
      }
    } else {
      const { data: insertedFlow, error: insertFlowError } = await adminClient
        .from('claim_approval_flows')
        .insert([
          {
            name: validatedFlow.name,
            source_department: validatedFlow.sourceDepartment,
            is_active: validatedFlow.isActive,
            configured_by_email: access.profile.email,
            created_at: now,
            updated_at: now,
          },
        ])
        .select('id')
        .single()

      if (insertFlowError) {
        throw insertFlowError
      }

      savedFlowId = insertedFlow.id
    }

    const { error: insertStepsError } = await adminClient
      .from('claim_approval_flow_steps')
      .insert(
        validatedFlow.steps.map((step, index) => ({
          flow_id: savedFlowId,
          step_order: index + 1,
          approver_email: step.approverEmail,
          approver_department: step.approverDepartment,
          created_at: now,
          updated_at: now,
        }))
      )

    if (insertStepsError) {
      throw insertStepsError
    }

    if (validatedFlow.isActive) {
      const { error: deactivateError } = await adminClient
        .from('claim_approval_flows')
        .update({ is_active: false, updated_at: now })
        .eq('source_department', validatedFlow.sourceDepartment)
        .neq('id', savedFlowId)

      if (deactivateError) {
        throw deactivateError
      }

      for (const claim of pendingClaimsForBackfill) {
        const preferredStepOrder =
          typeof claim.current_approval_step === 'number' && claim.current_approval_step > 0
            ? claim.current_approval_step
            : 1

        const nextStep =
          getNextEligibleApprovalStep(routingSteps, claim.employee_email, preferredStepOrder) ||
          getNextEligibleApprovalStep(routingSteps, claim.employee_email, 1)

        if (!nextStep) {
          continue
        }

        const { error: claimUpdateError } = await adminClient
          .from('claims')
          .update({
            approval_flow_id: savedFlowId,
            current_approval_step: nextStep.stepOrder,
            current_approver_email: nextStep.approverEmail,
            current_approver_department: nextStep.approverDepartment,
            updated_at: now,
          })
          .eq('id', claim.id)

        if (claimUpdateError) {
          throw claimUpdateError
        }
      }
    }

    const flows = await listFlows()
    const savedFlow = flows.find((flow) => flow.id === savedFlowId)

    return Response.json({
      flow: savedFlow || null,
      flows,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to save the claim flow.') },
      { status: 500 }
    )
  }
}
