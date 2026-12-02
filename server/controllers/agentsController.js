const pool = require('../config/database');
const {
  parseJsonSafe,
  parseStringArraySafe,
  normalizeSchedule,
  normalizeNotificationPreferences,
  persistAvatarOrMedia
} = require('../utils/profileSanitizers');

function mapAgentRow(r) {
  const lastActiveRaw = r.last_active_at || r.user_last_active_at || null;
  return {
    id: r.id,
    userId: r.user_id,
    name: r.name || r.user_name || '',
    title: r.title || '',
    email: r.email || r.user_email || '',
    phone: r.phone || r.user_phone || '',
    whatsapp: r.whatsapp || r.user_whatsapp || '',
    avatar: r.avatar || r.user_avatar || '',
    preferredCommune: r.preferred_commune || '',
    notificationPreferences: parseJsonSafe(r.notification_preferences, undefined),
    agencyId: r.agency_id || undefined,
    agencyName: r.agency_name || r.joined_agency_name || '',
    agencyLogo: r.agency_logo || '',
    bio: r.bio || '',
    rating: Number(r.rating || 0),
    reviewCount: Number(r.review_count || 0),
    listingsCount: Number(r.listings_count || 0),
    isVerified: Boolean(r.is_verified),
    specialties: parseStringArraySafe(r.specialties),
    operatingCommunes: parseStringArraySafe(r.operating_communes),
    languages: parseStringArraySafe(r.languages),
    experienceYears: r.experience_years !== null && r.experience_years !== undefined ? Number(r.experience_years) : undefined,
    professionalCardNumber: r.professional_card_number || '',
    availabilitySchedule: parseJsonSafe(r.availability_schedule, undefined),
    lastActiveAt: lastActiveRaw ? new Date(lastActiveRaw).toISOString() : undefined
  };
}

/**
 * Liste de tous les agents publics Kinimmo
 * GET /api/agents
 */
async function getAgents(req, res, next) {
  try {
    const { search } = req.query;

    let sql = `
      SELECT a.*,
             u.name as user_name, u.email as user_email, u.phone as user_phone, u.whatsapp as user_whatsapp,
             u.avatar as user_avatar, u.preferred_commune, u.notification_preferences, u.last_active_at as user_last_active_at,
             ag.name as joined_agency_name, ag.logo as agency_logo,
             (SELECT COUNT(*) FROM properties WHERE agent_id = a.user_id AND published = TRUE AND status != 'sold') as listings_count
      FROM agents a
      LEFT JOIN users u ON a.user_id = u.id
      LEFT JOIN agencies ag ON a.agency_id = ag.id
      WHERE a.is_hidden = FALSE
    `;
    const params = [];

    if (search && search.trim() !== '') {
      sql += ' AND (a.name LIKE ? OR a.title LIKE ? OR a.email LIKE ? OR a.agency_name LIKE ?)';
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }

    sql += ' ORDER BY a.rating DESC, a.review_count DESC';

    const [rows] = await pool.query(sql, params);
    const agents = rows.map(mapAgentRow);

    res.json({ success: true, count: agents.length, agents });
  } catch (error) {
    next(error);
  }
}

/**
 * Détails d'un agent avec ses annonces actives
 * GET /api/agents/:id
 */
async function getAgentById(req, res, next) {
  try {
    const { id } = req.params;

    const [rows] = await pool.execute(
      `SELECT a.*,
              u.name as user_name, u.email as user_email, u.phone as user_phone, u.whatsapp as user_whatsapp,
              u.avatar as user_avatar, u.preferred_commune, u.notification_preferences, u.last_active_at as user_last_active_at,
              ag.name as joined_agency_name, ag.logo as agency_logo, ag.phone as agency_phone
       FROM agents a
       LEFT JOIN users u ON a.user_id = u.id
       LEFT JOIN agencies ag ON a.agency_id = ag.id
       WHERE a.id = ? OR a.user_id = ? LIMIT 1`,
      [id, id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Agent introuvable.' });
    }

    const r = rows[0];

    const [propRows] = await pool.execute(
      `SELECT p.id, p.title, p.price, p.currency, p.status, p.type, p.commune, p.bedrooms, p.bathrooms, p.area,
              (SELECT image_url FROM property_images WHERE property_id = p.id ORDER BY display_order ASC LIMIT 1) as thumbnail
       FROM properties p
       WHERE p.agent_id = ? AND p.published = TRUE AND p.status != 'sold'
       ORDER BY p.created_at DESC`,
      [r.user_id]
    );

    res.json({
      success: true,
      agent: {
        ...mapAgentRow(r),
        listings: propRows
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Mettre à jour le profil de l'agent (et les champs utilisateur associés)
 * PUT /api/agents/profile
 */
async function updateAgentProfile(req, res, next) {
  try {
    const body = req.body || {};
    const {
      name,
      title,
      bio,
      specialties,
      operatingCommunes,
      languages,
      experienceYears,
      professionalCardNumber,
      agencyId,
      agencyName,
      availabilitySchedule,
      whatsapp,
      phone,
      avatar,
      preferredCommune,
      notificationPreferences
    } = body;

    let resolvedAgencyId = agencyId !== undefined ? (String(agencyId || '').trim() || null) : undefined;
    let resolvedAgencyName = agencyName !== undefined ? (String(agencyName || '').trim() || null) : undefined;

    if (resolvedAgencyId) {
      const [agRows] = await pool.execute('SELECT id, name FROM agencies WHERE id = ? LIMIT 1', [resolvedAgencyId]);
      if (agRows.length > 0) {
        resolvedAgencyName = resolvedAgencyName || agRows[0].name;
      } else {
        resolvedAgencyId = null;
      }
    }

    const savedAvatar =
      avatar !== undefined
        ? (avatar ? persistAvatarOrMedia(String(avatar), `agent_${req.user.id}`) : null)
        : undefined;

    // Synchroniser les champs sur `users`
    const userSets = ['updated_at = NOW()', 'last_active_at = NOW()'];
    const userParams = [];
    if (name !== undefined && String(name).trim().length >= 2) {
      userSets.push('name = ?');
      userParams.push(String(name).trim());
    }
    if (phone !== undefined) {
      userSets.push('phone = ?');
      userParams.push(String(phone || '').trim() || null);
    }
    if (whatsapp !== undefined) {
      userSets.push('whatsapp = ?');
      userParams.push(String(whatsapp || '').trim() || null);
    }
    if (savedAvatar !== undefined) {
      userSets.push('avatar = ?');
      userParams.push(savedAvatar);
    }
    if (preferredCommune !== undefined) {
      userSets.push('preferred_commune = ?');
      userParams.push(String(preferredCommune || '').trim() || null);
    }
    if (notificationPreferences !== undefined) {
      const prefs = notificationPreferences ? normalizeNotificationPreferences(notificationPreferences) : null;
      userSets.push('notification_preferences = ?');
      userParams.push(prefs ? JSON.stringify(prefs) : null);
    }
    if (resolvedAgencyId !== undefined) {
      userSets.push('agency_id = ?');
      userParams.push(resolvedAgencyId);
    }
    if (resolvedAgencyName !== undefined) {
      userSets.push('agency_name = ?');
      userParams.push(resolvedAgencyName);
    }
    userParams.push(req.user.id);
    await pool.execute(`UPDATE users SET ${userSets.join(', ')} WHERE id = ?`, userParams);

    const [existingAgent] = await pool.execute('SELECT id FROM agents WHERE user_id = ? LIMIT 1', [req.user.id]);
    const parsedExp =
      experienceYears === undefined
        ? undefined
        : experienceYears === null || experienceYears === ''
        ? null
        : Math.max(0, Math.min(70, Number(experienceYears)));

    const normalizedSchedule =
      availabilitySchedule !== undefined ? normalizeSchedule(availabilitySchedule) : undefined;

    if (existingAgent.length === 0) {
      const newAgentId = `agent_${Date.now()}`;
      await pool.execute(
        `INSERT INTO agents (
          id, user_id, name, title, email, phone, whatsapp, avatar,
          agency_id, agency_name, bio, specialties, operating_communes,
          languages, experience_years, professional_card_number,
          availability_schedule, last_active_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
          newAgentId,
          req.user.id,
          (name && String(name).trim()) || req.user.name || '',
          title !== undefined ? String(title || '').trim() : '',
          req.user.email || null,
          phone !== undefined ? (String(phone || '').trim() || null) : null,
          whatsapp !== undefined ? (String(whatsapp || '').trim() || null) : null,
          savedAvatar !== undefined ? savedAvatar : null,
          resolvedAgencyId ?? null,
          resolvedAgencyName ?? null,
          bio !== undefined ? (String(bio || '').trim() || null) : null,
          specialties !== undefined ? JSON.stringify(parseStringArraySafe(specialties)) : null,
          operatingCommunes !== undefined ? JSON.stringify(parseStringArraySafe(operatingCommunes)) : null,
          languages !== undefined ? JSON.stringify(parseStringArraySafe(languages)) : null,
          parsedExp !== undefined ? parsedExp : null,
          professionalCardNumber !== undefined ? (String(professionalCardNumber || '').trim() || null) : null,
          normalizedSchedule !== undefined ? JSON.stringify(normalizedSchedule) : null
        ]
      );
    } else {
      const agentSets = ['updated_at = NOW()', 'last_active_at = NOW()'];
      const agentParams = [];

      if (name !== undefined && String(name).trim().length >= 2) {
        agentSets.push('name = ?');
        agentParams.push(String(name).trim());
      }
      if (title !== undefined) {
        agentSets.push('title = ?');
        agentParams.push(String(title || '').trim());
      }
      if (bio !== undefined) {
        agentSets.push('bio = ?');
        agentParams.push(String(bio || '').trim() || null);
      }
      if (specialties !== undefined) {
        agentSets.push('specialties = ?');
        agentParams.push(JSON.stringify(parseStringArraySafe(specialties)));
      }
      if (operatingCommunes !== undefined) {
        agentSets.push('operating_communes = ?');
        agentParams.push(JSON.stringify(parseStringArraySafe(operatingCommunes)));
      }
      if (languages !== undefined) {
        agentSets.push('languages = ?');
        agentParams.push(JSON.stringify(parseStringArraySafe(languages)));
      }
      if (parsedExp !== undefined) {
        agentSets.push('experience_years = ?');
        agentParams.push(Number.isFinite(parsedExp) ? parsedExp : null);
      }
      if (professionalCardNumber !== undefined) {
        agentSets.push('professional_card_number = ?');
        agentParams.push(String(professionalCardNumber || '').trim() || null);
      }
      if (resolvedAgencyId !== undefined) {
        agentSets.push('agency_id = ?');
        agentParams.push(resolvedAgencyId);
      }
      if (resolvedAgencyName !== undefined) {
        agentSets.push('agency_name = ?');
        agentParams.push(resolvedAgencyName);
      }
      if (normalizedSchedule !== undefined) {
        agentSets.push('availability_schedule = ?');
        agentParams.push(JSON.stringify(normalizedSchedule));
      }
      if (whatsapp !== undefined) {
        agentSets.push('whatsapp = ?');
        agentParams.push(String(whatsapp || '').trim() || null);
      }
      if (phone !== undefined) {
        agentSets.push('phone = ?');
        agentParams.push(String(phone || '').trim() || null);
      }
      if (savedAvatar !== undefined) {
        agentSets.push('avatar = ?');
        agentParams.push(savedAvatar);
      }

      agentParams.push(req.user.id);
      await pool.execute(`UPDATE agents SET ${agentSets.join(', ')} WHERE user_id = ?`, agentParams);
    }

    const [updatedRows] = await pool.execute(
      `SELECT a.*,
              u.name as user_name, u.email as user_email, u.phone as user_phone, u.whatsapp as user_whatsapp,
              u.avatar as user_avatar, u.preferred_commune, u.notification_preferences, u.last_active_at as user_last_active_at,
              ag.name as joined_agency_name, ag.logo as agency_logo
       FROM agents a
       LEFT JOIN users u ON a.user_id = u.id
       LEFT JOIN agencies ag ON a.agency_id = ag.id
       WHERE a.user_id = ? LIMIT 1`,
      [req.user.id]
    );

    res.json({
      success: true,
      message: 'Profil agent mis à jour.',
      agent: updatedRows[0] ? mapAgentRow(updatedRows[0]) : undefined
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getAgents,
  getAgentById,
  updateAgentProfile
};
