import { createClient } from '@supabase/supabase-js'
import {
  buildClaimTypeThresholdMap,
  getClaimTypeThresholdViolation,
  getClaimTypeThresholdViolationMessage,
} from '@/lib/claim-type-thresholds'
import {
  canUseClaimWorkspace,
  getClaimWorkspaceIdentity,
  getUserDepartmentAccessById,
  hasDepartmentAccess,
} from '@/lib/department-access'
import { listClaimTypes } from '@/lib/server-claim-types'
import { supabaseServer } from '@/lib/supabase'

type SaveClaimDraftRequest = {
  draftId?: string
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
  claimGroupId?: string
  allowIncomplete?: boolean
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

const normalizeDraftPayload = (claim: SaveClaimDraftRequest) => {
  const draftId = claim.draftId?.trim() || ''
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
  const claimGroupId = claim.claimGroupId?.trim() || ''
  const allowIncomplete = Boolean(claim.allowIncomplete)

  if (!employeeId || !employeeName || !employeeEmail || !imageUrl) {
    throw new ValidationError(
      allowIncomplete
        ? 'A report-linked receipt needs an account profile and uploaded image.'
        : 'Complete the claim details before saving a draft.'
    )
  }

  if (!allowIncomplete) {
    if (!phone || !claimTitle || !claimType || !claimDate) {
      throw new ValidationError('Complete the claim details before saving a draft.')
    }

    if (typeof amount !== 'number' || Number.isNaN(amount) || amount <= 0) {
      throw new ValidationError('Claim amount must be a valid positive number.')
    }

  }

  return {
    draftId,
    employeeId,
    employeeName,
    employeeEmail,
    phone,
    claimTitle,
    claimType,
    claimDate,
    amount:
      typeof amount === 'number' && !Number.isNaN(amount) && amount >= 0
        ? amount
        : allowIncomplete
          ? 0
          : amount,
    imageUrl,
    extractedText,
    claimGroupId,
    allowIncomplete,
  }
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

export async function GET(request: Request) {
  try {
    const accessToken = getAccessToken(request.headers.get('authorization'))

    if (!accessToken) {
      return Response.json({ error: 'Missing authorization token.' }, { status: 401 })
    }

    const authClient = createAuthClient()
    const {
      data: { user },
      error: authError,
    } = await authClient.auth.getUser(accessToken)

    if (authError || !user?.email) {
      return Response.json({ error: 'Your session is invalid or expired.' }, { status: 401 })
    }

    const profile = await getUserDepartmentAccessById(user.id)

    if (!profile) {
      return Response.json({ error: 'Your account profile could not be found.' }, { status: 404 })
    }

    if (!canUseClaimWorkspace(profile)) {
      return Response.json(
        { error: 'Your account is not allowed to use claim drafts.' },
        { status: 403 }
      )
    }

    const adminClient = supabaseServer()
    const { data, error } = await adminClient
      .from('claim_drafts')
      .select('*')
      .eq('employee_email', profile.email)
      .order('created_at', { ascending: false })

    if (error) {
      throw error
    }

    return Response.json({
      drafts: data || [],
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to load claim drafts.') },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  try {
    const accessToken = getAccessToken(request.headers.get('authorization'))

    if (!accessToken) {
      return Response.json({ error: 'Missing authorization token.' }, { status: 401 })
    }

    const authClient = createAuthClient()
    const {
      data: { user },
      error: authError,
    } = await authClient.auth.getUser(accessToken)

    if (authError || !user?.email) {
      return Response.json({ error: 'Your session is invalid or expired.' }, { status: 401 })
    }

    const body = (await request.json()) as SaveClaimDraftRequest
    const draft = normalizeDraftPayload(body)
    const profile = await getUserDepartmentAccessById(user.id)

    if (!profile) {
      return Response.json({ error: 'Your account profile could not be found.' }, { status: 404 })
    }

    if (!canUseClaimWorkspace(profile)) {
      return Response.json(
        { error: 'Your account is not allowed to save claim drafts.' },
        { status: 403 }
      )
    }

    if (
      profile.email.toLowerCase() !== draft.employeeEmail ||
      getClaimWorkspaceIdentity(profile) !== draft.employeeId
    ) {
      return Response.json(
        { error: 'Draft details do not match the signed-in account profile.' },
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
        { error: 'Your account is not assigned access to save drafts for this department.' },
        { status: 403 }
      )
    }

    if (!draft.allowIncomplete) {
      const claimTypes = await listClaimTypes()
      const validClaimTypes = new Set(claimTypes.map((claimType) => claimType.name))
      const claimTypeThresholdMap = buildClaimTypeThresholdMap(claimTypes)

      if (!validClaimTypes.has(draft.claimType)) {
        return Response.json(
          { error: 'Please choose a valid claim type before saving a draft.' },
          { status: 400 }
        )
      }

      const thresholdViolation = getClaimTypeThresholdViolation({
        claimType: draft.claimType,
        amount: Number(draft.amount || 0),
        thresholdMap: claimTypeThresholdMap,
      })

      if (thresholdViolation) {
        return Response.json(
          { error: getClaimTypeThresholdViolationMessage(thresholdViolation) },
          { status: 400 }
        )
      }
    }

    if (draft.claimGroupId) {
      const { data: reportGroup, error: reportLookupError } = await supabaseServer()
        .from('claim_groups')
        .select('id, employee_email, department')
        .eq('id', draft.claimGroupId)
        .maybeSingle()

      if (reportLookupError) {
        throw reportLookupError
      }

      if (!reportGroup) {
        return Response.json(
          { error: 'The selected report workspace could not be found anymore.' },
          { status: 404 }
        )
      }

      if (
        reportGroup.employee_email.toLowerCase() !== profile.email.toLowerCase() ||
        reportGroup.department !== employeeDepartment
      ) {
        return Response.json(
          { error: 'You can only save drafts inside your own report workspace.' },
          { status: 403 }
        )
      }
    }

    const adminClient = supabaseServer()
    let data: Record<string, unknown> | null = null
    let error: unknown = null
    let existingClaimGroupId: string | null = null

    const draftPayload = {
      claim_group_id: draft.claimGroupId || null,
      employee_id: draft.employeeId,
      employee_name: draft.employeeName,
      employee_email: draft.employeeEmail,
      department: employeeDepartment,
      phone: draft.phone,
      claim_title: draft.claimTitle,
      claim_type: draft.claimType,
      claim_date_text: draft.claimDate,
      amount: draft.amount,
      image_url: draft.imageUrl,
      raw_extracted_text: draft.extractedText,
      updated_at: new Date().toISOString(),
    }

    if (draft.draftId) {
      const { data: existingDraft, error: existingDraftError } = await adminClient
        .from('claim_drafts')
        .select('id, employee_email, department, claim_group_id')
        .eq('id', draft.draftId)
        .maybeSingle()

      if (existingDraftError) {
        throw existingDraftError
      }

      if (!existingDraft) {
        return Response.json({ error: 'The saved report item could not be found anymore.' }, { status: 404 })
      }

      existingClaimGroupId = existingDraft.claim_group_id || null

      if (
        existingDraft.employee_email.toLowerCase() !== profile.email.toLowerCase() ||
        existingDraft.department !== employeeDepartment
      ) {
        return Response.json(
          { error: 'You are not allowed to update this saved report item.' },
          { status: 403 }
        )
      }

      const updateResult = await adminClient
        .from('claim_drafts')
        .update(draftPayload)
        .eq('id', draft.draftId)
        .select('*')
        .single()

      data = updateResult.data
      error = updateResult.error
    } else {
      const insertResult = await adminClient
        .from('claim_drafts')
        .insert([draftPayload])
        .select('*')
        .single()

      data = insertResult.data
      error = insertResult.error
    }

    if (error) {
      throw error
    }

    const touchedClaimGroupIds = [
      ...new Set(
        [existingClaimGroupId, draft.claimGroupId || null]
          .map((claimGroupId) => claimGroupId?.trim() || '')
          .filter((claimGroupId) => claimGroupId.length > 0)
      ),
    ]

    if (touchedClaimGroupIds.length > 0) {
      await adminClient
        .from('claim_groups')
        .update({ updated_at: new Date().toISOString() })
        .in('id', touchedClaimGroupIds)
    }

    return Response.json({
      draft: data,
    })
  } catch (error) {
    if (error instanceof ValidationError) {
      return Response.json({ error: error.message }, { status: 400 })
    }

    return Response.json(
      { error: getErrorMessage(error, 'Failed to save the claim draft.') },
      { status: 500 }
    )
  }
}
