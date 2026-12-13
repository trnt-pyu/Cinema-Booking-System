// Called only by the isolated D12 role QA after migrations, grants and negative SQL.
// Real entrypoints, not mocked service apps. No business fixtures or production operations.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { runAuthHttpsQa } from './d12-auth-https-qa.mjs';

const secret=()=>randomBytes(32).toString('hex');
const privateKey=pair=>pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64');
const publicKey=pair=>pair.publicKey.export({format:'der',type:'spki'}).toString('base64');
const validPort=port=>Number.isInteger(port)&&port>0&&port<=65535;
async function ports(){
  const sockets=[];
  try{
    for(let i=0;i<4;i++){
      const socket=createServer();
      sockets.push(socket);
      await new Promise((resolve,reject)=>{socket.once('error',reject);socket.listen(0,'127.0.0.1',resolve)});
    }
    return sockets.map(socket=>socket.address().port);
  }finally{
    await Promise.all(sockets.map(socket=>new Promise(resolve=>socket.close(()=>resolve()))));
  }
}
function start(root,entry,env){
  const child=spawn(process.execPath,[entry],{cwd:root,env,stdio:['ignore','pipe','pipe']});
  let output='',overflow=false;
  const collect=chunk=>{
    if(output.length+chunk.length>1024*1024){overflow=true;return}
    output+=chunk.toString('utf8');
  };
  child.stdout.on('data',collect);child.stderr.on('data',collect);
  const closed=new Promise(resolve=>{
    child.once('error',()=>resolve({code:null,signal:null}));
    child.once('close',(code,signal)=>resolve({code,signal}));
  });
  return {child,closed,output:()=>output,overflow:()=>overflow};
}
async function waitClosed(proc,ms){
  const closed=await Promise.race([proc.closed,sleep(ms,null,{ref:false})]);
  if(!closed)throw new Error('Restricted process exit timeout');
  return closed;
}
async function waitReady(proc,port){
  const deadline=Date.now()+25000;
  while(Date.now()<deadline){
    if(proc.child.exitCode!==null||proc.child.signalCode!==null)throw new Error('Restricted process exited before readiness');
    try{
      const res=await fetch('http://127.0.0.1:'+port+'/api/v1/ready',{signal:AbortSignal.timeout(1500)});
      if(res.ok&&(await res.json()).status==='ready')return;
      await res.body?.cancel().catch(()=>{});
    }catch{/* bounded retry of local readiness only */}
    await sleep(150);
  }
  throw new Error('Restricted process readiness timeout');
}
async function stop(proc){
  proc.child.kill('SIGTERM');
  const result=await waitClosed(proc,45000);
  assert.ok(result.code===0&&result.signal===null,'Expected clean SIGTERM exit');
}
export async function runRestrictedProcessQa({root,admin,credentials}){
  assert.ok(process.env.CI==='true'&&process.env.D12_ROLE_QA==='1');
  const notificationUrl=new URL(process.env.D12_PROCESS_NOTIFICATION_TEST_URL);
  const c10Url=new URL(process.env.D12_NOTIFICATION_TEST_URL);
  const smtpPort=Number(process.env.D12_PROCESS_MAILPIT_SMTP_PORT);
  const mailpitPort=Number(process.env.D12_PROCESS_MAILPIT_HTTP_PORT);
  // Preserve the original C10 suite's empty schema/mailbox precondition.
  assert.ok(notificationUrl.port!==c10Url.port&&smtpPort!==Number(process.env.MAILPIT_SMTP_PORT)&&
    mailpitPort!==Number(process.env.MAILPIT_HTTP_PORT),'Separate process smoke services required');
  assert.ok(notificationUrl.protocol==='postgres:'&&notificationUrl.hostname==='127.0.0.1'&&
    notificationUrl.pathname==='/cinema_notification_test'&&notificationUrl.username==='notification_test'&&
    !notificationUrl.search&&!notificationUrl.hash&&validPort(smtpPort)&&validPort(mailpitPort));
  for(const [kind,name] of [['core','d12_core_runtime'],['payment','d12_payment_runtime']]){
    const u=new URL(credentials[kind].url);
    assert.ok(u.hostname==='127.0.0.1'&&u.pathname==='/cinema_test'&&u.username===name);
  }
  const receiptDb=new pg.Client({connectionString:notificationUrl.href,statement_timeout:5000});
  await receiptDb.connect();
  try{
    assert.equal((await receiptDb.query("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'")).rows[0].n,0,'Fresh process Notification database required');
    await receiptDb.query(await readFile(new URL('../../deploy/notification/init.sql',import.meta.url),'utf8'));
    assert.equal((await receiptDb.query('SELECT count(*)::int AS n FROM public.notification_receipts')).rows[0].n,0);
  }finally{await receiptDb.end()}
  const [corePort,paymentPort,notificationPort,tlsPort]=await ports();
  assert.equal(new Set([corePort,paymentPort,notificationPort,tlsPort]).size,4);
  const corePair=generateKeyPairSync('ed25519'),paymentPair=generateKeyPairSync('ed25519');
  const corePriv=privateKey(corePair),paymentPriv=privateKey(paymentPair);
  const api=secret(),hmac=secret(),d11Api=secret(),d11Hmac=secret(),receipt=secret(),jwt=secret(),booking=secret(),lookup=secret(),passwordPepper=secret(),verificationPepper=secret();
  const common={PATH:process.env.PATH,NODE_ENV:'development',DOTENV_CONFIG_PATH:'/dev/null'};
  const business={...common,AUTH_JWT_SECRET:jwt,BOOKING_ACCESS_TOKEN_SECRET:booking,INTERNAL_API_KEY:api,
    INTERNAL_HMAC_SECRET:hmac,C10_PAYMENT_OWNERSHIP_ENABLED:'true',DB_STATEMENT_TIMEOUT_MS:'10000',
    FRONTEND_ORIGIN:'https://127.0.0.1:'+tlsPort,D09_PROXY_MODE:'direct',PAYMENT_SIMULATOR_ENABLED:'true'};
  const coreEnv={...business,PORT:String(corePort),DATABASE_URL:credentials.core.url,D12_RUNTIME_ROLE:'d12_core_runtime',
    D12_CORE_PRIVATE_KEY:corePriv,D12_PAYMENT_PUBLIC_KEY:publicKey(paymentPair),TICKET_LOOKUP_SECRET:lookup,
    PAYMENT_SERVICE_URL:'http://127.0.0.1:'+paymentPort,D11_NOTIFICATION_URL:'http://127.0.0.1:'+notificationPort,
    D11_INTERNAL_API_KEY:d11Api,D11_INTERNAL_HMAC_SECRET:d11Hmac,
    AUTH_PASSWORD_PEPPER:passwordPepper,AUTH_VERIFICATION_PEPPER:verificationPepper,AUTH_PASSWORD_HASH_READ:'dual',AUTH_PASSWORD_HASH_WRITE:'bcrypt'};
  const paymentEnv={...business,PORT:String(paymentPort),DATABASE_URL:credentials.payment.url,D12_RUNTIME_ROLE:'d12_payment_runtime',
    D12_PAYMENT_PRIVATE_KEY:paymentPriv,D12_CORE_PUBLIC_KEY:publicKey(corePair),CORE_SERVICE_URL:'http://127.0.0.1:'+corePort};
  const notificationEnv={...common,PORT:String(notificationPort),NOTIFICATION_DATABASE_URL:notificationUrl.href,
    D12_CORE_PUBLIC_KEY:publicKey(corePair),D11_INTERNAL_API_KEY:d11Api,D11_INTERNAL_HMAC_SECRET:d11Hmac,D11_RECEIPT_SECRET:receipt,
    SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtpPort),SMTP_FROM:'sandbox@example.invalid',SMTP_SECURE:'false'};
  const secrets=[...Object.values(credentials).flatMap(x=>[x.url,x.password]),notificationUrl.href,notificationUrl.password,
    corePriv,paymentPriv,api,hmac,d11Api,d11Hmac,receipt,jwt,booking,lookup,passwordPepper,verificationPepper].filter(Boolean);
  const processes=[];
  const launch=(entry,env)=>{const p=start(root,entry,env);processes.push(p);return p};
  try{
    const mismatched=launch('src/server.js',{...coreEnv,D12_RUNTIME_ROLE:'d12_payment_runtime',DATABASE_URL:credentials.payment.url});
    assert.equal((await waitClosed(mismatched,15000)).code,1,'Core must reject the Payment identity');
    const disabled=launch('src/server.js',{...coreEnv,C10_PAYMENT_OWNERSHIP_ENABLED:'false'});
    assert.equal((await waitClosed(disabled,15000)).code,1,'Restricted runtime must reject legacy C10 mode');
    const noRest={...coreEnv};
    delete noRest.D11_NOTIFICATION_URL;delete noRest.D11_INTERNAL_API_KEY;delete noRest.D11_INTERNAL_HMAC_SECRET;
    const fallback=launch('src/server.js',noRest);
    assert.equal((await waitClosed(fallback,15000)).code,1,'Restricted Core must not fall back to cancellation SMTP');
    for(const patch of [{AUTH_PASSWORD_PEPPER:''},{AUTH_PASSWORD_HASH_READ:'legacy'},{AUTH_PASSWORD_PEPPER:d11Hmac}]){
      const bad=launch('src/server.js',{...coreEnv,...patch});
      assert.equal((await waitClosed(bad,15000)).code,1,'Restricted Core must reject invalid A16 password configuration');
    }
    const leaked=launch('src/payment-server.js',{...paymentEnv,AUTH_PASSWORD_PEPPER:passwordPepper});
    assert.equal((await waitClosed(leaked,15000)).code,1,'Restricted Payment must reject Core password pepper');
    const notification=launch('src/notification-server.js',notificationEnv);
    await waitReady(notification,notificationPort);
    const core=launch('src/server.js',coreEnv);
    await waitReady(core,corePort);
    const payment=launch('src/payment-server.js',paymentEnv);
    await waitReady(payment,paymentPort);
    const activity=await admin.query("SELECT DISTINCT usename,application_name FROM pg_stat_activity WHERE application_name IN ('d12_core_runtime','d12_payment_runtime')");
    assert.ok(['d12_core_runtime','d12_payment_runtime'].every(name=>activity.rows.some(row=>row.usename===name&&row.application_name===name)));
    assert.ok(activity.rows.every(row=>row.usename===row.application_name));
    const mailbox=await fetch('http://127.0.0.1:'+mailpitPort+'/api/v1/messages',{signal:AbortSignal.timeout(5000)});
    assert.ok(mailbox.ok);assert.equal((await mailbox.json()).messages?.length??0,0,'Readiness must not send email');
    await runAuthHttpsQa({admin,corePort,tlsPort});
    await stop(core);await stop(payment);await stop(notification);
    console.log('PASS restricted entrypoints: live Core/Payment identity, Notification readiness, invalid Core config denied, idle SIGTERM exit 0');
  }finally{
    // Only child processes spawned by this isolated QA. Do not affect other processes.
    for(const proc of processes){
      if(proc.child.exitCode===null&&proc.child.signalCode===null){
        proc.child.kill('SIGTERM');
        try{await waitClosed(proc,5000)}catch{proc.child.kill('SIGKILL');await waitClosed(proc,5000)}
      }
    }
    assert.ok(processes.every(p=>!p.overflow()&&!secrets.some(value=>p.output().includes(value))),'Restricted process output must be bounded and secret-free');
  }
}
