// Reusable restricted-connection assertion. Never use credentials or raw SQL errors in diagnostics.
// The full ownership/column grant matrix remains a separate migration/acceptance gate.
import {coreTables,paymentTables,notificationTables} from './db-ownership.js';
const allowedTables=Object.freeze({d12_core_runtime:coreTables,d12_payment_runtime:paymentTables,d12_notification_runtime:notificationTables});
const roles=new Set(Object.keys(allowedTables));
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
        r.rolcanlogin,
        NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid) AS no_membership,
        NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = current_database() AND datdba = r.oid) AS no_db_owner,
        NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspowner = r.oid) AS no_schema_owner,
        NOT EXISTS (SELECT 1 FROM pg_class WHERE relowner = r.oid) AS no_relation_owner,
        has_database_privilege(current_user, current_database(), 'CONNECT') AS can_connect,
        has_schema_privilege(current_user, 'public', 'USAGE') AS can_use_schema,
        NOT has_database_privilege(current_user, current_database(), 'CREATE') AS no_db_create,
        NOT has_database_privilege(current_user, current_database(), 'TEMP') AS no_temp,
        NOT has_schema_privilege(current_user, 'public', 'CREATE') AS no_schema_create,
        NOT EXISTS (
          SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='public' AND
          CASE WHEN c.relkind='S' THEN has_sequence_privilege(current_user,c.oid,'USAGE,SELECT,UPDATE')
          WHEN c.relkind IN ('r','p','v','m','f') THEN
            CASE WHEN c.relname=ANY($1::text[]) THEN
              has_table_privilege(current_user,c.oid,'TRUNCATE,REFERENCES,TRIGGER')
              OR has_any_column_privilege(current_user,c.oid,'REFERENCES')
              OR ($2::boolean AND has_table_privilege(current_user,c.oid,'DELETE'))
            ELSE has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
              OR has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') END
          ELSE false END
        ) AS no_extra_acl,
        (SELECT setting::integer FROM pg_settings WHERE name = 'statement_timeout') AS timeout_ms
      FROM pg_roles r WHERE r.rolname = current_user
    `,[allowedTables[role],role!=='d12_core_runtime']);
    if (result.rows.length !== 1) throw new Error('Missing database identity');
    [row] = result.rows;
  } catch {
    throw new Error('Restricted database identity could not be verified');
  }
  const disabled = ['rolsuper','rolcreaterole','rolcreatedb','rolreplication','rolbypassrls','rolinherit'];
  const required = ['rolcanlogin','no_membership','no_db_owner','no_schema_owner','no_relation_owner',
    'can_connect','can_use_schema','no_db_create','no_temp','no_schema_create','no_extra_acl'];
  if (!row || row.role !== role || row.login !== role || row.timeout_ms !== timeoutMs ||
      disabled.some(key => row[key] !== false) || required.some(key => row[key] !== true)) {
    throw new Error('Restricted database identity rejected');
  }
}

const serviceRoles=Object.freeze({'core-service':'d12_core_runtime','payment-service':'d12_payment_runtime'});

// No implicit privileged URL fallback if restricted deployment was requested.
// A role name is a deployment configuration, not a trusted claim of identity.
export function readRestrictedRuntimeRole(env=process.env,service){
  const role=env.D12_RUNTIME_ROLE;
  if(role===undefined)return undefined;
  if(!Object.values(serviceRoles).includes(role)||env.C10_PAYMENT_OWNERSHIP_ENABLED!=='true'||
    (service!==undefined&&serviceRoles[service]!==role)||
    typeof env.DATABASE_URL!=='string'||!env.DATABASE_URL||
    env.D12_BOOTSTRAP_URL!==undefined||env.D12_MIGRATOR_URL!==undefined){
    throw new Error('Invalid restricted runtime deployment configuration');
  }
  let url;
  try{url=new URL(env.DATABASE_URL)}catch{throw new Error('Invalid restricted runtime deployment configuration')}
  if(!['postgres:','postgresql:'].includes(url.protocol)||url.username!==role||!url.password||
    !url.hostname||url.pathname.length<2||url.search||url.hash){
    throw new Error('Invalid restricted runtime deployment configuration');
  }
  return role;
}

// Require a real acquired connection before advertising readiness or starting workers.
// Core additionally checks the already-reviewed C10 inventory. Do not change grants
// or mutate legacy intents; the operator must reconcile them before enabling cutover.
export async function preflightRestrictedRuntime(database,role,inspectCutover){
  if(role===undefined)return;
  try{
    const result=await database.raw('SELECT current_user AS role, session_user AS login');
    const row=result.rows[0];
    if(row?.role!==role||row?.login!==role)throw new Error('identity');
    if(role==='d12_core_runtime'){
      if(typeof inspectCutover!=='function')throw new Error('missing cutover');
      const inventory=await inspectCutover(database);
      if(inventory.ready!==true||inventory.legacyRefunds!==0||inventory.legacyNotifications!==0)
        throw new Error('legacy cancellation inventory');
    }
  }catch{
    throw new Error('Restricted runtime preflight failed; startup blocked');
  }
}

export function readNotificationRuntimeRole(env=process.env){
  const role=env.D11_RUNTIME_ROLE;
  if(role===undefined)return undefined;
  let url;try{url=new URL(env.NOTIFICATION_DATABASE_URL)}catch{throw new Error('Invalid restricted Notification configuration')}
  if(role!=='d12_notification_runtime'||!['postgres:','postgresql:'].includes(url.protocol)||url.username!==role||!url.password||!url.hostname||!['/cinema_notification','/cinema_notification_test'].includes(url.pathname)||url.search||url.hash||env.D11_DB_PASSWORD!==undefined||env.D12_BOOTSTRAP_URL!==undefined||env.D12_MIGRATOR_URL!==undefined)throw new Error('Invalid restricted Notification configuration');
  return role;
}
