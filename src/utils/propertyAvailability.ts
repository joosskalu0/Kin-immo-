import { Property } from '../types';

export const LISTING_EXPIRATION_DAYS = 90;
export const LISTING_EXPIRATION_MS = LISTING_EXPIRATION_DAYS * 24 * 60 * 60 * 1000;

export type FavoriteAvailabilityReason = 'available' | 'rented' | 'sold' | 'expired';

export interface FavoriteAvailabilityEvaluation {
  isAvailable: boolean;
  reason: FavoriteAvailabilityReason;
  label: string;
  description: string;
  tone: 'emerald' | 'amber' | 'rose' | 'slate';
}

function parseDateMs(value: unknown): number | null {
  if (!value || typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Évalue la disponibilité réelle d'une annonce enregistrée en favori.
 * Détecte :
 * - Louée : listingStatus === 'RENTED' ou availability_status === 'rented'
 * - Vendue : status === 'sold', listingStatus === 'SOLD' ou availability_status === 'sold'
 * - Expirée : statut expiré/archivé/désactivé/suspendu/masqué, trust_status === 'expired' ou > 90 jours sans mise à jour
 */
export function evaluateFavoriteAvailability(
  property: Partial<Property> | null | undefined,
  nowMs: number = Date.now()
): FavoriteAvailabilityEvaluation {
  if (!property) {
    return {
      isAvailable: false,
      reason: 'expired',
      label: 'Annonce expirée ou supprimée',
      description: 'Cette annonce n’est plus active sur Kinimmo.',
      tone: 'slate',
    };
  }

  const lifecycle = String(property.listingStatus || '').trim().toUpperCase();
  const status = String(property.status || '').trim().toLowerCase();
  const availability = String(property.availability_status || '').trim().toLowerCase();
  const trustStatus = String(property.trust_status || '').trim().toLowerCase();

  if (status === 'sold' || lifecycle === 'SOLD' || availability === 'sold') {
    return {
      isAvailable: false,
      reason: 'sold',
      label: 'Bien vendu',
      description: 'Ce bien a été déclaré vendu et n’est plus disponible.',
      tone: 'rose',
    };
  }

  if (lifecycle === 'RENTED' || availability === 'rented' || status === 'rented') {
    return {
      isAvailable: false,
      reason: 'rented',
      label: 'Bien loué',
      description: 'Ce bien a déjà trouvé preneur et est actuellement loué.',
      tone: 'amber',
    };
  }

  const isExplicitlyExpired =
    lifecycle === 'ARCHIVED' ||
    lifecycle === 'EXPIRED' ||
    lifecycle === 'SUSPENDED' ||
    lifecycle === 'HIDDEN' ||
    property.published === false ||
    property.softHiddenByPlan === true ||
    property.isSuspended === true ||
    property.suspended === true ||
    property.isAvailable === false ||
    trustStatus === 'expired' ||
    trustStatus === 'suspended' ||
    availability === 'withdrawn';

  if (isExplicitlyExpired) {
    return {
      isAvailable: false,
      reason: 'expired',
      label: 'Annonce expirée',
      description: 'Cette annonce a expiré ou a été retirée par son annonceur.',
      tone: 'slate',
    };
  }

  const lastUpdateMs = parseDateMs(property.updatedAt) ?? parseDateMs(property.createdAt);
  if (lastUpdateMs !== null && nowMs - lastUpdateMs > LISTING_EXPIRATION_MS) {
    return {
      isAvailable: false,
      reason: 'expired',
      label: 'Annonce expirée (+90 jours)',
      description: 'Cette annonce n’a pas été renouvelée depuis plus de 90 jours.',
      tone: 'slate',
    };
  }

  return {
    isAvailable: true,
    reason: 'available',
    label: 'Disponible',
    description: 'Cette annonce est active et disponible.',
    tone: 'emerald',
  };
}
