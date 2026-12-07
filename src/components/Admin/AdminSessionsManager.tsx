import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronUp,
  Laptop,
  RefreshCw,
  Search,
  Smartphone,
  Tablet,
  Users,
  Wifi,
  AlertTriangle,
} from 'lucide-react';
import { mysqlApi } from '../../services/mysqlApi';
import type { AdminConnectedUserSession } from '../../types';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrateur',
  agency: 'Agence',
  agent: 'Agent',
  owner: 'Propriétaire',
  user: 'Chercheur',
};

const ROLE_FILTER_OPTIONS = [
  { id: 'all', label: 'Tous' },
  { id: 'user', label: 'Chercheurs' },
  { id: 'owner', label: 'Propriétaires' },
  { id: 'agent', label: 'Agents' },
  { id: 'agency', label: 'Agences' },
  { id: 'admin', label: 'Admins' },
] as const;

function formatRelativeFrenchTime(isoDate: string, nowMs: number): string {
  const ts = new Date(isoDate).getTime();
  if (!Number.isFinite(ts)) return 'À l’instant';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return 'À l’instant';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Il y a ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Il y a ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  return `Il y a ${diffDays} j`;
}

function formatExactClock(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderDeviceIcon(deviceType: 'mobile' | 'tablet' | 'desktop') {
  if (deviceType === 'mobile') return <Smartphone className="w-4 h-4 text-slate-400 shrink-0" />;
  if (deviceType === 'tablet') return <Tablet className="w-4 h-4 text-slate-400 shrink-0" />;
  return <Laptop className="w-4 h-4 text-slate-400 shrink-0" />;
}

export const AdminSessionsManager: React.FC = () => {
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online'>('all');
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);

  const sessionsQuery = useQuery({
    queryKey: ['admin', 'connected-sessions'],
    queryFn: () => mysqlApi.getAdminConnectedSessions(),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    staleTime: 10_000,
  });

  const connectedUsers = useMemo(
    () => sessionsQuery.data?.connectedUsers ?? [],
    [sessionsQuery.data]
  );

  const summary = sessionsQuery.data?.summary ?? {
    connectedUsersCount: connectedUsers.length,
    onlineNowCount: connectedUsers.filter((u) => u.status === 'online').length,
    activeSessionsCount: connectedUsers.reduce((acc, u) => acc + u.deviceCount, 0),
    generatedAt: new Date().toISOString(),
  };

  const nowMs = useMemo(() => {
    const parsed = new Date(summary.generatedAt).getTime();
    return Number.isFinite(parsed) ? parsed : Date.now();
  }, [summary.generatedAt]);

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return connectedUsers.filter((u: AdminConnectedUserSession) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter === 'online' && u.status !== 'online') return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q) ||
        u.primaryDevice.label.toLowerCase().includes(q)
      );
    });
  }, [connectedUsers, roleFilter, statusFilter, searchTerm]);

  return (
    <div data-testid="admin-sessions-panel" className="space-y-6">
      {/* En-tête de section & actualisation automatique 30s */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-white tracking-tight">
            Utilisateurs connectés & sessions actives
          </h2>
          <p className="text-xs text-slate-400">
            Comptes disposant d&apos;une session active non expirée · Actualisation automatique toutes les 30 s
            {sessionsQuery.data?.summary?.generatedAt
              ? ` · Dernière mise à jour à ${new Date(summary.generatedAt).toLocaleTimeString('fr-FR', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}`
              : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void sessionsQuery.refetch()}
          disabled={sessionsQuery.isFetching}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${sessionsQuery.isFetching ? 'animate-spin text-emerald-400' : ''}`} />
          <span>{sessionsQuery.isFetching ? 'Actualisation...' : 'Actualiser'}</span>
        </button>
      </div>

      {/* Synthèse quantitative tabulaire */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-400">Comptes connectés</div>
          <div
            data-testid="admin-sessions-total-users"
            className="text-2xl font-bold text-white tabular-nums"
          >
            {sessionsQuery.isLoading ? '—' : summary.connectedUsersCount}
          </div>
          <div className="text-xs text-slate-500">Sessions actives en cours</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-400">En ligne maintenant</div>
          <div
            data-testid="admin-sessions-online-now"
            className="text-2xl font-bold text-emerald-400 tabular-nums"
          >
            {sessionsQuery.isLoading ? '—' : summary.onlineNowCount}
          </div>
          <div className="text-xs text-slate-500">Activité dans les 5 dernières min</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-400">Appareils connectés</div>
          <div
            data-testid="admin-sessions-total-devices"
            className="text-2xl font-bold text-white tabular-nums"
          >
            {sessionsQuery.isLoading ? '—' : summary.activeSessionsCount}
          </div>
          <div className="text-xs text-slate-500">Total des sessions multi-appareils</div>
        </div>
      </div>

      {/* Barre de recherche et filtres */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Rechercher par nom, e-mail, téléphone ou appareil..."
              className="w-full min-h-[40px] pl-10 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl overflow-x-auto">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                statusFilter === 'all'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Toutes les sessions
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('online')}
              className={`min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                statusFilter === 'online'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              En ligne (&lt; 5 min)
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl overflow-x-auto">
          {ROLE_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRoleFilter(opt.id)}
              className={`min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                roleFilter === opt.id
                  ? 'bg-[#1D4ED8] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tableau haute densité des comptes connectés */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        {sessionsQuery.isLoading ? (
          <div data-testid="admin-sessions-loading" className="divide-y divide-slate-800">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="px-5 py-3.5 flex items-center justify-between gap-4 animate-pulse">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-slate-800" />
                  <div className="space-y-1.5">
                    <div className="w-36 h-3.5 rounded bg-slate-800" />
                    <div className="w-48 h-2.5 rounded bg-slate-800/70" />
                  </div>
                </div>
                <div className="w-24 h-3 rounded bg-slate-800" />
              </div>
            ))}
          </div>
        ) : sessionsQuery.isError ? (
          <div className="p-8 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-white">
                Impossible de charger les utilisateurs connectés
              </h3>
              <p className="text-xs text-slate-400">
                {(sessionsQuery.error as Error)?.message || 'Une erreur serveur est survenue.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void sessionsQuery.refetch()}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              Réessayer
            </button>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div data-testid="admin-sessions-empty" className="p-10 text-center space-y-3">
            <Users className="w-8 h-8 text-slate-500 mx-auto" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-white">
                Aucun utilisateur connecté ne correspond aux filtres
              </h3>
              <p className="text-xs text-slate-400">
                Les comptes ayant une session active apparaîtront ici automatiquement toutes les 30 secondes.
              </p>
            </div>
            {(searchTerm || roleFilter !== 'all' || statusFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setRoleFilter('all');
                  setStatusFilter('all');
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
              >
                Réinitialiser les filtres
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950/70 text-slate-400 font-semibold border-b border-slate-800">
                <tr>
                  <th className="py-3 px-5">Utilisateur</th>
                  <th className="py-3 px-4">Rôle</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4">Appareil principal</th>
                  <th className="py-3 px-4 text-right">Appareils</th>
                  <th className="py-3 px-5 text-right">Dernière activité</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredUsers.map((entry) => {
                  const isExpanded = expandedUserId === entry.userId;
                  const roleLabel = ROLE_LABELS[entry.role] || entry.role;
                  const contactSubline = [entry.email, entry.phone].filter(Boolean).join(' · ') || 'Compte Kinimmo';

                  return (
                    <React.Fragment key={entry.userId}>
                      <tr
                        data-testid={`admin-session-row-${entry.userId}`}
                        className="hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-5">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 flex items-center justify-center font-bold text-xs shrink-0">
                              {entry.name.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">{entry.name}</div>
                              <div className="text-[11px] text-slate-400 truncate">{contactSubline}</div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap text-slate-200 font-medium">
                          {roleLabel}
                          {entry.agencyName ? (
                            <span className="text-slate-500"> · {entry.agencyName}</span>
                          ) : null}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 font-semibold ${
                              entry.status === 'online' ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            <Wifi className="w-3.5 h-3.5 shrink-0" />
                            <span>{entry.status === 'online' ? 'En ligne' : 'Session active'}</span>
                          </span>
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="inline-flex items-center gap-2 text-slate-200">
                            {renderDeviceIcon(entry.primaryDevice.deviceType)}
                            <span>{entry.primaryDevice.label}</span>
                          </div>
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap tabular-nums">
                          {entry.deviceCount > 1 ? (
                            <button
                              type="button"
                              onClick={() => setExpandedUserId(isExpanded ? null : entry.userId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold cursor-pointer"
                            >
                              <span>{entry.deviceCount}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          ) : (
                            <span className="font-semibold text-white">1</span>
                          )}
                        </td>

                        <td className="py-3 px-5 text-right whitespace-nowrap tabular-nums">
                          <div className="text-white font-medium">
                            {formatRelativeFrenchTime(entry.lastActiveAt, nowMs)}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {formatExactClock(entry.lastActiveAt)}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && entry.devices.length > 1 && (
                        <tr className="bg-slate-950/60">
                          <td colSpan={6} className="px-5 py-3">
                            <div className="text-[11px] font-semibold text-slate-400 mb-2">
                              Détail des appareils actifs pour {entry.name}
                            </div>
                            <div className="divide-y divide-slate-800/70 border-t border-slate-800/70">
                              {entry.devices.map((dev) => (
                                <div
                                  key={dev.id}
                                  className="py-2 flex flex-wrap items-center justify-between gap-3 text-xs"
                                >
                                  <div className="flex items-center gap-2 text-slate-200">
                                    {renderDeviceIcon(dev.deviceType)}
                                    <span className="font-medium">{dev.label}</span>
                                    <span aria-hidden="true" className="text-slate-600">·</span>
                                    <span className={dev.isOnline ? 'text-emerald-400 font-semibold' : 'text-amber-400'}>
                                      {dev.isOnline ? 'En ligne' : 'Session active'}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                                    Activité : {formatExactClock(dev.lastActiveAt)} · Expire : {formatExactClock(dev.expiresAt)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
