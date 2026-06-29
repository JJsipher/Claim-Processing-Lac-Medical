import { normalizeClaimTypeName, type ClaimTypeCatalogEntry } from './claim-types'

type ClaimTypeThresholdSource = Pick<ClaimTypeCatalogEntry, 'name' | 'priceThreshold'>

export type ClaimTypeThresholdViolation = {
  claimType: string
  threshold: number
}

export const buildClaimTypeThresholdMap = (claimTypes: ClaimTypeThresholdSource[]) =>
  new Map(
    claimTypes.map((claimType) => [
      normalizeClaimTypeName(claimType.name),
      typeof claimType.priceThreshold === 'number' && Number.isFinite(claimType.priceThreshold)
        ? Number(claimType.priceThreshold.toFixed(2))
        : null,
    ])
  )

export const getClaimTypeThresholdViolation = ({
  claimType,
  amount,
  thresholdMap,
}: {
  claimType: string
  amount: number
  thresholdMap: Map<string, number | null>
}): ClaimTypeThresholdViolation | null => {
  const normalizedClaimType = normalizeClaimTypeName(claimType)
  const threshold = thresholdMap.get(normalizedClaimType)

  if (typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold < 0) {
    return null
  }

  if (!Number.isFinite(amount) || amount <= threshold) {
    return null
  }

  return {
    claimType: normalizedClaimType,
    threshold,
  }
}

export const formatClaimTypeThreshold = (threshold: number) => threshold.toFixed(2)

export const getClaimTypeThresholdViolationMessage = (
  violation: ClaimTypeThresholdViolation
) =>
  `${violation.claimType} claims are limited to ${formatClaimTypeThreshold(
    violation.threshold
  )}. Lower the amount or ask a system admin to update the threshold.`
