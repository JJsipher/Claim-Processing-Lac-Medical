export const fallbackDepartmentOptions = [
  'Sales',
  'Project',
  'Equipment Service',
  'Healthcare IT Service',
  'HR & Admin',
  'Finance',
  'Procurement',
  'Logistic',
  'Sales Support',
  'Admin & Management',
  'Others',
  'CVS Medical',
] as const

export type DepartmentOption = string

export type DepartmentRecord = {
  id: string
  name: string
  is_active: boolean
  sort_order: number
  created_at?: string | null
  updated_at?: string | null
}

export type DepartmentCatalogEntry = {
  id: string
  name: string
  isActive: boolean
  sortOrder: number
  createdAt?: string | null
  updatedAt?: string | null
}

export const departmentOptions = [...fallbackDepartmentOptions]

export const normalizeDepartmentName = (value: string) => value.trim().replace(/\s+/g, ' ')

export const normalizeDepartmentCatalogEntry = (
  department: DepartmentRecord
): DepartmentCatalogEntry => ({
  id: department.id,
  name: normalizeDepartmentName(department.name),
  isActive: Boolean(department.is_active),
  sortOrder: Number.isFinite(department.sort_order) ? department.sort_order : 0,
  createdAt: department.created_at || null,
  updatedAt: department.updated_at || null,
})

export const getFallbackDepartmentCatalog = () =>
  departmentOptions.map((name, index) => ({
    id: `fallback-department-${index + 1}`,
    name,
    isActive: true,
    sortOrder: index,
    createdAt: null,
    updatedAt: null,
  }))

export const getFallbackDepartmentNames = () => [...departmentOptions]

export const isValidFallbackDepartment = (value: string) =>
  departmentOptions.includes(value as (typeof fallbackDepartmentOptions)[number])
