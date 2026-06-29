import AdminDashboard from '@/app/dashboard/admin/page'

type AdminReportReviewPageProps = {
  params: Promise<{
    claimId: string
  }>
}

export default async function AdminReportReviewPage({
  params,
}: AdminReportReviewPageProps) {
  const { claimId } = await params

  return <AdminDashboard initialReportId={claimId} />
}
