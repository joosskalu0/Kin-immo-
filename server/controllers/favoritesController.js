const pool = require('../config/database');

function parseJsonSafe(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val !== 'string') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function mapFavoritePropertyRow(row) {
  const rawCustomFields = parseJsonSafe(row.custom_fields, {});
  const mediaMeta = rawCustomFields && typeof rawCustomFields === 'object' ? rawCustomFields._mediaMeta : null;
  const cleanCustomFields =
    rawCustomFields && typeof rawCustomFields === 'object'
      ? Object.fromEntries(Object.entries(rawCustomFields).filter(([k]) => k !== '_mediaMeta'))
      : {};
  const amenities = parseJsonSafe(row.amenities, []);
  const imagesList = row.images_list
    ? String(row.images_list).split('|||').filter(Boolean)
    : row.thumbnail
    ? [row.thumbnail]
    : [];

  return {
    id: row.id,
    title: row.title,
    description: row.description || '',
    price: Number(row.price || 0),
    currency: row.currency || 'USD',
    period: row.period || 'total',
    type: row.type || 'apartment',
    status: row.status || 'for-sale',
    listingStatus: row.listing_status || mediaMeta?.listingStatus || (row.published === 0 ? 'DRAFT' : 'PUBLISHED'),
    availability_status: row.availability_status || undefined,
    trust_status: row.trust_status || undefined,
    address: row.address || '',
    city: row.city || 'Kinshasa',
    commune: row.commune || '',
    quartier: row.quartier || '',
    avenue: row.avenue || '',
    bedrooms: Number(row.bedrooms || 0),
    bathrooms: Number(row.bathrooms || 0),
    area: Number(row.area || 0),
    amenities: Array.isArray(amenities) ? amenities : [],
    customFields: cleanCustomFields,
    images: imagesList,
    thumbnail: row.thumbnail || imagesList[0] || null,
    agentId: row.agent_id || '',
    agencyId: row.agency_id || undefined,
    published: row.published !== 0 && row.published !== false,
    softHiddenByPlan: Boolean(row.soft_hidden_by_plan),
    isSuspended: Boolean(row.is_suspended || row.suspended),
    viewsCount: Number(row.views_count || 0),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : undefined,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
    favoritedAt: row.favorited_at ? new Date(row.favorited_at).toISOString() : undefined,
  };
}

async function fetchUserFavoritesList(userId) {
  let rows;
  try {
    [rows] = await pool.execute(
      `SELECT p.*,
              (SELECT image_url FROM property_images WHERE property_id = p.id ORDER BY display_order ASC LIMIT 1) AS thumbnail,
              (SELECT GROUP_CONCAT(image_url ORDER BY display_order ASC SEPARATOR '|||') FROM property_images WHERE property_id = p.id) AS images_list,
              tpa.availability_status AS availability_status,
              f.created_at AS favorited_at
       FROM favorites f
       JOIN properties p ON f.property_id = p.id
       LEFT JOIN trust_property_availability tpa ON tpa.property_id = p.id
       WHERE f.user_id = ?
       ORDER BY f.created_at DESC`,
      [userId]
    );
  } catch {
    [rows] = await pool.execute(
      `SELECT p.*,
              (SELECT image_url FROM property_images WHERE property_id = p.id ORDER BY display_order ASC LIMIT 1) AS thumbnail,
              f.created_at AS favorited_at
       FROM favorites f
       JOIN properties p ON f.property_id = p.id
       WHERE f.user_id = ?
       ORDER BY f.created_at DESC`,
      [userId]
    );
  }
  return rows.map(mapFavoritePropertyRow);
}

/**
 * Récupérer tous les favoris de l'utilisateur connecté (avec statut complet pour avertissements louée/vendue/expirée)
 * GET /api/favorites
 */
async function getUserFavorites(req, res, next) {
  try {
    const userId = req.user.id;
    const favorites = await fetchUserFavoritesList(userId);
    const propertyIds = favorites.map((f) => f.id);

    res.json({
      success: true,
      count: favorites.length,
      propertyIds,
      favorites,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Fusionner les favoris locaux (visiteur) lors de la connexion
 * POST /api/favorites/sync
 */
async function syncFavorites(req, res, next) {
  try {
    const userId = req.user.id;
    const rawIds = Array.isArray(req.body?.propertyIds) ? req.body.propertyIds : [];
    const uniqueIds = Array.from(
      new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean))
    ).slice(0, 200);

    if (uniqueIds.length > 0) {
      const placeholders = uniqueIds.map(() => '?').join(', ');
      const [existingProps] = await pool.execute(
        `SELECT id FROM properties WHERE id IN (${placeholders})`,
        uniqueIds
      );
      for (const propRow of existingProps) {
        await pool.execute(
          'INSERT IGNORE INTO favorites (user_id, property_id) VALUES (?, ?)',
          [userId, propRow.id]
        );
      }
    }

    const favorites = await fetchUserFavoritesList(userId);
    const propertyIds = favorites.map((f) => f.id);

    res.json({
      success: true,
      count: favorites.length,
      propertyIds,
      favorites,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Ajouter une propriété aux favoris
 * POST /api/favorites/:propertyId
 */
async function addFavorite(req, res, next) {
  try {
    const userId = req.user.id;
    const { propertyId } = req.params;

    const [prop] = await pool.execute('SELECT id FROM properties WHERE id = ?', [propertyId]);
    if (prop.length === 0) {
      return res.status(404).json({ success: false, message: 'Propriété introuvable.' });
    }

    await pool.execute(
      'INSERT IGNORE INTO favorites (user_id, property_id) VALUES (?, ?)',
      [userId, propertyId]
    );

    res.json({
      success: true,
      message: 'Propriété ajoutée aux favoris.',
      propertyId,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Retirer une propriété des favoris
 * DELETE /api/favorites/:propertyId
 */
async function removeFavorite(req, res, next) {
  try {
    const userId = req.user.id;
    const { propertyId } = req.params;

    await pool.execute(
      'DELETE FROM favorites WHERE user_id = ? AND property_id = ?',
      [userId, propertyId]
    );

    res.json({
      success: true,
      message: 'Propriété retirée des favoris.',
      propertyId,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Vérifier si une propriété est en favori pour l'utilisateur
 * GET /api/favorites/check/:propertyId
 */
async function checkFavorite(req, res, next) {
  try {
    const userId = req.user.id;
    const { propertyId } = req.params;

    const [rows] = await pool.execute(
      'SELECT id FROM favorites WHERE user_id = ? AND property_id = ? LIMIT 1',
      [userId, propertyId]
    );

    res.json({
      success: true,
      isFavorited: rows.length > 0,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getUserFavorites,
  syncFavorites,
  addFavorite,
  removeFavorite,
  checkFavorite,
};
