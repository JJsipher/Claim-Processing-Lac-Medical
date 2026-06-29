'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import {
  createDepartment,
  deleteDepartment,
  getDepartments,
} from '@/lib/db'
import type { DepartmentCatalogEntry } from '@/lib/departments'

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

export default function DepartmentsPage() {
  const { user, loading: authLoading } = useAuth()
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [savingNewDepartment, setSavingNewDepartment] = useState(false)
  const [rowActionId, setRowActionId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [newDepartmentName, setNewDepartmentName] = useState('')
  const [searchText, setSearchText] = useState('')
  const [departments, setDepartments] = useState<DepartmentCatalogEntry[]>([])

  const loadDepartmentsCatalog = async () => {
    setLoading(true)
    setError('')

    try {
      const departmentCatalog = await getDepartments({
        admin: true,
        includeInactive: true,
      })
      setDepartments(departmentCatalog)
    } catch (loadError) {
      setError(getErrorMessage(loadError, 'Failed to load the departments.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (authLoading) {
      return
    }

    if (!user) {
      router.replace('/login')
      return
    }

    if (user.role !== 'super_admin') {
      router.replace('/dashboard')
      return
    }

    let isActive = true

    const loadInitialDepartments = async () => {
      try {
        const departmentCatalog = await getDepartments({
          admin: true,
          includeInactive: true,
        })

        if (!isActive) {
          return
        }

        setDepartments(departmentCatalog)
        setError('')
      } catch (loadError) {
        if (!isActive) {
          return
        }

        setError(getErrorMessage(loadError, 'Failed to load the departments.'))
      } finally {
        if (isActive) {
          setLoading(false)
        }
      }
    }

    void loadInitialDepartments()

    return () => {
      isActive = false
    }
  }, [authLoading, router, user])

  const filteredDepartments = useMemo(
    () =>
      departments.filter((department) =>
        department.name.toLowerCase().includes(searchText.trim().toLowerCase())
      ),
    [departments, searchText]
  )

  const handleCreateDepartment = async () => {
    if (!newDepartmentName.trim()) {
      setError('Enter a department name before creating it.')
      return
    }

    setSavingNewDepartment(true)
    setError('')
    setNotice('')

    try {
      const result = await createDepartment({
        name: newDepartmentName.trim(),
      })
      setDepartments(result.departments)
      setNewDepartmentName('')
      setNotice(`${result.department.name} created.`)
    } catch (createError) {
      setError(getErrorMessage(createError, 'Failed to create the department.'))
    } finally {
      setSavingNewDepartment(false)
    }
  }

  const handleDeleteDepartment = async (department: DepartmentCatalogEntry) => {
    const confirmed = window.confirm(
      `Delete ${department.name}? This removes it from the department catalog used by sign-up and configuration.`
    )

    if (!confirmed) {
      return
    }

    setRowActionId(department.id)
    setError('')
    setNotice('')

    try {
      const result = await deleteDepartment(department.id)
      setDepartments(result.departments)
      setNotice(`${result.department.name} deleted.`)
    } catch (deleteError) {
      setError(getErrorMessage(deleteError, 'Failed to delete the department.'))
    } finally {
      setRowActionId(null)
    }
  }

  if (authLoading || (!user && loading)) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center px-4">
        <div className="surface-card animate-rise max-w-md px-8 py-10 text-center">
          <span className="eyebrow">Departments</span>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight">Loading configuration</h1>
          <p className="body-copy mt-3">
            Pulling the department catalog used across sign-up and claim flow setup.
          </p>
        </div>
      </div>
    )
  }

  if (!user || user.role !== 'super_admin') {
    return null
  }

  return (
    <div className="space-y-6">
      <section className="surface-card animate-rise p-6 sm:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <span className="eyebrow">System Admin</span>
            <h1 className="mt-4 text-3xl font-semibold tracking-tight">Departments</h1>
            <p className="body-copy mt-2">
              Add new departments or remove old ones from the sign-up form and claim flow builder
              without disturbing historical claim records.
            </p>
          </div>

          <button onClick={() => void loadDepartmentsCatalog()} className="secondary-button sm:w-auto">
            Refresh
          </button>
        </div>

        {error && (
          <div className="mt-6 rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
            {error}
          </div>
        )}

        {notice && !error && (
          <div className="mt-6 rounded-[22px] border border-[rgba(47,111,237,0.16)] bg-[rgba(73,137,255,0.08)] px-4 py-3 text-sm font-medium text-[var(--page-ink)]">
            {notice}
          </div>
        )}

        <div className="mt-8 rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-white p-5 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]">
          <label htmlFor="departmentSearch" className="form-label">
            Search departments
          </label>
          <input
            id="departmentSearch"
            type="text"
            placeholder="Search by department name"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            className="field-input"
          />
        </div>

        <div className="mt-8 rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-white p-5 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
            <div className="min-w-0 flex-1">
              <label htmlFor="newDepartmentName" className="form-label">
                New department
              </label>
              <input
                id="newDepartmentName"
                type="text"
                placeholder="Regulatory Affairs"
                value={newDepartmentName}
                onChange={(event) => setNewDepartmentName(event.target.value)}
                className="field-input"
              />
            </div>

            <button
              onClick={() => void handleCreateDepartment()}
              disabled={savingNewDepartment}
              className="primary-button min-h-11 px-5 sm:w-auto"
            >
              {savingNewDepartment ? 'Adding department...' : 'Add department'}
            </button>
          </div>
        </div>

        <div className="mt-8">
          {loading ? (
            <div className="empty-state">Loading departments...</div>
          ) : departments.length === 0 ? (
            <div className="empty-state">
              No departments exist yet. Add the first one above.
            </div>
          ) : filteredDepartments.length === 0 ? (
            <div className="empty-state">
              No departments match your search.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredDepartments.map((department) => {
                const isBusy = rowActionId === department.id

                return (
                  <article
                    key={department.id}
                    className="rounded-[22px] border border-[rgba(23,43,77,0.08)] bg-white px-5 py-5 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.12)]"
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0 flex-1">
                        <span
                          className={
                            department.isActive
                              ? 'status-badge status-approved'
                              : 'status-badge status-pending'
                          }
                        >
                          {department.isActive ? 'Active' : 'Removed'}
                        </span>
                        <h2 className="mt-3 text-lg font-semibold text-[var(--page-ink)]">
                          {department.name}
                        </h2>
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row">
                        <button
                          onClick={() => void handleDeleteDepartment(department)}
                          disabled={isBusy}
                          className="secondary-button min-h-11 px-4 text-[var(--danger-text)] sm:w-auto"
                        >
                          {isBusy ? 'Deleting...' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
