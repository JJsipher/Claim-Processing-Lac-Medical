import { supabaseServer } from './supabase'

export type DepartmentScopedProfile = {
  id: string
  email: string
  name: string
  role: 'employee' | 'super_admin'
  employee_id?: string | null
  department?: string | null
  departments: string[]
}

type UserProfileRow = Omit<DepartmentScopedProfile, 'departments'>

const normalizeDepartment = (value: string | null | undefined) => value?.trim() || ''

export const canUseClaimWorkspace = (profile: Pick<DepartmentScopedProfile, 'role'> | null | undefined) =>
  profile?.role === 'employee'

export const getClaimWorkspaceIdentity = (
  profile: Pick<DepartmentScopedProfile, 'id' | 'employee_id'>
) => profile.employee_id?.trim() || profile.id

export const hasDepartmentAccess = (
  accessibleDepartments: string[],
  department: string | null | undefined
) => {
  const normalizedDepartment = normalizeDepartment(department)

  if (!normalizedDepartment) {
    return false
  }

  return accessibleDepartments.includes(normalizedDepartment)
}

export const getUserDepartmentAccessById = async (userId: string) => {
  const adminClient = supabaseServer()
  const { data: profile, error: profileError } = await adminClient
    .from('user_profiles')
    .select('id, email, name, role, employee_id, department')
    .eq('id', userId)
    .maybeSingle()

  if (profileError) {
    throw profileError
  }

  if (!profile) {
    return null
  }

  const { data: assignments, error: assignmentsError } = await adminClient
    .from('user_department_assignments')
    .select('department')
    .eq('user_id', userId)

  if (assignmentsError) {
    throw assignmentsError
  }

  const departments = new Set<string>()
  const primaryDepartment = normalizeDepartment((profile as UserProfileRow).department)

  if (primaryDepartment) {
    departments.add(primaryDepartment)
  }

  for (const assignment of assignments || []) {
    const assignedDepartment = normalizeDepartment(assignment.department)
    if (assignedDepartment) {
      departments.add(assignedDepartment)
    }
  }

  return {
    ...(profile as UserProfileRow),
    departments: [...departments],
  } as DepartmentScopedProfile
}
