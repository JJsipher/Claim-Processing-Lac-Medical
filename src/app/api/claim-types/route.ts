import { canUseClaimWorkspace, getUserDepartmentAccessById } from '@/lib/department-access'
import { getClaimTypeCatalogResponse } from '@/lib/server-claim-types'
import { createClient } from '@supabase/supabase-js'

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

    if (authError || !user) {
      return Response.json({ error: 'Your session is invalid or expired.' }, { status: 401 })
    }

    const profile = await getUserDepartmentAccessById(user.id)

    if (!profile || !canUseClaimWorkspace(profile)) {
      return Response.json({ error: 'Your account is not allowed to use claim types.' }, { status: 403 })
    }

    const result = await getClaimTypeCatalogResponse()

    return Response.json(result)
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to load claim types.') },
      { status: 500 }
    )
  }
}
