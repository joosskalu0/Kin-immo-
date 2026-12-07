import { Property, ConciergeRequest } from '../types/index';

export interface MatchScoreBreakdown {
  locationScore: number;     // max 35
  typeScore: number;         // max 25 (type + intention + mots-clés description)
  budgetScore: number;       // max 30
  bedroomsScore: number;     // max 6
  bathroomsScore: number;    // max 4 (qualité & fraîcheur / équipements)
  totalScore: number;        // max 100
  reasons: string[];
  isAvailable: boolean;
  isPublished: boolean;
}

export interface PropertyMatchResult {
  property: Property;
  score: number;
  breakdown: MatchScoreBreakdown;
}

function normalizeStr(val?: string | null): string {
  if (!val) return '';
  return String(val)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

const TYPE_EQUIVALENCES: Record<string, string[]> = {
  appartement: ['apartment', 'penthouse', 'appartement', 'studio'],
  apartment: ['apartment', 'penthouse', 'appartement', 'studio'],
  penthouse: ['penthouse', 'apartment', 'appartement'],
  studio: ['apartment', 'appartement', 'studio'],
  villa: ['villa', 'house', 'maison'],
  maison: ['house', 'villa', 'maison'],
  house: ['house', 'villa', 'maison'],
  terrain: ['land', 'terrain', 'parcelle'],
  land: ['land', 'terrain', 'parcelle'],
  bureau: ['office', 'commercial', 'bureau'],
  office: ['office', 'commercial', 'bureau'],
  'local commercial': ['commercial', 'office', 'local commercial'],
  commercial: ['commercial', 'office', 'local commercial'],
};

const NEARBY_COMMUNES: Record<string, string[]> = {
  gombe: ['lingwala', 'barumbu', 'kintambo', 'ngaliema'],
  ngaliema: ['kintambo', 'gombe', 'mont-ngafula', 'bandalungwa'],
  limete: ['kalamu', 'matete', 'barumbu', 'masina', 'ndjili'],
  kintambo: ['ngaliema', 'gombe', 'bandalungwa'],
  'mont-ngafula': ['ngaliema', 'lemba', 'selembao'],
  bandalungwa: ['kintambo', 'ngaliema', 'kasa-vubu', 'lingwala'],
  lemba: ['limete', 'matete', 'mont-ngafula', 'kisenso'],
};

const FEATURE_KEYWORDS = [
  'piscine',
  'meuble',
  'jardin',
  'parking',
  'garage',
  'generateur',
  'groupe',
  'securite',
  'gardien',
  'climatisation',
  'forage',
  'fleuve',
  'terrasse',
  'titre',
  'certificat',
];

function extractSignalsFromDescription(description: string) {
  const norm = normalizeStr(description);
  let inferredIntent: 'for-rent' | 'for-sale' | null = null;
  if (/\b(louer|location|loyer|mensuel|par mois|bail)\b/.test(norm)) {
    inferredIntent = 'for-rent';
  } else if (/\b(acheter|achat|vente|vendre|acquerir)\b/.test(norm)) {
    inferredIntent = 'for-sale';
  }

  let inferredType: string | null = null;
  if (/\bvilla\b/.test(norm)) inferredType = 'villa';
  else if (/\b(appartement|appart|studio|penthouse)\b/.test(norm)) inferredType = 'apartment';
  else if (/\bmaison\b/.test(norm)) inferredType = 'house';
  else if (/\b(terrain|parcelle|concession)\b/.test(norm)) inferredType = 'land';
  else if (/\bbureau\b/.test(norm)) inferredType = 'office';
  else if (/\b(local|commercial|magasin|boutique|entrepot)\b/.test(norm)) inferredType = 'commercial';

  let inferredBedrooms: number | null = null;
  const chMatch = norm.match(/(\d+)\s*(?:chambre|chambres|ch\b|pieces)/);
  if (chMatch) {
    const n = parseInt(chMatch[1], 10);
    if (!Number.isNaN(n) && n > 0 && n <= 20) inferredBedrooms = n;
  }

  const keywords = FEATURE_KEYWORDS.filter((kw) => norm.includes(kw));

  return { inferredIntent, inferredType, inferredBedrooms, keywords, norm };
}

function resolveRequestIntent(request: Partial<ConciergeRequest>, descSignals: ReturnType<typeof extractSignalsFromDescription>) {
  const rawProject = normalizeStr(request.project_type || request.projet);
  if (rawProject === 'rent' || rawProject === 'louer' || rawProject.includes('location')) return 'for-rent';
  if (rawProject === 'sale' || rawProject === 'acheter' || rawProject.includes('achat') || rawProject.includes('terrain')) {
    return 'for-sale';
  }
  return descSignals.inferredIntent;
}

/**
 * Calcule le score de correspondance d'un bien pour une demande de conciergerie (0 à 100 points)
 */
export function calculatePropertyMatch(
  request: Partial<ConciergeRequest>,
  property: Property,
  exchangeRate: number = 2800
): MatchScoreBreakdown {
  const reasons: string[] = [];

  const isPublished =
    property.published !== false &&
    property.isSuspended !== true &&
    property.softHiddenByPlan !== true;
  const isAvailable = property.status !== 'sold';

  if (!isPublished || !isAvailable) {
    return {
      locationScore: 0,
      typeScore: 0,
      budgetScore: 0,
      bedroomsScore: 0,
      bathroomsScore: 0,
      totalScore: 0,
      reasons: [!isPublished ? 'Annonce non publiée ou suspendue' : 'Bien déjà vendu / indisponible'],
      isAvailable,
      isPublished,
    };
  }

  const descText = `${request.description || ''} ${request.notes || ''} ${request.client?.message || ''}`;
  const descSignals = extractSignalsFromDescription(descText);
  const reqIntent = resolveRequestIntent(request, descSignals);
  const propIntent = property.status === 'for-rent' ? 'for-rent' : property.status === 'for-sale' ? 'for-sale' : null;

  // 1. Localisation (max 35 pts)
  let locationScore = 0;
  const reqCommune = normalizeStr(request.commune || request.localisation?.commune);
  const reqQuartier = normalizeStr(request.quartier || request.localisation?.quartier);
  const propCommune = normalizeStr(property.commune);
  const propQuartier = normalizeStr(property.quartier);
  const propAddress = normalizeStr(property.address);
  const propRef = normalizeStr(property.referencePoint);

  if (reqCommune && !reqCommune.includes('autre')) {
    const isCommuneExact =
      propCommune === reqCommune ||
      (propCommune && reqCommune && (propCommune.includes(reqCommune) || reqCommune.includes(propCommune))) ||
      propAddress.includes(reqCommune);

    if (isCommuneExact) {
      locationScore = 30;
      const quartierMatch =
        (reqQuartier &&
          ((propQuartier && (propQuartier.includes(reqQuartier) || reqQuartier.includes(propQuartier))) ||
            propAddress.includes(reqQuartier) ||
            propRef.includes(reqQuartier))) ||
        (propQuartier && descSignals.norm.includes(propQuartier));

      if (quartierMatch) {
        locationScore = 35;
        reasons.push(`Commune (${property.commune}) et secteur (${property.quartier || reqQuartier}) alignés (+35)`);
      } else {
        reasons.push(`Commune exacte : ${property.commune} (+30)`);
      }
    } else {
      const neighbors = NEARBY_COMMUNES[reqCommune] || [];
      if (neighbors.includes(propCommune)) {
        locationScore = 16;
        reasons.push(`Commune voisine de ${request.commune} : ${property.commune} (+16)`);
      } else if (reqQuartier && (propAddress.includes(reqQuartier) || propRef.includes(reqQuartier))) {
        locationScore = 16;
        reasons.push(`Proche du secteur recherché (${reqQuartier}) (+16)`);
      }
    }
  } else {
    locationScore = 18;
    reasons.push(`Localisation ouverte (${property.commune}) (+18)`);
  }

  // 2. Budget compatible avec conversion USD/CDF (max 30 pts)
  let budgetScore = 0;
  const rawBudgetMax = Number(request.budget_max || request.budget?.max || 0);
  const rawBudgetMin = Number(request.budget_min ?? request.budget?.min ?? 0);
  const reqCurrency = String(request.currency || request.budget?.devise || 'USD').toUpperCase();
  const propCurrency = String(property.currency || 'USD').toUpperCase();
  const propPrice = Number(property.price) || 0;

  let normalizedPrice = propPrice;
  if (reqCurrency === 'CDF' && propCurrency === 'USD') {
    normalizedPrice = propPrice * exchangeRate;
  } else if (reqCurrency === 'USD' && propCurrency === 'CDF') {
    normalizedPrice = propPrice / exchangeRate;
  }

  if (rawBudgetMax <= 0) {
    budgetScore = 20;
    reasons.push('Budget ouvert (+20)');
  } else if (normalizedPrice > 0) {
    if (normalizedPrice <= rawBudgetMax) {
      if (rawBudgetMin > 0 && normalizedPrice < rawBudgetMin * 0.65) {
        budgetScore = 20;
        reasons.push(`Prix très inférieur au seuil (${propPrice.toLocaleString()} ${propCurrency}) (+20)`);
      } else {
        budgetScore = 30;
        reasons.push(`Dans votre budget (${propPrice.toLocaleString()} ${propCurrency}) (+30)`);
      }
    } else if (normalizedPrice <= rawBudgetMax * 1.15) {
      budgetScore = 18;
      reasons.push(`Légèrement au-dessus (+15 % max, négociable) (+18)`);
    } else if (normalizedPrice <= rawBudgetMax * 1.3) {
      budgetScore = 8;
      reasons.push(`Proche du plafond budgétaire (+8)`);
    }
  }

  // 3. Type de bien + Intention (location/vente) + Mots-clés description (max 25 pts)
  let typeScore = 0;
  const rawReqType = normalizeStr(request.property_type || request.typeBien);
  const effectiveReqType = rawReqType && rawReqType !== 'autre' ? rawReqType : descSignals.inferredType || '';
  const propType = normalizeStr(property.type);

  if (!effectiveReqType) {
    typeScore += 10;
    reasons.push(`Type disponible : ${property.type} (+10)`);
  } else {
    const equivalents = TYPE_EQUIVALENCES[effectiveReqType] || [effectiveReqType];
    const isExactType = equivalents.some((eq) => propType === eq || propType.includes(eq) || eq.includes(propType));
    if (isExactType) {
      typeScore += 15;
      reasons.push(`Type conforme : ${property.type} (+15)`);
    } else if (
      (effectiveReqType.includes('villa') && propType.includes('house')) ||
      (effectiveReqType.includes('appart') && propType.includes('penthouse'))
    ) {
      typeScore += 12;
      reasons.push(`Type proche : ${property.type} (+12)`);
    }
  }

  let intentConflict = false;
  if (reqIntent && propIntent) {
    if (reqIntent === propIntent) {
      typeScore += 5;
      reasons.push(reqIntent === 'for-rent' ? 'Offre en location (+5)' : 'Offre en vente (+5)');
    } else {
      intentConflict = true;
    }
  } else {
    typeScore += 3;
  }

  const propFullText = normalizeStr(
    `${property.title || ''} ${property.description || ''} ${(property.amenities || []).join(' ')}`
  );
  const matchedKeywords = descSignals.keywords.filter((kw) => propFullText.includes(kw));
  if (matchedKeywords.length > 0) {
    const kwPoints = Math.min(5, matchedKeywords.length * 2 + 1);
    typeScore += kwPoints;
    reasons.push(`Critères trouvés : ${matchedKeywords.slice(0, 3).join(', ')} (+${kwPoints})`);
  }

  // 4. Chambres & Qualité d'annonce (max 10 pts : 6 + 4)
  let bedroomsScore = 0;
  const reqBedrooms = request.bedrooms ?? request.caracteristiques?.chambres ?? descSignals.inferredBedrooms ?? null;
  const propBedrooms = Number(property.bedrooms || 0);
  const isNonResidential = ['land', 'terrain', 'office', 'bureau', 'commercial'].some(
    (t) => effectiveReqType.includes(t) || propType.includes(t)
  );

  if (reqBedrooms === null || reqBedrooms === undefined || reqBedrooms <= 0 || isNonResidential) {
    bedroomsScore = 6;
  } else if (propBedrooms >= reqBedrooms) {
    bedroomsScore = 6;
    reasons.push(`${propBedrooms} chambre${propBedrooms > 1 ? 's' : ''} (+6)`);
  } else if (propBedrooms === reqBedrooms - 1) {
    bedroomsScore = 3;
    reasons.push(`${propBedrooms} ch. (1 de moins que demandé) (+3)`);
  }

  let qualityScore = 0;
  if (Array.isArray(property.images) && property.images.length > 0) qualityScore += 2;
  if (property.featured || (property.viewsCount || 0) > 0) qualityScore += 2;

  let rawTotal = locationScore + typeScore + budgetScore + bedroomsScore + qualityScore;
  if (intentConflict) {
    rawTotal = Math.max(0, rawTotal - 35);
    reasons.push('Type de transaction différent (vente vs location)');
  }

  const totalScore = Math.min(100, Math.round(rawTotal));

  return {
    locationScore,
    typeScore,
    budgetScore,
    bedroomsScore,
    bathroomsScore: qualityScore,
    totalScore,
    reasons,
    isAvailable,
    isPublished,
  };
}

/**
 * Recherche et ordonne les biens correspondants aux critères d'une demande
 */
export function findMatchingProperties(
  request: Partial<ConciergeRequest>,
  properties: Property[],
  options: {
    minScore?: number;
    limit?: number;
    exchangeRate?: number;
  } = {}
): PropertyMatchResult[] {
  const { minScore = 25, limit = 20, exchangeRate = 2800 } = options;

  const safeProperties = Array.isArray(properties) ? properties : [];
  const results: PropertyMatchResult[] = [];

  for (const property of safeProperties) {
    if (!property || typeof property !== 'object') continue;
    const breakdown = calculatePropertyMatch(request, property, exchangeRate);

    if (breakdown.totalScore >= minScore && breakdown.isAvailable && breakdown.isPublished) {
      results.push({
        property,
        score: breakdown.totalScore,
        breakdown,
      });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.property.featured !== a.property.featured) return b.property.featured ? 1 : -1;
    return (b.property.viewsCount || 0) - (a.property.viewsCount || 0);
  });

  return results.slice(0, limit);
}
