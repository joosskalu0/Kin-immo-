const fs = require('fs');
const path = require('path');

const WEEKDAY_KEYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

function parseJsonSafe(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  try {
    return JSON.parse(trimmed);
  } catch {
    return fallback;
  }
}

function parseStringArraySafe(raw) {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map((v) => String(v || '').trim()).filter(Boolean)));
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      const parsed = parseJsonSafe(trimmed, null);
      if (Array.isArray(parsed)) return parseStringArraySafe(parsed);
    }
    return Array.from(new Set(trimmed.split(',').map((s) => s.trim()).filter(Boolean)));
  }
  return [];
}

function sanitizeExternalUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeSocialLinks(raw) {
  const obj = typeof raw === 'string' ? parseJsonSafe(raw, {}) : (raw || {});
  if (!obj || typeof obj !== 'object') return {};
  const allowed = ['facebook', 'instagram', 'linkedin', 'tiktok', 'x'];
  const out = {};
  for (const key of allowed) {
    if (typeof obj[key] === 'string' && obj[key].trim()) {
      const safe = sanitizeExternalUrl(obj[key]);
      if (safe) out[key] = safe;
    }
  }
  return out;
}

function normalizeSchedule(raw) {
  const obj = typeof raw === 'string' ? parseJsonSafe(raw, {}) : (raw || {});
  const out = {};
  const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
  for (const key of WEEKDAY_KEYS) {
    const entry = obj && typeof obj === 'object' ? obj[key] : null;
    if (entry && typeof entry === 'object') {
      const start = typeof entry.start === 'string' && timeRegex.test(entry.start.trim()) ? entry.start.trim() : '';
      const end = typeof entry.end === 'string' && timeRegex.test(entry.end.trim()) ? entry.end.trim() : '';
      out[key] = {
        enabled: Boolean(entry.enabled && start && end),
        start,
        end
      };
    } else {
      out[key] = { enabled: false, start: '', end: '' };
    }
  }
  return out;
}

function normalizeNotificationPreferences(raw) {
  const obj = typeof raw === 'string' ? parseJsonSafe(raw, null) : raw;
  if (!obj || typeof obj !== 'object') return null;
  return {
    configured: obj.configured !== false,
    emailAlerts: Boolean(obj.emailAlerts),
    whatsappAlerts: Boolean(obj.whatsappAlerts),
    inAppAlerts: obj.inAppAlerts !== false,
    instantAlerts: Boolean(obj.instantAlerts),
    dailyDigest: Boolean(obj.dailyDigest),
    favoriteUpdates: obj.favoriteUpdates !== false
  };
}

function persistAvatarOrMedia(value, prefix = 'profile') {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith('data:image/')) {
    if (/^(https?:\/\/|\/)/i.test(trimmed)) return trimmed;
    return null;
  }
  try {
    const matches = trimmed.match(/^data:image\/([A-Za-z0-9.+-]+);base64,(.+)$/s);
    if (!matches || matches.length !== 3) return null;
    const rawExt = matches[1].toLowerCase();
    const ext = rawExt.includes('png')
      ? 'png'
      : rawExt.includes('webp')
      ? 'webp'
      : rawExt.includes('gif')
      ? 'gif'
      : rawExt.includes('avif')
      ? 'avif'
      : 'jpg';
    const uploadDir = path.join(__dirname, '..', 'uploads', 'images');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    const cleanPrefix = String(prefix).replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `${cleanPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
    fs.writeFileSync(path.join(uploadDir, filename), Buffer.from(matches[2], 'base64'));
    return `/uploads/images/${filename}`;
  } catch {
    return trimmed.length <= 65000 ? trimmed : null;
  }
}

function buildWhatsappUrl(rawPhoneOrWhatsapp, message = '') {
  const digits = String(rawPhoneOrWhatsapp || '').replace(/\D/g, '');
  if (digits.length < 8) return null;
  const normalizedDigits = digits.startsWith('0') && digits.length === 10
    ? `243${digits.slice(1)}`
    : digits;
  const base = `https://wa.me/${normalizedDigits}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

module.exports = {
  parseJsonSafe,
  parseStringArraySafe,
  sanitizeExternalUrl,
  normalizeSocialLinks,
  normalizeSchedule,
  normalizeNotificationPreferences,
  persistAvatarOrMedia,
  buildWhatsappUrl
};
