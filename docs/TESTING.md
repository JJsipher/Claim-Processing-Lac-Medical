# Claim Processing System - Testing Guide

## Pre-Testing Checklist

Before running tests, ensure:
- [ ] Supabase project created
- [ ] Database schema imported (docs/schema.sql)
- [ ] Test accounts created (employee@company.com, admin@company.com)
- [ ] User profiles seeded (docs/seed.sql)
- [ ] Storage bucket created (claim-images)
- [ ] Environment variables configured (.env.local)
- [ ] Dependencies installed (`npm install`)
- [ ] Development server running (`npm run dev`)

## Quick Start Test (5 minutes)

### 1. Open Application
1. Open http://localhost:3000 in your browser
2. You should see the login page with demo credentials shown
3. **Expected**: Login page with styled form

### 2. Test Employee Login
1. Email: `employee@company.com`
2. Password: `employee123`
3. Click "Sign In"
4. **Expected**: Redirected to employee dashboard

### 3. Verify Employee Dashboard
1. You should see: "Employee Dashboard" header
2. Bell icon in top right (no notifications yet)
3. "Submit a New Claim" form
4. "My Claims" section below
5. **Expected**: All sections visible and responsive

## Full Test Suite

### Test 1: Authentication (10 minutes)

#### 1.1 Login as Employee
- [ ] Navigate to /login
- [ ] Enter: `employee@company.com` / `employee123`
- [ ] Click "Sign In"
- [ ] Verify: Redirected to /dashboard/employee
- [ ] Verify: "John Employee (employee)" shown in header
- [ ] Expected Status: ✓ PASS

#### 1.2 Sign Out
- [ ] Click "Sign Out" button
- [ ] Verify: Redirected to /login
- [ ] Verify: Session cleared
- [ ] Expected Status: ✓ PASS

#### 1.3 Login as Admin
- [ ] Navigate to /login
- [ ] Enter: `admin@company.com` / `admin123`
- [ ] Click "Sign In"
- [ ] Verify: Redirected to /dashboard/admin
- [ ] Verify: "Admin User (super_admin)" shown in header
- [ ] Expected Status: ✓ PASS

#### 1.4 Session Persistence
- [ ] Log in as employee
- [ ] Refresh page (F5)
- [ ] Verify: Still logged in, page loads correctly
- [ ] Expected Status: ✓ PASS

#### 1.5 Protected Routes
- [ ] Log out
- [ ] Try accessing /dashboard/employee directly
- [ ] Verify: Redirected to /login
- [ ] Expected Status: ✓ PASS

### Test 2: Image Upload & OCR (15 minutes)

#### 2.1 Upload Image (No Text)
- [ ] As employee, go to "Submit a New Claim"
- [ ] Click upload area
- [ ] Select a blank image (solid color)
- [ ] Click "Extract Text (OCR)"
- [ ] Verify: Message about no text found (graceful error)
- [ ] Expected Status: ✓ PASS or ⚠ GRACEFUL ERROR

#### 2.2 Upload Image with Text
- [ ] Take a screenshot with text visible, or use a sample image
- [ ] Click upload area
- [ ] Select image file
- [ ] Verify: Image preview displayed
- [ ] Click "Extract Text (OCR)"
- [ ] Verify: Extracted text appears in textarea (may take 5-10 seconds)
- [ ] Verify: Text accuracy is reasonable
- [ ] Expected Status: ✓ PASS

#### 2.3 Image Preview
- [ ] Verify: Image displays as preview before extraction
- [ ] Verify: Image size is reasonable (not too large)
- [ ] Verify: Image quality is visible
- [ ] Expected Status: ✓ PASS

### Test 3: Claim Submission (10 minutes)

#### 3.1 Submit Valid Claim
- [ ] Extract text from image
- [ ] Fill in all fields:
  - [ ] Full Name: "John Employee" (or different name)
  - [ ] Phone: "555-1234"
  - [ ] Claim Date: Select a date
  - [ ] Amount: "1500.00"
- [ ] Click "Submit Claim"
- [ ] Verify: Success message displayed
- [ ] Verify: Form clears after 2 seconds
- [ ] Verify: Claim appears in "My Claims" table
- [ ] Expected Status: ✓ PASS

#### 3.2 Verify Claim Data
- [ ] Look at new claim in "My Claims" table
- [ ] Verify: Claim ID (format: CLM-XXX)
- [ ] Verify: Date Submitted (today's date)
- [ ] Verify: Amount matches
- [ ] Verify: Status is "Pending"
- [ ] Expected Status: ✓ PASS

#### 3.3 Submit Without Required Fields
- [ ] Try uploading image and clicking submit without filling form
- [ ] Verify: Error message "All fields are required"
- [ ] Expected Status: ✓ PASS

### Test 4: Admin Dashboard (15 minutes)

#### 4.1 View All Claims
- [ ] Log in as `admin@company.com` / `admin123`
- [ ] Verify: Admin dashboard loads
- [ ] Verify: Table shows all claims (from all employees)
- [ ] Verify: At least one claim from previous test visible
- [ ] Verify: Columns: Claim ID, Employee Name, Email, Phone, Claim Date, Amount, Date Submitted, Status, Rejection Reason, Notified, Action
- [ ] Expected Status: ✓ PASS

#### 4.2 Filter by Status
- [ ] Filter "Status" dropdown: Select "Pending"
- [ ] Verify: Table shows only Pending claims
- [ ] Filter "Status" dropdown: Select "Approved"
- [ ] Verify: Table is empty (no approved claims yet)
- [ ] Filter "Status" dropdown: Select "All Statuses"
- [ ] Verify: All claims visible again
- [ ] Expected Status: ✓ PASS

#### 4.3 Filter by Email
- [ ] In "Filter by Employee Email" field, enter: "emp"
- [ ] Verify: Table filters to matching emails
- [ ] Clear field
- [ ] Verify: All claims visible again
- [ ] Expected Status: ✓ PASS

#### 4.4 Update Claim Status
- [ ] Find a Pending claim from your earlier submission
- [ ] Click "Edit" button on that row
- [ ] Verify: Status dropdown becomes editable
- [ ] Verify: Rejection Reason field appears
- [ ] Change status to "Approved"
- [ ] Click "Save"
- [ ] Verify: Update successful (no error)
- [ ] Verify: Status changed to "Approved"
- [ ] Verify: Notified marked as "✓"
- [ ] Expected Status: ✓ PASS

#### 4.5 Reject Claim with Reason
- [ ] Create another test claim (as employee)
- [ ] Return to admin dashboard
- [ ] Click "Edit" on new claim
- [ ] Change status to "Rejected"
- [ ] Enter reason: "Missing required documentation"
- [ ] Click "Save"
- [ ] Verify: Reason saved and displayed
- [ ] Verify: Status shows "Rejected"
- [ ] Expected Status: ✓ PASS

#### 4.6 CSV Export
- [ ] Click "Export CSV" button
- [ ] Verify: File downloads (claim-export-YYYY-MM-DD.csv)
- [ ] Open CSV file in text editor or Excel
- [ ] Verify: Headers match expected columns
- [ ] Verify: All visible claims are included
- [ ] Verify: Data is properly quoted
- [ ] Expected Status: ✓ PASS

### Test 5: Real-time Notifications (10 minutes)

#### 5.1 Setup for Notification Test
- [ ] Open two browser windows/tabs:
  - [ ] Tab 1: Employee dashboard (employee@company.com logged in)
  - [ ] Tab 2: Admin dashboard (admin@company.com logged in)
- [ ] In employee tab, look at My Claims
- [ ] Find a Pending claim (create one if needed)
- [ ] Verify: Bell icon shows "0" or no notifications

#### 5.2 Trigger Notification
- [ ] In admin tab, click "Edit" on the employee's Pending claim
- [ ] Change status to "Approved"
- [ ] Click "Save"
- [ ] Verify: No errors in admin tab
- [ ] **Immediately check employee tab**
- [ ] Verify: Bell icon now shows "1" (unread notification)
- [ ] Expected Status: ✓ PASS (if instant) or ⚠ (if takes a few seconds)

#### 5.3 View Notification
- [ ] In employee tab, click bell icon
- [ ] Verify: Notification dropdown opens
- [ ] Verify: Message visible: "Your claim CLM-XXX has been Approved"
- [ ] Click on notification
- [ ] Verify: Notification count decrements
- [ ] Verify: Notification is marked as read
- [ ] Expected Status: ✓ PASS

#### 5.4 Notification Persistence
- [ ] Refresh employee page
- [ ] Verify: Notification still appears (in database)
- [ ] Verify: It's marked as read (no highlight)
- [ ] Expected Status: ✓ PASS

#### 5.5 Rejection Notification
- [ ] In admin tab, create another test claim edit
- [ ] Change status to "Rejected"
- [ ] Add rejection reason: "Insufficient documentation"
- [ ] Save
- [ ] In employee tab, check notification
- [ ] Verify: Message includes: "Your claim CLM-XXX has been Rejected with reason: Insufficient documentation"
- [ ] Expected Status: ✓ PASS

### Test 6: Data Persistence (5 minutes)

#### 6.1 Claims Saved in Database
- [ ] As admin, view all claims
- [ ] Note a claim ID
- [ ] Log out
- [ ] Log in as different user
- [ ] Log in as admin again
- [ ] Verify: Same claim still visible
- [ ] Verify: Status and rejection reason preserved
- [ ] Expected Status: ✓ PASS

#### 6.2 Employee Cannot See Other's Claims
- [ ] Log in as employee@company.com
- [ ] Go to "My Claims"
- [ ] Verify: Only YOUR claims visible
- [ ] Verify: Cannot see admin@company.com's claims
- [ ] Expected Status: ✓ PASS

#### 6.3 Multiple Submissions
- [ ] As employee, submit 3 different claims
- [ ] Verify: All 3 visible in "My Claims"
- [ ] Verify: All have different Claim IDs
- [ ] Verify: All have correct dates/amounts
- [ ] Expected Status: ✓ PASS

### Test 7: Error Handling (10 minutes)

#### 7.1 Invalid Login
- [ ] Try login with wrong password
- [ ] Verify: Error message displayed
- [ ] Verify: Not redirected to dashboard
- [ ] Expected Status: ✓ PASS

#### 7.2 Network Error Simulation
- [ ] Open browser DevTools (F12)
- [ ] Go to Network tab
- [ ] Set throttling to "Offline"
- [ ] Try to load page
- [ ] Verify: Appropriate error handling
- [ ] Set throttling back to normal
- [ ] Expected Status: ✓ PASS or ⚠ (depends on specific error)

#### 7.3 OCR Timeout
- [ ] Upload a very complex image
- [ ] Click extract
- [ ] Monitor time taken
- [ ] If takes > 30 seconds, cancel
- [ ] Verify: No browser crash
- [ ] Expected Status: ✓ PASS

### Test 8: Responsive Design (5 minutes)

#### 8.1 Mobile View
- [ ] Open browser DevTools (F12)
- [ ] Toggle device toolbar (Ctrl+Shift+M)
- [ ] Select iPhone 12
- [ ] Verify: Login page responsive
- [ ] Verify: Dashboard responsive
- [ ] Verify: Table scrollable on mobile
- [ ] Verify: Buttons accessible
- [ ] Expected Status: ✓ PASS

#### 8.2 Tablet View
- [ ] Select iPad Pro
- [ ] Verify: Layout works well
- [ ] Verify: All features accessible
- [ ] Expected Status: ✓ PASS

#### 8.3 Desktop View
- [ ] Return to normal view
- [ ] Resize window to different widths
- [ ] Verify: Layout adapts
- [ ] Expected Status: ✓ PASS

## Test Results Summary

Create a test report:

```
Date: ________________
Tester: _______________
Environment: Windows / macOS / Linux
Browser: Chrome / Firefox / Safari / Edge

TEST RESULTS:
┌────────────────────────────────────────────┬────────┐
│ Test Name                                  │ Result │
├────────────────────────────────────────────┼────────┤
│ 1. Authentication                          │ ✓ PASS │
│ 2. Image Upload & OCR                      │ ✓ PASS │
│ 3. Claim Submission                        │ ✓ PASS │
│ 4. Admin Dashboard                         │ ✓ PASS │
│ 5. Real-time Notifications                 │ ✓ PASS │
│ 6. Data Persistence                        │ ✓ PASS │
│ 7. Error Handling                          │ ✓ PASS │
│ 8. Responsive Design                       │ ✓ PASS │
└────────────────────────────────────────────┴────────┘

ISSUES FOUND:
[List any issues encountered]

NOTES:
[Any observations or comments]
```

## Known Limitations & Considerations

1. **OCR Accuracy**: Text extraction quality depends on image clarity
2. **First OCR Load**: Downloads language pack (~150MB), takes longer
3. **Real-time Notifications**: Requires Realtime enabled in Supabase
4. **Storage Bucket**: Must be created manually in Supabase UI
5. **File Size**: Large images may take longer to process

## Debugging Tips

### If Tests Fail

1. **Check Browser Console (F12)**
   - Look for red error messages
   - Check Network tab for API failures

2. **Check Supabase Logs**
   - Go to Supabase Dashboard
   - Check Auth logs for login issues
   - Check Database logs for query errors
   - Check Storage logs for upload issues

3. **Verify Environment Variables**
   - Ensure .env.local has correct values
   - Restart dev server after changes

4. **Test Database Directly**
   - Go to Supabase SQL Editor
   - Run: `SELECT * FROM public.user_profiles;`
   - Verify test accounts exist

5. **Check RLS Policies**
   - Go to Supabase Database editor
   - Check that RLS is enabled on tables
   - Verify policies are correct

## Performance Baselines

Target performance metrics:
- Page load: < 2 seconds
- Login: < 1 second
- OCR extraction: 3-10 seconds (first load may be slower)
- Notification delivery: < 500ms
- CSV export: < 5 seconds (for 100+ claims)

## Test Environment Requirements

- **Browser**: Chrome, Firefox, Safari, or Edge (latest version)
- **Network**: Stable internet connection (OCR downloads files)
- **Storage**: ~500MB free (for node_modules, .next cache)
- **RAM**: 2GB minimum for dev server

---

Good luck with testing! If all tests pass, your system is ready for use.
