import { normalizeEmail, type ClaimApprovalFlow, type ClaimApprovalFlowStep } from './claim-flows'

export type ApprovalRoutingStep = Pick<
  ClaimApprovalFlowStep,
  'stepOrder' | 'approverEmail' | 'approverDepartment'
>

export const isReviewerInApprovalSteps = (
  steps: ApprovalRoutingStep[],
  reviewerEmail: string
) => {
  const normalizedReviewerEmail = normalizeEmail(reviewerEmail)

  return steps.some(
    (step) => normalizeEmail(step.approverEmail) === normalizedReviewerEmail
  )
}

export const getReviewerDepartmentsForActiveFlows = (
  flows: ClaimApprovalFlow[],
  reviewerEmail: string
) =>
  [
    ...new Set(
      flows
        .filter(
          (flow) => flow.isActive && isReviewerInApprovalSteps(flow.steps, reviewerEmail)
        )
        .map((flow) => flow.sourceDepartment)
    ),
  ]

export const getNextEligibleApprovalStep = (
  steps: ApprovalRoutingStep[],
  submitterEmail: string,
  minimumStepOrder = 1
) => {
  const normalizedSubmitterEmail = normalizeEmail(submitterEmail)

  return [...steps]
    .sort((left, right) => left.stepOrder - right.stepOrder)
    .find(
      (step) =>
        step.stepOrder >= minimumStepOrder &&
        normalizeEmail(step.approverEmail) !== normalizedSubmitterEmail
    ) || null
}
