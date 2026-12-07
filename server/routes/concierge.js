const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const pool = require('../config/database');
const { authenticateToken, optionalAuth } = require('../middleware/auth');
const { requireRoles, requireAdmin } = require('../middleware/roles');
const { NotificationService } = require('../services/notificationService');
const { handlers: visitHandlers } = require('./propertyVisits');
const {
  CONCIERGE_SERVICES_P2,
  CANONICAL_STATUSES_P2,
  STATUS_LABELS_FR,
  sanitizeStr,
  normalizeServiceLabel,
  normalizeConciergeStatusP2,
  toLegacyMysqlStatus,
  phonesMatch,
  findMatchingPropertiesForRequest,
  parsePropertyImages,
} = require('../utils/conciergeMatching');

const ALLOWED_STATUSES_INPUT = [
  ...CANONICAL_STATUSES_P2,
  'new',
  'searching',
  'properties_found',
  'visit_scheduled',
  'negotiation',
  'completed',
  'cancelled',
  'nouveau',
  'en cours',
  'proposition envoyée',
  'terminée',
  'annulée',
  'traite',
  'archive',
];

let schemaReadyPromise = null;
let schemaMeta = {
  useLegacyEnumStatus: false,
  hasServiceTypeCol: true,
  hasAssignedMetaCols: true,
};

function parseJsonStringArray(val) {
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

function dbStatusValue(rawStatus) {
  const canonical = normalizeConciergeStatusP2(rawStatus);
  return schemaMeta.useLegacyEnumStatus ? toLegacyMysqlStatus(canonical) : canonical;
}

function serializeConciergeRow(row, { includeAdminNotes = false } = {}) {
  if (!row || typeof row !== 'object') return null;

  const id = String(row.id || '');
  const createdAt = row.created_at || row.createdAt || new Date().toISOString();
  const updatedAt = row.updated_at || row.updatedAt || createdAt;
  const year = new Date(createdAt).getFullYear() || new Date().getFullYear();
  const reference = row.reference || `KIN-CCG-${year}-${id.slice(-4).toUpperCase()}`;

  const budgetMin =
    row.budget_min !== undefined && row.budget_min !== null && row.budget_min !== ''
      ? Number(row.budget_min)
      : null;
  const budgetMax = Number(row.budget_max || 0) || 0;
  const currency = String(row.currency || 'USD').toUpperCase() === 'CDF' ? 'CDF' : 'USD';
  const bedrooms =
    row.bedrooms !== undefined && row.bedrooms !== null && row.bedrooms !== ''
      ? Number(row.bedrooms)
      : null;
  const bathrooms =
    row.bathrooms !== undefined && row.bathrooms !== null && row.bathrooms !== ''
      ? Number(row.bathrooms)
      : null;
  const parking = Boolean(row.parking);
  const furnished = Boolean(row.furnished);

  const services = parseJsonStringArray(row.services);
  const serviceType = normalizeServiceLabel(row.service_type || services[0]);
  const matchedPropertyIds = parseJsonStringArray(row.matched_property_ids);
  const description = row.description ?? null;
  const canonicalStatus = normalizeConciergeStatusP2(row.status);

  const serialized = {
    ...row,
    id,
    reference,
    service_type: serviceType,
    budget_min: budgetMin,
    budget_max: budgetMax,
    currency,
    bedrooms,
    bathrooms,
    parking,
    furnished,
    services: services.length > 0 ? services : [serviceType],
    matched_property_ids: matchedPropertyIds,
    description,
    notes: description || undefined,
    status: canonicalStatus,
    assigned_agent_id: row.assigned_agent_id || null,
    assigned_agent_name: row.assigned_agent_name || null,
    created_at: createdAt,
    updated_at: updatedAt,

    projet: row.project_type || 'Acheter',
    typeBien: row.property_type || 'Autre',
    localisation: {
      commune: row.commune || 'Gombe',
      quartier: row.quartier || undefined,
    },
    budget: {
      min: budgetMin !== null ? budgetMin : undefined,
      max: budgetMax,
      devise: currency,
    },
    caracteristiques: {
      chambres: bedrooms !== null ? bedrooms : undefined,
      sallesDeBain: bathrooms !== null ? bathrooms : undefined,
      parking,
      meuble: furnished,
    },
    client: {
      nomComplet: row.full_name || 'Client Kinimmo',
      telephone: row.phone || '',
      whatsapp: row.whatsapp || undefined,
      email: row.email || '',
      message: description || undefined,
    },
    createdAt,
    updatedAt,
  };

  if (includeAdminNotes) {
    serialized.notesAdmin = row.notes_admin || row.notesAdmin || '';
  } else {
    delete serialized.notesAdmin;
    delete serialized.notes_admin;
    delete serialized.internal_notes;
    delete serialized.admin_notes;
  }

  return serialized;
}

function sanitizeForPublic(row) {
  return serializeConciergeRow(row, { includeAdminNotes: false });
}

function inferProjectFromDesc(desc) {
  const low = String(desc || '').toLowerCase();
  if (/\b(louer|location|loyer|mensuel|bail|studio|meubl[ée])\b/.test(low)) return 'Louer';
  if (/\b(terrain|parcelle|concession|hectare)\b/.test(low)) return 'Trouver un terrain';
  if (/\b(bureau|commercial|magasin|boutique|entrep[ôo]t)\b/.test(low)) return 'Trouver un local commercial';
  return 'Acheter';
}

function inferTypeFromDesc(desc) {
  const low = String(desc || '').toLowerCase();
  if (/\bvilla\b/.test(low)) return 'Villa';
  if (/\b(appartement|appart|studio|penthouse)\b/.test(low)) return 'Appartement';
  if (/\bmaison\b/.test(low)) return 'Maison';
  if (/\b(terrain|parcelle|concession)\b/.test(low)) return 'Terrain';
  if (/\bbureau\b/.test(low)) return 'Bureau';
  if (/\b(local|commercial|magasin|boutique|entrep[ôo]t)\b/.test(low)) return 'Local commercial';
  return 'Autre';
}

function normalizeConciergeData(data) {
  if (!data || typeof data !== 'object') return {};
  const client = data.client || {};
  const localisation = data.localisation || {};
  const budget = data.budget || {};
  const caracteristiques = data.caracteristiques || {};

  const description =
    data.description !== undefined
      ? data.description
      : data.notes !== undefined
      ? data.notes
      : client.message || client.messageSupplementaire || caracteristiques.cahierDesCharges || null;

  const rawService =
    data.service_type ||
    data.serviceType ||
    (Array.isArray(data.services) ? data.services[0] : data.services);

  const serviceType = rawService ? normalizeServiceLabel(rawService) : 'Recherche de bien sur mesure';

  return {
    ...data,
    service_type: serviceType,
    full_name: sanitizeStr(data.full_name || client.nomComplet || client.nom || client.fullName || ''),
    phone: sanitizeStr(data.phone || client.telephone || client.phone || ''),
    whatsapp: sanitizeStr(data.whatsapp || client.whatsapp || client.whatsApp || '') || null,
    email: sanitizeStr(data.email || client.email || client.adresseEmail || ''),
    project_type: sanitizeStr(data.project_type || data.projet || '') || inferProjectFromDesc(description),
    property_type: sanitizeStr(data.property_type || data.typeBien || '') || inferTypeFromDesc(description),
    commune:
      sanitizeStr(
        data.commune ||
          localisation.commune ||
          (Array.isArray(localisation.communesSouhaitees) ? localisation.communesSouhaitees[0] : '') ||
          ''
      ),
    quartier: sanitizeStr(data.quartier || localisation.quartier || '') || null,
    budget_min:
      data.budget_min !== undefined
        ? data.budget_min
        : budget.min !== undefined
        ? budget.min
        : data.budgetMin,
    budget_max:
      data.budget_max !== undefined
        ? data.budget_max
        : budget.max !== undefined
        ? budget.max
        : data.budgetMax,
    currency: sanitizeStr(data.currency || budget.devise || data.devise || 'USD').toUpperCase() || 'USD',
    bedrooms:
      data.bedrooms !== undefined
        ? data.bedrooms
        : caracteristiques.chambres !== undefined
        ? caracteristiques.chambres
        : data.chambres,
    bathrooms:
      data.bathrooms !== undefined
        ? data.bathrooms
        : caracteristiques.sallesDeBain !== undefined
        ? caracteristiques.sallesDeBain
        : data.sallesDeBain,
    parking: data.parking !== undefined ? data.parking : caracteristiques.parking,
    furnished: data.furnished !== undefined ? data.furnished : caracteristiques.meuble,
    services:
      Array.isArray(data.services) && data.services.length > 0
        ? data.services
        : [serviceType],
    description: description ? sanitizeStr(String(description)) : null,
  };
}

function validateRequestInput(rawInput) {
  const data = normalizeConciergeData(rawInput);
  const errors = [];
  const fieldErrors = {};

  if (!data.full_name || data.full_name.length < 2) {
    const msg = 'Le nom complet est obligatoire (au moins 2 caractères).';
    errors.push(msg);
    fieldErrors.nomComplet = msg;
  }

  const phoneDigits = String(data.phone || '').replace(/\D/g, '');
  if (!data.phone || phoneDigits.length < 7 || phoneDigits.length > 16) {
    const msg = 'Un numéro de téléphone valide est obligatoire.';
    errors.push(msg);
    fieldErrors.telephone = msg;
  }

  if (data.email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(data.email)) {
      const msg = 'Format d’adresse e-mail invalide.';
      errors.push(msg);
      fieldErrors.email = msg;
    }
  }

  if (!data.commune) {
    const msg = 'La commune est obligatoire.';
    errors.push(msg);
    fieldErrors.commune = msg;
  }

  const cleanBudgetMax =
    data.budget_max !== undefined && data.budget_max !== null && String(data.budget_max).trim() !== ''
      ? Number(String(data.budget_max).replace(/[\s,]/g, ''))
      : NaN;

  if (Number.isNaN(cleanBudgetMax) || cleanBudgetMax <= 0) {
    const msg = 'Le budget doit être supérieur à zéro.';
    errors.push(msg);
    fieldErrors.budgetMax = msg;
  }

  if (!data.description || data.description.length < 5) {
    const msg = 'Veuillez décrire brièvement votre demande (au moins 5 caractères).';
    errors.push(msg);
    fieldErrors.message = msg;
  }

  return { errors, fieldErrors, normalized: { ...data, budget_max: cleanBudgetMax } };
}

/**
 * Migration et création automatique des tables Conciergerie P2 (sans clause AFTER risquée)
 */
async function ensureConciergeTable(customPool = null) {
  const db = customPool || pool;
  if (!customPool && schemaReadyPromise) {
    return schemaReadyPromise;
  }

  const runUpgrade = async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS concierge_requests (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        reference VARCHAR(64) DEFAULT NULL,
        user_id VARCHAR(64) DEFAULT NULL,
        service_type VARCHAR(120) DEFAULT NULL,
        project_type VARCHAR(100) NOT NULL DEFAULT 'Acheter',
        property_type VARCHAR(100) NOT NULL DEFAULT 'Autre',
        commune VARCHAR(100) NOT NULL,
        quartier VARCHAR(150) DEFAULT NULL,
        budget_min DECIMAL(15, 2) DEFAULT NULL,
        budget_max DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
        currency VARCHAR(10) NOT NULL DEFAULT 'USD',
        bedrooms INT DEFAULT NULL,
        bathrooms INT DEFAULT NULL,
        parking BOOLEAN NOT NULL DEFAULT FALSE,
        furnished BOOLEAN NOT NULL DEFAULT FALSE,
        services TEXT DEFAULT NULL,
        description TEXT DEFAULT NULL,
        notes_admin TEXT DEFAULT NULL,
        full_name VARCHAR(255) NOT NULL,
        phone VARCHAR(50) NOT NULL,
        whatsapp VARCHAR(50) DEFAULT NULL,
        email VARCHAR(255) DEFAULT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'nouvelle',
        assigned_agent_id VARCHAR(64) DEFAULT NULL,
        assigned_agent_name VARCHAR(255) DEFAULT NULL,
        assigned_by VARCHAR(64) DEFAULT NULL,
        assigned_at TIMESTAMP NULL DEFAULT NULL,
        matched_property_ids TEXT DEFAULT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_concierge_reference (reference),
        INDEX idx_concierge_status (status),
        INDEX idx_concierge_commune (commune)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS concierge_proposals (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        request_id VARCHAR(64) NOT NULL,
        property_id VARCHAR(64) NOT NULL,
        match_score INT NOT NULL DEFAULT 0,
        match_reasons LONGTEXT DEFAULT NULL,
        proposed_by VARCHAR(64) DEFAULT NULL,
        proposed_by_name VARCHAR(255) DEFAULT NULL,
        team_note TEXT DEFAULT NULL,
        client_status VARCHAR(30) NOT NULL DEFAULT 'pending',
        client_comment TEXT DEFAULT NULL,
        responded_at TIMESTAMP NULL DEFAULT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY unique_req_prop (request_id, property_id),
        INDEX idx_proposals_request (request_id),
        INDEX idx_proposals_property (property_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS concierge_messages (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        request_id VARCHAR(64) NOT NULL,
        sender_role VARCHAR(30) NOT NULL DEFAULT 'client',
        sender_id VARCHAR(64) DEFAULT NULL,
        sender_name VARCHAR(255) NOT NULL,
        message TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_concierge_msg_request (request_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS concierge_history (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        request_id VARCHAR(64) NOT NULL,
        event_type VARCHAR(60) NOT NULL,
        label VARCHAR(255) NOT NULL,
        details TEXT DEFAULT NULL,
        actor_role VARCHAR(30) DEFAULT 'system',
        actor_name VARCHAR(255) DEFAULT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_concierge_hist_request (request_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    try {
      const [cols] = await db.query(
        `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'concierge_requests'`
      );
      if (Array.isArray(cols) && cols.length > 0) {
        const colMap = new Map(cols.map((c) => [String(c.COLUMN_NAME || c.column_name).toLowerCase(), c]));
        const addIfMissing = async (name, definition) => {
          if (colMap.has(name)) return true;
          try {
            await db.query(`ALTER TABLE concierge_requests ADD COLUMN \`${name}\` ${definition}`);
            colMap.set(name, { COLUMN_NAME: name });
            return true;
          } catch (e) {
            if (e && (e.code === 'ER_DUP_FIELDNAME' || e.errno === 1060)) return true;
            return false;
          }
        };

        await addIfMissing('reference', 'VARCHAR(64) DEFAULT NULL');
        schemaMeta.hasServiceTypeCol = await addIfMissing('service_type', 'VARCHAR(120) DEFAULT NULL');
        await addIfMissing('notes_admin', 'TEXT DEFAULT NULL');
        await addIfMissing('assigned_agent_name', 'VARCHAR(255) DEFAULT NULL');
        const hasBy = await addIfMissing('assigned_by', 'VARCHAR(64) DEFAULT NULL');
        const hasAt = await addIfMissing('assigned_at', 'TIMESTAMP NULL DEFAULT NULL');
        schemaMeta.hasAssignedMetaCols = hasBy && hasAt;
        await addIfMissing('matched_property_ids', 'TEXT DEFAULT NULL');

        const emailMeta = colMap.get('email');
        if (emailMeta && String(emailMeta.IS_NULLABLE || emailMeta.is_nullable).toUpperCase() === 'NO') {
          try {
            await db.query('ALTER TABLE concierge_requests MODIFY COLUMN email VARCHAR(255) DEFAULT NULL');
          } catch {}
        }

        const statusMeta = colMap.get('status');
        const statusType = String(statusMeta?.COLUMN_TYPE || statusMeta?.column_type || '').toLowerCase();
        if (statusType.startsWith('enum(')) {
          try {
            await db.query("ALTER TABLE concierge_requests MODIFY COLUMN status VARCHAR(50) NOT NULL DEFAULT 'nouvelle'");
            schemaMeta.useLegacyEnumStatus = false;
          } catch {
            schemaMeta.useLegacyEnumStatus = true;
          }
        } else {
          schemaMeta.useLegacyEnumStatus = false;
        }
      }
    } catch (alterErr) {
      console.warn('[Concierge Schema Upgrade Warning]', alterErr.message);
    }
  };

  if (customPool) {
    return runUpgrade();
  }

  schemaReadyPromise = runUpgrade().catch((err) => {
    schemaReadyPromise = null;
    throw err;
  });

  return schemaReadyPromise;
}

async function appendHistory(requestId, { eventType, label, details = null, actorRole = 'system', actorName = null }) {
  try {
    const id = `ch_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    await pool.query(
      `INSERT INTO concierge_history (id, request_id, event_type, label, details, actor_role, actor_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
      [id, requestId, eventType, label, details, actorRole, actorName]
    );
    return { id, request_id: requestId, event_type: eventType, label, details, actor_role: actorRole, actor_name: actorName, created_at: new Date().toISOString() };
  } catch (err) {
    console.warn('[Concierge History Warning]', err.message);
    return null;
  }
}

async function pushInAppNotification({ userIds, title, message, link = '/conciergerie', metadata = {} }) {
  try {
    const cleanIds = [...new Set((userIds || []).filter(Boolean).map(String))];
    if (cleanIds.length === 0) return;

    for (const uid of cleanIds) {
      const id = `notif_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      await pool.query(
        `INSERT INTO in_app_notifications (id, user_id, type, title, message, link, metadata, is_read, created_at)
         VALUES (?, ?, 'system', ?, ?, ?, ?, 0, NOW())`,
        [id, uid, title, message, link, JSON.stringify({ kind: 'concierge', ...metadata })]
      );
    }
  } catch (err) {
    console.warn('[Concierge In-App Notif Warning]', err.message);
  }
}

async function getAdminUserIds() {
  try {
    const [rows] = await pool.query("SELECT id FROM users WHERE role = 'admin'");
    return (rows || []).map((r) => String(r.id));
  } catch {
    return [];
  }
}

async function loadDossierDetails(requestId) {
  let proposals = [];
  let messages = [];
  let history = [];

  try {
    const [propRows] = await pool.query(
      `SELECT p.*,
              pr.title AS prop_title, pr.price AS prop_price, pr.currency AS prop_currency,
              pr.commune AS prop_commune, pr.quartier AS prop_quartier, pr.type AS prop_type,
              pr.status AS prop_status, pr.bedrooms AS prop_bedrooms, pr.bathrooms AS prop_bathrooms,
              pr.area AS prop_area, pr.images AS prop_images, pr.address AS prop_address
       FROM concierge_proposals p
       LEFT JOIN properties pr ON p.property_id = pr.id
       WHERE p.request_id = ?
       ORDER BY p.match_score DESC, p.created_at DESC`,
      [requestId]
    );
    proposals = (propRows || []).map((row) => ({
      id: row.id,
      request_id: row.request_id,
      property_id: row.property_id,
      match_score: Number(row.match_score || 0),
      match_reasons: parseJsonStringArray(row.match_reasons),
      proposed_by: row.proposed_by || null,
      proposed_by_name: row.proposed_by_name || null,
      team_note: row.team_note || null,
      client_status: row.client_status || 'pending',
      client_comment: row.client_comment || null,
      responded_at: row.responded_at || null,
      created_at: row.created_at,
      updated_at: row.updated_at,
      property: row.prop_title
        ? {
            id: row.property_id,
            title: row.prop_title,
            price: Number(row.prop_price || 0),
            currency: row.prop_currency || 'USD',
            commune: row.prop_commune || '',
            quartier: row.prop_quartier || '',
            type: row.prop_type || '',
            status: row.prop_status || '',
            bedrooms: row.prop_bedrooms !== null ? Number(row.prop_bedrooms) : undefined,
            bathrooms: row.prop_bathrooms !== null ? Number(row.prop_bathrooms) : undefined,
            area: row.prop_area !== null ? Number(row.prop_area) : undefined,
            address: row.prop_address || '',
            images: parsePropertyImages(row.prop_images),
          }
        : null,
    }));
  } catch {}

  try {
    const [msgRows] = await pool.query(
      'SELECT * FROM concierge_messages WHERE request_id = ? ORDER BY created_at ASC',
      [requestId]
    );
    messages = msgRows || [];
  } catch {}

  try {
    const [histRows] = await pool.query(
      'SELECT * FROM concierge_history WHERE request_id = ? ORDER BY created_at ASC',
      [requestId]
    );
    history = histRows || [];
  } catch {}

  return { proposals, messages, history };
}

async function verifyTrackingAccess(reference, phone) {
  const cleanRef = String(reference || '').trim().toUpperCase();
  const cleanPhone = String(phone || '').trim();
  if (!cleanRef || !cleanPhone) {
    return { errorStatus: 400, error: 'Veuillez renseigner votre numéro de suivi et votre téléphone.' };
  }

  const [rows] = await pool.query(
    `SELECT c.*, COALESCE(c.assigned_agent_name, u.name) AS assigned_agent_name
     FROM concierge_requests c
     LEFT JOIN users u ON c.assigned_agent_id = u.id
     WHERE UPPER(TRIM(c.reference)) = ?
     LIMIT 1`,
    [cleanRef]
  );

  if (!rows || rows.length === 0) {
    return { errorStatus: 404, error: 'Aucune demande trouvée avec ce numéro de suivi.' };
  }

  const record = rows[0];
  if (!phonesMatch(record.phone, cleanPhone) && !phonesMatch(record.whatsapp, cleanPhone)) {
    return { errorStatus: 403, error: 'Le numéro de téléphone ne correspond pas à ce dossier.' };
  }

  return { record };
}

// ==========================================
// 1. SUIVI PUBLIC CLIENT (Numéro de suivi + Téléphone)
// ==========================================

async function handleTrackLookup(req, res) {
  try {
    await ensureConciergeTable();
    const reference = req.query.reference || req.body?.reference || req.query.ref || '';
    const phone = req.query.phone || req.body?.phone || '';

    const verification = await verifyTrackingAccess(reference, phone);
    if (verification.error) {
      return res.status(verification.errorStatus).json({ success: false, error: verification.error });
    }

    const dossier = verification.record;
    const { proposals, messages, history } = await loadDossierDetails(dossier.id);
    const publicReq = sanitizeForPublic(dossier);

    return res.json({
      success: true,
      data: {
        ...publicReq,
        proposals,
        messages,
        history,
      },
    });
  } catch (error) {
    console.error('[MySQL concierge track error]', error);
    return res.status(500).json({
      success: false,
      error: 'Impossible de consulter votre dossier pour le moment. Veuillez réessayer.',
    });
  }
}

router.get('/track', handleTrackLookup);
router.post('/track', handleTrackLookup);

router.post('/track/messages', async (req, res) => {
  try {
    await ensureConciergeTable();
    const { reference, phone, message } = req.body || {};
    const verification = await verifyTrackingAccess(reference, phone);
    if (verification.error) {
      return res.status(verification.errorStatus).json({ success: false, error: verification.error });
    }

    const cleanMessage = sanitizeStr(message || '');
    if (!cleanMessage || cleanMessage.length < 2) {
      return res.status(400).json({ success: false, error: 'Veuillez écrire un message avant d’envoyer.' });
    }

    const dossier = verification.record;
    const msgId = `cm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    await pool.query(
      `INSERT INTO concierge_messages (id, request_id, sender_role, sender_id, sender_name, message, created_at)
       VALUES (?, ?, 'client', ?, ?, ?, NOW())`,
      [msgId, dossier.id, dossier.user_id || null, dossier.full_name || 'Client', cleanMessage.slice(0, 2000)]
    );

    await appendHistory(dossier.id, {
      eventType: 'message',
      label: 'Nouveau message du client',
      details: cleanMessage.slice(0, 140),
      actorRole: 'client',
      actorName: dossier.full_name || 'Client',
    });

    const adminIds = await getAdminUserIds();
    await pushInAppNotification({
      userIds: [dossier.assigned_agent_id, ...adminIds],
      title: `Message client (${dossier.reference})`,
      message: `${dossier.full_name} : "${cleanMessage.slice(0, 90)}"`,
      link: '/admin/conciergerie',
      metadata: { requestId: dossier.id, reference: dossier.reference },
    });

    const details = await loadDossierDetails(dossier.id);
    return res.status(201).json({
      success: true,
      message: 'Message envoyé à votre conseiller.',
      data: details,
    });
  } catch (error) {
    console.error('[MySQL concierge track message error]', error);
    return res.status(500).json({ success: false, error: 'Impossible d’envoyer le message pour le moment.' });
  }
});

router.post('/track/proposals/:propertyId/respond', async (req, res) => {
  try {
    await ensureConciergeTable();
    const { propertyId } = req.params;
    const { reference, phone, decision, comment } = req.body || {};
    const verification = await verifyTrackingAccess(reference, phone);
    if (verification.error) {
      return res.status(verification.errorStatus).json({ success: false, error: verification.error });
    }

    const cleanDecision = String(decision || '').trim().toLowerCase();
    if (!['accepted', 'rejected'].includes(cleanDecision)) {
      return res.status(400).json({ success: false, error: 'Décision invalide (acceptée ou refusée attendue).' });
    }

    const dossier = verification.record;
    const [existing] = await pool.query(
      'SELECT id FROM concierge_proposals WHERE request_id = ? AND property_id = ? LIMIT 1',
      [dossier.id, propertyId]
    );
    if (!existing || existing.length === 0) {
      return res.status(404).json({ success: false, error: 'Proposition introuvable pour ce dossier.' });
    }

    const cleanComment = comment ? sanitizeStr(String(comment)).slice(0, 500) : null;
    await pool.query(
      `UPDATE concierge_proposals
       SET client_status = ?, client_comment = ?, responded_at = NOW(), updated_at = NOW()
       WHERE request_id = ? AND property_id = ?`,
      [cleanDecision, cleanComment, dossier.id, propertyId]
    );

    const [propRows] = await pool.query('SELECT title FROM properties WHERE id = ? LIMIT 1', [propertyId]);
    const propTitle = propRows[0]?.title || propertyId;

    const actionLabel =
      cleanDecision === 'accepted'
        ? `Bien accepté par le client : ${propTitle}`
        : `Bien refusé par le client : ${propTitle}`;

    await appendHistory(dossier.id, {
      eventType: cleanDecision === 'accepted' ? 'proposal_accepted' : 'proposal_rejected',
      label: actionLabel,
      details: cleanComment,
      actorRole: 'client',
      actorName: dossier.full_name || 'Client',
    });

    const adminIds = await getAdminUserIds();
    await pushInAppNotification({
      userIds: [dossier.assigned_agent_id, ...adminIds],
      title: `${cleanDecision === 'accepted' ? 'Bien accepté' : 'Bien refusé'} • ${dossier.reference}`,
      message: `${dossier.full_name} a ${cleanDecision === 'accepted' ? 'accepté' : 'refusé'} "${propTitle}".`,
      link: '/admin/conciergerie',
      metadata: { requestId: dossier.id, reference: dossier.reference, propertyId, decision: cleanDecision },
    });

    const details = await loadDossierDetails(dossier.id);
    return res.json({
      success: true,
      message: cleanDecision === 'accepted' ? 'Bien accepté avec succès.' : 'Bien refusé.',
      data: details,
    });
  } catch (error) {
    console.error('[MySQL concierge respond proposal error]', error);
    return res.status(500).json({ success: false, error: 'Impossible d’enregistrer votre réponse. Veuillez réessayer.' });
  }
});

// ==========================================
// 2. MES DEMANDES (CLIENT CONNECTÉ) & MEMBRES D'ÉQUIPE
// ==========================================

router.get('/my', authenticateToken, async (req, res) => {
  try {
    await ensureConciergeTable();
    const [rows] = await pool.query(
      `SELECT c.*, COALESCE(c.assigned_agent_name, u.name) AS assigned_agent_name
       FROM concierge_requests c
       LEFT JOIN users u ON c.assigned_agent_id = u.id
       WHERE c.user_id = ?
       ORDER BY c.created_at DESC
       LIMIT 30`,
      [req.user.id]
    );
    return res.json({
      success: true,
      data: (rows || []).map((r) => sanitizeForPublic(r)),
    });
  } catch (error) {
    console.error('[MySQL concierge my error]', error);
    return res.status(500).json({ success: false, error: 'Impossible de charger vos demandes.' });
  }
});

router.get('/team-members', authenticateToken, requireRoles('admin', 'agent'), async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, name, role, email, phone
       FROM users
       WHERE role IN ('admin', 'agent')
       ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, name ASC`
    );
    return res.json({
      success: true,
      data: (rows || []).map((u) => ({
        id: String(u.id),
        name: u.name || u.email || 'Membre Kinimmo',
        role: u.role,
        email: u.email || '',
        phone: u.phone || '',
      })),
    });
  } catch (error) {
    console.error('[MySQL concierge team-members error]', error);
    return res.status(500).json({ success: false, error: 'Impossible de charger l’équipe.' });
  }
});

// ==========================================
// 3. VISITES IMMOBILIÈRES (/visits - AVANT /:id)
// ==========================================
router.get('/visits', authenticateToken, requireRoles('admin', 'agent', 'agency'), visitHandlers.listVisits);
router.post('/visits', authenticateToken, requireRoles('admin', 'agent', 'agency'), visitHandlers.createVisit);
router.patch('/visits/:id', authenticateToken, requireRoles('admin', 'agent', 'agency'), visitHandlers.updateVisit);
router.put('/visits/:id', authenticateToken, requireRoles('admin', 'agent', 'agency'), visitHandlers.updateVisit);
router.delete('/visits/:id', authenticateToken, requireRoles('admin', 'agent', 'agency'), visitHandlers.deleteVisit);

// ==========================================
// 4. CONSOLE ÉQUIPE / ADMIN (Liste filtrée, Matching, Propositions, Messages)
// ==========================================

router.get(['/', '/requests'], authenticateToken, requireRoles('admin', 'agent'), async (req, res) => {
  try {
    await ensureConciergeTable();
    const user = req.user;
    const { status, service_type, commune, assigned_agent_id, q, limit = 100, offset = 0 } = req.query;

    let query = `
      SELECT c.*, COALESCE(c.assigned_agent_name, u.name) AS assigned_agent_name
      FROM concierge_requests c
      LEFT JOIN users u ON c.assigned_agent_id = u.id
      WHERE 1=1
    `;
    const params = [];

    if (user.role === 'agent') {
      query += ' AND c.assigned_agent_id = ?';
      params.push(user.id);
    } else if (assigned_agent_id && user.role === 'admin') {
      if (assigned_agent_id === 'unassigned') {
        query += ' AND (c.assigned_agent_id IS NULL OR c.assigned_agent_id = \'\')';
      } else {
        query += ' AND c.assigned_agent_id = ?';
        params.push(assigned_agent_id);
      }
    }

    if (commune && commune !== 'all') {
      query += ' AND c.commune = ?';
      params.push(String(commune).trim());
    }

    if (q && String(q).trim()) {
      const like = `%${String(q).trim()}%`;
      query += ' AND (c.reference LIKE ? OR c.full_name LIKE ? OR c.phone LIKE ? OR c.commune LIKE ?)';
      params.push(like, like, like, like);
    }

    const sanitizedLimit = Math.min(Math.max(parseInt(String(limit), 10) || 100, 1), 200);
    const sanitizedOffset = Math.max(parseInt(String(offset), 10) || 0, 0);

    query += ' ORDER BY c.created_at DESC LIMIT ? OFFSET ?';
    params.push(sanitizedLimit, sanitizedOffset);

    const [rows] = await pool.query(query, params);
    let serialized = (rows || []).map((r) => serializeConciergeRow(r, { includeAdminNotes: true }));

    // Attacher résumé des propositions par demande
    if (serialized.length > 0) {
      try {
        const ids = serialized.map((r) => r.id);
        const placeholders = ids.map(() => '?').join(',');
        const [propAgg] = await pool.query(
          `SELECT request_id, client_status, COUNT(*) AS cnt
           FROM concierge_proposals
           WHERE request_id IN (${placeholders})
           GROUP BY request_id, client_status`,
          ids
        );
        const summaryMap = new Map();
        for (const row of propAgg || []) {
          const cur = summaryMap.get(row.request_id) || { total: 0, pending: 0, accepted: 0, rejected: 0 };
          const cnt = Number(row.cnt || 0);
          cur.total += cnt;
          if (row.client_status === 'accepted') cur.accepted += cnt;
          else if (row.client_status === 'rejected') cur.rejected += cnt;
          else cur.pending += cnt;
          summaryMap.set(row.request_id, cur);
        }
        serialized = serialized.map((item) => ({
          ...item,
          proposals_summary: summaryMap.get(item.id) || { total: 0, pending: 0, accepted: 0, rejected: 0 },
        }));
      } catch {}
    }

    // Filtrage canonique fiable côté JS (compatible anciens statuts ENUM et P2)
    if (status && status !== 'all') {
      const targetCanonical = normalizeConciergeStatusP2(status);
      serialized = serialized.filter((item) => normalizeConciergeStatusP2(item.status) === targetCanonical);
    }

    if (service_type && service_type !== 'all') {
      const targetService = normalizeServiceLabel(service_type);
      serialized = serialized.filter((item) => normalizeServiceLabel(item.service_type) === targetService);
    }

    res.json({
      success: true,
      count: serialized.length,
      data: serialized,
    });
  } catch (error) {
    console.error('[MySQL concierge_requests GET error]', error);
    res.status(500).json({ success: false, error: 'Erreur interne lors de la récupération des demandes.' });
  }
});

router.get('/:id/matches', authenticateToken, requireRoles('admin', 'agent'), async (req, res) => {
  try {
    await ensureConciergeTable();
    const { id } = req.params;
    const [rows] = await pool.query('SELECT * FROM concierge_requests WHERE id = ? LIMIT 1', [id]);
    if (!rows || rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Demande introuvable.' });
    }
    const reqRow = serializeConciergeRow(rows[0], { includeAdminNotes: true });
    if (req.user.role === 'agent' && reqRow.assigned_agent_id !== req.user.id) {
      return res.status(403).json({ success: false, error: 'Accès interdit à ce dossier.' });
    }

    let exchangeRate = 2800;
    try {
      const [rateRows] = await pool.query(
        "SELECT setting_value FROM site_settings WHERE setting_key = 'exchange_rate_usd_cdf' LIMIT 1"
      );
      if (rateRows && rateRows[0]?.setting_value) {
        const parsedRate = Number(rateRows[0].setting_value);
        if (parsedRate > 0) exchangeRate = parsedRate;
      }
    } catch {}

    const [propRows] = await pool.query(
      `SELECT id, title, description, price, currency, type, status, commune, quartier, address,
              bedrooms, bathrooms, area, amenities, images, featured, published, views_count, created_at
       FROM properties
       WHERE (published IS NULL OR published = 1)
         AND (status IS NULL OR status != 'sold')
       ORDER BY created_at DESC
       LIMIT 300`
    );

    const [existingProposals] = await pool.query(
      'SELECT property_id, client_status FROM concierge_proposals WHERE request_id = ?',
      [id]
    );
    const existingMap = new Map((existingProposals || []).map((p) => [String(p.property_id), p.client_status]));

    const matches = findMatchingPropertiesForRequest(reqRow, propRows || [], {
      minScore: 15,
      limit: 20,
      exchangeRate,
    }).map((m) => ({
      ...m,
      alreadyProposed: existingMap.has(String(m.property.id)),
      proposalStatus: existingMap.get(String(m.property.id)) || null,
    }));

    return res.json({
      success: true,
      count: matches.length,
      data: matches,
    });
  } catch (error) {
    console.error('[MySQL concierge matches error]', error);
    return res.status(500).json({ success: false, error: 'Impossible de calculer les correspondances.' });
  }
});

router.post('/:id/proposals', authenticateToken, requireRoles('admin', 'agent'), async (req, res) => {
  try {
    await ensureConciergeTable();
    const { id } = req.params;
    const { propertyIds, proposals: rawProposals, teamNote } = req.body || {};

    const [rows] = await pool.query('SELECT * FROM concierge_requests WHERE id = ? LIMIT 1', [id]);
    if (!rows || rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Demande introuvable.' });
    }
    const dossier = rows[0];
    if (req.user.role === 'agent' && dossier.assigned_agent_id !== req.user.id) {
      return res.status(403).json({ success: false, error: 'Accès interdit à ce dossier.' });
    }

    const items = Array.isArray(rawProposals) && rawProposals.length > 0
      ? rawProposals.map((p) => ({
          propertyId: String(p.propertyId || p.property_id || '').trim(),
          score: Number(p.score ?? p.match_score ?? 0) || 0,
          reasons: Array.isArray(p.reasons) ? p.reasons : Array.isArray(p.match_reasons) ? p.match_reasons : [],
        }))
      : Array.isArray(propertyIds)
      ? propertyIds.map((pid) => ({ propertyId: String(pid).trim(), score: 0, reasons: [] }))
      : [];

    const validItems = items.filter((i) => i.propertyId);
    if (validItems.length === 0) {
      return res.status(400).json({ success: false, error: 'Sélectionnez au moins un bien à proposer au client.' });
    }

    const cleanNote = teamNote ? sanitizeStr(String(teamNote)).slice(0, 1000) : null;
    const actorName = req.user.name || req.user.email || 'Équipe Kinimmo';

    // Calculer les scores manquants côté serveur si non fournis
    const placeholders = validItems.map(() => '?').join(',');
    const [dbProps] = await pool.query(
      `SELECT id, title, price, currency, type, status, commune, quartier, address, bedrooms, bathrooms, area, amenities, images, featured, published, views_count
       FROM properties WHERE id IN (${placeholders})`,
      validItems.map((i) => i.propertyId)
    );
    const propById = new Map((dbProps || []).map((p) => [String(p.id), p]));
    const serializedReq = serializeConciergeRow(dossier);

    const addedIds = [];
    for (const item of validItems) {
      const prop = propById.get(item.propertyId);
      if (!prop) continue;

      let score = item.score;
      let reasons = item.reasons;
      if (!score || reasons.length === 0) {
        const computed = findMatchingPropertiesForRequest(serializedReq, [prop], { minScore: 0, limit: 1 })[0];
        if (computed) {
          score = computed.score;
          reasons = computed.breakdown.reasons;
        }
      }

      const propProposalId = `cp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      await pool.query(
        `INSERT INTO concierge_proposals
         (id, request_id, property_id, match_score, match_reasons, proposed_by, proposed_by_name, team_note, client_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', NOW())
         ON DUPLICATE KEY UPDATE
           match_score = VALUES(match_score),
           match_reasons = VALUES(match_reasons),
           proposed_by = VALUES(proposed_by),
           proposed_by_name = VALUES(proposed_by_name),
           team_note = COALESCE(VALUES(team_note), team_note),
           updated_at = NOW()`,
        [
          propProposalId,
          id,
          item.propertyId,
          Math.round(score),
          JSON.stringify(reasons),
          req.user.id,
          actorName,
          cleanNote,
        ]
      );
      addedIds.push(item.propertyId);
    }

    if (addedIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Aucun bien valide trouvé parmi la sélection.' });
    }

    // Mettre à jour matched_property_ids + statut -> proposition_envoyee (sauf si déjà terminée/annulée)
    const currentStatus = normalizeConciergeStatusP2(dossier.status);
    const nextStatus =
      currentStatus === 'terminee' || currentStatus === 'annulee'
        ? currentStatus
        : 'proposition_envoyee';

    const mergedIds = [...new Set([...parseJsonStringArray(dossier.matched_property_ids), ...addedIds])];
    await pool.query(
      'UPDATE concierge_requests SET matched_property_ids = ?, status = ?, updated_at = NOW() WHERE id = ?',
      [JSON.stringify(mergedIds), dbStatusValue(nextStatus), id]
    );

    await appendHistory(id, {
      eventType: 'proposal_sent',
      label: `${addedIds.length} bien${addedIds.length > 1 ? 's proposés' : ' proposé'} au client`,
      details: cleanNote,
      actorRole: req.user.role,
      actorName,
    });

    if (cleanNote) {
      const msgId = `cm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      await pool.query(
        `INSERT INTO concierge_messages (id, request_id, sender_role, sender_id, sender_name, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NOW())`,
        [msgId, id, req.user.role, req.user.id, actorName, cleanNote]
      );
    }

    if (dossier.user_id) {
      await pushInAppNotification({
        userIds: [dossier.user_id],
        title: `Nouvelle proposition • ${dossier.reference}`,
        message: `${addedIds.length} bien${addedIds.length > 1 ? 's' : ''} sélectionné${addedIds.length > 1 ? 's' : ''} pour votre demande. Consultez votre suivi pour accepter ou refuser.`,
        link: `/conciergerie?ref=${encodeURIComponent(dossier.reference || '')}`,
        metadata: { requestId: id, reference: dossier.reference, count: addedIds.length },
      });
    }

    const details = await loadDossierDetails(id);
    return res.status(201).json({
      success: true,
      message: `${addedIds.length} bien${addedIds.length > 1 ? 's' : ''} envoyé${addedIds.length > 1 ? 's' : ''} au client.`,
      data: {
        status: nextStatus,
        ...details,
      },
    });
  } catch (error) {
    console.error('[MySQL concierge send proposals error]', error);
    return res.status(500).json({ success: false, error: 'Impossible d’envoyer la proposition au client.' });
  }
});

router.post('/:id/messages', authenticateToken, requireRoles('admin', 'agent'), async (req, res) => {
  try {
    await ensureConciergeTable();
    const { id } = req.params;
    const { message } = req.body || {};

    const cleanMessage = sanitizeStr(message || '');
    if (!cleanMessage || cleanMessage.length < 2) {
      return res.status(400).json({ success: false, error: 'Le message est vide.' });
    }

    const [rows] = await pool.query('SELECT * FROM concierge_requests WHERE id = ? LIMIT 1', [id]);
    if (!rows || rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Demande introuvable.' });
    }
    const dossier = rows[0];
    if (req.user.role === 'agent' && dossier.assigned_agent_id !== req.user.id) {
      return res.status(403).json({ success: false, error: 'Accès interdit à ce dossier.' });
    }

    const actorName = req.user.name || req.user.email || 'Conseiller Kinimmo';
    const msgId = `cm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    await pool.query(
      `INSERT INTO concierge_messages (id, request_id, sender_role, sender_id, sender_name, message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NOW())`,
      [msgId, id, req.user.role, req.user.id, actorName, cleanMessage.slice(0, 2000)]
    );

    await appendHistory(id, {
      eventType: 'message',
      label: `Message de ${actorName}`,
      details: cleanMessage.slice(0, 140),
      actorRole: req.user.role,
      actorName,
    });

    if (dossier.user_id) {
      await pushInAppNotification({
        userIds: [dossier.user_id],
        title: `Réponse Conciergerie (${dossier.reference})`,
        message: `${actorName} : "${cleanMessage.slice(0, 90)}"`,
        link: `/conciergerie?ref=${encodeURIComponent(dossier.reference || '')}`,
        metadata: { requestId: id, reference: dossier.reference },
      });
    }

    const details = await loadDossierDetails(id);
    return res.status(201).json({
      success: true,
      message: 'Message envoyé au client.',
      data: details,
    });
  } catch (error) {
    console.error('[MySQL concierge staff message error]', error);
    return res.status(500).json({ success: false, error: 'Impossible d’envoyer le message.' });
  }
});

router.get(['/:id', '/requests/:id'], authenticateToken, requireRoles('admin', 'agent'), async (req, res) => {
  try {
    await ensureConciergeTable();
    const { id } = req.params;
    const user = req.user;

    const [rows] = await pool.query(
      `SELECT c.*, COALESCE(c.assigned_agent_name, u.name) AS assigned_agent_name
       FROM concierge_requests c
       LEFT JOIN users u ON c.assigned_agent_id = u.id
       WHERE c.id = ?`,
      [id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Demande de conciergerie introuvable.' });
    }

    const request = rows[0];

    if (user.role === 'agent' && request.assigned_agent_id !== user.id) {
      return res.status(403).json({
        success: false,
        error: 'Accès interdit : vous n’avez pas les droits d’accès pour consulter cette demande.',
      });
    }

    let visits = [];
    try {
      const [visitRows] = await pool.query(
        'SELECT * FROM property_visits WHERE request_id = ? ORDER BY visit_date ASC, visit_time ASC',
        [id]
      );
      visits = visitRows;
    } catch {}

    const { proposals, messages, history } = await loadDossierDetails(id);

    res.json({
      success: true,
      data: {
        ...serializeConciergeRow(request, { includeAdminNotes: true }),
        visits,
        proposals,
        messages,
        history,
      },
    });
  } catch (error) {
    console.error('[MySQL concierge_requests GET :id error]', error);
    res.status(500).json({ success: false, error: 'Erreur interne lors de la consultation du dossier.' });
  }
});

/**
 * POST /api/concierge-requests (Création publique ou connectée)
 */
router.post(['/', '/requests'], optionalAuth, async (req, res) => {
  try {
    await ensureConciergeTable();

    const { errors: validationErrors, fieldErrors, normalized } = validateRequestInput(req.body);
    if (validationErrors.length > 0) {
      return res.status(400).json({
        success: false,
        error: 'Erreurs de validation des données soumises.',
        errors: fieldErrors,
        details: validationErrors,
      });
    }

    const id = `cr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const reference = `KIN-CCG-${new Date().getFullYear()}-${randomSuffix}`;

    let validUserId = null;
    if (req.user && req.user.id) {
      try {
        const [u] = await pool.query('SELECT id FROM users WHERE id = ? LIMIT 1', [req.user.id]);
        if (u.length > 0) validUserId = req.user.id;
      } catch {}
    }

    const cleanServiceType = normalizeServiceLabel(normalized.service_type);
    const cleanServices = parseJsonStringArray(normalized.services);
    if (!cleanServices.includes(cleanServiceType)) cleanServices.unshift(cleanServiceType);
    const servicesJson = JSON.stringify(cleanServices);

    const cleanFullName = normalized.full_name.substring(0, 255);
    const cleanPhone = normalized.phone.substring(0, 50);
    const cleanWhatsapp = (normalized.whatsapp || cleanPhone).substring(0, 50);
    const cleanEmail = normalized.email ? normalized.email.toLowerCase().substring(0, 255) : null;
    const cleanProjectType = (normalized.project_type || 'Acheter').substring(0, 100);
    const cleanPropertyType = (normalized.property_type || 'Autre').substring(0, 100);
    const cleanCommune = normalized.commune.substring(0, 100);
    const cleanQuartier = normalized.quartier ? normalized.quartier.substring(0, 150) : null;
    const cleanDescription = normalized.description ? normalized.description.substring(0, 2000) : null;
    const cleanCurrency = ['USD', 'CDF'].includes(normalized.currency) ? normalized.currency : 'USD';
    const initialStatus = dbStatusValue('nouvelle');

    const columns = [
      'id', 'reference', 'user_id', 'project_type', 'property_type', 'commune', 'quartier',
      'budget_min', 'budget_max', 'currency', 'bedrooms', 'bathrooms',
      'parking', 'furnished', 'services', 'description', 'full_name',
      'phone', 'whatsapp', 'email', 'status', 'assigned_agent_id', 'matched_property_ids',
    ];
    const values = [
      id,
      reference,
      validUserId,
      cleanProjectType,
      cleanPropertyType,
      cleanCommune,
      cleanQuartier,
      normalized.budget_min !== null && normalized.budget_min !== undefined && normalized.budget_min !== ''
        ? Number(normalized.budget_min)
        : null,
      Number(normalized.budget_max) || 0,
      cleanCurrency,
      normalized.bedrooms !== null && normalized.bedrooms !== undefined && normalized.bedrooms !== ''
        ? Number(normalized.bedrooms)
        : null,
      normalized.bathrooms !== null && normalized.bathrooms !== undefined && normalized.bathrooms !== ''
        ? Number(normalized.bathrooms)
        : null,
      normalized.parking ? 1 : 0,
      normalized.furnished ? 1 : 0,
      servicesJson,
      cleanDescription,
      cleanFullName,
      cleanPhone,
      cleanWhatsapp,
      cleanEmail,
      initialStatus,
      null,
      JSON.stringify([]),
    ];

    if (schemaMeta.hasServiceTypeCol) {
      columns.push('service_type');
      values.push(cleanServiceType);
    }

    const placeholders = columns.map(() => '?').join(', ');
    await pool.query(
      `INSERT INTO concierge_requests (${columns.join(', ')}, created_at) VALUES (${placeholders}, NOW())`,
      values
    );

    await appendHistory(id, {
      eventType: 'created',
      label: `Demande créée (${cleanServiceType})`,
      details: `${cleanCommune} · Budget ${Number(normalized.budget_max).toLocaleString()} ${cleanCurrency}`,
      actorRole: 'client',
      actorName: cleanFullName,
    });

    const [createdRows] = await pool.query('SELECT * FROM concierge_requests WHERE id = ?', [id]);
    const createdRequest = createdRows[0] || {
      id,
      reference,
      user_id: validUserId,
      service_type: cleanServiceType,
      project_type: cleanProjectType,
      property_type: cleanPropertyType,
      commune: cleanCommune,
      quartier: cleanQuartier,
      budget_max: Number(normalized.budget_max) || 0,
      currency: cleanCurrency,
      services: cleanServices,
      description: cleanDescription,
      full_name: cleanFullName,
      phone: cleanPhone,
      whatsapp: cleanWhatsapp,
      email: cleanEmail,
      status: 'nouvelle',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    try {
      await NotificationService.triggerClientRequestConfirmation({ ...createdRequest, reference });
    } catch {}

    const adminIds = await getAdminUserIds();
    await pushInAppNotification({
      userIds: [...adminIds, validUserId],
      title: `Nouvelle demande Conciergerie • ${reference}`,
      message: `${cleanFullName} (${cleanServiceType}) à ${cleanCommune} — Budget ${Number(normalized.budget_max).toLocaleString()} ${cleanCurrency}.`,
      link: '/admin/conciergerie',
      metadata: { requestId: id, reference, serviceType: cleanServiceType },
    });

    const publicData = sanitizeForPublic({ ...createdRequest, reference });

    res.status(201).json({
      success: true,
      message: 'Votre demande a été enregistrée avec succès.',
      reference,
      data: publicData,
    });
  } catch (error) {
    console.error('[MySQL concierge_requests POST error]', error);
    res.status(500).json({
      success: false,
      error: 'Erreur lors de l’enregistrement de votre demande. Veuillez réessayer.',
    });
  }
});

/**
 * PATCH / PUT /api/concierge-requests/:id
 */
async function updateConciergeRequest(req, res) {
  try {
    await ensureConciergeTable();
    const { id } = req.params;
    const user = req.user;
    const body = req.body || {};

    const [existingRows] = await pool.query('SELECT * FROM concierge_requests WHERE id = ?', [id]);
    if (existingRows.length === 0) {
      return res.status(404).json({ success: false, error: 'Demande introuvable.' });
    }
    const previousReq = existingRows[0];

    if (user.role === 'agent') {
      if (previousReq.assigned_agent_id !== user.id) {
        return res.status(403).json({
          success: false,
          error: 'Accès interdit : vous ne pouvez mettre à jour que les demandes qui vous sont attribuées.',
        });
      }
      if (body.assigned_agent_id !== undefined) {
        return res.status(403).json({
          success: false,
          error: 'Accès interdit : seul un administrateur peut réattribuer une demande.',
        });
      }
    }

    const updates = [];
    const params = [];
    const actorName = user.name || user.email || 'Équipe Kinimmo';

    let nextCanonicalStatus = null;
    if (body.status !== undefined) {
      const rawLow = String(body.status).trim().toLowerCase();
      if (!ALLOWED_STATUSES_INPUT.includes(rawLow)) {
        return res.status(400).json({
          success: false,
          error: `Statut invalide. Statuts acceptés : ${CANONICAL_STATUSES_P2.join(', ')}`,
        });
      }
      nextCanonicalStatus = normalizeConciergeStatusP2(body.status);
      updates.push('status = ?');
      params.push(dbStatusValue(nextCanonicalStatus));
    }

    let agentToNotify = null;
    let resolvedAgentName = null;
    if (body.assigned_agent_id !== undefined && user.role === 'admin') {
      if (body.assigned_agent_id) {
        let resolvedUserId = null;
        resolvedAgentName = body.assigned_agent_name || null;

        try {
          const [userRows] = await pool.query(
            'SELECT id, name, email, phone, role FROM users WHERE id = ? LIMIT 1',
            [body.assigned_agent_id]
          );
          if (userRows.length > 0) {
            resolvedUserId = userRows[0].id;
            resolvedAgentName = resolvedAgentName || userRows[0].name;
            agentToNotify = userRows[0];
          }
        } catch {}

        if (!resolvedUserId) {
          try {
            const [agentRows] = await pool.query(
              'SELECT id, user_id, name, email, phone FROM agents WHERE id = ? OR user_id = ? LIMIT 1',
              [body.assigned_agent_id, body.assigned_agent_id]
            );
            if (agentRows.length > 0) {
              const ag = agentRows[0];
              resolvedAgentName = resolvedAgentName || ag.name;
              if (ag.user_id) {
                const [linkedUser] = await pool.query(
                  'SELECT id, name, email, phone FROM users WHERE id = ? LIMIT 1',
                  [ag.user_id]
                );
                if (linkedUser.length > 0) {
                  resolvedUserId = linkedUser[0].id;
                  agentToNotify = linkedUser[0];
                }
              }
            }
          } catch {}
        }

        if (!resolvedUserId && !resolvedAgentName) {
          return res.status(400).json({ success: false, error: 'Membre d’équipe introuvable.' });
        }

        updates.push('assigned_agent_id = ?');
        params.push(resolvedUserId);
        updates.push('assigned_agent_name = ?');
        params.push(resolvedAgentName || null);
        if (schemaMeta.hasAssignedMetaCols) {
          updates.push('assigned_by = ?');
          params.push(user.id);
          updates.push('assigned_at = NOW()');
        }
        // Passage automatique de nouvelle -> en_cours lors de l'attribution
        if (body.status === undefined && normalizeConciergeStatusP2(previousReq.status) === 'nouvelle') {
          nextCanonicalStatus = 'en_cours';
          updates.push('status = ?');
          params.push(dbStatusValue('en_cours'));
        }
      } else {
        updates.push('assigned_agent_id = ?');
        params.push(null);
        updates.push('assigned_agent_name = ?');
        params.push(null);
      }
    }

    if (body.notesAdmin !== undefined) {
      updates.push('notes_admin = ?');
      params.push(body.notesAdmin === null ? null : String(body.notesAdmin).trim());
    }
    if (body.service_type !== undefined && schemaMeta.hasServiceTypeCol) {
      updates.push('service_type = ?');
      params.push(normalizeServiceLabel(body.service_type));
    }
    if (body.description !== undefined || body.notes !== undefined) {
      const desc = body.description !== undefined ? body.description : body.notes;
      updates.push('description = ?');
      params.push(desc ? sanitizeStr(String(desc)) : null);
    }
    if (body.project_type !== undefined) {
      updates.push('project_type = ?');
      params.push(sanitizeStr(String(body.project_type)));
    }
    if (body.property_type !== undefined) {
      updates.push('property_type = ?');
      params.push(sanitizeStr(String(body.property_type)));
    }
    if (body.commune !== undefined) {
      updates.push('commune = ?');
      params.push(sanitizeStr(String(body.commune)));
    }
    if (body.quartier !== undefined) {
      updates.push('quartier = ?');
      params.push(body.quartier ? sanitizeStr(String(body.quartier)) : null);
    }
    if (body.budget_min !== undefined) {
      updates.push('budget_min = ?');
      params.push(body.budget_min !== null && body.budget_min !== '' ? Number(body.budget_min) : null);
    }
    if (body.budget_max !== undefined) {
      updates.push('budget_max = ?');
      params.push(Number(body.budget_max) || 0);
    }
    if (body.currency !== undefined) {
      const upperCurr = String(body.currency || 'USD').toUpperCase();
      updates.push('currency = ?');
      params.push(['USD', 'CDF'].includes(upperCurr) ? upperCurr : 'USD');
    }
    if (body.bedrooms !== undefined) {
      updates.push('bedrooms = ?');
      params.push(body.bedrooms !== null && body.bedrooms !== '' ? Number(body.bedrooms) : null);
    }
    if (body.bathrooms !== undefined) {
      updates.push('bathrooms = ?');
      params.push(body.bathrooms !== null && body.bathrooms !== '' ? Number(body.bathrooms) : null);
    }
    if (body.full_name !== undefined && body.full_name) {
      updates.push('full_name = ?');
      params.push(sanitizeStr(String(body.full_name)));
    }
    if (body.phone !== undefined && body.phone) {
      updates.push('phone = ?');
      params.push(sanitizeStr(String(body.phone)));
    }
    if (body.email !== undefined) {
      updates.push('email = ?');
      params.push(body.email ? sanitizeStr(String(body.email)).toLowerCase() : null);
    }

    if (updates.length === 0) {
      return res.status(400).json({ success: false, error: 'Aucun champ valide à mettre à jour.' });
    }

    params.push(id);
    await pool.query(`UPDATE concierge_requests SET ${updates.join(', ')} WHERE id = ?`, params);

    const [updatedRows] = await pool.query(
      `SELECT c.*, COALESCE(c.assigned_agent_name, u.name) AS assigned_agent_name
       FROM concierge_requests c
       LEFT JOIN users u ON c.assigned_agent_id = u.id
       WHERE c.id = ?`,
      [id]
    );
    const updatedRequest = serializeConciergeRow(updatedRows[0], { includeAdminNotes: true });

    const prevStatusCanonical = normalizeConciergeStatusP2(previousReq.status);
    if (nextCanonicalStatus && nextCanonicalStatus !== prevStatusCanonical) {
      await appendHistory(id, {
        eventType: 'status_changed',
        label: `Statut mis à jour : ${STATUS_LABELS_FR[nextCanonicalStatus] || nextCanonicalStatus}`,
        actorRole: user.role,
        actorName,
      });
      if (previousReq.user_id) {
        await pushInAppNotification({
          userIds: [previousReq.user_id],
          title: `Mise à jour dossier ${updatedRequest.reference}`,
          message: `Votre demande est maintenant au statut « ${STATUS_LABELS_FR[nextCanonicalStatus] || nextCanonicalStatus} ».`,
          link: `/conciergerie?ref=${encodeURIComponent(updatedRequest.reference || '')}`,
          metadata: { requestId: id, status: nextCanonicalStatus },
        });
      }
    }

    if (body.assigned_agent_id !== undefined && previousReq.assigned_agent_id !== updatedRequest.assigned_agent_id) {
      await appendHistory(id, {
        eventType: 'assigned',
        label: updatedRequest.assigned_agent_name
          ? `Dossier attribué à ${updatedRequest.assigned_agent_name}`
          : 'Attribution retirée',
        actorRole: user.role,
        actorName,
      });
    }

    if (agentToNotify && previousReq.assigned_agent_id !== updatedRequest.assigned_agent_id) {
      try {
        await NotificationService.triggerAgentNotification(updatedRequest, agentToNotify);
      } catch {}
      await pushInAppNotification({
        userIds: [agentToNotify.id],
        title: `Dossier Conciergerie attribué • ${updatedRequest.reference}`,
        message: `${updatedRequest.full_name} (${updatedRequest.service_type}) à ${updatedRequest.commune}.`,
        link: '/admin/conciergerie',
        metadata: { requestId: id, reference: updatedRequest.reference },
      });
    }

    res.json({
      success: true,
      message: 'Demande mise à jour avec succès.',
      data: updatedRequest,
    });
  } catch (error) {
    console.error('[MySQL concierge_requests PATCH/PUT error]', error);
    res.status(500).json({ success: false, error: 'Erreur interne lors de la mise à jour de la demande.' });
  }
}

router.patch(['/:id', '/requests/:id'], authenticateToken, requireRoles('admin', 'agent'), updateConciergeRequest);
router.put(['/:id', '/requests/:id'], authenticateToken, requireRoles('admin', 'agent'), updateConciergeRequest);

router.delete(['/:id', '/requests/:id'], authenticateToken, requireAdmin, async (req, res) => {
  try {
    await ensureConciergeTable();
    const { id } = req.params;
    await pool.query('DELETE FROM concierge_requests WHERE id = ?', [id]);
    res.json({ success: true, message: 'Demande supprimée définitivement.' });
  } catch (error) {
    console.error('[MySQL concierge_requests DELETE error]', error);
    res.status(500).json({ success: false, error: 'Erreur lors de la suppression.' });
  }
});

module.exports = router;
module.exports.ensureConciergeTable = ensureConciergeTable;
module.exports.serializeConciergeRow = serializeConciergeRow;
module.exports.sanitizeForPublic = sanitizeForPublic;
module.exports.validateRequestInput = validateRequestInput;
module.exports.CONCIERGE_SERVICES_P2 = CONCIERGE_SERVICES_P2;
