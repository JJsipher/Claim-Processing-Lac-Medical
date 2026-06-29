'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import {
  createClaimType,
  deleteClaimType,
  getClaimTypes,
  updateClaimType,
} from '@/lib/db'
import type { ClaimTypeCatalogEntry } from '@/lib/claim-types'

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

const formatThreshold = (value: number | null) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'No threshold set'
  }

  return value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export default function ClaimTypesPage() {
  const { user, loading: authLoading } = useAuth()
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [savingNewType, setSavingNewType] = useState(false)
  const [rowActionId, setRowActionId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [newClaimTypeName, setNewClaimTypeName] = useState('')
  const [newClaimTypeThreshold, setNewClaimTypeThreshold] = useState('')
  const [editingClaimTypeId, setEditingClaimTypeId] = useState<string | null>(null)
  const [editingClaimTypeName, setEditingClaimTypeName] = useState('')
  const [editingClaimTypeThreshold, setEditingClaimTypeThreshold] = useState('')
  const [claimTypes, setClaimTypes] = useState<ClaimTypeCatalogEntry[]>([])

  const loadClaimTypesCatalog = async () => {
    setLoading(true)
    setError('')

    try {
      const claimTypeCatalog = await getClaimTypes({
        admin: true,
        includeInactive: true,
      })
      setClaimTypes(claimTypeCatalog)
    } catch (loadError) {
      setError(getErrorMessage(loadError, 'Failed to load the claim types.'))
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

    const loadInitialClaimTypes = async () => {
      try {
        const claimTypeCatalog = await getClaimTypes({
          admin: true,
          includeInactive: true,
        })

        if (!isActive) {
          return
        }

        setClaimTypes(claimTypeCatalog)
        setError('')
      } catch (loadError) {
        if (!isActive) {
          return
        }

        setError(getErrorMessage(loadError, 'Failed to load the claim types.'))
      } finally {
        if (isActive) {
          setLoading(false)
        }
      }
    }

    void loadInitialClaimTypes()

    return () => {
      isActive = false
    }
  }, [authLoading, router, user])

  const visibleClaimTypes = useMemo(
    () => claimTypes,
    [claimTypes]
  )

  const startEditingClaimType = (claimType: ClaimTypeCatalogEntry) => {
    setEditingClaimTypeId(claimType.id)
    setEditingClaimTypeName(claimType.name)
    setEditingClaimTypeThreshold(
      claimType.priceThreshold === null ? '' : String(claimType.priceThreshold)
    )
    setError('')
    setNotice('')
  }

  const handleCreateClaimType = async () => {
    if (!newClaimTypeName.trim()) {
      setError('Enter a claim type name before creating it.')
      return
    }

    const parsedThreshold = newClaimTypeThreshold.trim()
      ? Number.parseFloat(newClaimTypeThreshold)
      : null

    if (
      newClaimTypeThreshold.trim() &&
      (parsedThreshold === null || !Number.isFinite(parsedThreshold) || parsedThreshold < 0)
    ) {
      setError('Price threshold must be a valid number that is 0 or higher.')
      return
    }

    setSavingNewType(true)
    setError('')
    setNotice('')

    try {
      const result = await createClaimType({
        name: newClaimTypeName.trim(),
        priceThreshold: parsedThreshold,
      })
      setClaimTypes(result.claimTypes)
      setNewClaimTypeName('')
      setNewClaimTypeThreshold('')
      setNotice(`${result.claimType.name} created.`)
    } catch (createError) {
      setError(getErrorMessage(createError, 'Failed to create the claim type.'))
    } finally {
      setSavingNewType(false)
    }
  }

  const handleSaveRename = async (claimTypeId: string) => {
    if (!editingClaimTypeName.trim()) {
      setError('Claim type name cannot be empty.')
      return
    }

    const parsedThreshold = editingClaimTypeThreshold.trim()
      ? Number.parseFloat(editingClaimTypeThreshold)
      : null

    if (
      editingClaimTypeThreshold.trim() &&
      (parsedThreshold === null || !Number.isFinite(parsedThreshold) || parsedThreshold < 0)
    ) {
      setError('Price threshold must be a valid number that is 0 or higher.')
      return
    }

    setRowActionId(claimTypeId)
    setError('')
    setNotice('')

    try {
      const result = await updateClaimType(claimTypeId, {
        name: editingClaimTypeName.trim(),
        priceThreshold: parsedThreshold,
      })
      setClaimTypes(result.claimTypes)
      setEditingClaimTypeId(null)
      setEditingClaimTypeName('')
      setEditingClaimTypeThreshold('')
      setNotice(`${result.claimType.name} updated.`)
    } catch (updateError) {
      setError(getErrorMessage(updateError, 'Failed to rename the claim type.'))
    } finally {
      setRowActionId(null)
    }
  }

  const handleToggleClaimType = async (claimType: ClaimTypeCatalogEntry) => {
    setRowActionId(claimType.id)
    setError('')
    setNotice('')

    try {
      const result = await updateClaimType(claimType.id, {
        isActive: !claimType.isActive,
      })
      setClaimTypes(result.claimTypes)
      setNotice(
        `${result.claimType.name} ${result.claimType.isActive ? 'is active again.' : 'was hidden from employees.'}`
      )
    } catch (toggleError) {
      setError(getErrorMessage(toggleError, 'Failed to update the claim type.'))
    } finally {
      setRowActionId(null)
    }
  }

  const handleDeleteClaimType = async (claimType: ClaimTypeCatalogEntry) => {
    const confirmed = window.confirm(
      `Delete ${claimType.name}? This removes it from the claim type catalog used in the employee form.`
    )

    if (!confirmed) {
      return
    }

    setRowActionId(claimType.id)
    setError('')
    setNotice('')

    try {
      const result = await deleteClaimType(claimType.id)
      setClaimTypes(result.claimTypes)
      setNotice(`${result.claimType.name} deleted.`)
      if (editingClaimTypeId === claimType.id) {
        setEditingClaimTypeId(null)
        setEditingClaimTypeName('')
        setEditingClaimTypeThreshold('')
      }
    } catch (deleteError) {
      setError(getErrorMessage(deleteError, 'Failed to delete the claim type.'))
    } finally {
      setRowActionId(null)
    }
  }

  if (authLoading || (!user && loading)) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center px-4">
        <div className="surface-card animate-rise max-w-md px-8 py-10 text-center">
          <span className="eyebrow">Claim Types</span>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight">Loading configuration</h1>
          <p className="mt-3 text-base leading-7 text-[var(--page-ink)]">
            Pulling the claim type catalog and management tools.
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
            <h1 className="mt-4 text-3xl font-semibold tracking-tight">Claim types</h1>
            <p className="mt-2 text-base leading-7 text-[var(--page-ink)]">
              Add new claim types, rename existing ones, set a price threshold for each one, or
              hide old ones from the employee claim form without touching historical claim records.
            </p>
          </div>

          <button onClick={() => void loadClaimTypesCatalog()} className="secondary-button sm:w-auto">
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
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
            <div className="min-w-0 flex-1">
              <label htmlFor="newClaimTypeName" className="form-label">
                New claim type
              </label>
              <input
                id="newClaimTypeName"
                type="text"
                placeholder="Field service allowance"
                value={newClaimTypeName}
                onChange={(event) => setNewClaimTypeName(event.target.value)}
                className="field-input"
              />
            </div>

            <div className="min-w-0 lg:w-56">
              <label htmlFor="newClaimTypeThreshold" className="form-label">
                Price threshold
              </label>
              <input
                id="newClaimTypeThreshold"
                type="number"
                min="0"
                step="0.01"
                placeholder="5000.00"
                value={newClaimTypeThreshold}
                onChange={(event) => setNewClaimTypeThreshold(event.target.value)}
                className="field-input"
              />
            </div>

            <button
              onClick={() => void handleCreateClaimType()}
              disabled={savingNewType}
              className="primary-button min-h-11 px-5 sm:w-auto"
            >
              {savingNewType ? 'Adding type...' : 'Add claim type'}
            </button>
          </div>
        </div>

        <div className="mt-8">
          {loading ? (
            <div className="empty-state">Loading claim types...</div>
          ) : visibleClaimTypes.length === 0 ? (
            <div className="empty-state">
              No claim types exist yet. Add the first one above.
            </div>
          ) : (
            <div className="space-y-3">
              {visibleClaimTypes.map((claimType) => {
                const isEditing = editingClaimTypeId === claimType.id
                const isBusy = rowActionId === claimType.id

                return (
                  <article
                    key={claimType.id}
                    className="rounded-[22px] border border-[rgba(23,43,77,0.08)] bg-white px-5 py-5 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.12)]"
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={
                              claimType.isActive
                                ? 'status-badge status-approved'
                                : 'status-badge status-pending'
                            }
                          >
                            {claimType.isActive ? 'Active' : 'Hidden'}
                          </span>
                        </div>

                        {isEditing ? (
                          <div className="mt-3 max-w-xl">
                            <label className="form-label" htmlFor={`claim-type-${claimType.id}`}>
                              Rename claim type
                            </label>
                            <input
                              id={`claim-type-${claimType.id}`}
                              type="text"
                              value={editingClaimTypeName}
                              onChange={(event) => setEditingClaimTypeName(event.target.value)}
                              className="field-input"
                            />

                            <label
                              className="form-label mt-4 block"
                              htmlFor={`claim-type-threshold-${claimType.id}`}
                            >
                              Price threshold
                            </label>
                            <input
                              id={`claim-type-threshold-${claimType.id}`}
                              type="number"
                              min="0"
                              step="0.01"
                              placeholder="Leave blank for no threshold"
                              value={editingClaimTypeThreshold}
                              onChange={(event) => setEditingClaimTypeThreshold(event.target.value)}
                              className="field-input"
                            />
                          </div>
                        ) : (
                          <>
                            <h2 className="mt-3 text-lg font-semibold text-[var(--page-ink)]">
                              {claimType.name}
                            </h2>
                            <p className="mt-2 text-sm text-[var(--page-ink)]">
                              Price threshold: {formatThreshold(claimType.priceThreshold)}
                            </p>
                          </>
                        )}
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row">
                        {isEditing ? (
                          <>
                            <button
                              onClick={() => void handleSaveRename(claimType.id)}
                              disabled={isBusy}
                              className="primary-button min-h-11 px-4 sm:w-auto"
                            >
                              {isBusy ? 'Saving...' : 'Save'}
                            </button>
                            <button
                              onClick={() => {
                                setEditingClaimTypeId(null)
                                setEditingClaimTypeName('')
                                setEditingClaimTypeThreshold('')
                              }}
                              disabled={isBusy}
                              className="secondary-button min-h-11 px-4 sm:w-auto"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => startEditingClaimType(claimType)}
                              className="secondary-button min-h-11 px-4 sm:w-auto"
                            >
                              Rename
                            </button>
                            {claimType.isActive && (
                              <button
                                onClick={() => startEditingClaimType(claimType)}
                                className="secondary-button min-h-11 px-4 sm:w-auto"
                              >
                                Threshold amount
                              </button>
                            )}
                            <button
                              onClick={() => void handleToggleClaimType(claimType)}
                              disabled={isBusy}
                              className="secondary-button min-h-11 px-4 sm:w-auto"
                            >
                              {isBusy
                                ? 'Saving...'
                                : claimType.isActive
                                  ? 'Hide'
                                  : 'Activate'}
                            </button>
                            <button
                              onClick={() => void handleDeleteClaimType(claimType)}
                              disabled={isBusy}
                              className="secondary-button min-h-11 px-4 text-[var(--danger-text)] sm:w-auto"
                            >
                              {isBusy ? 'Deleting...' : 'Delete'}
                            </button>
                          </>
                        )}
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
