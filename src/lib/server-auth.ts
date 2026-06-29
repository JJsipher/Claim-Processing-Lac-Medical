import { createClient } from '@supabase/supabase-js'
import {
  getDevAuthBypassEmail,
  isDevAuthBypassEnabled,
  isDevAuthBypassRequest,
  type AuthenticatedAppUser,
} from './dev-auth'
import { supabaseServer } from './supabase'

type UserProfileRow = {
  id: string
  email: string
  name: string
  role: 'employee' | 'super_admin'
  employee_id?: string | null
  department?: string | null
}

const getAccessToken = (authorizationHeader: string | null) => {
  if (!authorizationHeader?.startsWith('Bearer ')) {
    return null
  }

  return authorizationHeader.slice('Bearer '.length).trim() || null
}

const mapProfileToUser = (profile: UserProfileRow): AuthenticatedAppUser => ({
  id: profile.id,
  email: profile.email,
  name: profile.name,
  role: profile.role,
  employee_id: profile.employee_id,
  department: profile.department,
})

const getProfileByEmail = async (email: string) => {
  const adminClient = supabaseServer()
  const { data, error } = await adminClient
    .from('user_profiles')
    .select('id, email, name, role, employee_id, department')
    .eq('email', email)
    .maybeSingle()

  if (error) {
    throw error
  }

  return data as UserProfileRow | null
}

const getProfileById = async (id: string) => {
  const adminClient = supabaseServer()
  const { data, error } = await adminClient
    .from('user_profiles')
    .select('id, email, name, role, employee_id, department')
    .eq('id', id)
    .maybeSingle()

  if (error) {
    throw error
  }

  return data as UserProfileRow | null
}

export const getConfiguredDevAuthUser = async () => {
  if (!isDevAuthBypassEnabled()) {
    throw new Error('Development auth bypass is not enabled.')
  }

  const email = getDevAuthBypassEmail()

  if (!email) {
    throw new Error('Set NEXT_PUBLIC_DEV_AUTH_BYPASS_EMAIL to an existing user profile email.')
  }

  const profile = await getProfileByEmail(email)

  if (!profile) {
    throw new Error(`No user_profiles row was found for ${email}.`)
  }

  return mapProfileToUser(profile)
}

export const resolveAuthenticatedUser = async (request: Request) => {
  if (isDevAuthBypassRequest(request)) {
    return getConfiguredDevAuthUser()
  }

  const accessToken = getAccessToken(request.headers.get('authorization'))

  if (!accessToken) {
    return null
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
    return null
  }

  const profile = await getProfileById(user.id)

  if (!profile) {
    throw new Error('Your account profile could not be found.')
  }

  return mapProfileToUser(profile)
}
