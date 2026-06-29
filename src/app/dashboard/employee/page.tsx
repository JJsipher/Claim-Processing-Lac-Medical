'use client'

import Image from 'next/image'
import { useRouter, useSearchParams } from 'next/navigation'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { ClaimDraftReceiptPreview } from '@/components/ClaimDraftReceiptPreview'
import { ClaimReceiptPreview } from '@/components/ClaimReceiptPreview'
import { getClaimStageDescription } from '@/lib/claim-approval'
import {
  buildClaimTypeThresholdMap,
  getClaimTypeThresholdViolation,
  getClaimTypeThresholdViolationMessage,
} from '@/lib/claim-type-thresholds'
import {
  buildClaimStatusMessage,
  type ClaimStatus,
} from '@/lib/claims'
import { claimTypeOptions, type ClaimTypeCatalogEntry } from '@/lib/claim-types'
import {
  getClaimTypes,
  uploadClaimImage,
  extractReceiptInsightsFromImage,
  submitClaimBatch,
  getEmployeeClaims,
  getEmployeeClaimDrafts,
  getClaimDraftReceiptImageUrl,
  getUserNotifications,
  subscribeToNotifications,
  subscribeToEmployeeClaimUpdates,
  saveClaimDraft,
  deleteClaimDraft,
  deleteSubmittedClaims,
  type ClaimDraftRecord,
} from '@/lib/db'
import {
  deleteReportWorkspace,
  getReportClientErrorMessage,
  getReportWorkspaces,
  type ReportWorkspaceRecord,
} from '@/lib/reports'
import { supabase } from '@/lib/supabase'

interface Claim {
  id: string
  claim_id: string
  claim_item_number: number | null
  image_url?: string | null
  claim_title: string | null
  claim_type: string | null
  date_submitted: string
  amount: number
  status: ClaimStatus
  rejection_reason: string | null
  notified: boolean
  current_approval_step?: number | null
  current_approver_email?: string | null
  current_approver_department?: string | null
  updated_at?: string | null
}

interface Notification {
  id: string
  claim_id: string
  message: string
  is_read: boolean
  created_at?: string
}

type WizardStep = 'upload' | 'extract' | 'form' | 'done'
type ClaimFormData = {
  fullName: string
  phoneNumber: string
  claimTitle: string
  claimType: string
  claimDate: string
  amount: string
}

type SavedClaimDraft = ClaimDraftRecord
type ExpenseSearchField = 'title' | 'id'
type ReportSearchField = 'title' | 'id'

type ClaimReviewNotificationSource = {
  id: string
  claim_id: string
  claim_item_number: number | null
  claim_title: string | null
  claim_type: string | null
  amount: number
  status: ClaimStatus
  rejection_reason: string | null
  current_approval_step?: number | null
  current_approver_email?: string | null
  current_approver_department?: string | null
  updated_at?: string | null
  date_submitted?: string | null
}

const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
})

const workflowSteps: Array<{ key: Exclude<WizardStep, 'done'>; label: string }> = [
  { key: 'upload', label: 'Upload receipt' },
  { key: 'extract', label: 'Review OCR' },
  { key: 'form', label: 'Complete claim' },
]

const isSavedDraftReadyForSubmission = (
  draft: SavedClaimDraft,
  availableClaimTypes: string[] = claimTypeOptions
) =>
  Boolean(
    draft.phone.trim() &&
      draft.claim_title.trim() &&
      draft.claim_type.trim() &&
      availableClaimTypes.some((claimType) => claimType === draft.claim_type) &&
      draft.claim_date_text.trim() &&
      Number(draft.amount) > 0 &&
      draft.image_url.trim()
  )

const createEmptyClaimForm = (): ClaimFormData => ({
  fullName: '',
  phoneNumber: '',
  claimTitle: '',
  claimType: '',
  claimDate: '',
  amount: '',
})

const getExpenseDisplayId = (draftId: string) => {
  const normalizedId = draftId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
  return `EXP-${normalizedId.slice(0, 8)}`
}

const matchesExpenseSearch = (
  draft: SavedClaimDraft,
  field: ExpenseSearchField,
  rawQuery: string
) => {
  const query = rawQuery.trim().toLowerCase()

  if (!query) {
    return true
  }

  if (field === 'id') {
    return (
      getExpenseDisplayId(draft.id).toLowerCase().includes(query) ||
      draft.id.trim().toLowerCase().includes(query)
    )
  }

  return draft.claim_title.trim().toLowerCase().includes(query)
}

const matchesReportSearch = (
  report: ReportWorkspaceRecord,
  field: ReportSearchField,
  rawQuery: string
) => {
  const query = rawQuery.trim().toLowerCase()

  if (!query) {
    return true
  }

  if (field === 'id') {
    return report.claim_id.trim().toLowerCase().includes(query)
  }

  return (report.report_name || '').trim().toLowerCase().includes(query)
}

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

const getStatusClassName = (status: ClaimStatus | string) => {
  if (status === 'Approved') return 'status-badge status-approved'
  if (status === 'Rejected') return 'status-badge status-rejected'
  return 'status-badge status-pending'
}

const getClaimReviewStateBadge = (claim: {
  status: ClaimStatus
  current_approval_step?: number | null
}) => {
  if (claim.status === 'Rejected') {
    return {
      className: 'status-badge status-rejected',
      label: 'Final rejection',
    }
  }

  if (claim.status === 'Approved') {
    return {
      className: 'status-badge status-approved',
      label: 'Final approval',
    }
  }

  if (typeof claim.current_approval_step === 'number' && claim.current_approval_step > 1) {
    return {
      className: 'status-badge status-pending',
      label: `Step ${claim.current_approval_step}`,
    }
  }

  return {
    className: 'status-badge status-pending',
    label: 'In review',
  }
}

const formatDate = (value?: string | null) => {
  if (!value) return 'No date recorded'
  return new Date(value).toLocaleDateString()
}

const formatDateTime = (value?: string | null) => {
  if (!value) return 'Just now'
  return new Date(value).toLocaleString()
}

const extractLabeledValue = (text: string, labels: string[]) => {
  const pattern = new RegExp(`(?:${labels.join('|')})\\s*[:\\-]?\\s*([^\\n\\r]+)`, 'i')
  return text.match(pattern)?.[1]?.trim() || ''
}

const extractPhoneNumber = (text: string) => {
  const labeledPhone = extractLabeledValue(text, ['phone', 'tel', 'telephone', 'mobile', 'contact'])
  const labeledMatch = labeledPhone.match(/(\+?\d[\d\s().-]{7,}\d)/)

  if (labeledMatch?.[1]) {
    return labeledMatch[1].trim()
  }

  const genericMatch = text.match(/(\+?\d[\d\s().-]{7,}\d)/)
  return genericMatch?.[1]?.trim() || ''
}

const extractFullName = (text: string, fallbackName: string) => {
  const labeledName = extractLabeledValue(text, ['name', 'employee', 'claimant', 'customer'])

  if (labeledName && /^[A-Za-z][A-Za-z\s.'-]{2,}$/.test(labeledName)) {
    return labeledName.replace(/\s+/g, ' ').trim()
  }

  return fallbackName
}

const extractIssueDateText = (text: string) =>
  extractLabeledValue(text, [
    'issue\\s*date',
    'receipt\\s*date',
    'invoice\\s*date',
    'date\\s*issued',
  ]).replace(/\s+/g, ' ').trim()

const normalizeOcrAmountToken = (value: string) => {
  const cleaned = value
    .trim()
    .toUpperCase()
    .replace(/^(?:RM|USD|\$)\s*/i, '')
    .replace(/\s+/g, '')
    .replace(/[^0-9OISBL|.,-]/g, '')

  if (!cleaned) {
    return ''
  }

  return cleaned
    .replace(/O/g, '0')
    .replace(/[I|L]/g, '1')
    .replace(/S/g, '5')
    .replace(/B/g, '8')
}

const parseCurrencyValue = (value: string) => {
  let normalized = normalizeOcrAmountToken(value)

  if (!normalized) {
    return null
  }

  const hasComma = normalized.includes(',')
  const hasDot = normalized.includes('.')

  if (hasComma && hasDot) {
    normalized =
      normalized.lastIndexOf(',') > normalized.lastIndexOf('.')
        ? normalized.replace(/\./g, '').replace(',', '.')
        : normalized.replace(/,/g, '')
  } else if (hasDot) {
    normalized = /\.\d{3}(?:\.\d{3})+$/.test(normalized) || /^\d+\.\d{3}$/.test(normalized)
      ? normalized.replace(/\./g, '')
      : normalized
  } else if (hasComma) {
    normalized = /,\d{2}$/.test(normalized)
      ? normalized.replace(',', '.')
      : normalized.replace(/,/g, '')
  }

  const parsed = Number.parseFloat(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

type AmountCandidate = {
  value: number
  lineIndex: number
  tokenIndex: number
  priority: number
  hasDecimal: boolean
  contextText: string
}

const amountTokenPattern = /(?:rm|usd|\$|£)?\s*[0-9OISBL|][0-9OISBL|.,\s]*[0-9OISBL|]/gi

const getAmountLinePriority = (line: string) => {
  const normalizedLine = line.toLowerCase()
  let priority = 0

  if (/total\s*amount/.test(normalizedLine)) priority += 320
  if (/amount\s*claimed/.test(normalizedLine)) priority += 290
  if (/grand\s*total/.test(normalizedLine)) priority += 180
  if (/(claim(?:ed)?\s*amount|amount\s*to\s*claim|claim\s*total)/.test(normalizedLine)) priority += 170
  if (/(net\s*total|total\s*due|amount\s*due|balance\s*due)/.test(normalizedLine)) priority += 165
  if (/\btotal\b/.test(normalizedLine)) priority += 120
  if (/\bamount\b/.test(normalizedLine)) priority += 55

  if (/\bcourt\s*fee\b/.test(normalizedLine)) priority -= 200
  if (/legal\s*representative/.test(normalizedLine)) priority -= 220
  if (/\b(subtotal|sub-total)\b/.test(normalizedLine)) priority -= 130
  if (/\b(tax|vat|gst|sst|service\s*charge|service\s*tax)\b/.test(normalizedLine)) priority -= 125
  if (/\b(discount|rounding|round\s*off|change|cash|paid|tender)\b/.test(normalizedLine)) priority -= 115
  if (/\b(qty|quantity|unit|price|item|sku|phone|tel|telephone|mobile|contact)\b/.test(normalizedLine)) priority -= 90

  return priority
}

const hasStrongTotalKeyword = (line: string) =>
  /(total\s*amount|grand\s*total|amount\s*claimed|claim(?:ed)?\s*amount|claim\s*total|total\s*due|amount\s*due|balance\s*due|net\s*total|\btotal\b)/i.test(
    line
  )

const getWindowText = (lines: string[], startIndex: number) =>
  lines
    .slice(startIndex, startIndex + 3)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ')

const parseClaimFormCurrencyVariants = (value: string) => {
  const cleaned = value
    .trim()
    .toUpperCase()
    .replace(/^(?:RM|USD|\$|£)\s*/i, '')
    .replace(/\s+/g, '')
    .replace(/[^0-9OISBL|.,-]/g, '')

  if (!cleaned) {
    return []
  }

  const normalized = cleaned
    .replace(/O/g, '0')
    .replace(/[I|L]/g, '1')
    .replace(/S/g, '5')
    .replace(/B/g, '5')

  const parsed = parseCurrencyValue(normalized)
  if (parsed === null) {
    return []
  }

  const values = new Set<number>([parsed])

  if (/^\d{3,4}$/.test(normalized) && normalized.endsWith('00') && parsed < 1000) {
    values.add(parsed * 10)
  }

  return [...values].sort((left, right) => right - left)
}

const extractClaimFormTableAmount = (text: string) => {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  if (
    !lines.some((line) => /amount\s*claimed/i.test(line)) ||
    !lines.some((line) => /total\s*amount/i.test(line))
  ) {
    return ''
  }

  const getRowValues = (label: RegExp) => {
    const values = new Set<number>()

    lines.forEach((line, index) => {
      if (!label.test(line)) {
        return
      }

      const windowText = getWindowText(lines, index)
      const matches = [...windowText.matchAll(amountTokenPattern)]

      for (const match of matches) {
        for (const candidate of parseClaimFormCurrencyVariants(match[0])) {
          values.add(candidate)
        }
      }
    })

    return [...values].sort((left, right) => right - left)
  }

  const claimedValues = getRowValues(/amount\s*claimed/i)
  const totalValues = getRowValues(/total\s*amount/i)
  const courtFeeValues = getRowValues(/court\s*fee/i)
  const legalCostValues = getRowValues(/legal\s*representative/i)

  const feesAreZero =
    [courtFeeValues, legalCostValues].every((values) => values.length === 0 || values.includes(0))

  const highClaimedValues = claimedValues.filter((value) => value >= 1000)
  const highTotalValues = totalValues.filter((value) => value >= 1000)

  if (feesAreZero && highClaimedValues.length > 0) {
    const claimedValue = Math.max(...highClaimedValues)
    const totalValue = highTotalValues.length > 0 ? Math.max(...highTotalValues) : 0

    if (totalValue === 0 || totalValue < claimedValue) {
      return claimedValue.toFixed(2)
    }
  }

  if (highTotalValues.length > 0) {
    return Math.max(...highTotalValues).toFixed(2)
  }

  if (highClaimedValues.length > 0) {
    return Math.max(...highClaimedValues).toFixed(2)
  }

  const fallbackStrongValues = [...totalValues, ...claimedValues]
  return fallbackStrongValues.length > 0 ? Math.max(...fallbackStrongValues).toFixed(2) : ''
}

const extractLineAmountCandidates = (line: string, lineIndex: number, priority: number): AmountCandidate[] => {
  const matches = [...line.matchAll(amountTokenPattern)]

  return matches
    .map((match) => {
      const token = match[0]
      const normalized = normalizeOcrAmountToken(token)
      const value = parseCurrencyValue(token)

      if (!normalized || value === null || value <= 0) {
        return null
      }

      const digitCount = normalized.replace(/[^0-9]/g, '').length
      const hasDecimal = /[.,]\d{2}$/.test(normalized)

      if (digitCount < 3 || (!hasDecimal && value >= 1000000)) {
        return null
      }

      return {
        value,
        lineIndex,
        tokenIndex: match.index ?? 0,
        priority,
        hasDecimal,
        contextText: line,
      }
    })
    .filter((candidate): candidate is AmountCandidate => Boolean(candidate))
}

const extractAmount = (text: string) => {
  const claimFormAmount = extractClaimFormTableAmount(text)
  if (claimFormAmount) {
    return claimFormAmount
  }

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const keywordCandidates: AmountCandidate[] = []
  const fallbackCandidates: AmountCandidate[] = []

  for (const [lineIndex, line] of lines.entries()) {
    const priority = getAmountLinePriority(line)
    const directCandidates = extractLineAmountCandidates(line, lineIndex, priority)
    const windowText = getWindowText(lines, lineIndex)
    const windowPriority = getAmountLinePriority(windowText)
    const windowCandidates = extractLineAmountCandidates(windowText, lineIndex, windowPriority + 48)

    if (priority > 0 && directCandidates.length > 0) {
      keywordCandidates.push(...directCandidates)
    }

    if (windowPriority > 0 && windowCandidates.length > 0) {
      keywordCandidates.push(windowCandidates[windowCandidates.length - 1])
    }

    fallbackCandidates.push(...directCandidates)
  }

  const selectBestCandidate = (candidates: AmountCandidate[]) =>
    [...candidates].sort((left, right) => {
      const leftScore =
        left.priority + (left.hasDecimal ? 14 : 0) + left.lineIndex * 0.8 + left.tokenIndex * 0.01
      const rightScore =
        right.priority + (right.hasDecimal ? 14 : 0) + right.lineIndex * 0.8 + right.tokenIndex * 0.01

      if (rightScore !== leftScore) return rightScore - leftScore
      if (right.lineIndex !== left.lineIndex) return right.lineIndex - left.lineIndex
      if (right.tokenIndex !== left.tokenIndex) return right.tokenIndex - left.tokenIndex
      return right.value - left.value
    })[0]

  const prioritizedKeywordCandidates = keywordCandidates.some((candidate) =>
    hasStrongTotalKeyword(candidate.contextText)
  )
    ? keywordCandidates.filter((candidate) => hasStrongTotalKeyword(candidate.contextText))
    : keywordCandidates

  const bestKeywordCandidate = selectBestCandidate(prioritizedKeywordCandidates)
  if (bestKeywordCandidate) {
    return bestKeywordCandidate.value.toFixed(2)
  }

  const bestFallbackCandidate = selectBestCandidate(fallbackCandidates)
  if (!bestFallbackCandidate) {
    return ''
  }

  return bestFallbackCandidate.value.toFixed(2)
}

const isFallbackNotification = (notification: Notification) =>
  notification.id.startsWith('claim-status:')

const extractNotificationClaimItemNumber = (message: string) => {
  const match = /\bitem\s+(\d+)\b/i.exec(message)
  return match?.[1] || ''
}

const getNotificationScopeKey = (notification: Pick<Notification, 'claim_id' | 'message'>) => {
  const claimId = notification.claim_id?.trim() || 'unknown-claim'
  const claimItemNumber = extractNotificationClaimItemNumber(notification.message)
  return `${claimId}:${claimItemNumber || 'all'}`
}

const createFallbackNotificationFromClaim = (
  claim: ClaimReviewNotificationSource
): Notification | null => {
  if (claim.status === 'Pending Approval' && (claim.current_approval_step || 1) <= 1) {
    return null
  }

  const createdAt = claim.updated_at || claim.date_submitted || new Date().toISOString()

  return {
    id: `claim-status:${claim.id}:${claim.status}:${createdAt}`,
    claim_id: claim.claim_id,
    message: buildClaimStatusMessage({
      claimId: claim.claim_id,
      claimItemNumber: claim.claim_item_number,
      claimTitle: claim.claim_title,
      claimType: claim.claim_type,
      amount: claim.amount,
      status: claim.status,
      rejectionReason: claim.rejection_reason,
      currentApprovalStep: claim.current_approval_step,
      currentApproverDepartment: claim.current_approver_department,
      currentApproverEmail: claim.current_approver_email,
    }),
    is_read: false,
    created_at: createdAt,
  }
}

const sortNotifications = (notifications: Notification[]) =>
  [...notifications].sort(
    (left, right) =>
      new Date(right.created_at || 0).getTime() - new Date(left.created_at || 0).getTime()
  )

const collapseNotificationsToLatest = (notifications: Notification[]) => {
  const latestByScope = new Map<string, Notification>()

  for (const notification of sortNotifications(notifications)) {
    const scopeKey = getNotificationScopeKey(notification)

    if (!latestByScope.has(scopeKey)) {
      latestByScope.set(scopeKey, notification)
    }
  }

  return [...latestByScope.values()]
}

const mergeNotificationsWithClaims = (claims: Claim[], notifications: Notification[]) => {
  const persistedNotifications = notifications.filter((notification) => !isFallbackNotification(notification))
  const fallbackReadState = new Map(
    notifications
      .filter(isFallbackNotification)
      .map((notification) => [notification.id, notification.is_read])
  )

  const derivedNotifications = claims
    .map((claim) => createFallbackNotificationFromClaim(claim))
    .filter((notification): notification is Notification => Boolean(notification))
    .filter(
      (notification) =>
        !persistedNotifications.some(
          (persistedNotification) =>
            persistedNotification.message.trim() === notification.message.trim()
        )
    )
    .map((notification) => ({
      ...notification,
      is_read: fallbackReadState.get(notification.id) ?? notification.is_read,
    }))

  return collapseNotificationsToLatest([...persistedNotifications, ...derivedNotifications])
}

type EmployeeDashboardProps = {
  initialReportId?: string
  viewMode?: 'reports' | 'expenses'
}

export default function EmployeeDashboard({
  initialReportId = '',
  viewMode = 'reports',
}: EmployeeDashboardProps = {}) {
  const { user } = useAuth()
  const router = useRouter()
  const searchParams = useSearchParams()
  const requestedReportId = initialReportId.trim() || searchParams.get('report')?.trim() || ''
  const isDedicatedReportPage = initialReportId.trim().length > 0
  const isExpensesMode = viewMode === 'expenses' && !isDedicatedReportPage
  const claimWorkspaceIdentity = user?.employee_id || user?.id || ''
  const [step, setStep] = useState<WizardStep>('upload')
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const [extractedText, setExtractedText] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [formData, setFormData] = useState<ClaimFormData>(createEmptyClaimForm)
  const [savedDrafts, setSavedDrafts] = useState<SavedClaimDraft[]>([])
  const [reports, setReports] = useState<ReportWorkspaceRecord[]>([])
  const [claimTypeCatalog, setClaimTypeCatalog] = useState<ClaimTypeCatalogEntry[]>([])
  const [availableClaimTypes, setAvailableClaimTypes] = useState<string[]>(() => [...claimTypeOptions])
  const [lastSubmittedBatchCount, setLastSubmittedBatchCount] = useState(0)
  const [lastSubmittedClaimId, setLastSubmittedClaimId] = useState('')
  const [currentDraftId, setCurrentDraftId] = useState('')
  const [currentDraftImageUrl, setCurrentDraftImageUrl] = useState('')
  const [draftActionId, setDraftActionId] = useState<string | null>(null)
  const [uploadingReceipt, setUploadingReceipt] = useState(false)
  const [claimDeleteActionId, setClaimDeleteActionId] = useState<string | null>(null)
  const [reportActionId, setReportActionId] = useState<string | null>(null)
  const [expandedDraftReceiptId, setExpandedDraftReceiptId] = useState<string | null>(null)
  const [showDeleteReportPicker, setShowDeleteReportPicker] = useState(false)
  const [showReportSavedExpensePicker, setShowReportSavedExpensePicker] = useState(false)
  const [selectedDeleteReportClaimIds, setSelectedDeleteReportClaimIds] = useState<string[]>([])
  const [selectedDraftTargetReports, setSelectedDraftTargetReports] = useState<Record<string, string>>({})
  const [draftReportActionId, setDraftReportActionId] = useState<string | null>(null)
  const [expenseSearchField, setExpenseSearchField] = useState<ExpenseSearchField>('title')
  const [expenseSearchText, setExpenseSearchText] = useState('')
  const [reportSearchField, setReportSearchField] = useState<ReportSearchField>('title')
  const [reportSearchText, setReportSearchText] = useState('')

  const [claims, setClaims] = useState<Claim[]>([])
  const [, setNotifications] = useState<Notification[]>([])
  const [reportWorkspaceTab, setReportWorkspaceTab] = useState<'expenses' | 'history'>('expenses')
  const [hasLoadedWorkspaceData, setHasLoadedWorkspaceData] = useState(false)
  const deferredExpenseSearchText = useDeferredValue(expenseSearchText)
  const deferredReportSearchText = useDeferredValue(reportSearchText)
  const validClaimTypes = useMemo(() => new Set(availableClaimTypes), [availableClaimTypes])
  const claimTypeThresholdMap = useMemo(
    () => buildClaimTypeThresholdMap(claimTypeCatalog),
    [claimTypeCatalog]
  )
  const isDraftReadyForSubmission = (draft: SavedClaimDraft) =>
    isSavedDraftReadyForSubmission(draft, availableClaimTypes)
  const currentClaimThresholdViolation = useMemo(() => {
    const parsedAmount = Number.parseFloat(formData.amount)

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || !formData.claimType.trim()) {
      return null
    }

    return getClaimTypeThresholdViolation({
      claimType: formData.claimType,
      amount: parsedAmount,
      thresholdMap: claimTypeThresholdMap,
    })
  }, [claimTypeThresholdMap, formData.amount, formData.claimType])

  useEffect(() => {
    if (!currentDraftId || !currentDraftImageUrl.trim()) {
      return
    }

    if (imagePreview && imagePreview !== currentDraftImageUrl) {
      return
    }

    let isActive = true

    const loadSavedDraftPreview = async () => {
      try {
        const signedImageUrl = await getClaimDraftReceiptImageUrl(currentDraftId)

        if (!isActive) {
          return
        }

        setImagePreview(signedImageUrl)
      } catch (error) {
        if (!isActive) {
          return
        }

        setError(
          getErrorMessage(
            error,
            'Saved receipt preview is unavailable right now, but the expense details are still loaded.'
          )
        )
      }
    }

    void loadSavedDraftPreview()

    return () => {
      isActive = false
    }
  }, [currentDraftId, currentDraftImageUrl, imagePreview])

  useEffect(() => {
    if (!user?.email || !user?.id) {
      return
    }

    let isActive = true

    const syncDashboardData = async () => {
      try {
        const [claimData, notificationData, draftData, reportData, claimTypeData] = await Promise.all([
          getEmployeeClaims(user.email),
          getUserNotifications(user.id),
          getEmployeeClaimDrafts(),
          getReportWorkspaces(),
          getClaimTypes(),
        ])

        if (!isActive) return

        const nextClaims = (claimData as Claim[]) || []
        const nextNotifications = mergeNotificationsWithClaims(
          nextClaims,
          (notificationData as Notification[]) || []
        )

        setClaims(nextClaims)
        setNotifications(nextNotifications)
        setSavedDrafts((draftData as SavedClaimDraft[]) || [])
        setReports((reportData as ReportWorkspaceRecord[]) || [])
        setClaimTypeCatalog(claimTypeData)
        setAvailableClaimTypes(
          claimTypeData.length > 0
            ? claimTypeData.map((claimType) => claimType.name)
            : [...claimTypeOptions]
        )
      } catch (error: unknown) {
        if (!isActive) return
        console.error('Failed to sync employee dashboard:', error)
      } finally {
        if (isActive) {
          setHasLoadedWorkspaceData(true)
        }
      }
    }

    void syncDashboardData()

    const subscription = subscribeToNotifications(user.id, (payload) => {
      if (!isActive) return

      const newNotification = payload.new
      setNotifications((prev) =>
        collapseNotificationsToLatest([
          newNotification,
          ...prev.filter(
            (notification) =>
              !(isFallbackNotification(notification) &&
                notification.message.trim() === newNotification.message.trim())
          ),
        ])
      )
    })

    const claimSubscription = subscribeToEmployeeClaimUpdates(user.email, (payload) => {
      if (!isActive) return

      const updatedClaim = {
        ...payload.new,
        claim_item_number: payload.new.claim_item_number ?? null,
        claim_title: payload.new.claim_title ?? null,
        claim_type: payload.new.claim_type ?? null,
        amount: payload.new.amount ?? 0,
      }
      const fallbackNotification = createFallbackNotificationFromClaim(updatedClaim)

      setClaims((prev) =>
        prev.map((claim) => (claim.id === updatedClaim.id ? { ...claim, ...updatedClaim } : claim))
      )

      if (!fallbackNotification) {
        return
      }

      setNotifications((prev) => {
        const hasPersistedNotification = prev.some(
          (notification) =>
            !isFallbackNotification(notification) &&
            notification.message.trim() === fallbackNotification.message.trim()
        )

        if (hasPersistedNotification) {
          return prev
        }

        const withoutPreviousFallback = prev.filter(
          (notification) =>
            !(isFallbackNotification(notification) &&
              notification.message.trim() === fallbackNotification.message.trim())
        )

        return collapseNotificationsToLatest([fallbackNotification, ...withoutPreviousFallback])
      })
    })

    return () => {
      isActive = false
      void supabase.removeChannel(subscription)
      void supabase.removeChannel(claimSubscription)
    }
  }, [user?.email, user?.id])

  const loadClaims = async () => {
    try {
      if (!user?.email) return
      const data = await getEmployeeClaims(user.email)
      setClaims(data || [])
    } catch (error: unknown) {
      console.error('Failed to load claims:', error)
    }
  }

  const loadDrafts = async () => {
    try {
      const draftData = await getEmployeeClaimDrafts()
      setSavedDrafts((draftData as SavedClaimDraft[]) || [])
    } catch (error: unknown) {
      console.error('Failed to load report receipts:', error)
    }
  }

  const loadReports = async () => {
    try {
      const reportData = await getReportWorkspaces()
      setReports((reportData as ReportWorkspaceRecord[]) || [])
    } catch (error: unknown) {
      console.error('Failed to load reports:', error)
    }
  }

  const loadClaimTypeOptions = async () => {
    try {
      const claimTypeData = await getClaimTypes()
      setClaimTypeCatalog(claimTypeData)
      setAvailableClaimTypes(
        claimTypeData.length > 0
          ? claimTypeData.map((claimType) => claimType.name)
          : [...claimTypeOptions]
      )
    } catch (error: unknown) {
      console.error('Failed to load claim types:', error)
    }
  }

  const handleAddClaimToExistingId = (claimId: string) => {
    setNotice(`Opening report ${claimId}.`)
    setError('')
    router.push(`/dashboard/reports/${encodeURIComponent(claimId)}`)
  }

  const handleRefreshStandaloneExpenses = async () => {
    setError('')
    setNotice('')

    try {
      await Promise.all([loadDrafts(), loadReports(), loadClaimTypeOptions()])
      setNotice('Expenses refreshed.')
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to refresh expenses'))
    }
  }

  const resetClaimDraft = (options?: { preserveContact?: boolean }) => {
    const nextFullName = options?.preserveContact ? formData.fullName : ''
    const nextPhoneNumber = options?.preserveContact ? formData.phoneNumber : ''

    setStep('upload')
    setImageFile(null)
    setImagePreview(null)
    setExtractedText('')
    setFormData({
      fullName: nextFullName,
      phoneNumber: nextPhoneNumber,
      claimTitle: '',
      claimType: '',
      claimDate: '',
      amount: '',
    })
    setCurrentDraftId('')
    setCurrentDraftImageUrl('')
    setError('')
  }

  const validateCurrentClaimDraft = () => {
    if (!(imageFile || currentDraftImageUrl) || !(imagePreview || currentDraftImageUrl)) {
      return 'Upload a receipt image before adding this claim.'
    }

    if (
      !formData.fullName ||
      !formData.phoneNumber ||
      !formData.claimTitle ||
      !formData.claimType ||
      !formData.claimDate ||
      !formData.amount
    ) {
      return 'Complete every claim field before adding it to the submission.'
    }

    const parsedAmount = Number.parseFloat(formData.amount)

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return 'Enter a valid positive amount before adding the claim.'
    }

    if (!validClaimTypes.has(formData.claimType.trim())) {
      return 'Choose a valid claim type before adding the claim.'
    }

    if (currentClaimThresholdViolation) {
      return getClaimTypeThresholdViolationMessage(currentClaimThresholdViolation)
    }

    return null
  }

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setImageFile(file)
    setCurrentDraftId('')
    setCurrentDraftImageUrl('')
    const reader = new FileReader()
    reader.onloadend = () => {
      setImagePreview(reader.result as string)
    }
    reader.readAsDataURL(file)
    setError('')
    setStep('upload')

    if ((!activeReport && !isExpensesMode) || !user?.email) {
      return
    }

    setUploadingReceipt(true)
    setNotice('')

    try {
      const imageUrl = await uploadClaimImage(file)
      let storedDraft = await saveClaimDraft({
        employeeId: claimWorkspaceIdentity,
        employeeName: user.name || formData.fullName || 'Employee',
        employeeEmail: user.email,
        phone: formData.phoneNumber,
        claimTitle: formData.claimTitle,
        claimType: formData.claimType,
        claimDate: formData.claimDate,
        amount: formData.amount ? Number.parseFloat(formData.amount) : 0,
        imageUrl,
        extractedText,
        claimGroupId: activeReport?.id,
        allowIncomplete: true,
      })
      let issueDateAutoFilled = false

      try {
        const { text, amount, fullName, phoneNumber, claimDateText } =
          await extractReceiptInsightsFromImage(file)
        const detectedIssueDate = claimDateText || extractIssueDateText(text)
        const nextFullName =
          formData.fullName || fullName || extractFullName(text, user.name || 'Employee')
        const nextPhoneNumber = formData.phoneNumber || phoneNumber || extractPhoneNumber(text)
        const nextAmountText = formData.amount || amount || extractAmount(text)
        const nextClaimDate = formData.claimDate || detectedIssueDate
        const nextAmountValue = parseCurrencyValue(nextAmountText) ?? 0

        if (text) {
          setExtractedText(text)
        }

        if (nextFullName || nextPhoneNumber || nextAmountText || nextClaimDate) {
          setFormData((current) => ({
            ...current,
            fullName: current.fullName || nextFullName,
            phoneNumber: current.phoneNumber || nextPhoneNumber,
            claimDate: current.claimDate || nextClaimDate,
            amount: current.amount || nextAmountText,
          }))
        }

        if (text || nextFullName || nextPhoneNumber || nextAmountValue > 0 || nextClaimDate) {
          storedDraft = await saveClaimDraft({
            draftId: storedDraft.id,
            employeeId: claimWorkspaceIdentity,
            employeeName: nextFullName || user.name || 'Employee',
            employeeEmail: user.email,
            phone: nextPhoneNumber,
            claimTitle: formData.claimTitle,
            claimType: formData.claimType,
            claimDate: nextClaimDate,
            amount: nextAmountValue,
            imageUrl,
            extractedText: text,
            claimGroupId: activeReport?.id,
            allowIncomplete: true,
          })
        }

        issueDateAutoFilled = Boolean(!formData.claimDate && detectedIssueDate)
      } catch (autoFillError) {
        console.error('Receipt auto-fill skipped:', autoFillError)
      }

      setCurrentDraftId(storedDraft.id)
      setCurrentDraftImageUrl(storedDraft.image_url)
      setSavedDrafts((current) =>
        [storedDraft, ...current.filter((draft) => draft.id !== storedDraft.id)].sort(
          (left, right) =>
            new Date(right.updated_at || right.created_at).getTime() -
            new Date(left.updated_at || left.created_at).getTime()
        )
      )
      await loadReports()
      setNotice(
        activeReport
          ? issueDateAutoFilled
            ? 'Receipt stored in this report. Issue date was auto-filled from the receipt.'
            : 'Receipt stored in this report. Finish the details when you are ready.'
          : issueDateAutoFilled
            ? 'Receipt stored in Expenses. Issue date was auto-filled from the receipt.'
            : 'Receipt stored in Expenses. Add the details now or move it into a report later.'
      )
    } catch (error: unknown) {
      setError(
        getErrorMessage(
          error,
          activeReport
            ? 'Failed to store the receipt in this report'
            : 'Failed to store the receipt in Expenses'
        )
      )
    } finally {
      setUploadingReceipt(false)
    }
  }

  const handleExtractText = async () => {
    if (!imageFile) {
      setError('Please upload an image first')
      return
    }

    setLoading(true)
    setError('')
    setNotice('')

    try {
      const { text, amount, fullName, phoneNumber, claimDateText } =
        await extractReceiptInsightsFromImage(imageFile)
      const nextFormData = {
        fullName: fullName || extractFullName(text, formData.fullName || user?.name || ''),
        phoneNumber: phoneNumber || extractPhoneNumber(text) || formData.phoneNumber,
        claimTitle: formData.claimTitle,
        claimType: formData.claimType,
        claimDate: claimDateText || extractIssueDateText(text) || formData.claimDate,
        amount: amount || extractAmount(text) || formData.amount,
      }
      setExtractedText(text)
      setFormData(nextFormData)

      if ((activeReport || isExpensesMode) && currentDraftId && currentDraftImageUrl && user?.email) {
        const updatedDraft = await saveClaimDraft({
          draftId: currentDraftId,
          employeeId: claimWorkspaceIdentity,
          employeeName: nextFormData.fullName || user.name || 'Employee',
          employeeEmail: user.email,
          phone: nextFormData.phoneNumber,
          claimTitle: nextFormData.claimTitle,
          claimType: nextFormData.claimType,
          claimDate: nextFormData.claimDate,
          amount: nextFormData.amount ? Number.parseFloat(nextFormData.amount) : 0,
          imageUrl: currentDraftImageUrl,
          extractedText: text,
          claimGroupId: activeReport?.id,
          allowIncomplete: true,
        })

        setSavedDrafts((current) =>
          current.map((draft) => (draft.id === updatedDraft.id ? updatedDraft : draft))
        )
      }

      setStep('form')
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to extract text'))
    } finally {
      setLoading(false)
    }
  }

  const handleAddClaimToSubmission = () => {
    const validationError = validateCurrentClaimDraft()

    if (validationError || (!(imageFile || currentDraftImageUrl) || !(imagePreview || currentDraftImageUrl))) {
      setError(validationError || 'Claim details are incomplete.')
      return
    }

    setError('')
    setNotice('')

    if ((activeReport || isExpensesMode) && currentDraftId && currentDraftImageUrl && user?.email) {
      void (async () => {
        try {
          setLoading(true)
          const updatedDraft = await saveClaimDraft({
            draftId: currentDraftId,
            employeeId: claimWorkspaceIdentity,
            employeeName: formData.fullName,
            employeeEmail: user.email,
            phone: formData.phoneNumber,
            claimTitle: formData.claimTitle,
            claimType: formData.claimType,
            claimDate: formData.claimDate,
            amount: Number.parseFloat(formData.amount),
            imageUrl: currentDraftImageUrl,
            extractedText,
            claimGroupId: activeReport?.id,
          })

          setSavedDrafts((current) =>
            [updatedDraft, ...current.filter((draft) => draft.id !== updatedDraft.id)].sort(
              (left, right) =>
                new Date(right.updated_at || right.created_at).getTime() -
                new Date(left.updated_at || left.created_at).getTime()
            )
          )
          setCurrentDraftId('')
          setCurrentDraftImageUrl('')
          setNotice(
            activeReport
              ? 'Expense saved in this report.'
              : 'Expense saved in Expenses. Add it to a report whenever you are ready.'
          )
          resetClaimDraft({ preserveContact: true })
          await loadReports()
        } catch (error: unknown) {
          setError(
            getErrorMessage(
              error,
              activeReport
                ? 'Failed to save the expense in this report'
                : 'Failed to save the expense in Expenses'
            )
          )
        } finally {
          setLoading(false)
        }
      })()
      return
    }

    setError(
      isExpensesMode
        ? 'Upload a receipt first before saving an expense into Expenses.'
        : 'Open a report before adding expenses.'
    )
  }

  const handleContinueSavedDraft = (draft: SavedClaimDraft) => {
    setCurrentDraftId(draft.id)
    setCurrentDraftImageUrl(draft.image_url)
    setImageFile(null)
    setImagePreview(null)
    setExtractedText(draft.raw_extracted_text || '')
    setFormData({
      fullName: draft.employee_name,
      phoneNumber: draft.phone,
      claimTitle: draft.claim_title,
      claimType: draft.claim_type,
      claimDate: draft.claim_date_text,
      amount: draft.amount > 0 ? String(draft.amount) : '',
    })
    setStep('form')
    setReportWorkspaceTab('expenses')
    setNotice(
      isDraftReadyForSubmission(draft)
        ? draft.claim_group_id
          ? 'Saved report item loaded for editing.'
          : 'Saved expense loaded for editing.'
        : draft.claim_group_id
          ? 'Complete the remaining details for this uploaded receipt.'
          : 'Complete the remaining details for this stored expense.'
    )
    setError('')
  }

  const handleDeleteSavedDraft = async (draftId: string) => {
    const draftToDelete = savedDrafts.find((draft) => draft.id === draftId) || null
    setDraftActionId(draftId)
    setError('')
    setNotice('')

    try {
      if (draftToDelete?.claim_group_id) {
        const movedDraft = await saveClaimDraft({
          draftId: draftToDelete.id,
          employeeId: draftToDelete.employee_id,
          employeeName: draftToDelete.employee_name,
          employeeEmail: draftToDelete.employee_email,
          phone: draftToDelete.phone,
          claimTitle: draftToDelete.claim_title,
          claimType: draftToDelete.claim_type,
          claimDate: draftToDelete.claim_date_text,
          amount: Number(draftToDelete.amount || 0),
          imageUrl: draftToDelete.image_url,
          extractedText: draftToDelete.raw_extracted_text || '',
          claimGroupId: '',
          allowIncomplete: !isDraftReadyForSubmission(draftToDelete),
        })

        setSavedDrafts((current) =>
          current.map((draft) => (draft.id === movedDraft.id ? movedDraft : draft))
        )
      } else {
        await deleteClaimDraft(draftId)
        setSavedDrafts((current) => current.filter((draft) => draft.id !== draftId))
        if (currentDraftId === draftId) {
          setCurrentDraftId('')
          setCurrentDraftImageUrl('')
          resetClaimDraft({ preserveContact: true })
        }
      }
      await loadReports()
      setNotice(
        draftToDelete?.claim_group_id
          ? 'Expense moved back to Expenses.'
          : 'Stored expense removed.'
      )
    } catch (error: unknown) {
      setError(
        getErrorMessage(
          error,
          draftToDelete?.claim_group_id
            ? 'Failed to move the expense back to Expenses'
            : 'Failed to remove the stored expense'
        )
      )
    } finally {
      setDraftActionId(null)
    }
  }

  const handleAttachDraftToReport = async (
    draft: SavedClaimDraft,
    options?: {
      targetReportId?: string
    }
  ) => {
    const targetReportId =
      options?.targetReportId?.trim() ||
      selectedDraftTargetReports[draft.id] ||
      availableDraftReports[0]?.id ||
      ''

    if (!targetReportId) {
      setError('Create a report first before attaching this stored expense.')
      return
    }

    const targetReport = ownedReports.find((report) => report.id === targetReportId)

    if (!targetReport) {
      setError('The selected report could not be found. Refresh reports and try again.')
      return
    }

    if ((targetReport.report_status || 'draft') === 'submitted') {
      setError('Submitted reports cannot accept more saved expenses.')
      return
    }

    setDraftReportActionId(draft.id)
    setError('')
    setNotice('')

    try {
      const updatedDraft = await saveClaimDraft({
        draftId: draft.id,
        employeeId: draft.employee_id,
        employeeName: draft.employee_name,
        employeeEmail: draft.employee_email,
        phone: draft.phone,
        claimTitle: draft.claim_title,
        claimType: draft.claim_type,
        claimDate: draft.claim_date_text,
        amount: Number(draft.amount || 0),
        imageUrl: draft.image_url,
        extractedText: draft.raw_extracted_text || '',
        claimGroupId: targetReport.id,
        allowIncomplete: !isDraftReadyForSubmission(draft),
      })

      setSavedDrafts((current) =>
        current.map((currentDraft) => (currentDraft.id === updatedDraft.id ? updatedDraft : currentDraft))
      )
      setSelectedDraftTargetReports((current) => {
        const next = { ...current }
        delete next[draft.id]
        return next
      })

      if (currentDraftId === draft.id) {
        setCurrentDraftId('')
        setCurrentDraftImageUrl('')
        resetClaimDraft({ preserveContact: true })
      }

      await loadReports()
      setNotice(`Expense moved to report ${targetReport.claim_id}.`)
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to move the stored expense into that report'))
    } finally {
      setDraftReportActionId(null)
    }
  }

  const handleSubmitReportDrafts = async () => {
    if (!activeReport) {
      return
    }

    const reportDrafts = savedDrafts.filter((draft) => draft.claim_group_id === activeReport.id)
    const completeDrafts = reportDrafts.filter(isDraftReadyForSubmission)
    const incompleteDrafts = reportDrafts.filter((draft) => !isDraftReadyForSubmission(draft))

    if (completeDrafts.length === 0) {
      setError('Upload at least one receipt and complete its details before submitting this report.')
      return
    }

    if (incompleteDrafts.length > 0) {
      setError('Complete or remove every uploaded receipt before submitting this report.')
      return
    }

    const reportThresholdViolation = completeDrafts
      .map((draft) =>
        getClaimTypeThresholdViolation({
          claimType: draft.claim_type,
          amount: Number(draft.amount || 0),
          thresholdMap: claimTypeThresholdMap,
        })
      )
      .find((violation) => violation !== null)

    if (reportThresholdViolation) {
      setError(getClaimTypeThresholdViolationMessage(reportThresholdViolation))
      return
    }

    setLoading(true)
    setError('')
    setNotice('')

    try {
      const result = await submitClaimBatch({
        claimId: activeReport.claim_id,
        claims: completeDrafts.map((draft) => ({
          employeeId: draft.employee_id,
          employeeName: draft.employee_name,
          employeeEmail: draft.employee_email,
          phone: draft.phone,
          claimTitle: draft.claim_title,
          claimType: draft.claim_type,
          claimDate: draft.claim_date_text,
          amount: Number(draft.amount || 0),
          imageUrl: draft.image_url,
          extractedText: draft.raw_extracted_text || '',
        })),
        draftIds: completeDrafts.map((draft) => draft.id),
      })

      await loadClaims()
      await loadDrafts()
      await loadReports()

      setLastSubmittedBatchCount(result.submittedCount)
      setLastSubmittedClaimId(result.claimId)
      setCurrentDraftId('')
      setCurrentDraftImageUrl('')
      setStep('done')
      setNotice('')
      setImageFile(null)
      setImagePreview(null)
      setExtractedText('')
      setFormData(createEmptyClaimForm())
      setError('')
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to submit the report'))
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteClaimItem = async (claimRowId: string, claimId: string) => {
    const confirmed = window.confirm(
      `Delete this pending claim item from Claim ID ${claimId}? The receipt image will be removed from storage if nothing else uses it.`
    )

    if (!confirmed) {
      return
    }

    setClaimDeleteActionId(claimRowId)
    setError('')
    setNotice('')

    try {
      await deleteSubmittedClaims({ claimRowIds: [claimRowId] })
      await loadClaims()
      setNotice(`Pending claim item deleted from ${claimId}.`)
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to delete the claim item'))
    } finally {
      setClaimDeleteActionId(null)
    }
  }

  const handleDeleteReportByClaimId = async (
    claimId: string,
    options?: { redirectToReports?: boolean }
  ) => {
    const normalizedClaimId = claimId.trim()

    if (!normalizedClaimId) {
      setError('Choose a report before deleting it.')
      return
    }

    const confirmed = window.confirm(
      `Delete report ${normalizedClaimId}? This will remove the report, its saved receipts, submitted expenses, and related notifications.`
    )

    if (!confirmed) {
      return
    }

    setReportActionId(normalizedClaimId)
    setError('')
    setNotice('')

    try {
      await deleteReportWorkspace(normalizedClaimId)
      await loadDrafts()
      await loadReports()
      setCurrentDraftId('')
      setCurrentDraftImageUrl('')
      setShowDeleteReportPicker(false)
      setSelectedDeleteReportClaimIds([])

      if (options?.redirectToReports || activeReport?.claim_id === normalizedClaimId) {
        router.push('/dashboard/employee')
      }

      setNotice(`Report ${normalizedClaimId} was deleted.`)
    } catch (error: unknown) {
      setError(getReportClientErrorMessage(error, 'Failed to delete the report workspace.'))
    } finally {
      setReportActionId(null)
    }
  }

  const handleDeleteReportWorkspace = async () => {
    if (!activeReport) {
      return
    }

    await handleDeleteReportByClaimId(activeReport.claim_id, {
      redirectToReports: true,
    })
  }

  const toggleDeleteReportSelection = (claimId: string) => {
    setSelectedDeleteReportClaimIds((current) =>
      current.includes(claimId)
        ? current.filter((currentClaimId) => currentClaimId !== claimId)
        : [...current, claimId]
    )
  }

  const handleDeleteSelectedReports = async () => {
    const selectedClaimIds = Array.from(
      new Set(selectedDeleteReportClaimIds.map((claimId) => claimId.trim()).filter(Boolean))
    )

    if (selectedClaimIds.length === 0) {
      setError('Choose at least one report before deleting.')
      return
    }

    const confirmed = window.confirm(
      `Delete ${selectedClaimIds.length} report${selectedClaimIds.length === 1 ? '' : 's'}? This will remove the reports, their saved receipts, submitted expenses, and related notifications.`
    )

    if (!confirmed) {
      return
    }

    setError('')
    setNotice('')

    let deletedCount = 0
    let shouldRedirectToReports = false

    try {
      for (const claimId of selectedClaimIds) {
        setReportActionId(claimId)
        await deleteReportWorkspace(claimId)
        deletedCount += 1

        if (activeReport?.claim_id === claimId) {
          shouldRedirectToReports = true
        }
      }

      setShowDeleteReportPicker(false)
      setSelectedDeleteReportClaimIds([])

      if (shouldRedirectToReports) {
        router.push('/dashboard/employee')
      }

      setNotice(
        deletedCount === 1
          ? `Report ${selectedClaimIds[0]} was deleted.`
          : `${deletedCount} reports were deleted.`
      )
    } catch (error: unknown) {
      setError(getReportClientErrorMessage(error, 'Failed to delete the selected reports.'))

      if (deletedCount > 0) {
        setNotice(
          `${deletedCount} report${deletedCount === 1 ? '' : 's'} were deleted before the process stopped.`
        )
      }
    } finally {
      await loadDrafts()
      await loadReports()
      setCurrentDraftId('')
      setCurrentDraftImageUrl('')
      setReportActionId(null)
    }
  }

  const reportSummaries = useMemo(
    () =>
      reports
        .map((report) => {
          const submittedClaims = claims.filter((claim) => claim.claim_id === report.claim_id)
          const reportDrafts = savedDrafts.filter((draft) => draft.claim_group_id === report.id)
          const submittedAmount = submittedClaims.reduce((sum, claim) => sum + claim.amount, 0)
          const savedAmount = reportDrafts.reduce((sum, draft) => sum + Number(draft.amount || 0), 0)
          const activityDates = [
            report.updated_at,
            report.created_at,
            ...submittedClaims.map((claim) => claim.updated_at || claim.date_submitted),
            ...reportDrafts.map((draft) => draft.updated_at || draft.created_at),
          ]
            .filter((value): value is string => Boolean(value))
            .sort((left, right) => new Date(right).getTime() - new Date(left).getTime())

          return {
            ...report,
            submittedClaimCount: submittedClaims.length,
            savedReceiptCount: reportDrafts.length,
            totalItemCount: submittedClaims.length + reportDrafts.length,
            submittedAmount,
            savedAmount,
            totalAmount: submittedAmount + savedAmount,
            updatedLabel: activityDates[0] || report.updated_at || report.created_at || null,
          }
        })
        .sort(
          (left, right) =>
            new Date(right.updatedLabel || 0).getTime() - new Date(left.updatedLabel || 0).getTime()
        ),
    [claims, reports, savedDrafts]
  )
  const normalizedUserEmail = user?.email?.trim().toLowerCase() || ''
  const ownedReports = normalizedUserEmail
    ? reportSummaries.filter(
        (report) => report.employee_email.trim().toLowerCase() === normalizedUserEmail
      )
    : reportSummaries
  const filteredOwnedReports = ownedReports.filter((report) =>
    matchesReportSearch(report, reportSearchField, deferredReportSearchText)
  )
  const activeReport = requestedReportId
    ? ownedReports.find((report) => report.claim_id === requestedReportId) || null
    : null
  const availableDraftReports = ownedReports.filter(
    (report) => (report.report_status || 'draft') !== 'submitted'
  )
  const standaloneSavedDrafts = savedDrafts.filter((draft) => !draft.claim_group_id)
  const filteredStandaloneSavedDrafts = useMemo(
    () =>
      standaloneSavedDrafts.filter((draft) =>
        matchesExpenseSearch(draft, expenseSearchField, deferredExpenseSearchText)
      ),
    [deferredExpenseSearchText, expenseSearchField, standaloneSavedDrafts]
  )
  const activeReportIsSubmitted = Boolean(
    activeReport && (activeReport.report_status || 'draft') === 'submitted'
  )
  const standaloneExpenseStudioVisible =
    isExpensesMode &&
    Boolean(
      currentDraftId ||
        currentDraftImageUrl ||
        imageFile ||
        imagePreview ||
        extractedText ||
        formData.claimTitle ||
        formData.claimType ||
        formData.claimDate ||
        formData.amount
    )
  const showReportStudio = Boolean(activeReport) || standaloneExpenseStudioVisible
  const isResolvingRequestedReport =
    requestedReportId.length > 0 && !hasLoadedWorkspaceData && !activeReport
  const reportWorkspaceUnavailable =
    requestedReportId.length > 0 && hasLoadedWorkspaceData && !activeReport
  const reportClaims = activeReport
    ? claims.filter((claim) => claim.claim_id === activeReport.claim_id)
    : []
  const visibleSavedDrafts = activeReport
    ? savedDrafts.filter((draft) => draft.claim_group_id === activeReport.id)
    : isExpensesMode
      ? standaloneSavedDrafts
      : []
  const readySavedDrafts = visibleSavedDrafts.filter(isDraftReadyForSubmission)
  const incompleteSavedDrafts = visibleSavedDrafts.filter(
    (draft) => !isDraftReadyForSubmission(draft)
  )
  const activeReportDraftAmount = visibleSavedDrafts.reduce(
    (sum, draft) => sum + Number(draft.amount || 0),
    0
  )
  const activeReportStagedAmount = readySavedDrafts.reduce(
    (sum, draft) => sum + Number(draft.amount || 0),
    0
  )
  const activeReportSubmittedAmount = reportClaims.reduce((sum, claim) => sum + claim.amount, 0)
  const activeReportTotalAmount = activeReportSubmittedAmount + activeReportDraftAmount
  const draftReports = ownedReports.filter(
    (report) => (report.report_status || 'draft') !== 'submitted'
  ).length
  const submittedReports = ownedReports.filter(
    (report) => (report.report_status || 'draft') === 'submitted'
  ).length
  const hasCurrentDraftInProgress = Boolean(
    imageFile ||
      imagePreview ||
      extractedText ||
      formData.claimTitle ||
      formData.claimType ||
      formData.claimDate ||
      formData.amount
  )
  const currentStepIndex =
    step === 'upload' ? 0 : step === 'extract' ? 1 : step === 'form' ? 2 : workflowSteps.length
  const reportActivityDates = [
    activeReport?.created_at || '',
    activeReport?.updated_at || '',
    ...reportClaims.map((claim) => claim.date_submitted || claim.updated_at || ''),
    ...visibleSavedDrafts.map((draft) => draft.updated_at || draft.created_at || ''),
  ]
    .map((value) => new Date(value).getTime())
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((left, right) => left - right)
  const reportTimelineLabel =
    reportActivityDates.length > 0
      ? `${formatDate(new Date(reportActivityDates[0]).toISOString())} - ${formatDate(
          new Date(reportActivityDates[reportActivityDates.length - 1]).toISOString()
        )}`
      : 'No activity yet'
  const reportDraftAndStagedAmount = activeReportStagedAmount
  const reportExpenseCount = reportClaims.length + visibleSavedDrafts.length

  if (isDedicatedReportPage) {
    if (isResolvingRequestedReport) {
      return (
        <div className="space-y-6">
          <section className="surface-card animate-rise p-6 sm:p-8">
            <span className="eyebrow">Report Workspace</span>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight">Opening report workspace</h2>
            <p className="body-copy mt-2 max-w-2xl">
              Loading the report details and submitted expenses now.
            </p>
          </section>
        </div>
      )
    }

    if (reportWorkspaceUnavailable || !activeReport) {
      return (
        <div className="space-y-6">
          <section className="surface-card animate-rise p-6 sm:p-8">
            <span className="eyebrow">Report Workspace</span>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight">That report could not be opened</h2>
            <p className="body-copy mt-2 max-w-2xl">
              The report may have been deleted, moved out of your department access, or never existed.
              Return to the reports list and open another report workspace.
            </p>
            <div className="mt-6">
              <button
                onClick={() => router.push('/dashboard/employee')}
                className="secondary-button sm:w-auto"
              >
                Back to reports
              </button>
            </div>
          </section>
        </div>
      )
    }

    return (
      <div className="space-y-6">
        <section className="surface-card animate-rise p-5 sm:p-6">
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  onClick={() => router.push('/dashboard/employee')}
                  className="ghost-button min-h-9 px-4 text-sm sm:w-auto"
                >
                  Back to reports
                </button>
                <span className="status-badge status-pending">
                  {activeReport.claim_id} - {(activeReport.report_status || 'draft').toUpperCase()}
                </span>
              </div>

              <div className="space-y-4">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-[var(--page-ink)] sm:text-[2rem]">
                    {activeReport.report_name || activeReport.claim_id}
                  </h1>
                  <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                    Draft workspace for receipt uploads and staged expenses.
                  </p>
                </div>

                <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
                  <div className="rounded-[18px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-3 shadow-[0_14px_30px_-26px_rgba(31,45,61,0.12)]">
                    <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-[var(--page-ink-soft)]">
                      Duration
                    </p>
                    <p className="mt-1 text-sm font-medium text-[var(--page-ink)]">
                      {reportTimelineLabel}
                    </p>
                  </div>
                  <div className="rounded-[18px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-3 shadow-[0_14px_30px_-26px_rgba(31,45,61,0.12)]">
                    <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-[var(--page-ink-soft)]">
                      Purpose
                    </p>
                    <p className="mt-1 text-sm leading-6 text-[var(--page-ink-soft)]">
                      {activeReport.report_purpose?.trim() || 'No purpose added yet.'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  onClick={() => {
                    setReportWorkspaceTab('expenses')
                    resetClaimDraft()
                    document.getElementById('report-upload-panel')?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    })
                  }}
                  className="primary-button min-h-10 px-4 text-sm sm:w-auto"
                >
                  New expense
                </button>
                <button
                  onClick={() => {
                    setReportWorkspaceTab('expenses')
                    setShowReportSavedExpensePicker((current) => !current)
                  }}
                  disabled={activeReportIsSubmitted || standaloneSavedDrafts.length === 0}
                  className="secondary-button min-h-10 px-4 text-sm sm:w-auto"
                >
                  {showReportSavedExpensePicker ? 'Hide saved expenses' : `Add saved expenses (${standaloneSavedDrafts.length})`}
                </button>
                <button
                  onClick={() => setReportWorkspaceTab('history')}
                  className="secondary-button min-h-10 px-4 text-sm sm:w-auto"
                >
                  View summary
                </button>
                <button
                  onClick={() => void handleDeleteReportWorkspace()}
                  disabled={reportActionId === activeReport.claim_id}
                  className="ghost-button min-h-10 px-4 text-sm sm:w-auto"
                >
                  {reportActionId === activeReport.claim_id ? 'Deleting report...' : 'Delete report'}
                </button>
                <label
                  htmlFor="image-upload"
                  onClick={() => {
                    setReportWorkspaceTab('expenses')
                    document.getElementById('report-upload-panel')?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    })
                  }}
                  className="inline-flex min-h-10 cursor-pointer items-center rounded-full border border-dashed border-[rgba(47,111,237,0.18)] bg-[rgba(248,251,255,0.98)] px-4 text-sm font-medium text-[var(--page-ink-soft)] transition hover:border-[rgba(47,111,237,0.32)] hover:text-[var(--page-ink)]"
                >
                  Drag & drop receipt here
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                  id="image-upload"
                />
              </div>

              {showReportSavedExpensePicker && (
                <div className="rounded-[22px] border border-[rgba(23,43,77,0.08)] bg-[rgba(248,251,255,0.92)] p-4 shadow-[0_16px_32px_-28px_rgba(31,45,61,0.14)]">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-[0.72rem] font-semibold uppercase tracking-[0.18em] text-[var(--page-ink-soft)]">
                        Saved expenses
                      </p>
                      <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                        Add receipts already stored in Expenses straight into this report.
                      </p>
                    </div>
                    <button
                      onClick={() => setShowReportSavedExpensePicker(false)}
                      className="ghost-button min-h-10 px-4 text-sm sm:w-auto"
                    >
                      Close
                    </button>
                  </div>

                  {standaloneSavedDrafts.length === 0 ? (
                    <div className="empty-state mt-4">
                      No saved expenses are waiting in Expenses right now.
                    </div>
                  ) : (
                    <div className="mt-4 grid gap-3 lg:grid-cols-2">
                      {standaloneSavedDrafts.map((draft, index) => (
                        <article
                          key={draft.id}
                          className="rounded-[20px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.12)]"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="font-semibold text-[var(--page-ink)]">
                                {draft.claim_title || `Expense ${index + 1}`}
                              </p>
                              <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                                {draft.claim_type || 'No claim type selected'}
                              </p>
                              <p className="mt-2 text-xs font-medium uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                                Expense ID {getExpenseDisplayId(draft.id)}
                              </p>
                              <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                                {Number(draft.amount || 0) > 0
                                  ? currencyFormatter.format(Number(draft.amount || 0))
                                  : 'Pending amount'}
                              </p>
                              <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                                Issue date {draft.claim_date_text || 'No issue date'}
                              </p>
                            </div>
                            <span className="status-badge status-pending">
                              {isDraftReadyForSubmission(draft) ? 'READY' : 'DRAFT'}
                            </span>
                          </div>

                          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                            <button
                              onClick={() =>
                                void handleAttachDraftToReport(draft, {
                                  targetReportId: activeReport.id,
                                })
                              }
                              disabled={draftReportActionId === draft.id}
                              className="primary-button min-h-10 px-4 text-sm sm:w-auto"
                            >
                              {draftReportActionId === draft.id
                                ? 'Adding...'
                                : isDraftReadyForSubmission(draft)
                                  ? 'Add to report'
                                  : 'Add and finish later'}
                            </button>
                            <button
                              onClick={() => handleContinueSavedDraft(draft)}
                              className="ghost-button min-h-10 px-4 text-sm sm:w-auto"
                            >
                              Open expense
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <aside className="rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-white p-5 shadow-[0_20px_40px_-30px_rgba(31,45,61,0.14)]">
              <p className="text-[0.72rem] font-semibold uppercase tracking-[0.2em] text-[var(--page-ink-soft)]">
                Summary
              </p>

              <dl className="mt-4 space-y-3">
                <div className="flex items-center justify-between gap-4 border-b border-[rgba(183,200,223,0.1)] pb-3">
                  <dt className="text-sm text-[var(--page-ink-soft)]">Total</dt>
                  <dd className="text-base font-semibold text-[var(--page-ink)]">
                    {currencyFormatter.format(activeReportTotalAmount)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-b border-[rgba(183,200,223,0.1)] pb-3">
                  <dt className="text-sm text-[var(--page-ink-soft)]">Amount to reimburse</dt>
                  <dd className="text-base font-semibold text-[var(--page-ink)]">
                    {currencyFormatter.format(activeReportTotalAmount)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-b border-[rgba(183,200,223,0.1)] pb-3">
                  <dt className="text-sm text-[var(--page-ink-soft)]">Expenses</dt>
                  <dd className="text-base font-semibold text-[var(--page-ink)]">{reportExpenseCount}</dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-sm text-[var(--page-ink-soft)]">Ready to submit</dt>
                  <dd className="text-base font-semibold text-[var(--page-ink)]">
                    {currencyFormatter.format(reportDraftAndStagedAmount)}
                  </dd>
                </div>
              </dl>
            </aside>
          </div>

          {reportWorkspaceTab === 'expenses' && (
            <div className="mt-6 border-t border-[rgba(183,200,223,0.12)] pt-6">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <h3 className="text-lg font-semibold tracking-tight text-[var(--page-ink)] sm:text-xl">
                  Expenses
                </h3>
                {readySavedDrafts.length > 0 && (
                  <button
                    onClick={() => void handleSubmitReportDrafts()}
                    disabled={
                      loading ||
                      uploadingReceipt ||
                      hasCurrentDraftInProgress ||
                      incompleteSavedDrafts.length > 0
                    }
                    className="primary-button sm:w-auto"
                  >
                    {loading
                      ? `Submitting ${readySavedDrafts.length} expense${readySavedDrafts.length === 1 ? '' : 's'}...`
                      : `Submit report with ${readySavedDrafts.length} expense${readySavedDrafts.length === 1 ? '' : 's'}`}
                  </button>
                )}
              </div>

              {visibleSavedDrafts.length === 0 ? (
                <div className="empty-state mt-5">No expenses in this report yet.</div>
              ) : (
                <div className="mt-5 space-y-4">
                  {visibleSavedDrafts.map((draft, index) => (
                    <article
                      key={draft.id}
                      className="rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-white p-5 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]"
                    >
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                        <div>
                          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                            Expense {index + 1}
                          </p>
                          <h4 className="mt-2 text-xl font-semibold text-[var(--page-ink)]">
                            {draft.claim_title || 'Receipt uploaded'}
                          </h4>
                          <p className="mt-2 text-xs font-medium uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                            Expense ID {getExpenseDisplayId(draft.id)}
                          </p>
                          <div className="mt-3 grid gap-2 text-sm text-[var(--page-ink-soft)] sm:grid-cols-2">
                            <p>
                              <span className="font-medium text-[var(--page-ink)]">Claim type:</span>{' '}
                              {draft.claim_type || 'No claim type selected'}
                            </p>
                            <p>
                              <span className="font-medium text-[var(--page-ink)]">Issue date:</span>{' '}
                              {draft.claim_date_text || 'No issue date'}
                            </p>
                            <p>
                              <span className="font-medium text-[var(--page-ink)]">Date submitted:</span>{' '}
                              Not submitted yet
                            </p>
                            <p>
                              <span className="font-medium text-[var(--page-ink)]">Stage approval:</span>{' '}
                              {isDraftReadyForSubmission(draft) ? 'Ready to submit' : 'Draft in progress'}
                            </p>
                            <p className="sm:col-span-2">
                              <span className="font-medium text-[var(--page-ink)]">Rejection reason:</span>{' '}
                              None
                            </p>
                          </div>
                          {draft.image_url && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDraftReceiptId((current) =>
                                  current === draft.id ? null : draft.id
                                )
                              }
                              className="mt-3 inline-flex text-sm font-medium text-[var(--accent-strong)] underline underline-offset-4 transition hover:text-[var(--page-ink)]"
                            >
                              {expandedDraftReceiptId === draft.id ? 'Hide receipt' : 'View receipt'}
                            </button>
                          )}
                        </div>

                        <div className="flex flex-col gap-3 lg:items-end">
                          <p className="text-2xl font-semibold text-[var(--page-ink)]">
                            {Number(draft.amount || 0) > 0
                              ? currencyFormatter.format(Number(draft.amount || 0))
                              : 'Pending'}
                          </p>
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <button
                              onClick={() => handleContinueSavedDraft(draft)}
                              disabled={loading || uploadingReceipt}
                              className="secondary-button sm:w-auto"
                            >
                              {isDraftReadyForSubmission(draft) ? 'Edit details' : 'Complete details'}
                            </button>
                            <button
                              onClick={() => void handleDeleteSavedDraft(draft.id)}
                              disabled={draftActionId === draft.id || loading}
                              className="ghost-button sm:w-auto"
                            >
                              {draftActionId === draft.id
                                ? draft.claim_group_id
                                  ? 'Moving...'
                                  : 'Removing...'
                                : draft.claim_group_id
                                  ? 'Move to Expenses'
                                  : 'Remove'}
                            </button>
                          </div>
                        </div>
                      </div>

                      {expandedDraftReceiptId === draft.id && draft.image_url && (
                        <ClaimDraftReceiptPreview
                          draftId={draft.id}
                          claimTitle={draft.claim_title}
                        />
                      )}
                    </article>
                  ))}

                  {incompleteSavedDrafts.length > 0 && (
                    <div className="rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
                      Complete or remove every uploaded receipt before submitting this report.
                    </div>
                  )}

                  {hasCurrentDraftInProgress && (
                    <div className="rounded-[22px] border border-[rgba(108,144,186,0.2)] bg-[var(--accent-soft)] px-4 py-3 text-sm font-medium text-[var(--accent-strong)]">
                      Finish or clear the expense you are editing before submitting the report.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {notice && (
          <div className="rounded-[22px] border border-[rgba(17,101,71,0.18)] bg-[var(--success-soft)] px-4 py-3 text-sm font-medium text-[var(--success-text)]">
            {notice}
          </div>
        )}

        {error && (
          <div className="rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
            {error}
          </div>
        )}

        {reportWorkspaceTab === 'expenses' && (
          <>
            {(step !== 'upload' || imagePreview) && (
            <section id="report-upload-panel" className="surface-card animate-rise animate-delay-1 p-6 sm:p-8">
              <div className="space-y-6">
                {step === 'done' && (
                  <div className="rounded-[24px] border border-[rgba(17,101,71,0.18)] bg-[var(--success-soft)] p-6">
                    <h3 className="text-2xl font-semibold text-[var(--page-ink)]">
                      {lastSubmittedBatchCount > 1
                        ? `${lastSubmittedBatchCount} expenses are now in review.`
                        : 'Your latest expense is in review.'}
                    </h3>
                    <p className="body-copy mt-3">
                      The report has been refreshed and you can continue adding more expenses when
                      you are ready.
                    </p>
                    {lastSubmittedClaimId && (
                      <p className="mt-3 text-sm font-semibold text-[var(--success-text)]">
                        Saved under Claim ID {lastSubmittedClaimId}.
                      </p>
                    )}
                  </div>
                )}

                {step === 'upload' && (
                  <div className="space-y-5">
                    <label
                      htmlFor="image-upload"
                      className="hidden"
                    >
                      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-[rgba(183,200,223,0.16)] bg-white text-2xl font-semibold text-[var(--accent-strong)] shadow-[0_14px_30px_-24px_rgba(16,24,40,0.6)]">
                        ↑
                      </div>
                      <h3 className="mt-4 text-lg font-semibold tracking-tight text-[var(--page-ink)] sm:text-[1.4rem]">
                        Drag & drop receipts or click here to upload
                      </h3>
                      <p className="mx-auto mt-2 max-w-xl text-[0.95rem] leading-6 text-[var(--page-ink-soft)]">
                        Use a clear receipt image so OCR can fill the expense details more accurately.
                      </p>
                    </label>
                    {imagePreview && (
                      <div className="rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-white p-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]">
                        <div className="relative overflow-hidden rounded-[22px] bg-[rgba(255,255,255,0.04)]">
                          <Image
                            src={imagePreview}
                            alt="Receipt preview"
                            width={1400}
                            height={900}
                            unoptimized
                            className="h-72 w-full object-contain"
                          />
                        </div>
                        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <p className="body-copy text-sm">
                            Preview looks good. Run OCR to extract the text before final submission.
                          </p>
                          <button
                            onClick={handleExtractText}
                            disabled={loading}
                            className="primary-button sm:w-auto"
                          >
                            {loading ? 'Extracting text...' : 'Run OCR extraction'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {step === 'extract' && (
                  <div className="space-y-4">
                    <div>
                      <label className="form-label">Extracted Text</label>
                      <textarea value={extractedText} readOnly className="field-textarea h-40" />
                    </div>
                    <button onClick={() => setStep('form')} className="primary-button sm:w-auto">
                      Continue to expense details
                    </button>
                  </div>
                )}

                {step === 'form' && (
                  <div className="space-y-5">
                    <div>
                      <label className="form-label">OCR Preview</label>
                      <textarea value={extractedText} readOnly className="field-textarea h-28 text-sm" />
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="md:col-span-2">
                        <label htmlFor="fullName" className="form-label">
                          Full Name
                        </label>
                        <input
                          id="fullName"
                          type="text"
                          placeholder="John Employee"
                          value={formData.fullName}
                          onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                          className="field-input"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label htmlFor="claimTitle" className="form-label">
                          Claim Title
                        </label>
                        <input
                          id="claimTitle"
                          type="text"
                          placeholder="Travel reimbursement to client site"
                          value={formData.claimTitle}
                          onChange={(e) => setFormData({ ...formData, claimTitle: e.target.value })}
                          className="field-input"
                        />
                      </div>

                      <div>
                        <label htmlFor="phoneNumber" className="form-label">
                          Phone Number
                        </label>
                        <input
                          id="phoneNumber"
                          type="tel"
                          placeholder="555-1234"
                          value={formData.phoneNumber}
                          onChange={(e) => setFormData({ ...formData, phoneNumber: e.target.value })}
                          className="field-input"
                        />
                      </div>

                      <div>
                        <label htmlFor="claimType" className="form-label">
                          Claim Type
                        </label>
                        <select
                          id="claimType"
                          value={formData.claimType}
                          onChange={(e) => setFormData({ ...formData, claimType: e.target.value })}
                          className="field-select"
                        >
                          <option value="">Choose a claim type</option>
                          {availableClaimTypes.map((claimType) => (
                            <option key={claimType} value={claimType}>
                              {claimType}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label htmlFor="claimDate" className="form-label">
                          Issue Date From Receipt
                        </label>
                        <input
                          id="claimDate"
                          type="text"
                          placeholder="3 Apr 2018"
                          value={formData.claimDate}
                          onChange={(e) => setFormData({ ...formData, claimDate: e.target.value })}
                          className="field-input"
                        />
                      </div>

                      <div>
                        <label htmlFor="amount" className="form-label">
                          Amount
                        </label>
                        <input
                          id="amount"
                          type="number"
                          placeholder="1500.00"
                          value={formData.amount}
                          onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                          className="field-input"
                          step="0.01"
                        />
                        {currentClaimThresholdViolation && (
                          <p className="mt-2 text-xs font-medium text-[var(--danger-text)]">
                            {getClaimTypeThresholdViolationMessage(currentClaimThresholdViolation)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col gap-3 sm:flex-row">
                      <button
                        onClick={handleAddClaimToSubmission}
                        disabled={loading}
                        className="secondary-button sm:w-auto"
                      >
                        Add expense to report
                      </button>
                      <button
                        onClick={() => resetClaimDraft()}
                        disabled={loading}
                        className="ghost-button sm:w-auto"
                      >
                        Clear current expense
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
            )}

          </>
        )}

        {reportWorkspaceTab === 'history' && (
          <section className="surface-card animate-rise animate-delay-1 p-6 sm:p-8">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <span className="eyebrow">History</span>
                <h2 className="mt-4 text-3xl font-semibold tracking-tight text-[var(--page-ink)]">
                  Report summary
                </h2>
                <p className="body-copy mt-2 max-w-2xl">
                  Review all submitted expenses under this report and check their latest approval stage.
                </p>
              </div>
            </div>

            {reportClaims.length === 0 ? (
              <div className="empty-state mt-6">
                No submitted expenses in this report yet.
              </div>
            ) : (
              <div className="mt-6 space-y-4">
                {reportClaims.map((claim) => {
                  const canDeleteClaim =
                    claim.status === 'Pending Approval' && (claim.current_approval_step || 1) <= 1
                  const reviewStateBadge = getClaimReviewStateBadge(claim)

                  return (
                    <article
                      key={claim.id}
                      className="rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-white p-5 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]"
                    >
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                            Item {claim.claim_item_number || 1}
                          </p>
                          <h4 className="mt-2 text-xl font-semibold text-[var(--page-ink)]">
                            {claim.claim_title || 'Untitled claim'}
                          </h4>
                          <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                            {claim.claim_type || 'Unspecified claim'}
                          </p>
                          <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                            Submitted {formatDate(claim.date_submitted)}
                          </p>
                          <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                            {getClaimStageDescription({
                              status: claim.status,
                              currentApprovalStep: claim.current_approval_step,
                              currentApproverDepartment: claim.current_approver_department,
                              currentApproverEmail: claim.current_approver_email,
                            })}
                          </p>
                          {claim.status === 'Rejected' && (
                            <p className="mt-2 text-sm font-medium text-[var(--danger-text)]">
                              This expense was rejected and will not move to another approver.
                            </p>
                          )}
                          {claim.rejection_reason && (
                            <p className="mt-2 text-sm text-[var(--danger-text)]">
                              Rejection reason: {claim.rejection_reason}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-col gap-3 lg:items-end">
                          <p className="text-2xl font-semibold text-[var(--page-ink)]">
                            {currencyFormatter.format(claim.amount)}
                          </p>
                          <div className="flex flex-wrap gap-2 lg:justify-end">
                            <span className={getStatusClassName(claim.status)}>{claim.status}</span>
                            <span className={reviewStateBadge.className}>{reviewStateBadge.label}</span>
                          </div>
                          {canDeleteClaim && (
                            <button
                              onClick={() => void handleDeleteClaimItem(claim.id, claim.claim_id)}
                              disabled={claimDeleteActionId === claim.id}
                              className="ghost-button sm:w-auto"
                            >
                              {claimDeleteActionId === claim.id ? 'Deleting...' : 'Delete item'}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-4">
                        <ClaimReceiptPreview claimRowId={claim.id} claimTitle={claim.claim_title} />
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}
      </div>
    )
  }
  
  return (
    <div className="space-y-6">
      
        {/*
          <div className="relative z-10">
            <span className="eyebrow">{workspaceEyebrow}</span>
            <h2 className="mt-5 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              Reports now drive the whole claim workflow.
            </h2>
            <p className="mt-4 max-w-2xl text-sm leading-7 text-white/72 sm:text-[0.95rem]">
              {workspaceDescription}
            </p>

            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              <div className="stat-tile-dark">
                <span className="metric-value text-white">{totalReports}</span>
                <p className="metric-label">Reports</p>
              </div>
              <div className="stat-tile-dark">
                <span className="metric-value text-white">{totalSavedReceipts}</span>
                <p className="metric-label">Saved receipts</p>
              </div>
              <div className="stat-tile-dark">
                <span className="metric-value text-white">{claims.length}</span>
                <p className="metric-label">Submitted items</p>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <span
                className={
                  latestReportSummary && (latestReportSummary.report_status || 'draft') === 'submitted'
                    ? 'status-badge status-approved'
                    : 'status-badge status-pending'
                }
              >
                {latestReportSummary
                  ? `${latestReportSummary.claim_id} - ${(latestReportSummary.report_status || 'draft').toUpperCase()}`
                  : 'No reports yet'}
              </span>
              <span
                hidden
                className={
                  'status-badge status-pending'
                }
              >
                {activeReport
                  ? `${activeReport.claim_id} • ${(activeReport.report_status || 'draft').toUpperCase()}`
                  : latestClaim
                    ? latestClaim.status
                    : 'No claims yet'}
              </span>
              {user?.employee_id && <span className="code-pill bg-white/10 text-white">{user.employee_id}</span>}
            </div>
          </div>
        </article>

        <aside className="hidden surface-card animate-rise animate-delay-1 p-6 sm:p-7 md:block">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <span className="eyebrow">Inbox</span>
              <h3 className="mt-4 text-2xl font-semibold tracking-tight">Realtime updates</h3>
              <p className="body-copy mt-2">
                Stay close to claim decisions and unread notifications from the admin queue.
              </p>
            </div>

            <button
              onClick={() => setShowNotifications((current) => !current)}
              className="secondary-button sm:w-auto"
            >
              {showNotifications ? 'Hide updates' : `Show updates${unreadCount ? ` (${unreadCount})` : ''}`}
            </button>
          </div>

          <div className="mt-6">
            {showNotifications ? (
              notifications.length === 0 ? (
                <div className="empty-state">No notifications yet. We will surface admin updates here.</div>
              ) : (
                <div className="space-y-3">
                  {notifications.slice(0, 5).map((notification) => (
                    <button
                      key={notification.id}
                      onClick={() => handleNotificationClick(notification.id)}
                      className="w-full rounded-[22px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-4 text-left shadow-[0_16px_32px_-28px_rgba(31,45,61,0.14)] transition hover:-translate-y-[1px] hover:bg-[rgba(248,251,255,0.98)]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-[var(--page-ink)]">{notification.message}</p>
                          <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                            Claim {notification.claim_id} - {formatDateTime(notification.created_at)}
                          </p>
                        </div>
                        {!notification.is_read && (
                          <span className="status-badge status-pending">Unread</span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )
            ) : notifications[0] ? (
              <div className="stat-tile">
                <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                  Latest note
                </p>
                <p className="mt-3 text-base font-semibold text-[var(--page-ink)]">
                  {notifications[0].message}
                </p>
                <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                  {formatDateTime(notifications[0].created_at)}
                </p>
              </div>
            ) : (
              <div className="empty-state">No notifications yet. New approvals and rejections will appear here.</div>
            )}
          </div>
        </aside>
      </section>
      */}

      {!isDedicatedReportPage && !isExpensesMode && (
        <section className="surface-card animate-rise animate-delay-1 p-6 sm:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <span className="eyebrow">Reports</span>
            <h3 className="mt-4 text-2xl font-semibold tracking-tight">Your report workspaces</h3>
            <p className="body-copy mt-2">
              Open a report to keep uploading receipts, finish OCR details, or review submitted items.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <button onClick={() => router.push('/dashboard')} className="primary-button sm:w-auto">
              Create report
            </button>
            <button
              onClick={() => {
                setSelectedDeleteReportClaimIds((current) =>
                  current.length > 0
                    ? current
                    : ownedReports[0]?.claim_id
                      ? [ownedReports[0].claim_id]
                      : []
                )
                setShowDeleteReportPicker((current) => !current)
              }}
              disabled={ownedReports.length === 0 || reportActionId !== null}
              className="ghost-button sm:w-auto"
            >
              Delete report
            </button>
            <button onClick={() => void loadReports()} className="secondary-button sm:w-auto">
              Refresh reports
            </button>
          </div>
        </div>

        {showDeleteReportPicker && (
          <div className="mt-5 rounded-[22px] border border-[rgba(169,69,51,0.16)] bg-[rgba(169,69,51,0.08)] px-4 py-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div className="flex-1">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <label className="form-label">Choose report(s) to delete</label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <button
                      onClick={() =>
                        setSelectedDeleteReportClaimIds(ownedReports.map((report) => report.claim_id))
                      }
                      disabled={ownedReports.length === 0 || reportActionId !== null}
                      className="secondary-button sm:w-auto"
                    >
                      Select all
                    </button>
                    <button
                      onClick={() => setSelectedDeleteReportClaimIds([])}
                      disabled={reportActionId !== null}
                      className="ghost-button sm:w-auto"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="mt-3 max-h-60 space-y-2 overflow-y-auto rounded-[18px] border border-[rgba(169,69,51,0.16)] bg-[rgba(10,18,30,0.18)] p-3">
                  {ownedReports.map((report) => {
                    const isSelected = selectedDeleteReportClaimIds.includes(report.claim_id)

                    return (
                      <label
                        key={report.id}
                        className="flex cursor-pointer items-start gap-3 rounded-[16px] border border-[rgba(23,43,77,0.08)] bg-white px-3 py-3 shadow-[0_14px_26px_-24px_rgba(31,45,61,0.12)]"
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleDeleteReportSelection(report.claim_id)}
                          disabled={reportActionId !== null}
                          className="mt-1 h-4 w-4 accent-[var(--accent-strong)]"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[var(--page-ink)]">
                            {report.report_name || report.claim_id}
                          </p>
                          <p className="mt-1 text-xs uppercase tracking-[0.14em] text-[var(--page-ink-soft)]">
                            {report.claim_id} - {(report.report_status || 'draft').toUpperCase()}
                          </p>
                          <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                            {report.report_purpose || 'No purpose recorded yet.'}
                          </p>
                        </div>
                      </label>
                    )
                  })}
                </div>
                <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                  Deleting a report removes its saved receipts, submitted expenses, and related notifications.
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <button
                  onClick={() => void handleDeleteSelectedReports()}
                  disabled={selectedDeleteReportClaimIds.length === 0 || reportActionId !== null}
                  className="ghost-button sm:w-auto"
                >
                  {reportActionId !== null
                    ? 'Deleting...'
                    : `Delete selected (${selectedDeleteReportClaimIds.length})`}
                </button>
                <button
                  onClick={() => {
                    setShowDeleteReportPicker(false)
                    setSelectedDeleteReportClaimIds([])
                  }}
                  disabled={reportActionId !== null}
                  className="secondary-button sm:w-auto"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="stat-tile">
            <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">Search report</p>
            <div className="mt-3 grid gap-2">
              <select
                value={reportSearchField}
                onChange={(event) => setReportSearchField(event.target.value as ReportSearchField)}
                className="field-select px-3 py-2 text-sm"
              >
                <option value="title">Search report title</option>
                <option value="id">Filter by report ID</option>
              </select>
              <input
                type="text"
                value={reportSearchText}
                onChange={(event) => setReportSearchText(event.target.value)}
                placeholder={
                  reportSearchField === 'id'
                    ? 'Search CLM- report ID'
                    : 'Search by report title'
                }
                className="field-input px-3 py-2 text-sm"
              />
            </div>
            <p className="mt-3 text-sm text-[var(--page-ink-soft)]">
              {deferredReportSearchText.trim()
                ? `${filteredOwnedReports.length} matching report${filteredOwnedReports.length === 1 ? '' : 's'}`
                : 'Find your reports faster by title or report ID.'}
            </p>
          </div>
          <div className="stat-tile">
            <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">Submitted reports</p>
            <p className="mt-2 text-2xl font-semibold text-[var(--page-ink)]">{submittedReports}</p>
          </div>
          <div className="stat-tile">
            <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">Draft reports</p>
            <p className="mt-2 text-2xl font-semibold text-[var(--page-ink)]">{draftReports}</p>
          </div>
        </div>

        <div className="mt-8">
          {ownedReports.length === 0 ? (
            <div className="empty-state">
              No reports created yet. Start one from the home page with `Create report`.
            </div>
          ) : filteredOwnedReports.length === 0 ? (
            <div className="empty-state">
              No reports match this search. Try a different report title or report ID.
            </div>
          ) : (
            <>
              <div className="space-y-4 md:hidden">
                {filteredOwnedReports.map((report) => {
                  const isCurrentReport = activeReport?.claim_id === report.claim_id

                  return (
                    <article
                      key={report.id}
                      className={`rounded-[24px] border px-4 py-4 ${
                        isCurrentReport
                          ? 'border-[rgba(108,144,186,0.28)] bg-[rgba(108,144,186,0.12)]'
                          : 'border-[rgba(23,43,77,0.08)] bg-white shadow-[0_18px_34px_-28px_rgba(31,45,61,0.12)]'
                      }`}
                    >
                      <p className="font-semibold text-[var(--page-ink)]">
                        {report.report_name || report.claim_id}
                      </p>
                      <p className="mt-2 text-xs font-medium uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                        {report.claim_id} - {(report.report_status || 'draft').toUpperCase()}
                      </p>
                      <p hidden className="mt-2 text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                        {report.claim_id} · {(report.report_status || 'draft').toUpperCase()}
                      </p>
                      <p className="mt-3 text-sm text-[var(--page-ink-soft)]">
                        {report.report_purpose || 'No purpose recorded yet.'}
                      </p>
                      <div className="mt-4 grid grid-cols-2 gap-3">
                        <div className="rounded-[18px] bg-[rgba(244,248,255,0.95)] px-3 py-3">
                          <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                            Total
                          </p>
                          <p className="mt-2 text-lg font-semibold text-[var(--page-ink)]">
                            {currencyFormatter.format(report.totalAmount)}
                          </p>
                        </div>
                        <div className="rounded-[18px] bg-[rgba(244,248,255,0.95)] px-3 py-3">
                          <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                            Saved / Submitted
                          </p>
                          <p className="mt-2 text-lg font-semibold text-[var(--page-ink)]">
                            {report.savedReceiptCount} / {report.submittedClaimCount}
                          </p>
                        </div>
                      </div>
                      <p className="mt-4 text-sm text-[var(--page-ink-soft)]">
                        Updated {formatDateTime(report.updatedLabel)}
                      </p>
                      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                        <button
                          onClick={() => handleAddClaimToExistingId(report.claim_id)}
                          className="secondary-button sm:w-auto"
                        >
                          {isCurrentReport ? 'Current report' : 'Open report'}
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Report</th>
                      <th>Status</th>
                      <th>Purpose</th>
                      <th>Items</th>
                      <th>Total</th>
                      <th>Updated</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOwnedReports.map((report) => {
                      const isCurrentReport = activeReport?.claim_id === report.claim_id

                      return (
                        <tr key={report.id}>
                          <td>
                            <p className="font-semibold text-[var(--page-ink)]">
                              {report.report_name || report.claim_id}
                            </p>
                            <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                              {report.claim_id}
                            </p>
                          </td>
                          <td>
                            <span className="status-badge status-pending">
                              {(report.report_status || 'draft').toUpperCase()}
                            </span>
                          </td>
                          <td className="text-[var(--page-ink-soft)]">
                            {report.report_purpose || 'No purpose recorded yet.'}
                          </td>
                          <td className="text-[var(--page-ink-soft)]">
                            {report.totalItemCount} total
                            <br />
                            {report.savedReceiptCount} saved / {report.submittedClaimCount} submitted
                          </td>
                          <td className="font-semibold text-[var(--page-ink)]">
                            {currencyFormatter.format(report.totalAmount)}
                          </td>
                          <td className="text-[var(--page-ink-soft)]">
                            {formatDateTime(report.updatedLabel)}
                          </td>
                          <td>
                            <button
                              onClick={() => handleAddClaimToExistingId(report.claim_id)}
                              className="secondary-button min-h-11 px-4 sm:w-auto"
                            >
                              {isCurrentReport ? 'Current report' : 'Open report'}
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
        </section>
      )}

      {!isDedicatedReportPage && isExpensesMode && (
        <section className="surface-card animate-rise animate-delay-1 p-6 sm:p-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <span className="eyebrow">Expenses</span>
              <h3 className="mt-4 text-2xl font-semibold tracking-tight">Store receipts for later</h3>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <label
                htmlFor="expense-header-upload"
                onClick={() => resetClaimDraft()}
                className="primary-button inline-flex cursor-pointer items-center justify-center sm:w-auto"
              >
                Drag & drop receipt
              </label>
              <input
                id="expense-header-upload"
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="hidden"
              />
              <button
                onClick={() => router.push('/dashboard/employee')}
                className="ghost-button sm:w-auto"
              >
                Open reports
              </button>
              <button
                onClick={() => void handleRefreshStandaloneExpenses()}
                className="secondary-button sm:w-auto"
              >
                Refresh expenses
              </button>
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <div className="stat-tile">
              <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                Search expense
              </p>
              <div className="mt-3 grid gap-2">
                <select
                  value={expenseSearchField}
                  onChange={(event) =>
                    setExpenseSearchField(event.target.value as ExpenseSearchField)
                  }
                  className="field-select px-3 py-2 text-sm"
                >
                  <option value="title">Filter by title</option>
                  <option value="id">Filter by expense ID</option>
                </select>
                <input
                  type="text"
                  value={expenseSearchText}
                  onChange={(event) => setExpenseSearchText(event.target.value)}
                  placeholder={
                    expenseSearchField === 'id'
                      ? 'Search EXP- or draft ID'
                      : 'Search by expense title'
                  }
                  className="field-input px-3 py-2 text-sm"
                />
              </div>
              <p className="mt-3 text-sm text-[var(--page-ink-soft)]">
                {deferredExpenseSearchText.trim()
                  ? `${filteredStandaloneSavedDrafts.length} matching expense${filteredStandaloneSavedDrafts.length === 1 ? '' : 's'}`
                  : 'Find saved expenses faster by title or ID.'}
              </p>
            </div>
            <div className="stat-tile">
              <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                Ready for report
              </p>
              <p className="mt-2 text-2xl font-semibold text-[var(--page-ink)]">
                {standaloneSavedDrafts.filter(isDraftReadyForSubmission).length}
              </p>
            </div>
            <div className="stat-tile">
              <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                Stored expenses
              </p>
              <p className="mt-2 text-2xl font-semibold text-[var(--page-ink)]">
                {standaloneSavedDrafts.length}
              </p>
            </div>
          </div>

          <div className="mt-8">
            {standaloneSavedDrafts.length === 0 ? (
              <div className="empty-state">
                No saved expenses yet. Use `Drag & drop receipt` to upload your first receipt.
              </div>
            ) : filteredStandaloneSavedDrafts.length === 0 ? (
              <div className="empty-state">
                No saved expenses match this search. Try a different title or expense ID.
              </div>
            ) : (
              <>
                <div className="space-y-4 md:hidden">
                  {filteredStandaloneSavedDrafts.map((draft, index) => {
                    const selectedReportId =
                      selectedDraftTargetReports[draft.id] || availableDraftReports[0]?.id || ''

                    return (
                      <article
                        key={draft.id}
                        className="rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.12)]"
                      >
                        <p className="font-semibold text-[var(--page-ink)]">
                          {draft.claim_title || `Expense ${index + 1}`}
                        </p>
                        <p className="mt-2 text-xs font-medium uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                          Expense ID {getExpenseDisplayId(draft.id)}
                        </p>
                        <p className="mt-2 text-xs font-medium uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                          {isDraftReadyForSubmission(draft) ? 'READY FOR REPORT' : 'DRAFT IN PROGRESS'}
                        </p>
                        <p className="mt-3 text-sm text-[var(--page-ink-soft)]">
                          {draft.claim_type || 'No claim type selected'}
                        </p>
                        {draft.image_url && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedDraftReceiptId((current) =>
                                current === draft.id ? null : draft.id
                              )
                            }
                            className="mt-3 inline-flex text-sm font-medium text-[var(--accent-strong)] underline underline-offset-4 transition hover:text-[var(--page-ink)]"
                          >
                            {expandedDraftReceiptId === draft.id ? 'Hide receipt' : 'View receipt'}
                          </button>
                        )}
                        <div className="mt-4 grid grid-cols-2 gap-3">
                          <div className="rounded-[18px] bg-[rgba(244,248,255,0.95)] px-3 py-3">
                            <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                              Amount
                            </p>
                            <p className="mt-2 text-lg font-semibold text-[var(--page-ink)]">
                              {Number(draft.amount || 0) > 0
                                ? currencyFormatter.format(Number(draft.amount || 0))
                                : 'Pending'}
                            </p>
                          </div>
                          <div className="rounded-[18px] bg-[rgba(244,248,255,0.95)] px-3 py-3">
                            <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                              Updated
                            </p>
                            <p className="mt-2 text-sm font-medium text-[var(--page-ink)]">
                              {formatDateTime(draft.updated_at || draft.created_at)}
                            </p>
                          </div>
                        </div>
                        <p className="mt-4 text-sm text-[var(--page-ink-soft)]">
                          Issue date {draft.claim_date_text || 'No issue date'}
                        </p>

                        <div className="mt-4 space-y-2">
                          <select
                            value={selectedReportId}
                            onChange={(event) =>
                              setSelectedDraftTargetReports((current) => ({
                                ...current,
                                [draft.id]: event.target.value,
                              }))
                            }
                            disabled={availableDraftReports.length === 0 || draftReportActionId === draft.id}
                            className="field-select"
                          >
                            {availableDraftReports.length === 0 ? (
                              <option value="">No draft reports available</option>
                            ) : (
                              availableDraftReports.map((report) => (
                                <option key={report.id} value={report.id}>
                                  {report.report_name || report.claim_id}
                                </option>
                              ))
                            )}
                          </select>

                          <div className="flex flex-col gap-2 sm:flex-row">
                            <button
                              onClick={() => handleContinueSavedDraft(draft)}
                              className="secondary-button sm:w-auto"
                            >
                              {isDraftReadyForSubmission(draft) ? 'Edit expense' : 'Complete details'}
                            </button>
                            <button
                              onClick={() => void handleDeleteSavedDraft(draft.id)}
                              disabled={
                                draftActionId === draft.id ||
                                loading ||
                                draftReportActionId === draft.id
                              }
                              className="ghost-button sm:w-auto"
                            >
                              {draftActionId === draft.id
                                ? draft.claim_group_id
                                  ? 'Moving...'
                                  : 'Removing...'
                                : draft.claim_group_id
                                  ? 'Move to Expenses'
                                  : 'Remove'}
                            </button>
                            <button
                              onClick={() => void handleAttachDraftToReport(draft)}
                              disabled={
                                availableDraftReports.length === 0 ||
                                !selectedReportId ||
                                draftReportActionId === draft.id
                              }
                              className="primary-button sm:w-auto"
                            >
                              {draftReportActionId === draft.id ? 'Moving...' : 'Move to report'}
                            </button>
                          </div>
                        </div>

                        {expandedDraftReceiptId === draft.id && draft.image_url && (
                          <ClaimDraftReceiptPreview
                            draftId={draft.id}
                            claimTitle={draft.claim_title}
                          />
                        )}
                      </article>
                    )
                  })}
                </div>

                <div className="hidden overflow-x-auto md:block">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Expense</th>
                        <th>Status</th>
                        <th>Issue Date</th>
                        <th>Amount</th>
                        <th>Updated</th>
                        <th>Report</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredStandaloneSavedDrafts.map((draft, index) => {
                        const selectedReportId =
                          selectedDraftTargetReports[draft.id] || availableDraftReports[0]?.id || ''

                        return (
                          <tr key={draft.id}>
                            <td>
                              <p className="font-semibold text-[var(--page-ink)]">
                                {draft.claim_title || `Expense ${index + 1}`}
                              </p>
                              <p className="mt-2 text-xs font-medium uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                                Expense ID {getExpenseDisplayId(draft.id)}
                              </p>
                              <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                                {draft.claim_type || 'No claim type selected'}
                              </p>
                              {draft.image_url && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedDraftReceiptId((current) =>
                                      current === draft.id ? null : draft.id
                                    )
                                  }
                                  className="mt-3 inline-flex text-sm font-medium text-[var(--accent-strong)] underline underline-offset-4 transition hover:text-[var(--page-ink)]"
                                >
                                  {expandedDraftReceiptId === draft.id ? 'Hide receipt' : 'View receipt'}
                                </button>
                              )}
                            </td>
                            <td>
                              <span className="status-badge status-pending">
                                {isDraftReadyForSubmission(draft) ? 'READY' : 'DRAFT'}
                              </span>
                            </td>
                            <td className="text-[var(--page-ink-soft)]">
                              {draft.claim_date_text || 'No issue date'}
                            </td>
                            <td className="font-semibold text-[var(--page-ink)]">
                              {Number(draft.amount || 0) > 0
                                ? currencyFormatter.format(Number(draft.amount || 0))
                                : 'Pending'}
                            </td>
                            <td className="text-[var(--page-ink-soft)]">
                              {formatDateTime(draft.updated_at || draft.created_at)}
                            </td>
                            <td>
                              <select
                                value={selectedReportId}
                                onChange={(event) =>
                                  setSelectedDraftTargetReports((current) => ({
                                    ...current,
                                    [draft.id]: event.target.value,
                                  }))
                                }
                                disabled={availableDraftReports.length === 0 || draftReportActionId === draft.id}
                                className="field-select min-w-[15rem]"
                              >
                                {availableDraftReports.length === 0 ? (
                                  <option value="">No draft reports available</option>
                                ) : (
                                  availableDraftReports.map((report) => (
                                    <option key={report.id} value={report.id}>
                                      {report.report_name || report.claim_id}
                                    </option>
                                  ))
                                )}
                              </select>
                            </td>
                            <td>
                              <div className="flex flex-col gap-2">
                                <button
                                  onClick={() => handleContinueSavedDraft(draft)}
                                  className="secondary-button min-h-11 px-4 sm:w-auto"
                                >
                                  {isDraftReadyForSubmission(draft) ? 'Edit expense' : 'Complete details'}
                                </button>
                                <button
                                  onClick={() => void handleDeleteSavedDraft(draft.id)}
                                  disabled={
                                    draftActionId === draft.id ||
                                    loading ||
                                    draftReportActionId === draft.id
                                  }
                                  className="ghost-button min-h-11 px-4 sm:w-auto"
                                >
                                  {draftActionId === draft.id
                                    ? draft.claim_group_id
                                      ? 'Moving...'
                                      : 'Removing...'
                                    : draft.claim_group_id
                                      ? 'Move to Expenses'
                                      : 'Remove'}
                                </button>
                                <button
                                  onClick={() => void handleAttachDraftToReport(draft)}
                                  disabled={
                                    availableDraftReports.length === 0 ||
                                    !selectedReportId ||
                                    draftReportActionId === draft.id
                                  }
                                  className="primary-button min-h-11 px-4 sm:w-auto"
                                >
                                  {draftReportActionId === draft.id ? 'Moving...' : 'Move to report'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {expandedDraftReceiptId &&
                  filteredStandaloneSavedDrafts.find((draft) => draft.id === expandedDraftReceiptId)?.image_url && (
                    <ClaimDraftReceiptPreview
                      draftId={expandedDraftReceiptId}
                      claimTitle={
                        filteredStandaloneSavedDrafts.find((draft) => draft.id === expandedDraftReceiptId)
                          ?.claim_title
                      }
                      wrapperClassName="mt-6 rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-white p-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]"
                      imageClassName="h-72 w-full rounded-[18px] object-contain"
                    />
                  )}
              </>
            )}
          </div>
        </section>
      )}

      {showReportStudio ? (
        <section className="space-y-6">
        <article id="claim-studio" className="surface-card animate-rise animate-delay-1 p-6 sm:p-8">
          <div
            className={`flex gap-4 ${
              isExpensesMode
                ? 'justify-end'
                : 'flex-col lg:flex-row lg:items-end lg:justify-between'
            }`}
          >
            {!isExpensesMode && (
              <div>
                <span className="eyebrow">Claim Studio</span>
                <h3 className="mt-4 text-3xl font-semibold tracking-tight">
                  {activeReport ? 'Upload receipts into this report' : 'Submit a new claim'}
                </h3>
                <p className="body-copy mt-2 max-w-2xl">
                  {activeReport
                    ? 'Save the report first, then add receipts, review OCR, and build the full report before sending it for approval.'
                    : 'Move from receipt upload to OCR review and final details in one guided sequence.'}
                </p>
              </div>
            )}

            <button onClick={() => resetClaimDraft()} className="secondary-button sm:w-auto">
              {activeReport ? 'Add expense' : isExpensesMode ? 'New expense' : 'Add claim'}
            </button>
          </div>

          {notice && (
            <div className="mt-6 rounded-[22px] border border-[rgba(17,101,71,0.18)] bg-[var(--success-soft)] px-4 py-3 text-sm font-medium text-[var(--success-text)]">
              {notice}
            </div>
          )}

          {error && (
            <div className="mt-6 rounded-[22px] border border-[rgba(169,69,51,0.18)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger-text)]">
              {error}
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-2">
            {workflowSteps.map((workflowStep, index) => {
              const isComplete = currentStepIndex > index
              const isActive = currentStepIndex === index
              const stateClassName = isComplete
                ? 'step-chip step-chip-complete'
                : isActive
                  ? 'step-chip step-chip-active'
                  : 'step-chip'

              return (
                <span key={workflowStep.key} className={stateClassName}>
                  <span className="step-chip-index">{index + 1}</span>
                  {workflowStep.label}
                </span>
              )
            })}
          </div>

          <div className="mt-8 space-y-6">
            {step === 'done' && (
              <div className="rounded-[28px] border border-[rgba(17,101,71,0.18)] bg-[var(--success-soft)] p-6 sm:p-8">
                <span className="eyebrow">Submission Complete</span>
                <h4 className="mt-4 text-2xl font-semibold tracking-tight text-[var(--page-ink)]">
                  {lastSubmittedBatchCount > 1
                    ? `${lastSubmittedBatchCount} expenses are now in review.`
                    : 'Your latest expense is in review.'}
                </h4>
                <p className="body-copy mt-3 max-w-2xl">
                  {lastSubmittedBatchCount > 1
                    ? 'The whole expense batch was saved successfully, your history has been refreshed, and you can start another multi-expense submission whenever you are ready.'
                    : 'The expense was saved successfully, your history has been refreshed, and you can add another expense whenever you are ready.'}
                </p>
                {lastSubmittedClaimId && (
                  <p className="mt-4 text-sm font-semibold text-[var(--success-text)]">
                    Saved under Claim ID {lastSubmittedClaimId}.
                  </p>
                )}
                <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                  <button onClick={() => resetClaimDraft()} className="primary-button sm:w-auto">
                    Add another claim
                  </button>
                  <button onClick={() => void loadClaims()} className="secondary-button sm:w-auto">
                    Refresh claim history
                  </button>
                </div>
              </div>
            )}

            {step === 'upload' && (
              <div className="space-y-5">
                <label
                  htmlFor="image-upload"
                  className="block rounded-[28px] border-2 border-dashed border-[rgba(47,111,237,0.16)] bg-[rgba(255,255,255,0.98)] px-6 py-12 text-center shadow-[0_18px_36px_-30px_rgba(31,45,61,0.14)] transition hover:border-[rgba(47,111,237,0.24)] hover:bg-[rgba(248,251,255,0.98)]"
                >
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xl font-semibold text-[var(--accent-strong)]">
                    01
                  </div>
                  <h4 className="mt-5 text-2xl font-semibold tracking-tight">Upload a receipt image</h4>
                  <p className="body-copy mx-auto mt-3 max-w-xl">
                    Choose a receipt, invoice, or reimbursement proof to start the OCR flow.
                  </p>
                  <span className="secondary-button mt-6 sm:w-auto">Choose file</span>
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                  id="image-upload"
                />

                {imagePreview && (
                  <div className="rounded-[24px] border border-[rgba(23,43,77,0.08)] bg-white p-4 shadow-[0_18px_34px_-28px_rgba(31,45,61,0.14)]">
                    <div className="relative overflow-hidden rounded-[22px] bg-[rgba(244,248,255,0.95)]">
                      <Image
                        src={imagePreview}
                        alt="Receipt preview"
                        width={1400}
                        height={900}
                        unoptimized
                        className="h-72 w-full object-contain"
                      />
                    </div>
                    <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="body-copy text-sm">
                        Preview looks good. Run OCR to extract the text before final submission.
                      </p>
                      <button
                        onClick={handleExtractText}
                        disabled={loading}
                        className="primary-button sm:w-auto"
                      >
                        {loading ? 'Extracting text...' : 'Run OCR extraction'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 'extract' && (
              <div className="space-y-4">
                <div>
                  <label className="form-label">Extracted Text</label>
                  <textarea value={extractedText} readOnly className="field-textarea h-40" />
                </div>
                <button onClick={() => setStep('form')} className="primary-button sm:w-auto">
                  Continue to claim details
                </button>
              </div>
            )}

            {step === 'form' && (
              <div className="space-y-5">
                <div>
                  <label className="form-label">OCR Preview</label>
                  <textarea value={extractedText} readOnly className="field-textarea h-28 text-sm" />
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="md:col-span-2">
                    <label htmlFor="fullName" className="form-label">
                      Full Name
                    </label>
                    <input
                      id="fullName"
                      type="text"
                      placeholder="John Employee"
                      value={formData.fullName}
                      onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                      className="field-input"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label htmlFor="claimTitle" className="form-label">
                      Claim Title
                    </label>
                    <input
                      id="claimTitle"
                      type="text"
                      placeholder="Travel reimbursement to client site"
                      value={formData.claimTitle}
                      onChange={(e) => setFormData({ ...formData, claimTitle: e.target.value })}
                      className="field-input"
                    />
                  </div>

                  <div>
                    <label htmlFor="phoneNumber" className="form-label">
                      Phone Number
                    </label>
                    <input
                      id="phoneNumber"
                      type="tel"
                      placeholder="555-1234"
                      value={formData.phoneNumber}
                      onChange={(e) => setFormData({ ...formData, phoneNumber: e.target.value })}
                      className="field-input"
                    />
                  </div>

                  <div>
                    <label htmlFor="claimType" className="form-label">
                      Claim Type
                    </label>
                    <select
                      id="claimType"
                      value={formData.claimType}
                      onChange={(e) => setFormData({ ...formData, claimType: e.target.value })}
                      className="field-select"
                    >
                      <option value="">Choose a claim type</option>
                      {availableClaimTypes.map((claimType) => (
                        <option key={claimType} value={claimType}>
                          {claimType}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="claimDate" className="form-label">
                      Issue Date From Receipt
                    </label>
                    <input
                      id="claimDate"
                      type="text"
                      placeholder="3 Apr 2018"
                      value={formData.claimDate}
                      onChange={(e) => setFormData({ ...formData, claimDate: e.target.value })}
                      className="field-input"
                    />
                    <p className="mt-2 text-xs text-[var(--page-ink-soft)]">
                      OCR will try to prefill this, and you can edit it before submitting.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="amount" className="form-label">
                      Amount
                    </label>
                    <input
                      id="amount"
                      type="number"
                      placeholder="1500.00"
                      value={formData.amount}
                      onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                      className="field-input"
                      step="0.01"
                    />
                    {currentClaimThresholdViolation && (
                      <p className="mt-2 text-xs font-medium text-[var(--danger-text)]">
                        {getClaimTypeThresholdViolationMessage(currentClaimThresholdViolation)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row">
                            <button
                              onClick={handleAddClaimToSubmission}
                              disabled={loading}
                              className="secondary-button sm:w-auto"
                            >
                              {activeReport
                                ? 'Add expense to report'
                                : isExpensesMode
                                  ? 'Save expense'
                                  : 'Add claim to submission'}
                            </button>
                  <button
                    onClick={() => resetClaimDraft()}
                    disabled={loading}
                    className="ghost-button sm:w-auto"
                  >
                    Clear current claim
                  </button>
                </div>
              </div>
            )}
          </div>
        </article>

        {activeReport && (
        <div className="space-y-4">
          <div className="mt-6 space-y-4">
            <div className="hidden">
              <p className="text-sm font-semibold text-[var(--page-ink)]">Report workspaces</p>
              <p className="body-copy mt-2 text-sm">
                Open a saved report to keep its receipts and submitted items together.
              </p>

              {ownedReports.length > 0 ? (
                <div className="mt-4 space-y-3">
                  {ownedReports.map((report) => {
                    const reportClaimCount = claims.filter(
                      (claim) => claim.claim_id === report.claim_id
                    ).length
                    const isCurrentReport = activeReport?.claim_id === report.claim_id

                    return (
                      <div
                        key={report.id}
                        className={`rounded-[20px] border px-4 py-4 ${
                          isCurrentReport
                            ? 'border-[rgba(108,144,186,0.3)] bg-[rgba(108,144,186,0.12)]'
                            : 'border-[rgba(23,43,77,0.08)] bg-white shadow-[0_18px_34px_-28px_rgba(31,45,61,0.12)]'
                        }`}
                      >
                        <p className="text-sm font-semibold text-[var(--page-ink)]">
                          {report.report_name || report.claim_id}
                        </p>
                        <p className="mt-2 text-xs text-[var(--page-ink-soft)]">
                          {report.claim_id} - {(report.report_status || 'draft').toUpperCase()}
                        </p>
                        <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                          {reportClaimCount} submitted item{reportClaimCount === 1 ? '' : 's'}
                        </p>

                        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                          <button
                            onClick={() => handleAddClaimToExistingId(report.claim_id)}
                            className="secondary-button sm:w-auto"
                          >
                            {isCurrentReport ? 'Current report' : 'Open report'}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p className="mt-4 text-sm text-[var(--page-ink-soft)]">
                  No reports saved yet.
                </p>
              )}
            </div>

            <div className="stat-tile">
              <p className="text-sm font-semibold text-[var(--page-ink)]">Current report</p>
              <p className="body-copy mt-2 text-sm">
                {activeReport
                  ? `${activeReport.claim_id} - ${activeReport.report_name || 'Untitled report'}`
                  : 'Open a report to continue receipt work.'}
              </p>

              {activeReport && (
                <div className="mt-4 space-y-3">
                  <div className="rounded-[20px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-4 shadow-[0_16px_30px_-26px_rgba(31,45,61,0.12)]">
                    <p className="text-sm font-semibold text-[var(--page-ink)]">
                      {activeReport.report_name || activeReport.claim_id}
                    </p>
                    <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                      Purpose {activeReport.report_purpose || 'No purpose recorded'}
                    </p>
                    <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
                      Total report value {currencyFormatter.format(activeReportTotalAmount)}
                    </p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-[18px] bg-[rgba(244,248,255,0.95)] px-3 py-3">
                      <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                        Saved
                      </p>
                      <p className="mt-2 text-lg font-semibold text-[var(--page-ink)]">
                        {visibleSavedDrafts.length}
                      </p>
                    </div>
                    <div className="rounded-[18px] bg-[rgba(244,248,255,0.95)] px-3 py-3">
                      <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                        Submitted
                      </p>
                      <p className="mt-2 text-lg font-semibold text-[var(--page-ink)]">
                        {reportClaims.length}
                      </p>
                    </div>
                    <div className="rounded-[18px] bg-[rgba(244,248,255,0.95)] px-3 py-3">
                      <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
                        Ready
                      </p>
                      <p className="mt-2 text-lg font-semibold text-[var(--page-ink)]">
                        {readySavedDrafts.length}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        )}

        </section>
      ) : isResolvingRequestedReport ? (
        <section className="surface-card animate-rise animate-delay-1 p-6 sm:p-8">
          <span className="eyebrow">Report Workspace</span>
          <h3 className="mt-4 text-3xl font-semibold tracking-tight">Opening report workspace</h3>
          <p className="body-copy mt-2 max-w-2xl">
            Loading the report details and submitted expenses now.
          </p>
        </section>
      ) : reportWorkspaceUnavailable ? (
        <section className="surface-card animate-rise animate-delay-1 p-6 sm:p-8">
          <span className="eyebrow">Report Workspace</span>
          <h3 className="mt-4 text-3xl font-semibold tracking-tight">That report could not be opened</h3>
          <p className="body-copy mt-2 max-w-2xl">
            The report may have been deleted, moved out of your department access, or never existed.
            Return to the reports list and open another report workspace.
          </p>
          <div className="mt-6">
            <button
              onClick={() => router.push('/dashboard/employee')}
              className="secondary-button sm:w-auto"
            >
              Back to reports
            </button>
          </div>
        </section>
      ) : null}

    </div>
  )
}
