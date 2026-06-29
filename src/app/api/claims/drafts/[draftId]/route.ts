import { createClient } from '@supabase/supabase-js'
import {
  canUseClaimWorkspace,
  getUserDepartmentAccessById,
  hasDepartmentAccess,
} from '@/lib/department-access'
import { removeUnusedClaimImages } from '@/lib/claim-storage'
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
  context: RouteContext<'/api/claims/drafts/[draftId]'>
) {
  try {
    const accessToken = getAccessToken(request.headers.get('authorization'))

    if (!accessToken) {
      return Response.json({ error: 'Missing authorization token.' }, { status: 401 })
    }

    const { draftId } = await context.params

    if (!draftId?.trim()) {
      return Response.json({ error: 'Draft id is required.' }, { status: 400 })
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
        { error: 'Your account is not allowed to delete claim drafts.' },
        { status: 403 }
      )
    }

    const adminClient = supabaseServer()
    const { data: draft, error: draftLookupError } = await adminClient
      .from('claim_drafts')
      .select('id, claim_group_id, employee_email, department, image_url')
      .eq('id', draftId)
      .maybeSingle()

    if (draftLookupError) {
      throw draftLookupError
    }

    if (!draft) {
      return Response.json({ error: 'Draft could not be found.' }, { status: 404 })
    }

    if (
      draft.employee_email.toLowerCase() !== profile.email.toLowerCase() ||
      !hasDepartmentAccess(profile.departments, draft.department)
    ) {
      return Response.json(
        { error: 'You are not allowed to delete this claim draft.' },
        { status: 403 }
      )
    }

    const { error: deleteError } = await adminClient.from('claim_drafts').delete().eq('id', draftId)

    if (deleteError) {
      throw deleteError
    }

    if (draft.claim_group_id) {
      await adminClient
        .from('claim_groups')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', draft.claim_group_id)
    }

    await removeUnusedClaimImages({
      storagePaths: [draft.image_url],
    })

    return Response.json({
      draftId,
      deleted: true,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to delete the claim draft.') },
      { status: 500 }
    )
  }
}
