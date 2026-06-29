# Claim Processing System - Architecture

## Overview

The app is a Next.js + Supabase system with two primary user roles:

- `employee`: uploads claim documents, runs OCR extraction, and submits claims
- `super_admin`: reviews claims, updates status, and sends notifications

## High-Level Components

### Client

- Next.js App Router UI
- Auth context for session state and role-aware routing
- Employee dashboard for upload, OCR, and submission
- Super admin dashboard for review and status management

### Server Routes

- `/api/auth/signup`: creates verified signup records
- `/api/storage/claims/upload`: uploads claim files safely through the server
- `/api/ocr/mistral`: sends claim documents to Mistral OCR and returns structured extraction data
- `/api/claims/submit`: creates claims server-side and generates stable claim IDs
- `/api/admin/claims/status`: applies admin decisions and notification fallbacks

### Supabase

- Auth for user sessions and email verification
- Postgres for `user_profiles`, `claims`, and `notifications`
- Storage bucket `claim-images` for uploaded claim files
- Realtime subscriptions for employee inbox and claim-status updates

## OCR Flow

1. Employee selects a file in the dashboard.
2. The browser keeps a local preview for the user.
3. When the user runs extraction, the file is posted to `/api/ocr/mistral`.
4. The server validates the bearer token, calls Mistral OCR, and requests structured JSON fields.
5. The UI autofills the form using the returned text, amount, full name, and phone hints.

## Claim Submission Flow

1. Employee reviews or edits the autofilled form.
2. The image is uploaded through the protected storage route.
3. The claim is submitted to `/api/claims/submit`.
4. The server creates a unique `claim_id`, stores the claim record, and marks it pending.

## Review Flow

1. Super admin opens the admin dashboard.
2. Claim status is updated to `Approved` or `Rejected`.
3. The admin route updates the claim and attempts to insert a notification record that matches the live schema.
4. Employees receive status changes through realtime subscriptions and dashboard refresh logic.

## Data Model

### `user_profiles`

- `id` references `auth.users.id`
- `email`
- `name`
- `role`
- `employee_id`

### `claims`

- `id`
- `claim_id`
- `employee_email`
- `employee_name`
- `phone`
- `claim_title`
- `claim_date`
- `amount`
- `image_url`
- `raw_extracted_text`
- `status`
- `rejection_reason`
- `notified`
- `reviewed_by`

### `notifications`

- `id`
- `user_id`
- `claim_id`
- message fields that vary slightly by deployed schema
- `is_read`
- `created_at`

## Integration Notes

- OCR is server-side now. The browser no longer imports `tesseract.js`.
- `MISTRAL_API_KEY` must be present in `.env.local`.
- Supabase email verification and redirect URLs must be configured for signup to work correctly.
