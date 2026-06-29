import { createClient } from '@supabase/supabase-js'

export const runtime = 'nodejs'

type ClaimDocumentAnnotation = {
  full_name: string | null
  phone_number: string | null
  claim_date_text: string | null
  amount_claimed: number | null
  court_fee: number | null
  legal_representative_costs: number | null
  total_amount: number | null
  final_amount_for_submission: number | null
  notes: string | null
}

type MistralOcrPage = {
  markdown?: string | null
}

type MistralOcrResponse = {
  pages?: MistralOcrPage[]
  document_annotation?: string | null
}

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

const coerceNumber = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }

  if (typeof value !== 'string') {
    return null
  }

  const normalized = value
    .trim()
    .replace(/[, ]+/g, '')
    .replace(/[Oo]/g, '0')
    .replace(/[lI|]/g, '1')
    .replace(/[Ss]/g, '5')
    .replace(/[Bb]/g, '5')
    .replace(/[^0-9.-]/g, '')

  if (!normalized) {
    return null
  }

  const parsed = Number.parseFloat(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

const coerceString = (value: unknown) =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim() : null

const parseDocumentAnnotation = (annotation: string | null | undefined): ClaimDocumentAnnotation => {
  if (!annotation) {
    return {
      full_name: null,
      phone_number: null,
      claim_date_text: null,
      amount_claimed: null,
      court_fee: null,
      legal_representative_costs: null,
      total_amount: null,
      final_amount_for_submission: null,
      notes: null,
    }
  }

  try {
    const parsed = JSON.parse(annotation) as Record<string, unknown>

    return {
      full_name: coerceString(parsed.full_name),
      phone_number: coerceString(parsed.phone_number),
      claim_date_text: coerceString(parsed.claim_date_text),
      amount_claimed: coerceNumber(parsed.amount_claimed),
      court_fee: coerceNumber(parsed.court_fee),
      legal_representative_costs: coerceNumber(parsed.legal_representative_costs),
      total_amount: coerceNumber(parsed.total_amount),
      final_amount_for_submission: coerceNumber(parsed.final_amount_for_submission),
      notes: coerceString(parsed.notes),
    }
  } catch {
    return {
      full_name: null,
      phone_number: null,
      claim_date_text: null,
      amount_claimed: null,
      court_fee: null,
      legal_representative_costs: null,
      total_amount: null,
      final_amount_for_submission: null,
      notes: null,
    }
  }
}

const getFinalAmount = (annotation: ClaimDocumentAnnotation) => {
  if (annotation.final_amount_for_submission !== null) {
    return annotation.final_amount_for_submission
  }

  if (annotation.total_amount !== null) {
    return annotation.total_amount
  }

  if (annotation.amount_claimed !== null) {
    return annotation.amount_claimed
  }

  return null
}

const buildDataUrl = (file: File, buffer: Buffer) => {
  const mimeType = file.type || 'application/octet-stream'
  return `data:${mimeType};base64,${buffer.toString('base64')}`
}

const buildMistralDocument = (file: File, dataUrl: string) => {
  if (file.type === 'application/pdf') {
    return {
      type: 'document_url',
      document_url: dataUrl,
    }
  }

  return {
    type: 'image_url',
    image_url: dataUrl,
  }
}

const getMistralErrorMessage = (payload: unknown) => {
  if (typeof payload === 'object' && payload !== null) {
    if ('message' in payload && typeof (payload as { message?: unknown }).message === 'string') {
      return (payload as { message: string }).message
    }

    if ('error' in payload && typeof (payload as { error?: unknown }).error === 'string') {
      return (payload as { error: string }).error
    }
  }

  return null
}

const documentAnnotationPrompt = `
Return exactly one JSON object with these keys:
full_name, phone_number, claim_date_text, amount_claimed, court_fee, legal_representative_costs, total_amount, final_amount_for_submission, notes.

Rules:
- Use null when a field is missing or uncertain.
- All monetary values must be numbers only, with no currency symbols, commas, spaces, or text.
- For claim forms, read the summary table carefully, especially rows labeled "Amount claimed", "Court fee", "Legal representative's costs", and "Total amount".
- If OCR likely confused characters, correct obvious cases like O->0, l->1, B->5, S->5 when reading money.
- If total_amount is missing or clearly lower because OCR dropped a leading digit, and court_fee plus legal_representative_costs are zero or blank, use amount_claimed as final_amount_for_submission.
- notes should briefly explain the amount choice in one sentence or be null.
`.trim()

const claimDocumentAnnotationSchema = {
  type: 'json_schema',
  json_schema: {
    name: 'claim_document_annotation',
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        full_name: {
          type: ['string', 'null'],
          description: 'The claimant full name if visible in the document.',
        },
        phone_number: {
          type: ['string', 'null'],
          description: 'The claimant phone number if visible in the document.',
        },
        claim_date_text: {
          type: ['string', 'null'],
          description: 'The claim date exactly as written in the document, if visible.',
        },
        amount_claimed: {
          type: ['number', 'null'],
          description: 'The numeric value shown for Amount claimed.',
        },
        court_fee: {
          type: ['number', 'null'],
          description: 'The numeric value shown for Court fee.',
        },
        legal_representative_costs: {
          type: ['number', 'null'],
          description: "The numeric value shown for Legal representative's costs.",
        },
        total_amount: {
          type: ['number', 'null'],
          description: 'The numeric value shown for Total amount.',
        },
        final_amount_for_submission: {
          type: ['number', 'null'],
          description: 'The final amount to use for claim submission after reconciling the totals table.',
        },
        notes: {
          type: ['string', 'null'],
          description: 'A short explanation of how the final amount was chosen.',
        },
      },
      required: [
        'full_name',
        'phone_number',
        'claim_date_text',
        'amount_claimed',
        'court_fee',
        'legal_representative_costs',
        'total_amount',
        'final_amount_for_submission',
        'notes',
      ],
    },
  },
} as const

export async function POST(request: Request) {
  try {
    const accessToken = getAccessToken(request.headers.get('authorization'))

    if (!accessToken) {
      return Response.json({ error: 'Missing authorization token.' }, { status: 401 })
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    const mistralApiKey = process.env.MISTRAL_API_KEY

    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error('Supabase environment variables are not configured correctly.')
    }

    if (!mistralApiKey) {
      throw new Error('MISTRAL_API_KEY is not configured.')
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

    if (file.size === 0) {
      return Response.json({ error: 'The uploaded file is empty.' }, { status: 400 })
    }

    const fileBuffer = Buffer.from(await file.arrayBuffer())
    const dataUrl = buildDataUrl(file, fileBuffer)
    const mistralResponse = await fetch('https://api.mistral.ai/v1/ocr', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${mistralApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'mistral-ocr-latest',
        document: buildMistralDocument(file, dataUrl),
        table_format: 'html',
        confidence_scores_granularity: 'page',
        document_annotation_format: claimDocumentAnnotationSchema,
        document_annotation_prompt: documentAnnotationPrompt,
      }),
    })

    const mistralPayload = (await mistralResponse.json().catch(() => null)) as
      | MistralOcrResponse
      | {
          message?: string
          error?: string
        }
      | null

    if (!mistralResponse.ok || !mistralPayload) {
      throw new Error(
        getMistralErrorMessage(mistralPayload) ||
          `Mistral OCR request failed with status ${mistralResponse.status}.`
      )
    }

    const responsePayload = mistralPayload as MistralOcrResponse
    const text = responsePayload.pages
      ?.map((page) => page.markdown?.trim() || '')
      .filter(Boolean)
      .join('\n\n') || ''

    const annotation = parseDocumentAnnotation(responsePayload.document_annotation)
    const finalAmount = getFinalAmount(annotation)

    return Response.json({
      text,
      amount: finalAmount !== null ? finalAmount.toFixed(2) : '',
      fullName: annotation.full_name || '',
      phoneNumber: annotation.phone_number || '',
      claimDateText: annotation.claim_date_text || '',
      fields: annotation,
    })
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to extract text from the claim document.') },
      { status: 500 }
    )
  }
}
