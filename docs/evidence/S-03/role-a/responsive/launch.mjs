import {generateKeyPairSync} from 'node:crypto';
import {spawn} from 'node:child_process';
const key=()=>{const p=generateKeyPairSync('ed25519');return {priv:p.privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),pub:p.publicKey.export({type:'spki',format:'der'}).toString('base64')}};
const c=key(),p=key();
const common={...process.env,DATABASE_URL:'postgres://cbs_s03r:synthetic_local_only@127.0.0.1:55440/cbs_s03r',AUTH_JWT_SECRET:'synthetic_jwt_secret_12345678901234567890',BOOKING_ACCESS_TOKEN_SECRET:'synthetic_booking_12345678901234567890',TICKET_LOOKUP_SECRET:'synthetic_ticket_12345678901234567890',D12_CORE_PUBLIC_KEY:c.pub,D12_PAYMENT_PUBLIC_KEY:p.pub};
const children=[spawn(process.execPath,['src/server.js'],{cwd:'backend',env:{...common,PORT:'3050',D12_CORE_PRIVATE_KEY:c.priv},stdio:'inherit'}),spawn(process.execPath,['src/payment-server.js'],{cwd:'backend',env:{...common,PORT:'3051',D12_PAYMENT_PRIVATE_KEY:p.priv},stdio:'inherit'})];
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{for(const child of children)child.kill('SIGTERM')});
