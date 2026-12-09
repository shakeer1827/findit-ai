import { supabase } from './supabase'

const rawApiBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '')
const isLocalHostBrowser =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
const pointsToLocalhost = rawApiBase.includes('localhost') || rawApiBase.includes('127.0.0.1')

const API_BASE =
  !rawApiBase || rawApiBase === 'same-origin' || rawApiBase === '/' || (!isLocalHostBrowser && pointsToLocalhost)
    ? ''
    : rawApiBase

export class ApiError extends Error {
  status: number
  constructor(message: string, status = 500) {
    super(message)
    this.status = status
  }
}

// In-memory GET cache + in-flight request deduplication for snappy page switches
const _responseCache = new Map<string, { expiresAt: number; data: unknown }>()
const _inflightGets = new Map<string, Promise<unknown>>()

function getCacheTtl(path: string): number {
  if (path.startsWith('/api/categories') || path.startsWith('/api/institutions') || path.startsWith('/api/auth/capabilities')) {
    return 5 * 60 * 1000 // 5 minutes
  }
  if (path === '/api/notifications') return 20 * 1000 // 20 seconds
  if (path === '/api/dashboard/summary' || path.startsWith('/api/matching/')) return 10 * 1000 // 10 seconds
  return 0
}

export function clearApiCache(prefix?: string) {
  if (!prefix) {
    _responseCache.clear()
    return
  }
  for (const key of _responseCache.keys()) {
    if (key.startsWith(prefix)) _responseCache.delete(key)
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  if (!supabase) return {}
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  return token ? { Authorization: `Bearer {token}`.replace('{token}', token) } : {}
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  isFormData = false,
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase()
  const ttl = method === 'GET' ? getCacheTtl(path) : 0

  if (method === 'GET' && ttl > 0) {
    const cached = _responseCache.get(path)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T
    }
    const pending = _inflightGets.get(path)
    if (pending) return pending as Promise<T>
  }

  const run = (async () => {
    const authHeaders = await getAuthHeaders()
    const headers: Record<string, string> = {
      ...authHeaders,
      ...((options.headers as Record<string, string>) || {}),
    }
    if (!isFormData && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json'
    }

    let response: Response
    try {
      response = await fetch(`${API_BASE}${path}`, { ...options, headers })
    } catch {
      throw new ApiError(
        'Unable to reach the FindIt AI backend API. Verify the FastAPI server is running on ' + (API_BASE || window.location.origin),
        0,
      )
    }

    const contentType = response.headers.get('content-type') || ''
    const text = await response.text()
    let parsed: unknown = null
    if (text) {
      try {
        parsed = JSON.parse(text)
      } catch {
        if (response.ok && contentType.includes('text/html')) {
          throw new ApiError('Unexpected HTML response from API route. Please refresh or check backend routing.', 502)
        }
        parsed = text
      }
    }

    if (!response.ok) {
      const detail =
        typeof parsed === 'object' && parsed !== null && 'detail' in parsed
          ? String((parsed as { detail: unknown }).detail)
          : `Request failed with status ${response.status}`
      throw new ApiError(detail, response.status)
    }

    if (method === 'GET' && ttl > 0) {
      _responseCache.set(path, { expiresAt: Date.now() + ttl, data: parsed })
    } else if (method !== 'GET') {
      // Clear dynamic caches after mutations so updates show immediately across every page
      clearApiCache()
    }

    return parsed as T
  })()

  if (method === 'GET' && ttl > 0) {
    _inflightGets.set(path, run)
    try {
      return await run
    } finally {
      _inflightGets.delete(path)
    }
  }
  return run
}

export const api = {
  get: <T>(path: string) => apiRequest<T>(path, { method: 'GET' }),
  post: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  patch: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  put: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, {
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  upload: <T>(path: string, formData: FormData) =>
    apiRequest<T>(path, { method: 'POST', body: formData }, true),
}
