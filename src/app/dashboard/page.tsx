'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import {
  createReportWorkspace,
  getReportClientErrorMessage,
} from '@/lib/reports'

const formatDashboardDate = () =>
  new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })

export default function DashboardPage() {
  const { user } = useAuth()
  const router = useRouter()
  const [showCreateReportModal, setShowCreateReportModal] = useState(false)
  const [reportName, setReportName] = useState('')
  const [reportPurpose, setReportPurpose] = useState('')
  const [creatingReport, setCreatingReport] = useState(false)
  const [createReportError, setCreateReportError] = useState('')
  const todayLabel = formatDashboardDate()

  const displayName = useMemo(() => {
    const trimmedName = user?.name?.trim()

    if (trimmedName) {
      return trimmedName.split(/\s+/)[0] || trimmedName
    }

    const emailName = user?.email?.split('@')[0]?.trim()
    return emailName || 'there'
  }, [user?.email, user?.name])

  const resetCreateReportModal = () => {
    setReportName('')
    setReportPurpose('')
    setCreateReportError('')
    setCreatingReport(false)
    setShowCreateReportModal(false)
  }

  const handleCreateReport = async () => {
    if (!reportName.trim() || !reportPurpose.trim()) {
      setCreateReportError('Give the report a name and explain its purpose before saving.')
      return
    }

    setCreatingReport(true)
    setCreateReportError('')

    try {
      const report = await createReportWorkspace({
        reportName: reportName.trim(),
        reportPurpose: reportPurpose.trim(),
      })

      resetCreateReportModal()
      router.push(`/dashboard/reports/${encodeURIComponent(report.claim_id)}`)
    } catch (error: unknown) {
      setCreateReportError(
        getReportClientErrorMessage(error, 'Failed to create the report workspace.')
      )
      setCreatingReport(false)
    }
  }

  const handleOpenReport = () => {
    setCreateReportError('')
    router.push('/dashboard/employee')
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <div className="grid gap-5">
        <section className="workspace-home-hero animate-rise relative overflow-hidden rounded-[32px] border border-[rgba(47,111,237,0.12)]">
          <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
            <div className="max-w-3xl">
              <span className="eyebrow text-white/78">Home</span>
              <h1 className="mt-5 text-3xl font-semibold tracking-[-0.05em] text-white sm:text-[3rem]">
                Welcome, {displayName}
              </h1>
              <p className="mt-4 max-w-2xl text-sm leading-7 text-white/74 sm:text-base">
                Start a fresh report or reopen an existing one to keep receipts, OCR, and claim
                review in one place.
              </p>
            </div>

            <div className="w-fit rounded-full border border-white/18 bg-white/10 px-4 py-2.5 backdrop-blur">
              <p suppressHydrationWarning className="text-sm font-medium text-white/86">
                {todayLabel}
              </p>
            </div>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              setShowCreateReportModal(true)
              setCreateReportError('')
            }}
            className="workspace-action-card animate-rise animate-delay-1 text-left"
          >
            <span className="workspace-action-icon">CR</span>
            <span className="block">
              <span className="block text-lg font-semibold text-[var(--page-ink)]">
                Create report
              </span>
              <span className="mt-2 block text-sm leading-6 text-[var(--page-ink-soft)]">
                Name a new report, set its purpose, and open the workspace for receipt uploads.
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={handleOpenReport}
            className="workspace-action-card animate-rise animate-delay-2 text-left"
          >
            <span className="workspace-action-icon">OR</span>
            <span className="block">
              <span className="block text-lg font-semibold text-[var(--page-ink)]">
                Open report
              </span>
              <span className="mt-2 block text-sm leading-6 text-[var(--page-ink-soft)]">
                Jump back into your report list and continue adding expenses or checking progress.
              </span>
            </span>
          </button>
        </section>
      </div>

      {showCreateReportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(10,18,30,0.62)] px-4 py-6">
          <div className="surface-card w-full max-w-2xl p-6 sm:p-8">
            <div>
              <span className="eyebrow">Create Report</span>
              <h2 className="mt-4 text-3xl font-semibold tracking-[-0.04em] text-[var(--page-ink)]">
                Name the new report
              </h2>
            </div>

            {createReportError && (
              <div className="mt-6 rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
                {createReportError}
              </div>
            )}

            <div className="mt-8 grid gap-5">
              <div>
                <label htmlFor="reportName" className="form-label">
                  Report name
                </label>
                <input
                  id="reportName"
                  type="text"
                  placeholder="June clinic travel report"
                  value={reportName}
                  onChange={(event) => setReportName(event.target.value)}
                  className="field-input"
                />
              </div>

              <div>
                <label htmlFor="reportPurpose" className="form-label">
                  Business purpose
                </label>
                <textarea
                  id="reportPurpose"
                  placeholder="Explain why this report is being created and what the receipts cover."
                  value={reportPurpose}
                  onChange={(event) => setReportPurpose(event.target.value)}
                  className="field-textarea h-32"
                />
              </div>
            </div>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-start">
              <button
                type="button"
                onClick={() => void handleCreateReport()}
                disabled={creatingReport}
                className="primary-button min-h-11 px-5 sm:w-auto"
              >
                {creatingReport ? 'Saving report...' : 'Save report'}
              </button>
              <button
                type="button"
                onClick={resetCreateReportModal}
                disabled={creatingReport}
                className="ghost-button min-h-11 px-5 sm:w-auto"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
