import {
  secureFetch,
  setInMemoryCsrfToken,
  triggerUnauthorizedHandler,
  type SecureFetchOptions,
  type UnauthorizedContext,
} from './secureFetch';
import { dispatchAppNavigate } from '../utils/navigation';

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: any;

  constructor(message: string, status = 500, code?: string, data?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export interface ApiClientRequestOptions extends Omit<SecureFetchOptions, 'body'> {
  body?: any;
}

export interface ApiClientDeps {
  fetchFn?: (endpoint: string, init: SecureFetchOptions) => Promise<Response>;
  refreshFn?: () => Promise<boolean>;
  hasSessionHint?: () => boolean;
  clearAuthState?: () => void;
  onUnauthorized?: (ctx: UnauthorizedContext) => void;
  getCurrentPath?: () => string;
}

function shouldSkipRefreshForEndpoint(endpoint: string): boolean {
  return /^(?:\/api)?\/(?:v1\/)?auth\/(login|register|refresh|logout|csrf)/i.test(endpoint);
}

function isAuthMeEndpoint(endpoint: string): boolean {
  return /^(?:\/api)?\/(?:v1\/)?auth\/me(?:$|\?)/i.test(endpoint);
}

export function buildExpiredSessionRedirectUrl(currentPath?: string): string {
  const safeNext =
    currentPath &&
    currentPath.startsWith('/') &&
    !currentPath.startsWith('/connexion') &&
    !currentPath.startsWith('/inscription')
      ? currentPath
      : '/';
  const params = new URLSearchParams();
  params.set('expired', '1');
  if (safeNext !== '/') {
    params.set('next', safeNext);
  }
  return `/connexion?${params.toString()}`;
}

export function createApiClient(deps: ApiClientDeps = {}) {
  let localRefreshPromise: Promise<boolean> | null = null;
  const usesCustomFetch = typeof deps.fetchFn === 'function';

  const runSingleFlightRefresh = async (): Promise<boolean> => {
    if (localRefreshPromise) return localRefreshPromise;
    localRefreshPromise = (async () => {
      if (deps.refreshFn) {
        return deps.refreshFn();
      }
      if (deps.fetchFn) {
        const res = await deps.fetchFn('/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          skipAutoRefresh: true,
        });
        return res.ok;
      }
      return false;
    })();
    try {
      return await localRefreshPromise;
    } finally {
      localRefreshPromise = null;
    }
  };

  async function request<T = any>(endpoint: string, options: ApiClientRequestOptions = {}): Promise<T> {
    const { body, headers, skipAutoRefresh, skipUnauthorizedRedirect, ...rest } = options;
    const isRawBody =
      body === undefined ||
      typeof body === 'string' ||
      (typeof FormData !== 'undefined' && body instanceof FormData) ||
      (typeof Blob !== 'undefined' && body instanceof Blob);

    const requestInit: SecureFetchOptions = {
      ...rest,
      headers,
      skipAutoRefresh,
      skipUnauthorizedRedirect,
      credentials: 'include',
      body: isRawBody ? body : JSON.stringify(body),
    };

    let response: Response;
    if (usesCustomFetch && deps.fetchFn) {
      response = await deps.fetchFn(endpoint, requestInit);

      if (response.status === 401 && !skipAutoRefresh && !shouldSkipRefreshForEndpoint(endpoint)) {
        const hasHint = deps.hasSessionHint ? deps.hasSessionHint() : true;
        const canTryRefresh = hasHint || isAuthMeEndpoint(endpoint);
        let refreshed = false;
        if (canTryRefresh) {
          refreshed = await runSingleFlightRefresh();
          if (refreshed) {
            response = await deps.fetchFn(endpoint, requestInit);
          }
        }

        if (!refreshed || response.status === 401) {
          deps.clearAuthState?.();
          if (!skipUnauthorizedRedirect) {
            const currentPath = deps.getCurrentPath
              ? deps.getCurrentPath()
              : typeof window !== 'undefined'
              ? `${window.location.pathname || '/'}${window.location.search || ''}`
              : '/';
            const ctx: UnauthorizedContext = {
              endpoint,
              message: 'Votre session a expiré. Veuillez vous reconnecter.',
              currentPath,
            };
            if (deps.onUnauthorized) {
              deps.onUnauthorized(ctx);
            } else {
              triggerUnauthorizedHandler(ctx);
              dispatchAppNavigate(buildExpiredSessionRedirectUrl(currentPath), true);
            }
          }
        }
      }
    } else {
      response = await secureFetch(endpoint, requestInit);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      throw new ApiError(`Réponse HTML inattendue sur ${endpoint}`, response.status || 502, 'HTML_RESPONSE');
    }

    const parsed = await response.json().catch(() => ({}));
    if (parsed?.csrfToken) {
      setInMemoryCsrfToken(String(parsed.csrfToken));
    }

    if (!response.ok) {
      throw new ApiError(
        parsed?.message || parsed?.error || `Erreur serveur HTTP ${response.status}`,
        response.status,
        parsed?.code,
        parsed
      );
    }

    return parsed as T;
  }

  return {
    request,
    get: <T = any>(endpoint: string, options?: ApiClientRequestOptions) =>
      request<T>(endpoint, { ...options, method: 'GET' }),
    post: <T = any>(endpoint: string, body?: any, options?: ApiClientRequestOptions) =>
      request<T>(endpoint, { ...options, method: 'POST', body }),
    put: <T = any>(endpoint: string, body?: any, options?: ApiClientRequestOptions) =>
      request<T>(endpoint, { ...options, method: 'PUT', body }),
    patch: <T = any>(endpoint: string, body?: any, options?: ApiClientRequestOptions) =>
      request<T>(endpoint, { ...options, method: 'PATCH', body }),
    delete: <T = any>(endpoint: string, options?: ApiClientRequestOptions) =>
      request<T>(endpoint, { ...options, method: 'DELETE' }),
  };
}

export const apiClient = createApiClient();
