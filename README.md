# Claim Processing System

A complete web application for managing employee claim submissions with OCR text extraction, role-based dashboards, and real-time notifications.

## Features

- **Employee Dashboard**
  - Upload claim images with preview
  - Automatic OCR text extraction using Mistral OCR
  - Manual form fields (Full Name, Phone Number, Claim Date, Amount)
  - Submit claims with automatic database storage
  - View all submitted claims with status tracking
  - Real-time notifications with bell icon

- **Super Admin Review Dashboard**
  - Editable spreadsheet view of all claims
  - Filter claims by status (Pending/Approved/Rejected)
  - Filter claims by employee email
  - Update claim status with dropdown selection
  - Add rejection reasons when rejecting claims
  - Export claims to CSV
  - Real-time notification to employees on status updates

- **Authentication & Security**
  - Email/password authentication via Supabase Auth
  - Google sign-in and Google sign-up via Supabase Auth
  - Row-level security (RLS) policies
  - Role-based access control (Employee vs Super Admin)
  - Role-specific dashboards

- **Real-time Features**
  - Live notifications when claims are reviewed
  - Real-time claim status updates
  - Automatic notification marking

## Tech Stack

- **Frontend**: Next.js 14+ with TypeScript
- **Styling**: Tailwind CSS
- **Backend/Database**: Supabase
- **OCR**: Mistral OCR
- **Authentication**: Supabase Auth
- **Storage**: Supabase Storage

## Setup Instructions

### 1. Prerequisites

- Node.js 16+ and npm
- Supabase account (free tier available at https://supabase.com)

### 2. Create Supabase Project

1. Go to https://supabase.com and create a new project
2. Once your project is ready, go to the project dashboard
3. Copy your project URL and anon key

### 3. Set Up Database Schema

1. In Supabase dashboard, go to **SQL Editor**
2. Click **New Query**
3. Copy the entire contents of `docs/schema.sql`
4. Paste it into the SQL editor and click **Run**
5. Wait for all tables and policies to be created

### 4. Create Test Accounts

In Supabase dashboard:

1. Go to **Authentication** > **Users**
2. Click **Add user**
3. Create first user:
   - Email: `employee@company.com`
   - Password: `employee123`
   - Click **Save**

4. Create second user:
   - Email: `admin@company.com`
   - Password: `admin123`
   - Click **Save**

5. Go to **SQL Editor**
6. Click **New Query**
7. Copy the entire contents of `docs/seed.sql`
8. Paste it into the SQL editor and click **Run**

This creates user profiles with the correct roles and employee IDs.

### 5. Set Environment Variables

1. Create `.env.local` file in the project root (if not already created)
2. Add these environment variables:

```
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
MISTRAL_API_KEY=your_mistral_api_key
```

Get these values from:
- Supabase Dashboard > **Settings** > **API**
- Copy URL and anon key (public)
- Copy Service Role Key (keep this secret!)
- Mistral Console > **API Keys**

Also configure Supabase Auth:
- Open **Authentication** > **URL Configuration**
- Allow `http://localhost:3000/login`
- Allow `http://localhost:3000/reset-password`
- If you want Google sign-in, open **Authentication** > **Providers** > **Google** and enable the provider with your Google OAuth client credentials

### 6. Install Dependencies

```bash
npm install
```

### 7. Run the Application

```bash
npm run dev
```

The application will be available at `http://localhost:3000`

## Usage

### Login

1. Go to http://localhost:3000
2. You'll be redirected to login page
3. Use either set of test credentials:
   - **Employee**: employee@company.com / employee123
   - **Admin**: admin@company.com / admin123

### Employee Dashboard

1. Upload a claim image (JPG, PNG, etc.)
2. Click "Extract Text (OCR)" to automatically extract text
3. Review extracted text and manually edit the form fields
4. Click "Submit Claim" to save
5. View all your submitted claims in the "My Claims" table
6. Check notifications (bell icon) for claim status updates

### Admin Dashboard

1. View all claims from all employees
2. Filter by status or employee email
3. Click "Edit" on any claim to change its status
4. Add rejection reason if rejecting the claim
5. Click "Save" to update the claim (automatic notification sent to employee)
6. Click "Export CSV" to download all visible claims

## Database Schema

### user_profiles
- Stores user information with roles and employee IDs
- Linked to Supabase Auth users

### claims
- Stores all claim submissions
- Contains employee info, amounts, dates, and status
- Tracks notifications and review information

### notifications
- Real-time notifications for employees
- Marked as read when viewed

## Row Level Security (RLS)

The application uses Supabase RLS policies to ensure:
- **Employees** can only see their own claims
- **Super Admins** can see all claims
- **Employees** can only submit their own claims
- **Admins** can update any claim
- Users can only view their own notifications

## Features in Detail

### Image Upload & OCR

The employee dashboard supports:
- Drag-and-drop or click-to-upload
- Image preview before processing
- Automatic text extraction using Mistral OCR
- Support for JPG, PNG, and other standard image formats

### Real-time Notifications

When a super admin updates a claim:
1. A notification is automatically created in the database
2. The employee sees it immediately via Supabase Realtime
3. Notification appears in the bell icon with count
4. Employee can click to expand and view notification details

### CSV Export

Admins can export all filtered claims to CSV with columns:
- Claim ID, Employee Name, Employee Email, Phone
- Claim Date, Amount, Date Submitted
- Status, Rejection Reason, Notified status

## Troubleshooting

### "Invalid API key" error
- Check that you've copied the correct anon key from Supabase
- Make sure it's in the `.env.local` file

### Images not uploading
- Check that Supabase Storage bucket `claim-images` is created
- Ensure storage policies allow authenticated uploads

### OCR not extracting text
- Make sure the image has clear, readable text
- Try with a different image if it fails
- Check browser console for errors

### Claims not appearing for admin
- Verify RLS policies are correctly applied
- Check that the service role key is in environment variables

### Real-time notifications not working
- Ensure Realtime is enabled in Supabase project settings
- Check that notifications are being inserted (query the table)

## Deployment

To deploy to Vercel or another platform:

1. Set up environment variables in your hosting platform
2. Make sure Supabase Storage bucket is set to public for image URLs
3. Test all features before deploying to production
4. Consider adding rate limiting and input validation for production

## Default Credentials for Testing

- **Employee Account**
  - Email: `employee@company.com`
  - Password: `employee123`
  - Role: Employee
  - Employee ID: EMP001

- **Admin Account**
  - Email: `admin@company.com`
  - Password: `admin123`
  - Role: Super Admin

## Support

For issues with:
- **Next.js**: https://nextjs.org/docs
- **Supabase**: https://supabase.com/docs
- **Tailwind CSS**: https://tailwindcss.com/docs
- **Mistral OCR**: https://docs.mistral.ai/capabilities/document_ai/basic_ocr/
