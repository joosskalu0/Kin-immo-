/**
 * Tests unitaires serveur : Assainissement des profils P1 & redirection WhatsApp
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  parseStringArraySafe,
  sanitizeExternalUrl,
  normalizeSocialLinks,
  normalizeSchedule,
  normalizeNotificationPreferences,
  buildWhatsappUrl,
} = require('../utils/profileSanitizers');

describe('Profils P1 - Assainissement serveur & redirection WhatsApp', () => {
  it('normalise les tableaux de chaînes sans doublons et depuis JSON ou CSV', () => {
    assert.deepEqual(
      parseStringArraySafe('["Vente","Location","Vente"," "]'),
      ['Vente', 'Location']
    );
    assert.deepEqual(
      parseStringArraySafe('Français, Lingala, Français'),
      ['Français', 'Lingala']
    );
    assert.deepEqual(parseStringArraySafe(null), []);
  });

  it('assainit les URL externes et rejette javascript:/data:', () => {
    assert.equal(sanitizeExternalUrl('agence-kin.cd'), 'https://agence-kin.cd/');
    assert.equal(sanitizeExternalUrl('https://kinimmo.com/agence'), 'https://kinimmo.com/agence');
    assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeExternalUrl('data:text/html;base64,abc'), null);
  });

  it('filtre et assainit les réseaux sociaux autorisés uniquement', () => {
    const cleaned = normalizeSocialLinks({
      facebook: 'facebook.com/kinimmo',
      instagram: 'https://instagram.com/kinimmo',
      linkedin: 'javascript:evil()',
      maliciousKey: 'https://evil.test',
    });
    assert.deepEqual(cleaned, {
      facebook: 'https://facebook.com/kinimmo',
      instagram: 'https://instagram.com/kinimmo',
    });
  });

  it('normalise les horaires hebdomadaires en gardant uniquement les créneaux valides', () => {
    const schedule = normalizeSchedule({
      monday: { enabled: true, start: '08:00', end: '17:00' },
      tuesday: { enabled: true, start: 'invalid', end: '17:00' },
      sunday: { enabled: false, start: '09:00', end: '12:00' },
    });
    assert.deepEqual(schedule.monday, { enabled: true, start: '08:00', end: '17:00' });
    assert.deepEqual(schedule.tuesday, { enabled: false, start: '', end: '17:00' });
    assert.deepEqual(schedule.sunday, { enabled: false, start: '09:00', end: '12:00' });
    assert.deepEqual(schedule.friday, { enabled: false, start: '', end: '' });
  });

  it('normalise les préférences de notification', () => {
    assert.equal(normalizeNotificationPreferences(null), null);
    assert.deepEqual(
      normalizeNotificationPreferences({
        emailAlerts: true,
        whatsappAlerts: false,
      }),
      {
        configured: true,
        emailAlerts: true,
        whatsappAlerts: false,
        inAppAlerts: true,
        instantAlerts: false,
        dailyDigest: false,
        favoriteUpdates: true,
      }
    );
  });

  it('construit une URL WhatsApp normalisée RDC sans exposer le numéro brut avant redirection', () => {
    assert.equal(
      buildWhatsappUrl('0812345678', 'Bonjour'),
      'https://wa.me/243812345678?text=Bonjour'
    );
    assert.equal(
      buildWhatsappUrl('+243 991 002 233'),
      'https://wa.me/243991002233'
    );
    assert.equal(buildWhatsappUrl('123'), null);
  });
});

const {
  ensureProfileSchema,
  hasColumn,
  selectColumnOrNull,
  getSchemaStatus,
  resetProfileSchemaState,
} = require('../config/ensureProfileSchema');
const MySqlUserRepository = require('../src/infrastructure/database/mysql/repositories/MySqlUserRepository');
const errorHandler = require('../middleware/errorHandler');

describe('Résilience schéma P1 & connexion legacy sans colonne P1', () => {
  it('ajoute les colonnes P1 sans clause AFTER address et bascule JSON vers LONGTEXT en cas de refus', async () => {
    const executedSql = [];
    const mockPool = {
      async query(sql) {
        executedSql.push(sql);
        if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
          return [[
            { TABLE_NAME: 'users', COLUMN_NAME: 'id' },
            { TABLE_NAME: 'users', COLUMN_NAME: 'email' },
            { TABLE_NAME: 'agencies', COLUMN_NAME: 'id' },
            { TABLE_NAME: 'agencies', COLUMN_NAME: 'address' },
            { TABLE_NAME: 'agents', COLUMN_NAME: 'id' },
          ]];
        }
        if (sql.includes('ADD COLUMN') && sql.includes('JSON DEFAULT NULL')) {
          const err = new Error('JSON type unsupported');
          err.code = 'ER_PARSE_ERROR';
          throw err;
        }
        return [[]];
      },
    };

    const status = await ensureProfileSchema(mockPool, { force: true });
    assert.equal(status.schemaStatus, 'complete');
    assert.deepEqual(status.missingProfileColumns, []);
    assert.equal(executedSql.some((s) => /AFTER\s+address/i.test(s)), false);
    assert.equal(
      executedSql.some((s) => s.includes('`notification_preferences` LONGTEXT DEFAULT NULL')),
      true
    );
    assert.equal(hasColumn('users', 'preferred_commune', mockPool), true);
    resetProfileSchemaState(mockPool);
  });

  it("permet à MySqlUserRepository.findByEmailOrPhone de réussir même si ALTER TABLE est bloqué sur une table legacy", async () => {
    const legacyUsersCols = [
      'id', 'name', 'email', 'password_hash', 'phone', 'whatsapp', 'role',
      'agency_id', 'agency_name', 'avatar', 'is_verified', 'kinshasa_badge_verified',
      'rccm_or_nif', 'plan_id', 'subscription_status', 'created_at', 'updated_at',
    ];
    const queries = [];
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
          return [legacyUsersCols.map((col) => ({ TABLE_NAME: 'users', COLUMN_NAME: col }))];
        }
        if (sql.startsWith('ALTER TABLE')) {
          const err = new Error('ALTER command denied to user');
          err.code = 'ER_TABLEACCESS_DENIED_ERROR';
          throw err;
        }
        if (sql.includes('FROM users')) {
          assert.equal(sql.includes('NULL as preferred_commune'), true);
          assert.equal(sql.includes('NULL as notification_preferences'), true);
          assert.equal(sql.includes('NULL as last_active_at'), true);
          return [[{
            id: 'usr_legacy_1',
            name: 'Joos Kalu',
            email: 'joosskalu72@gmail.com',
            password_hash: '$2b$10$hash',
            role: 'user',
          }]];
        }
        return [[]];
      },
      async execute(sql, params) {
        return this.query(sql, params);
      },
    };

    const repo = new MySqlUserRepository(mockPool);
    const user = await repo.findByEmailOrPhone('joosskalu72@gmail.com');
    const status = getSchemaStatus(mockPool);

    assert.equal(status.schemaStatus, 'partial');
    assert.equal(status.missingProfileColumns.includes('users.preferred_commune'), true);
    assert.equal(hasColumn('users', 'preferred_commune', mockPool), false);
    assert.equal(selectColumnOrNull('users', '', 'preferred_commune', null, mockPool), 'NULL as preferred_commune');
    assert.ok(user);
    assert.equal(user.email, 'joosskalu72@gmail.com');
    assert.equal(user.preferred_commune, null);
    resetProfileSchemaState(mockPool);
  });

  it("n'expose jamais les détails SQL ER_BAD_FIELD_ERROR à l'interface utilisateur", () => {
    let statusCode = 200;
    let payload = null;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        payload = body;
        return this;
      },
    };

    const origError = console.error;
    console.error = () => {};
    try {
      errorHandler(
        {
          code: 'ER_BAD_FIELD_ERROR',
          message: "Unknown column 'preferred_commune' in 'SELECT'",
        },
        {},
        res,
        () => {}
      );
    } finally {
      console.error = origError;
    }

    assert.equal(statusCode, 500);
    assert.equal(payload.code, 'SCHEMA_MIGRATION_REQUIRED');
    assert.equal(payload.message.includes('preferred_commune'), false);
    assert.equal(payload.message.includes('Unknown column'), false);
  });
});

