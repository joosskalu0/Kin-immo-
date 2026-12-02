const pool = require('../config/database');
const { ensureProfileSchema, selectColumnOrNull } = require('../config/ensureProfileSchema');

/**
 * Récupérer un profil utilisateur public (avec protection stricte du téléphone d'un particulier)
 * GET /api/users/:id
 */
async function getUserProfile(req, res, next) {
  try {
    await ensureProfileSchema(pool);
    const { id } = req.params;

    const [rows] = await pool.execute(
      `SELECT id, name, email, phone, whatsapp, role, avatar, agency_name,
              ${selectColumnOrNull('users', '', 'preferred_commune', null, pool)},
              is_verified, kinshasa_badge_verified, created_at
       FROM users WHERE id = ? LIMIT 1`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Utilisateur introuvable.' });
    }

    const row = rows[0];
    const targetRole = String(row.role || 'user').trim().toLowerCase();
    const isIndividual = targetRole === 'user' || targetRole === 'owner';
    const isSelfOrAdmin = Boolean(
      req.user && (req.user.id === row.id || req.user.role === 'admin' || req.user.role === 'super_admin')
    );

    const safeUser = {
      id: row.id,
      name: row.name,
      role: targetRole,
      avatar: row.avatar || null,
      agency_name: row.agency_name || null,
      preferred_commune: row.preferred_commune || null,
      is_verified: Boolean(row.is_verified),
      kinshasa_badge_verified: Boolean(row.kinshasa_badge_verified),
      created_at: row.created_at,
      canContactWhatsapp: Boolean(row.whatsapp || row.phone),
      ...(!isIndividual || isSelfOrAdmin
        ? {
            email: row.email,
            phone: row.phone,
            whatsapp: row.whatsapp
          }
        : {})
    };

    res.json({ success: true, user: safeUser });
  } catch (error) {
    next(error);
  }
}

/**
 * Liste de tous les utilisateurs (Réservé à l'Admin)
 * GET /api/users
 */
async function getAllUsers(req, res, next) {
  try {
    await ensureProfileSchema(pool);
    const { role, search } = req.query;

    let sql = `
      SELECT id, name, email, phone, whatsapp, role, agency_name, avatar,
             ${selectColumnOrNull('users', '', 'preferred_commune', null, pool)},
             is_verified, kinshasa_badge_verified, rccm_or_nif,
             plan_id, subscription_status,
             ${selectColumnOrNull('users', '', 'last_active_at', null, pool)},
             created_at
      FROM users WHERE 1=1
    `;
    const params = [];

    if (role && role !== 'all') {
      sql += ' AND role = ?';
      params.push(role);
    }

    if (search && search.trim() !== '') {
      sql += ' AND (name LIKE ? OR email LIKE ? OR phone LIKE ?)';
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }

    sql += ' ORDER BY created_at DESC';

    const [rows] = await pool.query(sql, params);

    res.json({
      success: true,
      count: rows.length,
      users: rows
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getUserProfile,
  getAllUsers
};
