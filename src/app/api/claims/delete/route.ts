import { createClient } from '@supabase/supabase-js'
import {
  canUseClaimWorkspace,
  getUserDepartmentAccessById,
  hasDepartmentAccess,
} from '@/lib/department-access'
import { removeUnusedClaimImages } from '@/lib/claim-storage'
import { supabaseServer } from '@/lib/supabase'

type DeleteClaimsRequest = {
  claimRowId?: string
  claimRowIds?: string[]
  claimId?: string
}

type DeletableClaimRecord = {
  id: string
  claim_id: string
  claim_group_id: string
  employee_email: string
  department: string
  status: string
  current_approval_step: number | null
  image_url: string | null
}

const deletableStatus = 'Pending Approval'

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

const getRequestedClaimRowIds = (body: DeleteClaimsRequest) => {
  const claimRowIds = new Set<string>()

  if (body.claimRowId?.trim()) {
    claimRowIds.add(body.claimRowId.trim())
  }

  for (const claimRowId of body.claimRowIds || []) {
    const trimmedClaimRowId = claimRowId.trim()
    if (trimmedClaimRowId) {
      claimRowIds.add(trimmedClaimRowId)
    }
  }

  return [...claimRowIds]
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

    const body = (await request.json()) as DeleteClaimsRequest
    const requestedClaimRowIds = getRequestedClaimRowIds(body)
    const requestedClaimId = body.claimId?.trim() || ''

    if (requestedClaimRowIds.length === 0 && !requestedClaimId) {
      return Response.json({ error: 'Choose a claim item or Claim ID to delete.' }, { status: 400 })
    }

    const profile = await getUserDepartmentAccessById(user.id)

    if (!profile) {
      return Response.json({ error: 'Your account profile could not be found.' }, { status: 404 })
    }

    if (!canUseClaimWorkspace(profile)) {
      return Response.json(
        { error: 'Your account is not allowed to delete claim submissions.' },
        { status: 403 }
      )
    }

    const adminClient = supabaseServer()
    let claimLookupQuery = adminClient
      .from('claims')
      .select('id, claim_id, claim_group_id, employee_email, department, status, current_approval_step, image_url')

    claimLookupQuery =
      requestedClaimRowIds.length > 0
        ? claimLookupQuery.in('id', requestedClaimRowIds)
        : claimLookupQuery.eq('claim_id', requestedClaimId)

    const { data: claimRecords, error: claimLookupError } = await claimLookupQuery

    if (claimLookupError) {
      throw claimLookupError
    }

    const matchedClaims = (claimRecords || []) as DeletableClaimRecord[]

    if (matchedClaims.length === 0) {
      return Response.json({ error: 'No claim submission matched your request.' }, { status: 404 })
    }

    const foreignClaims = matchedClaims.filter(
      (claim) =>
        claim.employee_email.toLowerCase() !== profile.email.toLowerCase() ||
        !hasDepartmentAccess(profile.departments, claim.department)
    )

    if (foreignClaims.length > 0) {
      return Response.json(
        { error: 'You can only delete claim submissions from your own account and department.' },
        { status: 403 }
      )
    }

    const lockedClaims = matchedClaims.filter(
      (claim) => claim.status !== deletableStatus || (claim.current_approval_step || 1) > 1
    )

    if (lockedClaims.length > 0) {
      return Response.json(
        {
          error:
            'Only claims still waiting at the first approval step can be deleted. Once a claim moves forward in the review flow, it stays locked for audit reasons.',
        },
        { status: 409 }
      )
    }

    if (requestedClaimRowIds.length > 0) {
      const foundClaimRowIds = new Set(matchedClaims.map((claim) => claim.id))
      const missingClaimRowIds = requestedClaimRowIds.filter((claimRowId) => !foundClaimRowIds.has(claimRowId))

      if (missingClaimRowIds.length > 0) {
        return Response.json(
          {
            error:
              missingClaimRowIds.length === 1
                ? 'One claim item was not found.'
                : 'Some claim items could not be found.',
          },
          { status: 404 }
        )
      }
    }

    const matchedClaimRowIds = matchedClaims.map((claim) => claim.id)
    const touchedClaimGroupIds = [...new Set(matchedClaims.map((claim) => claim.claim_group_id))]
    const deletedClaimIds = [...new Set(matchedClaims.map((claim) => claim.claim_id))]
    const deletedStoragePaths = matchedClaims.map((claim) => claim.image_url)

    const { error: deleteError } = await adminClient.from('claims').delete().in('id', matchedClaimRowIds)

    if (deleteError) {
      throw deleteError
    }

    for (const claimGroupId of touchedClaimGroupIds) {
      const { count, error: remainingClaimsError } = await adminClient
        .from('claims')
        .select('id', { count: 'exact', head: true })
        .eq('claim_group_id', claimGroupId)

      if (remainingClaimsError) {
        throw remainingClaimsError
      }

      if ((count || 0) === 0) {
        const { error: deleteGroupError } = await adminClient
          .from('claim_groups')
          .delete()
          .eq('id', claimGroupId)

        if (deleteGroupError) {
          throw deleteGroupError
        }
      }
    }

    await removeUnusedClaimImages({
      storagePaths: deletedStoragePaths,
    })

    return Response.json({
      deleted: true,
      deletedClaimIds,
      deletedClaimRowIds: matchedClaimRowIds,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to delete the claim submission.') },
      { status: 500 }
    )
  }
}
