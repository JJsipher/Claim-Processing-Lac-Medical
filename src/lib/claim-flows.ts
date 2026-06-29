import { departmentOptions } from './departments'

export const maxClaimFlowSteps = 10

export const claimFlowDepartmentOptions = [...departmentOptions]

export type ClaimApprovalFlowStepRecord = {
  id: string
  flow_id: string
  step_order: number
  approver_email: string
  approver_department: string
  created_at?: string
  updated_at?: string
}

export type ClaimApprovalFlowRecord = {
  id: string
  name: string
  source_department: string
  is_active: boolean
  configured_by_email: string
  created_at?: string
  updated_at?: string
  claim_approval_flow_steps?: ClaimApprovalFlowStepRecord[]
}

export type ClaimApprovalFlow = {
  id: string
  name: string
  sourceDepartment: string
  isActive: boolean
  configuredByEmail: string
  createdAt?: string
  updatedAt?: string
  steps: ClaimApprovalFlowStep[]
}

export type ClaimApprovalFlowStep = {
  id?: string
  stepOrder: number
  approverEmail: string
  approverDepartment: string
}

export type ClaimApproverOption = {
  id: string
  email: string
  name: string
  departments: string[]
}

export type SaveClaimApprovalFlowInput = {
  flowId?: string
  name: string
  sourceDepartment: string
  isActive: boolean
  steps: Array<{
    approverEmail: string
    approverDepartment: string
  }>
}

export const normalizeEmail = (value: string | null | undefined) =>
  value?.trim().toLowerCase() || ''

export const normalizeClaimApprovalFlow = (
  flow: ClaimApprovalFlowRecord
): ClaimApprovalFlow => ({
  id: flow.id,
  name: flow.name,
  sourceDepartment: flow.source_department,
  isActive: Boolean(flow.is_active),
  configuredByEmail: flow.configured_by_email,
  createdAt: flow.created_at,
  updatedAt: flow.updated_at,
  steps: [...(flow.claim_approval_flow_steps || [])]
    .sort((left, right) => left.step_order - right.step_order)
    .map((step) => ({
      id: step.id,
      stepOrder: step.step_order,
      approverEmail: normalizeEmail(step.approver_email),
      approverDepartment: step.approver_department,
    })),
})
