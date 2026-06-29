import { createClient } from '@supabase/supabase-js'
import {
  canUseClaimWorkspace,
  getClaimWorkspaceIdentity,
  getUserDepartmentAccessById,
  hasDepartmentAccess,
} from '@/lib/department-access'
import { reserveClaimGroup } from '@/lib/report-groups'
import { supabaseServer } from '@/lib/supabase'

type CreateReportRequest = {
  reportName?: string
  reportPurpose?: string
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

    const normalizedUserEmail = user.email.toLowerCase()

    const profile = await getUserDepartmentAccessById(user.id)

    if (!profile) {
      return Response.json({ error: 'Your account profile could not be found.' }, { status: 404 })
    }

    if (!canUseClaimWorkspace(profile)) {
      return Response.json(
        { error: 'Your account is not allowed to use report workspaces.' },
        { status: 403 }
      )
    }

    const adminClient = supabaseServer()
    const { data, error } = await adminClient
      .from('claim_groups')
      .select(
        'id, claim_id, employee_id, employee_name, employee_email, department, report_name, report_purpose, report_status, created_at, updated_at'
      )
      .eq('employee_email', normalizedUserEmail)
      .order('updated_at', { ascending: false })

    if (error) {
      throw error
    }

    const reports = (data || []).filter(
      (report) =>
        report.employee_email.toLowerCase() === normalizedUserEmail &&
        hasDepartmentAccess(profile.departments, report.department)
    )

    return Response.json({ reports })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to load the report workspaces.') },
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

    const body = (await request.json().catch(() => ({}))) as CreateReportRequest
    const reportName = body.reportName?.trim() || ''
    const reportPurpose = body.reportPurpose?.trim() || ''

    if (!reportName || !reportPurpose) {
      return Response.json(
        { error: 'Give the report a name and explain its purpose before saving.' },
        { status: 400 }
      )
    }

    const profile = await getUserDepartmentAccessById(user.id)

    if (!profile) {
      return Response.json({ error: 'Your account profile could not be found.' }, { status: 404 })
    }

    if (!canUseClaimWorkspace(profile)) {
      return Response.json(
        { error: 'Your account is not allowed to create report workspaces.' },
        { status: 403 }
      )
    }

    const department = profile.department?.trim() || profile.departments[0] || ''

    if (!department || !hasDepartmentAccess(profile.departments, department)) {
      return Response.json(
        { error: 'Your account does not have an assigned department for report creation yet.' },
        { status: 403 }
      )
    }

    const report = await reserveClaimGroup({
      employeeId: getClaimWorkspaceIdentity(profile),
      employeeName: profile.name,
      employeeEmail: profile.email.toLowerCase(),
      department,
      reportName,
      reportPurpose,
      reportStatus: 'draft',
    })

    return Response.json({ report })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to create the report workspace.') },
      { status: 500 }
    )
  }
}
