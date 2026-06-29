import { supabase } from './supabase'
import type { ReportStatus } from './report-groups'

export type ReportWorkspaceRecord = {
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

const getAccessToken = async (fallback: string) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error(fallback)
  }

  return session.access_token
}

export const getReportWorkspaces = async () => {
  const accessToken = await getAccessToken(
    'Your session expired. Please sign in again before loading reports.'
  )

  const response = await fetch('/api/reports', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
        reports?: ReportWorkspaceRecord[]
      }
    | null

  if (!response.ok) {
    throw new Error(result?.error || 'Failed to load the report workspaces.')
  }

  return result?.reports || []
}

export const createReportWorkspace = async ({
  reportName,
  reportPurpose,
}: {
  reportName: string
  reportPurpose: string
}) => {
  const accessToken = await getAccessToken(
    'Your session expired. Please sign in again before creating a report.'
  )

  const response = await fetch('/api/reports', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      reportName,
      reportPurpose,
    }),
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
        report?: ReportWorkspaceRecord
      }
    | null

  if (!response.ok || !result?.report) {
    throw new Error(result?.error || 'Failed to create the report workspace.')
  }

  return result.report
}

export const getReportWorkspace = async (claimId: string) => {
  const accessToken = await getAccessToken(
    'Your session expired. Please sign in again before opening the report.'
  )

  const response = await fetch(`/api/reports/${encodeURIComponent(claimId)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
        report?: ReportWorkspaceRecord
      }
    | null

  if (!response.ok || !result?.report) {
    throw new Error(result?.error || 'Failed to open the report workspace.')
  }

  return result.report
}

export const deleteReportWorkspace = async (claimId: string) => {
  const accessToken = await getAccessToken(
    'Your session expired. Please sign in again before deleting the report.'
  )

  const response = await fetch(`/api/reports/${encodeURIComponent(claimId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
        deleted?: boolean
        claimId?: string
      }
    | null

  if (!response.ok || !result?.deleted) {
    throw new Error(result?.error || 'Failed to delete the report workspace.')
  }

  return result.claimId || claimId
}

export { getErrorMessage as getReportClientErrorMessage }
