import mysql from 'mysql2/promise';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { StoredAccountRecord } from './authSecurity';
import { normalizeEmailAddress, normalizePhoneRdc } from '../src/utils/authValidation';

let cachedPool: Pool | null = null;

export function isMysqlConfigured(): boolean {
  const dbName = String(process.env.DB_NAME || '').trim();
  const dbUser = String(process.env.DB_USER || '').trim();
  return Boolean(dbName && dbUser);
}

export function getMysqlPool(): Pool | null {
  if (!isMysqlConfigured()) return null;
  if (cachedPool) return cachedPool;

  const rawHost = String(process.env.DB_HOST || '').trim();
  const dbHost = rawHost && rawHost !== 'localhost' ? rawHost : '127.0.0.1';

  cachedPool = mysql.createPool({
    host: dbHost,
    port: Number(process.env.DB_PORT) || 3306,
    user: String(process.env.DB_USER || '').trim(),
    password: String(process.env.DB_PASSWORD || ''),
    database: String(process.env.DB_NAME || '').trim(),
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0,
    connectTimeout: 5000,
    enableKeepAlive: true,
    timezone: '+00:00',
  });

  return cachedPool;
}

function normalizeRole(rawRole: unknown): StoredAccountRecord['role'] {
  const clean = String(rawRole || 'user').trim().toLowerCase();
  if (clean === 'admin' || clean === 'agent' || clean === 'agency' || clean === 'owner' || clean === 'user') {
    return clean;
  }
  return 'user';
}

export function normalizeBcryptPrefix(hash?: string | null): string | undefined {
  if (!hash || typeof hash !== 'string') return undefined;
  const trimmed = hash.trim();
  if (!trimmed) return undefined;
  return trimmed.replace(/^\$2y\$/, '$2b$');
}

export function isMysqlRowSuspended(row: Record<string, any>): boolean {
  const st = String(row?.status || '').trim().toLowerCase();
  return st === 'suspended' || st === 'inactive';
}

export function mapMysqlRowToAccountRecord(row: Record<string, any>): StoredAccountRecord {
  const cleanEmail = row.email ? normalizeEmailAddress(String(row.email)) : '';
  const createdAt = row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString();
  const role = normalizeRole(row.role);
  const agencyId = row.agency_id ? String(row.agency_id) : role === 'agency' ? String(row.id) : undefined;

  return {
    id: String(row.id),
    name: String(row.name || cleanEmail || 'Utilisateur Kinimmo').trim(),
    email: cleanEmail,
    passwordHash: normalizeBcryptPrefix(row.password_hash || row.passwordHash),
    phone: row.phone ? String(row.phone).trim() : '',
    whatsapp: row.whatsapp ? String(row.whatsapp).trim() : row.phone ? String(row.phone).trim() : '',
    role,
    agencyId,
    agencyName: row.agency_name ? String(row.agency_name) : undefined,
    rccmOrNif: row.rccm_or_nif ? String(row.rccm_or_nif) : undefined,
    avatar: row.avatar ? String(row.avatar) : undefined,
    planId: row.plan_id ? String(row.plan_id) : role === 'agency' ? 'agency' : role === 'agent' ? 'pro' : 'starter',
    subscriptionPlan: row.plan_id ? String(row.plan_id) : undefined,
    subscriptionStatus: row.subscription_status ? String(row.subscription_status) : undefined,
    subscriptionExpiresAt: row.subscription_expires_at
      ? new Date(row.subscription_expires_at).toISOString().split('T')[0]
      : undefined,
    billingCycle:
      row.billing_cycle === 'yearly' || row.billing_cycle === 'monthly' ? row.billing_cycle : undefined,
    trialEndsAt: row.trial_ends_at ? new Date(row.trial_ends_at).toISOString().split('T')[0] : undefined,
    includedBoostsRemaining:
      row.included_boosts_remaining !== undefined && row.included_boosts_remaining !== null
        ? Number(row.included_boosts_remaining)
        : undefined,
    isVerified: Boolean(row.is_verified),
    emailVerified:
      row.email_verified !== undefined && row.email_verified !== null
        ? Boolean(row.email_verified)
        : Boolean(cleanEmail),
    emailVerifiedAt: row.email_verified_at
      ? new Date(row.email_verified_at).toISOString()
      : cleanEmail
        ? createdAt
        : undefined,
    phoneVerified: row.phone_verified !== undefined ? Boolean(row.phone_verified) : undefined,
    kinshasaBadgeVerified: Boolean(row.kinshasa_badge_verified),
    preferredCommune: row.preferred_commune ? String(row.preferred_commune) : undefined,
    notificationPreferences: (() => {
      if (!row.notification_preferences) return undefined;
      try {
        return typeof row.notification_preferences === 'string'
          ? JSON.parse(row.notification_preferences)
          : row.notification_preferences;
      } catch {
        return undefined;
      }
    })(),
    lastActiveAt: row.last_active_at ? new Date(row.last_active_at).toISOString() : undefined,
    createdAt,
  };
}

export function mergeAccountIntoMemory(
  list: StoredAccountRecord[],
  record: StoredAccountRecord
): StoredAccountRecord {
  const idx = list.findIndex(
    (u) =>
      u.id === record.id ||
      (record.email && u.email && normalizeEmailAddress(u.email) === normalizeEmailAddress(record.email))
  );

  if (idx !== -1) {
    const merged: StoredAccountRecord = {
      ...list[idx],
      ...record,
      passwordHash: record.passwordHash || list[idx].passwordHash,
    };
    list[idx] = merged;
    return merged;
  }

  list.unshift(record);
  return record;
}

type BridgeColumnSpec = {
  name: string;
  definition: string;
  fallbackDefinition?: string;
};

const BRIDGE_P1_COLUMNS: Record<'users' | 'agencies' | 'agents', BridgeColumnSpec[]> = {
  users: [
    { name: 'preferred_commune', definition: 'VARCHAR(100) DEFAULT NULL' },
    { name: 'notification_preferences', definition: 'JSON DEFAULT NULL', fallbackDefinition: 'LONGTEXT DEFAULT NULL' },
    { name: 'last_active_at', definition: 'TIMESTAMP NULL DEFAULT NULL' },
  ],
  agencies: [
    { name: 'cover_image', definition: 'TEXT DEFAULT NULL' },
    { name: 'communes', definition: 'JSON DEFAULT NULL', fallbackDefinition: 'LONGTEXT DEFAULT NULL' },
    { name: 'social_links', definition: 'JSON DEFAULT NULL', fallbackDefinition: 'LONGTEXT DEFAULT NULL' },
    { name: 'opening_hours', definition: 'JSON DEFAULT NULL', fallbackDefinition: 'LONGTEXT DEFAULT NULL' },
  ],
  agents: [
    { name: 'agency_name', definition: 'VARCHAR(255) DEFAULT NULL' },
    { name: 'operating_communes', definition: 'JSON DEFAULT NULL', fallbackDefinition: 'LONGTEXT DEFAULT NULL' },
    { name: 'experience_years', definition: 'INT DEFAULT NULL' },
    { name: 'professional_card_number', definition: 'VARCHAR(120) DEFAULT NULL' },
    { name: 'availability_schedule', definition: 'JSON DEFAULT NULL', fallbackDefinition: 'LONGTEXT DEFAULT NULL' },
    { name: 'last_active_at', definition: 'TIMESTAMP NULL DEFAULT NULL' },
  ],
};

const BRIDGE_P1_MODIFIES = [
  'ALTER TABLE `agencies` MODIFY COLUMN `email` VARCHAR(255) DEFAULT NULL',
  "ALTER TABLE `agents` MODIFY COLUMN `title` VARCHAR(255) DEFAULT ''",
  'ALTER TABLE `agents` MODIFY COLUMN `email` VARCHAR(255) DEFAULT NULL',
  'ALTER TABLE `agents` MODIFY COLUMN `phone` VARCHAR(50) DEFAULT NULL',
];

type BridgeSchemaState = {
  checked: boolean;
  inFlight: Promise<void> | null;
  introspectedTables: Set<string>;
  columnsByTable: Map<string, Set<string>>;
};

const bridgeSchemaStates = new WeakMap<Pool, BridgeSchemaState>();

function getBridgeSchemaState(pool: Pool): BridgeSchemaState {
  let state = bridgeSchemaStates.get(pool);
  if (!state) {
    state = {
      checked: false,
      inFlight: null,
      introspectedTables: new Set(),
      columnsByTable: new Map(),
    };
    bridgeSchemaStates.set(pool, state);
  }
  return state;
}

export function hasBridgeColumn(pool: Pool, tableName: string, columnName: string): boolean {
  const state = bridgeSchemaStates.get(pool);
  const tbl = tableName.trim().toLowerCase();
  const col = columnName.trim().toLowerCase();
  if (!state || !state.introspectedTables.has(tbl)) {
    return true;
  }
  return Boolean(state.columnsByTable.get(tbl)?.has(col));
}

async function runBridgeSchemaCheck(pool: Pool, state: BridgeSchemaState): Promise<void> {
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT TABLE_NAME, COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME IN ('users', 'agencies', 'agents')`
    );

    if (Array.isArray(rows) && rows.length > 0) {
      for (const row of rows) {
        const tbl = String(row.TABLE_NAME || row.table_name || '').trim().toLowerCase();
        const col = String(row.COLUMN_NAME || row.column_name || '').trim().toLowerCase();
        if (!tbl || !col) continue;
        state.introspectedTables.add(tbl);
        if (!state.columnsByTable.has(tbl)) {
          state.columnsByTable.set(tbl, new Set());
        }
        state.columnsByTable.get(tbl)!.add(col);
      }
    }

    if (state.introspectedTables.size > 0) {
      for (const [tableName, specs] of Object.entries(BRIDGE_P1_COLUMNS)) {
        if (!state.introspectedTables.has(tableName)) continue;
        const existingCols = state.columnsByTable.get(tableName)!;
        for (const spec of specs) {
          if (existingCols.has(spec.name)) continue;
          try {
            await pool.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${spec.name}\` ${spec.definition}`);
            existingCols.add(spec.name);
          } catch (err: any) {
            if (err?.code === 'ER_DUP_FIELDNAME' || err?.errno === 1060) {
              existingCols.add(spec.name);
            } else if (spec.fallbackDefinition) {
              try {
                await pool.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${spec.name}\` ${spec.fallbackDefinition}`);
                existingCols.add(spec.name);
              } catch (fbErr: any) {
                if (fbErr?.code === 'ER_DUP_FIELDNAME' || fbErr?.errno === 1060) {
                  existingCols.add(spec.name);
                }
              }
            }
          }
        }
      }

      for (const modifySql of BRIDGE_P1_MODIFIES) {
        try {
          await pool.query(modifySql);
        } catch {}
      }
    }
  } catch (err: any) {
    console.warn('[MySQL Auth Bridge] Vérification schéma profil P1 impossible:', err?.message || err);
  } finally {
    state.checked = true;
  }
}

export async function ensureBridgeProfileSchema(pool: Pool): Promise<void> {
  const state = getBridgeSchemaState(pool);
  if (state.checked) return;
  if (!state.inFlight) {
    state.inFlight = runBridgeSchemaCheck(pool, state).finally(() => {
      state.inFlight = null;
    });
  }
  await state.inFlight;
}

export async function loadAllMysqlUsers(): Promise<StoredAccountRecord[]> {
  const pool = getMysqlPool();
  if (!pool) return [];
  try {
    await ensureBridgeProfileSchema(pool);
    const [rows] = await pool.query<RowDataPacket[]>('SELECT * FROM users ORDER BY created_at DESC LIMIT 1000');
    return (rows || [])
      .filter((row) => !isMysqlRowSuspended(row))
      .map((row) => mapMysqlRowToAccountRecord(row));
  } catch (err: any) {
    console.warn('[MySQL Auth Bridge] Chargement initial des utilisateurs impossible:', err?.message || err);
    return [];
  }
}

export async function findMysqlUserByIdentifier(
  identifier: string
): Promise<{ record: StoredAccountRecord | null; suspended: boolean }> {
  const pool = getMysqlPool();
  if (!pool) return { record: null, suspended: false };

  const trimmed = String(identifier || '').trim();
  if (!trimmed) return { record: null, suspended: false };

  try {
    await ensureBridgeProfileSchema(pool);
    if (trimmed.includes('@')) {
      const cleanEmail = normalizeEmailAddress(trimmed);
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT * FROM users WHERE LOWER(TRIM(email)) = LOWER(?) LIMIT 1',
        [cleanEmail]
      );
      if (!rows || rows.length === 0) return { record: null, suspended: false };
      if (isMysqlRowSuspended(rows[0])) return { record: null, suspended: true };
      return { record: mapMysqlRowToAccountRecord(rows[0]), suspended: false };
    }

    const phoneCheck = normalizePhoneRdc(trimmed);
    const normalized = phoneCheck.valid ? phoneCheck.normalized : trimmed.replace(/[\s().-]/g, '');
    const digitsOnly = normalized.replace(/\D/g, '');
    const last9 = digitsOnly.length >= 6 ? digitsOnly.slice(-9) : '';

    const conditions = ['phone = ?', 'whatsapp = ?'];
    const params: string[] = [trimmed, trimmed];

    if (normalized && normalized !== trimmed) {
      conditions.push('phone = ?', 'whatsapp = ?');
      params.push(normalized, normalized);
    }

    if (last9) {
      conditions.push(
        "(phone IS NOT NULL AND RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '+', ''), '.', ''), 9) = ?)",
        "(whatsapp IS NOT NULL AND RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(whatsapp, ' ', ''), '-', ''), '+', ''), '.', ''), 9) = ?)"
      );
      params.push(last9, last9);
    }

    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT * FROM users WHERE ${conditions.join(' OR ')} LIMIT 1`,
      params
    );
    if (!rows || rows.length === 0) return { record: null, suspended: false };
    if (isMysqlRowSuspended(rows[0])) return { record: null, suspended: true };
    return { record: mapMysqlRowToAccountRecord(rows[0]), suspended: false };
  } catch (err: any) {
    console.warn('[MySQL Auth Bridge] Recherche utilisateur MySQL échouée:', err?.message || err);
    return { record: null, suspended: false };
  }
}

export async function findMysqlUserById(id: string): Promise<StoredAccountRecord | null> {
  const pool = getMysqlPool();
  if (!pool || !id) return null;
  try {
    await ensureBridgeProfileSchema(pool);
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT * FROM users WHERE id = ? LIMIT 1',
      [id]
    );
    if (!rows || rows.length === 0 || isMysqlRowSuspended(rows[0])) return null;
    return mapMysqlRowToAccountRecord(rows[0]);
  } catch (err: any) {
    console.warn('[MySQL Auth Bridge] Lecture utilisateur par ID échouée:', err?.message || err);
    return null;
  }
}

export async function insertMysqlUser(record: StoredAccountRecord): Promise<void> {
  const pool = getMysqlPool();
  if (!pool) return;
  try {
    await ensureBridgeProfileSchema(pool);
    const emailVal = record.email || `${record.id}@phone.kinimmo.cd`;
    await pool.execute(
      `INSERT IGNORE INTO users (
        id, name, email, password_hash, phone, whatsapp, role,
        agency_id, agency_name, avatar, is_verified, kinshasa_badge_verified,
        rccm_or_nif, plan_id, subscription_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.name,
        emailVal,
        record.passwordHash || '',
        record.phone || null,
        record.whatsapp || record.phone || null,
        record.role === 'owner' ? 'user' : record.role,
        record.agencyId || null,
        record.agencyName || null,
        record.avatar || null,
        record.isVerified ? 1 : 0,
        record.kinshasaBadgeVerified ? 1 : 0,
        record.rccmOrNif || null,
        record.planId || 'starter',
        record.subscriptionStatus || 'Active',
      ]
    );

    if (record.role === 'agent') {
      await pool.execute(
        `INSERT IGNORE INTO agents (id, user_id, name, email, phone, whatsapp, title)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          `agent_${Date.now()}`,
          record.id,
          record.name,
          emailVal,
          record.phone || null,
          record.whatsapp || record.phone || null,
          '',
        ]
      );
    } else if (record.role === 'agency') {
      const agencyId = record.agencyId || record.id;
      await pool.execute(
        `INSERT IGNORE INTO agencies (id, name, email, phone, whatsapp, owner_user_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          agencyId,
          record.agencyName || record.name,
          emailVal,
          record.phone || null,
          record.whatsapp || record.phone || null,
          record.id,
        ]
      );
    }
  } catch (err: any) {
    console.warn('[MySQL Auth Bridge] Synchronisation INSERT users échouée:', err?.message || err);
  }
}

export async function updateMysqlUserPassword(id: string, passwordHash: string): Promise<void> {
  const pool = getMysqlPool();
  if (!pool || !id || !passwordHash) return;
  try {
    await pool.execute('UPDATE users SET password_hash = ?, updated_at = NOW() WHERE id = ?', [
      passwordHash,
      id,
    ]);
  } catch (err: any) {
    console.warn('[MySQL Auth Bridge] Mise à jour mot de passe MySQL échouée:', err?.message || err);
  }
}

export async function updateMysqlUserProfile(
  id: string,
  updates: Partial<StoredAccountRecord>
): Promise<void> {
  const pool = getMysqlPool();
  if (!pool || !id) return;
  try {
    await ensureBridgeProfileSchema(pool);
    const sets: string[] = ['updated_at = NOW()'];
    if (hasBridgeColumn(pool, 'users', 'last_active_at')) {
      sets.push('last_active_at = NOW()');
    }
    const params: any[] = [];

    if (updates.name !== undefined) {
      sets.push('name = ?');
      params.push(updates.name || null);
    }
    if (updates.phone !== undefined) {
      sets.push('phone = ?');
      params.push(updates.phone || null);
    }
    if (updates.whatsapp !== undefined) {
      sets.push('whatsapp = ?');
      params.push(updates.whatsapp || null);
    }
    if (updates.avatar !== undefined) {
      sets.push('avatar = ?');
      params.push(updates.avatar || null);
    }
    if (updates.rccmOrNif !== undefined) {
      sets.push('rccm_or_nif = ?');
      params.push(updates.rccmOrNif || null);
    }
    if (updates.agencyId !== undefined) {
      sets.push('agency_id = ?');
      params.push(updates.agencyId || null);
    }
    if (updates.agencyName !== undefined) {
      sets.push('agency_name = ?');
      params.push(updates.agencyName || null);
    }
    if (updates.preferredCommune !== undefined && hasBridgeColumn(pool, 'users', 'preferred_commune')) {
      sets.push('preferred_commune = ?');
      params.push(updates.preferredCommune || null);
    }
    if (
      updates.notificationPreferences !== undefined &&
      hasBridgeColumn(pool, 'users', 'notification_preferences')
    ) {
      sets.push('notification_preferences = ?');
      params.push(updates.notificationPreferences ? JSON.stringify(updates.notificationPreferences) : null);
    }

    params.push(id);
    await pool.execute(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
  } catch (err: any) {
    console.warn('[MySQL Auth Bridge] Mise à jour profil MySQL échouée:', err?.message || err);
  }
}

export async function touchMysqlUserActivity(id: string): Promise<void> {
  const pool = getMysqlPool();
  if (!pool || !id) return;
  try {
    await ensureBridgeProfileSchema(pool);
    if (hasBridgeColumn(pool, 'users', 'last_active_at')) {
      await pool.execute('UPDATE users SET last_active_at = NOW() WHERE id = ?', [id]);
    }
    if (hasBridgeColumn(pool, 'agents', 'last_active_at')) {
      await pool.execute('UPDATE agents SET last_active_at = NOW() WHERE user_id = ?', [id]);
    }
  } catch {}
}

export async function updateMysqlAgentProfile(
  userId: string,
  updates: Record<string, any>
): Promise<void> {
  const pool = getMysqlPool();
  if (!pool || !userId) return;
  try {
    await ensureBridgeProfileSchema(pool);
    const [existing] = await pool.execute<RowDataPacket[]>(
      'SELECT id FROM agents WHERE user_id = ? LIMIT 1',
      [userId]
    );
    if (!existing || existing.length === 0) {
      const cols: string[] = ['id', 'user_id', 'name', 'title', 'email', 'phone', 'whatsapp', 'avatar', 'agency_id', 'bio', 'specialties', 'languages'];
      const vals: any[] = [
        `agent_${Date.now()}`,
        userId,
        updates.name || '',
        updates.title || '',
        updates.email || null,
        updates.phone || null,
        updates.whatsapp || null,
        updates.avatar || null,
        updates.agencyId || null,
        updates.bio || null,
        updates.specialties ? JSON.stringify(updates.specialties) : null,
        updates.languages ? JSON.stringify(updates.languages) : null,
      ];

      const optionalInserts: Array<[string, any]> = [
        ['agency_name', updates.agencyName || null],
        ['operating_communes', updates.operatingCommunes ? JSON.stringify(updates.operatingCommunes) : null],
        ['experience_years', updates.experienceYears ?? null],
        ['professional_card_number', updates.professionalCardNumber || null],
        ['availability_schedule', updates.availabilitySchedule ? JSON.stringify(updates.availabilitySchedule) : null],
      ];
      for (const [colName, val] of optionalInserts) {
        if (hasBridgeColumn(pool, 'agents', colName)) {
          cols.push(colName);
          vals.push(val);
        }
      }
      const placeholders = cols.map(() => '?');
      if (hasBridgeColumn(pool, 'agents', 'last_active_at')) {
        cols.push('last_active_at');
        placeholders.push('NOW()');
      }

      await pool.execute(
        `INSERT INTO agents (${cols.join(', ')}) VALUES (${placeholders.join(', ')})`,
        vals
      );
      return;
    }

    const sets: string[] = ['updated_at = NOW()'];
    if (hasBridgeColumn(pool, 'agents', 'last_active_at')) {
      sets.push('last_active_at = NOW()');
    }
    const params: any[] = [];
    const mapFields: Array<[string, string, (v: any) => any]> = [
      ['name', 'name', (v) => v || null],
      ['title', 'title', (v) => v || ''],
      ['email', 'email', (v) => v || null],
      ['phone', 'phone', (v) => v || null],
      ['whatsapp', 'whatsapp', (v) => v || null],
      ['avatar', 'avatar', (v) => v || null],
      ['agencyId', 'agency_id', (v) => v || null],
      ['agencyName', 'agency_name', (v) => v || null],
      ['bio', 'bio', (v) => v || null],
      ['specialties', 'specialties', (v) => (v ? JSON.stringify(v) : null)],
      ['operatingCommunes', 'operating_communes', (v) => (v ? JSON.stringify(v) : null)],
      ['languages', 'languages', (v) => (v ? JSON.stringify(v) : null)],
      ['experienceYears', 'experience_years', (v) => (v === null || v === undefined ? null : Number(v))],
      ['professionalCardNumber', 'professional_card_number', (v) => v || null],
      ['availabilitySchedule', 'availability_schedule', (v) => (v ? JSON.stringify(v) : null)],
    ];
    for (const [key, col, fmt] of mapFields) {
      if (updates[key] !== undefined && hasBridgeColumn(pool, 'agents', col)) {
        sets.push(`${col} = ?`);
        params.push(fmt(updates[key]));
      }
    }
    params.push(userId);
    await pool.execute(`UPDATE agents SET ${sets.join(', ')} WHERE user_id = ?`, params);
  } catch (err: any) {
    console.warn('[MySQL Auth Bridge] Mise à jour agent MySQL échouée:', err?.message || err);
  }
}

export async function updateMysqlAgencyProfile(
  agencyId: string,
  ownerUserId: string,
  updates: Record<string, any>
): Promise<void> {
  const pool = getMysqlPool();
  if (!pool || !agencyId) return;
  try {
    await ensureBridgeProfileSchema(pool);
    const [existing] = await pool.execute<RowDataPacket[]>(
      'SELECT id FROM agencies WHERE id = ? LIMIT 1',
      [agencyId]
    );
    const communesList = Array.isArray(updates.communes) ? updates.communes : [];
    const primaryCommune = updates.commune || communesList[0] || null;
    if (!existing || existing.length === 0) {
      const cols: string[] = [
        'id',
        'name',
        'logo',
        'address',
        'city',
        'commune',
        'phone',
        'whatsapp',
        'email',
        'website',
        'manager_name',
        'rccm',
        'nif',
        'description',
        'owner_user_id',
      ];
      const vals: any[] = [
        agencyId,
        updates.name || '',
        updates.logo || null,
        updates.address || null,
        'Kinshasa',
        primaryCommune,
        updates.phone || null,
        updates.whatsapp || null,
        updates.email || null,
        updates.website || null,
        updates.managerName || null,
        updates.rccm || null,
        updates.nif || null,
        updates.description || null,
        ownerUserId || null,
      ];

      const optionalInserts: Array<[string, any]> = [
        ['cover_image', updates.coverImage || null],
        ['communes', communesList.length > 0 ? JSON.stringify(communesList) : null],
        ['social_links', updates.socialLinks ? JSON.stringify(updates.socialLinks) : null],
        ['opening_hours', updates.openingHours ? JSON.stringify(updates.openingHours) : null],
      ];
      for (const [colName, val] of optionalInserts) {
        if (hasBridgeColumn(pool, 'agencies', colName)) {
          cols.push(colName);
          vals.push(val);
        }
      }

      await pool.execute(
        `INSERT INTO agencies (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
        vals
      );
      return;
    }

    const sets: string[] = ['updated_at = NOW()'];
    const params: any[] = [];
    const mapFields: Array<[string, string, (v: any) => any]> = [
      ['name', 'name', (v) => v || ''],
      ['logo', 'logo', (v) => v || null],
      ['coverImage', 'cover_image', (v) => v || null],
      ['address', 'address', (v) => v || null],
      ['commune', 'commune', (v) => v || null],
      ['communes', 'communes', (v) => (v ? JSON.stringify(v) : null)],
      ['phone', 'phone', (v) => v || null],
      ['whatsapp', 'whatsapp', (v) => v || null],
      ['email', 'email', (v) => v || null],
      ['website', 'website', (v) => v || null],
      ['socialLinks', 'social_links', (v) => (v ? JSON.stringify(v) : null)],
      ['openingHours', 'opening_hours', (v) => (v ? JSON.stringify(v) : null)],
      ['managerName', 'manager_name', (v) => v || null],
      ['rccm', 'rccm', (v) => v || null],
      ['nif', 'nif', (v) => v || null],
      ['description', 'description', (v) => v || null],
    ];
    for (const [key, col, fmt] of mapFields) {
      if (updates[key] !== undefined && hasBridgeColumn(pool, 'agencies', col)) {
        sets.push(`${col} = ?`);
        params.push(fmt(updates[key]));
      }
    }
    params.push(agencyId);
    await pool.execute(`UPDATE agencies SET ${sets.join(', ')} WHERE id = ?`, params);
  } catch (err: any) {
    console.warn('[MySQL Auth Bridge] Mise à jour agence MySQL échouée:', err?.message || err);
  }
}

export async function updateMysqlUserEmail(id: string, email: string): Promise<void> {
  const pool = getMysqlPool();
  if (!pool || !id || !email) return;
  try {
    await pool.execute('UPDATE users SET email = ?, updated_at = NOW() WHERE id = ?', [
      normalizeEmailAddress(email),
      id,
    ]);
  } catch (err: any) {
    console.warn('[MySQL Auth Bridge] Mise à jour e-mail MySQL échouée:', err?.message || err);
  }
}
