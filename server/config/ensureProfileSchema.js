const defaultPool = require('./database');

const P1_COLUMNS = {
  users: [
    { name: 'preferred_commune', definition: 'VARCHAR(100) DEFAULT NULL' },
    { name: 'notification_preferences', definition: 'JSON DEFAULT NULL', fallbackDefinition: 'LONGTEXT DEFAULT NULL' },
    { name: 'last_active_at', definition: 'TIMESTAMP NULL DEFAULT NULL' }
  ],
  agencies: [
    { name: 'cover_image', definition: 'TEXT DEFAULT NULL' },
    { name: 'communes', definition: 'JSON DEFAULT NULL', fallbackDefinition: 'LONGTEXT DEFAULT NULL' },
    { name: 'social_links', definition: 'JSON DEFAULT NULL', fallbackDefinition: 'LONGTEXT DEFAULT NULL' },
    { name: 'opening_hours', definition: 'JSON DEFAULT NULL', fallbackDefinition: 'LONGTEXT DEFAULT NULL' }
  ],
  agents: [
    { name: 'agency_name', definition: 'VARCHAR(255) DEFAULT NULL' },
    { name: 'operating_communes', definition: 'JSON DEFAULT NULL', fallbackDefinition: 'LONGTEXT DEFAULT NULL' },
    { name: 'experience_years', definition: 'INT DEFAULT NULL' },
    { name: 'professional_card_number', definition: 'VARCHAR(120) DEFAULT NULL' },
    { name: 'availability_schedule', definition: 'JSON DEFAULT NULL', fallbackDefinition: 'LONGTEXT DEFAULT NULL' },
    { name: 'last_active_at', definition: 'TIMESTAMP NULL DEFAULT NULL' }
  ]
};

const P1_MODIFIES = [
  'ALTER TABLE `agencies` MODIFY COLUMN `email` VARCHAR(255) DEFAULT NULL',
  "ALTER TABLE `agents` MODIFY COLUMN `title` VARCHAR(255) DEFAULT ''",
  'ALTER TABLE `agents` MODIFY COLUMN `email` VARCHAR(255) DEFAULT NULL',
  'ALTER TABLE `agents` MODIFY COLUMN `phone` VARCHAR(50) DEFAULT NULL'
];

// État isolé par instance de pool (indispensable pour les tests avec pools simulés)
const poolStates = new WeakMap();

function getOrCreatePoolState(targetPool) {
  const key = targetPool || defaultPool;
  let state = poolStates.get(key);
  if (!state) {
    state = {
      checked: false,
      inFlight: null,
      introspectedTables: new Set(),
      columnsByTable: new Map(),
      missingColumns: []
    };
    poolStates.set(key, state);
  }
  return state;
}

async function introspectTables(targetPool, state) {
  const queryFn =
    typeof targetPool.query === 'function'
      ? targetPool.query.bind(targetPool)
      : typeof targetPool.execute === 'function'
      ? targetPool.execute.bind(targetPool)
      : null;

  if (!queryFn) return false;

  try {
    const [rows] = await queryFn(
      `SELECT TABLE_NAME, COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME IN ('users', 'agencies', 'agents')`
    );

    if (!Array.isArray(rows) || rows.length === 0) {
      return false;
    }

    const grouped = new Map();
    for (const row of rows) {
      const tbl = String(row.TABLE_NAME || row.table_name || '').trim().toLowerCase();
      const col = String(row.COLUMN_NAME || row.column_name || '').trim().toLowerCase();
      if (!tbl || !col) continue;
      if (!grouped.has(tbl)) {
        grouped.set(tbl, new Set());
      }
      grouped.get(tbl).add(col);
    }

    for (const [tbl, cols] of grouped.entries()) {
      if (cols.size > 0) {
        state.introspectedTables.add(tbl);
        state.columnsByTable.set(tbl, cols);
      }
    }

    return state.introspectedTables.size > 0;
  } catch (err) {
    console.warn('[Schema] Introspection INFORMATION_SCHEMA impossible:', err && err.message ? err.message : err);
    return false;
  }
}

async function addMissingColumn(targetPool, tableName, colSpec, state) {
  const cols = state.columnsByTable.get(tableName);
  if (cols && cols.has(colSpec.name)) {
    return true;
  }

  const runAlter = async (definition) => {
    const sql = `ALTER TABLE \`${tableName}\` ADD COLUMN \`${colSpec.name}\` ${definition}`;
    if (typeof targetPool.query === 'function') {
      await targetPool.query(sql);
    } else if (typeof targetPool.execute === 'function') {
      await targetPool.execute(sql);
    }
  };

  try {
    await runAlter(colSpec.definition);
    if (cols) cols.add(colSpec.name);
    return true;
  } catch (err) {
    if (err && (err.code === 'ER_DUP_FIELDNAME' || err.errno === 1060)) {
      if (cols) cols.add(colSpec.name);
      return true;
    }

    if (colSpec.fallbackDefinition) {
      try {
        await runAlter(colSpec.fallbackDefinition);
        if (cols) cols.add(colSpec.name);
        return true;
      } catch (fallbackErr) {
        if (fallbackErr && (fallbackErr.code === 'ER_DUP_FIELDNAME' || fallbackErr.errno === 1060)) {
          if (cols) cols.add(colSpec.name);
          return true;
        }
        console.warn(
          `[Schema] Impossible d'ajouter ${tableName}.${colSpec.name}:`,
          fallbackErr && fallbackErr.message ? fallbackErr.message : fallbackErr
        );
        return false;
      }
    }

    console.warn(
      `[Schema] Impossible d'ajouter ${tableName}.${colSpec.name}:`,
      err && err.message ? err.message : err
    );
    return false;
  }
}

async function runSchemaCheck(targetPool, state) {
  const introspected = await introspectTables(targetPool, state);
  const missing = [];

  if (introspected) {
    for (const [tableName, columnSpecs] of Object.entries(P1_COLUMNS)) {
      if (!state.introspectedTables.has(tableName)) continue;
      for (const spec of columnSpecs) {
        const ok = await addMissingColumn(targetPool, tableName, spec, state);
        if (!ok) {
          missing.push(`${tableName}.${spec.name}`);
        }
      }
    }

    for (const modifySql of P1_MODIFIES) {
      try {
        if (typeof targetPool.query === 'function') {
          await targetPool.query(modifySql);
        } else if (typeof targetPool.execute === 'function') {
          await targetPool.execute(modifySql);
        }
      } catch {}
    }
  }

  state.missingColumns = missing;
  state.checked = true;
}

async function ensureProfileSchema(customPool = null, options = {}) {
  const targetPool = customPool || defaultPool;
  const state = getOrCreatePoolState(targetPool);

  if (options && options.force) {
    state.checked = false;
    state.inFlight = null;
  }

  if (state.checked) {
    return getSchemaStatus(targetPool);
  }

  if (!state.inFlight) {
    state.inFlight = runSchemaCheck(targetPool, state).finally(() => {
      state.inFlight = null;
    });
  }

  await state.inFlight;
  return getSchemaStatus(targetPool);
}

function hasColumn(tableName, columnName, customPool = null) {
  const targetPool = customPool || defaultPool;
  const state = poolStates.get(targetPool);
  const tbl = String(tableName || '').trim().toLowerCase();
  const col = String(columnName || '').trim().toLowerCase();
  if (!state || !state.introspectedTables.has(tbl)) {
    return true;
  }
  const cols = state.columnsByTable.get(tbl);
  return Boolean(cols && cols.has(col));
}

function selectColumnOrNull(tableName, tableAlias, columnName, outputAlias = null, customPool = null) {
  const aliasPrefix = tableAlias ? `${tableAlias}.` : '';
  const targetAlias = outputAlias || columnName;
  if (hasColumn(tableName, columnName, customPool)) {
    return outputAlias
      ? `${aliasPrefix}${columnName} as ${outputAlias}`
      : `${aliasPrefix}${columnName}`;
  }
  return `NULL as ${targetAlias}`;
}

function getSchemaStatus(customPool = null) {
  const targetPool = customPool || defaultPool;
  const state = poolStates.get(targetPool);
  if (!state) {
    return {
      checked: false,
      schemaStatus: 'unknown',
      missingProfileColumns: []
    };
  }
  return {
    checked: state.checked,
    schemaStatus:
      state.introspectedTables.size === 0
        ? 'unintrospected'
        : state.missingColumns.length === 0
        ? 'complete'
        : 'partial',
    missingProfileColumns: [...state.missingColumns]
  };
}

function resetProfileSchemaState(customPool = null) {
  const targetPool = customPool || defaultPool;
  poolStates.delete(targetPool);
}

module.exports = {
  P1_COLUMNS,
  ensureProfileSchema,
  hasColumn,
  selectColumnOrNull,
  getSchemaStatus,
  resetProfileSchemaState
};
