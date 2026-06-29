-- Create user_profiles table
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID NOT NULL PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('employee', 'super_admin')),
  employee_id TEXT UNIQUE,
  department TEXT,
  created_at TIMESTAMP DEFAULT NOW() ,
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_department_assignments (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  department TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(user_id, department)
);

-- Create claims table
CREATE TABLE IF NOT EXISTS public.claim_groups (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  claim_id TEXT UNIQUE NOT NULL,
  employee_id TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  employee_email TEXT NOT NULL,
  department TEXT NOT NULL,
  report_name TEXT,
  report_purpose TEXT,
  report_status TEXT DEFAULT 'draft' CHECK (
    report_status IN (
      'draft',
      'submitted'
    )
  ),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.claim_approval_flows (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  source_department TEXT NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  configured_by_email TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.claim_approval_flow_steps (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  flow_id UUID NOT NULL REFERENCES public.claim_approval_flows(id) ON DELETE CASCADE,
  step_order INTEGER NOT NULL,
  approver_email TEXT NOT NULL,
  approver_department TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(flow_id, step_order)
);

CREATE TABLE IF NOT EXISTS public.claims (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  claim_group_id UUID NOT NULL REFERENCES public.claim_groups(id) ON DELETE CASCADE,
  claim_id TEXT NOT NULL,
  claim_item_number INTEGER NOT NULL DEFAULT 1,
  employee_id TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  employee_email TEXT NOT NULL,
  department TEXT NOT NULL,
  phone TEXT,
  claim_title TEXT,
  claim_type TEXT,
  claim_date DATE,
  amount DECIMAL(10, 2),
  date_submitted TIMESTAMP DEFAULT NOW(),
  image_url TEXT,
  raw_extracted_text TEXT,
  approval_flow_id UUID REFERENCES public.claim_approval_flows(id) ON DELETE SET NULL,
  current_approval_step INTEGER,
  current_approver_email TEXT,
  current_approver_department TEXT,
  status TEXT DEFAULT 'Pending Approval' CHECK (
    status IN (
      'Pending Approval',
      'Approved',
      'Rejected'
    )
  ),
  rejection_reason TEXT,
  notified BOOLEAN DEFAULT FALSE,
  reviewed_by TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.claim_drafts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  claim_group_id UUID REFERENCES public.claim_groups(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  employee_email TEXT NOT NULL,
  department TEXT NOT NULL,
  phone TEXT NOT NULL,
  claim_title TEXT NOT NULL,
  claim_type TEXT NOT NULL,
  claim_date_text TEXT NOT NULL,
  amount DECIMAL(10, 2) NOT NULL,
  image_url TEXT NOT NULL,
  raw_extracted_text TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Create notifications table
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'claim_status',
  claim_id TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Create indexes
CREATE INDEX IF NOT EXISTS idx_user_department_assignments_user_id ON public.user_department_assignments(user_id);
CREATE INDEX IF NOT EXISTS idx_user_department_assignments_department ON public.user_department_assignments(department);
CREATE INDEX IF NOT EXISTS idx_claim_groups_employee_email ON public.claim_groups(employee_email);
CREATE INDEX IF NOT EXISTS idx_claim_groups_department ON public.claim_groups(department);
CREATE INDEX IF NOT EXISTS idx_claim_groups_updated_at ON public.claim_groups(updated_at);
CREATE INDEX IF NOT EXISTS idx_claim_groups_report_status ON public.claim_groups(report_status);
CREATE INDEX IF NOT EXISTS idx_claim_groups_report_name ON public.claim_groups(report_name);
CREATE INDEX IF NOT EXISTS idx_claim_approval_flows_source_department ON public.claim_approval_flows(source_department);
CREATE INDEX IF NOT EXISTS idx_claim_approval_flows_is_active ON public.claim_approval_flows(is_active);
CREATE UNIQUE INDEX IF NOT EXISTS idx_claim_approval_flows_active_department
  ON public.claim_approval_flows(source_department)
  WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_claim_approval_flow_steps_flow_id ON public.claim_approval_flow_steps(flow_id);
CREATE INDEX IF NOT EXISTS idx_claim_approval_flow_steps_approver_email ON public.claim_approval_flow_steps(approver_email);
CREATE INDEX IF NOT EXISTS idx_claims_employee_email ON public.claims(employee_email);
CREATE INDEX IF NOT EXISTS idx_claims_department ON public.claims(department);
CREATE INDEX IF NOT EXISTS idx_claims_claim_group_id ON public.claims(claim_group_id);
CREATE INDEX IF NOT EXISTS idx_claims_claim_id ON public.claims(claim_id);
CREATE INDEX IF NOT EXISTS idx_claims_claim_title ON public.claims(claim_title);
CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_claim_id_item_number ON public.claims(claim_id, claim_item_number);
CREATE INDEX IF NOT EXISTS idx_claims_approval_flow_id ON public.claims(approval_flow_id);
CREATE INDEX IF NOT EXISTS idx_claims_current_approver_email ON public.claims(current_approver_email);
CREATE INDEX IF NOT EXISTS idx_claims_current_approver_department ON public.claims(current_approver_department);
CREATE INDEX IF NOT EXISTS idx_claims_status ON public.claims(status);
CREATE INDEX IF NOT EXISTS idx_claims_date_submitted ON public.claims(date_submitted);
CREATE INDEX IF NOT EXISTS idx_claim_drafts_employee_email ON public.claim_drafts(employee_email);
CREATE INDEX IF NOT EXISTS idx_claim_drafts_department ON public.claim_drafts(department);
CREATE INDEX IF NOT EXISTS idx_claim_drafts_created_at ON public.claim_drafts(created_at);
CREATE INDEX IF NOT EXISTS idx_claim_drafts_claim_group_id ON public.claim_drafts(claim_group_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON public.notifications(created_at);

-- Enable Row Level Security
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_department_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_approval_flows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_approval_flow_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Create RLS Policies for user_profiles
CREATE POLICY "Users can view their own profile" 
  ON public.user_profiles 
  FOR SELECT 
  USING (auth.uid() = id);
  
CREATE POLICY "Users can update their own profile" 
  ON public.user_profiles 
  FOR UPDATE 
  USING (auth.uid() = id);

CREATE POLICY "Users can view their own department assignments"
  ON public.user_department_assignments
  FOR SELECT
  USING (auth.uid() = user_id);

-- Create RLS Policies for claims
CREATE POLICY "Assigned users can view department claim groups"
  ON public.claim_groups
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.user_department_assignments
      WHERE user_department_assignments.user_id = auth.uid()
        AND user_department_assignments.department = claim_groups.department
    )
  );

CREATE POLICY "Assigned users can view claim approval flows"
  ON public.claim_approval_flows
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.user_department_assignments
      WHERE user_department_assignments.user_id = auth.uid()
        AND user_department_assignments.department = claim_approval_flows.source_department
    )
  );

CREATE POLICY "Assigned users can view claim approval flow steps"
  ON public.claim_approval_flow_steps
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.claim_approval_flows
      JOIN public.user_department_assignments
        ON user_department_assignments.department = claim_approval_flows.source_department
      WHERE claim_approval_flows.id = claim_approval_flow_steps.flow_id
        AND user_department_assignments.user_id = auth.uid()
    )
  );

CREATE POLICY "Assigned users can view department claims" 
  ON public.claims 
  FOR SELECT 
  USING (
    EXISTS (
      SELECT 1 FROM public.user_department_assignments 
      WHERE user_department_assignments.user_id = auth.uid()
        AND user_department_assignments.department = claims.department
    )
  );

CREATE POLICY "Current approvers can view routed claims"
  ON public.claims
  FOR SELECT
  USING (
    lower(coalesce(auth.jwt() ->> 'email', '')) = lower(claims.current_approver_email)
  );

CREATE POLICY "Employees can insert department claims" 
  ON public.claims 
  FOR INSERT 
  WITH CHECK (
    auth.uid() IN (
      SELECT id FROM public.user_profiles 
      WHERE email = claims.employee_email
    )
    AND EXISTS (
      SELECT 1 FROM public.user_department_assignments
      WHERE user_department_assignments.user_id = auth.uid()
        AND user_department_assignments.department = claims.department
    )
  );

CREATE POLICY "Employees can view their own claim drafts"
  ON public.claim_drafts
  FOR SELECT
  USING (
    auth.uid() IN (
      SELECT id FROM public.user_profiles
      WHERE email = claim_drafts.employee_email
    )
  );

CREATE POLICY "Employees can insert their own claim drafts"
  ON public.claim_drafts
  FOR INSERT
  WITH CHECK (
    auth.uid() IN (
      SELECT id FROM public.user_profiles
      WHERE email = claim_drafts.employee_email
    )
  );

CREATE POLICY "Employees can delete their own claim drafts"
  ON public.claim_drafts
  FOR DELETE
  USING (
    auth.uid() IN (
      SELECT id FROM public.user_profiles
      WHERE email = claim_drafts.employee_email
    )
  );

-- Create RLS Policies for notifications
CREATE POLICY "Users can view their own notifications" 
  ON public.notifications 
  FOR SELECT 
  USING (auth.uid() = user_id);

CREATE POLICY "System can insert notifications" 
  ON public.notifications 
  FOR INSERT 
  WITH CHECK (true);

CREATE POLICY "Users can update their own notifications" 
  ON public.notifications 
  FOR UPDATE 
  USING (auth.uid() = user_id);
