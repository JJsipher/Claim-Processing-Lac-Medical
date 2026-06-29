export type AppUserRole = 'employee' | 'super_admin'

export type AuthenticatedAppUser = {
  id: string
  email: string
  name: string
  role: AppUserRole
  employee_id?: string | null
  department?: string | null
}

const truthyValues = new Set(['1', 'true', 'yes', 'on'])

const normalizeFlag = (value: string | undefined) => truthyValues.has((value || '').trim().toLowerCase())

export const isDevAuthBypassEnabled = () =>
  process.env.NODE_ENV !== 'production' && normalizeFlag(process.env.NEXT_PUBLIC_DEV_AUTH_BYPASS)

export const getDevAuthBypassEmail = () =>
  process.env.NEXT_PUBLIC_DEV_AUTH_BYPASS_EMAIL?.trim().toLowerCase() || ''

export const getDevAuthBypassHeaders = () =>
  isDevAuthBypassEnabled()
    ? {
        'x-dev-auth-bypass': 'true',
      }
    : {}

export const isDevAuthBypassRequest = (request: Request) =>
  isDevAuthBypassEnabled() && request.headers.get('x-dev-auth-bypass') === 'true'
