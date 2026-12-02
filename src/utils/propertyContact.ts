import { Agency, Agent, AvailabilitySchedule, Property, User } from '../types';
import {
  evaluateAgentAvailability,
  isRealMediaUrl,
  isRealPhoneValue,
} from './profileHelpers';
import { buildWhatsAppUrl } from './whatsapp';

const DEFAULT_ADVERTISER_NAME = 'Annonceur Kinimmo';

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

export function isPlaceholderPhone(phone?: string | null): boolean {
  return !isRealPhoneValue(phone);
}

function pickRealPhone(...candidates: Array<string | undefined | null>): string {
  for (const candidate of candidates) {
    if (isRealPhoneValue(candidate)) {
      return candidate!.trim();
    }
  }
  return '';
}

function pickPreferredEmail(...candidates: Array<string | undefined | null>): string {
  for (const candidate of candidates) {
    if (isNonEmptyString(candidate)) {
      const trimmed = candidate.trim();
      if (trimmed.includes('@') && !trimmed.toLowerCase().endsWith('@phone.kinimmo.cd')) {
        return trimmed;
      }
    }
  }
  return '';
}

function pickPreferredString(...candidates: Array<string | undefined | null>): string | undefined {
  for (const candidate of candidates) {
    if (isNonEmptyString(candidate)) {
      return candidate.trim();
    }
  }
  return undefined;
}

function pickRealPhoto(...candidates: Array<string | undefined | null>): string {
  for (const candidate of candidates) {
    if (isRealMediaUrl(candidate)) {
      return candidate!.trim();
    }
  }
  return '';
}

export interface AdvertiserResolutionContext {
  agents?: Agent[];
  agencies?: Agency[];
  allUsers?: User[];
}

export interface ResolvedPropertyAdvertiser {
  agent: Agent | undefined;
  agency: Agency | undefined;
  matchedUser: User | undefined;
  name: string;
  photo: string;
  phone: string;
  whatsapp: string;
  email: string;
  agencyName: string;
  isVerified: boolean;
  isIndividualSeller: boolean;
  showPhoneButton: boolean;
  canContactWhatsapp: boolean;
  buildWhatsappContactUrl: (message?: string) => string | null;
  isAvailableNow: boolean;
  availabilityLabel: string;
  tenureSourceDate: string;
}

export function findPropertyAgent(
  property: Property,
  agents: Agent[] = []
): Agent | undefined {
  const emailCandidates = [property.agentEmail, property.contactEmail]
    .filter(isNonEmptyString)
    .map((e) => e.trim().toLowerCase());

  return agents.find(
    (a) =>
      (property.agentId && (a.id === property.agentId || a.userId === property.agentId || a.name === property.agentId)) ||
      (property.userId && (a.userId === property.userId || a.id === property.userId)) ||
      (a.email && emailCandidates.includes(a.email.trim().toLowerCase()))
  );
}

export function findPropertyAgency(
  property: Property,
  agencies: Agency[] = [],
  agent?: Agent
): Agency | undefined {
  if (property.agencyId) {
    const byId = agencies.find(
      (ag) =>
        ag.id === property.agencyId ||
        (property.agencyName && ag.name === property.agencyName)
    );
    if (byId) return byId;
  }
  if (agent?.agencyId) {
    const byAgentAgency = agencies.find(
      (ag) => ag.id === agent.agencyId || (agent.agencyName && ag.name === agent.agencyName)
    );
    if (byAgentAgency) return byAgentAgency;
  }
  if (property.agencyName) {
    const targetName = property.agencyName.toLowerCase().trim();
    return agencies.find((ag) => ag.name?.toLowerCase().trim() === targetName);
  }
  return undefined;
}

export function resolvePropertyAdvertiser(
  property: Property,
  { agents = [], agencies = [], allUsers = [] }: AdvertiserResolutionContext = {}
): ResolvedPropertyAdvertiser {
  const agent = findPropertyAgent(property, agents);
  const agency = findPropertyAgency(property, agencies, agent);

  const emailCandidates = [property.agentEmail, property.contactEmail]
    .filter(isNonEmptyString)
    .map((e) => e.trim().toLowerCase());

  const matchedUser = allUsers.find(
    (u) =>
      (property.userId && u.id === property.userId) ||
      (property.agentId && (u.id === property.agentId || u.agentId === property.agentId)) ||
      (u.email && emailCandidates.includes(u.email.trim().toLowerCase()))
  );

  // Déterminer si l'annonceur est un particulier (rôle user/owner sans statut pro agent/agence)
  const effectiveRole =
    property.advertiserRole ||
    matchedUser?.role ||
    (agency ? 'agency' : agent ? 'agent' : undefined);

  const isIndividualSeller = Boolean(
    property.isIndividualSeller === true ||
      ((effectiveRole === 'user' || effectiveRole === 'owner') && !agent && !agency)
  );

  const name =
    pickPreferredString(
      agent?.name,
      matchedUser?.name,
      property.agentName,
      agency?.managerName,
      agency?.name,
      property.agencyName
    ) || DEFAULT_ADVERTISER_NAME;

  const photo = pickRealPhoto(
    agent?.avatar,
    matchedUser?.avatar,
    property.agentAvatar,
    agency?.logo,
    property.agencyLogo
  );

  const rawProPhone = pickRealPhone(
    matchedUser?.phone,
    property.agentPhone,
    property.contactPhone,
    agent?.phone,
    agency?.phone,
    property.agencyPhone
  );

  const rawWhatsapp = pickRealPhone(
    matchedUser?.whatsapp,
    property.agentWhatsapp,
    property.contactWhatsapp,
    agent?.whatsapp,
    agency?.whatsapp,
    property.agencyWhatsapp,
    rawProPhone
  );

  // Confidentialité stricte : le téléphone d'un particulier n'est jamais exposé publiquement
  const phone = isIndividualSeller ? '' : rawProPhone;
  const whatsapp = isIndividualSeller ? '' : rawWhatsapp;
  const showPhoneButton = !isIndividualSeller && Boolean(phone);

  const canContactWhatsapp = isIndividualSeller
    ? Boolean(property.canContactWhatsapp || rawWhatsapp)
    : Boolean(whatsapp);

  const buildWhatsappContactUrl = (message?: string): string | null => {
    if (isIndividualSeller) {
      if (!canContactWhatsapp) return null;
      const base =
        property.whatsappRedirectUrl ||
        `/api/properties/${encodeURIComponent(property.id)}/whatsapp`;
      if (!message) return base;
      const sep = base.includes('?') ? '&' : '?';
      return `${base}${sep}text=${encodeURIComponent(message)}`;
    }
    if (!whatsapp) return null;
    return buildWhatsAppUrl(whatsapp, message);
  };

  const email = isIndividualSeller
    ? ''
    : pickPreferredEmail(
        matchedUser?.email,
        property.agentEmail,
        property.contactEmail,
        agent?.email,
        agency?.email,
        property.agencyEmail
      );

  const agencyName =
    pickPreferredString(agency?.name, agent?.agencyName, property.agencyName) ||
    (isIndividualSeller ? 'Particulier' : '');

  const isVerified = Boolean(
    property.trust_status === 'property_verified' ||
      agent?.isVerified ||
      agent?.verificationStatus === 'verified' ||
      matchedUser?.isVerified ||
      property.agentVerified ||
      agency?.isVerified ||
      agency?.verificationStatus === 'verified'
  );

  // Évaluation disponibilité en direct de l'agent (« Disponible maintenant »)
  const schedule: AvailabilitySchedule | undefined =
    agent?.availabilitySchedule ||
    matchedUser?.availabilitySchedule ||
    property.agentAvailabilitySchedule;
  const lastActive =
    agent?.lastActiveAt ||
    matchedUser?.lastActiveAt ||
    property.agentLastActiveAt;
  const availability = isIndividualSeller
    ? { isAvailableNow: false, label: '' }
    : evaluateAgentAvailability(schedule, lastActive);

  const tenureSourceDate =
    matchedUser?.createdAt ||
    property.agentCreatedAt ||
    agency?.createdAt ||
    agent?.verifiedAt ||
    property.createdAt;

  return {
    agent,
    agency,
    matchedUser,
    name,
    photo,
    phone,
    whatsapp,
    email,
    agencyName,
    isVerified,
    isIndividualSeller,
    showPhoneButton,
    canContactWhatsapp,
    buildWhatsappContactUrl,
    isAvailableNow: availability.isAvailableNow,
    availabilityLabel: availability.isAvailableNow ? availability.label : '',
    tenureSourceDate,
  };
}
