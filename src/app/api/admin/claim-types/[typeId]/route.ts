import { getUserDepartmentAccessById } from '@/lib/department-access'
import {
  deleteClaimType,
  getClaimTypeCatalogResponse,
  updateClaimType,
} from '@/lib/server-claim-types'
import { createClient } from '@supabase/supabase-js'

type UpdateClaimTypeRequest = {
  name?: string
  isActive?: boolean
  priceThreshold?: number | null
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

const ensureSuperAdmin = async (request: Request) => {
  const accessToken = getAccessToken(request.headers.get('authorization'))

  if (!accessToken) {
    return {
      error: Response.json({ error: 'Missing authorization token.' }, { status: 401 }),
    }
  }

  const authClient = createAuthClient()
  const {
    data: { user },
    error: authError,
  } = await authClient.auth.getUser(accessToken)

  if (authError || !user) {
    return {
      error: Response.json({ error: 'Your session is invalid or expired.' }, { status: 401 }),
    }
  }

  const profile = await getUserDepartmentAccessById(user.id)

  if (!profile || profile.role !== 'super_admin') {
    return {
      error: Response.json({ error: 'Only super admins can manage claim types.' }, { status: 403 }),
    }
  }

  return { profile }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ typeId: string }> }
) {
  try {
    const access = await ensureSuperAdmin(request)

    if ('error' in access) {
      return access.error
    }

    const body = (await request.json()) as UpdateClaimTypeRequest
    const { typeId } = await params
    const updatedClaimType = await updateClaimType(typeId, {
      name: body.name,
      isActive: body.isActive,
      priceThreshold:
        typeof body.priceThreshold === 'number' || body.priceThreshold === null
          ? body.priceThreshold
          : undefined,
    })
    const result = await getClaimTypeCatalogResponse({ includeInactive: true })

    return Response.json({
      claimType: updatedClaimType,
      claimTypes: result.claimTypes,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to update the claim type.') },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ typeId: string }> }
) {
  try {
    const access = await ensureSuperAdmin(request)

    if ('error' in access) {
      return access.error
    }

    const { typeId } = await params
    const deletedClaimType = await deleteClaimType(typeId)
    const result = await getClaimTypeCatalogResponse({ includeInactive: true })

    return Response.json({
      claimType: deletedClaimType,
      claimTypes: result.claimTypes,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to delete the claim type.') },
      { status: 500 }
    )
  }
}
