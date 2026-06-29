import {
  normalizeClaimApprovalFlow,
  type ClaimApprovalFlow,
  type ClaimApprovalFlowRecord,
  type ClaimApprovalFlowStepRecord,
} from './claim-flows'
import { getReviewerDepartmentsForActiveFlows, isReviewerInApprovalSteps } from './approval-routing'
import { supabaseServer } from './supabase'

type ClaimApprovalFlowRow = ClaimApprovalFlowRecord & {
  claim_approval_flow_steps?: ClaimApprovalFlowStepRecord[]
}

export type ApprovalWorkspaceAccess = {
  canAccessApprovals: boolean
  reviewerDepartments: string[]
  reviewerFlowIds: string[]
}

const listActiveApprovalFlows = async () => {
  const adminClient = supabaseServer()
  const { data, error } = await adminClient
    .from('claim_approval_flows')
    .select(
      'id, name, source_department, is_active, configured_by_email, created_at, updated_at, claim_approval_flow_steps(id, flow_id, step_order, approver_email, approver_department, created_at, updated_at)'
    )
    .eq('is_active', true)
    .order('updated_at', { ascending: false })

  if (error) {
    throw error
  }

  return ((data || []) as ClaimApprovalFlowRow[]).map((flow) =>
    normalizeClaimApprovalFlow(flow)
  )
}

export const getApprovalWorkspaceAccessByEmail = async (
  reviewerEmail: string
): Promise<ApprovalWorkspaceAccess & { flows: ClaimApprovalFlow[] }> => {
  const flows = await listActiveApprovalFlows()
  const reviewerDepartments = getReviewerDepartmentsForActiveFlows(flows, reviewerEmail)
  const reviewerFlowIds = flows
    .filter((flow) => flow.isActive && isReviewerInApprovalSteps(flow.steps, reviewerEmail))
    .map((flow) => flow.id)

  return {
    canAccessApprovals: reviewerDepartments.length > 0,
    reviewerDepartments,
    reviewerFlowIds,
    flows,
  }
}
