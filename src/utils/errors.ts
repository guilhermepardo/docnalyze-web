import { isAxiosError } from 'axios'

/** A readable message from an API error: the first validation error, the API's message, or the request error. */
export function apiErrorMessage(e: unknown): string {
  if (isAxiosError<{ message?: string; errors?: Record<string, string[]> }>(e)) {
    const data = e.response?.data
    const firstFieldError = data?.errors ? Object.values(data.errors)[0]?.[0] : undefined
    return firstFieldError ?? data?.message ?? e.message
  }
  return e instanceof Error ? e.message : String(e)
}
