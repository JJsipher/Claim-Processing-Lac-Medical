import { createClient } from '@supabase/supabase-js'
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

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ flowId: string }> }
) {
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

    if (!profile || profile.role !== 'super_admin') {
      return Response.json(
        { error: 'Only super admins can delete claim flows.' },
        { status: 403 }
      )
    }

    const { flowId } = await params
    const normalizedFlowId = flowId.trim()

    if (!normalizedFlowId) {
      return Response.json({ error: 'Choose a claim flow to delete.' }, { status: 400 })
    }

    const adminClient = supabaseServer()
    const { count, error: pendingClaimsError } = await adminClient
      .from('claims')
      .select('id', { count: 'exact', head: true })
      .eq('approval_flow_id', normalizedFlowId)
      .eq('status', 'Pending Approval')

    if (pendingClaimsError) {
      throw pendingClaimsError
    }

    if ((count || 0) > 0) {
      return Response.json(
        {
          error:
            'This flow still has pending claims using it. Finish or reroute those claims before deleting the flow.',
        },
        { status: 409 }
      )
    }

    const { error: deleteFlowError } = await adminClient
      .from('claim_approval_flows')
      .delete()
      .eq('id', normalizedFlowId)

    if (deleteFlowError) {
      throw deleteFlowError
    }

    return Response.json({ deleted: true, flowId: normalizedFlowId })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to delete the claim flow.') },
      { status: 500 }
    )
  }
}
