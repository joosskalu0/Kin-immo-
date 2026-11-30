const crypto = require('crypto');
const pool = require('../config/database');

const LISTING_EXPIRATION_DAYS = 90;
const LISTING_EXPIRATION_MS = LISTING_EXPIRATION_DAYS * 24 * 60 * 60 * 1000;
const DAILY_MIN_INTERVAL_MS = 23 * 60 * 60 * 1000;

let schemaEnsured = false;

async function ensureAlertsSchema(db = pool) {
  if (schemaEnsured && db === pool) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS \`saved_searches\` (
      \`id\` VARCHAR(64) NOT NULL,
      \`user_id\` VARCHAR(64) NOT NULL,
      \`title\` VARCHAR(160) NOT NULL,
      \`filters_json\` JSON NOT NULL,
      \`notify_frequency\` ENUM('instant', 'daily') NOT NULL DEFAULT 'instant',
      \`is_active\` BOOLEAN NOT NULL DEFAULT TRUE,
      \`last_checked_at\` TIMESTAMP NULL DEFAULT NULL,
      \`last_notified_at\` TIMESTAMP NULL DEFAULT NULL,
      \`last_matched_count\` INT NOT NULL DEFAULT 0,
      \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      INDEX \`idx_saved_searches_user\` (\`user_id\`),
      INDEX \`idx_saved_searches_active_freq\` (\`is_active\`, \`notify_frequency\`),
      CONSTRAINT \`fk_saved_searches_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS \`in_app_notifications\` (
      \`id\` VARCHAR(64) NOT NULL,
      \`user_id\` VARCHAR(64) NOT NULL,
      \`saved_search_id\` VARCHAR(64) DEFAULT NULL,
      \`property_id\` VARCHAR(64) DEFAULT NULL,
      \`type\` ENUM('search_alert', 'favorite_status', 'system') NOT NULL DEFAULT 'search_alert',
      \`title\` VARCHAR(255) NOT NULL,
      \`message\` TEXT NOT NULL,
      \`link\` VARCHAR(500) DEFAULT NULL,
      \`metadata\` JSON DEFAULT NULL,
      \`is_read\` BOOLEAN NOT NULL DEFAULT FALSE,
      \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      INDEX \`idx_in_app_notif_user_read\` (\`user_id\`, \`is_read\`, \`created_at\`),
      CONSTRAINT \`fk_in_app_notif_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS \`alert_deliveries\` (
      \`id\` VARCHAR(64) NOT NULL,
      \`saved_search_id\` VARCHAR(64) NOT NULL,
      \`property_id\` VARCHAR(64) NOT NULL,
      \`user_id\` VARCHAR(64) NOT NULL,
      \`channel\` ENUM('in_app', 'email', 'both') NOT NULL DEFAULT 'both',
      \`sent_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`unique_search_property_delivery\` (\`saved_search_id\`, \`property_id\`),
      INDEX \`idx_alert_deliveries_user\` (\`user_id\`, \`sent_at\`),
      CONSTRAINT \`fk_alert_deliveries_search\` FOREIGN KEY (\`saved_search_id\`) REFERENCES \`saved_searches\` (\`id\`) ON DELETE CASCADE,
      CONSTRAINT \`fk_alert_deliveries_property\` FOREIGN KEY (\`property_id\`) REFERENCES \`properties\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  if (db === pool) {
    schemaEnsured = true;
  }
}

function resetAlertsSchemaCache() {
  schemaEnsured = false;
}

function parseJsonSafe(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val !== 'string') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeFilters(raw) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  if (typeof f.searchQuery === 'string' && f.searchQuery.trim()) out.searchQuery = f.searchQuery.trim();
  if (typeof f.city === 'string' && f.city.trim()) out.city = f.city.trim();
  if (typeof f.commune === 'string' && f.commune.trim() && f.commune !== 'all') out.commune = f.commune.trim();
  if (typeof f.quartier === 'string' && f.quartier.trim() && f.quartier !== 'all') out.quartier = f.quartier.trim();
  if (typeof f.avenue === 'string' && f.avenue.trim()) out.avenue = f.avenue.trim();
  if (typeof f.type === 'string' && f.type.trim() && f.type !== 'all') out.type = f.type.trim();
  if (typeof f.status === 'string' && f.status.trim() && f.status !== 'all') out.status = f.status.trim();
  const minPrice = Number(f.minPrice);
  const maxPrice = Number(f.maxPrice);
  const minBedrooms = Number(f.minBedrooms);
  const minArea = Number(f.minArea);
  if (Number.isFinite(minPrice) && minPrice > 0) out.minPrice = minPrice;
  if (Number.isFinite(maxPrice) && maxPrice > 0 && maxPrice < 5000000) out.maxPrice = maxPrice;
  if (Number.isFinite(minBedrooms) && minBedrooms > 0) out.minBedrooms = minBedrooms;
  if (Number.isFinite(minArea) && minArea > 0) out.minArea = minArea;
  if (f.customFields && typeof f.customFields === 'object') {
    const cf = {};
    for (const [k, v] of Object.entries(f.customFields)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        cf[k] = v;
      }
    }
    if (Object.keys(cf).length > 0) out.customFields = cf;
  }
  return out;
}

function normalizeFrequency(freq) {
  const clean = String(freq || '').trim().toLowerCase();
  if (clean === 'daily' || clean === 'quotidienne') return 'daily';
  return 'instant';
}

function parseDateMs(val) {
  if (!val) return null;
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(String(val));
  return Number.isFinite(ms) ? ms : null;
}

function mapPropertyRow(row) {
  const rawCustomFields = parseJsonSafe(row.custom_fields, {});
  const mediaMeta = rawCustomFields && typeof rawCustomFields === 'object' ? rawCustomFields._mediaMeta : null;
  const cleanCustomFields =
    rawCustomFields && typeof rawCustomFields === 'object'
      ? Object.fromEntries(Object.entries(rawCustomFields).filter(([k]) => k !== '_mediaMeta'))
      : {};
  const amenities = parseJsonSafe(row.amenities, []);
  const listingStatus =
    row.listing_status ||
    mediaMeta?.listingStatus ||
    (row.published === 0 || row.published === false ? 'DRAFT' : 'PUBLISHED');

  return {
    id: row.id,
    title: row.title || 'Bien immobilier Kinimmo',
    description: row.description || '',
    price: Number(row.price || 0),
    currency: row.currency || 'USD',
    period: row.period || 'total',
    type: row.type || 'apartment',
    status: row.status || 'for-sale',
    listingStatus,
    availability_status: row.availability_status || undefined,
    trust_status: row.trust_status || undefined,
    address: row.address || '',
    city: row.city || 'Kinshasa',
    commune: row.commune || '',
    quartier: row.quartier || '',
    avenue: row.avenue || '',
    referencePoint: row.reference_point || '',
    bedrooms: Number(row.bedrooms || 0),
    bathrooms: Number(row.bathrooms || 0),
    area: Number(row.area || 0),
    amenities: Array.isArray(amenities) ? amenities : [],
    customFields: cleanCustomFields,
    fraudStatus: mediaMeta?.fraudStatus || undefined,
    published: row.published !== 0 && row.published !== false,
    softHiddenByPlan: Boolean(row.soft_hidden_by_plan),
    isSuspended: Boolean(row.is_suspended || row.suspended),
    thumbnail: row.thumbnail || null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : undefined,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
  };
}

function isPropertyAvailableForAlerts(prop, nowMs = Date.now()) {
  if (!prop) return false;
  const lifecycle = String(prop.listingStatus || '').trim().toUpperCase();
  const status = String(prop.status || '').trim().toLowerCase();
  const availability = String(prop.availability_status || '').trim().toLowerCase();
  const trustStatus = String(prop.trust_status || '').trim().toLowerCase();

  if (
    prop.published === false ||
    prop.softHiddenByPlan === true ||
    prop.isSuspended === true ||
    prop.fraudStatus === 'suspect' ||
    status === 'sold' ||
    status === 'rented' ||
    status === 'pending' ||
    availability === 'sold' ||
    availability === 'rented' ||
    availability === 'withdrawn' ||
    trustStatus === 'expired' ||
    trustStatus === 'suspended' ||
    ['DRAFT', 'PENDING_REVIEW', 'RENTED', 'SOLD', 'ARCHIVED', 'EXPIRED', 'SUSPENDED', 'HIDDEN'].includes(lifecycle)
  ) {
    return false;
  }

  const lastUpdateMs = parseDateMs(prop.updatedAt) ?? parseDateMs(prop.createdAt);
  if (lastUpdateMs !== null && nowMs - lastUpdateMs > LISTING_EXPIRATION_MS) {
    return false;
  }

  return true;
}

function doesPropertyMatchFilters(prop, rawFilters, nowMs = Date.now()) {
  if (!isPropertyAvailableForAlerts(prop, nowMs)) return false;

  const filters = normalizeFilters(rawFilters);

  if (filters.status && filters.status !== 'all') {
    if (String(prop.status || '').toLowerCase() !== String(filters.status).toLowerCase()) {
      return false;
    }
  }
  if (filters.type && filters.type !== 'all') {
    if (String(prop.type || '').toLowerCase() !== String(filters.type).toLowerCase()) {
      return false;
    }
  }
  if (filters.commune && filters.commune !== 'all') {
    const target = filters.commune.toLowerCase();
    if (
      !String(prop.commune || '').toLowerCase().includes(target) &&
      !String(prop.address || '').toLowerCase().includes(target)
    ) {
      return false;
    }
  }
  if (filters.quartier && filters.quartier !== 'all') {
    const target = filters.quartier.toLowerCase();
    if (
      !String(prop.quartier || '').toLowerCase().includes(target) &&
      !String(prop.address || '').toLowerCase().includes(target)
    ) {
      return false;
    }
  }
  if (filters.avenue) {
    const target = filters.avenue.toLowerCase();
    if (
      !String(prop.avenue || '').toLowerCase().includes(target) &&
      !String(prop.address || '').toLowerCase().includes(target)
    ) {
      return false;
    }
  }
  if (filters.minPrice && Number(prop.price || 0) < filters.minPrice) return false;
  if (filters.maxPrice && Number(prop.price || 0) > filters.maxPrice) return false;
  if (filters.minBedrooms && Number(prop.bedrooms || 0) < filters.minBedrooms) return false;
  if (filters.minArea && Number(prop.area || 0) < filters.minArea) return false;

  if (filters.searchQuery) {
    const tokens = filters.searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const amenitiesText = Array.isArray(prop.amenities) ? prop.amenities.join(' ').toLowerCase() : '';
    const customFieldsText = prop.customFields
      ? Object.values(prop.customFields)
          .filter((v) => typeof v === 'string' || typeof v === 'number')
          .join(' ')
          .toLowerCase()
      : '';
    const corpus = [
      prop.title,
      prop.description || '',
      prop.type || '',
      prop.city || '',
      prop.address || '',
      prop.commune || '',
      prop.quartier || '',
      prop.avenue || '',
      prop.referencePoint || '',
      amenitiesText,
      customFieldsText,
    ]
      .join(' ')
      .toLowerCase();

    if (!tokens.every((t) => corpus.includes(t))) return false;
  }

  if (filters.customFields && Object.keys(filters.customFields).length > 0) {
    for (const [key, val] of Object.entries(filters.customFields)) {
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        const propVal = prop.customFields?.[key];
        if (!propVal || !String(propVal).toLowerCase().includes(String(val).toLowerCase())) {
          return false;
        }
      }
    }
  }

  return true;
}

async function sendAlertEmail({ to, userName, searchTitle, properties, siteOrigin = 'https://kinimmo.com' }) {
  const recipientEmail = String(to || '').trim();
  if (!recipientEmail) {
    return { delivered: false, channel: 'no_email' };
  }

  const count = properties.length;
  const safeName = escapeHtml(userName || 'Client Kinimmo');
  const safeSearchTitle = escapeHtml(searchTitle || 'Votre alerte immobilière');
  const origin = String(siteOrigin || process.env.FRONTEND_URL || 'https://kinimmo.com').replace(/\/+$/, '');

  const subject =
    count === 1
      ? `[Kinimmo Alerte] Nouveau bien : ${properties[0].title}`
      : `[Kinimmo Alerte] ${count} nouveaux biens pour « ${searchTitle} »`;

  const textLines = [
    `Bonjour ${userName || 'Client Kinimmo'},`,
    '',
    `${count} nouvelle${count > 1 ? 's' : ''} annonce${count > 1 ? 's' : ''} correspond${count > 1 ? 'ent' : ''} à votre recherche « ${searchTitle} » :`,
    '',
    ...properties.slice(0, 8).map(
      (p) =>
        `- ${p.title} (${p.commune || p.city || 'Kinshasa'}) : ${Number(p.price || 0).toLocaleString('fr-FR')} ${p.currency || 'USD'} -> ${origin}/annonces/${encodeURIComponent(p.id)}`
    ),
    '',
    `Gérer vos alertes : ${origin}/alertes`,
    '',
    'L’équipe Kinimmo',
  ];
  const text = textLines.join('\n');

  const itemsHtml = properties
    .slice(0, 8)
    .map((p) => {
      const propUrl = `${origin}/annonces/${encodeURIComponent(p.id)}`;
      const priceText = `${Number(p.price || 0).toLocaleString('fr-FR')} ${escapeHtml(p.currency || 'USD')}${
        p.status === 'for-rent' && p.period === 'month' ? '/mois' : ''
      }`;
      return `
        <tr>
          <td style="padding: 12px 0; border-bottom: 1px solid #e2e8f0;">
            <div style="font-weight: 700; font-size: 14px; color: #0f172a;">${escapeHtml(p.title)}</div>
            <div style="font-size: 13px; color: #475569; margin-top: 2px;">
              ${escapeHtml(p.commune || p.city || 'Kinshasa')} · <strong style="color: #1D4ED8;">${priceText}</strong>
            </div>
            <div style="margin-top: 6px;">
              <a href="${propUrl}" style="display: inline-block; font-size: 12px; font-weight: 700; color: #1D4ED8; text-decoration: none;">Voir l'annonce &rarr;</a>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background-color: #1D4ED8; padding: 20px 24px; color: #ffffff;">
        <div style="font-size: 16px; font-weight: 800; letter-spacing: 0.3px;">Kinimmo · Alerte Immobilière</div>
        <div style="font-size: 13px; opacity: 0.9; margin-top: 4px;">${safeSearchTitle}</div>
      </div>
      <div style="padding: 24px;">
        <p style="font-size: 14px; margin: 0 0 12px 0;">Bonjour <strong>${safeName}</strong>,</p>
        <p style="font-size: 14px; color: #334155; margin: 0 0 16px 0; line-height: 1.5;">
          ${count} nouvelle${count > 1 ? 's' : ''} annonce${count > 1 ? 's' : ''} correspond${count > 1 ? 'ent' : ''} à vos critères enregistrés :
        </p>
        <table style="width: 100%; border-collapse: collapse;">${itemsHtml}</table>
        <div style="margin-top: 20px;">
          <a href="${origin}/alertes" style="display: inline-block; background-color: #FACC15; color: #0f172a; font-weight: 800; font-size: 13px; padding: 10px 18px; border-radius: 10px; text-decoration: none;">
            Gérer mes alertes
          </a>
        </div>
      </div>
      <div style="background-color: #f8fafc; padding: 14px 24px; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
        Vous recevez cet e-mail car vous avez activé une alerte sur Kinimmo.
      </div>
    </div>
  `;

  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser || 'no-reply@kinimmo.cd';

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const nodemailer = require('nodemailer');
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });
      await transporter.sendMail({
        from: smtpFrom,
        to: recipientEmail,
        subject,
        text,
        html,
      });
      return { delivered: true, channel: 'smtp' };
    } catch (err) {
      console.error('[AlertsEmail] Erreur SMTP:', err.message);
    }
  }

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.SMTP_FROM?.trim() || 'Kinimmo <no-reply@kinimmo.cd>',
          to: [recipientEmail],
          subject,
          text,
          html,
        }),
      });
      if (resp.ok) {
        return { delivered: true, channel: 'resend' };
      }
    } catch (err) {
      console.error('[AlertsEmail] Erreur Resend:', err.message);
    }
  }

  return { delivered: false, channel: 'skipped_no_provider' };
}

function isSearchDueForRun(searchRow, frequencyFilter = 'all', forceDaily = false, nowMs = Date.now()) {
  const freq = normalizeFrequency(searchRow.notify_frequency);
  if (frequencyFilter === 'instant' && freq !== 'instant') return false;
  if (frequencyFilter === 'daily' && freq !== 'daily') return false;

  if (freq === 'daily' && !forceDaily) {
    const lastNotifiedMs = parseDateMs(searchRow.last_notified_at);
    if (lastNotifiedMs !== null && nowMs - lastNotifiedMs < DAILY_MIN_INTERVAL_MS) {
      return false;
    }
  }
  return true;
}

async function fetchCandidateProperties(db = pool) {
  try {
    const [rows] = await db.query(
      `SELECT p.*,
              (SELECT image_url FROM property_images WHERE property_id = p.id ORDER BY display_order ASC LIMIT 1) AS thumbnail,
              tpa.availability_status AS availability_status
       FROM properties p
       LEFT JOIN trust_property_availability tpa ON tpa.property_id = p.id
       WHERE p.published = TRUE
       ORDER BY p.created_at DESC`
    );
    return rows.map(mapPropertyRow);
  } catch (err) {
    // Fallback si la table trust_property_availability n'existe pas encore
    const [rows] = await db.query(
      `SELECT p.*,
              (SELECT image_url FROM property_images WHERE property_id = p.id ORDER BY display_order ASC LIMIT 1) AS thumbnail
       FROM properties p
       WHERE p.published = TRUE
       ORDER BY p.created_at DESC`
    );
    return rows.map(mapPropertyRow);
  }
}

async function processSavedSearchAlerts({
  db = pool,
  frequency = 'all',
  forceDaily = false,
  dryRun = false,
  targetSearchId = null,
  siteOrigin = 'https://kinimmo.com',
  emailSender = sendAlertEmail,
  nowMs = Date.now(),
} = {}) {
  await ensureAlertsSchema(db);

  const normalizedFreq = ['instant', 'daily'].includes(String(frequency || '').toLowerCase())
    ? String(frequency).toLowerCase()
    : 'all';

  let searchQuery = `
    SELECT ss.*, u.name AS user_name, u.email AS user_email
    FROM saved_searches ss
    JOIN users u ON u.id = ss.user_id
    WHERE ss.is_active = TRUE
  `;
  const searchParams = [];
  if (targetSearchId) {
    searchQuery += ' AND ss.id = ?';
    searchParams.push(targetSearchId);
  }
  searchQuery += ' ORDER BY ss.created_at DESC';

  const [searchRows] = await db.query(searchQuery, searchParams);
  const dueSearches = searchRows.filter((row) => isSearchDueForRun(row, normalizedFreq, forceDaily, nowMs));

  if (dueSearches.length === 0) {
    return {
      success: true,
      frequency: normalizedFreq,
      dryRun: Boolean(dryRun),
      checkedSearches: 0,
      triggeredSearches: 0,
      matchedListingsCount: 0,
      inAppCreated: 0,
      emailsSent: 0,
      details: [],
    };
  }

  const candidateProperties = await fetchCandidateProperties(db);

  let triggeredSearches = 0;
  let matchedListingsCount = 0;
  let inAppCreated = 0;
  let emailsSent = 0;
  const details = [];

  for (const search of dueSearches) {
    const filters = parseJsonSafe(search.filters_json, {});
    const matchedProps = candidateProperties.filter((prop) => doesPropertyMatchFilters(prop, filters, nowMs));

    const [deliveredRows] = await db.query(
      'SELECT property_id FROM alert_deliveries WHERE saved_search_id = ?',
      [search.id]
    );
    const alreadyDeliveredIds = new Set(deliveredRows.map((r) => r.property_id));

    // N'alerter que pour les annonces créées/mises à jour après la création de l'alerte ou jamais livrées
    // Note: on exclut les biens déjà connus lors de la création si last_checked_at est null? Non: si on veut
    // alerter sur les nouveaux biens à partir de la création, on compare createdAt >= search.created_at OU déjà livrés.
    const searchCreatedMs = parseDateMs(search.created_at) || 0;
    const newMatches = matchedProps.filter((prop) => {
      if (alreadyDeliveredIds.has(prop.id)) return false;
      const propCreatedMs = parseDateMs(prop.createdAt) ?? parseDateMs(prop.updatedAt) ?? nowMs;
      return propCreatedMs >= searchCreatedMs - 5000;
    });

    if (!dryRun) {
      await db.query(
        'UPDATE saved_searches SET last_checked_at = NOW(), last_matched_count = ? WHERE id = ?',
        [matchedProps.length, search.id]
      );
    }

    if (newMatches.length === 0) {
      details.push({
        searchId: search.id,
        title: search.title,
        frequency: search.notify_frequency,
        totalMatches: matchedProps.length,
        newMatches: 0,
        emailChannel: 'none',
      });
      continue;
    }

    triggeredSearches += 1;
    matchedListingsCount += newMatches.length;

    let emailRes = { delivered: false, channel: dryRun ? 'dry_run' : 'skipped' };

    if (!dryRun) {
      const notifId = `inapp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const primaryProp = newMatches[0];
      const notifTitle =
        newMatches.length === 1
          ? `Nouveau bien : ${primaryProp.title}`
          : `${newMatches.length} nouveaux biens pour « ${search.title} »`;
      const notifMessage =
        newMatches.length === 1
          ? `${primaryProp.commune || primaryProp.city || 'Kinshasa'} · ${Number(primaryProp.price || 0).toLocaleString('fr-FR')} ${primaryProp.currency || 'USD'} — Alerte « ${search.title} ».`
          : `${newMatches
              .slice(0, 3)
              .map((p) => p.title)
              .join(', ')}${newMatches.length > 3 ? ` (+${newMatches.length - 3})` : ''}.`;
      const notifLink =
        newMatches.length === 1
          ? `/annonces/${encodeURIComponent(primaryProp.id)}`
          : '/alertes';

      await db.query(
        `INSERT INTO in_app_notifications
          (id, user_id, saved_search_id, property_id, type, title, message, link, metadata, is_read)
         VALUES (?, ?, ?, ?, 'search_alert', ?, ?, ?, ?, FALSE)`,
        [
          notifId,
          search.user_id,
          search.id,
          primaryProp.id,
          notifTitle.slice(0, 255),
          notifMessage,
          notifLink,
          JSON.stringify({
            savedSearchId: search.id,
            searchTitle: search.title,
            propertyIds: newMatches.map((p) => p.id),
            frequency: search.notify_frequency,
          }),
        ]
      );
      inAppCreated += 1;

      if (search.user_email) {
        emailRes = await emailSender({
          to: search.user_email,
          userName: search.user_name,
          searchTitle: search.title,
          properties: newMatches,
          siteOrigin,
        });
        if (emailRes && emailRes.delivered) {
          emailsSent += 1;
        }
      }

      const channelStored = emailRes && emailRes.delivered ? 'both' : 'in_app';
      for (const prop of newMatches) {
        const deliveryId = `deliv_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        await db.query(
          `INSERT IGNORE INTO alert_deliveries (id, saved_search_id, property_id, user_id, channel)
           VALUES (?, ?, ?, ?, ?)`,
          [deliveryId, search.id, prop.id, search.user_id, channelStored]
        );
      }

      await db.query('UPDATE saved_searches SET last_notified_at = NOW() WHERE id = ?', [search.id]);
    }

    details.push({
      searchId: search.id,
      title: search.title,
      frequency: search.notify_frequency,
      totalMatches: matchedProps.length,
      newMatches: newMatches.length,
      emailChannel: emailRes.channel,
    });
  }

  return {
    success: true,
    frequency: normalizedFreq,
    dryRun: Boolean(dryRun),
    checkedSearches: dueSearches.length,
    triggeredSearches,
    matchedListingsCount,
    inAppCreated,
    emailsSent,
    details,
  };
}

function verifyCronSecretHeader(req) {
  const configured = String(process.env.CRON_SECRET || '').trim();
  if (!configured) {
    return { ok: false, status: 503, message: 'CRON_SECRET non configuré sur le serveur.' };
  }
  const xCron = String(req.headers['x-cron-secret'] || '').trim();
  const authHeader = String(req.headers['authorization'] || '').trim();
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const provided = xCron || bearer;

  if (!provided) {
    return { ok: false, status: 401, message: 'Clé secrète CRON manquante (X-Cron-Secret).' };
  }

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(configured, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 403, message: 'Clé secrète CRON invalide.' };
  }
  return { ok: true };
}

module.exports = {
  ensureAlertsSchema,
  resetAlertsSchemaCache,
  normalizeFilters,
  normalizeFrequency,
  isPropertyAvailableForAlerts,
  doesPropertyMatchFilters,
  isSearchDueForRun,
  sendAlertEmail,
  processSavedSearchAlerts,
  verifyCronSecretHeader,
  escapeHtml,
};
