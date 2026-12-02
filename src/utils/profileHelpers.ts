import {
  AvailabilitySchedule,
  NotificationPreferences,
  SocialLinks,
  UserRole,
  WeekdayKey,
  WeeklyScheduleDay,
} from '../types';

export const KINSHASA_TIMEZONE = 'Africa/Kinshasa';
export const AGENT_ACTIVE_WINDOW_MS = 30 * 60 * 1000; // 30 minutes

export const AGENT_SPECIALTY_OPTIONS = [
  'Vente',
  'Location',
  'Terrains',
  'Commercial',
] as const;

export const AGENT_LANGUAGE_OPTIONS = [
  'Français',
  'Lingala',
  'Swahili',
  'Anglais',
] as const;

export const WEEKDAYS: Array<{ key: WeekdayKey; label: string; shortLabel: string }> = [
  { key: 'monday', label: 'Lundi', shortLabel: 'Lun' },
  { key: 'tuesday', label: 'Mardi', shortLabel: 'Mar' },
  { key: 'wednesday', label: 'Mercredi', shortLabel: 'Mer' },
  { key: 'thursday', label: 'Jeudi', shortLabel: 'Jeu' },
  { key: 'friday', label: 'Vendredi', shortLabel: 'Ven' },
  { key: 'saturday', label: 'Samedi', shortLabel: 'Sam' },
  { key: 'sunday', label: 'Dimanche', shortLabel: 'Dim' },
];

const PLACEHOLDER_AVATAR_FRAGMENTS = [
  'photo-1534528741775-53994a69daeb',
  'photo-1560250097-0b93528c311a',
  'photo-1560518883-ce09059eeffa',
  'photo-1573496359142-b8d87734a5a2',
];

const PLACEHOLDER_PHONE_DIGITS = new Set([
  '243810000000',
  '243810000001',
  '810000000',
  '810000001',
]);

export function isRealPhoneValue(val?: string | null): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed === '+243') return false;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8) return false;
  return !PLACEHOLDER_PHONE_DIGITS.has(digits);
}

export function isRealMediaUrl(val?: string | null): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:')) return false;
  return !PLACEHOLDER_AVATAR_FRAGMENTS.some((frag) => lower.includes(frag));
}

export function sanitizeExternalUrl(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function getInitials(name?: string | null): string {
  const clean = String(name || '').trim();
  if (!clean) return 'KI';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export function createEmptyAvailabilitySchedule(): AvailabilitySchedule {
  const out: AvailabilitySchedule = {};
  for (const day of WEEKDAYS) {
    out[day.key] = { enabled: false, start: '', end: '' };
  }
  return out;
}

function isValidTimeHHMM(val: unknown): val is string {
  return typeof val === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(val.trim());
}

export function parseTimeToMinutes(hhmm?: string | null): number | null {
  if (!isValidTimeHHMM(hhmm)) return null;
  const [h, m] = hhmm.trim().split(':').map(Number);
  return h * 60 + m;
}

export function normalizeAvailabilitySchedule(raw: unknown): AvailabilitySchedule {
  let obj: any = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return createEmptyAvailabilitySchedule();
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return createEmptyAvailabilitySchedule();
    }
  }
  const result = createEmptyAvailabilitySchedule();
  if (!obj || typeof obj !== 'object') return result;

  for (const day of WEEKDAYS) {
    const entry = (obj as Record<string, any>)[day.key];
    if (entry && typeof entry === 'object') {
      const start = isValidTimeHHMM(entry.start) ? entry.start.trim() : '';
      const end = isValidTimeHHMM(entry.end) ? entry.end.trim() : '';
      const enabled = Boolean(entry.enabled && start && end);
      result[day.key] = {
        enabled,
        start,
        end,
      };
    }
  }
  return result;
}

export function hasConfiguredSchedule(schedule?: AvailabilitySchedule | null): boolean {
  if (!schedule || typeof schedule !== 'object') return false;
  return WEEKDAYS.some((day) => {
    const slot = schedule[day.key];
    if (!slot?.enabled) return false;
    const s = parseTimeToMinutes(slot.start);
    const e = parseTimeToMinutes(slot.end);
    return s !== null && e !== null && e > s;
  });
}

export function normalizeNotificationPreferences(raw: unknown): NotificationPreferences | undefined {
  let obj: any = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return undefined;
    }
  }
  if (!obj || typeof obj !== 'object') return undefined;
  return {
    configured: obj.configured !== false,
    emailAlerts: Boolean(obj.emailAlerts),
    whatsappAlerts: Boolean(obj.whatsappAlerts),
    inAppAlerts: obj.inAppAlerts !== false,
    instantAlerts: Boolean(obj.instantAlerts),
    dailyDigest: Boolean(obj.dailyDigest),
    favoriteUpdates: obj.favoriteUpdates !== false,
  };
}

export function normalizeSocialLinks(raw: unknown): SocialLinks {
  let obj: any = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== 'object') return {};
  const keys: Array<keyof SocialLinks> = ['facebook', 'instagram', 'linkedin', 'tiktok', 'x'];
  const out: SocialLinks = {};
  for (const k of keys) {
    if (typeof obj[k] === 'string' && obj[k].trim()) {
      const safe = sanitizeExternalUrl(obj[k]);
      if (safe) out[k] = safe;
    }
  }
  return out;
}

export function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((item) => String(item || '').trim())
          .filter(Boolean)
      )
    );
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parseStringArray(parsed);
      } catch {}
    }
    return Array.from(
      new Set(
        trimmed
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
  }
  return [];
}

function getKinshasaDateParts(date: Date): { weekdayKey: WeekdayKey; minutesOfDay: number } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: KINSHASA_TIMEZONE,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const weekdayRaw = (parts.find((p) => p.type === 'weekday')?.value || 'Mon').toLowerCase();
  const hourRaw = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const minuteRaw = Number(parts.find((p) => p.type === 'minute')?.value || 0);

  const weekdayMap: Record<string, WeekdayKey> = {
    mon: 'monday',
    tue: 'tuesday',
    wed: 'wednesday',
    thu: 'thursday',
    fri: 'friday',
    sat: 'saturday',
    sun: 'sunday',
  };
  const weekdayKey = weekdayMap[weekdayRaw.slice(0, 3)] || 'monday';
  const safeHour = hourRaw === 24 ? 0 : hourRaw;
  return {
    weekdayKey,
    minutesOfDay: safeHour * 60 + minuteRaw,
  };
}

export interface AgentAvailabilityEvaluation {
  isAvailableNow: boolean;
  withinSchedule: boolean;
  recentlyActive: boolean;
  label: string;
  todayHoursLabel?: string;
}

export function evaluateAgentAvailability(
  scheduleInput?: AvailabilitySchedule | string | null,
  lastActiveAt?: string | null,
  now: Date = new Date()
): AgentAvailabilityEvaluation {
  const schedule = normalizeAvailabilitySchedule(scheduleInput);
  const { weekdayKey, minutesOfDay } = getKinshasaDateParts(now);
  const todaySlot: WeeklyScheduleDay | undefined = schedule[weekdayKey];

  let withinSchedule = false;
  let todayHoursLabel: string | undefined;

  if (todaySlot?.enabled) {
    const startMin = parseTimeToMinutes(todaySlot.start);
    const endMin = parseTimeToMinutes(todaySlot.end);
    if (startMin !== null && endMin !== null && endMin > startMin) {
      todayHoursLabel = `${todaySlot.start} - ${todaySlot.end}`;
      if (minutesOfDay >= startMin && minutesOfDay <= endMin) {
        withinSchedule = true;
      }
    }
  }

  let recentlyActive = false;
  if (lastActiveAt) {
    const activeMs = new Date(lastActiveAt).getTime();
    if (Number.isFinite(activeMs)) {
      const diff = now.getTime() - activeMs;
      recentlyActive = diff >= -5 * 60 * 1000 && diff <= AGENT_ACTIVE_WINDOW_MS;
    }
  }

  const isAvailableNow = withinSchedule && recentlyActive;
  return {
    isAvailableNow,
    withinSchedule,
    recentlyActive,
    label: isAvailableNow ? 'Disponible maintenant' : 'Hors ligne ou hors horaires',
    todayHoursLabel,
  };
}

export function formatScheduleSummary(scheduleInput?: AvailabilitySchedule | string | null): string[] {
  const schedule = normalizeAvailabilitySchedule(scheduleInput);
  const lines: string[] = [];
  for (const day of WEEKDAYS) {
    const slot = schedule[day.key];
    if (slot?.enabled && slot.start && slot.end) {
      lines.push(`${day.shortLabel} : ${slot.start} – ${slot.end}`);
    }
  }
  return lines;
}

export interface ProfileChecklistItem {
  key: string;
  label: string;
  completed: boolean;
  optional?: boolean;
  targetPath: string;
}

export interface ProfileCompletenessResult {
  percentage: number;
  completedCount: number;
  totalCount: number;
  items: ProfileChecklistItem[];
}

export function computeProfileCompleteness(
  role: UserRole | undefined | null,
  profile: {
    name?: string | null;
    avatar?: string | null;
    logo?: string | null;
    coverImage?: string | null;
    phone?: string | null;
    whatsapp?: string | null;
    email?: string | null;
    preferredCommune?: string | null;
    notificationPreferences?: NotificationPreferences | null;
    bio?: string | null;
    description?: string | null;
    specialties?: string[] | null;
    operatingCommunes?: string[] | null;
    communes?: string[] | null;
    commune?: string | null;
    languages?: string[] | null;
    experienceYears?: number | null;
    professionalCardNumber?: string | null;
    agencyId?: string | null;
    agencyName?: string | null;
    availabilitySchedule?: AvailabilitySchedule | null;
    openingHours?: AvailabilitySchedule | null;
    address?: string | null;
    rccm?: string | null;
    rccmOrNif?: string | null;
    nif?: string | null;
    website?: string | null;
    socialLinks?: SocialLinks | null;
  }
): ProfileCompletenessResult {
  const cleanName = String(profile.name || '').trim();
  const hasRealName = cleanName.length >= 2;
  const hasPhone = isRealPhoneValue(profile.phone);
  const hasWhatsapp = isRealPhoneValue(profile.whatsapp);
  const hasPreferredCommune = Boolean(String(profile.preferredCommune || '').trim());
  const hasNotifications = Boolean(
    profile.notificationPreferences &&
      typeof profile.notificationPreferences === 'object' &&
      profile.notificationPreferences.configured === true
  );

  if (role === 'agency') {
    const hasLogo = isRealMediaUrl(profile.logo || profile.avatar);
    const hasCover = isRealMediaUrl(profile.coverImage);
    const hasAddress = Boolean(String(profile.address || '').trim());
    const agencyCommunes = parseStringArray(profile.communes);
    if (agencyCommunes.length === 0 && String(profile.commune || '').trim()) {
      agencyCommunes.push(String(profile.commune).trim());
    }
    const hasCommunes = agencyCommunes.length > 0;
    const hasEmail = Boolean(String(profile.email || '').trim() && String(profile.email).includes('@'));
    const hasRccm = Boolean(String(profile.rccm || profile.rccmOrNif || '').trim());
    const hasNif = Boolean(String(profile.nif || '').trim());
    const hasWebsite = Boolean(sanitizeExternalUrl(profile.website));
    const socials = normalizeSocialLinks(profile.socialLinks);
    const hasSocialLinks = Object.values(socials).some((v) => Boolean(v));
    const hasDescription = Boolean(String(profile.description || profile.bio || '').trim().length >= 10);
    const hasOpeningHours = hasConfiguredSchedule(profile.openingHours || profile.availabilitySchedule);

    const items: ProfileChecklistItem[] = [
      { key: 'name', label: "Nom de l'agence", completed: hasRealName, targetPath: '/pro/plus/profil' },
      { key: 'logo', label: 'Logo officiel', completed: hasLogo, targetPath: '/pro/plus/profil' },
      { key: 'coverImage', label: 'Image de couverture', completed: hasCover, targetPath: '/pro/plus/profil' },
      { key: 'address', label: 'Adresse du siège', completed: hasAddress, targetPath: '/pro/plus/profil' },
      { key: 'communes', label: 'Communes desservies', completed: hasCommunes, targetPath: '/pro/plus/profil' },
      { key: 'phone', label: 'Téléphone du standard', completed: hasPhone, targetPath: '/pro/plus/profil' },
      { key: 'whatsapp', label: 'WhatsApp agence', completed: hasWhatsapp, targetPath: '/pro/plus/profil' },
      { key: 'email', label: 'E-mail professionnel', completed: hasEmail, targetPath: '/pro/plus/profil' },
      { key: 'rccm', label: 'Numéro RCCM', completed: hasRccm, targetPath: '/pro/plus/profil' },
      { key: 'nif', label: 'Numéro NIF', completed: hasNif, targetPath: '/pro/plus/profil' },
      { key: 'website', label: 'Site web', completed: hasWebsite, targetPath: '/pro/plus/profil' },
      { key: 'socialLinks', label: 'Réseaux sociaux', completed: hasSocialLinks, targetPath: '/pro/plus/profil' },
      { key: 'description', label: "Description de l'agence", completed: hasDescription, targetPath: '/pro/plus/profil' },
      { key: 'openingHours', label: "Horaires d'ouverture", completed: hasOpeningHours, targetPath: '/pro/plus/profil' },
    ];

    const completedCount = items.filter((i) => i.completed).length;
    return {
      percentage: Math.round((completedCount / items.length) * 100),
      completedCount,
      totalCount: items.length,
      items,
    };
  }

  if (role === 'agent') {
    const hasAvatar = isRealMediaUrl(profile.avatar);
    const hasBio = Boolean(String(profile.bio || '').trim().length >= 10);
    const hasSpecialties = parseStringArray(profile.specialties).length > 0;
    const hasOperatingCommunes = parseStringArray(profile.operatingCommunes).length > 0;
    const hasLanguages = parseStringArray(profile.languages).length > 0;
    const hasExperience =
      profile.experienceYears !== undefined &&
      profile.experienceYears !== null &&
      Number.isFinite(Number(profile.experienceYears)) &&
      Number(profile.experienceYears) >= 0;
    const hasAgencyAffiliation = Boolean(
      String(profile.agencyName || '').trim() || String(profile.agencyId || '').trim()
    );
    const hasAvailability = hasConfiguredSchedule(profile.availabilitySchedule);
    const hasCardNumber = Boolean(String(profile.professionalCardNumber || '').trim());

    const items: ProfileChecklistItem[] = [
      { key: 'name', label: 'Nom complet', completed: hasRealName, targetPath: '/pro/plus/profil' },
      { key: 'avatar', label: 'Photo de profil', completed: hasAvatar, targetPath: '/pro/plus/profil' },
      { key: 'phone', label: 'Numéro de téléphone', completed: hasPhone, targetPath: '/pro/plus/profil' },
      { key: 'whatsapp', label: 'Numéro WhatsApp', completed: hasWhatsapp, targetPath: '/pro/plus/profil' },
      { key: 'preferredCommune', label: 'Commune préférée', completed: hasPreferredCommune, targetPath: '/pro/plus/profil' },
      { key: 'notificationPreferences', label: 'Préférences de notification', completed: hasNotifications, targetPath: '/pro/plus/profil' },
      { key: 'bio', label: 'Présentation / Bio', completed: hasBio, targetPath: '/pro/plus/profil' },
      { key: 'specialties', label: 'Spécialités immobilières', completed: hasSpecialties, targetPath: '/pro/plus/profil' },
      { key: 'operatingCommunes', label: "Communes d'activité", completed: hasOperatingCommunes, targetPath: '/pro/plus/profil' },
      { key: 'languages', label: 'Langues parlées', completed: hasLanguages, targetPath: '/pro/plus/profil' },
      { key: 'experienceYears', label: "Années d'expérience", completed: hasExperience, targetPath: '/pro/plus/profil' },
      { key: 'agencyAffiliation', label: 'Agence de rattachement (ou indépendant)', completed: hasAgencyAffiliation, targetPath: '/pro/plus/profil' },
      { key: 'availabilitySchedule', label: 'Horaires de disponibilité', completed: hasAvailability, targetPath: '/pro/plus/profil' },
      { key: 'professionalCardNumber', label: 'Carte professionnelle (facultatif)', completed: hasCardNumber, optional: true, targetPath: '/pro/plus/profil' },
    ];

    const requiredItems = items.filter((i) => !i.optional);
    const completedRequired = requiredItems.filter((i) => i.completed).length;
    return {
      percentage: Math.round((completedRequired / requiredItems.length) * 100),
      completedCount: completedRequired,
      totalCount: requiredItems.length,
      items,
    };
  }

  // Utilisateur / Particulier
  const hasAvatar = isRealMediaUrl(profile.avatar);
  const items: ProfileChecklistItem[] = [
    { key: 'name', label: 'Nom complet', completed: hasRealName, targetPath: '/compte/profil' },
    { key: 'avatar', label: 'Photo de profil', completed: hasAvatar, targetPath: '/compte/profil' },
    { key: 'phone', label: 'Téléphone (privé)', completed: hasPhone, targetPath: '/compte/profil' },
    { key: 'whatsapp', label: 'Numéro WhatsApp', completed: hasWhatsapp, targetPath: '/compte/profil' },
    { key: 'preferredCommune', label: 'Commune préférée', completed: hasPreferredCommune, targetPath: '/compte/profil' },
    { key: 'notificationPreferences', label: 'Préférences de notification', completed: hasNotifications, targetPath: '/compte/profil' },
  ];

  const completedCount = items.filter((i) => i.completed).length;
  return {
    percentage: Math.round((completedCount / items.length) * 100),
    completedCount,
    totalCount: items.length,
    items,
  };
}
