const crypto = require('crypto');
const pool = require('../config/database');
const {
  ensureAlertsSchema,
  normalizeFilters,
  normalizeFrequency,
  processSavedSearchAlerts,
  verifyCronSecretHeader,
} = require('../services/alertsService');

function parseJsonSafe(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val !== 'string') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function mapSavedSearchRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    filters: parseJsonSafe(row.filters_json, {}),
    notifyFrequency: normalizeFrequency(row.notify_frequency),
    isActive: row.is_active !== 0 && row.is_active !== false,
    lastCheckedAt: row.last_checked_at ? new Date(row.last_checked_at).toISOString() : null,
    lastNotifiedAt: row.last_notified_at ? new Date(row.last_notified_at).toISOString() : null,
    lastMatchedCount: Number(row.last_matched_count || 0),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
  };
}

function mapInAppNotificationRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    savedSearchId: row.saved_search_id || null,
    propertyId: row.property_id || null,
    type: row.type || 'search_alert',
    title: row.title,
    message: row.message,
    link: row.link || null,
    metadata: parseJsonSafe(row.metadata, null),
    isRead: Boolean(row.is_read),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
  };
}

async function listSavedSearches(req, res, next) {
  try {
    await ensureAlertsSchema();
    const [rows] = await pool.execute(
      'SELECT * FROM saved_searches WHERE user_id = ? ORDER BY created_at DESC',
      [req.user.id]
    );
    res.json({
      success: true,
      savedSearches: rows.map(mapSavedSearchRow),
    });
  } catch (error) {
    next(error);
  }
}

async function createSavedSearch(req, res, next) {
  try {
    await ensureAlertsSchema();
    const { title, filters, notifyFrequency, frequency, isActive } = req.body || {};
    const cleanTitle = String(title || '').trim().slice(0, 160);
    if (!cleanTitle) {
      return res.status(400).json({
        success: false,
        message: 'Veuillez donner un nom à cette recherche enregistrée.',
      });
    }

    const cleanFilters = normalizeFilters(filters);
    const cleanFreq = normalizeFrequency(notifyFrequency || frequency);
    const activeBool = isActive === undefined ? true : Boolean(isActive);
    const id = `ss_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    await pool.execute(
      `INSERT INTO saved_searches (id, user_id, title, filters_json, notify_frequency, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, req.user.id, cleanTitle, JSON.stringify(cleanFilters), cleanFreq, activeBool]
    );

    const [rows] = await pool.execute('SELECT * FROM saved_searches WHERE id = ? LIMIT 1', [id]);
    res.status(201).json({
      success: true,
      message: 'Recherche enregistrée avec succès.',
      savedSearch: mapSavedSearchRow(rows[0]),
    });
  } catch (error) {
    next(error);
  }
}

async function updateSavedSearch(req, res, next) {
  try {
    await ensureAlertsSchema();
    const { id } = req.params;
    const [existingRows] = await pool.execute(
      'SELECT * FROM saved_searches WHERE id = ? AND user_id = ? LIMIT 1',
      [id, req.user.id]
    );
    if (existingRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Recherche enregistrée introuvable.' });
    }

    const current = existingRows[0];
    const body = req.body || {};
    const nextTitle =
      body.title !== undefined ? String(body.title || '').trim().slice(0, 160) : current.title;
    if (!nextTitle) {
      return res.status(400).json({ success: false, message: 'Le nom ne peut pas être vide.' });
    }

    const nextFilters =
      body.filters !== undefined
        ? normalizeFilters(body.filters)
        : parseJsonSafe(current.filters_json, {});
    const nextFreq =
      body.notifyFrequency !== undefined || body.frequency !== undefined
        ? normalizeFrequency(body.notifyFrequency || body.frequency)
        : normalizeFrequency(current.notify_frequency);
    const nextActive =
      body.isActive !== undefined
        ? Boolean(body.isActive)
        : current.is_active !== 0 && current.is_active !== false;

    await pool.execute(
      `UPDATE saved_searches
       SET title = ?, filters_json = ?, notify_frequency = ?, is_active = ?
       WHERE id = ? AND user_id = ?`,
      [nextTitle, JSON.stringify(nextFilters), nextFreq, nextActive, id, req.user.id]
    );

    const [updatedRows] = await pool.execute('SELECT * FROM saved_searches WHERE id = ? LIMIT 1', [id]);
    res.json({
      success: true,
      savedSearch: mapSavedSearchRow(updatedRows[0]),
    });
  } catch (error) {
    next(error);
  }
}

async function deleteSavedSearch(req, res, next) {
  try {
    await ensureAlertsSchema();
    const { id } = req.params;
    const [result] = await pool.execute(
      'DELETE FROM saved_searches WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!result || result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Recherche enregistrée introuvable.' });
    }
    res.json({ success: true, message: 'Recherche supprimée.' });
  } catch (error) {
    next(error);
  }
}

async function listInAppNotifications(req, res, next) {
  try {
    await ensureAlertsSchema();
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const [rows] = await pool.query(
      'SELECT * FROM in_app_notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
      [req.user.id, limit]
    );
    const notifications = rows.map(mapInAppNotificationRow);
    const unreadCount = notifications.filter((n) => !n.isRead).length;
    res.json({
      success: true,
      unreadCount,
      notifications,
    });
  } catch (error) {
    next(error);
  }
}

async function markInAppNotificationRead(req, res, next) {
  try {
    await ensureAlertsSchema();
    const { id } = req.params;
    await pool.execute(
      'UPDATE in_app_notifications SET is_read = TRUE WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
}

async function markAllInAppNotificationsRead(req, res, next) {
  try {
    await ensureAlertsSchema();
    await pool.execute(
      'UPDATE in_app_notifications SET is_read = TRUE WHERE user_id = ? AND is_read = FALSE',
      [req.user.id]
    );
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
}

async function deleteInAppNotification(req, res, next) {
  try {
    await ensureAlertsSchema();
    const { id } = req.params;
    await pool.execute(
      'DELETE FROM in_app_notifications WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
}

function resolveSiteOrigin(req) {
  if (process.env.FRONTEND_URL && /^https?:\/\//i.test(process.env.FRONTEND_URL)) {
    return process.env.FRONTEND_URL.replace(/\/+$/, '');
  }
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'kinimmo.com')
    .split(',')[0]
    .trim();
  const proto = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  return `${proto}://${host}`;
}

async function processAlertsCron(req, res, next) {
  try {
    const authCheck = verifyCronSecretHeader(req);
    if (!authCheck.ok) {
      return res.status(authCheck.status).json({ success: false, message: authCheck.message });
    }

    const frequency = req.body?.frequency || req.query?.frequency || 'all';
    const forceDaily = Boolean(req.body?.forceDaily || req.query?.forceDaily === 'true');
    const dryRun = Boolean(req.body?.dryRun || req.query?.dryRun === 'true');

    const result = await processSavedSearchAlerts({
      frequency,
      forceDaily,
      dryRun,
      siteOrigin: resolveSiteOrigin(req),
    });

    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function adminRunAlerts(req, res, next) {
  try {
    const frequency = req.body?.frequency || 'all';
    const forceDaily = req.body?.forceDaily !== undefined ? Boolean(req.body.forceDaily) : true;
    const dryRun = Boolean(req.body?.dryRun);

    const result = await processSavedSearchAlerts({
      frequency,
      forceDaily,
      dryRun,
      siteOrigin: resolveSiteOrigin(req),
    });

    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function getAdminAlertsStats(_req, res, next) {
  try {
    await ensureAlertsSchema();
    const [searchStats] = await pool.query(`
      SELECT
        COUNT(*) AS total_searches,
        SUM(CASE WHEN is_active = TRUE THEN 1 ELSE 0 END) AS active_searches,
        SUM(CASE WHEN is_active = TRUE AND notify_frequency = 'instant' THEN 1 ELSE 0 END) AS instant_searches,
        SUM(CASE WHEN is_active = TRUE AND notify_frequency = 'daily' THEN 1 ELSE 0 END) AS daily_searches,
        MAX(last_checked_at) AS last_run_at
      FROM saved_searches
    `);
    const [deliveryStats] = await pool.query(`
      SELECT COUNT(*) AS total_deliveries, MAX(sent_at) AS last_delivery_at
      FROM alert_deliveries
    `);

    const row = searchStats[0] || {};
    const deliv = deliveryStats[0] || {};

    res.json({
      success: true,
      stats: {
        totalSearches: Number(row.total_searches || 0),
        activeSearches: Number(row.active_searches || 0),
        instantSearches: Number(row.instant_searches || 0),
        dailySearches: Number(row.daily_searches || 0),
        totalDeliveries: Number(deliv.total_deliveries || 0),
        lastRunAt: row.last_run_at ? new Date(row.last_run_at).toISOString() : null,
        lastDeliveryAt: deliv.last_delivery_at ? new Date(deliv.last_delivery_at).toISOString() : null,
        cronSecretConfigured: Boolean(String(process.env.CRON_SECRET || '').trim()),
        emailConfigured: Boolean(
          (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) ||
            process.env.RESEND_API_KEY
        ),
      },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listSavedSearches,
  createSavedSearch,
  updateSavedSearch,
  deleteSavedSearch,
  listInAppNotifications,
  markInAppNotificationRead,
  markAllInAppNotificationsRead,
  deleteInAppNotification,
  processAlertsCron,
  adminRunAlerts,
  getAdminAlertsStats,
};
