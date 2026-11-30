import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PropertyCard } from '../PropertyCard';
import { EmptyState, PageHeaderBar } from '../StateFeedback';
import { evaluateFavoriteAvailability } from '../../utils/propertyAvailability';
import { buildSearchPath } from '../../utils/navigation';
import { AlertTriangle, Clock, Heart, Lock, Scale, Search, Trash2 } from 'lucide-react';

interface WishlistPageProps {
  onNavigatePath: (path: string) => void;
  onShareProperty: (propertyId: string) => void;
}

type AvailabilityFilter = 'all' | 'available' | 'unavailable';

export const WishlistPage: React.FC<WishlistPageProps> = ({
  onNavigatePath,
  onShareProperty,
}) => {
  const {
    user,
    wishlist,
    favoriteProperties,
    toggleWishlist,
    compareList,
    setFilters,
  } = useApp();

  const [filterMode, setFilterMode] = useState<AvailabilityFilter>('all');

  const evaluatedItems = useMemo(() => {
    const byId = new Map(favoriteProperties.map((p) => [p.id, p]));
    return wishlist.map((id) => {
      const prop = byId.get(id) || null;
      const availability = evaluateFavoriteAvailability(prop);
      return { id, property: prop, availability };
    });
  }, [wishlist, favoriteProperties]);

  const unavailableCount = useMemo(
    () => evaluatedItems.filter((item) => !item.availability.isAvailable).length,
    [evaluatedItems]
  );
  const availableCount = evaluatedItems.length - unavailableCount;

  const visibleItems = useMemo(() => {
    if (filterMode === 'available') {
      return evaluatedItems.filter((item) => item.availability.isAvailable);
    }
    if (filterMode === 'unavailable') {
      return evaluatedItems.filter((item) => !item.availability.isAvailable);
    }
    return evaluatedItems;
  }, [evaluatedItems, filterMode]);

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeaderBar
        title="Mes favoris"
        subtitle={`${evaluatedItems.length} bien${evaluatedItems.length > 1 ? 's' : ''} enregistré${evaluatedItems.length > 1 ? 's' : ''}`}
        fallbackPath="/"
        rightSlot={
          compareList.length > 0 ? (
            <button
              type="button"
              onClick={() => onNavigatePath('/comparer')}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Scale className="w-4 h-4" />
              <span>Comparer ({compareList.length})</span>
            </button>
          ) : null
        }
      />

      {!user && evaluatedItems.length > 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-slate-700">
            <Lock className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-slate-900">Favoris enregistrés sur cet appareil</p>
              <p className="text-slate-600 mt-0.5">
                Connectez-vous pour synchroniser vos favoris sur votre compte et suivre leur disponibilité partout.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigatePath('/connexion')}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#0B3EA8] text-white font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            Se connecter
          </button>
        </div>
      )}

      {unavailableCount > 0 && (
        <div
          role="status"
          className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 sm:p-4 flex items-start gap-3 text-xs text-amber-950"
        >
          <AlertTriangle className="w-4.5 h-4.5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold">
              {unavailableCount} annonce{unavailableCount > 1 ? 's' : ''} de vos favoris {unavailableCount > 1 ? 'ne sont plus disponibles' : "n'est plus disponible"}
            </p>
            <p className="text-amber-800 leading-relaxed">
              Certains biens enregistrés ont été loués, vendus ou ont expiré. Vous pouvez les retirer ou explorer des biens similaires.
            </p>
          </div>
        </div>
      )}

      {evaluatedItems.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-2xl p-2">
          <div className="flex flex-wrap items-center gap-1">
            {[
              { id: 'all' as AvailabilityFilter, label: `Tous (${evaluatedItems.length})` },
              { id: 'available' as AvailabilityFilter, label: `Disponibles (${availableCount})` },
              { id: 'unavailable' as AvailabilityFilter, label: `Indisponibles (${unavailableCount})` },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilterMode(item.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                  filterMode === item.id
                    ? 'bg-[#1D4ED8] text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onNavigatePath('/alertes')}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <Search className="w-3.5 h-3.5 text-[#1D4ED8]" />
            <span>Gérer mes alertes</span>
          </button>
        </div>
      )}

      {evaluatedItems.length === 0 ? (
        <EmptyState
          icon={Heart}
          title="Aucun bien dans vos favoris"
          description="Appuyez sur le cœur d’une annonce qui vous plaît pour la retrouver facilement ici et vérifier sa disponibilité."
          actionLabel="Rechercher un bien"
          onAction={() => onNavigatePath('/rechercher')}
          secondaryLabel="Voir les biens en vedette"
          onSecondaryAction={() => onNavigatePath('/')}
        />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          icon={Heart}
          title="Aucun favori dans cette catégorie"
          description="Modifiez le filtre ci-dessus pour afficher tous vos biens enregistrés."
          actionLabel="Afficher tous les favoris"
          onAction={() => setFilterMode('all')}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {visibleItems.map(({ id, property, availability }) => {
            if (!property) {
              return (
                <div
                  key={id}
                  className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                      <Clock className="w-4 h-4 text-slate-500" />
                      <span>{availability.label}</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {availability.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => toggleWishlist(id)}
                      className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Retirer des favoris</span>
                    </button>
                  </div>
                </div>
              );
            }

            const warningStyle =
              availability.reason === 'sold'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : availability.reason === 'rented'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-slate-100 border-slate-300 text-slate-800';

            return (
              <div key={id} className="flex flex-col gap-2">
                {!availability.isAvailable && (
                  <div
                    role="status"
                    className={`border rounded-xl px-3.5 py-2.5 flex items-start justify-between gap-2.5 text-xs ${warningStyle}`}
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="font-extrabold">{availability.label}</p>
                        <p className="text-[11px] opacity-90 leading-snug mt-0.5">
                          {availability.description}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleWishlist(property.id)}
                      title="Retirer des favoris"
                      className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white/80 hover:bg-white border border-black/10 font-bold text-[11px] shrink-0 cursor-pointer"
                    >
                      Retirer
                    </button>
                  </div>
                )}

                <div className={!availability.isAvailable ? 'opacity-80' : ''}>
                  <PropertyCard
                    property={property}
                    onShare={onShareProperty}
                  />
                </div>

                {!availability.isAvailable && (
                  <button
                    type="button"
                    onClick={() => {
                      const simStatus = property.status === 'for-rent' ? 'for-rent' : 'for-sale';
                      setFilters((prev) => ({
                        ...prev,
                        commune: property.commune || 'all',
                        type: property.type || 'all',
                        status: simStatus,
                      }));
                      onNavigatePath(
                        buildSearchPath({
                          commune: property.commune,
                          type: property.type,
                          status: simStatus,
                        })
                      );
                    }}
                    className="min-h-[44px] w-full px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-[#1D4ED8] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Voir des biens similaires à {property.commune || 'Kinshasa'}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
