import { departmentOptions, isValidFallbackDepartment } from './departments'

export type DepartmentOption = (typeof departmentOptions)[number]

export const signUpRoleOptions = ['employee', 'super_admin'] as const

export type SignUpRole = (typeof signUpRoleOptions)[number]

export type SignUpInput = {
  role: SignUpRole
  fullName: string
  employeeId?: string
  department: string
  email: string
  password: string
}

export type GoogleProvisionInput = Pick<
  SignUpInput,
  'role' | 'fullName' | 'employeeId' | 'department'
>

const departmentSet = new Set<string>(departmentOptions)
const signUpRoleSet = new Set<string>(signUpRoleOptions)

export const isValidDepartment = (value: string): value is DepartmentOption =>
  departmentSet.has(value) || isValidFallbackDepartment(value)

export const isValidSignUpRole = (value: string): value is SignUpRole => signUpRoleSet.has(value)
