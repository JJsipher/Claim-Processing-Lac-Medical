import {
  getFallbackClaimTypeCatalog,
  getFallbackClaimTypeNames,
  isValidFallbackClaimType,
  normalizeClaimTypeCatalogEntry,
  normalizeClaimTypeName,
  type ClaimTypeCatalogEntry,
  type ClaimTypeRecord,
} from './claim-types'
import { supabaseServer } from './supabase'

const isMissingClaimTypesTableError = (error: unknown) => {
  if (typeof error !== 'object' || error === null) {
    return false
  }

  const code = 'code' in error ? (error as { code?: string }).code : undefined
  const message = 'message' in error ? (error as { message?: string }).message : undefined

  if (code === '42P01') {
    return true
  }

  if (code?.startsWith('PGRST') && message?.includes("public.claim_types")) {
    return true
  }

  return Boolean(
    message?.includes("Could not find the table 'public.claim_types' in the schema cache")
  )
}

const isMissingClaimTypeThresholdColumnError = (error: unknown) => {
  if (typeof error !== 'object' || error === null) {
    return false
  }

  const code = 'code' in error ? (error as { code?: string }).code : undefined
  const message = 'message' in error ? (error as { message?: string }).message : undefined

  return Boolean(
    code?.startsWith('PGRST') &&
      message?.includes("'price_threshold'") &&
      message.includes("'claim_types'")
  )
}

export const listClaimTypes = async (options?: { includeInactive?: boolean }) => {
  const adminClient = supabaseServer()
  let query = adminClient
    .from('claim_types')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })

  if (!options?.includeInactive) {
    query = query.eq('is_active', true)
  }

  const { data, error } = await query

  if (error) {
    if (isMissingClaimTypesTableError(error)) {
      return getFallbackClaimTypeCatalog()
    }

    throw error
  }

  return ((data || []) as ClaimTypeRecord[]).map(normalizeClaimTypeCatalogEntry)
}

export const listClaimTypeNames = async () => {
  const claimTypes = await listClaimTypes()
  return claimTypes.map((claimType) => claimType.name)
}

export const isValidClaimTypeName = async (value: string) => {
  const normalizedValue = normalizeClaimTypeName(value)

  if (!normalizedValue) {
    return false
  }

  try {
    const claimTypeNames = await listClaimTypeNames()
    return claimTypeNames.includes(normalizedValue)
  } catch (error) {
    if (isMissingClaimTypesTableError(error)) {
      return isValidFallbackClaimType(normalizedValue)
    }

    throw error
  }
}

const normalizePriceThreshold = (value: number | null | undefined) => {
  if (value === null || typeof value === 'undefined') {
    return null
  }

  if (!Number.isFinite(value) || value < 0) {
    throw new Error('Price threshold must be a valid number that is 0 or higher.')
  }

  return Number(value.toFixed(2))
}

export const createClaimType = async (input: { name: string; priceThreshold?: number | null }) => {
  const normalizedName = normalizeClaimTypeName(input.name)
  const normalizedPriceThreshold = normalizePriceThreshold(input.priceThreshold)

  if (!normalizedName) {
    throw new Error('Claim type name is required.')
  }

  const existingClaimTypes = await listClaimTypes({ includeInactive: true })
  const duplicateClaimType = existingClaimTypes.find(
    (claimType) => claimType.name.toLowerCase() === normalizedName.toLowerCase()
  )

  if (duplicateClaimType) {
    throw new Error('A claim type with this name already exists.')
  }

  const adminClient = supabaseServer()
  const nextSortOrder =
    existingClaimTypes.length > 0
      ? Math.max(...existingClaimTypes.map((claimType) => claimType.sortOrder)) + 1
      : 0

  const { data, error } = await adminClient
    .from('claim_types')
    .insert([
      {
        name: normalizedName,
        is_active: true,
        sort_order: nextSortOrder,
        price_threshold: normalizedPriceThreshold,
      },
    ])
    .select('*')
    .single()

  if (error) {
    if (isMissingClaimTypesTableError(error)) {
      throw new Error(
        'The claim_types table has not been created in Supabase yet. Run the 20260626_create_claim_types_table.sql migration first.'
      )
    }

    if (isMissingClaimTypeThresholdColumnError(error)) {
      throw new Error(
        'The claim_types price threshold column is missing in Supabase. Run the 20260627_add_price_threshold_to_claim_types.sql migration first.'
      )
    }

    throw error
  }

  return normalizeClaimTypeCatalogEntry(data as ClaimTypeRecord)
}

export const updateClaimType = async (
  claimTypeId: string,
  updates: { name?: string; isActive?: boolean; priceThreshold?: number | null }
) => {
  const normalizedId = claimTypeId.trim()

  if (!normalizedId) {
    throw new Error('Claim type ID is required.')
  }

  const nextName =
    typeof updates.name === 'string' ? normalizeClaimTypeName(updates.name) : undefined

  if (typeof updates.name === 'string' && !nextName) {
    throw new Error('Claim type name is required.')
  }

  const nextPriceThreshold =
    typeof updates.priceThreshold === 'number' || updates.priceThreshold === null
      ? normalizePriceThreshold(updates.priceThreshold)
      : undefined

  const existingClaimTypes = await listClaimTypes({ includeInactive: true })
  const duplicateClaimType = existingClaimTypes.find(
    (claimType) =>
      claimType.id !== normalizedId &&
      typeof nextName === 'string' &&
      claimType.name.toLowerCase() === nextName.toLowerCase()
  )

  if (duplicateClaimType) {
    throw new Error('A claim type with this name already exists.')
  }

  const payload: {
    name?: string
    is_active?: boolean
    price_threshold?: number | null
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

  if (typeof nextPriceThreshold !== 'undefined') {
    payload.price_threshold = nextPriceThreshold
  }

  const adminClient = supabaseServer()
  const { data, error } = await adminClient
    .from('claim_types')
    .update(payload)
    .eq('id', normalizedId)
    .select('*')
    .maybeSingle()

  if (error) {
    if (isMissingClaimTypesTableError(error)) {
      throw new Error(
        'The claim_types table has not been created in Supabase yet. Run the 20260626_create_claim_types_table.sql migration first.'
      )
    }

    if (isMissingClaimTypeThresholdColumnError(error)) {
      throw new Error(
        'The claim_types price threshold column is missing in Supabase. Run the 20260627_add_price_threshold_to_claim_types.sql migration first.'
      )
    }

    throw error
  }

  if (!data) {
    throw new Error('That claim type could not be found.')
  }

  return normalizeClaimTypeCatalogEntry(data as ClaimTypeRecord)
}

export const deleteClaimType = async (claimTypeId: string) => {
  const normalizedId = claimTypeId.trim()

  if (!normalizedId) {
    throw new Error('Claim type ID is required.')
  }

  const adminClient = supabaseServer()
  const { data, error } = await adminClient
    .from('claim_types')
    .delete()
    .eq('id', normalizedId)
    .select('*')
    .maybeSingle()

  if (error) {
    if (isMissingClaimTypesTableError(error)) {
      throw new Error(
        'The claim_types table has not been created in Supabase yet. Run the 20260626_create_claim_types_table.sql migration first.'
      )
    }

    if (isMissingClaimTypeThresholdColumnError(error)) {
      throw new Error(
        'The claim_types price threshold column is missing in Supabase. Run the 20260627_add_price_threshold_to_claim_types.sql migration first.'
      )
    }

    throw error
  }

  if (!data) {
    throw new Error('That claim type could not be found.')
  }

  return normalizeClaimTypeCatalogEntry(data as ClaimTypeRecord)
}

export const getClaimTypeCatalogResponse = async (options?: { includeInactive?: boolean }) => {
  const claimTypes = await listClaimTypes(options)

  return {
    claimTypes,
    claimTypeNames: claimTypes.filter((claimType) => claimType.isActive).map((claimType) => claimType.name),
    usesFallbackCatalog:
      claimTypes.length === getFallbackClaimTypeCatalog().length &&
      claimTypes.every((claimType, index) => claimType.id === `fallback-${index + 1}`),
  }
}

export const getFallbackClaimTypePayload = (): ClaimTypeCatalogEntry[] => getFallbackClaimTypeCatalog()

export const getFallbackClaimTypeNameList = () => getFallbackClaimTypeNames()
