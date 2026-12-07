import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { EmptyState, PageHeaderBar } from '../StateFeedback';
import { buildConnexionRedirectPath, buildSearchPath } from '../../utils/navigation';
import {
  formatSavedSearchSummaryParts,
  normalizeSavedSearchFilters,
  suggestSavedSearchTitle,
} from '../../utils/savedSearchMatcher';
import { PropertyFilters, PropertyStatus, PropertyType } from '../../types';
import {
  Bell,
  BookmarkCheck,
  CheckCheck,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Mail,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';

interface AlertsPageProps {
  onNavigatePath: (path: string) => void;
}

const COMMUNE_OPTIONS = [
  'all',
  'Gombe',
  'Ngaliema',
  'Limete',
  'Kintambo',
  'Lingwala',
  'Mont-Ngafula',
  'Lemba',
  'Bandalungwa',
  'Barumbu',
  'Kasa-Vubu',
  'Matete',
  'Nsele',
];

const PROPERTY_TYPE_OPTIONS: Array<{ value: PropertyType | 'all'; label: string }> = [
  { value: 'all', label: 'Tous types' },
  { value: 'apartment', label: 'Appartement' },
  { value: 'house', label: 'Maison' },
  { value: 'villa', label: 'Villa' },
  { value: 'land', label: 'Terrain' },
  { value: 'office', label: 'Bureau' },
  { value: 'commercial', label: 'Local commercial' },
  { value: 'penthouse', label: 'Penthouse' },
];

export const AlertsPage: React.FC<AlertsPageProps> = ({ onNavigatePath }) => {
  const {
    user,
    savedSearches,
    addSavedSearch,
    updateSavedSearch,
    deleteSavedSearch,
    setFilters,
    inAppAlertNotifications,
    markAlertNotificationRead,
    markAllAlertNotificationsRead,
    deleteAlertNotification,
    inAppBillingNotifications,
    markBillingNotificationRead,
    dismissBillingNotification,
    requestConfirm,
  } = useApp();
  const { queuePendingAction } = useAuth();

  const [tab, setTab] = useState<'alerts' | 'notifications'>('alerts');
  const [editingSearchId, setEditingSearchId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formStatus, setFormStatus] = useState<PropertyStatus | 'all'>('for-rent');
  const [formType, setFormType] = useState<PropertyType | 'all'>('all');
  const [formCommune, setFormCommune] = useState('Gombe');
  const [formMaxPrice, setFormMaxPrice] = useState('3000');
  const [formMinBedrooms, setFormMinBedrooms] = useState('');
  const [formQuery, setFormQuery] = useState('');
  const [formFrequency, setFormFrequency] = useState<'instant' | 'daily'>('instant');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  const mergedNotifications = useMemo(() => {
    const alertItems = inAppAlertNotifications.map((n) => ({
      id: n.id,
      kind: 'alert' as const,
      title: n.title,
      message: n.message,
      link: n.link || null,
      isRead: n.isRead,
      createdAt: n.createdAt,
    }));
    const billingItems = inAppBillingNotifications.map((n) => ({
      id: n.id,
      kind: 'billing' as const,
      title: n.title,
      message: n.message,
      link: null as string | null,
      isRead: n.isRead,
      createdAt: n.createdAt,
    }));
    return [...alertItems, ...billingItems].sort(
      (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
    );
  }, [inAppAlertNotifications, inAppBillingNotifications]);

  const unreadCount = mergedNotifications.filter((n) => !n.isRead).length;

  const resetForm = () => {
    setEditingSearchId(null);
    setFormTitle('');
    setFormStatus('for-rent');
    setFormType('all');
    setFormCommune('Gombe');
    setFormMaxPrice('3000');
    setFormMinBedrooms('');
    setFormQuery('');
    setFormFrequency('instant');
  };

  const buildCurrentFormFilters = (): Partial<PropertyFilters> => {
    const maxVal = Number(formMaxPrice);
    const minBedsVal = Number(formMinBedrooms);
    return normalizeSavedSearchFilters({
      status: formStatus,
      type: formType,
      commune: formCommune,
      maxPrice: Number.isFinite(maxVal) && maxVal > 0 ? maxVal : undefined,
      minBedrooms: Number.isFinite(minBedsVal) && minBedsVal > 0 ? minBedsVal : undefined,
      searchQuery: formQuery.trim() || undefined,
    });
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const builtFilters = buildCurrentFormFilters();
    const finalTitle = formTitle.trim() || suggestSavedSearchTitle(builtFilters);

    if (!user?.id) {
      queuePendingAction({
        type: 'alert',
        returnPath: '/alertes',
        notice: 'Connectez-vous pour enregistrer et activer cette alerte immobilière sur votre compte.',
        payload: {
          title: finalTitle,
          filters: builtFilters,
          notifyFrequency: formFrequency,
        },
      });
      onNavigatePath(buildConnexionRedirectPath('/alertes'));
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingSearchId) {
        await updateSavedSearch(editingSearchId, {
          title: finalTitle,
          filters: builtFilters,
          notifyFrequency: formFrequency,
        });
        setFeedbackBanner(`Recherche « ${finalTitle} » mise à jour.`);
      } else {
        await addSavedSearch(finalTitle, formFrequency, builtFilters);
        setFeedbackBanner(`Recherche « ${finalTitle} » enregistrée (${formFrequency === 'daily' ? 'quotidienne' : 'immédiate'}).`);
      }
      resetForm();
      setTimeout(() => setFeedbackBanner(null), 4000);
    } finally {
      setIsSubmitting(false);
    }
  };

  const startEditing = (saved: (typeof savedSearches)[number]) => {
    const f = saved.filters || {};
    setEditingSearchId(saved.id);
    setFormTitle(saved.title || '');
    setFormStatus((f.status as PropertyStatus | 'all') || 'all');
    setFormType((f.type as PropertyType | 'all') || 'all');
    setFormCommune(f.commune || 'all');
    setFormMaxPrice(f.maxPrice && f.maxPrice < 5000000 ? String(f.maxPrice) : '');
    setFormMinBedrooms(f.minBedrooms ? String(f.minBedrooms) : '');
    setFormQuery(f.searchQuery || '');
    setFormFrequency(saved.notifyFrequency === 'daily' ? 'daily' : 'instant');
  };

  return (
    <div className="space-y-4 sm:space-y-6 max-w-4xl mx-auto">
      <PageHeaderBar
        title="Recherches & alertes"
        subtitle="Recevez une alerte dans l’application et par e-mail dès qu’un nouveau bien correspond"
        fallbackPath="/"
      />

      {!user && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-slate-700">
            <Mail className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-slate-900">Activez les alertes par e-mail et synchronisation</p>
              <p className="text-slate-600 mt-0.5">
                Connectez-vous pour recevoir automatiquement vos alertes immobilières par e-mail et dans votre boîte de notifications.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigatePath(buildConnexionRedirectPath('/alertes'))}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#0B3EA8] text-white font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            Se connecter
          </button>
        </div>
      )}

      {/* Onglets simples */}
      <div className="bg-white border border-slate-200 rounded-2xl p-1.5 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => setTab('alerts')}
          className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
            tab === 'alerts'
              ? 'bg-[#1D4ED8] text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <BookmarkCheck className="w-4 h-4" />
          <span className="tabular-nums">Recherches enregistrées ({savedSearches.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('notifications')}
          className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
            tab === 'notifications'
              ? 'bg-[#1D4ED8] text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Bell className="w-4 h-4" />
          <span className="tabular-nums">Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}</span>
        </button>
      </div>

      {tab === 'alerts' && (
        <div className="space-y-4">
          {/* Création / Édition d'une recherche enregistrée */}
          <form
            onSubmit={handleFormSubmit}
            className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xs"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                {editingSearchId ? 'Modifier la recherche enregistrée' : 'Enregistrer une nouvelle recherche'}
              </h2>
              {editingSearchId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-bold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Annuler l’édition
                </button>
              )}
            </div>

            {feedbackBanner && (
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-[#1D4ED8] text-xs font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{feedbackBanner}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Nom de la recherche *</label>
                <input
                  type="text"
                  maxLength={160}
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Ex: Villa avec piscine à Ngaliema"
                  className="w-full h-11 bg-slate-50 border border-slate-300 rounded-xl px-3 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Fréquence d’alerte</label>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl h-11">
                  <button
                    type="button"
                    onClick={() => setFormFrequency('instant')}
                    className={`rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      formFrequency === 'instant'
                        ? 'bg-white text-[#1D4ED8] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Immédiate
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormFrequency('daily')}
                    className={`rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      formFrequency === 'daily'
                        ? 'bg-white text-[#1D4ED8] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Quotidienne
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <select
                aria-label="Transaction"
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as PropertyStatus | 'all')}
                className="h-11 bg-slate-50 border border-slate-300 rounded-xl px-3 text-xs sm:text-sm font-semibold text-slate-900"
              >
                <option value="all">Achat & Location</option>
                <option value="for-rent">À louer</option>
                <option value="for-sale">À vendre</option>
              </select>

              <select
                aria-label="Type de bien"
                value={formType}
                onChange={(e) => setFormType(e.target.value as PropertyType | 'all')}
                className="h-11 bg-slate-50 border border-slate-300 rounded-xl px-3 text-xs sm:text-sm font-semibold text-slate-900"
              >
                {PROPERTY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Commune"
                value={formCommune}
                onChange={(e) => setFormCommune(e.target.value)}
                className="h-11 bg-slate-50 border border-slate-300 rounded-xl px-3 text-xs sm:text-sm font-semibold text-slate-900"
              >
                {COMMUNE_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c === 'all' ? 'Toutes communes' : c}
                  </option>
                ))}
              </select>

              <input
                type="number"
                min={0}
                value={formMaxPrice}
                onChange={(e) => setFormMaxPrice(e.target.value)}
                placeholder="Budget max (USD)"
                className="h-11 bg-slate-50 border border-slate-300 rounded-xl px-3 text-xs sm:text-sm font-semibold text-slate-900 tabular-nums"
              />

              <input
                type="number"
                min={0}
                max={20}
                value={formMinBedrooms}
                onChange={(e) => setFormMinBedrooms(e.target.value)}
                placeholder="Chambres min"
                className="h-11 bg-slate-50 border border-slate-300 rounded-xl px-3 text-xs sm:text-sm font-semibold text-slate-900 tabular-nums"
              />

              <input
                type="text"
                value={formQuery}
                onChange={(e) => setFormQuery(e.target.value)}
                placeholder="Mots-clés (piscine, forage...)"
                className="h-11 bg-slate-50 border border-slate-300 rounded-xl px-3 text-xs sm:text-sm font-semibold text-slate-900"
              />
            </div>

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={isSubmitting}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {isSubmitting
                    ? 'Enregistrement...'
                    : editingSearchId
                    ? 'Mettre à jour la recherche'
                    : 'Enregistrer et activer l’alerte'}
                </span>
              </button>
            </div>
          </form>

          {/* Liste des alertes enregistrées */}
          {savedSearches.length === 0 ? (
            <EmptyState
              icon={BookmarkCheck}
              title="Aucune recherche enregistrée"
              description="Créez une recherche ci-dessus ou depuis la page de recherche pour être alerté des nouvelles annonces."
              actionLabel="Rechercher un bien"
              onAction={() => onNavigatePath('/rechercher')}
            />
          ) : (
            <div className="space-y-3">
              {savedSearches.map((saved) => {
                const summaryParts = formatSavedSearchSummaryParts(saved.filters);
                const isActive = saved.isActive !== false;
                const freq = saved.notifyFrequency === 'daily' ? 'daily' : 'instant';

                return (
                  <div
                    key={saved.id}
                    className={`bg-white border rounded-2xl p-4 space-y-3 transition-colors ${
                      isActive ? 'border-slate-200' : 'border-slate-200 bg-slate-50/70 opacity-80'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                            {saved.title}
                          </h3>
                          {!isActive && (
                            <span className="text-[11px] font-bold text-slate-500">
                              (En pause)
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-700 font-medium leading-relaxed">
                          {summaryParts.join(' · ')}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          Créée le {new Date(saved.createdAt).toLocaleDateString('fr-FR')}
                          {saved.lastNotifiedAt && (
                            <>
                              {' · '}Dernière alerte le{' '}
                              {new Date(saved.lastNotifiedAt).toLocaleDateString('fr-FR')}
                            </>
                          )}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {/* Sélecteur rapide de fréquence */}
                        <div className="flex items-center bg-slate-100 rounded-xl p-0.5">
                          <button
                            type="button"
                            onClick={() => updateSavedSearch(saved.id, { notifyFrequency: 'instant' })}
                            className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                              freq === 'instant'
                                ? 'bg-white text-[#1D4ED8] shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Immédiate
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSavedSearch(saved.id, { notifyFrequency: 'daily' })}
                            className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                              freq === 'daily'
                                ? 'bg-white text-[#1D4ED8] shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Quotidienne
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => updateSavedSearch(saved.id, { isActive: !isActive })}
                          title={isActive ? 'Mettre en pause' : 'Réactiver'}
                          aria-label={isActive ? 'Mettre en pause' : 'Réactiver'}
                          className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer transition-colors"
                        >
                          {isActive ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                        </button>

                        <button
                          type="button"
                          onClick={() => startEditing(saved)}
                          title="Modifier les critères"
                          aria-label="Modifier les critères"
                          className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setFilters(saved.filters || {});
                            onNavigatePath(
                              buildSearchPath({
                                q: saved.filters?.searchQuery,
                                commune: saved.filters?.commune,
                                type: saved.filters?.type,
                                status: saved.filters?.status,
                              })
                            );
                          }}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#0B3EA8] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Search className="w-3.5 h-3.5" />
                          <span>Voir les biens</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            requestConfirm({
                              title: 'Supprimer cette recherche ?',
                              message: `Voulez-vous supprimer « ${saved.title} » et arrêter ses alertes ?`,
                              confirmText: 'Supprimer',
                              onConfirm: () => deleteSavedSearch(saved.id),
                            })
                          }
                          aria-label="Supprimer cette recherche"
                          className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'notifications' && (
        <div className="space-y-3">
          {unreadCount > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  markAllAlertNotificationsRead();
                  inAppBillingNotifications.forEach((n) => {
                    if (!n.isRead) markBillingNotificationRead(n.id);
                  });
                }}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[#1D4ED8] font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCheck className="w-4 h-4" />
                <span>Tout marquer comme lu</span>
              </button>
            </div>
          )}

          {mergedNotifications.length === 0 ? (
            <EmptyState
              icon={Bell}
              title="Aucune notification pour le moment"
              description="Vos nouvelles annonces correspondant à vos recherches enregistrées et vos notifications importantes apparaîtront ici."
              actionLabel="Explorer les biens"
              onAction={() => onNavigatePath('/rechercher')}
            />
          ) : (
            mergedNotifications.map((notif) => (
              <div
                key={`${notif.kind}_${notif.id}`}
                onClick={() => {
                  if (notif.kind === 'alert') {
                    markAlertNotificationRead(notif.id);
                    if (notif.link) onNavigatePath(notif.link);
                  } else {
                    markBillingNotificationRead(notif.id);
                  }
                }}
                className={`bg-white border rounded-2xl p-4 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                  notif.isRead ? 'border-slate-200' : 'border-[#1D4ED8] bg-blue-50/30'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Bell
                      className={`w-4 h-4 shrink-0 ${
                        notif.isRead ? 'text-slate-400' : 'text-[#1D4ED8]'
                      }`}
                    />
                    <h3 className="text-sm font-bold text-slate-900">{notif.title}</h3>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{notif.message}</p>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 pt-0.5 tabular-nums">
                    <span>
                      {new Date(notif.createdAt).toLocaleDateString('fr-FR', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                    {notif.link && (
                      <span className="inline-flex items-center gap-1 font-bold text-[#1D4ED8]">
                        <span>Ouvrir</span>
                        <ExternalLink className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (notif.kind === 'alert') deleteAlertNotification(notif.id);
                    else dismissBillingNotification(notif.id);
                  }}
                  aria-label="Effacer la notification"
                  className="w-9 h-9 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
