// Generated credentials for the isolated local demo only. Never use in cloud/production.
// State is private to the one-shot bootstrap; each DB receives only its password file.
import {randomBytes,generateKeyPairSync,createPrivateKey,createPublicKey} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

export const statePath='/run/d13-state/state.json';
const names=['businessBootstrap','notificationBootstrap','migrator','core','payment','notification',
  'jwt','booking','lookup','passwordPepper','verificationPepper','apiKey','hmac','notificationApi','notificationHmac','receipt'];
const passwordFiles={businessBootstrap:'/run/d13-business-bootstrap/password',notificationBootstrap:'/run/d13-notification-bootstrap/password'};
const keyNames=['corePrivate','corePublic','paymentPrivate','paymentPublic'];
const secret=()=>randomBytes(32).toString('hex');
export function assertDemoMode(env=process.env){
  if(env.NODE_ENV!=='development'||env.D13_LOCAL_BOOTSTRAP!=='1')throw new Error('Local demo bootstrap only');
}
export function generateDemoState(){
  const state=Object.fromEntries(names.map(name=>[name,secret()]));
  for(const service of ['core','payment']){
    const pair=generateKeyPairSync('ed25519');
    state[service+'Private']=pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64');
    state[service+'Public']=pair.publicKey.export({format:'der',type:'spki'}).toString('base64');
  }
  return state;
}
export function validateDemoState(state){
  if(!state||Object.keys(state).sort().join(',')!==[...names,...keyNames].sort().join(',')||
    names.some(name=>typeof state[name]!=='string'||!/^[a-f0-9]{64}$/.test(state[name]))||
    new Set(names.map(name=>state[name])).size!==names.length)throw new Error('Invalid local demo state');
  for(const service of ['core','payment']){
    const a=state[service+'Private'],b=state[service+'Public'];
    if(![a,b].every(v=>typeof v==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(v)))throw new Error('Invalid local demo keys');
    const key=createPrivateKey({key:Buffer.from(a,'base64'),format:'der',type:'pkcs8'});
    if(key.asymmetricKeyType!=='ed25519'||createPublicKey(key).export({format:'der',type:'spki'}).toString('base64')!==b)
      throw new Error('Invalid local demo key pair');
  }
  if(state.corePublic===state.paymentPublic)throw new Error('Shared service signing key');
  return state;
}
export function atomicWrite(path,content,mode=0o600){
  const temporary=path+'.'+randomBytes(6).toString('hex')+'.tmp';
  writeFileSync(temporary,content,{mode,flag:'wx'});
  renameSync(temporary,path);
}
export function readDemoState(){return validateDemoState(JSON.parse(readFileSync(statePath,'utf8')))}
function initialize(){
  assertDemoMode();
  if(!existsSync(statePath)){
    // Losing the state while password volumes survive is not permission to rotate a DB.
    if(Object.values(passwordFiles).some(path=>existsSync(path)))throw new Error('Local demo credential state missing');
    atomicWrite(statePath,JSON.stringify(generateDemoState())+'\n');
  }
  const state=readDemoState();
  for(const [name,path] of Object.entries(passwordFiles)){
    if(existsSync(path)){
      if(readFileSync(path,'utf8').trim()!==state[name])throw new Error('Local DB password volume mismatch');
    }else atomicWrite(path,state[name]+'\n',0o444);
  }
  console.log('D13 local credentials initialized/reused; no credentials printed');
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  try{initialize()}catch{console.error('D13 local credential initialization rejected');process.exitCode=1}
}
