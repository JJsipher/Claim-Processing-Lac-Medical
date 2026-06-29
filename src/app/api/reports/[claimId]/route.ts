import { createClient } from '@supabase/supabase-js'
import {
  canUseClaimWorkspace,
  getUserDepartmentAccessById,
  hasDepartmentAccess,
} from '@/lib/department-access'
import { removeUnusedClaimImages } from '@/lib/claim-storage'
import { getExistingClaimGroup } from '@/lib/report-groups'
import { supabaseServer } from '@/lib/supabase'

type DeletableReportClaimRecord = {
  id: string
  image_url: string | null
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

const getAuthorizedProfile = async (request: Request) => {
  const accessToken = getAccessToken(request.headers.get('authorization'))

  if (!accessToken) {
    return { error: Response.json({ error: 'Missing authorization token.' }, { status: 401 }) }
  }

  const authClient = createAuthClient()
  const {
    data: { user },
    error: authError,
  } = await authClient.auth.getUser(accessToken)

  if (authError || !user?.email) {
    return { error: Response.json({ error: 'Your session is invalid or expired.' }, { status: 401 }) }
  }

  const profile = await getUserDepartmentAccessById(user.id)

  if (!profile) {
    return {
      error: Response.json({ error: 'Your account profile could not be found.' }, { status: 404 }),
    }
  }

  if (!canUseClaimWorkspace(profile)) {
    return {
      error: Response.json(
        { error: 'Your account is not allowed to use report workspaces.' },
        { status: 403 }
      ),
    }
  }

  return {
    profile,
    authenticatedEmail: user.email.toLowerCase(),
  }
}

const isReportOwner = (
  report: { employee_email: string; department: string },
  profile: { departments: string[] },
  authenticatedEmail: string
) =>
  report.employee_email.toLowerCase() === authenticatedEmail &&
  hasDepartmentAccess(profile.departments, report.department)

export async function GET(
  request: Request,
  context: RouteContext<'/api/reports/[claimId]'>
) {
  try {
    const authorized = await getAuthorizedProfile(request)
    if ('error' in authorized) {
      return authorized.error
    }

    const { claimId } = await context.params
    const normalizedClaimId = claimId?.trim() || ''

    if (!normalizedClaimId) {
      return Response.json({ error: 'Claim ID is required.' }, { status: 400 })
    }

    const report = await getExistingClaimGroup(normalizedClaimId)

    if (!report) {
      return Response.json({ error: 'Report workspace not found.' }, { status: 404 })
    }

    if (!isReportOwner(report, authorized.profile, authorized.authenticatedEmail)) {
      return Response.json(
        { error: 'You are not allowed to view this report workspace.' },
        { status: 403 }
      )
    }

    return Response.json({ report })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to load the report workspace.') },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: Request,
  context: RouteContext<'/api/reports/[claimId]'>
) {
  try {
    const authorized = await getAuthorizedProfile(request)
    if ('error' in authorized) {
      return authorized.error
    }

    const { claimId } = await context.params
    const normalizedClaimId = claimId?.trim() || ''

    if (!normalizedClaimId) {
      return Response.json({ error: 'Claim ID is required.' }, { status: 400 })
    }

    const report = await getExistingClaimGroup(normalizedClaimId)

    if (!report) {
      return Response.json({ error: 'Report workspace not found.' }, { status: 404 })
    }

    if (!isReportOwner(report, authorized.profile, authorized.authenticatedEmail)) {
      return Response.json(
        { error: 'You are not allowed to delete this report workspace.' },
        { status: 403 }
      )
    }

    const adminClient = supabaseServer()
    const { data: linkedClaims, error: claimLookupError } = await adminClient
      .from('claims')
      .select('id, image_url')
      .eq('claim_group_id', report.id)

    if (claimLookupError) {
      throw claimLookupError
    }

    const matchedClaims = (linkedClaims || []) as DeletableReportClaimRecord[]

    if (matchedClaims.length > 0) {
      const { error: deleteClaimsError } = await adminClient
        .from('claims')
        .delete()
        .in(
          'id',
          matchedClaims.map((claim) => claim.id)
        )

      if (deleteClaimsError) {
        throw deleteClaimsError
      }
    }

    const { data: linkedDrafts, error: draftLookupError } = await adminClient
      .from('claim_drafts')
      .select('id, image_url')
      .eq('claim_group_id', report.id)

    if (draftLookupError) {
      throw draftLookupError
    }

    if ((linkedDrafts || []).length > 0) {
      const { error: deleteDraftsError } = await adminClient
        .from('claim_drafts')
        .delete()
        .eq('claim_group_id', report.id)

      if (deleteDraftsError) {
        throw deleteDraftsError
      }
    }

    const { error: deleteNotificationsError } = await adminClient
      .from('notifications')
      .delete()
      .eq('claim_id', report.claim_id)

    if (deleteNotificationsError) {
      throw deleteNotificationsError
    }

    const { error: deleteReportError } = await adminClient
      .from('claim_groups')
      .delete()
      .eq('id', report.id)

    if (deleteReportError) {
      throw deleteReportError
    }

    await removeUnusedClaimImages({
      storagePaths: [
        ...matchedClaims.map((claim) => claim.image_url),
        ...(linkedDrafts || []).map((draft) => draft.image_url),
      ],
    })

    return Response.json({
      deleted: true,
      claimId: report.claim_id,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to delete the report workspace.') },
      { status: 500 }
    )
  }
}
