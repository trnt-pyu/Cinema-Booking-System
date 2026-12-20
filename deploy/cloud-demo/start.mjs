import { spawn,execFileSync } from 'node:child_process';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config,roles,databases } from './config.mjs';
import { bootstrap } from './bootstrap.mjs';
import { gateway } from './gateway.mjs';
import { verifyPublicBundle } from '../staging/bundle-check.mjs';
import { fileURLToPath } from 'node:url';

const children=new Set();let server,dir,stopping=false;
function stop(code){
  if(stopping)return;stopping=true;server?.close();for(const child of children)child.kill('SIGTERM');
  const deadline=setTimeout(()=>{for(const child of children)child.kill('SIGKILL');process.exit(code)},10000);
  Promise.all([...children].map(c=>new Promise(resolve=>c.once('exit',resolve)))).then(async()=>{if(dir)await rm(dir,{recursive:true,force:true});clearTimeout(deadline);process.exit(code)});
}
process.on('SIGTERM',()=>stop(0));process.on('SIGINT',()=>stop(0));
function child(cmd,args,env,quiet=false){
  const p=spawn(cmd,args,{env:{PATH:process.env.PATH,...env},stdio:quiet?'ignore':'inherit'});children.add(p);
  p.on('exit',()=>{children.delete(p);if(!stopping){console.error('D10: required process stopped');stop(1)}});
  p.on('error',()=>{children.delete(p);stop(1)});return p;
}
async function healthy(port,path='/api/v1/ready'){
  try{return (await fetch('http://127.0.0.1:'+port+path,{signal:AbortSignal.timeout(3000)})).ok}catch{return false}
}
async function waitFor(port,path){
  for(let i=0;i<90&&!stopping;i++){if(await healthy(port,path))return;await new Promise(r=>setTimeout(r,1000))}
  throw Error('D10 service readiness timeout');
}
async function main(){
  const c=config();
  await verifyPublicBundle(fileURLToPath(new URL('../staging/public',import.meta.url)),process.env);
  await verifyPublicBundle(fileURLToPath(new URL('../staging/swagger',import.meta.url)),process.env);
  console.log('D10: starting isolated demo bootstrap');
  await bootstrap(c);
  console.log('D10: database migration, seed and runtime role checks passed');
  dir=await mkdtemp(join(tmpdir(),'d10-mail-'));
  const cert=join(dir,'cert.pem'),key=join(dir,'key.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','7','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
  child('/usr/local/bin/mailpit',[],{MP_SMTP_BIND_ADDR:'127.0.0.1:1025',MP_UI_BIND_ADDR:'127.0.0.1:8025',MP_SMTP_TLS_CERT:cert,MP_SMTP_TLS_KEY:key,MP_SMTP_REQUIRE_STARTTLS:'true',MP_MAX_MESSAGES:'100',MP_DISABLE_VERSION_CHECK:'true'},true);
  await waitFor(8025,'/api/v1/messages');
  const core=c.keys('core'),payment=c.keys('payment');
  const secrets=names=>Object.fromEntries(names.map(n=>[n,c.derive(n)]));
  const common={NODE_ENV:'production',FRONTEND_ORIGIN:c.origin,D10_CLOUD_BIND_LOOPBACK:'1',NODE_OPTIONS:'--max-old-space-size=96',D09_PROXY_MODE:'trusted',D09_TRUSTED_PROXY_IPS:'127.0.0.1'};
  const shared={...common,...secrets(['AUTH_JWT_SECRET','BOOKING_ACCESS_TOKEN_SECRET','INTERNAL_API_KEY','INTERNAL_HMAC_SECRET']),C10_PAYMENT_OWNERSHIP_ENABLED:'true'};
  const notification=secrets(['D11_INTERNAL_API_KEY','D11_INTERNAL_HMAC_SECRET']);
  child(process.execPath,['src/notification-server.js'],{...common,...notification,...secrets(['D11_RECEIPT_SECRET']),PORT:'3002',D11_RUNTIME_ROLE:roles.notification,NOTIFICATION_DATABASE_URL:c.url(databases.notification,roles.notification),D12_CORE_PUBLIC_KEY:core.public,SMTP_HOST:'127.0.0.1',SMTP_PORT:'1025',SMTP_SECURE:'false',SMTP_FROM:'sandbox@cinenova-demo.example.invalid',NODE_EXTRA_CA_CERTS:cert});
  await waitFor(3002);
  child(process.execPath,['src/server.js'],{...shared,...notification,...secrets(['AUTH_PASSWORD_PEPPER','AUTH_VERIFICATION_PEPPER','TICKET_LOOKUP_SECRET']),PORT:'3000',D09_PUBLIC_AUTH_ENABLED:'true',D12_RUNTIME_ROLE:roles.core,DATABASE_URL:c.url(databases.core,roles.core),D12_CORE_PRIVATE_KEY:core.private,D12_PAYMENT_PUBLIC_KEY:payment.public,AUTH_PASSWORD_HASH_READ:'dual',AUTH_PASSWORD_HASH_WRITE:'bcrypt',PAYMENT_SERVICE_URL:'http://127.0.0.1:3001',D11_NOTIFICATION_URL:'http://127.0.0.1:3002'});
  child(process.execPath,['src/payment-server.js'],{...shared,PORT:'3001',D12_RUNTIME_ROLE:roles.payment,DATABASE_URL:c.url(databases.core,roles.payment),D12_PAYMENT_PRIVATE_KEY:payment.private,D12_CORE_PUBLIC_KEY:core.public,CORE_SERVICE_URL:'http://127.0.0.1:3000',PAYMENT_SIMULATOR_ENABLED:'true'});
  await Promise.all([waitFor(3000),waitFor(3001)]);
  const ready=async()=>!stopping&&(await Promise.all([healthy(3000),healthy(3001),healthy(3002),healthy(8025,'/api/v1/messages')])).every(Boolean);
  server=gateway(c,ready).listen(c.port,'0.0.0.0',()=>console.log('D10: restricted demo gateway ready'));
  server.on('error',()=>stop(1));
}
main().catch(()=>{console.error('D10: startup blocked; inspect configuration, DB privileges, migration and readiness');stop(1)});
