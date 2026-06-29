import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const envPath = resolve(process.cwd(), '.env.local')
const rawEnv = readFileSync(envPath, 'utf8')

for (const line of rawEnv.split(/\r?\n/)) {
  const trimmedLine = line.trim()
  if (!trimmedLine || trimmedLine.startsWith('#')) {
    continue
  }

  const separatorIndex = trimmedLine.indexOf('=')
  if (separatorIndex < 0) {
    continue
  }

  const key = trimmedLine.slice(0, separatorIndex).trim()
  const value = trimmedLine.slice(separatorIndex + 1).trim()

  if (!(key in process.env)) {
    process.env[key] = value
  }
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local')
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
})

const departmentOptions = [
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
]

const demoPassword = 'DemoClaims123!'

const toSlug = (value) =>
  value
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const buildDemoAccounts = () =>
  departmentOptions.flatMap((department, index) => {
    const slug = toSlug(department)
    const serial = String(index + 1).padStart(2, '0')

    return [
      {
        email: `${slug}.manager.demo@lacmedical.test`,
        password: demoPassword,
        name: `${department} Demo Manager`,
        role: 'super_admin',
        employeeId: `ADM-${serial}`,
        department,
      },
      {
        email: `${slug}.employee.demo@lacmedical.test`,
        password: demoPassword,
        name: `${department} Demo Employee`,
        role: 'employee',
        employeeId: `EMP-${serial}`,
        department,
      },
    ]
  })

const listAllUsers = async () => {
  const users = []
  let page = 1
  const perPage = 200

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage,
    })

    if (error) {
      throw error
    }

    const pageUsers = data?.users || []
    users.push(...pageUsers)

    if (pageUsers.length < perPage) {
      break
    }

    page += 1
  }

  return users
}

const ensureUser = async (account, authUsersByEmail) => {
  const existingUser = authUsersByEmail.get(account.email.toLowerCase())

  if (existingUser) {
    const { error: updateError } = await supabase.auth.admin.updateUserById(existingUser.id, {
      password: account.password,
      email_confirm: true,
      user_metadata: {
        full_name: account.name,
        employee_id: account.employeeId,
        department: account.department,
        role: account.role,
      },
    })

    if (updateError) {
      throw updateError
    }

    return existingUser.id
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email: account.email,
    password: account.password,
    email_confirm: true,
    user_metadata: {
      full_name: account.name,
      employee_id: account.employeeId,
      department: account.department,
      role: account.role,
    },
  })

  if (error || !data.user?.id) {
    throw error || new Error(`Failed to create auth user for ${account.email}`)
  }

  authUsersByEmail.set(account.email.toLowerCase(), data.user)
  return data.user.id
}

const upsertProfile = async (userId, account) => {
  const now = new Date().toISOString()
  const { error: profileError } = await supabase.from('user_profiles').upsert(
    {
      id: userId,
      email: account.email,
      name: account.name,
      role: account.role,
      employee_id: account.employeeId,
      department: account.department,
      updated_at: now,
    },
    {
      onConflict: 'id',
    }
  )

  if (profileError) {
    throw profileError
  }

  const { error: assignmentError } = await supabase.from('user_department_assignments').upsert(
    {
      user_id: userId,
      department: account.department,
    },
    {
      onConflict: 'user_id,department',
    }
  )

  if (assignmentError) {
    throw assignmentError
  }
}

const main = async () => {
  const accounts = buildDemoAccounts()
  const authUsers = await listAllUsers()
  const authUsersByEmail = new Map(
    authUsers
      .filter((user) => user.email)
      .map((user) => [user.email.toLowerCase(), user])
  )

  for (const account of accounts) {
    const userId = await ensureUser(account, authUsersByEmail)
    await upsertProfile(userId, account)
  }

  console.log(`Seeded ${accounts.length} demo accounts.`)
  console.log(`Shared password: ${demoPassword}`)

  for (const account of accounts) {
    console.log(
      `${account.department} | ${account.role.padEnd(11)} | ${account.email} | ${account.name}`
    )
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
