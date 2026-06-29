import { createClient } from '@supabase/supabase-js'
import { supabaseServer } from '@/lib/supabase'

const bucketName = 'claim-images'

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message) {
    return error.message
  }

  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message.length > 0) {
      return message
    }
  }

  return fallback
}

const getAccessToken = (authorizationHeader: string | null) => {
  if (!authorizationHeader?.startsWith('Bearer ')) {
    return null
  }

  return authorizationHeader.slice('Bearer '.length).trim() || null
}

const sanitizeFileName = (name: string) =>
  name
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')

export async function POST(request: Request) {
  try {
    const accessToken = getAccessToken(request.headers.get('authorization'))

    if (!accessToken) {
      return Response.json({ error: 'Missing authorization token.' }, { status: 401 })
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error('Supabase environment variables are not configured correctly.')
    }

    const authClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const {
      data: { user },
      error: authError,
    } = await authClient.auth.getUser(accessToken)

    if (authError || !user?.email) {
      return Response.json({ error: 'Your session is invalid or expired.' }, { status: 401 })
    }

    const formData = await request.formData()
    const file = formData.get('file')

    if (!(file instanceof File)) {
      return Response.json({ error: 'No image file was attached.' }, { status: 400 })
    }

    const fileName = sanitizeFileName(file.name || 'claim-image')
    const storagePath = `${user.email}/${Date.now()}-${fileName || 'claim-image'}`
    const fileBuffer = Buffer.from(await file.arrayBuffer())
    const adminClient = supabaseServer()

    const uploadFile = async () =>
      adminClient.storage.from(bucketName).upload(storagePath, fileBuffer, {
        cacheControl: '3600',
        upsert: false,
        contentType: file.type || 'application/octet-stream',
      })

    let { error: uploadError } = await uploadFile()

    if (uploadError && uploadError.message.toLowerCase().includes('bucket not found')) {
      const { error: createBucketError } = await adminClient.storage.createBucket(bucketName, {
        public: false,
      })

      if (
        createBucketError &&
        !createBucketError.message.toLowerCase().includes('already exists')
      ) {
        throw createBucketError
      }

      const retryResult = await uploadFile()
      uploadError = retryResult.error
    }

    if (uploadError) {
      throw uploadError
    }

    return Response.json({
      path: storagePath,
      imageUrl: storagePath,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to upload the claim image.') },
      { status: 500 }
    )
  }
}
