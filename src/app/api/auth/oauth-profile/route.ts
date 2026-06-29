import { createClient } from '@supabase/supabase-js'
import {
  isValidSignUpRole,
  type GoogleProvisionInput,
} from '@/lib/auth'
import { isValidDepartmentName } from '@/lib/server-departments'
import { supabaseServer } from '@/lib/supabase'

type OAuthProfileRequest = Partial<GoogleProvisionInput>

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

const getUserMetadataString = (metadata: unknown, key: string) => {
  if (typeof metadata !== 'object' || metadata === null || !(key in metadata)) {
    return ''
  }

  const value = (metadata as Record<string, unknown>)[key]
  return typeof value === 'string' ? value.trim() : ''
}

export async function POST(request: Request) {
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

    if (authError || !user?.email) {
      return Response.json({ error: 'Your session is invalid or expired.' }, { status: 401 })
    }

    const body = (await request.json().catch(() => ({}))) as OAuthProfileRequest
    const normalizedEmail = user.email.trim().toLowerCase()
    const role =
      body.role?.trim() || getUserMetadataString(user.user_metadata, 'role')
    const department =
      body.department?.trim() || getUserMetadataString(user.user_metadata, 'department')
    const employeeId =
      body.employeeId?.trim() || getUserMetadataString(user.user_metadata, 'employee_id')
    const fullName =
      body.fullName?.trim() ||
      getUserMetadataString(user.user_metadata, 'full_name') ||
      getUserMetadataString(user.user_metadata, 'name') ||
      normalizedEmail.split('@')[0]

    const adminClient = supabaseServer()

    const { data: existingProfileById, error: profileByIdError } = await adminClient
      .from('user_profiles')
      .select('id, email, name, role, employee_id, department')
      .eq('id', user.id)
      .maybeSingle()

    if (profileByIdError) {
      throw profileByIdError
    }

    if (existingProfileById) {
      if (existingProfileById.department) {
        const { error: assignmentError } = await adminClient
          .from('user_department_assignments')
          .upsert(
            [
              {
                user_id: user.id,
                department: existingProfileById.department,
              },
            ],
            { onConflict: 'user_id,department' }
          )

        if (assignmentError) {
          throw assignmentError
        }
      }

      return Response.json({ ok: true })
    }

    if (!role || !isValidSignUpRole(role)) {
      return Response.json(
        {
          error:
            'Complete Google account setup from the sign-up page first so a valid role can be assigned.',
        },
        { status: 400 }
      )
    }

    if (!department || !(await isValidDepartmentName(department))) {
      return Response.json(
        {
          error:
            'Complete Google account setup from the sign-up page first so a department can be assigned.',
        },
        { status: 400 }
      )
    }

    if (role === 'employee' && !employeeId) {
      return Response.json(
        {
          error:
            'Employee ID is required for employee Google sign-up. Start again from the sign-up page.',
        },
        { status: 400 }
      )
    }

    const { data: existingEmailProfile, error: emailLookupError } = await adminClient
      .from('user_profiles')
      .select('id')
      .eq('email', normalizedEmail)
      .maybeSingle()

    if (emailLookupError) {
      throw emailLookupError
    }

    if (existingEmailProfile && existingEmailProfile.id !== user.id) {
      return Response.json(
        {
          error:
            'An account with this email already exists. Sign in with the original method or contact an admin.',
        },
        { status: 409 }
      )
    }

    if (employeeId) {
      const { data: existingEmployeeProfile, error: employeeLookupError } = await adminClient
        .from('user_profiles')
        .select('id')
        .eq('employee_id', employeeId)
        .maybeSingle()

      if (employeeLookupError) {
        throw employeeLookupError
      }

      if (existingEmployeeProfile && existingEmployeeProfile.id !== user.id) {
        return Response.json(
          { error: 'This employee ID is already linked to an account.' },
          { status: 409 }
        )
      }
    }

    const { error: insertProfileError } = await adminClient.from('user_profiles').insert([
      {
        id: user.id,
        email: normalizedEmail,
        name: fullName,
        role,
        employee_id: employeeId || null,
        department,
      },
    ])

    if (insertProfileError) {
      throw insertProfileError
    }

    const { error: assignmentError } = await adminClient
      .from('user_department_assignments')
      .upsert(
        [
          {
            user_id: user.id,
            department,
          },
        ],
        { onConflict: 'user_id,department' }
      )

    if (assignmentError) {
      throw assignmentError
    }

    const { error: metadataUpdateError } = await adminClient.auth.admin.updateUserById(user.id, {
      user_metadata: {
        ...(typeof user.user_metadata === 'object' && user.user_metadata !== null
          ? user.user_metadata
          : {}),
        name: fullName,
        full_name: fullName,
        employee_id: employeeId || null,
        department,
        role,
      },
    })

    if (metadataUpdateError) {
      throw metadataUpdateError
    }

    return Response.json({ ok: true })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to prepare the Google account profile.') },
      { status: 500 }
    )
  }
}
