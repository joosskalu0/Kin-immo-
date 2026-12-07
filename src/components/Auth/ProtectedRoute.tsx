import React, { useEffect } from 'react';
import { ShieldAlert, Lock, Home, User as UserIcon } from 'lucide-react';
import { useAuth, type AuthStatus } from '../../context/AuthContext';
import type { User } from '../../types';
import { dispatchAppNavigate } from '../../utils/navigation';
import { getAccountRoleLabel, getRolesAndPermissions, isSafeInternalRedirectPath } from '../../utils/authValidation';

export type ProtectedRouteDecision = 'loading' | 'unauthenticated' | 'forbidden' | 'allowed';

export function buildConnexionRedirectPath(requestedPath?: string | null): string {
  const cleanTarget =
    requestedPath && isSafeInternalRedirectPath(requestedPath) && !requestedPath.startsWith('/connexion')
      ? requestedPath
      : '/';
  const params = new URLSearchParams();
  if (cleanTarget !== '/') {
    params.set('next', cleanTarget);
  }
  const qs = params.toString();
  return qs ? `/connexion?${qs}` : '/connexion';
}

export function evaluateProtectedRouteAccess(params: {
  status: AuthStatus;
  user: User | null;
  allowedRoles?: string[];
  requiredPermissions?: string[];
}): ProtectedRouteDecision {
  const { status, user, allowedRoles, requiredPermissions } = params;
  if (status === 'loading') return 'loading';
  if (status === 'unauthenticated' || !user) return 'unauthenticated';

  const derived = getRolesAndPermissions(user.role);
  const userRoles = Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : derived.roles;
  const userPerms =
    Array.isArray(user.permissions) && user.permissions.length > 0
      ? user.permissions
      : derived.permissions;

  if (allowedRoles && allowedRoles.length > 0) {
    const roleMatch = allowedRoles.some((r) => userRoles.includes(r) || user.role === r);
    if (!roleMatch) return 'forbidden';
  }

  if (requiredPermissions && requiredPermissions.length > 0 && !userPerms.includes('*')) {
    const permMatch = requiredPermissions.every((perm) => userPerms.includes(perm));
    if (!permMatch) return 'forbidden';
  }

  return 'allowed';
}

export interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: string[];
  requiredPermissions?: string[];
  requestedPath?: string;
  onNavigatePath?: (path: string, replace?: boolean) => void;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  allowedRoles,
  requiredPermissions,
  requestedPath,
  onNavigatePath,
}) => {
  const { status, user } = useAuth();

  const decision = evaluateProtectedRouteAccess({
    status,
    user,
    allowedRoles,
    requiredPermissions,
  });

  const currentRequestedPath =
    requestedPath ||
    (typeof window !== 'undefined'
      ? `${window.location.pathname || '/'}${window.location.search || ''}`
      : '/');

  useEffect(() => {
    if (decision !== 'unauthenticated') return;
    const target = buildConnexionRedirectPath(currentRequestedPath);
    if (onNavigatePath) {
      onNavigatePath(target, true);
    } else {
      dispatchAppNavigate(target, true);
    }
  }, [decision, currentRequestedPath, onNavigatePath]);

  const navigate = (path: string) => {
    if (onNavigatePath) {
      onNavigatePath(path, false);
    } else {
      dispatchAppNavigate(path, false);
    }
  };

  if (decision === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="protected-route-loading"
        className="min-h-[45vh] flex flex-col items-center justify-center gap-3 p-6 text-slate-600"
      >
        <div className="w-9 h-9 rounded-full border-3 border-slate-200 border-t-[#1D4ED8] animate-spin" />
        <p className="text-xs sm:text-sm font-semibold text-slate-700">
          Vérification de votre session...
        </p>
      </div>
    );
  }

  if (decision === 'unauthenticated') {
    return (
      <div
        role="status"
        data-testid="protected-route-redirecting"
        className="min-h-[40vh] flex flex-col items-center justify-center gap-3 p-6 text-slate-600"
      >
        <div className="w-10 h-10 rounded-2xl bg-blue-50 text-[#1D4ED8] flex items-center justify-center">
          <Lock className="w-5 h-5" />
        </div>
        <p className="text-xs sm:text-sm font-semibold text-slate-700">
          Redirection vers la page de connexion...
        </p>
      </div>
    );
  }

  if (decision === 'forbidden') {
    return (
      <div
        role="alert"
        data-testid="protected-route-forbidden"
        className="max-w-lg mx-auto my-8 bg-white border border-rose-200 rounded-2xl p-6 sm:p-8 text-center space-y-4 shadow-xs"
      >
        <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <div className="space-y-1.5">
          <span className="inline-block px-2.5 py-0.5 rounded-md bg-rose-100 text-rose-800 text-[11px] font-extrabold uppercase tracking-wider">
            Erreur 403 • Accès refusé
          </span>
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900">
            Vous n'avez pas les autorisations requises
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Votre compte actuel ({getAccountRoleLabel(user?.role)}) ne dispose pas des droits nécessaires pour accéder à cet espace.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#0B3EA8] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Home className="w-4 h-4" />
            <span>Retour à l'accueil</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/compte')}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <UserIcon className="w-4 h-4" />
            <span>Mon compte</span>
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
