const pool = require('../config/database');
const {
  parseJsonSafe,
  parseStringArraySafe,
  sanitizeExternalUrl,
  normalizeSocialLinks,
  normalizeSchedule,
  persistAvatarOrMedia
} = require('../utils/profileSanitizers');
const {
  ensureProfileSchema,
  hasColumn,
  selectColumnOrNull
} = require('../config/ensureProfileSchema');

function mapAgencyRow(r) {
  const communes = parseStringArraySafe(r.communes);
  if (communes.length === 0 && r.commune) {
    communes.push(String(r.commune).trim());
  }
  return {
    id: r.id,
    name: r.name || '',
    logo: r.logo || '',
    coverImage: r.cover_image || '',
    address: r.address || '',
    city: r.city || 'Kinshasa',
    commune: r.commune || communes[0] || '',
    communes,
    phone: r.phone || '',
    whatsapp: r.whatsapp || '',
    email: r.email || '',
    website: r.website || '',
    socialLinks: normalizeSocialLinks(r.social_links),
    openingHours: parseJsonSafe(r.opening_hours, undefined),
    managerName: r.manager_name || '',
    rccm: r.rccm || '',
    idNat: r.id_nat || '',
    nif: r.nif || '',
    description: r.description || '',
    isVerified: Boolean(r.is_verified),
    agentsCount: r.agents_count !== undefined ? Number(r.agents_count) : undefined,
    propertiesCount: r.properties_count !== undefined ? Number(r.properties_count) : undefined
  };
}

/**
 * Liste des agences partenaires Kinimmo
 * GET /api/agencies
 */
async function getAgencies(req, res, next) {
  try {
    await ensureProfileSchema(pool);
    const { commune, search } = req.query;

    let sql = `
      SELECT ag.*,
             (SELECT COUNT(*) FROM agents WHERE agency_id = ag.id AND is_hidden = FALSE) as agents_count,
             (SELECT COUNT(*) FROM properties WHERE agency_id = ag.id AND published = TRUE AND status != 'sold') as properties_count
      FROM agencies ag
      WHERE ag.is_hidden = FALSE
    `;
    const params = [];

    if (commune && commune !== 'all') {
      if (hasColumn('agencies', 'communes', pool)) {
        sql += ' AND (LOWER(ag.commune) = LOWER(?) OR LOWER(CAST(ag.communes AS CHAR)) LIKE LOWER(?))';
        params.push(commune, `%${commune}%`);
      } else {
        sql += ' AND LOWER(ag.commune) = LOWER(?)';
        params.push(commune);
      }
    }

    if (search && search.trim() !== '') {
      sql += ' AND (ag.name LIKE ? OR ag.description LIKE ? OR ag.address LIKE ?)';
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }

    sql += ' ORDER BY ag.is_verified DESC, properties_count DESC';

    const [rows] = await pool.query(sql, params);
    const agencies = rows.map(mapAgencyRow);

    res.json({ success: true, count: agencies.length, agencies });
  } catch (error) {
    next(error);
  }
}

/**
 * Détails d'une agence avec ses agents et propriétés
 * GET /api/agencies/:id
 */
async function getAgencyById(req, res, next) {
  try {
    await ensureProfileSchema(pool);
    const { id } = req.params;

    const [rows] = await pool.execute('SELECT * FROM agencies WHERE id = ? LIMIT 1', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Agence introuvable.' });
    }

    const ag = rows[0];

    const lastActiveExpr =
      hasColumn('agents', 'last_active_at', pool) && hasColumn('users', 'last_active_at', pool)
        ? 'COALESCE(a.last_active_at, u.last_active_at) as last_active_at'
        : hasColumn('agents', 'last_active_at', pool)
        ? 'a.last_active_at as last_active_at'
        : hasColumn('users', 'last_active_at', pool)
        ? 'u.last_active_at as last_active_at'
        : 'NULL as last_active_at';

    // Liste des agents rattachés (avec horaires & dernière activité pour badge "Disponible maintenant")
    const [agentRows] = await pool.execute(
      `SELECT a.id, a.user_id, a.name, a.title, a.email, a.phone, a.whatsapp, a.avatar,
              a.bio, a.specialties,
              ${selectColumnOrNull('agents', 'a', 'operating_communes', null, pool)},
              a.languages,
              ${selectColumnOrNull('agents', 'a', 'experience_years', null, pool)},
              ${selectColumnOrNull('agents', 'a', 'availability_schedule', null, pool)},
              ${lastActiveExpr},
              a.rating, a.review_count, a.is_verified
       FROM agents a
       LEFT JOIN users u ON a.user_id = u.id
       WHERE a.agency_id = ? AND a.is_hidden = FALSE`,
      [id]
    );

    const agents = agentRows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      title: r.title || '',
      email: r.email || '',
      phone: r.phone || '',
      whatsapp: r.whatsapp || '',
      avatar: r.avatar || '',
      bio: r.bio || '',
      specialties: parseStringArraySafe(r.specialties),
      operatingCommunes: parseStringArraySafe(r.operating_communes),
      languages: parseStringArraySafe(r.languages),
      experienceYears: r.experience_years !== null && r.experience_years !== undefined ? Number(r.experience_years) : undefined,
      availabilitySchedule: parseJsonSafe(r.availability_schedule, undefined),
      lastActiveAt: r.last_active_at ? new Date(r.last_active_at).toISOString() : undefined,
      rating: Number(r.rating || 0),
      reviewCount: Number(r.review_count || 0),
      isVerified: Boolean(r.is_verified),
      agencyId: id,
      agencyName: ag.name
    }));

    const [properties] = await pool.execute(
      `SELECT p.id, p.title, p.price, p.currency, p.status, p.type, p.commune, p.bedrooms, p.bathrooms, p.area,
              (SELECT image_url FROM property_images WHERE property_id = p.id ORDER BY display_order ASC LIMIT 1) as thumbnail
       FROM properties p
       WHERE p.agency_id = ? AND p.published = TRUE AND p.status != 'sold'
       ORDER BY p.created_at DESC`,
      [id]
    );

    res.json({
      success: true,
      agency: {
        ...mapAgencyRow(ag),
        agentsCount: agents.length,
        propertiesCount: properties.length,
        agents,
        properties
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Mettre à jour l'agence
 * PUT /api/agencies/:id
 */
async function updateAgency(req, res, next) {
  try {
    await ensureProfileSchema(pool);
    const { id } = req.params;
    const body = req.body || {};
    const {
      name,
      address,
      commune,
      communes,
      phone,
      whatsapp,
      email,
      website,
      socialLinks,
      openingHours,
      description,
      logo,
      coverImage,
      rccm,
      idNat,
      nif,
      managerName
    } = body;

    const [existing] = await pool.execute('SELECT owner_user_id FROM agencies WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Agence introuvable.' });
    }

    const isOwner = existing[0].owner_user_id === req.user.id || req.user.agency_id === id;
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Non autorisé à modifier cette agence.' });
    }

    const sets = ['updated_at = NOW()'];
    const params = [];

    if (name !== undefined && String(name).trim().length >= 2) {
      sets.push('name = ?');
      params.push(String(name).trim());
    }
    if (address !== undefined) {
      sets.push('address = ?');
      params.push(String(address || '').trim() || null);
    }

    const normalizedCommunes = communes !== undefined ? parseStringArraySafe(communes) : undefined;
    if (normalizedCommunes !== undefined) {
      if (hasColumn('agencies', 'communes', pool)) {
        sets.push('communes = ?');
        params.push(JSON.stringify(normalizedCommunes));
      }
      sets.push('commune = ?');
      params.push(normalizedCommunes[0] || (commune ? String(commune).trim() : null));
    } else if (commune !== undefined) {
      sets.push('commune = ?');
      params.push(String(commune || '').trim() || null);
    }

    if (phone !== undefined) {
      sets.push('phone = ?');
      params.push(String(phone || '').trim() || null);
    }
    if (whatsapp !== undefined) {
      sets.push('whatsapp = ?');
      params.push(String(whatsapp || '').trim() || null);
    }
    if (email !== undefined) {
      sets.push('email = ?');
      params.push(String(email || '').trim().toLowerCase() || null);
    }
    if (website !== undefined) {
      const safeWebsite = website ? sanitizeExternalUrl(String(website)) : null;
      sets.push('website = ?');
      params.push(safeWebsite);
    }
    if (socialLinks !== undefined && hasColumn('agencies', 'social_links', pool)) {
      const safeSocials = normalizeSocialLinks(socialLinks);
      sets.push('social_links = ?');
      params.push(JSON.stringify(safeSocials));
    }
    if (openingHours !== undefined && hasColumn('agencies', 'opening_hours', pool)) {
      const safeHours = normalizeSchedule(openingHours);
      sets.push('opening_hours = ?');
      params.push(JSON.stringify(safeHours));
    }
    if (description !== undefined) {
      sets.push('description = ?');
      params.push(String(description || '').trim() || null);
    }

    let savedLogo;
    if (logo !== undefined) {
      savedLogo = logo ? persistAvatarOrMedia(String(logo), `agency_logo_${id}`) : null;
      sets.push('logo = ?');
      params.push(savedLogo);
    }
    if (coverImage !== undefined && hasColumn('agencies', 'cover_image', pool)) {
      const savedCover = coverImage ? persistAvatarOrMedia(String(coverImage), `agency_cover_${id}`) : null;
      sets.push('cover_image = ?');
      params.push(savedCover);
    }

    if (rccm !== undefined) {
      sets.push('rccm = ?');
      params.push(String(rccm || '').trim() || null);
    }
    if (idNat !== undefined) {
      sets.push('id_nat = ?');
      params.push(String(idNat || '').trim() || null);
    }
    if (nif !== undefined) {
      sets.push('nif = ?');
      params.push(String(nif || '').trim() || null);
    }
    if (managerName !== undefined) {
      sets.push('manager_name = ?');
      params.push(String(managerName || '').trim() || null);
    }

    params.push(id);
    await pool.execute(`UPDATE agencies SET ${sets.join(', ')} WHERE id = ?`, params);

    // Synchroniser les informations principales sur le compte utilisateur propriétaire
    if (existing[0].owner_user_id) {
      const userSets = ['updated_at = NOW()'];
      if (hasColumn('users', 'last_active_at', pool)) {
        userSets.push('last_active_at = NOW()');
      }
      const userParams = [];
      if (name !== undefined && String(name).trim().length >= 2) {
        userSets.push('agency_name = ?');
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
      if (savedLogo !== undefined) {
        userSets.push('avatar = ?');
        userParams.push(savedLogo);
      }
      if (rccm !== undefined || nif !== undefined) {
        userSets.push('rccm_or_nif = ?');
        userParams.push(String(rccm || nif || '').trim() || null);
      }
      if (userParams.length > 0) {
        userParams.push(existing[0].owner_user_id);
        await pool.execute(`UPDATE users SET ${userSets.join(', ')} WHERE id = ?`, userParams).catch(() => {});
      }
    }

    const [updatedRows] = await pool.execute('SELECT * FROM agencies WHERE id = ? LIMIT 1', [id]);

    res.json({
      success: true,
      message: 'Agence mise à jour avec succès.',
      agency: updatedRows[0] ? mapAgencyRow(updatedRows[0]) : undefined
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getAgencies,
  getAgencyById,
  updateAgency
};
