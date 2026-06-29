import type {
  RealtimePostgresInsertPayload,
  RealtimePostgresUpdatePayload,
} from '@supabase/supabase-js'
import { type ClaimStatus } from './claims'
import type { ClaimTypeCatalogEntry } from './claim-types'
import type { DepartmentCatalogEntry } from './departments'
import { supabase } from './supabase'

type NotificationRecord = {
  id: string
  user_id: string
  claim_id: string
  message: string
  title?: string | null
  body?: string | null
  is_read: boolean
  created_at: string
}

type NotificationRecordInput = Omit<NotificationRecord, 'claim_id' | 'message'> & {
  claim_id?: string | null
  message?: string | null
}

type CsvClaim = {
  claim_id: string
  claim_item_number?: number | null
  employee_name: string
  employee_email: string
  phone: string | null
  claim_title: string | null
  claim_type: string | null
  claim_date: string | null
  amount: number
  date_submitted: string
  status: ClaimStatus
  rejection_reason: string | null
  notified: boolean
}

type ClaimStatusRealtimeRecord = {
  id: string
  claim_id: string
  claim_item_number?: number | null
  employee_email: string
  claim_title?: string | null
  claim_type?: string | null
  amount?: number | null
  status: ClaimStatus
  rejection_reason: string | null
  notified: boolean
  updated_at?: string | null
}

type ReceiptOcrInsights = {
  text: string
  amount: string
  fullName: string
  phoneNumber: string
  claimDateText: string
}

type SubmitClaimInput = {
  employeeId: string
  employeeName: string
  employeeEmail: string
  phone: string
  claimTitle: string
  claimType: string
  claimDate: string
  amount: number
  imageUrl: string
  extractedText: string
  claimGroupId?: string
}

export type ClaimDraftInput = {
  draftId?: string
  employeeId: string
  employeeName: string
  employeeEmail: string
  phone?: string
  claimTitle?: string
  claimType?: string
  claimDate?: string
  amount?: number
  imageUrl: string
  extractedText?: string
  claimGroupId?: string
  allowIncomplete?: boolean
}

export type ClaimDraftRecord = {
  id: string
  claim_group_id: string | null
  employee_id: string
  employee_name: string
  employee_email: string
  department: string
  phone: string
  claim_title: string
  claim_type: string
  claim_date_text: string
  amount: number
  image_url: string
  raw_extracted_text: string | null
  created_at: string
  updated_at: string
}

type ClaimReceiptImageResponse = {
  error?: string
  imageUrl?: string
}

export type ApprovalWorkspaceAccess = {
  canAccessApprovals: boolean
  canManageFlows: boolean
  canManageClaimTypes: boolean
  reviewerDepartments: string[]
}

type ClaimTypeCatalogResponse = {
  error?: string
  claimTypes?: ClaimTypeCatalogEntry[]
}

type DepartmentCatalogResponse = {
  error?: string
  departments?: DepartmentCatalogEntry[]
}

const getNotificationMessage = (notification: NotificationRecordInput) => {
  if (typeof notification.message === 'string' && notification.message.trim().length > 0) {
    return notification.message.trim()
  }

  if (typeof notification.body === 'string' && notification.body.trim().length > 0) {
    return notification.body.trim()
  }

  if (typeof notification.title === 'string' && notification.title.trim().length > 0) {
    return notification.title.trim()
  }

  return 'Claim update'
}

const extractClaimIdFromMessage = (message: string) => {
  const match = /claim\s+(CLM-\d+)/i.exec(message)
  return match?.[1] || ''
}

const normalizeNotification = (notification: NotificationRecordInput): NotificationRecord => {
  const message = getNotificationMessage(notification)

  return {
    ...notification,
    message,
    claim_id: notification.claim_id?.trim() || extractClaimIdFromMessage(message),
  }
}

// Generate unique claim ID
export const generateClaimId = async (): Promise<string> => {
  const { data, error } = await supabase
    .from('claim_groups')
    .select('claim_id')

  if (error) throw error

  const numericParts = data
    ?.map((claim) => {
      const match = /^CLM-(\d+)$/.exec(claim.claim_id.trim())
      return match ? Number.parseInt(match[1], 10) : 0
    })
    .filter((value) => Number.isFinite(value))

  const nextId = (numericParts?.length ? Math.max(...numericParts) : 0) + 1
  return `CLM-${String(nextId).padStart(3, '0')}`
}

// Upload image to Supabase Storage
export const uploadClaimImage = async (file: File): Promise<string> => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before uploading a receipt.')
  }

  const formData = new FormData()
  formData.append('file', file)

  const response = await fetch('/api/storage/claims/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
    body: formData,
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
        imageUrl?: string
      }
    | null

  if (!response.ok || !result?.imageUrl) {
    throw new Error(result?.error || 'Failed to upload the claim image.')
  }

  return result.imageUrl
}

// Extract claim fields from an uploaded document using server-side Mistral OCR
export const extractTextFromImage = async (file: File): Promise<string> => {
  const result = await extractReceiptInsightsFromImage(file)
  return result.text
}

export const extractReceiptInsightsFromImage = async (
  file: File
): Promise<ReceiptOcrInsights> => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before extracting claim text.')
  }

  const formData = new FormData()
  formData.append('file', file)

  const response = await fetch('/api/ocr/mistral', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
    body: formData,
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
        text?: string
        amount?: string
        fullName?: string
        phoneNumber?: string
        claimDateText?: string
      }
    | null

  if (!response.ok || !result) {
    throw new Error(result?.error || 'Failed to extract text from the claim document.')
  }

  return {
    text: result.text?.trim() || '',
    amount: result.amount?.trim() || '',
    fullName: result.fullName?.trim() || '',
    phoneNumber: result.phoneNumber?.trim() || '',
    claimDateText: result.claimDateText?.trim() || '',
  }
}

// Submit one or more claims to the same Claim ID bundle
export const submitClaimBatch = async ({
  claimId,
  claims,
  draftIds,
}: {
  claimId?: string
  claims: SubmitClaimInput[]
  draftIds?: string[]
}) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before submitting a claim.')
  }

  const response = await fetch('/api/claims/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({
      claimId: claimId?.trim() || undefined,
      claims,
      draftIds: draftIds?.filter((draftId) => draftId.trim().length > 0),
    }),
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
        claimId?: string
        submittedCount?: number
        consumedDraftIds?: string[]
      }
    | null

  if (!response.ok) {
    throw new Error(result?.error || 'Failed to submit the claim.')
  }

  return {
    claimId: result?.claimId || '',
    submittedCount: result?.submittedCount || claims.length,
    consumedDraftIds: result?.consumedDraftIds || [],
  }
}

// Backward-compatible single-claim submit helper
export const submitClaim = async (claimData: SubmitClaimInput) => {
  const result = await submitClaimBatch({
    claims: [claimData],
  })

  return result.claimId
}

export const getClaimReceiptImageUrl = async (claimRowId: string) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before viewing a receipt image.')
  }

  const response = await fetch(`/api/storage/claims/view?claimRowId=${encodeURIComponent(claimRowId)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  })

  const result = (await response.json().catch(() => null)) as ClaimReceiptImageResponse | null

  if (!response.ok || !result?.imageUrl) {
    throw new Error(result?.error || 'Failed to load the receipt image.')
  }

  return result.imageUrl
}

export const getClaimDraftReceiptImageUrl = async (draftId: string) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before viewing a saved receipt.')
  }

  const response = await fetch(
    `/api/storage/claims/draft-view?draftId=${encodeURIComponent(draftId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    }
  )

  const result = (await response.json().catch(() => null)) as ClaimReceiptImageResponse | null

  if (!response.ok || !result?.imageUrl) {
    throw new Error(result?.error || 'Failed to load the saved receipt image.')
  }

  return result.imageUrl
}

export const getApprovalWorkspaceAccess = async () => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before opening approvals.')
  }

  const response = await fetch('/api/approvals/access', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  })

  const result = (await response.json().catch(() => null)) as
    | ({
        error?: string
      } & Partial<ApprovalWorkspaceAccess>)
    | null

  if (!response.ok || typeof result?.canAccessApprovals !== 'boolean') {
    throw new Error(result?.error || 'Failed to load approval workspace access.')
  }

  return {
    canAccessApprovals: result.canAccessApprovals,
    canManageFlows: Boolean(result.canManageFlows),
    canManageClaimTypes: Boolean(result.canManageClaimTypes),
    reviewerDepartments: result.reviewerDepartments || [],
  }
}

export const getClaimTypes = async (options?: { includeInactive?: boolean; admin?: boolean }) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before loading claim types.')
  }

  const query = options?.includeInactive ? '?includeInactive=1' : ''
  const path = options?.admin ? `/api/admin/claim-types${query}` : `/api/claim-types${query}`
  const response = await fetch(path, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  })

  const result = (await response.json().catch(() => null)) as ClaimTypeCatalogResponse | null

  if (!response.ok) {
    throw new Error(result?.error || 'Failed to load claim types.')
  }

  return result?.claimTypes || []
}

export const getDepartments = async (options?: { includeInactive?: boolean; admin?: boolean }) => {
  const query = options?.includeInactive ? '?includeInactive=1' : ''
  const path = options?.admin ? `/api/admin/departments${query}` : `/api/departments${query}`

  if (!options?.admin) {
    const response = await fetch(path, {
      method: 'GET',
    })

    const result = (await response.json().catch(() => null)) as DepartmentCatalogResponse | null

    if (!response.ok) {
      throw new Error(result?.error || 'Failed to load departments.')
    }

    return result?.departments || []
  }

  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before loading departments.')
  }

  const response = await fetch(path, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  })

  const result = (await response.json().catch(() => null)) as DepartmentCatalogResponse | null

  if (!response.ok) {
    throw new Error(result?.error || 'Failed to load departments.')
  }

  return result?.departments || []
}

export const createDepartment = async (input: { name: string }) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before creating a department.')
  }

  const response = await fetch('/api/admin/departments', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(input),
  })

  const result = (await response.json().catch(() => null)) as
    | (DepartmentCatalogResponse & { department?: DepartmentCatalogEntry })
    | null

  if (!response.ok || !result?.department) {
    throw new Error(result?.error || 'Failed to create the department.')
  }

  return {
    department: result.department,
    departments: result.departments || [],
  }
}

export const updateDepartment = async (
  departmentId: string,
  updates: { name?: string; isActive?: boolean }
) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before updating a department.')
  }

  const response = await fetch(`/api/admin/departments/${encodeURIComponent(departmentId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(updates),
  })

  const result = (await response.json().catch(() => null)) as
    | (DepartmentCatalogResponse & { department?: DepartmentCatalogEntry })
    | null

  if (!response.ok || !result?.department) {
    throw new Error(result?.error || 'Failed to update the department.')
  }

  return {
    department: result.department,
    departments: result.departments || [],
  }
}

export const deleteDepartment = async (departmentId: string) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before deleting a department.')
  }

  const response = await fetch(`/api/admin/departments/${encodeURIComponent(departmentId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  })

  const result = (await response.json().catch(() => null)) as
    | (DepartmentCatalogResponse & { department?: DepartmentCatalogEntry })
    | null

  if (!response.ok || !result?.department) {
    throw new Error(result?.error || 'Failed to delete the department.')
  }

  return {
    department: result.department,
    departments: result.departments || [],
  }
}

export const createClaimType = async (input: { name: string; priceThreshold?: number | null }) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before creating a claim type.')
  }

  const response = await fetch('/api/admin/claim-types', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(input),
  })

  const result = (await response.json().catch(() => null)) as
    | (ClaimTypeCatalogResponse & { claimType?: ClaimTypeCatalogEntry })
    | null

  if (!response.ok || !result?.claimType) {
    throw new Error(result?.error || 'Failed to create the claim type.')
  }

  return {
    claimType: result.claimType,
    claimTypes: result.claimTypes || [],
  }
}

export const updateClaimType = async (
  claimTypeId: string,
  updates: { name?: string; isActive?: boolean; priceThreshold?: number | null }
) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before updating a claim type.')
  }

  const response = await fetch(`/api/admin/claim-types/${encodeURIComponent(claimTypeId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(updates),
  })

  const result = (await response.json().catch(() => null)) as
    | (ClaimTypeCatalogResponse & { claimType?: ClaimTypeCatalogEntry })
    | null

  if (!response.ok || !result?.claimType) {
    throw new Error(result?.error || 'Failed to update the claim type.')
  }

  return {
    claimType: result.claimType,
    claimTypes: result.claimTypes || [],
  }
}

export const deleteClaimType = async (claimTypeId: string) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before deleting a claim type.')
  }

  const response = await fetch(`/api/admin/claim-types/${encodeURIComponent(claimTypeId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  })

  const result = (await response.json().catch(() => null)) as
    | (ClaimTypeCatalogResponse & { claimType?: ClaimTypeCatalogEntry })
    | null

  if (!response.ok || !result?.claimType) {
    throw new Error(result?.error || 'Failed to delete the claim type.')
  }

  return {
    claimType: result.claimType,
    claimTypes: result.claimTypes || [],
  }
}

// Get user's claims
export const getEmployeeClaims = async (employeeEmail: string) => {
  const { data, error } = await supabase
    .from('claims')
    .select('*')
    .eq('employee_email', employeeEmail)
    .order('date_submitted', { ascending: false })

  if (error) throw error
  return data
}

export const getEmployeeClaimDrafts = async () => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before loading claim drafts.')
  }

  const response = await fetch('/api/claims/drafts', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
        drafts?: ClaimDraftRecord[]
      }
    | null

  if (!response.ok) {
    throw new Error(result?.error || 'Failed to load the claim drafts.')
  }

  return result?.drafts || []
}

export const saveClaimDraft = async (draft: ClaimDraftInput) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before saving a draft.')
  }

  const response = await fetch('/api/claims/drafts', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(draft),
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
        draft?: ClaimDraftRecord
      }
    | null

  if (!response.ok || !result?.draft) {
    throw new Error(result?.error || 'Failed to save the claim draft.')
  }

  return result.draft
}

export const deleteClaimDraft = async (draftId: string) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before deleting a draft.')
  }

  const response = await fetch(`/api/claims/drafts/${encodeURIComponent(draftId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
      }
    | null

  if (!response.ok) {
    throw new Error(result?.error || 'Failed to delete the claim draft.')
  }
}

export const deleteSubmittedClaims = async ({
  claimId,
  claimRowIds,
}: {
  claimId?: string
  claimRowIds?: string[]
}) => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before deleting a claim.')
  }

  const response = await fetch('/api/claims/delete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({
      claimId: claimId?.trim() || undefined,
      claimRowIds,
    }),
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
        deletedClaimIds?: string[]
        deletedClaimRowIds?: string[]
      }
    | null

  if (!response.ok) {
    throw new Error(result?.error || 'Failed to delete the claim submission.')
  }

  return {
    deletedClaimIds: result?.deletedClaimIds || [],
    deletedClaimRowIds: result?.deletedClaimRowIds || [],
  }
}

// Get all claims for the approval workspace
export const getAllClaims = async <T = Record<string, unknown>>() => {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Your session expired. Please sign in again before loading approvals.')
  }

  const response = await fetch('/api/approvals/claims', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  })

  const result = (await response.json().catch(() => null)) as
    | {
        error?: string
        claims?: T[]
      }
    | null

  if (!response.ok) {
    throw new Error(result?.error || 'Failed to load approval queue claims.')
  }

  return result?.claims || []
}

// Update claim status
export const updateClaimStatus = async (
  claimRowId: string,
  status: ClaimStatus,
  rejectionReason?: string,
  reviewedBy?: string
) => {
  const updateData: {
    status: ClaimStatus
    updated_at: string
    rejection_reason?: string
    reviewed_by?: string
  } = {
    status,
    updated_at: new Date().toISOString(),
  }

  if (rejectionReason) updateData.rejection_reason = rejectionReason
  if (reviewedBy) updateData.reviewed_by = reviewedBy

  const { error } = await supabase
    .from('claims')
    .update(updateData)
    .eq('id', claimRowId)

  if (error) throw error
}

// Get user profile
export const getUserProfile = async (email: string) => {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('*')
    .eq('email', email)
    .single()

  if (error) throw error
  return data
}

export const getUserDepartments = async (userId: string) => {
  const { data, error } = await supabase
    .from('user_department_assignments')
    .select('department')
    .eq('user_id', userId)

  if (error) throw error

  return [
    ...new Set(
      (data || [])
        .map((assignment) => assignment.department?.trim() || '')
        .filter((department) => department.length > 0)
    ),
  ]
}

// Get user notifications
export const getUserNotifications = async (userId: string) => {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (error) throw error
  return data?.map((notification) => normalizeNotification(notification as NotificationRecordInput)) || []
}

// Subscribe to notifications
export const subscribeToNotifications = (
  userId: string,
  callback: (payload: RealtimePostgresInsertPayload<NotificationRecord>) => void
) => {
  const channelId =
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`

  const channel = supabase
    .channel(`notifications:${userId}:${channelId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      },
      (payload) =>
        callback({
          ...payload,
          new: normalizeNotification(payload.new as NotificationRecordInput),
        } as RealtimePostgresInsertPayload<NotificationRecord>)
    )

  channel.subscribe()

  return channel
}

export const subscribeToEmployeeClaimUpdates = (
  employeeEmail: string,
  callback: (payload: RealtimePostgresUpdatePayload<ClaimStatusRealtimeRecord>) => void
) => {
  const channelId =
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`

  const channel = supabase
    .channel(`claims:${employeeEmail}:${channelId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'claims',
        filter: `employee_email=eq.${employeeEmail}`,
      },
      callback
    )

  channel.subscribe()

  return channel
}

// Mark notification as read
export const markNotificationAsRead = async (notificationId: string) => {
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', notificationId)

  if (error) throw error
}

// Export claims to CSV
export const exportClaimsToCSV = async (claims: CsvClaim[]) => {
  const headers = [
    'Claim ID',
    'Claim Item',
    'Employee Name',
    'Employee Email',
    'Phone',
    'Claim Title',
    'Claim Type',
    'Issue Date',
    'Amount',
    'Date Submitted',
    'Status',
    'Rejection Reason',
    'Notified',
  ]

  const rows = claims.map((claim) => [
    claim.claim_id,
    claim.claim_item_number || '',
    claim.employee_name,
    claim.employee_email,
    claim.phone,
    claim.claim_title || '',
    claim.claim_type || '',
    claim.claim_date,
    claim.amount,
    new Date(claim.date_submitted).toLocaleDateString(),
    claim.status,
    claim.rejection_reason || '',
    claim.notified ? 'Yes' : 'No',
  ])

  const csvContent = [
    headers.join(','),
    ...rows.map((row) => row.map((cell) => `"${cell}"`).join(',')),
  ].join('\n')

  return csvContent
}
