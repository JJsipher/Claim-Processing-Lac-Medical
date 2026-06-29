import { getUserDepartmentAccessById } from '@/lib/department-access'
import {
  deleteDepartment,
  getDepartmentCatalogResponse,
  updateDepartment,
} from '@/lib/server-departments'
import { createClient } from '@supabase/supabase-js'

type UpdateDepartmentRequest = {
  name?: string
  isActive?: boolean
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
      error: Response.json({ error: 'Only super admins can manage departments.' }, { status: 403 }),
    }
  }

  return { profile }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ departmentId: string }> }
) {
  try {
    const access = await ensureSuperAdmin(request)

    if ('error' in access) {
      return access.error
    }

    const body = (await request.json()) as UpdateDepartmentRequest
    const { departmentId } = await params
    const updatedDepartment = await updateDepartment(departmentId, {
      name: body.name,
      isActive: body.isActive,
    })
    const result = await getDepartmentCatalogResponse({ includeInactive: true })

    return Response.json({
      department: updatedDepartment,
      departments: result.departments,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to update the department.') },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ departmentId: string }> }
) {
  try {
    const access = await ensureSuperAdmin(request)

    if ('error' in access) {
      return access.error
    }

    const { departmentId } = await params
    const deletedDepartment = await deleteDepartment(departmentId)
    const result = await getDepartmentCatalogResponse({ includeInactive: true })

    return Response.json({
      department: deletedDepartment,
      departments: result.departments,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to delete the department.') },
      { status: 500 }
    )
  }
}
