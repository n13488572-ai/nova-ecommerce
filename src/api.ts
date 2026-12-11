let currentCsrfToken: string | null = null;
let unauthorizedHandler: ((path: string) => void) | null = null;

export function setCsrfToken(token: string | null) {
  currentCsrfToken = token;
}

export function setUnauthorizedHandler(handler: ((path: string) => void) | null) {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly data: Record<string, unknown>;

  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (
    currentCsrfToken &&
    options.method &&
    !['GET', 'HEAD', 'OPTIONS'].includes(options.method.toUpperCase())
  ) {
    headers.set('X-CSRF-Token', currentCsrfToken);
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }

  if (!res.ok) {
    if (
      res.status === 401 &&
      unauthorizedHandler &&
      !path.startsWith('/api/auth/login') &&
      !path.startsWith('/api/auth/me') &&
      !path.startsWith('/api/auth/change-password')
    ) {
      unauthorizedHandler(path);
    }
    const msg =
      typeof parsed.error === 'string'
        ? parsed.error
        : `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, parsed);
  }

  return parsed as T;
}
