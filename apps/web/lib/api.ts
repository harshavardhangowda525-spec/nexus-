export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

/** JSON fetch against the NEXUS API (same origin through Next rewrites, so the session cookie is first-party). */
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers: opts.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new ApiError((data && data.error) || `Request failed (${res.status})`, res.status);
  return data as T;
}

export function wsUrl() {
  const explicit = process.env.NEXT_PUBLIC_WS_URL;
  if (explicit) return explicit;
  const origin = process.env.NEXT_PUBLIC_WS_ORIGIN;
  if (origin) return `${origin.replace(/\/+$/, '')}/api/ws`;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const port = process.env.NEXT_PUBLIC_API_PORT || '4000';
  // In production put the API behind the same origin and set NEXT_PUBLIC_WS_URL.
  return `${proto}//${location.hostname}:${port}/api/ws`;
}
