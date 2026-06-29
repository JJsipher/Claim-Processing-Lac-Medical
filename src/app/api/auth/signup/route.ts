import { createClient } from '@supabase/supabase-js'
import { isValidSignUpRole, type SignUpInput } from '@/lib/auth'
import { isValidDepartmentName } from '@/lib/server-departments'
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

export async function POST(request: Request) {
  let createdUserId: string | null = null

  try {
    const body = (await request.json()) as Partial<SignUpInput>
    const role = body.role?.trim() || ''
    const fullName = body.fullName?.trim() || ''
    const employeeId = body.employeeId?.trim() || ''
    const department = body.department?.trim() || ''
    const email = body.email?.trim().toLowerCase() || ''
    const password = body.password || ''

    if (!role || !fullName || !department || !email || !password) {
      return Response.json({ error: 'Complete every sign-up field before continuing.' }, { status: 400 })
    }

    if (!isValidSignUpRole(role)) {
      return Response.json(
        { error: 'Choose either Employee or System Admin before continuing.' },
        { status: 400 }
      )
    }

    if (!(await isValidDepartmentName(department))) {
      return Response.json({ error: 'Choose a department from the approved list.' }, { status: 400 })
    }

    if (role === 'employee' && !employeeId) {
      return Response.json(
        { error: 'Employee ID is required for employee accounts.' },
        { status: 400 }
      )
    }

    if (password.length < 6) {
      return Response.json(
        { error: 'Use a password with at least 6 characters.' },
        { status: 400 }
      )
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error('Supabase environment variables are not configured correctly.')
    }

    const adminClient = supabaseServer()

    const { data: existingEmailProfile, error: emailLookupError } = await adminClient
      .from('user_profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle()

    if (emailLookupError) {
      throw emailLookupError
    }

    if (existingEmailProfile) {
      return Response.json(
        { error: 'An account with this email already exists. Try signing in instead.' },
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

      if (existingEmployeeProfile) {
        return Response.json(
          { error: 'This employee ID is already linked to an account.' },
          { status: 409 }
        )
      }
    }

    const publicClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    })

    const requestUrl = new URL(request.url)
    const emailRedirectTo = new URL('/login?verified=1', requestUrl.origin).toString()

    const { data: signUpData, error: signUpError } = await publicClient.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo,
        data: {
          name: fullName,
          full_name: fullName,
          employee_id: employeeId || null,
          department,
          role,
        },
      },
    })

    if (signUpError) {
      return Response.json(
        { error: getErrorMessage(signUpError, 'Failed to create the account.') },
        { status: 400 }
      )
    }

    if (!signUpData.user?.id) {
      return Response.json(
        { error: 'Supabase did not return a new user record. Please try again.' },
        { status: 500 }
      )
    }

    if (Array.isArray(signUpData.user.identities) && signUpData.user.identities.length === 0) {
      return Response.json(
        { error: 'An account with this email already exists or is still waiting for verification.' },
        { status: 409 }
      )
    }

    createdUserId = signUpData.user.id

    const { error: profileInsertError } = await adminClient.from('user_profiles').insert([
      {
        id: signUpData.user.id,
        email,
        name: fullName,
        role,
        employee_id: employeeId || null,
        department,
      },
    ])

    if (profileInsertError) {
      await adminClient.auth.admin.deleteUser(signUpData.user.id)

      if (profileInsertError.code === '23505') {
        return Response.json(
          { error: 'This email or employee ID is already tied to another account.' },
          { status: 409 }
        )
      }

      throw profileInsertError
    }

    const { error: departmentAssignmentError } = await adminClient
      .from('user_department_assignments')
      .insert([
        {
          user_id: signUpData.user.id,
          department,
        },
      ])

    if (departmentAssignmentError) {
      await adminClient.auth.admin.deleteUser(signUpData.user.id)
      throw departmentAssignmentError
    }

    return Response.json({
      message: 'Account created. Check your email inbox and verify the address before signing in.',
    })
  } catch (error) {
    if (createdUserId) {
      try {
        await supabaseServer().auth.admin.deleteUser(createdUserId)
      } catch {
        // If rollback fails, the original signup error is still more useful to return.
      }
    }

    return Response.json(
      { error: getErrorMessage(error, 'Failed to create the account.') },
      { status: 500 }
    )
  }
}
