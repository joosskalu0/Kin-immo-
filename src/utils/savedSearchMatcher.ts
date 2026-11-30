import { Property, PropertyFilters, SavedSearch } from '../types';
import { evaluateFavoriteAvailability } from './propertyAvailability';
import { isPropertyPubliclyVisible } from './boostHelpers';

const PROPERTY_TYPE_LABELS_FR: Record<string, string> = {
  apartment: 'Appartement',
  house: 'Maison',
  villa: 'Villa',
  office: 'Bureau',
  land: 'Terrain',
  commercial: 'Local commercial',
  penthouse: 'Penthouse',
};

export function normalizeSavedSearchFilters(raw?: Partial<PropertyFilters> | null): PropertyFilters {
  const f = raw && typeof raw === 'object' ? raw : {};
  const maxPriceNum = Number(f.maxPrice);
  const minPriceNum = Number(f.minPrice);
  const minBedroomsNum = Number(f.minBedrooms);
  const minAreaNum = Number(f.minArea);

  const normalized: PropertyFilters = {};
  if (typeof f.searchQuery === 'string' && f.searchQuery.trim()) {
    normalized.searchQuery = f.searchQuery.trim();
  }
  if (typeof f.city === 'string' && f.city.trim()) {
    normalized.city = f.city.trim();
  }
  if (typeof f.commune === 'string' && f.commune.trim() && f.commune !== 'all') {
    normalized.commune = f.commune.trim();
  }
  if (typeof f.quartier === 'string' && f.quartier.trim() && f.quartier !== 'all') {
    normalized.quartier = f.quartier.trim();
  }
  if (typeof f.avenue === 'string' && f.avenue.trim()) {
    normalized.avenue = f.avenue.trim();
  }
  if (typeof f.type === 'string' && f.type.trim() && f.type !== 'all') {
    normalized.type = f.type as PropertyFilters['type'];
  }
  if (typeof f.status === 'string' && f.status.trim() && f.status !== 'all') {
    normalized.status = f.status as PropertyFilters['status'];
  }
  if (Number.isFinite(minPriceNum) && minPriceNum > 0) {
    normalized.minPrice = minPriceNum;
  }
  if (Number.isFinite(maxPriceNum) && maxPriceNum > 0 && maxPriceNum < 5000000) {
    normalized.maxPrice = maxPriceNum;
  }
  if (Number.isFinite(minBedroomsNum) && minBedroomsNum > 0) {
    normalized.minBedrooms = minBedroomsNum;
  }
  if (Number.isFinite(minAreaNum) && minAreaNum > 0) {
    normalized.minArea = minAreaNum;
  }
  if (f.customFields && typeof f.customFields === 'object') {
    const cleanCustom: Record<string, any> = {};
    for (const [k, v] of Object.entries(f.customFields)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        cleanCustom[k] = v;
      }
    }
    if (Object.keys(cleanCustom).length > 0) {
      normalized.customFields = cleanCustom;
    }
  }
  return normalized;
}

export function formatSavedSearchSummaryParts(filters?: Partial<PropertyFilters> | null): string[] {
  const f = normalizeSavedSearchFilters(filters);
  const parts: string[] = [];

  if (f.status === 'for-rent') parts.push('À louer');
  else if (f.status === 'for-sale') parts.push('À vendre');
  else if (f.status === 'open-house') parts.push('Visite libre');

  if (f.type && f.type !== 'all') {
    parts.push(PROPERTY_TYPE_LABELS_FR[f.type] || f.type);
  }

  if (f.commune && f.commune !== 'all') {
    parts.push(f.commune);
  }
  if (f.quartier && f.quartier !== 'all') {
    parts.push(f.quartier);
  }
  if (f.avenue) {
    parts.push(f.avenue);
  }
  if (f.minPrice && f.minPrice > 0) {
    parts.push(`≥ ${f.minPrice.toLocaleString('fr-FR')} USD`);
  }
  if (f.maxPrice && f.maxPrice > 0) {
    parts.push(`≤ ${f.maxPrice.toLocaleString('fr-FR')} USD`);
  }
  if (f.minBedrooms && f.minBedrooms > 0) {
    parts.push(`${f.minBedrooms}+ ch.`);
  }
  if (f.minArea && f.minArea > 0) {
    parts.push(`${f.minArea}+ m²`);
  }
  if (f.searchQuery) {
    parts.push(`« ${f.searchQuery} »`);
  }

  return parts.length > 0 ? parts : ['Tout Kinshasa'];
}

export function suggestSavedSearchTitle(filters?: Partial<PropertyFilters> | null): string {
  const parts = formatSavedSearchSummaryParts(filters);
  return parts.slice(0, 3).join(' · ');
}

export function normalizeAlertFrequency(freq?: string | null): SavedSearch['notifyFrequency'] {
  const clean = String(freq || '').trim().toLowerCase();
  if (clean === 'daily' || clean === 'quotidienne') return 'daily';
  return 'instant';
}

export function doesPropertyMatchSavedSearch(
  property: Property,
  rawFilters: Partial<PropertyFilters> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!property) return false;

  const lifecycle = String(property.listingStatus || '').toUpperCase();
  if (
    property.published === false ||
    property.softHiddenByPlan === true ||
    property.fraudStatus === 'suspect' ||
    property.isSuspended === true ||
    property.suspended === true ||
    lifecycle === 'DRAFT' ||
    lifecycle === 'ARCHIVED' ||
    lifecycle === 'PENDING_REVIEW' ||
    lifecycle === 'SUSPENDED' ||
    lifecycle === 'HIDDEN' ||
    !isPropertyPubliclyVisible(property)
  ) {
    return false;
  }

  const availability = evaluateFavoriteAvailability(property, nowMs);
  if (!availability.isAvailable) {
    return false;
  }

  const filters = normalizeSavedSearchFilters(rawFilters);

  if (filters.status && filters.status !== 'all') {
    if (String(property.status || '').toLowerCase() !== String(filters.status).toLowerCase()) {
      return false;
    }
  }

  if (filters.type && filters.type !== 'all') {
    if (String(property.type || '').toLowerCase() !== String(filters.type).toLowerCase()) {
      return false;
    }
  }

  if (filters.commune && filters.commune !== 'all') {
    const target = filters.commune.toLowerCase();
    if (
      !(property.commune || '').toLowerCase().includes(target) &&
      !(property.address || '').toLowerCase().includes(target)
    ) {
      return false;
    }
  }

  if (filters.quartier && filters.quartier !== 'all') {
    const target = filters.quartier.toLowerCase();
    if (
      !(property.quartier || '').toLowerCase().includes(target) &&
      !(property.address || '').toLowerCase().includes(target)
    ) {
      return false;
    }
  }

  if (filters.avenue) {
    const target = filters.avenue.toLowerCase();
    if (
      !(property.avenue || '').toLowerCase().includes(target) &&
      !(property.address || '').toLowerCase().includes(target)
    ) {
      return false;
    }
  }

  if (filters.minPrice && Number(property.price || 0) < filters.minPrice) {
    return false;
  }
  if (filters.maxPrice && Number(property.price || 0) > filters.maxPrice) {
    return false;
  }
  if (filters.minBedrooms && Number(property.bedrooms || 0) < filters.minBedrooms) {
    return false;
  }
  if (filters.minArea && Number(property.area || 0) < filters.minArea) {
    return false;
  }

  if (filters.searchQuery) {
    const tokens = filters.searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const amenitiesText = Array.isArray(property.amenities) ? property.amenities.join(' ').toLowerCase() : '';
    const customFieldsText = property.customFields
      ? Object.values(property.customFields)
          .filter((v) => typeof v === 'string' || typeof v === 'number')
          .join(' ')
          .toLowerCase()
      : '';
    const corpus = [
      property.title,
      property.description || '',
      property.type || '',
      property.city || '',
      property.address || '',
      property.commune || '',
      property.quartier || '',
      property.avenue || '',
      property.referencePoint || '',
      amenitiesText,
      customFieldsText,
    ]
      .join(' ')
      .toLowerCase();

    if (!tokens.every((t) => corpus.includes(t))) {
      return false;
    }
  }

  if (filters.customFields && Object.keys(filters.customFields).length > 0) {
    for (const [key, val] of Object.entries(filters.customFields)) {
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        const propVal = property.customFields?.[key];
        if (!propVal || !String(propVal).toLowerCase().includes(String(val).toLowerCase())) {
          return false;
        }
      }
    }
  }

  return true;
}
