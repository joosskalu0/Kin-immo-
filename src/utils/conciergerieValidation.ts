import {
  ConciergeCanonicalStatus,
  ConciergeRequestStatus,
  ConciergerieProjet,
  ConciergerieService,
  ConciergerieTypeBien,
} from '../types';

export interface ConciergeServiceOption {
  id:
    | 'custom_search'
    | 'accompanied_visit'
    | 'document_verification'
    | 'legal_notary'
    | 'quote_estimate'
    | 'other';
  label: ConciergerieService;
  shortLabel: string;
  description: string;
  budgetHintUsd: string;
  requiresAccount?: boolean;
}

export const CONCIERGE_SERVICES_P2: ConciergeServiceOption[] = [
  {
    id: 'custom_search',
    label: 'Recherche de bien sur mesure',
    shortLabel: 'Recherche sur mesure',
    description: 'Sélection ciblée de biens selon votre commune, votre budget et vos critères.',
    budgetHintUsd: 'Ex : 1500 USD/mois ou 250000 USD',
  },
  {
    id: 'accompanied_visit',
    label: 'Visite accompagnée',
    shortLabel: 'Visite accompagnée',
    description: 'Organisation et accompagnement terrain avec un conseiller dédié à Kinshasa.',
    budgetHintUsd: 'Ex : 1200 USD (budget du bien ciblé)',
  },
  {
    id: 'document_verification',
    label: 'Vérification de documents',
    shortLabel: 'Vérification documents',
    description: 'Contrôle préliminaire des pièces foncières et pièces d’identité avant engagement.',
    budgetHintUsd: 'Ex : 50000 USD (valeur de l’opération)',
  },
  {
    id: 'legal_notary',
    label: 'Mise en relation avec un juriste ou un notaire',
    shortLabel: 'Juriste / Notaire',
    description: 'Orientation vers un professionnel du droit immobilier ou notaire partenaire.',
    budgetHintUsd: 'Ex : 100000 USD (montant de la transaction)',
  },
  {
    id: 'quote_estimate',
    label: 'Estimation ou demande de devis sur mesure',
    shortLabel: 'Devis sur mesure',
    description: 'Devis détaillé d’accompagnement ou estimation personnalisée avec suivi dans votre compte.',
    budgetHintUsd: 'Ex : 150000 USD (valeur du bien ou projet)',
    requiresAccount: true,
  },
  {
    id: 'other',
    label: 'Autre demande',
    shortLabel: 'Autre demande',
    description: 'Gestion locative, relocation ou premier essai d’accompagnement conciergerie.',
    budgetHintUsd: 'Ex : 1000 USD',
  },
];

export const CONCIERGERIE_SERVICES: ConciergerieService[] = CONCIERGE_SERVICES_P2.map((s) => s.label);

export const CONCIERGERIE_PROJETS: ConciergerieProjet[] = [
  'Acheter',
  'Louer',
  'Trouver un terrain',
  'Trouver un local commercial',
  'Autre',
];

export const CONCIERGERIE_TYPES_BIEN: ConciergerieTypeBien[] = [
  'Appartement',
  'Maison',
  'Villa',
  'Terrain',
  'Bureau',
  'Local commercial',
  'Autre',
];

export const CONCIERGE_P2_STATUSES: Array<{
  key: ConciergeCanonicalStatus;
  label: string;
  description: string;
  stepIndex: number;
  badgeClass: string;
  darkBadgeClass: string;
}> = [
  {
    key: 'nouvelle',
    label: 'Nouvelle',
    description: 'Demande enregistrée, en attente de prise en charge.',
    stepIndex: 0,
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    darkBadgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  {
    key: 'en_cours',
    label: 'En cours',
    description: 'Un conseiller analyse votre besoin et prépare la suite.',
    stepIndex: 1,
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    darkBadgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  },
  {
    key: 'proposition_envoyee',
    label: 'Proposition envoyée',
    description: 'Des biens ou réponses ont été transmis pour validation.',
    stepIndex: 2,
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    darkBadgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  },
  {
    key: 'terminee',
    label: 'Terminée',
    description: 'Accompagnement clôturé avec succès.',
    stepIndex: 3,
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    darkBadgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  {
    key: 'annulee',
    label: 'Annulée',
    description: 'Demande annulée.',
    stepIndex: -1,
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    darkBadgeClass: 'bg-slate-700/40 text-slate-300 border-slate-600/60',
  },
];

export function normalizeConciergeStatusP2(rawStatus?: string | null): ConciergeCanonicalStatus {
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

export function getConciergeStatusMeta(rawStatus?: ConciergeRequestStatus | string | null) {
  const key = normalizeConciergeStatusP2(rawStatus);
  return CONCIERGE_P2_STATUSES.find((item) => item.key === key) || CONCIERGE_P2_STATUSES[0];
}

export function normalizeServiceLabel(rawService?: string | null): ConciergerieService {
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

export function isCustomSearchService(rawService?: string | null): boolean {
  return normalizeServiceLabel(rawService) === 'Recherche de bien sur mesure';
}

export const KINSHASA_COMMUNES = [
  'Gombe',
  'Ngaliema',
  'Limete',
  'Kintambo',
  'Mont-Ngafula',
  'Bandalungwa',
  'Barumbu',
  'Bumbu',
  'Kalamu',
  'Kasa-Vubu',
  'Kimbanseke',
  'Kinshasa',
  'Kisenso',
  'Lemba',
  'Lingwala',
  'Makala',
  'Maluku',
  'Masina',
  'Matete',
  'Nsele',
  "N'djili",
  'Ngaba',
  'Ngiri-Ngiri',
  'Selembao',
  'Autre commune / Périphérie',
];

export function sanitizeString(val: any): string {
  if (typeof val !== 'string') return '';
  return val.trim().replace(/[<>]/g, '');
}

export function normalizePhoneKey(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00243') && digits.length > 9) return digits.slice(-9);
  if (digits.startsWith('243') && digits.length >= 11) return digits.slice(-9);
  if (digits.startsWith('0') && digits.length >= 9) return digits.slice(-9);
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

export const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export interface ValidationResult {
  isValid: boolean;
  errors: Record<string, string>;
  sanitized?: any;
}

function inferProjectFromDescription(description: string): ConciergerieProjet {
  const low = description.toLowerCase();
  if (/\b(louer|location|loyer|mensuel|bail|studio|meubl[ée])\b/.test(low)) return 'Louer';
  if (/\b(terrain|parcelle|concession|hectare)\b/.test(low)) return 'Trouver un terrain';
  if (/\b(bureau|commercial|magasin|boutique|entrep[ôo]t)\b/.test(low)) return 'Trouver un local commercial';
  return 'Acheter';
}

function inferPropertyTypeFromDescription(description: string): ConciergerieTypeBien {
  const low = description.toLowerCase();
  if (/\bvilla\b/.test(low)) return 'Villa';
  if (/\b(appartement|appart|studio|penthouse)\b/.test(low)) return 'Appartement';
  if (/\bmaison\b/.test(low)) return 'Maison';
  if (/\b(terrain|parcelle|concession)\b/.test(low)) return 'Terrain';
  if (/\bbureau\b/.test(low)) return 'Bureau';
  if (/\b(local|commercial|magasin|boutique|entrep[ôo]t)\b/.test(low)) return 'Local commercial';
  return 'Autre';
}

/**
 * Validation P2 partagée Frontend et Backend
 * Formulaire simple 5 champs + service choisi (critères optionnels si recherche sur mesure)
 */
export function validateConciergerieRequest(input: any): ValidationResult {
  const errors: Record<string, string> = {};

  if (!input || typeof input !== 'object') {
    return {
      isValid: false,
      errors: { _global: 'Les données transmises sont invalides ou manquantes.' },
    };
  }

  const clientInput = input.client || input;

  // 1. Service P2
  const rawService =
    input.service_type ||
    input.serviceType ||
    (Array.isArray(input.services) ? input.services[0] : input.services);
  const serviceType = normalizeServiceLabel(rawService);

  // 2. Nom complet
  const nomComplet = sanitizeString(
    input.full_name || clientInput.nomComplet || clientInput.nom || clientInput.fullName
  );
  if (!nomComplet) {
    errors.nomComplet = 'Veuillez saisir votre nom complet.';
  } else if (nomComplet.length < 2) {
    errors.nomComplet = 'Le nom doit comporter au moins 2 caractères.';
  } else if (nomComplet.length > 120) {
    errors.nomComplet = 'Le nom ne doit pas dépasser 120 caractères.';
  }

  // 3. Téléphone
  const telephone = sanitizeString(input.phone || clientInput.telephone || clientInput.phone);
  if (!telephone) {
    errors.telephone = 'Le numéro de téléphone est obligatoire pour suivre votre dossier.';
  } else {
    const digits = telephone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 16) {
      errors.telephone = 'Veuillez saisir un numéro de téléphone valide (ex: +243 81 234 5678).';
    }
  }

  // 4. Commune
  const commune = sanitizeString(input.localisation?.commune || input.commune);
  const quartier = sanitizeString(input.localisation?.quartier || input.quartier);
  if (!commune) {
    errors.commune = 'Veuillez choisir la commune concernée.';
  } else if (commune.length > 100) {
    errors.commune = 'Le nom de la commune ne doit pas dépasser 100 caractères.';
  }

  // 5. Budget
  const budgetRawMin =
    input.budget_min !== undefined
      ? input.budget_min
      : input.budget?.min !== undefined
      ? input.budget?.min
      : input.budgetMin;
  const budgetRawMax =
    input.budget_max !== undefined
      ? input.budget_max
      : input.budget?.max !== undefined
      ? input.budget?.max
      : input.budgetMax ?? input.budgetAmount;
  const devise = sanitizeString(input.currency || input.budget?.devise || input.devise || 'USD').toUpperCase();

  if (devise !== 'USD' && devise !== 'CDF') {
    errors.devise = 'La devise doit être USD ou CDF.';
  }

  let minBudgetNum: number | undefined;
  if (budgetRawMin !== undefined && budgetRawMin !== null && String(budgetRawMin).trim() !== '') {
    const cleaned = Number(String(budgetRawMin).replace(/[\s,]/g, ''));
    if (Number.isNaN(cleaned) || cleaned < 0) {
      errors.budgetMin = 'Le budget minimum doit être positif.';
    } else {
      minBudgetNum = cleaned;
    }
  }

  let maxBudgetNum: number | undefined;
  if (budgetRawMax === undefined || budgetRawMax === null || String(budgetRawMax).trim() === '') {
    errors.budgetMax = 'Veuillez indiquer votre budget.';
  } else {
    const cleanedMax = Number(String(budgetRawMax).replace(/[\s,]/g, ''));
    if (Number.isNaN(cleanedMax) || cleanedMax <= 0) {
      errors.budgetMax = 'Le budget doit être supérieur à zéro.';
    } else {
      maxBudgetNum = cleanedMax;
    }
  }

  if (minBudgetNum !== undefined && maxBudgetNum !== undefined && minBudgetNum > maxBudgetNum) {
    errors.budgetMax = 'Le budget maximum doit être supérieur ou égal au budget minimum.';
  }

  // 6. Description
  const description = sanitizeString(
    input.description ?? input.notes ?? clientInput.message ?? clientInput.messageSupplementaire ?? ''
  );
  if (!description || description.length < 5) {
    errors.message = 'Veuillez décrire brièvement votre besoin (au moins 5 caractères).';
  } else if (description.length > 2500) {
    errors.message = 'La description ne doit pas dépasser 2500 caractères.';
  }

  // 7. Champs facultatifs (critères optionnels si recherche sur mesure, e-mail facultatif)
  const rawProjet = sanitizeString(input.project_type || input.projet || '');
  const projet = (
    rawProjet && CONCIERGERIE_PROJETS.includes(rawProjet as ConciergerieProjet)
      ? rawProjet
      : inferProjectFromDescription(description)
  ) as ConciergerieProjet;

  const rawType = sanitizeString(input.property_type || input.typeBien || '');
  const typeBien = (
    rawType && CONCIERGERIE_TYPES_BIEN.includes(rawType as ConciergerieTypeBien)
      ? rawType
      : inferPropertyTypeFromDescription(description)
  ) as ConciergerieTypeBien;

  const email = sanitizeString(input.email || clientInput.email || clientInput.adresseEmail || '');
  if (email && !EMAIL_REGEX.test(email)) {
    errors.email = "Le format de l'adresse e-mail est invalide.";
  }

  const whatsapp = sanitizeString(input.whatsapp || clientInput.whatsapp || clientInput.whatsApp || '');

  const chambresRaw = input.bedrooms ?? input.caracteristiques?.chambres ?? input.chambres;
  let chambresNum: number | undefined;
  if (chambresRaw !== undefined && chambresRaw !== null && String(chambresRaw).trim() !== '') {
    const parsed = parseInt(String(chambresRaw), 10);
    if (!Number.isNaN(parsed) && parsed >= 0) {
      chambresNum = parsed;
    }
  }

  const sallesDeBainRaw = input.bathrooms ?? input.caracteristiques?.sallesDeBain ?? input.sallesDeBain;
  let sallesDeBainNum: number | undefined;
  if (sallesDeBainRaw !== undefined && sallesDeBainRaw !== null && String(sallesDeBainRaw).trim() !== '') {
    const parsed = parseInt(String(sallesDeBainRaw), 10);
    if (!Number.isNaN(parsed) && parsed >= 0) {
      sallesDeBainNum = parsed;
    }
  }

  const parkingRaw = input.parking !== undefined ? input.parking : input.caracteristiques?.parking;
  const meubleRaw = input.furnished !== undefined ? input.furnished : input.caracteristiques?.meuble;
  const parkingBool = parkingRaw === true || parkingRaw === 'oui' || parkingRaw === 'true';
  const meubleBool = meubleRaw === true || meubleRaw === 'oui' || meubleRaw === 'true';

  const servicesList: string[] = [serviceType];
  if (Array.isArray(input.services)) {
    for (const s of input.services) {
      const clean = sanitizeString(s);
      if (clean && !servicesList.includes(clean)) {
        servicesList.push(clean);
      }
    }
  }

  const isValid = Object.keys(errors).length === 0;

  const sanitized = isValid
    ? {
        service_type: serviceType,
        project_type: projet,
        property_type: typeBien,
        commune,
        quartier: quartier || null,
        budget_min: minBudgetNum ?? null,
        budget_max: maxBudgetNum!,
        currency: devise,
        bedrooms: chambresNum ?? null,
        bathrooms: sallesDeBainNum ?? null,
        parking: parkingBool,
        furnished: meubleBool,
        services: servicesList,
        description,
        full_name: nomComplet,
        phone: telephone,
        whatsapp: whatsapp || telephone,
        email: email ? email.toLowerCase() : '',
        status: 'nouvelle' as const,
        user_id: input.user_id || null,
        assigned_agent_id: input.assigned_agent_id || null,

        projet,
        typeBien,
        localisation: {
          commune,
          quartier: quartier || undefined,
        },
        budget: {
          min: minBudgetNum,
          max: maxBudgetNum!,
          devise: devise as 'USD' | 'CDF',
        },
        caracteristiques: {
          chambres: chambresNum,
          sallesDeBain: sallesDeBainNum,
          parking: parkingBool,
          meuble: meubleBool,
        },
        client: {
          nomComplet,
          telephone,
          whatsapp: whatsapp || telephone,
          email: email ? email.toLowerCase() : undefined,
          message: description,
        },
      }
    : undefined;

  return {
    isValid,
    errors,
    sanitized,
  };
}
