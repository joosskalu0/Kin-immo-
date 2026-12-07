import {
  ConciergeHistoryRecord,
  ConciergeMessageRecord,
  ConciergeProposalClientStatus,
  ConciergeProposalRecord,
  ConciergeRequest,
  ConciergeRequestStatus,
  ConciergeTeamMember,
  ConciergerieRequest,
  PropertyVisitRecord,
} from '../types';
import {
  normalizeConciergeStatusP2,
  normalizeServiceLabel,
  validateConciergerieRequest,
} from '../utils/conciergerieValidation';
import { PropertyMatchResult } from '../utils/propertyMatching';
import { secureFetch } from './secureFetch';

export interface SubmitConciergerieResponse {
  success: boolean;
  message?: string;
  reference?: string;
  data?: ConciergerieRequest;
  errors?: Record<string, string>;
  error?: string;
}

export interface ConciergeDossierDetails {
  proposals: ConciergeProposalRecord[];
  messages: ConciergeMessageRecord[];
  history: ConciergeHistoryRecord[];
}

export interface ConciergeMatchCandidate extends PropertyMatchResult {
  alreadyProposed?: boolean;
  proposalStatus?: ConciergeProposalClientStatus | null;
}

function parseStringArray(val: any): string[] {
  if (Array.isArray(val)) {
    return val.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((item) => String(item).trim()).filter(Boolean);
        }
      } catch {}
    }
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function normalizeProposal(raw: any): ConciergeProposalRecord {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    id: String(src.id || ''),
    request_id: String(src.request_id || ''),
    property_id: String(src.property_id || ''),
    match_score: Number(src.match_score || 0),
    match_reasons: parseStringArray(src.match_reasons),
    proposed_by: src.proposed_by ?? null,
    proposed_by_name: src.proposed_by_name ?? null,
    team_note: src.team_note ?? null,
    client_status:
      src.client_status === 'accepted' || src.client_status === 'rejected'
        ? src.client_status
        : 'pending',
    client_comment: src.client_comment ?? null,
    responded_at: src.responded_at ?? null,
    created_at: String(src.created_at || new Date().toISOString()),
    updated_at: src.updated_at,
    property: src.property || null,
  };
}

function normalizeMessage(raw: any): ConciergeMessageRecord {
  const src = raw && typeof raw === 'object' ? raw : {};
  const role =
    src.sender_role === 'admin' || src.sender_role === 'agent' || src.sender_role === 'system'
      ? src.sender_role
      : 'client';
  return {
    id: String(src.id || ''),
    request_id: String(src.request_id || ''),
    sender_role: role,
    sender_id: src.sender_id ?? null,
    sender_name: String(src.sender_name || (role === 'client' ? 'Client' : 'Conseiller Kinimmo')),
    message: String(src.message || ''),
    created_at: String(src.created_at || new Date().toISOString()),
  };
}

function normalizeHistory(raw: any): ConciergeHistoryRecord {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    id: String(src.id || ''),
    request_id: String(src.request_id || ''),
    event_type: String(src.event_type || 'update'),
    label: String(src.label || ''),
    details: src.details ?? null,
    actor_role: src.actor_role ?? 'system',
    actor_name: src.actor_name ?? null,
    created_at: String(src.created_at || new Date().toISOString()),
  };
}

/**
 * Normalise une demande de conciergerie (MySQL ou Express Dev) pour l'UI P2
 */
export function normalizeConciergeRequestRecord(raw: any): ConciergerieRequest {
  const src = raw && typeof raw === 'object' ? raw : {};
  const clientObj = src.client && typeof src.client === 'object' ? src.client : {};
  const locObj = src.localisation && typeof src.localisation === 'object' ? src.localisation : {};
  const budgetObj = src.budget && typeof src.budget === 'object' ? src.budget : {};
  const caracObj = src.caracteristiques && typeof src.caracteristiques === 'object' ? src.caracteristiques : {};

  const nowIso = new Date().toISOString();
  const id = String(src.id || `req_${Date.now()}`);
  const year = new Date(src.created_at || src.createdAt || Date.now()).getFullYear() || new Date().getFullYear();
  const reference = String(src.reference || `KIN-CCG-${year}-${id.slice(-4).toUpperCase()}`);

  const fullName = String(src.full_name || clientObj.nomComplet || clientObj.nom || 'Client Kinimmo').trim();
  const phone = String(src.phone || clientObj.telephone || '').trim();
  const whatsapp = src.whatsapp || clientObj.whatsapp || null;
  const email = String(src.email || clientObj.email || '').trim();

  const projectType = String(src.project_type || src.projet || 'Acheter');
  const propertyType = String(src.property_type || src.typeBien || 'Autre');
  const commune = String(src.commune || locObj.commune || 'Gombe');
  const quartier = src.quartier || locObj.quartier || null;

  const budgetMinNum =
    src.budget_min !== undefined && src.budget_min !== null && src.budget_min !== ''
      ? Number(src.budget_min)
      : budgetObj.min !== undefined && budgetObj.min !== null
      ? Number(budgetObj.min)
      : undefined;
  const budgetMaxNum = Number(src.budget_max ?? budgetObj.max ?? 0) || 0;
  const currency = String(src.currency || budgetObj.devise || 'USD').toUpperCase() === 'CDF' ? 'CDF' : 'USD';

  const bedrooms =
    src.bedrooms !== undefined && src.bedrooms !== null && src.bedrooms !== ''
      ? Number(src.bedrooms)
      : caracObj.chambres !== undefined
      ? Number(caracObj.chambres)
      : undefined;
  const bathrooms =
    src.bathrooms !== undefined && src.bathrooms !== null && src.bathrooms !== ''
      ? Number(src.bathrooms)
      : caracObj.sallesDeBain !== undefined
      ? Number(caracObj.sallesDeBain)
      : undefined;
  const parking = Boolean(src.parking !== undefined ? src.parking : caracObj.parking);
  const furnished = Boolean(src.furnished !== undefined ? src.furnished : caracObj.meuble);

  const services = parseStringArray(src.services ?? caracObj.equipementsSouhaites);
  const serviceType = normalizeServiceLabel(src.service_type || services[0]);
  const matchedPropertyIds = parseStringArray(src.matched_property_ids);
  const description = src.description ?? clientObj.message ?? src.notes ?? null;
  const notesAdmin = src.notesAdmin ?? src.notes_admin ?? undefined;

  const proposals = Array.isArray(src.proposals) ? src.proposals.map(normalizeProposal) : undefined;
  const messages = Array.isArray(src.messages) ? src.messages.map(normalizeMessage) : undefined;
  const history = Array.isArray(src.history) ? src.history.map(normalizeHistory) : undefined;

  return {
    ...src,
    id,
    reference,
    user_id: src.user_id ?? null,
    service_type: serviceType,
    full_name: fullName,
    phone,
    whatsapp,
    email,
    project_type: projectType,
    property_type: propertyType,
    commune,
    quartier,
    budget_min: budgetMinNum ?? null,
    budget_max: budgetMaxNum,
    currency,
    bedrooms: bedrooms ?? null,
    bathrooms: bathrooms ?? null,
    parking,
    furnished,
    services: services.length > 0 ? services : [serviceType],
    description,
    notes: src.notes ?? description ?? undefined,
    notesAdmin,
    status: normalizeConciergeStatusP2(src.status),
    assigned_agent_id: src.assigned_agent_id ?? null,
    assigned_agent_name: src.assigned_agent_name ?? null,
    assigned_by: src.assigned_by ?? null,
    assigned_at: src.assigned_at ?? null,
    matched_property_ids: matchedPropertyIds,
    proposals,
    messages,
    history,
    created_at: src.created_at || src.createdAt || nowIso,
    updated_at: src.updated_at || src.updatedAt || nowIso,

    projet: projectType as any,
    typeBien: propertyType as any,
    localisation: {
      commune,
      quartier: quartier || undefined,
    },
    budget: {
      min: budgetMinNum,
      max: budgetMaxNum,
      devise: currency,
    },
    caracteristiques: {
      chambres: bedrooms,
      sallesDeBain: bathrooms,
      parking,
      meuble: furnished,
    },
    client: {
      nomComplet: fullName,
      telephone: phone,
      whatsapp: whatsapp || undefined,
      email: email || undefined,
      message: description || undefined,
    },
    createdAt: src.createdAt || src.created_at || nowIso,
    updatedAt: src.updatedAt || src.updated_at || nowIso,
  };
}

export function normalizePropertyVisitRecord(raw: any): PropertyVisitRecord {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawDate = src.visit_date ? String(src.visit_date).trim() : '';
  const cleanDate = rawDate.includes('T') ? rawDate.split('T')[0] : rawDate.slice(0, 10);

  return {
    ...src,
    id: String(src.id || `pv_${Date.now()}`),
    request_id: String(src.request_id || ''),
    property_id: src.property_id ?? null,
    property_title: src.property_title ?? null,
    agent_id: src.agent_id ?? null,
    agent_name: src.agent_name ?? null,
    client_name: src.client_name ?? null,
    visit_date: cleanDate,
    visit_time: src.visit_time ?? null,
    status: String(src.status || 'scheduled'),
    notes: src.notes ?? null,
    created_at: src.created_at || new Date().toISOString(),
    updated_at: src.updated_at || new Date().toISOString(),
  };
}

async function safeParseJson(res: Response): Promise<any> {
  try {
    const text = await res.text();
    if (!text) return {};
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function extractApiError(json: any, status: number, fallback: string): string {
  const detailsText = Array.isArray(json?.details) && json.details.length > 0 ? ` (${json.details.join(' ')})` : '';
  if (json?.error) return `${json.error}${detailsText}`;
  if (json?.message) return `${json.message}${detailsText}`;
  if (status >= 500) return 'Le serveur est momentanément indisponible. Veuillez réessayer.';
  if (status === 404) return 'Service ou dossier introuvable.';
  if (status === 403) return 'Accès non autorisé pour cette action.';
  if (status === 401) return 'Veuillez vous connecter pour effectuer cette action.';
  return fallback;
}

/**
 * Envoi strict serveur uniquement — aucun stockage local silencieux.
 */
export async function submitConciergerieRequest(formData: any): Promise<SubmitConciergerieResponse> {
  const clientValidation = validateConciergerieRequest(formData);
  if (!clientValidation.isValid || !clientValidation.sanitized) {
    return {
      success: false,
      error: 'Veuillez corriger les champs signalés dans le formulaire.',
      errors: clientValidation.errors,
    };
  }

  try {
    const res = await secureFetch('/concierge-requests', {
      method: 'POST',
      body: JSON.stringify(clientValidation.sanitized),
    });

    const json = await safeParseJson(res);
    if (res.ok && json.success) {
      const normalizedData = normalizeConciergeRequestRecord({
        ...clientValidation.sanitized,
        ...(json.data || {}),
        reference: json.reference || json.data?.reference,
      });
      return {
        success: true,
        message: json.message || 'Votre demande a été enregistrée avec succès.',
        reference: normalizedData.reference,
        data: normalizedData,
      };
    }

    return {
      success: false,
      error: extractApiError(json, res.status, 'Impossible d’enregistrer votre demande pour le moment.'),
      errors: json.errors && typeof json.errors === 'object' ? json.errors : undefined,
    };
  } catch (err: any) {
    return {
      success: false,
      error:
        err?.message && !String(err.message).toLowerCase().includes('failed to fetch')
          ? err.message
          : 'Connexion au serveur impossible. Vérifiez votre connexion internet et réessayez.',
    };
  }
}

/**
 * Consultation publique sécurisée d'un dossier via numéro de suivi + téléphone
 */
export async function trackConciergeRequest(
  reference: string,
  phone: string
): Promise<{ success: boolean; data?: ConciergerieRequest; error?: string }> {
  try {
    const res = await secureFetch('/concierge-requests/track', {
      method: 'POST',
      body: JSON.stringify({ reference: reference.trim(), phone: phone.trim() }),
    });
    const json = await safeParseJson(res);
    if (res.ok && json.success && json.data) {
      return {
        success: true,
        data: normalizeConciergeRequestRecord(json.data),
      };
    }
    return {
      success: false,
      error: extractApiError(json, res.status, 'Impossible de retrouver ce dossier.'),
    };
  } catch {
    return {
      success: false,
      error: 'Connexion au serveur impossible. Veuillez réessayer.',
    };
  }
}

/**
 * Envoi d'un message client depuis le suivi public
 */
export async function sendClientConciergeMessage(
  reference: string,
  phone: string,
  message: string
): Promise<{ success: boolean; data?: ConciergeDossierDetails; error?: string }> {
  try {
    const res = await secureFetch('/concierge-requests/track/messages', {
      method: 'POST',
      body: JSON.stringify({ reference: reference.trim(), phone: phone.trim(), message }),
    });
    const json = await safeParseJson(res);
    if (res.ok && json.success && json.data) {
      return {
        success: true,
        data: {
          proposals: Array.isArray(json.data.proposals) ? json.data.proposals.map(normalizeProposal) : [],
          messages: Array.isArray(json.data.messages) ? json.data.messages.map(normalizeMessage) : [],
          history: Array.isArray(json.data.history) ? json.data.history.map(normalizeHistory) : [],
        },
      };
    }
    return {
      success: false,
      error: extractApiError(json, res.status, 'Impossible d’envoyer votre message.'),
    };
  } catch {
    return {
      success: false,
      error: 'Erreur réseau lors de l’envoi du message. Veuillez réessayer.',
    };
  }
}

/**
 * Réponse du client (Accepter / Refuser) sur un bien proposé
 */
export async function respondToConciergeProposal(
  propertyId: string,
  payload: {
    reference: string;
    phone: string;
    decision: 'accepted' | 'rejected';
    comment?: string;
  }
): Promise<{ success: boolean; data?: ConciergeDossierDetails; error?: string }> {
  try {
    const res = await secureFetch(
      `/concierge-requests/track/proposals/${encodeURIComponent(propertyId)}/respond`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    const json = await safeParseJson(res);
    if (res.ok && json.success && json.data) {
      return {
        success: true,
        data: {
          proposals: Array.isArray(json.data.proposals) ? json.data.proposals.map(normalizeProposal) : [],
          messages: Array.isArray(json.data.messages) ? json.data.messages.map(normalizeMessage) : [],
          history: Array.isArray(json.data.history) ? json.data.history.map(normalizeHistory) : [],
        },
      };
    }
    return {
      success: false,
      error: extractApiError(json, res.status, 'Impossible d’enregistrer votre réponse.'),
    };
  } catch {
    return {
      success: false,
      error: 'Erreur réseau lors de l’envoi de votre décision. Veuillez réessayer.',
    };
  }
}

/**
 * Récupération des demandes du client connecté
 */
export async function fetchMyConciergeRequests(): Promise<ConciergerieRequest[]> {
  try {
    const res = await secureFetch('/concierge-requests/my');
    if (!res.ok) return [];
    const json = await safeParseJson(res);
    if (json.success && Array.isArray(json.data)) {
      return json.data.map(normalizeConciergeRequestRecord);
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * Récupération des membres d'équipe (admin / agent) pour attribution
 */
export async function fetchConciergeTeamMembers(): Promise<ConciergeTeamMember[]> {
  try {
    const res = await secureFetch('/concierge-requests/team-members');
    if (!res.ok) return [];
    const json = await safeParseJson(res);
    if (json.success && Array.isArray(json.data)) {
      return json.data;
    }
    return [];
  } catch {
    return [];
  }
}

export interface ConciergeListFilters {
  status?: string;
  service_type?: string;
  commune?: string;
  assigned_agent_id?: string;
  q?: string;
}

/**
 * Récupération des demandes pour l'équipe / admin avec filtres optionnels
 */
export async function fetchConciergeRequests(filters?: ConciergeListFilters): Promise<ConciergerieRequest[]> {
  const params = new URLSearchParams();
  if (filters?.status && filters.status !== 'all') params.set('status', filters.status);
  if (filters?.service_type && filters.service_type !== 'all') params.set('service_type', filters.service_type);
  if (filters?.commune && filters.commune !== 'all') params.set('commune', filters.commune);
  if (filters?.assigned_agent_id && filters.assigned_agent_id !== 'all') {
    params.set('assigned_agent_id', filters.assigned_agent_id);
  }
  if (filters?.q && filters.q.trim()) params.set('q', filters.q.trim());

  const qs = params.toString();
  const path = qs ? `/concierge-requests?${qs}` : '/concierge-requests';

  const res = await secureFetch(path);
  const json = await safeParseJson(res);
  if (res.ok && json.success && Array.isArray(json.data)) {
    return json.data.map(normalizeConciergeRequestRecord);
  }
  if (res.status === 401 || res.status === 403) {
    return [];
  }
  throw new Error(extractApiError(json, res.status, 'Impossible de charger les demandes de conciergerie.'));
}

export const fetchConciergerieRequests = fetchConciergeRequests;

/**
 * Détail complet d'un dossier côté équipe (incluant propositions, messages, historique, visites)
 */
export async function fetchConciergeRequestDetail(
  id: string
): Promise<{ success: boolean; data?: ConciergerieRequest; error?: string }> {
  try {
    const res = await secureFetch(`/concierge-requests/${encodeURIComponent(id)}`);
    const json = await safeParseJson(res);
    if (res.ok && json.success && json.data) {
      return { success: true, data: normalizeConciergeRequestRecord(json.data) };
    }
    return {
      success: false,
      error: extractApiError(json, res.status, 'Impossible de charger le dossier.'),
    };
  } catch {
    return { success: false, error: 'Erreur réseau lors du chargement du dossier.' };
  }
}

/**
 * Pré-scoring algorithmique côté serveur pour l'équipe
 */
export async function fetchConciergeMatches(
  id: string
): Promise<{ success: boolean; data: ConciergeMatchCandidate[]; error?: string }> {
  try {
    const res = await secureFetch(`/concierge-requests/${encodeURIComponent(id)}/matches`);
    const json = await safeParseJson(res);
    if (res.ok && json.success && Array.isArray(json.data)) {
      return { success: true, data: json.data };
    }
    return {
      success: false,
      data: [],
      error: extractApiError(json, res.status, 'Impossible de calculer les correspondances.'),
    };
  } catch {
    return {
      success: false,
      data: [],
      error: 'Erreur réseau lors du calcul des correspondances.',
    };
  }
}

/**
 * Validation & envoi des biens sélectionnés par l'équipe au client
 */
export async function sendConciergeProposals(
  requestId: string,
  payload: {
    proposals: Array<{ propertyId: string; score: number; reasons: string[] }>;
    teamNote?: string;
  }
): Promise<{ success: boolean; status?: string; data?: ConciergeDossierDetails; message?: string; error?: string }> {
  try {
    const res = await secureFetch(`/concierge-requests/${encodeURIComponent(requestId)}/proposals`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const json = await safeParseJson(res);
    if (res.ok && json.success) {
      return {
        success: true,
        message: json.message,
        status: json.data?.status,
        data: json.data
          ? {
              proposals: Array.isArray(json.data.proposals) ? json.data.proposals.map(normalizeProposal) : [],
              messages: Array.isArray(json.data.messages) ? json.data.messages.map(normalizeMessage) : [],
              history: Array.isArray(json.data.history) ? json.data.history.map(normalizeHistory) : [],
            }
          : undefined,
      };
    }
    return {
      success: false,
      error: extractApiError(json, res.status, 'Impossible d’envoyer la proposition au client.'),
    };
  } catch {
    return {
      success: false,
      error: 'Erreur réseau lors de l’envoi de la proposition.',
    };
  }
}

/**
 * Envoi d'un message de l'équipe au client sur un dossier
 */
export async function sendStaffConciergeMessage(
  requestId: string,
  message: string
): Promise<{ success: boolean; data?: ConciergeDossierDetails; error?: string }> {
  try {
    const res = await secureFetch(`/concierge-requests/${encodeURIComponent(requestId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
    const json = await safeParseJson(res);
    if (res.ok && json.success && json.data) {
      return {
        success: true,
        data: {
          proposals: Array.isArray(json.data.proposals) ? json.data.proposals.map(normalizeProposal) : [],
          messages: Array.isArray(json.data.messages) ? json.data.messages.map(normalizeMessage) : [],
          history: Array.isArray(json.data.history) ? json.data.history.map(normalizeHistory) : [],
        },
      };
    }
    return {
      success: false,
      error: extractApiError(json, res.status, 'Impossible d’envoyer le message.'),
    };
  } catch {
    return {
      success: false,
      error: 'Erreur réseau lors de l’envoi du message.',
    };
  }
}

/**
 * Mise à jour complète d'une demande (assignation, statut, notes, critères)
 */
export async function updateConciergeRequestFull(
  id: string,
  updateData: Partial<ConciergeRequest>
): Promise<{ success: boolean; data?: ConciergerieRequest; error?: string }> {
  try {
    const res = await secureFetch(`/concierge-requests/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(updateData),
    });
    const json = await safeParseJson(res);
    if (res.ok && json.success !== false) {
      const normalized = json.data ? normalizeConciergeRequestRecord(json.data) : undefined;
      return { success: true, data: normalized };
    }
    return {
      success: false,
      error: extractApiError(json, res.status, 'Erreur lors de la mise à jour.'),
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Erreur réseau lors de la mise à jour.',
    };
  }
}

export async function updateConciergeRequestStatus(
  id: string,
  newStatus?: ConciergeRequestStatus | string,
  notesAdmin?: string,
  assignedAgentId?: string | null
): Promise<boolean> {
  const payload: Record<string, any> = {};
  if (newStatus !== undefined) payload.status = newStatus;
  if (notesAdmin !== undefined) payload.notesAdmin = notesAdmin;
  if (assignedAgentId !== undefined) payload.assigned_agent_id = assignedAgentId;

  try {
    const res = await secureFetch(`/concierge-requests/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    const json = await safeParseJson(res);
    return Boolean(res.ok && json.success !== false);
  } catch {
    return false;
  }
}

/**
 * Visites immobilières associées aux dossiers
 */
export async function fetchPropertyVisits(requestId?: string): Promise<PropertyVisitRecord[]> {
  try {
    const path = requestId
      ? `/property-visits?request_id=${encodeURIComponent(requestId)}`
      : '/property-visits';
    const res = await secureFetch(path);
    if (res.ok) {
      const json = await safeParseJson(res);
      if (json.success && Array.isArray(json.data)) {
        return json.data.map(normalizePropertyVisitRecord);
      }
    }
    return [];
  } catch {
    return [];
  }
}

export async function schedulePropertyVisit(
  visitData: Omit<PropertyVisitRecord, 'id' | 'created_at' | 'updated_at'> & { id?: string }
): Promise<{ success: boolean; data?: PropertyVisitRecord; error?: string }> {
  try {
    const res = await secureFetch('/property-visits', {
      method: 'POST',
      body: JSON.stringify(visitData),
    });
    const json = await safeParseJson(res);
    if (res.ok && json.success !== false) {
      const normalized = normalizePropertyVisitRecord(json.data || visitData);
      return { success: true, data: normalized };
    }
    return {
      success: false,
      error: extractApiError(json, res.status, 'Impossible de planifier la visite.'),
    };
  } catch {
    return {
      success: false,
      error: 'Erreur réseau lors de la planification de la visite.',
    };
  }
}

export async function updatePropertyVisitStatus(
  visitId: string,
  status: string,
  notes?: string
): Promise<boolean> {
  try {
    const res = await secureFetch(`/property-visits/${encodeURIComponent(visitId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, notes }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deletePropertyVisit(visitId: string): Promise<boolean> {
  try {
    const res = await secureFetch(`/property-visits/${encodeURIComponent(visitId)}`, {
      method: 'DELETE',
    });
    return res.ok;
  } catch {
    return false;
  }
}
