import {
  getFallbackDepartmentCatalog,
  getFallbackDepartmentNames,
  isValidFallbackDepartment,
  normalizeDepartmentCatalogEntry,
  normalizeDepartmentName,
  type DepartmentCatalogEntry,
  type DepartmentRecord,
} from './departments'
import { supabaseServer } from './supabase'

const isMissingDepartmentsTableError = (error: unknown) => {
  if (typeof error !== 'object' || error === null) {
    return false
  }

  const code = 'code' in error ? (error as { code?: string }).code : undefined
  const message = 'message' in error ? (error as { message?: string }).message : undefined

  if (code === '42P01') {
    return true
  }

  if (code?.startsWith('PGRST') && message?.includes("public.departments")) {
    return true
  }

  return Boolean(
    message?.includes("Could not find the table 'public.departments' in the schema cache")
  )
}

export const listDepartments = async (options?: { includeInactive?: boolean }) => {
  const adminClient = supabaseServer()
  let query = adminClient
    .from('departments')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })

  if (!options?.includeInactive) {
    query = query.eq('is_active', true)
  }

  const { data, error } = await query

  if (error) {
    if (isMissingDepartmentsTableError(error)) {
      return getFallbackDepartmentCatalog()
    }

    throw error
  }

  return ((data || []) as DepartmentRecord[]).map(normalizeDepartmentCatalogEntry)
}

export const listDepartmentNames = async (options?: { includeInactive?: boolean }) => {
  const departments = await listDepartments(options)
  return departments.map((department) => department.name)
}

export const isValidDepartmentName = async (value: string) => {
  const normalizedValue = normalizeDepartmentName(value)

  if (!normalizedValue) {
    return false
  }

  try {
    const departmentNames = await listDepartmentNames()
    return departmentNames.includes(normalizedValue)
  } catch (error) {
    if (isMissingDepartmentsTableError(error)) {
      return isValidFallbackDepartment(normalizedValue)
    }

    throw error
  }
}

export const createDepartment = async (input: { name: string }) => {
  const normalizedName = normalizeDepartmentName(input.name)

  if (!normalizedName) {
    throw new Error('Department name is required.')
  }

  const existingDepartments = await listDepartments({ includeInactive: true })
  const duplicateDepartment = existingDepartments.find(
    (department) => department.name.toLowerCase() === normalizedName.toLowerCase()
  )

  if (duplicateDepartment) {
    throw new Error('A department with this name already exists.')
  }

  const adminClient = supabaseServer()
  const nextSortOrder =
    existingDepartments.length > 0
      ? Math.max(...existingDepartments.map((department) => department.sortOrder)) + 1
      : 0

  const { data, error } = await adminClient
    .from('departments')
    .insert([
      {
        name: normalizedName,
        is_active: true,
        sort_order: nextSortOrder,
      },
    ])
    .select('*')
    .single()

  if (error) {
    if (isMissingDepartmentsTableError(error)) {
      throw new Error(
        'The departments table has not been created in Supabase yet. Run the 20260628_create_departments_table.sql migration first.'
      )
    }

    throw error
  }

  return normalizeDepartmentCatalogEntry(data as DepartmentRecord)
}

export const updateDepartment = async (
  departmentId: string,
  updates: { name?: string; isActive?: boolean }
) => {
  const normalizedId = departmentId.trim()

  if (!normalizedId) {
    throw new Error('Department ID is required.')
  }

  const nextName =
    typeof updates.name === 'string' ? normalizeDepartmentName(updates.name) : undefined

  if (typeof updates.name === 'string' && !nextName) {
    throw new Error('Department name is required.')
  }

  const existingDepartments = await listDepartments({ includeInactive: true })
  const duplicateDepartment = existingDepartments.find(
    (department) =>
      department.id !== normalizedId &&
      typeof nextName === 'string' &&
      department.name.toLowerCase() === nextName.toLowerCase()
  )

  if (duplicateDepartment) {
    throw new Error('A department with this name already exists.')
  }

  const payload: {
    name?: string
    is_active?: boolean
    updated_at: string
  } = {
    updated_at: new Date().toISOString(),
  }

  if (typeof nextName === 'string') {
    payload.name = nextName
  }

  if (typeof updates.isActive === 'boolean') {
    payload.is_active = updates.isActive
  }

  const adminClient = supabaseServer()
  const { data, error } = await adminClient
    .from('departments')
    .update(payload)
    .eq('id', normalizedId)
    .select('*')
    .maybeSingle()

  if (error) {
    if (isMissingDepartmentsTableError(error)) {
      throw new Error(
        'The departments table has not been created in Supabase yet. Run the 20260628_create_departments_table.sql migration first.'
      )
    }

    throw error
  }

  if (!data) {
    throw new Error('That department could not be found.')
  }

  return normalizeDepartmentCatalogEntry(data as DepartmentRecord)
}

export const deleteDepartment = async (departmentId: string) => {
  const normalizedId = departmentId.trim()

  if (!normalizedId) {
    throw new Error('Department ID is required.')
  }

  const adminClient = supabaseServer()
  const { data, error } = await adminClient
    .from('departments')
    .delete()
    .eq('id', normalizedId)
    .select('*')
    .maybeSingle()

  if (error) {
    if (isMissingDepartmentsTableError(error)) {
      throw new Error(
        'The departments table has not been created in Supabase yet. Run the 20260628_create_departments_table.sql migration first.'
      )
    }

    throw error
  }

  if (!data) {
    throw new Error('That department could not be found.')
  }

  return normalizeDepartmentCatalogEntry(data as DepartmentRecord)
}

export const getDepartmentCatalogResponse = async (options?: { includeInactive?: boolean }) => {
  const departments = await listDepartments(options)

  return {
    departments,
    departmentNames: departments.filter((department) => department.isActive).map((department) => department.name),
    usesFallbackCatalog:
      departments.length === getFallbackDepartmentCatalog().length &&
      departments.every((department, index) => department.id === `fallback-department-${index + 1}`),
  }
}

export const getFallbackDepartmentPayload = (): DepartmentCatalogEntry[] =>
  getFallbackDepartmentCatalog()

export const getFallbackDepartmentNameList = () => getFallbackDepartmentNames()
