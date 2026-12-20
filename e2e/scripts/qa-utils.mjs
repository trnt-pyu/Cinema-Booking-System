import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
export const services=Object.freeze(['db','notification-db','mailpit','backend','payment-service','notification-service','frontend']);
export const setupServices=Object.freeze(['demo-secrets','bootstrap']);
const diagnosticServices=[...services,...setupServices];
const composeLogLine=new RegExp('^\\s*('+diagnosticServices.join('|')+')(?:-\\d+)?\\s*\\|\\s*(.*)$');
export async function choosePorts(count){
  const servers=[];
  try{
    for(let i=0;i<count;i++){
      const s=createServer();servers.push(s);
      await new Promise((ok,no)=>{s.once('error',no);s.listen(0,'127.0.0.1',ok)});
    }
    return servers.map(s=>s.address().port);
  }finally{await Promise.all(servers.filter(s=>s.listening).map(s=>new Promise(ok=>s.close(ok))))}
}
const events=new Set(['server_started','payment_server_started','notification_started','notification_startup_failed','server_startup_failed','payment_reconciliation_startup_failure','payment_reconciliation_failure','notification_db_error','db_error','notification_smtp_accepted','notification_delivery_unconfirmed','request_failed','payment_request_failed','http_request']);
// Fixed event/status counters only. No raw log text or arbitrary field values.
export function sanitizeLogs(raw){
  const result=Object.fromEntries(diagnosticServices.map(s=>[s,{lines:0,events:{},httpStatus:{},unparsed:0}]));
  for(const line of raw.split(/\r?\n/)){
    const m=line.match(composeLogLine);
    if(!m)continue;
    const row=result[m[1]];row.lines++;
    try{
      const x=JSON.parse(m[2]);
      if(!events.has(x.event)){row.unparsed++;continue}
      row.events[x.event]=(row.events[x.event]||0)+1;
      if(x.event==='http_request'&&Number.isInteger(x.statusCode)&&x.statusCode>=100&&x.statusCode<=599)row.httpStatus[x.statusCode]=(row.httpStatus[x.statusCode]||0)+1;
    }catch{row.unparsed++}
  }
  return result;
}
// Return fixed reason codes, never raw Git errors or dirty filenames.
export async function inspectQaGit(readGit){
  let reason='GIT_REVISION_UNAVAILABLE';
  try{
    const head=await readGit(['rev-parse','HEAD']),tree=await readGit(['rev-parse','HEAD^{tree}']);
    if(!/^[a-f0-9]{40}$/.test(head)||!/^[a-f0-9]{40}$/.test(tree))return {reason:'GIT_REVISION_INVALID'};
    reason='GIT_STATUS_UNAVAILABLE';
    const clean=!(await readGit(['status','--porcelain','--untracked-files=normal']));
    return {git:{head,tree,node:process.version,clean},reason:clean?null:'DIRTY_WORKTREE'};
  }catch{return {reason}}
}
export function execute(command,args,{cwd,env,signal,timeout=300000,inherit=false}={}){
  return new Promise(resolve=>{
    if(signal?.aborted){resolve({status:1,stdout:'',stderr:'',aborted:true});return}
    const child=spawn(command,args,{cwd,env,detached:process.platform!=='win32',stdio:inherit?['ignore','inherit','inherit']:['ignore','pipe','pipe']});
    let stdout='',stderr='',terminated=false,settled=false,killTimer;
    const cap=2*1024*1024;
    // Stream decoding preserves UTF-8 characters across Buffer chunks.
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data',v=>{stdout=(stdout+v).slice(-cap)});
    child.stderr?.on('data',v=>{stderr=(stderr+v).slice(-cap)});
    const kill=sig=>{try{if(process.platform==='win32')child.kill(sig);else process.kill(-child.pid,sig)}catch{/* exited */}};
    const stop=()=>{if(terminated)return;terminated=true;kill('SIGTERM');killTimer=setTimeout(()=>kill('SIGKILL'),5000)};
    const timer=setTimeout(stop,timeout);
    const finish=code=>{if(settled)return;settled=true;clearTimeout(timer);clearTimeout(killTimer);signal?.removeEventListener('abort',stop);resolve({status:terminated?1:(code??1),stdout,stderr,aborted:terminated})};
    child.once('error',()=>finish(1));child.once('close',finish);
    signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();
  });
}
