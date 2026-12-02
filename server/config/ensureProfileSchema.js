const pool = require('./database');

let schemaChecked = false;

async function columnExists(tableName, columnName) {
  const [rows] = await pool.execute(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [tableName, columnName]
  );
  return rows.length > 0;
}

async function ensureColumn(tableName, columnName, definitionSql) {
  const exists = await columnExists(tableName, columnName);
  if (!exists) {
    await pool.query(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definitionSql}`);
  }
}

async function ensureProfileSchema() {
  if (schemaChecked) return;
  try {
    await ensureColumn('users', 'preferred_commune', 'VARCHAR(100) DEFAULT NULL AFTER address');
    await ensureColumn('users', 'notification_preferences', 'JSON DEFAULT NULL AFTER preferred_commune');
    await ensureColumn('users', 'last_active_at', 'TIMESTAMP NULL DEFAULT NULL AFTER updated_at');

    await ensureColumn('agencies', 'cover_image', 'TEXT DEFAULT NULL AFTER logo');
    await ensureColumn('agencies', 'communes', 'JSON DEFAULT NULL AFTER commune');
    await ensureColumn('agencies', 'social_links', 'JSON DEFAULT NULL AFTER website');
    await ensureColumn('agencies', 'opening_hours', 'JSON DEFAULT NULL AFTER description');
    try {
      await pool.query('ALTER TABLE agencies MODIFY COLUMN email VARCHAR(255) DEFAULT NULL');
    } catch {}

    await ensureColumn('agents', 'agency_name', 'VARCHAR(255) DEFAULT NULL AFTER agency_id');
    await ensureColumn('agents', 'operating_communes', 'JSON DEFAULT NULL AFTER specialties');
    await ensureColumn('agents', 'experience_years', 'INT DEFAULT NULL AFTER languages');
    await ensureColumn('agents', 'professional_card_number', 'VARCHAR(120) DEFAULT NULL AFTER experience_years');
    await ensureColumn('agents', 'availability_schedule', 'JSON DEFAULT NULL AFTER professional_card_number');
    await ensureColumn('agents', 'last_active_at', 'TIMESTAMP NULL DEFAULT NULL AFTER is_hidden');
    try {
      await pool.query("ALTER TABLE agents MODIFY COLUMN title VARCHAR(255) DEFAULT ''");
      await pool.query('ALTER TABLE agents MODIFY COLUMN email VARCHAR(255) DEFAULT NULL');
      await pool.query('ALTER TABLE agents MODIFY COLUMN phone VARCHAR(50) DEFAULT NULL');
    } catch {}

    schemaChecked = true;
  } catch (err) {
    console.warn('[Schema] Vérification colonnes profils ignorée:', err.message);
  }
}

module.exports = { ensureProfileSchema };
