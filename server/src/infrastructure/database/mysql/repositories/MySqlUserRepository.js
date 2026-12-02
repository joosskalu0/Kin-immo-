/**
 * Adaptateur d'infrastructure : MySqlUserRepository
 * 
 * Implémentation concrète de IUserRepository pour MySQL via mysql2/promise.
 * Conforme au schéma réel de la table `users`.
 * Utilise strictement des requêtes SQL paramétrées.
 */

const IUserRepository = require('../../../../core/ports/repositories/IUserRepository');
const User = require('../../../../core/domain/user/User');
const {
  ensureProfileSchema,
  hasColumn,
  selectColumnOrNull
} = require('../../../../../config/ensureProfileSchema');

class MySqlUserRepository extends IUserRepository {
  /**
   * @param {object} pool Instance pool mysql2/promise
   */
  constructor(pool) {
    super();
    this.pool = pool;
  }

  _buildSelectColumns() {
    return [
      'id',
      'name',
      'email',
      'password_hash',
      'phone',
      'whatsapp',
      'role',
      selectColumnOrNull('users', '', 'preferred_commune', null, this.pool),
      selectColumnOrNull('users', '', 'notification_preferences', null, this.pool),
      'agency_id',
      'agency_name',
      'avatar',
      'is_verified',
      'kinshasa_badge_verified',
      'rccm_or_nif',
      'plan_id',
      'subscription_status',
      selectColumnOrNull('users', '', 'last_active_at', null, this.pool),
      'created_at',
      'updated_at'
    ].join(', ');
  }

  /**
   * Transforme une ligne MySQL (RAW) en Entité User de Domaine
   * @param {object} row
   * @returns {User|null}
   */
  static toDomain(row) {
    if (!row) return null;
    return new User({
      id: row.id,
      name: row.name,
      email: row.email,
      password_hash: row.password_hash,
      phone: row.phone,
      whatsapp: row.whatsapp,
      role: String(row.role || 'user').trim().toLowerCase(),
      preferred_commune: row.preferred_commune,
      notification_preferences: row.notification_preferences,
      agency_id: row.agency_id,
      agency_name: row.agency_name,
      avatar: row.avatar,
      is_verified: row.is_verified,
      kinshasa_badge_verified: row.kinshasa_badge_verified,
      rccm_or_nif: row.rccm_or_nif,
      plan_id: row.plan_id,
      subscription_status: row.subscription_status,
      last_active_at: row.last_active_at,
      created_at: row.created_at,
      updated_at: row.updated_at
    });
  }

  /**
   * Trouve un utilisateur par son identifiant unique
   * @param {string} id
   * @returns {Promise<User|null>}
   */
  async findById(id) {
    await ensureProfileSchema(this.pool);
    const query = `
      SELECT ${this._buildSelectColumns()}
      FROM users
      WHERE id = ?
      LIMIT 1
    `;
    const [rows] = await this.pool.execute(query, [id]);
    if (!rows || rows.length === 0) {
      return null;
    }
    return MySqlUserRepository.toDomain(rows[0]);
  }

  /**
   * Trouve un utilisateur par son e-mail ou son numéro de téléphone
   * @param {string} identifier
   * @returns {Promise<User|null>}
   */
  async findByEmailOrPhone(identifier) {
    const clean = String(identifier || '').trim();
    if (!clean) return null;

    await ensureProfileSchema(this.pool);

    const baseSelect = `
      SELECT ${this._buildSelectColumns()}
      FROM users
    `;

    if (clean.includes('@')) {
      const [rows] = await this.pool.execute(
        `${baseSelect} WHERE LOWER(TRIM(email)) = LOWER(?) LIMIT 1`,
        [clean]
      );
      if (!rows || rows.length === 0) return null;
      return MySqlUserRepository.toDomain(rows[0]);
    }

    const cleanDigits = clean.replace(/[^\d+]/g, '');
    const onlyDigits = clean.replace(/\D/g, '');
    const last9 = onlyDigits.length >= 6 ? onlyDigits.slice(-9) : '';

    const conditions = ['phone = ?', 'whatsapp = ?'];
    const params = [clean, clean];

    if (cleanDigits && cleanDigits !== clean) {
      conditions.push('phone = ?', 'whatsapp = ?');
      params.push(cleanDigits, cleanDigits);
    }

    if (last9) {
      conditions.push(
        "(phone IS NOT NULL AND RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '+', ''), '.', ''), 9) = ?)",
        "(whatsapp IS NOT NULL AND RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(whatsapp, ' ', ''), '-', ''), '+', ''), '.', ''), 9) = ?)"
      );
      params.push(last9, last9);
    }

    const query = `${baseSelect} WHERE ${conditions.join(' OR ')} LIMIT 1`;
    const [rows] = await this.pool.execute(query, params);
    if (!rows || rows.length === 0) {
      return null;
    }
    return MySqlUserRepository.toDomain(rows[0]);
  }

  /**
   * Trouve un utilisateur par son e-mail
   * @param {string} email
   * @returns {Promise<User|null>}
   */
  async findByEmail(email) {
    return this.findByEmailOrPhone(email);
  }

  /**
   * Insère un nouvel utilisateur dans la table MySQL `users`
   * @param {User} user
   * @returns {Promise<User>}
   */
  async create(user) {
    await ensureProfileSchema(this.pool);
    const userId = user.id || `user_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const columns = [
      'id',
      'name',
      'email',
      'password_hash',
      'phone',
      'whatsapp',
      'role'
    ];
    const placeholders = ['?', '?', '?', '?', '?', '?', '?'];
    const values = [
      userId,
      user.name,
      user.email,
      user.password_hash,
      user.phone,
      user.whatsapp,
      user.role
    ];

    if (hasColumn('users', 'preferred_commune', this.pool)) {
      columns.push('preferred_commune');
      placeholders.push('?');
      values.push(user.preferred_commune || null);
    }
    if (hasColumn('users', 'notification_preferences', this.pool)) {
      columns.push('notification_preferences');
      placeholders.push('?');
      values.push(user.notification_preferences ? JSON.stringify(user.notification_preferences) : null);
    }

    columns.push(
      'agency_id',
      'agency_name',
      'avatar',
      'is_verified',
      'kinshasa_badge_verified',
      'rccm_or_nif',
      'plan_id',
      'subscription_status'
    );
    placeholders.push('?', '?', '?', '?', '?', '?', '?', '?');
    values.push(
      user.agency_id,
      user.agency_name,
      user.avatar,
      user.is_verified ? 1 : 0,
      user.kinshasa_badge_verified ? 1 : 0,
      user.rccm_or_nif,
      user.plan_id,
      user.subscription_status
    );

    if (hasColumn('users', 'last_active_at', this.pool)) {
      columns.push('last_active_at');
      placeholders.push('NOW()');
    }

    const query = `INSERT INTO users (${columns.join(', ')}) VALUES (${placeholders.join(', ')})`;
    await this.pool.execute(query, values);

    // Si rôle Agent, création de l'enregistrement dans agents si absent (sans valeurs de démonstration)
    if (user.role === 'agent') {
      const agentId = `agent_${Date.now()}`;
      const agentCols = ['id', 'user_id', 'name', 'email', 'phone', 'whatsapp', 'title'];
      const agentPlaceholders = ['?', '?', '?', '?', '?', '?', '?'];
      const agentVals = [agentId, userId, user.name, user.email, user.phone || null, user.whatsapp || null, ''];
      if (hasColumn('agents', 'last_active_at', this.pool)) {
        agentCols.push('last_active_at');
        agentPlaceholders.push('NOW()');
      }
      await this.pool.execute(
        `INSERT IGNORE INTO agents (${agentCols.join(', ')}) VALUES (${agentPlaceholders.join(', ')})`,
        agentVals
      );
    }

    // Si rôle Agence, création de l'enregistrement dans agencies si absent (sans valeurs de démonstration)
    if (user.role === 'agency') {
      const agencyId = user.agency_id || `agency_${Date.now()}`;
      await this.pool.execute(
        `INSERT IGNORE INTO agencies (id, name, email, phone, whatsapp, owner_user_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [agencyId, user.agency_name || user.name, user.email, user.phone || null, user.whatsapp || null, userId]
      );
      if (!user.agency_id) {
        await this.pool.execute('UPDATE users SET agency_id = ? WHERE id = ?', [agencyId, userId]);
      }
    }

    return this.findById(userId);
  }

  /**
   * Met à jour un utilisateur existant
   * @param {User} user
   * @returns {Promise<User>}
   */
  async update(user) {
    await ensureProfileSchema(this.pool);

    const sets = [
      'name = ?',
      'phone = ?',
      'whatsapp = ?',
      'avatar = ?',
      'rccm_or_nif = ?',
      'agency_id = ?',
      'agency_name = ?'
    ];
    const values = [
      user.name,
      user.phone,
      user.whatsapp,
      user.avatar,
      user.rccm_or_nif,
      user.agency_id || null,
      user.agency_name
    ];

    if (hasColumn('users', 'preferred_commune', this.pool)) {
      sets.push('preferred_commune = ?');
      values.push(user.preferred_commune || null);
    }
    if (hasColumn('users', 'notification_preferences', this.pool)) {
      sets.push('notification_preferences = ?');
      values.push(user.notification_preferences ? JSON.stringify(user.notification_preferences) : null);
    }
    if (hasColumn('users', 'last_active_at', this.pool)) {
      sets.push('last_active_at = NOW()');
    }

    values.push(user.id);
    const query = `UPDATE users SET ${sets.join(', ')} WHERE id = ?`;

    await this.pool.execute(query, values);
    return this.findById(user.id);
  }
}

module.exports = MySqlUserRepository;
