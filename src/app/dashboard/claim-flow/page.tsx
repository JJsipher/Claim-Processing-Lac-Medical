'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import {
  maxClaimFlowSteps,
  type ClaimApprovalFlow,
  type ClaimApproverOption,
} from '@/lib/claim-flows'
import { departmentOptions as fallbackDepartmentOptions } from '@/lib/departments'
import { supabase } from '@/lib/supabase'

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
) => approvers.filter((approver) => approver.departments.includes(department))

export default function ClaimFlowPage() {
  const { user, loading: authLoading } = useAuth()
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [approvalFlows, setApprovalFlows] = useState<ClaimApprovalFlow[]>([])
  const [approverOptions, setApproverOptions] = useState<ClaimApproverOption[]>([])
  const [manageableDepartments, setManageableDepartments] = useState<string[]>([
    ...fallbackDepartmentOptions,
  ])
  const [flowDraft, setFlowDraft] = useState<ClaimFlowDraft>(createEmptyFlowDraft)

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
      input?.flowId
        ? `/api/admin/claim-flows/${encodeURIComponent(input.flowId)}`
        : '/api/admin/claim-flows',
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
    setLoading(true)
    setError('')

    try {
      const result = await requestFlowConfig()
      setApprovalFlows(result?.flows || [])
      setApproverOptions(result?.approvers || [])
      setManageableDepartments(result?.manageableDepartments || [])
    } catch (loadError) {
      setError(getErrorMessage(loadError, 'Failed to load the claim flows.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (authLoading) {
      return
    }

    if (!user) {
      router.replace('/login')
      return
    }

    if (user.role !== 'super_admin') {
      router.replace('/dashboard')
      return
    }

    let isActive = true

    const loadInitialFlowConfiguration = async () => {
      try {
        const result = await requestFlowConfig()

        if (!isActive) {
          return
        }

        setApprovalFlows(result?.flows || [])
        setApproverOptions(result?.approvers || [])
        setManageableDepartments(result?.manageableDepartments || [])
        setError('')
      } catch (loadError) {
        if (!isActive) {
          return
        }

        setError(getErrorMessage(loadError, 'Failed to load the claim flows.'))
      } finally {
        if (isActive) {
          setLoading(false)
        }
      }
    }

    void loadInitialFlowConfiguration()

    return () => {
      isActive = false
    }
  }, [authLoading, router, user])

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
    setError('')
    setNotice(`Editing ${flow.name}.`)
  }

  const resetFlowDraft = () => {
    setFlowDraft(createEmptyFlowDraft())
    setError('')
    setNotice('')
  }

  const saveFlowDraft = async () => {
    setSaving(true)
    setError('')
    setNotice('')

    try {
      const result = await requestFlowConfig({
        method: 'POST',
        body: flowDraft,
      })

      setApprovalFlows(result?.flows || [])

      if (result?.flow) {
        selectFlowForEditing(result.flow)
        setNotice(`${result.flow.name} saved.`)
      } else {
        resetFlowDraft()
        setNotice('Claim flow saved.')
      }
    } catch (saveError) {
      setError(getErrorMessage(saveError, 'Failed to save the claim flow.'))
    } finally {
      setSaving(false)
    }
  }

  const deleteFlowDraft = async (flowId: string) => {
    const confirmed = window.confirm(
      'Delete this claim flow? Pending claims using it must be cleared first.'
    )

    if (!confirmed) {
      return
    }

    setSaving(true)
    setError('')
    setNotice('')

    try {
      await requestFlowConfig({
        method: 'DELETE',
        flowId,
      })

      setApprovalFlows((current) => current.filter((flow) => flow.id !== flowId))

      if (flowDraft.flowId === flowId) {
        resetFlowDraft()
      }

      setNotice('Claim flow deleted.')
    } catch (deleteError) {
      setError(getErrorMessage(deleteError, 'Failed to delete the claim flow.'))
    } finally {
      setSaving(false)
    }
  }

  if (authLoading || (!user && loading)) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center px-4">
        <div className="surface-card animate-rise max-w-md px-8 py-10 text-center">
          <span className="eyebrow">Claim Flow</span>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight">Loading configuration</h1>
          <p className="body-copy mt-3">
            Pulling the active routing setup, department approvers, and flow editor.
          </p>
        </div>
      </div>
    )
  }

  if (!user || user.role !== 'super_admin') {
    return null
  }

  return (
    <div className="space-y-6">
      <section className="surface-card animate-rise p-6 sm:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <span className="eyebrow">System Admin</span>
            <h1 className="mt-4 text-3xl font-semibold tracking-tight">Claim flow</h1>
            <p className="body-copy mt-2">
              Configure how each department routes submitted claims. Every flow can contain up to{' '}
              {maxClaimFlowSteps} approval steps, and each approver must be an employee assigned to
              the selected department in that step.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <button onClick={resetFlowDraft} className="secondary-button sm:w-auto">
              New flow
            </button>
            <button onClick={() => void loadFlowConfiguration()} className="secondary-button sm:w-auto">
              Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-6 rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
            {error}
          </div>
        )}

        {notice && !error && (
          <div className="mt-6 rounded-[22px] border border-[rgba(47,111,237,0.16)] bg-[rgba(73,137,255,0.08)] px-4 py-3 text-sm font-medium text-[var(--page-ink)]">
            {notice}
          </div>
        )}

        <div className="mt-8 grid gap-6 xl:grid-cols-[0.92fr_1.08fr]">
          <div className="space-y-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[var(--page-ink-soft)]">
                Existing flows
              </p>
              <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                Choose one to edit, or create a fresh path for another department.
              </p>
            </div>

            {loading ? (
              <div className="empty-state">Loading current flow configuration...</div>
            ) : approvalFlows.length === 0 ? (
              <div className="empty-state">
                No approval flows exist yet. Create the first one from the editor.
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
                          {flow.isActive ? 'Active flow' : 'Inactive flow'} · {flow.steps.length}{' '}
                          referral{flow.steps.length === 1 ? '' : 's'}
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
                          disabled={saving}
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
                  {manageableDepartments.map((department) => (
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
              Make this the active flow for the selected source department
            </label>

            <div className="mt-6 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[var(--page-ink-soft)]">
                  Approval steps
                </p>
                <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                  Approver choices are filtered to employee accounts in the department selected for each step.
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
                Add step
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {flowDraft.steps.map((step, index) => {
                const departmentApprovers = getApproversForDepartment(
                  approverOptions,
                  step.approverDepartment
                )
                const selectedApprover =
                  departmentApprovers.find((approver) => approver.email === step.approverEmail) ||
                  approverOptions.find((approver) => approver.email === step.approverEmail)

                return (
                  <div
                    key={`${flowDraft.flowId || 'new'}-${index}`}
                    className="rounded-[22px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-semibold text-[var(--page-ink)]">Step {index + 1}</p>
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
                          {manageableDepartments.map((department) => (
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
                  </div>
                )
              })}
            </div>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button onClick={resetFlowDraft} className="secondary-button min-h-11 px-4 sm:w-auto">
                Reset form
              </button>
              <button
                onClick={() => void saveFlowDraft()}
                disabled={saving}
                className="primary-button min-h-11 px-4 sm:w-auto"
              >
                {saving ? 'Saving flow...' : flowDraft.flowId ? 'Save flow changes' : 'Create flow'}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
