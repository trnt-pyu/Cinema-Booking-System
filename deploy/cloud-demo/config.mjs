import { createHmac, createPrivateKey, createPublicKey } from 'node:crypto';
export const roles={core:'d12_core_runtime',payment:'d12_payment_runtime',notification:'d12_notification_runtime'};
export const databases={core:'cinema_cloud_demo',notification:'cinema_notification'};
export function config(env=process.env) {
  const qa=env.RENDER===undefined && env.CI==='true' && env.D10_CLOUD_QA==='1';
  const origin=qa?'https://demo.example.invalid':'https://cinema-booking-staging.onrender.com';
  if(env.NODE_ENV!=='production'||env.D10_CLOUD_DEMO_ENABLED!=='1'||(!qa&&(env.RENDER!=='true'||env.RENDER_SERVICE_ID!=='srv-dc5c6uec6qcc738hiufg'||env.RENDER_EXTERNAL_URL!==origin))) throw Error('D10 opt-in or deployment identity rejected');
  const master=env.D10_DEMO_MASTER_KEY, access=env.D10_DEMO_ACCESS_KEY, password=env.D10_DEMO_ACCOUNT_PASSWORD;
  if(!/^[a-f0-9]{64}$/.test(master||'')||!/^[a-f0-9]{64}$/.test(access||'')||!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z0-9_-]{20,80}$/.test(password||'')||new Set([master,access,password]).size!==3) throw Error('D10 invalid demo credentials');
  let admin;try{admin=new URL(env.DATABASE_URL)}catch{throw Error('D10 invalid bootstrap URL')}
  if(!['postgres:','postgresql:'].includes(admin.protocol)||admin.username!=='cinema_staging_user'||!admin.password||admin.pathname!=='/cinema_staging'||admin.search||admin.hash||admin.hostname!==(qa?'db':'dpg-dc5bv8d6e07s73a7bh2g-a'))throw Error('D10 bootstrap database identity rejected');
  const port=Number(env.PORT||10000);
  if(!Number.isInteger(port)||port<1024||port>65535||[3000,3001,3002,1025,8025].includes(port))throw Error('D10 gateway port rejected');
  const derive=(label)=>createHmac('sha256',Buffer.from(master,'hex')).update('D10-cloud-demo/v1/'+label).digest('hex');
  function url(db,role) {const u=new URL(admin);u.pathname='/'+db;if(role){u.username=role;u.password=derive('db/'+role)}return u.href}
  function keys(service){const k=createPrivateKey({format:'der',type:'pkcs8',key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),Buffer.from(derive('ed25519/'+service),'hex')])});return {private:k.export({format:'der',type:'pkcs8'}).toString('base64'),public:createPublicKey(k).export({format:'der',type:'spki'}).toString('base64')}}
  return {origin,port,access,password,admin:admin.href,derive,url,keys,qa};
}
