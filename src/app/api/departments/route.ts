import { getDepartmentCatalogResponse } from '@/lib/server-departments'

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

export async function GET() {
  try {
    const result = await getDepartmentCatalogResponse()
    return Response.json(result)
  } catch (error) {
    return Response.json(
      { error: getErrorMessage(error, 'Failed to load departments.') },
      { status: 500 }
    )
  }
}
