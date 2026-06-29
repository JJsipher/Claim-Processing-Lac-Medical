// User and Auth types
export interface User {
  id: string
  email: string
  name: string
  role: 'employee' | 'super_admin'
  employee_id?: string
  created_at?: string
  updated_at?: string
}

// Claim types
export interface Claim {
  id: string
  claim_id: string
  employee_id: string
  employee_name: string
  employee_email: string
  phone: string | null
  claim_title: string | null
  claim_type: string | null
  claim_date: string | null
  amount: number
  date_submitted: string
  image_url: string | null
  raw_extracted_text: string | null
  status: 'Pending' | 'Approved' | 'Rejected'
  rejection_reason: string | null
  notified: boolean
  reviewed_by: string | null
  created_at: string
  updated_at: string
}

// Notification types
export interface Notification {
  id: string
  user_id: string
  claim_id: string
  message: string
  is_read: boolean
  created_at: string
}

// Form types
export interface ClaimFormData {
  fullName: string
  phoneNumber: string
  claimTitle: string
  claimType: string
  claimDate: string
  amount: string
}

// API Response types
export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
  message?: string
}

export interface PaginatedResponse<T> {
  data: T[]
  count: number
  page: number
  pageSize: number
  totalPages: number
}

// Filter types
export interface ClaimFilter {
  status?: 'Pending' | 'Approved' | 'Rejected' | 'all'
  email?: string
  employeeId?: string
  dateFrom?: string
  dateTo?: string
  minAmount?: number
  maxAmount?: number
}

export interface NotificationFilter {
  unreadOnly?: boolean
  limit?: number
  offset?: number
}

// Auth types
export interface AuthError {
  message: string
  status?: number
  code?: string
}

export interface AuthResponse {
  user?: User
  session?: unknown
  error?: AuthError
}
