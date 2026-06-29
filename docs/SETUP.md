# Claim Processing System - Complete Setup Guide

This guide will walk you through setting up the Claim Processing System from scratch.

## Step 1: Create Supabase Project

1. Go to https://supabase.com
2. Click "Start your project"
3. Sign up or log in to your account
4. Create a new organization (if needed) and project
5. Choose a project name (e.g., "claim-processing")
6. Choose a strong database password
7. Wait for your project to be created (usually 1-2 minutes)

## Step 2: Create Storage Bucket

1. In your Supabase project dashboard, go to **Storage** from the left sidebar
2. Click **Create a new bucket**
3. Name it: `claim-images`
4. Keep it as "Private" for security
5. Click **Create bucket**

## Step 3: Run Database Schema

1. Go to **SQL Editor** in the left sidebar
2. Click **New query**
3. Open the file `docs/schema.sql` in the project folder
4. Copy all the SQL code
5. Paste it into the SQL editor
6. Click **Run** or press Ctrl+Enter
7. Wait for all commands to execute successfully

You should see all tables and policies created without errors.

## Step 4: Create Test User Accounts

### Create Employee Account

1. In your Supabase project, go to **Authentication** > **Users**
2. Click **Add user**
3. Fill in:
   - Email: `employee@company.com`
   - Password: `employee123`
   - Confirm Password: `employee123`
4. Click **Save user**
5. Wait for the user to be created

### Create Admin Account

1. Click **Add user** again
2. Fill in:
   - Email: `admin@company.com`
   - Password: `admin123`
   - Confirm Password: `admin123`
3. Click **Save user**
4. Wait for the user to be created

## Step 5: Create User Profiles

Now you need to create the corresponding user profiles in the database.

1. Go to **SQL Editor**
2. Click **New query**
3. Open the file `docs/seed.sql`
4. Copy all the SQL code
5. Paste it into the SQL editor
6. Click **Run**

This will create the user profiles with the correct roles (employee and super_admin).

## Step 6: Get API Keys

1. In your Supabase project, go to **Settings** > **API**
2. Under "Project API keys", you'll see:
   - **Project URL**: Copy this
   - **anon public key**: Copy this
   - **service_role key**: Copy this (keep it secret!)
3. You'll need these in the next step

## Step 7: Configure Environment Variables

1. Navigate to the project folder in your terminal
2. Create a file named `.env.local` in the root folder (if it doesn't exist)
3. Create a Mistral API key from https://console.mistral.ai/api-keys
4. Add these lines with your actual keys:

```
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key-here
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key-here
MISTRAL_API_KEY=your-mistral-api-key-here
```

Example (with fake keys):
```
NEXT_PUBLIC_SUPABASE_URL=https://abcdefghijk.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
MISTRAL_API_KEY=sk_live_example_key
```

4. In Supabase, open **Authentication** > **URL Configuration** and allow these redirects:
   - `http://localhost:3000/login`
   - `http://localhost:3000/reset-password`
5. Add your production `/login` and `/reset-password` URLs there too when you deploy.
6. If you want Google sign-in, open **Authentication** > **Providers** > **Google**, enable the provider, and add your Google OAuth client ID and secret there.

## Step 8: Install Dependencies

Open your terminal in the project folder and run:

```bash
npm install
```

This will install all required packages including:
- Next.js
- React
- Supabase client
- Mistral OCR integration
- And other utilities 

## Step 9: Run the Application

In your terminal, run:

```bash
npm run dev
```

You should see output like:
```
> claim-processing@0.1.0 dev
> next dev

  ▲ Next.js 14.x.x
  - Local:        http://localhost:3000
  - Environments: .env.local
```

## Step 10: Access the Application

1. Open your browser
2. Go to http://localhost:3000
3. You should be redirected to the login page
4. Log in with one of the test accounts:
   - **Employee**: employee@company.com / employee123
   - **Admin**: admin@company.com / admin123

## First Time Testing

### Test as Employee

1. Log in with `employee@company.com` / `employee123`
2. You'll see the Employee Dashboard
3. Try uploading a claim image:
   - Take a screenshot of text or use a sample image
   - Click the upload area
   - Select your image
   - Click "Extract Text (OCR)"
   - Wait for text extraction
   - Fill in the form fields
   - Click "Submit Claim"
4. Your claim will appear in the "My Claims" table with status "Pending"

### Test as Admin

1. Log out by clicking "Sign Out"
2. Log in with `admin@company.com` / `admin123`
3. You'll see the Admin Dashboard
4. You should see the claim you just submitted
5. Click "Edit" on the claim
6. Change the status from "Pending" to "Approved"
7. Click "Save"
8. Switch back to the employee account and check notifications
   - You should see a notification that your claim was approved

## Troubleshooting

### "Failed to connect to Supabase"

**Solution**: Check your environment variables
- Make sure `.env.local` has the correct URL and keys
- Verify you copied the keys from the right place in Supabase
- Restart the development server (`npm run dev`)

### "User not found" on login

**Solution**: Create the user account
- Go to Supabase > Authentication > Users
- Make sure both test accounts are created
- Run the seed.sql file to create profiles

### Images not uploading

**Solution**: Create the storage bucket
- Go to Supabase > Storage
- Create a bucket named exactly `claim-images`
- Try uploading again

### OCR not working

**Solution**:
- Make sure the image has clear, readable text
- Try a different image
- Check browser console (F12) for error messages
- Confirm `MISTRAL_API_KEY` is set in `.env.local`
- Restart `npm run dev` after changing environment variables

### Notifications not appearing

**Solution**:
- Make sure you're using the admin account to update a claim
- The notification should appear immediately in the employee's bell icon
- Refresh the page if needed
- Check that the database update was successful (admin should see "notified" marked)

## Optional: Storage Bucket Permissions

If you want to allow public access to claim images (recommended for displaying them):

1. Go to **Storage** in Supabase
2. Click on **claim-images** bucket
3. Go to **Policies** tab
4. You can adjust permissions as needed

For production, consider:
- Using signed URLs instead of public access
- Adding file size limits
- Adding accepted file type validation

## Database Information

The system uses three main tables:

**user_profiles**: Stores user information
- id: User ID (from auth)
- email: Email address
- name: Full name
- role: 'employee' or 'super_admin'
- employee_id: Employee ID (for employees only)

**claims**: Stores submitted claims
- claim_id: Unique ID (CLM-001, CLM-002, etc.)
- employee_email: Email of who submitted it
- employee_name: Name of employee
- phone: Phone number
- claim_title: Short title entered by the employee
- claim_date: Date of claim
- amount: Claim amount
- date_submitted: When it was submitted
- image_url: URL of uploaded image
- raw_extracted_text: Text extracted by OCR
- status: Pending/Approved/Rejected
- rejection_reason: Why it was rejected (if applicable)
- notified: Whether employee was notified
- reviewed_by: Admin who reviewed it

**notifications**: Real-time notifications
- id: Notification ID
- user_id: Employee user ID
- claim_id: Which claim it's about
- message: The notification message
- is_read: Whether employee read it

## Advanced Configuration

### Disable Self-Registration

By default, anyone can create a Supabase account. To require admin-only account creation:

1. In Supabase, go to **Authentication** > **Policies**
2. Set "Enable email confirmations" to ON
3. Consider enabling additional auth methods

### Add More Employees

To add more employee accounts:

1. Create the user in Supabase Authentication
2. Add their profile via SQL:

```sql
INSERT INTO public.user_profiles (email, name, role, employee_id)
VALUES ('newemp@company.com', 'New Employee', 'employee', 'EMP002');
```

### Customize Claim ID Format

The claim ID format (CLM-001) is generated in `src/lib/db.ts`. To change it:

1. Edit the `generateClaimId` function
2. Change the format as needed
3. Restart the development server

## Support & Additional Resources

- **Supabase Docs**: https://supabase.com/docs
- **Next.js Docs**: https://nextjs.org/docs
- **Tailwind CSS**: https://tailwindcss.com/docs
- **Mistral OCR Docs**: https://docs.mistral.ai/capabilities/document_ai/basic_ocr/

## Next Steps

Once you have everything working:

1. Customize the styling (edit CSS in src/app/globals.css)
2. Add more form fields as needed
3. Implement additional claim types
4. Add email notifications (via Supabase Edge Functions)
5. Deploy to Vercel or your preferred platform
