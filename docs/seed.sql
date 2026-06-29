-- Seed data for testing
-- NOTE: Run the schema.sql first before running this file

-- Insert test user profiles (must have corresponding auth.users entries)
-- These are created through Supabase Auth UI or API, then profiles are inserted

-- For employee@company.com with password employee123
INSERT INTO public.user_profiles (email, name, role, employee_id, department)
VALUES ('employee@company.com', 'John Employee', 'employee', 'EMP001', 'Sales')
ON CONFLICT (email) DO NOTHING;

-- For admin@company.com with password admin123
INSERT INTO public.user_profiles (email, name, role, department)
VALUES ('admin@company.com', 'Admin User', 'super_admin', 'Admin & Management')
ON CONFLICT (email) DO NOTHING;

-- Sample claim data
INSERT INTO public.claims (
  claim_id, 
  employee_id, 
  employee_name, 
  employee_email, 
  phone, 
  claim_date, 
  amount, 
  status
)
VALUES (
  'CLM-001',
  'EMP001',
  'John Employee',
  'employee@company.com',
  '555-1234',
  '2026-04-10',
  1500.00,
  'Pending'
)
ON CONFLICT (claim_id) DO NOTHING;
