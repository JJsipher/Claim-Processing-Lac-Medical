export const fallbackClaimTypeOptions = [
  'Clinical & Others',
  'Courier',
  'Custom Duty',
  'Direct cost of sales-Others',
  'Entertaintment',
  'Flight / Transportation Charges',
  'Handphone',
  'Hospitalisation claims',
  'Indirect Cost of Sales -others',
  'Internet & Email Charges',
  'Low Value Assets Experts',
  'Marketing-others',
  'Meal Allowance',
  'Office expenses',
  'Outstation Allowance',
  'Parking',
  'Parking Klang Valley',
  'Petrol',
  'Photocopy Charges',
  'Printing',
  'Rental-Warehouse',
  'Sponsorship / Gifts',
  'Sports & Creation',
  'Staff & Accomodation',
  'Staff Cost Others',
  'Staff Wellfare',
  'Stationery',
  'Tender Fee',
  'Toll',
  'Toll-Klang Valley',
  'Training/Examination',
  'Travel local/outstation',
  'Travel overseas',
  'Upkeep & service of computer',
  'Upkeep & service of Telepehone/Office Equiment',
  'Upkeep of delivey of Vechicle -others',
  'Upkeep of delivey of Vechicle - petrol',
  'Upkeep of delivey of Vechicle -Repair & Maintainance',
  'Warehouse Expense',
] as const

export type ClaimTypeOption = string

export type ClaimTypeRecord = {
  id: string
  name: string
  is_active: boolean
  sort_order: number
  price_threshold?: number | string | null
  created_at?: string | null
  updated_at?: string | null
}

export type ClaimTypeCatalogEntry = {
  id: string
  name: string
  isActive: boolean
  sortOrder: number
  priceThreshold: number | null
  createdAt?: string | null
  updatedAt?: string | null
}

export const claimTypeOptions = [...fallbackClaimTypeOptions]

export const normalizeClaimTypeName = (value: string) => value.trim().replace(/\s+/g, ' ')

export const normalizeClaimTypeCatalogEntry = (
  claimType: ClaimTypeRecord
): ClaimTypeCatalogEntry => {
  const parsedPriceThreshold =
    typeof claimType.price_threshold === 'number'
      ? claimType.price_threshold
      : typeof claimType.price_threshold === 'string' && claimType.price_threshold.trim().length > 0
        ? Number.parseFloat(claimType.price_threshold)
        : null

  return {
    id: claimType.id,
    name: normalizeClaimTypeName(claimType.name),
    isActive: Boolean(claimType.is_active),
    sortOrder: Number.isFinite(claimType.sort_order) ? claimType.sort_order : 0,
    priceThreshold:
      typeof parsedPriceThreshold === 'number' && Number.isFinite(parsedPriceThreshold)
        ? parsedPriceThreshold
        : null,
    createdAt: claimType.created_at || null,
    updatedAt: claimType.updated_at || null,
  }
}

export const getFallbackClaimTypeCatalog = () =>
  claimTypeOptions.map((name, index) => ({
    id: `fallback-${index + 1}`,
    name,
    isActive: true,
    sortOrder: index,
    priceThreshold: null,
    createdAt: null,
    updatedAt: null,
  }))

export const getFallbackClaimTypeNames = () => [...claimTypeOptions]

export const isValidFallbackClaimType = (value: string) =>
  claimTypeOptions.includes(value as (typeof fallbackClaimTypeOptions)[number])
