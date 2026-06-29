import { getUserDepartmentAccessById } from '@/lib/department-access'
import { createClaimType, getClaimTypeCatalogResponse } from '@/lib/server-claim-types'
import { createClient } from '@supabase/supabase-js'

type CreateClaimTypeRequest = {
  name?: string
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

export async function GET(request: Request) {
  try {
    const access = await ensureSuperAdmin(request)

    if ('error' in access) {
      return access.error
    }

    const result = await getClaimTypeCatalogResponse({ includeInactive: true })
    return Response.json(result)
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to load claim types.') },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  try {
    const access = await ensureSuperAdmin(request)

    if ('error' in access) {
      return access.error
    }

    const body = (await request.json()) as CreateClaimTypeRequest
    const createdClaimType = await createClaimType({
      name: body.name || '',
      priceThreshold:
        typeof body.priceThreshold === 'number' || body.priceThreshold === null
          ? body.priceThreshold
          : undefined,
    })
    const result = await getClaimTypeCatalogResponse({ includeInactive: true })

    return Response.json({
      claimType: createdClaimType,
      claimTypes: result.claimTypes,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to create the claim type.') },
      { status: 500 }
    )
  }
}
