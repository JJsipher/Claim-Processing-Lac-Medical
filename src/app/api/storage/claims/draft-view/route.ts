import { createClient } from '@supabase/supabase-js'
import {
  canUseClaimWorkspace,
  getUserDepartmentAccessById,
  hasDepartmentAccess,
} from '@/lib/department-access'
import { supabaseServer } from '@/lib/supabase'

export const runtime = 'nodejs'

const bucketName = 'claim-images'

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

    const requestUrl = new URL(request.url)
    const draftId = requestUrl.searchParams.get('draftId')?.trim() || ''

    if (!draftId) {
      return Response.json({ error: 'Draft id is required.' }, { status: 400 })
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

    if (authError || !user?.email) {
      return Response.json({ error: 'Your session is invalid or expired.' }, { status: 401 })
    }

    const profile = await getUserDepartmentAccessById(user.id)

    if (!profile) {
      return Response.json({ error: 'Your account profile could not be found.' }, { status: 404 })
    }

    if (!canUseClaimWorkspace(profile)) {
      return Response.json(
        { error: 'Your account is not allowed to view saved expense receipts.' },
        { status: 403 }
      )
    }

    const adminClient = supabaseServer()
    const { data: draft, error: draftError } = await adminClient
      .from('claim_drafts')
      .select('id, employee_email, department, image_url')
      .eq('id', draftId)
      .maybeSingle()

    if (draftError) {
      throw draftError
    }

    if (!draft) {
      return Response.json({ error: 'Saved expense could not be found.' }, { status: 404 })
    }

    if (
      draft.employee_email.toLowerCase() !== profile.email.toLowerCase() ||
      !hasDepartmentAccess(profile.departments, draft.department)
    ) {
      return Response.json(
        { error: 'You are not allowed to view this saved expense receipt.' },
        { status: 403 }
      )
    }

    const storagePath = draft.image_url?.trim() || ''

    if (!storagePath) {
      return Response.json(
        { error: 'No receipt image was attached to this saved expense.' },
        { status: 404 }
      )
    }

    const { data: signedUrlData, error: signedUrlError } = await adminClient.storage
      .from(bucketName)
      .createSignedUrl(storagePath, 60 * 30)

    if (signedUrlError || !signedUrlData?.signedUrl) {
      throw signedUrlError || new Error('Failed to create a signed receipt URL.')
    }

    return Response.json({
      imageUrl: signedUrlData.signedUrl,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to prepare the saved receipt image.') },
      { status: 500 }
    )
  }
}
