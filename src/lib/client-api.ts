'use client'

/** Reads the shared error envelope produced by `src/lib/api.ts`. */
export type ApiErrorShape = {
  error: { code: string; message: string; fields?: Record<string, string> }
}

/**
 * Calls a JSON API endpoint and normalises every failure into a thrown
 * `ApiRequestError`, so callers only ever need one try/catch.
 *
 * A non-JSON response (a proxy error page, a hard 500 from the platform) is turned
 * into a real error rather than being parsed into nonsense.
 */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message)
    this.name = 'ApiRequestError'
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
    // Session state lives in an httpOnly cookie, so it must ride along.
    credentials: 'same-origin',
    cache: 'no-store',
  })

  const text = await response.text()
  let payload: unknown = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = null
    }
  }

  if (!response.ok) {
    const shape = payload as ApiErrorShape | null
    throw new ApiRequestError(
      response.status,
      shape?.error?.code ?? 'UNKNOWN',
      shape?.error?.message ?? 'Something went wrong. Please try again.',
      shape?.error?.fields,
    )
  }

  return payload as T
}

/** Serialises a body for `apiFetch`. */
export function jsonBody(data: unknown): Pick<RequestInit, 'body'> {
  return { body: JSON.stringify(data) }
}
