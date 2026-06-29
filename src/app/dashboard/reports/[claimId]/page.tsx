import EmployeeDashboard from '@/app/dashboard/employee/page'

type ReportWorkspacePageProps = {
  params: Promise<{
    claimId: string
  }>
}

export default async function ReportWorkspacePage({
  params,
}: ReportWorkspacePageProps) {
  const { claimId } = await params

  return <EmployeeDashboard initialReportId={claimId} />
}
