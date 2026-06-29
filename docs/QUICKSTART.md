# Claim Processing System - Quick Start

## 30-Minute Setup Guide

Follow these steps to get the application running in about 30 minutes.

### Prerequisites
- Node.js 16+ installed
- A Supabase account (create free at supabase.com)

### Step 1: Create Supabase Project (2 minutes)
1. Go to https://supabase.com → Create Account
2. Click "New Project" and create a project (name it "claim-processing")
3. Wait for it to be ready (usually 1-2 minutes)

### Step 2: Get Your API Keys (1 minute)
1. Go to Settings → API
2. Copy these three values:
   - Project URL
   - anon public key
   - service_role key

### Step 3: Set Up Database (5 minutes)
1. In Supabase, go to SQL Editor
2. New Query → Copy all from `docs/schema.sql` → Run
3. Wait for it to complete

### Step 4: Create Test Accounts (2 minutes)
1. In Supabase, go to Authentication → Users
2. Add user: `employee@company.com` / `employee123`
3. Add user: `admin@company.com` / `admin123`
  
### Step 5: Seed User Profiles (1 minute)
1. In Supabase SQL Editor
2. New Query → Copy all from `docs/seed.sql` → Run

### Step 6: Create Storage Bucket (2 minutes)
1. In Supabase, go to Storage
2. New Bucket → Name: `claim-images` → Create

### Step 7: Configure Environment (2 minutes)
1. In the project folder, create `.env.local`
2. Add these lines with your keys from Step 2:
```
NEXT_PUBLIC_SUPABASE_URL=your_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
```

### Step 8: Install & Run (3 minutes)
```bash
npm install
npm run dev
```

### Step 9: Test the App (5 minutes)
1. Open http://localhost:3000
2. Log in as `employee@company.com` / `employee123`
3. Upload an image → Extract text → Fill form → Submit
4. Log in as `admin@company.com` / `admin123`
5. Edit the claim → Change status → Save
6. Check employee's notifications

Done! The application is now running.

## Default Demo Accounts

| Role | Email | Password |
|------|-------|----------|
| Employee | employee@company.com | employee123 |
| Admin | admin@company.com | admin123 |

## Project Structure

```
src/
├── app/
│   ├── login/           # Login page
│   ├── dashboard/       # Dashboard layout
│   │   ├── employee/    # Employee dashboard
│   │   └── admin/       # Admin dashboard
│   ├── layout.tsx       # Root layout with AuthProvider
│   └── page.tsx         # Root page (redirects to login/dashboard)
├── contexts/
│   └── AuthContext.tsx  # Authentication context and hooks
├── lib/
│   ├── supabase.ts      # Supabase client initialization
│   └── db.ts            # Database functions and OCR
└── globals.css          # Tailwind styles

docs/
├── schema.sql           # Database schema and RLS policies
├── seed.sql             # Test data
├── SETUP.md             # Detailed setup guide
└── QUICKSTART.md        # This file
```

## Features Implemented

✅ Email/password authentication
✅ Role-based access control
✅ Image upload with preview
✅ OCR text extraction
✅ Claim submission form
✅ Claims history table
✅ Admin review spreadsheet
✅ Status updates with dropdown
✅ Real-time notifications
✅ CSV export
✅ Row-level security
✅ Responsive design
✅ Error handling

## Common Issues

### "Invalid API Key"
- Check your `.env.local` file
- Make sure you copied the correct keys from Supabase

### "User not found"
- Create the users in Supabase Authentication
- Run the seed.sql file to create profiles

### "OCR not working"
- Try with a clearer image
- Check browser console for errors
- First load is slow (downloads language pack)

### "Can't upload images"
- Create the `claim-images` bucket in Supabase Storage
- Make sure it's named exactly `claim-images`

## Next Steps

After testing:
1. Customize colors/branding in globals.css
2. Add more claim fields as needed
3. Set up email notifications (Supabase Edge Functions)
4. Deploy to Vercel or another platform
5. Configure production environment variables

## Support

- Supabase Docs: https://supabase.com/docs
- Next.js Docs: https://nextjs.org/docs
- Issues: Check the console (F12) for error messages
