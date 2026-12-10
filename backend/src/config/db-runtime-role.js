// Reusable restricted-connection assertion. Never use credentials or raw SQL errors in diagnostics.
// The full ownership/column grant matrix remains a separate migration/acceptance gate.
const roles = new Set(['d12_core_runtime', 'd12_payment_runtime']);
export function validateExpectedRuntimeRole(role, timeoutMs) {
  if (!roles.has(role) || !Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60000) {
    throw new Error('Invalid restricted database role configuration');
  }
}

export async function verifyRestrictedRuntime(connection, role, timeoutMs) {
  validateExpectedRuntimeRole(role, timeoutMs);
  let row;
  try {
    const result = await connection.query(`
      SELECT current_user AS role, session_user AS login,
        r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolreplication, r.rolbypassrls, r.rolinherit,
        NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid) AS no_membership,
        NOT has_database_privilege(current_user, current_database(), 'CREATE') AS no_db_create,
        NOT has_database_privilege(current_user, current_database(), 'TEMP') AS no_temp,
        NOT has_schema_privilege(current_user, 'public', 'CREATE') AS no_schema_create,
        (SELECT setting::integer FROM pg_settings WHERE name = 'statement_timeout') AS timeout_ms
      FROM pg_roles r WHERE r.rolname = current_user
    `);
    if (result.rows.length !== 1) throw new Error('Missing database identity');
    [row] = result.rows;
  } catch {
    throw new Error('Restricted database identity could not be verified');
  }
  const disabled = ['rolsuper','rolcreaterole','rolcreatedb','rolreplication','rolbypassrls','rolinherit'];
  const required = ['no_membership','no_db_create','no_temp','no_schema_create'];
  if (row.role !== role || row.login !== role || row.timeout_ms !== timeoutMs ||
      disabled.some(key => row[key] !== false) || required.some(key => row[key] !== true)) {
    throw new Error('Restricted database identity rejected');
  }
}
