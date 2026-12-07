import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  QueryClient,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { User } from '../types';
import {
  apiClient,
  ApiError,
  buildExpiredSessionRedirectUrl,
} from '../services/apiClient';
import {
  clearInMemoryAuth,
  purgeLegacyAuthStorage,
  registerUnauthorizedHandler,
  setSessionHint,
} from '../services/secureFetch';
import { getRolesAndPermissions } from '../utils/authValidation';
import { dispatchAppNavigate } from '../utils/navigation';

export type AuthStatus = 'loading' | 'unauthenticated' | 'authenticated';

export type PendingAuthActionType = 'favorite' | 'alert' | 'quote';

export interface PendingAuthAction {
  type: PendingAuthActionType;
  returnPath: string;
  notice: string;
  payload: Record<string, any>;
  createdAt: number;
}

export const AUTH_ME_QUERY_KEY = ['auth', 'me'] as const;
export const AUTH_BROADCAST_CHANNEL = 'kinimmo_auth_channel';

export interface AuthContextValue {
  status: AuthStatus;
  isLoading: boolean;
  isAuthenticated: boolean;
  user: User | null;
  roles: string[];
  permissions: string[];
  hasRole: (allowed: string | string[]) => boolean;
  hasPermission: (required: string | string[]) => boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  pendingAction: PendingAuthAction | null;
  queuePendingAction: (action: Omit<PendingAuthAction, 'createdAt'>) => void;
  consumePendingAction: (expectedType?: PendingAuthActionType) => PendingAuthAction | null;
  clearPendingAction: () => void;
  setAuthenticatedUser: (user: User | null) => void;
  refreshAuth: () => Promise<User | null>;
  logout: (options?: { redirectTo?: string }) => Promise<void>;
}

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: false,
        refetchOnWindowFocus: true,
      },
    },
  });
}

export function normalizeAuthenticatedUser(raw: any): User | null {
  if (!raw || typeof raw !== 'object' || !raw.id) {
    return null;
  }
  const { roles, permissions } = getRolesAndPermissions(raw.role);
  return {
    ...(raw as User),
    roles: Array.isArray(raw.roles) && raw.roles.length > 0 ? raw.roles : roles,
    permissions:
      Array.isArray(raw.permissions) && raw.permissions.length > 0
        ? raw.permissions
        : permissions,
  };
}

export async function fetchAuthMe(): Promise<User | null> {
  try {
    const payload = await apiClient.get<{
      success?: boolean;
      authenticated?: boolean;
      user?: User | null;
      roles?: string[];
      permissions?: string[];
      data?: { authenticated?: boolean; user?: User | null; roles?: string[]; permissions?: string[] };
    }>('/v1/auth/me', {
      skipUnauthorizedRedirect: true,
    });

    const rawUser = payload?.user ?? payload?.data?.user ?? null;
    if (!rawUser) {
      setSessionHint(false);
      return null;
    }

    const mergedRoles = payload?.roles || payload?.data?.roles || rawUser.roles;
    const mergedPermissions =
      payload?.permissions || payload?.data?.permissions || rawUser.permissions;

    const normalized = normalizeAuthenticatedUser({
      ...rawUser,
      roles: mergedRoles,
      permissions: mergedPermissions,
    });
    setSessionHint(Boolean(normalized));
    return normalized;
  } catch (err) {
    setSessionHint(false);
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      return null;
    }
    return null;
  }
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

interface AuthBroadcastEvent {
  type: 'LOGOUT' | 'LOGIN';
  at: number;
}

export interface AuthProviderProps {
  children: React.ReactNode;
  fetcher?: () => Promise<User | null>;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children, fetcher }) => {
  const queryClient = useQueryClient();
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAuthAction | null>(null);
  const pendingActionRef = useRef<PendingAuthAction | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    purgeLegacyAuthStorage();
  }, []);

  const meQuery = useQuery<User | null>({
    queryKey: AUTH_ME_QUERY_KEY,
    queryFn: fetcher || fetchAuthMe,
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });

  const user = meQuery.data ?? null;
  const status: AuthStatus = meQuery.isLoading
    ? 'loading'
    : user
    ? 'authenticated'
    : 'unauthenticated';

  useEffect(() => {
    setSessionHint(Boolean(user));
  }, [user]);

  const roles = useMemo(() => {
    if (!user) return [];
    if (Array.isArray(user.roles) && user.roles.length > 0) return user.roles;
    return getRolesAndPermissions(user.role).roles;
  }, [user]);

  const permissions = useMemo(() => {
    if (!user) return [];
    if (Array.isArray(user.permissions) && user.permissions.length > 0) {
      return user.permissions;
    }
    return getRolesAndPermissions(user.role).permissions;
  }, [user]);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const queuePendingAction = useCallback((action: Omit<PendingAuthAction, 'createdAt'>) => {
    const entry: PendingAuthAction = {
      ...action,
      createdAt: Date.now(),
    };
    pendingActionRef.current = entry;
    setPendingAction(entry);
  }, []);

  const clearPendingAction = useCallback(() => {
    pendingActionRef.current = null;
    setPendingAction(null);
  }, []);

  const consumePendingAction = useCallback((expectedType?: PendingAuthActionType) => {
    const current = pendingActionRef.current;
    if (!current) return null;
    if (expectedType && current.type !== expectedType) return null;
    pendingActionRef.current = null;
    setPendingAction(null);
    return current;
  }, []);

  const broadcastAuthEvent = useCallback((type: AuthBroadcastEvent['type']) => {
    try {
      channelRef.current?.postMessage({ type, at: Date.now() } satisfies AuthBroadcastEvent);
    } catch {}
  }, []);

  const clearAuthCache = useCallback(() => {
    clearInMemoryAuth();
    setSessionHint(false);
    queryClient.setQueryData(AUTH_ME_QUERY_KEY, null);
  }, [queryClient]);

  // Synchronisation multi-onglets sans localStorage ni sessionStorage (BroadcastChannel uniquement)
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
    channelRef.current = channel;

    const handleMessage = (event: MessageEvent<AuthBroadcastEvent>) => {
      const msg = event?.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'LOGOUT') {
        clearInMemoryAuth();
        setSessionHint(false);
        void queryClient.cancelQueries({ queryKey: AUTH_ME_QUERY_KEY });
        queryClient.setQueryData(AUTH_ME_QUERY_KEY, null);
        setSessionNotice('Vous avez été déconnecté depuis un autre onglet.');
      } else if (msg.type === 'LOGIN') {
        setSessionNotice(null);
        void queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY });
      }
    };

    channel.addEventListener('message', handleMessage);
    return () => {
      channel.removeEventListener('message', handleMessage);
      channel.close();
      if (channelRef.current === channel) {
        channelRef.current = null;
      }
    };
  }, [queryClient]);

  // Gestion centralisée d'expiration de session lorsque apiClient échoue après 1 tentative de refresh
  useEffect(() => {
    registerUnauthorizedHandler((ctx) => {
      clearAuthCache();
      setSessionNotice(ctx.message);
      if (
        typeof window !== 'undefined' &&
        !window.location.pathname.startsWith('/connexion') &&
        !window.location.pathname.startsWith('/inscription')
      ) {
        dispatchAppNavigate(buildExpiredSessionRedirectUrl(ctx.currentPath), true);
      }
    });

    return () => {
      registerUnauthorizedHandler(null);
    };
  }, [clearAuthCache]);

  const setAuthenticatedUser = useCallback(
    (nextUser: User | null) => {
      const normalized = normalizeAuthenticatedUser(nextUser);
      setSessionHint(Boolean(normalized));
      queryClient.setQueryData(AUTH_ME_QUERY_KEY, normalized);
      if (normalized) {
        setSessionNotice(null);
        broadcastAuthEvent('LOGIN');
      } else {
        clearInMemoryAuth();
        broadcastAuthEvent('LOGOUT');
      }
    },
    [broadcastAuthEvent, queryClient]
  );

  const refreshAuth = useCallback(async (): Promise<User | null> => {
    const result = await meQuery.refetch();
    return result.data ?? null;
  }, [meQuery]);

  const logout = useCallback(
    async (options?: { redirectTo?: string }) => {
      try {
        await apiClient.post('/auth/logout', {}, {
          skipAutoRefresh: true,
          skipUnauthorizedRedirect: true,
        });
      } catch {}
      clearAuthCache();
      clearPendingAction();
      setSessionNotice(null);
      broadcastAuthEvent('LOGOUT');
      if (options?.redirectTo) {
        dispatchAppNavigate(options.redirectTo, true);
      }
    },
    [broadcastAuthEvent, clearAuthCache, clearPendingAction]
  );

  const hasRole = useCallback(
    (allowed: string | string[]) => {
      if (!user) return false;
      const list = Array.isArray(allowed) ? allowed : [allowed];
      return list.some((r) => roles.includes(r) || user.role === r);
    },
    [roles, user]
  );

  const hasPermission = useCallback(
    (required: string | string[]) => {
      if (!user) return false;
      if (permissions.includes('*')) return true;
      const list = Array.isArray(required) ? required : [required];
      return list.every((perm) => permissions.includes(perm));
    },
    [permissions, user]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      isLoading: status === 'loading',
      isAuthenticated: status === 'authenticated',
      user,
      roles,
      permissions,
      hasRole,
      hasPermission,
      sessionNotice,
      clearSessionNotice,
      pendingAction,
      queuePendingAction,
      consumePendingAction,
      clearPendingAction,
      setAuthenticatedUser,
      refreshAuth,
      logout,
    }),
    [
      status,
      user,
      roles,
      permissions,
      hasRole,
      hasPermission,
      sessionNotice,
      clearSessionNotice,
      pendingAction,
      queuePendingAction,
      consumePendingAction,
      clearPendingAction,
      setAuthenticatedUser,
      refreshAuth,
      logout,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth doit être utilisé dans un AuthProvider.');
  }
  return ctx;
}
