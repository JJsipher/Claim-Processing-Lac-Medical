# Claim Processing System - Implementation Notes

## Architecture Overview

The Claim Processing System is built with a modern stack:
- **Frontend**: Next.js 14+ with React and TypeScript
- **Styling**: Tailwind CSS
- **Backend/Database**: Supabase (PostgreSQL)
- **Authentication**: Supabase Auth
- **Storage**: Supabase Storage (for claim images)
- **Real-time**: Supabase Realtime (for notifications)
- **OCR**: Mistral OCR (server-side document extraction)

## Key Features & Implementation

### 1. Authentication System

**Files**: `src/contexts/AuthContext.tsx`, `src/lib/supabase.ts`

- Uses Supabase Auth with email/password method
- Context API for state management across the app
- Automatic session persistence using Supabase hooks
- Role-based routing to appropriate dashboards

**Key Components**:
- `AuthProvider`: Wraps entire app (in `src/app/layout.tsx`)
- `useAuth()`: Hook for accessing user info and auth methods
- Automatic redirect to login for unauthenticated users

### 2. Role-Based Access Control

**Database**: `user_profiles` table with role column

Two roles implemented:
- **employee**: Can submit claims, view their own claims, receive notifications
- **super_admin**: Can view all claims, update statuses, send notifications

**RLS Policies** (in `docs/schema.sql`):
- Each table has policies enforcing role-based access
- Employees can only see/edit their own claims
- Admins can see/edit all claims

### 3. Image Upload & Storage

**Files**: `src/app/dashboard/employee/page.tsx`, `src/lib/db.ts`

Process:
1. User selects image via file input
2. Image is displayed as preview using FileReader API
3. On "Extract Text", image is uploaded to Supabase Storage
4. Stored in `claim-images` bucket under employee email folder
5. Public URL is generated for use in notifications

**Error Handling**:
- Validates file exists before upload
- Checks for upload errors
- Handles missing bucket gracefully

### 4. OCR (Optical Character Recognition)

**Service**: Mistral OCR (via protected server route)

Process:
1. Accepts the uploaded image or PDF from the claim form
2. Sends the file to the protected `/api/ocr/mistral` route
3. Calls Mistral OCR with a JSON schema for structured extraction
4. Returns extracted text plus amount and field hints
5. Surfaces OCR errors as API responses back to the dashboard

**Important Notes**:
- Requires a valid `MISTRAL_API_KEY` on the server
- OCR runs through the server route instead of in the browser
- Requires image with readable text
- Handles errors gracefully with user-friendly messages

### 5. Claim Submission

**Workflow**:
1. Employee fills form with extracted data
2. Can edit all fields manually
3. Submits to database via `submitClaim()` function
4. Generates unique claim ID (CLM-001 format)
5. Stores with status "Pending"

**Data Stored**:
- Employee information (name, email, ID)
- Claim details (type, issue date, amount)
- Image and extracted text
- Timestamps and status

### 6. Admin Review Dashboard

**Features**:
- Displays all claims in editable table
- Filter by status or employee email
- Click "Edit" to modify claim
- Change status to Approved/Rejected
- Add rejection reason if needed
- Click "Save" to update

**On Status Update**:
1. Claim is updated in database
2. Notification created with message
3. Employee's notified flag marked as true
4. Real-time notification sent to employee

### 7. Real-time Notifications

**Technology**: Supabase Realtime subscriptions

**How It Works**:
1. Employee dashboard subscribes to notifications table
2. When admin updates a claim, notification is inserted
3. Subscription detects change immediately
4. Notification appears in bell icon
5. Unread count increments
6. Employee can click to expand and view
7. Clicking marks as read

**Implementation**:
```typescript
// In src/lib/db.ts
subscribeToNotifications(userId, (payload) => {
  // payload.new contains the new notification
  // Update local state to show notification
})
```

### 8. CSV Export

**Function**: `exportClaimsToCSV()` in `src/lib/db.ts`

Process:
1. Takes array of claims
2. Creates CSV headers
3. Maps claim data to rows
4. Joins with commas and quotes
5. Creates Blob and triggers download

**Columns**:
- Claim ID, Employee Name, Email, Phone
- Claim Date, Amount, Date Submitted
- Status, Rejection Reason, Notified

### 9. Database Schema

**Three Main Tables**:

**user_profiles**
- Linked to auth.users
- Stores role and employee info
- RLS ensures users see only their own

**claims**
- Main data table
- Contains all claim information
- Indexes on email, status, date for performance

**notifications**
- Stores real-time notifications
- Linked to user_profiles
- Deleted when user is deleted (CASCADE)

**RLS Policies**:
- SELECT: Employees see own claims, Admins see all
- INSERT: Only employees can insert their own
- UPDATE: Only admins can update
- Notifications: Users see their own

### 10. Error Handling

**Strategy**: Try-catch with user-friendly messages

**Areas Covered**:
- Authentication failures
- Database operations
- File uploads
- OCR extraction
- Real-time subscriptions

**User Experience**:
- Errors shown in red boxes
- Generic errors with "try again" message
- Specific errors for known issues
- Console logging for debugging

## Configuration

### Environment Variables

```
NEXT_PUBLIC_SUPABASE_URL
- Supabase project URL
- Public (visible in browser)

NEXT_PUBLIC_SUPABASE_ANON_KEY
- Supabase anonymous key
- Public (visible in browser)
- Limited permissions per RLS

SUPABASE_SERVICE_ROLE_KEY
- Supabase service role key
- Secret (never expose)
- Full database access
```

### Supabase Setup

**Storage Bucket**: `claim-images`
- Images organized by employee email
- Automatic public URLs for display
- Consider private bucket + signed URLs for production

**Realtime**: Must be enabled
- Settings > Realtime > Enable
- Subscriptions to tables/topics

**Authentication**: Email/Password
- Standard method for simplicity
- Can add OAuth, MagicLink, etc.

## Performance Considerations

1. **OCR Extraction**
   - Async operation (not blocking UI)
   - First call slower (language pack download)
   - Consider showing progress indicator

2. **Real-time Subscriptions**
   - Keeps connection open
   - Unsubscribe on unmount to prevent leaks
   - Clean up in useEffect return

3. **Database Queries**
   - Indexed on commonly filtered fields
   - Order by date for chronological display
   - Consider pagination for large claim counts

4. **Storage**
   - Images stored in subfolders by email
   - Consider image optimization
   - Implement cleanup for unused images

## Security Considerations

1. **Row Level Security**
   - Essential for data protection
   - Enforced at database level
   - Cannot be bypassed via API

2. **Service Role Key**
   - Should NOT be exposed in frontend
   - Only use in secure server-side operations
   - Regenerate if accidentally exposed

3. **Image URLs**
   - Currently public
   - For production, use signed URLs
   - Set expiration on URLs

4. **Input Validation**
   - Add validation before database insert
   - Sanitize rejection reasons
   - Check file types on upload

## Testing

### Test Scenarios

1. **Authentication**
   - Login with correct credentials ✓
   - Login with wrong password ✗
   - Session persistence after refresh ✓

2. **Employee Flow**
   - Upload image ✓
   - Extract text ✓
   - Submit claim ✓
   - View claims ✓
   - Receive notification ✓

3. **Admin Flow**
   - View all claims ✓
   - Filter by status ✓
   - Filter by email ✓
   - Update status ✓
   - Export CSV ✓

### Debug Tips

- Check browser Console (F12) for errors
- Check Supabase Logs for database issues
- Use Network tab to inspect API calls
- Check browser Storage for auth tokens

## Future Enhancements

1. **Email Notifications**
   - Send emails when claims are updated
   - Supabase Edge Functions

2. **Document Management**
   - Multiple files per claim
   - Detailed file tracking

3. **Advanced Filtering**
   - Date range filters
   - Amount range filters
   - Employee ID search

4. **Reporting**
   - Dashboard statistics
   - Approval rate analytics
   - Monthly summaries

5. **Audit Trail**
   - Track all changes
   - Who approved/rejected what
   - When changes occurred

6. **Mobile App**
   - React Native version
   - PWA functionality
   - Offline support

7. **Integration**
   - Slack notifications
   - Email reminders
   - API for external systems

## Maintenance

### Regular Tasks

- Monitor database size
- Clean up old notifications
- Archive completed claims
- Review and update RLS policies
- Check for security updates

### Backup Strategy

- Supabase provides automated backups
- Consider regular exports
- Test restore procedures

## Deployment

### Production Checklist

- [ ] Environment variables set correctly
- [ ] Database backups configured
- [ ] Storage bucket set to private
- [ ] RLS policies verified
- [ ] Error logging configured
- [ ] Performance monitoring enabled
- [ ] Rate limiting implemented
- [ ] Input validation added
- [ ] Security headers configured
- [ ] CDN for static assets configured

### Platforms Tested

- Vercel (recommended)
- Netlify
- Self-hosted Node.js

### Performance Targets

- Page load: < 2s
- OCR extraction: 3-10s (first load longer)
- Notification delivery: < 500ms
- Database queries: < 100ms

## Support & Debugging

### Common Issues & Solutions

See `docs/SETUP.md` for troubleshooting guide.

### Logging

- Client-side: Console logs + Error boundaries
- Server-side: Supabase SQL logs
- Real-time: Check connection status

### Monitoring

- Track failed operations
- Monitor API usage
- Check storage usage
- Monitor real-time connections

---

Last Updated: April 2026
Version: 1.0.0
