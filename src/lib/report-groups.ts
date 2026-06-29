import { supabaseServer } from './supabase'

export type ReportStatus = 'draft' | 'submitted'

export type ClaimGroupRecord = {
  id: string
  claim_id: string
  employee_id: string
  employee_name: string
  employee_email: string
  department: string
  report_name: string | null
  report_purpose: string | null
  report_status: ReportStatus | null
  created_at?: string | null
  updated_at?: string | null
}

const getClaimIdNumber = (claimId: string) => {
  const match = /^CLM-(\d+)$/.exec(claimId.trim())
  return match ? Number.parseInt(match[1], 10) : 0
}

const isDuplicateClaimGroupIdError = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error as { code?: unknown }).code === '23505' &&
  'message' in error &&
  typeof (error as { message?: unknown }).message === 'string' &&
  (error as { message: string }).message.includes('claim_groups_claim_id_key')

export const buildNextClaimId = async () => {
  const adminClient = supabaseServer()
  const { data, error } = await adminClient.from('claim_groups').select('claim_id')

  if (error) {
    throw error
  }

  const largestId =
    data?.reduce((max, claimGroup) => Math.max(max, getClaimIdNumber(claimGroup.claim_id)), 0) ?? 0

  return `CLM-${String(largestId + 1).padStart(3, '0')}`
}

export const reserveClaimGroup = async ({
  employeeId,
  employeeName,
  employeeEmail,
  department,
  reportName,
  reportPurpose,
  reportStatus = 'draft',
}: {
  employeeId: string
  employeeName: string
  employeeEmail: string
  department: string
  reportName?: string | null
  reportPurpose?: string | null
  reportStatus?: ReportStatus
}) => {
  const adminClient = supabaseServer()

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const claimId = await buildNextClaimId()
    const { data, error } = await adminClient
      .from('claim_groups')
      .insert([
        {
          claim_id: claimId,
          employee_id: employeeId,
          employee_name: employeeName,
          employee_email: employeeEmail,
          department,
          report_name: reportName?.trim() || `Report ${claimId}`,
          report_purpose: reportPurpose?.trim() || '',
          report_status: reportStatus,
        },
      ])
      .select(
        'id, claim_id, employee_id, employee_name, employee_email, department, report_name, report_purpose, report_status, created_at, updated_at'
      )
      .single()

    if (!error && data) {
      return data as ClaimGroupRecord
    }

    if (!isDuplicateClaimGroupIdError(error) || attempt === 4) {
      throw error
    }
  }

  throw new Error('Unable to reserve a new Claim ID.')
}

export const getExistingClaimGroup = async (claimId: string) => {
  const adminClient = supabaseServer()
  const { data, error } = await adminClient
    .from('claim_groups')
    .select(
      'id, claim_id, employee_id, employee_name, employee_email, department, report_name, report_purpose, report_status, created_at, updated_at'
    )
    .eq('claim_id', claimId)
    .maybeSingle()

  if (error) {
    throw error
  }

  return (data as ClaimGroupRecord | null) || null
}
