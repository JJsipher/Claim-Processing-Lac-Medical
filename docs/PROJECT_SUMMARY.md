# Project Summary: Claim Processing System

## Project Overview

A complete claim-processing web application for employee submissions, super admin review, OCR-assisted claim autofill, and realtime status updates.

Status: Complete and ready for testing

## Included Features

### Frontend
- Login page with Supabase authentication
- Employee dashboard for document upload, OCR extraction, and claim submission
- Super admin dashboard for spreadsheet-style review and status updates
- Realtime notification inbox for claim decisions
- Responsive Tailwind-based UI

### Backend and Data
- Supabase authentication, database, storage, and realtime subscriptions
- PostgreSQL schema with claim, profile, and notification tables
- Row Level Security policies for employee and admin access
- API routes for claim submission, admin status updates, storage upload, signup, and Mistral OCR

### Core Workflow
- File upload with preview
- Mistral OCR extraction for claim text and amount hints
- Claim form capture for full name, phone, claim date, and amount
- Claim status tracking with approve and reject flows
- CSV export for admin reporting
- Notification delivery to employees when decisions are made

## Tech Stack

| Component | Technology |
| --- | --- |
| Frontend | Next.js 16 + React 19 |
| Language | TypeScript |
| Styling | Tailwind CSS |
| Database | Supabase Postgres |
| Authentication | Supabase Auth |
| Storage | Supabase Storage |
| OCR | Mistral OCR |
| Realtime | Supabase Realtime |

## Main Project Structure

```text
claim-processing/
|- src/
|  |- app/
|  |  |- api/
|  |  |- dashboard/
|  |  |- login/
|  |  |- signup/
|  |  |- page.tsx
|  |- contexts/
|  |- lib/
|- docs/
|- supabase/
|- README.md
```

## Environment Variables

The app expects these values in `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
MISTRAL_API_KEY=...
```

## Default Test Accounts

- Employee: `employee@company.com` / `employee123`
- Super admin: `admin@company.com` / `admin123`

## Key Documents

- `README.md`: overview and feature notes
- `docs/SETUP.md`: setup and troubleshooting
- `docs/schema.sql`: baseline database schema
- `supabase/migrations/`: schema repair and evolution scripts

## External References

- Supabase Docs: https://supabase.com/docs
- Next.js Docs: https://nextjs.org/docs
- Mistral OCR Docs: https://docs.mistral.ai/capabilities/document_ai/basic_ocr/
