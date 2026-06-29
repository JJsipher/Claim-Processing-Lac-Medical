import { createClient } from '@supabase/supabase-js'
import { getApprovalWorkspaceAccessByEmail } from '@/lib/approval-access'
import { getUserDepartmentAccessById } from '@/lib/department-access'
import { supabaseServer } from '@/lib/supabase'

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

export async function GET(request: Request) {
  try {
    const accessToken = getAccessToken(request.headers.get('authorization'))

    if (!accessToken) {
      return Response.json({ error: 'Missing authorization token.' }, { status: 401 })
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error('Supabase environment variables are not configured correctly.')
    }

    const authClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const {
      data: { user },
      error: authError,
    } = await authClient.auth.getUser(accessToken)

    if (authError || !user) {
      return Response.json({ error: 'Your session is invalid or expired.' }, { status: 401 })
    }

    const profile = await getUserDepartmentAccessById(user.id)

    if (!profile) {
      return Response.json({ error: 'Your account profile could not be found.' }, { status: 404 })
    }

    if (profile.role === 'super_admin') {
      return Response.json(
        { error: 'Super admins can manage configuration only and cannot access approval queues.' },
        { status: 403 }
      )
    }

    const approvalAccess = await getApprovalWorkspaceAccessByEmail(profile.email)

    if (!approvalAccess.canAccessApprovals || approvalAccess.reviewerDepartments.length === 0) {
      return Response.json(
        { error: 'You are not part of any active approval flow right now.' },
        { status: 403 }
      )
    }

    const adminClient = supabaseServer()
    const { data: claims, error: claimsError } = await adminClient
      .from('claims')
      .select('*')
      .in('department', approvalAccess.reviewerDepartments)
      .order('date_submitted', { ascending: false })

    if (claimsError) {
      throw claimsError
    }

    return Response.json({
      claims: claims || [],
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to load approval queue claims.') },
      { status: 500 }
    )
  }
}
