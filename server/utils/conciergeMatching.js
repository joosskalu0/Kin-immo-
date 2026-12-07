/**
 * Utilitaires partagés Conciergerie P2 (Backend Express + MySQL)
 * - 5 services officiels
 * - 5 statuts canoniques (nouvelle, en_cours, proposition_envoyee, terminee, annulee)
 * - Validation simple 5 champs + critères facultatifs
 * - Normalisation téléphone RDC / international pour le suivi sécurisé
 * - Algorithme de matching déterministe et explicable sur 100 points
 */

const CONCIERGE_SERVICES_P2 = [
  'Recherche de bien sur mesure',
  'Visite accompagnée',
  'Vérification de documents',
  'Mise en relation avec un juriste ou un notaire',
  'Estimation ou demande de devis sur mesure',
  'Autre demande',
];

const CANONICAL_STATUSES_P2 = [
  'nouvelle',
  'en_cours',
  'proposition_envoyee',
  'terminee',
  'annulee',
];

const STATUS_LABELS_FR = {
  nouvelle: 'Nouvelle',
  en_cours: 'En cours',
  proposition_envoyee: 'Proposition envoyée',
  terminee: 'Terminée',
  annulee: 'Annulée',
};

function sanitizeStr(val) {
  if (typeof val !== 'string') return '';
  return val.trim().replace(/[<>]/g, '');
}

function normalizeStr(val) {
  if (!val) return '';
  return String(val)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function normalizeServiceLabel(rawService) {
  const raw = String(rawService || '').trim();
  if (!raw) return 'Recherche de bien sur mesure';
  const low = raw.toLowerCase();
  if (low.includes('devis') || low.includes('estimation')) {
    return 'Estimation ou demande de devis sur mesure';
  }
  if (low.includes('sur mesure') || low.includes('recherche de bien')) return 'Recherche de bien sur mesure';
  if (low.includes('visite')) return 'Visite accompagnée';
  if (low.includes('document') || low.includes('vérification') || low.includes('verification')) {
    return 'Vérification de documents';
  }
  if (low.includes('juriste') || low.includes('notaire')) {
    return 'Mise en relation avec un juriste ou un notaire';
  }
  if (low.includes('autre')) return 'Autre demande';
  return 'Recherche de bien sur mesure';
}

function normalizeConciergeStatusP2(rawStatus) {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (!s || s === 'new' || s === 'nouveau' || s === 'nouvelle') return 'nouvelle';
  if (
    s === 'en_cours' ||
    s === 'en cours' ||
    s === 'searching' ||
    s === 'visit_scheduled' ||
    s === 'negotiation'
  ) {
    return 'en_cours';
  }
  if (
    s === 'proposition_envoyee' ||
    s === 'proposition envoyée' ||
    s === 'proposition envoyee' ||
    s === 'properties_found'
  ) {
    return 'proposition_envoyee';
  }
  if (s === 'terminee' || s === 'terminée' || s === 'completed' || s === 'traite') {
    return 'terminee';
  }
  if (s === 'annulee' || s === 'annulée' || s === 'cancelled' || s === 'archive') {
    return 'annulee';
  }
  return 'nouvelle';
}

function toLegacyMysqlStatus(p2Status) {
  const canonical = normalizeConciergeStatusP2(p2Status);
  switch (canonical) {
    case 'en_cours':
      return 'searching';
    case 'proposition_envoyee':
      return 'properties_found';
    case 'terminee':
      return 'completed';
    case 'annulee':
      return 'cancelled';
    case 'nouvelle':
    default:
      return 'new';
  }
}

function normalizePhoneKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00243') && digits.length > 9) return digits.slice(-9);
  if (digits.startsWith('243') && digits.length >= 11) return digits.slice(-9);
  if (digits.startsWith('0') && digits.length >= 9) return digits.slice(-9);
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

function phonesMatch(phoneA, phoneB) {
  const keyA = normalizePhoneKey(phoneA);
  const keyB = normalizePhoneKey(phoneB);
  if (!keyA || !keyB || keyA.length < 6 || keyB.length < 6) return false;
  return keyA === keyB;
}

const TYPE_EQUIVALENCES = {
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

const NEARBY_COMMUNES = {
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

function extractSignalsFromDescription(description) {
  const norm = normalizeStr(description);
  let inferredIntent = null;
  if (/\b(louer|location|loyer|mensuel|par mois|bail)\b/.test(norm)) {
    inferredIntent = 'for-rent';
  } else if (/\b(acheter|achat|vente|vendre|acquerir)\b/.test(norm)) {
    inferredIntent = 'for-sale';
  }

  let inferredType = null;
  if (/\bvilla\b/.test(norm)) inferredType = 'villa';
  else if (/\b(appartement|appart|studio|penthouse)\b/.test(norm)) inferredType = 'apartment';
  else if (/\bmaison\b/.test(norm)) inferredType = 'house';
  else if (/\b(terrain|parcelle|concession)\b/.test(norm)) inferredType = 'land';
  else if (/\bbureau\b/.test(norm)) inferredType = 'office';
  else if (/\b(local|commercial|magasin|boutique|entrepot)\b/.test(norm)) inferredType = 'commercial';

  let inferredBedrooms = null;
  const chMatch = norm.match(/(\d+)\s*(?:chambre|chambres|ch\b|pieces)/);
  if (chMatch) {
    const n = parseInt(chMatch[1], 10);
    if (!Number.isNaN(n) && n > 0 && n <= 20) inferredBedrooms = n;
  }

  const keywords = FEATURE_KEYWORDS.filter((kw) => norm.includes(kw));

  return { inferredIntent, inferredType, inferredBedrooms, keywords, norm };
}

function resolveRequestIntent(request, descSignals) {
  const rawProject = normalizeStr(request.project_type || request.projet);
  if (rawProject === 'rent' || rawProject === 'louer' || rawProject.includes('location')) return 'for-rent';
  if (
    rawProject === 'sale' ||
    rawProject === 'acheter' ||
    rawProject.includes('achat') ||
    rawProject.includes('terrain')
  ) {
    return 'for-sale';
  }
  return descSignals.inferredIntent;
}

function parsePropertyImages(rawImages) {
  if (Array.isArray(rawImages)) return rawImages;
  if (typeof rawImages === 'string') {
    const trimmed = rawImages.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [trimmed];
  }
  return [];
}

function parseAmenities(rawAmenities) {
  if (Array.isArray(rawAmenities)) return rawAmenities;
  if (typeof rawAmenities === 'string') {
    const trimmed = rawAmenities.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function calculatePropertyMatchScore(request, property, exchangeRate = 2800) {
  const reasons = [];
  const isPublished =
    property.published !== false &&
    property.published !== 0 &&
    property.is_suspended !== true &&
    property.is_suspended !== 1 &&
    property.isSuspended !== true &&
    property.soft_hidden_by_plan !== true &&
    property.soft_hidden_by_plan !== 1 &&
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
  const propIntent =
    property.status === 'for-rent' ? 'for-rent' : property.status === 'for-sale' ? 'for-sale' : null;

  // 1. Localisation (max 35 pts)
  let locationScore = 0;
  const reqCommune = normalizeStr(request.commune || request.localisation?.commune);
  const reqQuartier = normalizeStr(request.quartier || request.localisation?.quartier);
  const propCommune = normalizeStr(property.commune);
  const propQuartier = normalizeStr(property.quartier);
  const propAddress = normalizeStr(property.address);
  const propRef = normalizeStr(property.referencePoint || property.reference_point);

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

  // 2. Budget avec conversion USD/CDF (max 30 pts)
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

  // 3. Type de bien + Intention + Mots-clés (max 25 pts)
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

  const amenities = parseAmenities(property.amenities);
  const propFullText = normalizeStr(`${property.title || ''} ${property.description || ''} ${amenities.join(' ')}`);
  const matchedKeywords = descSignals.keywords.filter((kw) => propFullText.includes(kw));
  if (matchedKeywords.length > 0) {
    const kwPoints = Math.min(5, matchedKeywords.length * 2 + 1);
    typeScore += kwPoints;
    reasons.push(`Critères trouvés : ${matchedKeywords.slice(0, 3).join(', ')} (+${kwPoints})`);
  }

  // 4. Chambres & Qualité (max 10 pts)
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
  const images = parsePropertyImages(property.images);
  if (images.length > 0) qualityScore += 2;
  if (property.featured || Number(property.viewsCount || property.views_count || 0) > 0) qualityScore += 2;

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

function findMatchingPropertiesForRequest(request, properties, options = {}) {
  const { minScore = 25, limit = 15, exchangeRate = 2800 } = options;
  const safeProps = Array.isArray(properties) ? properties : [];
  const results = [];

  for (const property of safeProps) {
    if (!property || typeof property !== 'object') continue;
    const breakdown = calculatePropertyMatchScore(request, property, exchangeRate);
    if (breakdown.totalScore >= minScore && breakdown.isAvailable && breakdown.isPublished) {
      results.push({
        property: {
          ...property,
          images: parsePropertyImages(property.images),
          amenities: parseAmenities(property.amenities),
        },
        score: breakdown.totalScore,
        breakdown,
      });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const featA = Boolean(a.property.featured);
    const featB = Boolean(b.property.featured);
    if (featB !== featA) return featB ? 1 : -1;
    const viewsA = Number(a.property.viewsCount || a.property.views_count || 0);
    const viewsB = Number(b.property.viewsCount || b.property.views_count || 0);
    return viewsB - viewsA;
  });

  return results.slice(0, limit);
}

module.exports = {
  CONCIERGE_SERVICES_P2,
  CANONICAL_STATUSES_P2,
  STATUS_LABELS_FR,
  sanitizeStr,
  normalizeServiceLabel,
  normalizeConciergeStatusP2,
  toLegacyMysqlStatus,
  normalizePhoneKey,
  phonesMatch,
  calculatePropertyMatchScore,
  findMatchingPropertiesForRequest,
  parsePropertyImages,
};
