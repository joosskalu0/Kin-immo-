import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { Property } from '../../types';
import { SearchWidget } from '../SearchWidget';
import { PropertyCard } from '../PropertyCard';
import { EmptyState, PageHeaderBar } from '../StateFeedback';
import { buildConnexionRedirectPath, buildSearchPath } from '../../utils/navigation';
import {
  formatSavedSearchSummaryParts,
  suggestSavedSearchTitle,
} from '../../utils/savedSearchMatcher';
import {
  ArrowUpDown,
  Bell,
  BookmarkCheck,
  CheckCircle2,
  Map as MapIcon,
  Search,
  X,
} from 'lucide-react';

interface SearchPageProps {
  sortedProperties: Property[];
  onNavigatePath: (path: string) => void;
  onShareProperty: (propertyId: string) => void;
}

export const SearchPage: React.FC<SearchPageProps> = ({
  sortedProperties,
  onNavigatePath,
  onShareProperty,
}) => {
  const { user, filters, setFilters, resetFilters, addSavedSearch } = useApp();
  const { queuePendingAction } = useAuth();
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [searchTitle, setSearchTitle] = useState('');
  const [notifyFrequency, setNotifyFrequency] = useState<'instant' | 'daily'>('instant');
  const [isSaving, setIsSaving] = useState(false);
  const [alertSaved, setAlertSaved] = useState(false);

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${buildSearchPath({
          q: filters.searchQuery,
          commune: filters.commune,
          type: filters.type,
          status: filters.status,
        })}`
      : '';

  const filterSummaryParts = formatSavedSearchSummaryParts(filters);

  const openSaveModal = () => {
    const suggestedTitle = suggestSavedSearchTitle(filters);
    if (!user?.id) {
      const currentPath =
        typeof window !== 'undefined'
          ? `${window.location.pathname || '/rechercher'}${window.location.search || ''}`
          : '/rechercher';
      queuePendingAction({
        type: 'alert',
        returnPath: currentPath,
        notice: 'Connectez-vous pour enregistrer cette alerte et recevoir les nouveaux biens correspondants.',
        payload: {
          title: suggestedTitle,
          filters: { ...filters },
          notifyFrequency: 'instant',
        },
      });
      onNavigatePath(buildConnexionRedirectPath(currentPath));
      return;
    }
    setSearchTitle(suggestedTitle);
    setNotifyFrequency('instant');
    setIsSaveModalOpen(true);
  };

  const handleConfirmSaveSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    try {
      await addSavedSearch(searchTitle.trim() || suggestSavedSearchTitle(filters), notifyFrequency, filters);
      setIsSaveModalOpen(false);
      setAlertSaved(true);
      setTimeout(() => setAlertSaved(false), 5000);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeaderBar
        title="Rechercher un bien"
        subtitle={`${sortedProperties.length} bien${sortedProperties.length > 1 ? 's' : ''} disponible${sortedProperties.length > 1 ? 's' : ''}`}
        fallbackPath="/"
        shareUrl={shareUrl}
        shareTitle="Ma recherche immobilière sur Kinimmo"
        rightSlot={
          <button
            type="button"
            onClick={() => onNavigatePath('/carte')}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <MapIcon className="w-4 h-4 text-[#1D4ED8]" />
            <span>Carte</span>
          </button>
        }
      />

      <SearchWidget
        onSubmitSearch={() => {
          const nextPath = buildSearchPath({
            q: filters.searchQuery,
            commune: filters.commune,
            type: filters.type,
            status: filters.status,
          });
          onNavigatePath(nextPath);
        }}
      />

      {/* Barre de tri & sauvegarde d'alerte */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-bold text-slate-800 tabular-nums">
          <strong className="text-[#1D4ED8]">{sortedProperties.length}</strong> résultat{sortedProperties.length > 1 ? 's' : ''}
        </span>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <ArrowUpDown className="w-4 h-4 text-slate-500" />
            <select
              aria-label="Trier les résultats"
              value={filters.sortBy || 'newest'}
              onChange={(e) => setFilters((prev) => ({ ...prev, sortBy: e.target.value as any }))}
              className="h-10 bg-slate-50 border border-slate-300 text-slate-800 rounded-xl px-3 text-xs font-bold focus:outline-none focus:border-[#1D4ED8]"
            >
              <option value="newest">Plus récentes</option>
              <option value="price-asc">Prix croissant</option>
              <option value="price-desc">Prix décroissant</option>
              <option value="popular">Plus consultées</option>
              <option value="area-desc">Plus grande surface</option>
            </select>
          </div>

          <button
            type="button"
            onClick={openSaveModal}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
          >
            <BookmarkCheck className="w-4 h-4" />
            <span>Enregistrer cette recherche</span>
          </button>
        </div>
      </div>

      {alertSaved && (
        <div
          role="status"
          className="bg-blue-50 border border-blue-200 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2 text-[#1D4ED8] font-bold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Recherche enregistrée ! {user ? 'Vous recevrez des alertes dans l’application et par e-mail.' : 'Connectez-vous pour activer les notifications par e-mail.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigatePath('/alertes')}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#1D4ED8] text-white font-bold text-xs shrink-0 cursor-pointer"
          >
            Gérer mes alertes
          </button>
        </div>
      )}

      {/* Résultats ou état vide avec action suivante */}
      {sortedProperties.length === 0 ? (
        <EmptyState
          icon={Search}
          title="Aucun bien ne correspond à ces critères"
          description="Essayez d'élargir votre budget, de choisir une autre commune ou de réinitialiser les filtres."
          actionLabel="Réinitialiser les filtres"
          onAction={resetFilters}
          secondaryLabel="Demander à la conciergerie"
          onSecondaryAction={() => onNavigatePath('/conciergerie')}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {sortedProperties.map((property) => (
            <PropertyCard
              key={property.id}
              property={property}
              onShare={onShareProperty}
            />
          ))}
        </div>
      )}

      {/* Modale de sauvegarde nommée d'une recherche avec choix de fréquence */}
      {isSaveModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsSaveModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="save-search-modal-title"
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="save-search-modal-title" className="text-base font-extrabold text-slate-900">
                  Enregistrer cette recherche
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Donnez un nom à votre recherche et choisissez la fréquence d’alerte.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsSaveModalOpen(false)}
                aria-label="Fermer"
                className="w-9 h-9 rounded-xl hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmSaveSearch} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="saved-search-name" className="block text-xs font-bold text-slate-700">
                  Nom de la recherche
                </label>
                <input
                  id="saved-search-name"
                  type="text"
                  required
                  maxLength={160}
                  value={searchTitle}
                  onChange={(e) => setSearchTitle(e.target.value)}
                  placeholder="Ex: Appartement 3 ch. à Gombe"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div className="space-y-1">
                <span className="block text-xs font-bold text-slate-700">Filtres inclus</span>
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 leading-relaxed">
                  {filterSummaryParts.join(' · ')}
                </p>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-bold text-slate-700">Fréquence des alertes</span>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setNotifyFrequency('instant')}
                    className={`min-h-[42px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      notifyFrequency === 'instant'
                        ? 'bg-white text-[#1D4ED8] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Immédiate
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotifyFrequency('daily')}
                    className={`min-h-[42px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      notifyFrequency === 'daily'
                        ? 'bg-white text-[#1D4ED8] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Quotidienne
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  {notifyFrequency === 'instant'
                    ? 'Alerte dans l’application et par e-mail dès qu’un nouveau bien correspond.'
                    : 'Un récapitulatif quotidien groupé des nouvelles annonces correspondantes.'}
                </p>
              </div>

              {!user && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                  <Bell className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Cette recherche sera mémorisée sur votre appareil et synchronisée automatiquement dès votre connexion pour recevoir les e-mails.
                  </span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsSaveModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#0B3EA8] text-white font-bold text-xs cursor-pointer disabled:opacity-60"
                >
                  {isSaving ? 'Enregistrement...' : 'Enregistrer l’alerte'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
