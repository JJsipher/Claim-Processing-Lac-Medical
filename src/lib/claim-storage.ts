import { supabaseServer } from './supabase'

const bucketName = 'claim-images'

const normalizeStoragePath = (value: string | null | undefined) => value?.trim() || ''

export const removeUnusedClaimImages = async ({
  storagePaths,
}: {
  storagePaths: Array<string | null | undefined>
}) => {
  const adminClient = supabaseServer()
  const uniquePaths = [...new Set(storagePaths.map((path) => normalizeStoragePath(path)).filter(Boolean))]

  if (uniquePaths.length === 0) {
    return
  }

  const removablePaths: string[] = []

  for (const storagePath of uniquePaths) {
    const [{ count: claimCount, error: claimError }, { count: draftCount, error: draftError }] =
      await Promise.all([
        adminClient
          .from('claims')
          .select('id', { count: 'exact', head: true })
          .eq('image_url', storagePath),
        adminClient
          .from('claim_drafts')
          .select('id', { count: 'exact', head: true })
          .eq('image_url', storagePath),
      ])

    if (claimError) {
      throw claimError
    }

    if (draftError) {
      throw draftError
    }

    if ((claimCount || 0) === 0 && (draftCount || 0) === 0) {
      removablePaths.push(storagePath)
    }
  }

  if (removablePaths.length === 0) {
    return
  }

  const { error: storageDeleteError } = await adminClient.storage.from(bucketName).remove(removablePaths)

  if (storageDeleteError) {
    throw storageDeleteError
  }
}
