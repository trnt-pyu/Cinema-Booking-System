// GitHub Actions service containers only. Source is read-only for this exercise.
// Restore into a new database; runner owns the disposable service lifecycle.
// Never publish dump bytes, connection credentials, query results or driver errors.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const profiles=Object.freeze({
  notification:{source:'cinema_notification_test',target:'cinema_notification_restore_qa',user:'notification_test',owner:'notification_test'},
  roles:{source:'cinema_test',target:'cinema_role_restore_qa',user:'d12_bootstrap',owner:'d12_migrator'},
});
let stage='guard';
try{
  const mode=process.argv[2], profile=Object.hasOwn(profiles,mode)?profiles[mode]:null;
  const id=process.env.D11_D12_RESTORE_CONTAINER;
  assert.ok(profile&&process.env.CI==='true'&&process.env.GITHUB_ACTIONS==='true'&&
    typeof id==='string'&&/^[a-f0-9]{64}$/.test(id),'Dedicated CI service required');
  const run=(args,input)=>{
    const result=spawnSync('docker',args,{input,timeout:120000,maxBuffer:32*1024*1024});
    if(result.status!==0||result.error)throw new Error('Isolated restore command failed');
    return result.stdout;
  };
  const inspect=JSON.parse(run(['inspect',id]).toString('utf8'))[0];
  assert.equal(inspect.Config.Image,'postgres:17-alpine');
  assert.equal(inspect.State.Running,true);
  const envNames=new Map(inspect.Config.Env.map(x=>{const pos=x.indexOf('=');return [x.slice(0,pos),x.slice(pos+1)]}));
  assert.equal(envNames.get('POSTGRES_DB'),profile.source);
  assert.equal(envNames.get('POSTGRES_USER'),profile.user);
  const exec=(args,input)=>run(['exec',...(input===undefined?[]:['-i']),id,...args],input);
  const sql=(database,statement)=>exec(['psql','-X','-qAt','--no-password','-v','ON_ERROR_STOP=1','-U',profile.user,'-d',database,'-c',statement]).toString('utf8').trim();
  assert.equal(sql(profile.source,"SELECT current_database() || ':' || current_user"),profile.source+':'+profile.user);
  assert.equal(sql(profile.source,"SELECT count(*) FROM pg_database WHERE datname IN ('cinema_notification_restore_qa','cinema_role_restore_qa')"),'0');
  const tableList=database=>sql(database,"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename").split('\n').filter(Boolean);
  const sourceTables=tableList(profile.source);
  assert.ok(sourceTables.length>0&&sourceTables.every(x=>/^[a-z][a-z0-9_]*$/.test(x)));
  if(mode==='notification')assert.deepEqual(sourceTables,['notification_receipts']);
  else {
    assert.ok(sourceTables.includes('knex_migrations')&&sourceTables.includes('users')&&sourceTables.includes('payments'));
    assert.equal(sql(profile.source,"SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname=current_database()"),profile.owner);
  }
  const snapshot=database=>{
    const tables=tableList(database);
    const data=tables.map(name=>{
      // Names originate in the isolated catalog and must match the narrow identifier grammar.
      assert.ok(/^[a-z][a-z0-9_]*$/.test(name));
      return [name,sql(database,'SELECT count(*)::text || chr(58) || md5(coalesce(string_agg(row_json,chr(10) ORDER BY row_json),\'\')) FROM (SELECT to_jsonb(t)::text AS row_json FROM public."'+name+'" t) rows')];
    });
    const structure=sql(database,`
      SELECT coalesce(jsonb_agg(fact ORDER BY fact),'[]'::jsonb)::text FROM (
        SELECT jsonb_build_array('relation',c.relname,c.relkind,pg_get_userbyid(c.relowner))::text fact
          FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S','i','I')
        UNION ALL
        SELECT jsonb_build_array('constraint',c.relname,k.conname,pg_get_constraintdef(k.oid),k.contype,k.convalidated,k.condeferrable,k.condeferred)::text
          FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
        UNION ALL
        SELECT jsonb_build_array('column',c.relname,a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,pg_get_expr(d.adbin,d.adrelid))::text
          FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
          WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped
        UNION ALL
        SELECT jsonb_build_array('index',tablename,indexname,indexdef)::text FROM pg_indexes WHERE schemaname='public'
      ) facts`);
    const acl=mode==='roles'?sql(database,`
      WITH runtime(role) AS (VALUES ('d12_core_runtime'::name),('d12_payment_runtime'::name)),
      rels AS (SELECT c.oid,c.relname,c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S')),
      facts(fact) AS (
        SELECT jsonb_build_array('table',c.relname,r.role,p.priv,has_table_privilege(r.role,c.oid,p.priv))::text FROM rels c CROSS JOIN runtime r CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER')) p(priv) WHERE c.relkind<>'S'
        UNION ALL SELECT jsonb_build_array('column',c.relname,a.attname,r.role,p.priv,has_column_privilege(r.role,c.oid,a.attnum,p.priv))::text FROM rels c JOIN pg_attribute a ON a.attrelid=c.oid CROSS JOIN runtime r CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) p(priv) WHERE c.relkind<>'S' AND a.attnum>0 AND NOT a.attisdropped
        UNION ALL SELECT jsonb_build_array('sequence',c.relname,r.role,p.priv,has_sequence_privilege(r.role,c.oid,p.priv))::text FROM rels c CROSS JOIN runtime r CROSS JOIN (VALUES ('USAGE'),('SELECT'),('UPDATE')) p(priv) WHERE c.relkind='S'
        UNION ALL SELECT jsonb_build_array('database',r.role,p.priv,has_database_privilege(r.role,current_database(),p.priv))::text FROM runtime r CROSS JOIN (VALUES ('CONNECT'),('CREATE'),('TEMP')) p(priv)
        UNION ALL SELECT jsonb_build_array('schema',r.role,p.priv,has_schema_privilege(r.role,'public'::name,p.priv))::text FROM runtime r CROSS JOIN (VALUES ('USAGE'),('CREATE')) p(priv)
        UNION ALL SELECT jsonb_build_array('database-owner',pg_get_userbyid(datdba))::text FROM pg_database WHERE datname=current_database()
        UNION ALL SELECT jsonb_build_array('schema-owner',pg_get_userbyid(nspowner))::text FROM pg_namespace WHERE nspname='public'
      ) SELECT jsonb_agg(fact ORDER BY fact)::text FROM facts`):null;
    return {data,structure,acl};
  };
  stage='source snapshot';
  const before=snapshot(profile.source);
  // Require meaningful non-empty data, not an empty-schema-only exercise.
  const required=mode==='notification'?'notification_receipts':'knex_migrations';
  assert.ok(before.data.some(([name,value])=>name===required&&/^[1-9][0-9]*:[a-f0-9]{32}$/.test(value)));
  if(mode==='notification'){
    const statuses=sql(profile.source,"SELECT string_agg(DISTINCT status,',' ORDER BY status) FROM public.notification_receipts");
    assert.equal(statuses,'processing,sent,unknown');
  }
  stage='backup and isolated restore';
  const dump=exec(['pg_dump','--no-password','-U',profile.user,'--format=custom',profile.source]);
  assert.ok(dump.length>0);
  exec(['createdb','--no-password','-U',profile.user,'-O',profile.owner,profile.target]);
  if(mode==='roles'){
    // A data dump without --create does not recreate database-level ACLs.
    // Explicitly reprovision the reviewed boundary, then compare effective privileges.
    sql(profile.target,'REVOKE ALL ON DATABASE cinema_role_restore_qa FROM PUBLIC; GRANT CONNECT ON DATABASE cinema_role_restore_qa TO d12_core_runtime,d12_payment_runtime; ALTER SCHEMA public OWNER TO d12_migrator; REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO d12_core_runtime,d12_payment_runtime;');
  }
  exec(['pg_restore','--no-password','-U',profile.user,'--exit-on-error','--dbname='+profile.target],dump);
  stage='compare';
  const after=snapshot(profile.target);
  // Report only mismatch categories/counts, not raw data, digests or catalog definitions.
  // pg_dump/pg_restore can distribute a varchar-array -> text-array cast to
  // each element. Canonicalize ONLY this exact CHECK shape and simple literals.
  // Preserve the column, operator, literal values/order, and all other facts.
  const reviewedCompositeChecks=new Set([
    'booking_cancellation_intents.booking_cancellation_intents_notification_status_check',
    'booking_cancellation_intents.c10_owned_binding_check',
    'payment_cancellation_reservations.payment_cancellation_reservations_state_check',
  ]);
  function normalizeConstraint(definition,name){
    if(reviewedCompositeChecks.has(name)){
      // These exact merged C10 constraints embed the same cast inside a larger
      // expression. Preserve ALL surrounding predicates and literal values.
      return definition.replace(/ANY \(\(ARRAY\[('(?:[a-zA-Z0-9_-]+)'::character varying(?:, '[a-zA-Z0-9_-]+'::character varying)*)\]\)::text\[\]\)/g,
        (_match,literals)=>'ANY (ARRAY['+literals.split(', ').map(value=>'('+value+')::text').join(', ')+'])');
    }
    const source=/^CHECK \(\(\(([a-z][a-z0-9_]*)\)::text = ANY \(\(ARRAY\[('(?:[a-zA-Z0-9_-]+)'::character varying(?:, '[a-zA-Z0-9_-]+'::character varying)*)\]\)::text\[\]\)\)\)$/;
    const match=source.exec(definition);
    if(!match)return definition;
    const values=match[2].split(', ').map(literal=>'('+literal+')::text').join(', ');
    return 'CHECK ((('+match[1]+')::text = ANY (ARRAY['+values+'])))';
  }
  const castArray="CHECK (((status)::text = ANY ((ARRAY['sent'::character varying, 'unknown'::character varying])::text[])))";
  const castElements="CHECK (((status)::text = ANY (ARRAY[('sent'::character varying)::text, ('unknown'::character varying)::text])))";
  assert.equal(normalizeConstraint(castArray),castElements,'Known equivalent PostgreSQL cast rendering');
  assert.notEqual(normalizeConstraint(castArray.replace("'unknown'","'processing'")),castElements);
  assert.notEqual(normalizeConstraint(castArray.replace('status','role')),castElements);
  assert.notEqual(normalizeConstraint(castArray.replace(' = ANY ',' <> ANY ')),castElements);
  const compositeName='booking_cancellation_intents.c10_owned_binding_check';
  const compositeSource=castArray.replace('CHECK (','CHECK ((payment_owned AND ').replace(/\)$/, '))');
  const compositeTarget=castElements.replace('CHECK (','CHECK ((payment_owned AND ').replace(/\)$/, '))');
  assert.equal(normalizeConstraint(compositeSource,compositeName),compositeTarget);
  assert.notEqual(normalizeConstraint(compositeSource.replace('payment_owned','NOT payment_owned'),compositeName),compositeTarget);
  assert.notEqual(normalizeConstraint(compositeSource.replace("'unknown'","'processing'"),compositeName),compositeTarget);
  assert.notEqual(normalizeConstraint(compositeSource,'unreviewed.constraint'),compositeTarget);
  const facts=value=>value===null?[]:JSON.parse(value).map(row=>{
    const fact=JSON.parse(row);
    if(fact[0]==='constraint')fact[3]=normalizeConstraint(fact[3],fact[1]+'.'+fact[2]);
    return fact;
  });
  const compare=(label,left,right)=>{
    const data=JSON.stringify(left.data)===JSON.stringify(right.data);
    const categories=value=>{
      const out={};
      for(const fact of facts(value)){
        const type=fact[0];
        (out[type]??=[]).push(JSON.stringify(fact));
      }
      for(const group of Object.values(out))group.sort();
      return out;
    };
    const changed=(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(key=>JSON.stringify(a[key]??[])!==JSON.stringify(b[key]??[]));
    const schemaChanges=changed(categories(left.structure),categories(right.structure));
    const aclChanges=changed(categories(left.acl),categories(right.acl));
    if(!data||schemaChanges.length||aclChanges.length){
      console.log(JSON.stringify({comparison:label,dataParity:data,schemaMismatchCategories:schemaChanges,aclMismatchCategories:aclChanges}));
      // This is a synthetic, isolated schema only. Constraint names/definitions
      // are DDL, not row data. Bound output to approved catalog text.
      if(schemaChanges.includes('constraint')){
        const collect=value=>new Map(facts(value).filter(f=>f[0]==='constraint').map(f=>[f[1]+'.'+f[2],f[3]]));
        const a=collect(left.structure),b=collect(right.structure);
        const names=[...new Set([...a.keys(),...b.keys()])].filter(k=>a.get(k)!==b.get(k));
        const safe=value=>typeof value==='string'&&value.length<=1600&&/^[\x20-\x7e]+$/.test(value)?value:null;
        console.log(JSON.stringify({constraintDifferences:names.slice(0,8).filter(k=>/^[a-zA-Z0-9_.]+$/.test(k)).map(k=>({name:k,source:safe(a.get(k)),restored:safe(b.get(k))}))}));
      }
      throw new Error('Isolated restore parity mismatch');
    }
  };
  compare('restored target',before,after);
  compare('source unchanged',before,snapshot(profile.source));
  const report={scope:'disposable CI PostgreSQL 17 same-cluster logical restore',mode,tableCount:sourceTables.length,
    schemaParity:true,dataParity:true,roleAclParity:mode==='roles'?true:null,sourceUnchanged:true,
    rawDumpPublished:false,productionRestore:false,result:'PASS'};
  mkdirSync('restore-evidence',{recursive:true});
  writeFileSync('restore-evidence/'+mode+'.json',JSON.stringify(report,null,2)+'\n');
  console.log('PASS '+mode+' isolated logical restore: schema/data'+(mode==='roles'?'/ownership/effective ACL':'')+' parity; source unchanged');
}catch{
  console.error('Isolated restore QA failed at '+stage);
  process.exitCode=1;
}
