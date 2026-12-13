// Invoked only by the disposable restricted Compose QA harness. Never run against a deployed service.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

export async function runPublicAuthQa({ env, admin, compose, notificationSql, note }) {
  assert.ok(process.env.CI === 'true' && process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted');
  const origin = 'http://localhost:' + env.FRONTEND_PORT;
  const core = 'http://127.0.0.1:' + env.BACKEND_PORT + '/api/v1';
  const mailbox = 'http://127.0.0.1:' + env.D11_MAILPIT_PORT + '/api/v1/';
  const address = () => 'd11-auth-' + randomUUID() + '@example.invalid';
  const password = () => 'Qa1!' + randomBytes(24).toString('hex');
  const email = address(), oldPassword = password(), newPassword = password(), ids = [];
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  async function post(path, body, expected, bearer) {
    const spoof = randomUUID();
    const res = await fetch(core + path, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Request-Id': spoof,
        ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}) },
      body: JSON.stringify(body),
    });
    assert.ok(res.status === expected, 'Unexpected Auth HTTP status: ' + path);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const id = res.headers.get('x-request-id');
    assert.ok(uuid.test(id) && id !== spoof, 'Request ID must be local');
    return { id, body: await res.json() };
  }
  async function getMail(path) {
    const res = await fetch(mailbox + path, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    assert.ok(res.ok, 'Mailpit query failed');
    return res.json();
  }
  async function messages(to) {
    return ((await getMail('messages')).messages || []).filter(m => m.To?.some(a => a.Address === to));
  }
  async function waitFor(read, predicate, label) {
    for (let i = 0; i < 60; i += 1) {
      const value = await read();
      if (predicate(value)) return value;
      await sleep(250);
    }
    throw Error(label);
  }
  async function mail(to, prefix, count = 1) {
    const rows = await waitFor(() => messages(to), a => a.filter(m => m.Subject?.startsWith(prefix)).length >= count, 'Expected mail did not arrive');
    const selected = rows.filter(m => m.Subject?.startsWith(prefix));
    assert.equal(selected.length, count, 'Duplicate email');
    return getMail('message/' + encodeURIComponent(selected[0].ID));
  }
  const user = async to => (await admin.query('SELECT id,email_verified,password_hash FROM users WHERE email=$1', [to])).rows[0];
  async function live(table, uid) {
    assert.ok(['email_verification_tokens', 'password_reset_tokens'].includes(table));
    return (await admin.query('SELECT id,used,expires_at FROM '+table+' WHERE user_id=$1 AND used=false', [uid])).rows;
  }
  function receipt(eventId) {
    assert.ok(uuid.test(eventId));
    assert.equal(notificationSql("SELECT status FROM notification_receipts WHERE source='core-service' AND event_id='"+eventId+"';"), 'sent');
  }
  function otp(message) {
    const match = message.Text?.match(/Mã xác minh của bạn: (\d{6})/u);
    assert.ok(match, 'OTP email format');
    return match[1];
  }

  const registered = await post('/auth/register', {email, password:oldPassword}, 202);
  ids.push(registered.id);
  const verifiedUser = await user(email);
  assert.ok(verifiedUser && !verifiedUser.email_verified, 'Registration committed');
  const codes = await live('email_verification_tokens', verifiedUser.id);
  assert.equal(codes.length, 1);
  receipt(codes[0].id);
  const code = otp(await mail(email, 'Mã xác minh'));
  assert.ok(!JSON.stringify(registered.body).includes(code), 'OTP in response');
  await post('/auth/verify-email', {email,password:oldPassword,code}, 200);
  assert.ok((await user(email)).email_verified);
  assert.equal((await live('email_verification_tokens',verifiedUser.id)).length, 0);

  // One fresh registration plus four re-registrations stays within the existing edge quota of five.
  for (let i=0; i<4; i+=1) {
    const same = await post('/auth/register', {email,password:password()}, 202);
    assert.deepEqual(same.body, registered.body, 'Registration enumeration response');
    if (i<3) ids.push(same.id);
  }
  await mail(email, 'Email này đã có tài khoản', 3);
  assert.equal((await messages(email)).length, 4);
  assert.ok((await user(email)).password_hash === verifiedUser.password_hash, 'Existing verified password changed');

  // Real receiver outage on an already verified account: reset remains neutral and
  // ambiguous delivery keeps the committed token. Restart Core before the next
  // registration scenario to reset the in-memory edge quotas; never retry blindly.
  compose('stop','--timeout','45','notification-service');
  const failed = await post('/auth/forgot-password',{email},202);
  const missing = await post('/auth/forgot-password',{email:address()},202);
  assert.deepEqual(failed.body,missing.body);
  const pending = await live('password_reset_tokens', verifiedUser.id);
  assert.equal(pending.length,1,'Ambiguous reset must preserve committed token');
  await sleep(1000);
  assert.equal((await messages(email)).length,4,'Unexpected email during receiver outage');
  assert.equal(notificationSql("SELECT count(*) FROM notification_receipts WHERE event_id='"+pending[0].id+"';"),'0');
  compose('up','-d','--wait','--wait-timeout','120','notification-service');
  // Advance only synthetic fixture timestamps to cross the reset cooldown, not real time or production data.
  await admin.query("UPDATE password_reset_tokens SET created_at=now()-interval '61 seconds' WHERE id=$1",[pending[0].id]);
  const reset = await post('/auth/forgot-password',{email},202);
  ids.push(reset.id);
  const resetMail = await mail(email,'Đặt lại mật khẩu');
  const token = resetMail.Text?.match(/#token=([A-Za-z0-9_-]{43})/)?.[1];
  assert.ok(token && resetMail.Text.includes(origin+'/reset-password#token='+token),'Trusted reset URL');
  const resetRows = await waitFor(() => live('password_reset_tokens',verifiedUser.id), a => a.length===1&&a[0].id!==pending[0].id,'Reset settlement');
  receipt(resetRows[0].id);
  await post('/auth/reset-password',{token,password:newPassword},200);
  await post('/auth/reset-password',{token,password:password()},400);
  await post('/auth/login',{email,password:oldPassword},401);
  const login = await post('/auth/login',{email,password:newPassword},200);
  assert.ok(typeof login.body.data?.accessToken==='string');

  // Synthetic, isolated admin fixture only; no real admin credential or role is changed.
  const adminEmail=address(), staffEmail=address(), staffPassword=password();
  await admin.query("INSERT INTO users(email,password_hash,role,email_verified) SELECT $1,password_hash,'admin',true FROM users WHERE id=$2",[adminEmail,verifiedUser.id]);
  const adminLogin=await post('/auth/login',{email:adminEmail,password:newPassword},200);
  const bearer=adminLogin.body.data.accessToken;
  const staff=await post('/admin/users',{email:staffEmail,password:staffPassword,cinemaIds:[]},201,bearer);
  ids.push(staff.id);
  const staffId=staff.body.data.userId;
  assert.ok(uuid.test(staffId));
  const oldCode=otp(await mail(staffEmail,'Mã xác minh'));
  await post('/admin/users/'+staffId+'/resend-verification',{},403,login.body.data.accessToken);
  const resend=await post('/admin/users/'+staffId+'/resend-verification',{},202,bearer);
  ids.push(resend.id);
  const staffRows=await waitFor(()=>messages(staffEmail),a=>a.length===2,'Staff resend mail');
  const staffMessages=await Promise.all(staffRows.map(m=>getMail('message/'+encodeURIComponent(m.ID))));
  const replacement=staffMessages.map(otp).find(c=>c!==oldCode);
  assert.ok(replacement,'Resend must issue a new code');
  const staffLive=await live('email_verification_tokens',staffId);
  assert.equal(staffLive.length,1);
  receipt(staffLive[0].id);
  await post('/auth/verify-email',{email:staffEmail,password:staffPassword,code:oldCode},400);
  await post('/auth/verify-email',{email:staffEmail,password:staffPassword,code:replacement},200);

  // Logs are consumed in memory; no raw log, mail, token or credential is emitted.
  const raw=compose('logs','--no-color','--no-log-prefix','notification-service');
  const records=raw.split('\n').flatMap(line=>{try{return [JSON.parse(line)]}catch{return []}});
  assert.ok(ids.every(id=>records.some(r=>r.event==='http_request'&&r.parentReqId===id&&r.statusCode===202)), 'Authenticated cross-service correlation missing');
  for(const sensitive of [email,staffEmail,oldPassword,newPassword,staffPassword,token,login.body.data.accessToken,bearer]){
    assert.ok(!raw.includes(sensitive),'Sensitive value in Notification logs');
  }
  note('Public Auth HTTP through actual restricted Core and Notification/Mailpit: OTP, reset, account-exists, privileged resend, outage/restart, receipt IDs and verified correlation');
}
