// Invoked only by the disposable restricted Compose QA harness. Never run against a deployed service.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

// Mailpit is on an internal Compose network. Core stays running during the receiver outage;
// never depend on host port publishing or widen the network to make QA pass.
export function readRestrictedMailpit(compose, path) {
  if (!/^(?:messages|message\/[A-Za-z0-9%_-]+)$/.test(path)) throw new Error('Invalid QA mailbox path');
  const output = compose('exec', '-T', 'backend', 'node', '-e',
    "fetch(process.argv[1],{redirect:'error',signal:AbortSignal.timeout(5000)}).then(r=>{if(!r.ok)process.exit(2);return r.text()}).then(t=>process.stdout.write(t)).catch(()=>process.exit(1))",
    'http://mailpit:8025/api/v1/' + path);
  const value = JSON.parse(output);
  if (!value || typeof value !== 'object' || (path === 'messages' && !Array.isArray(value.messages))) {
    throw new Error('Invalid QA mailbox response');
  }
  return value;
}

// Fixed route and locally generated parent ID must match an actual completed
// signed receiver request. Never use arbitrary log strings as diagnostic codes.
export function authCorrelationComplete(raw, expected) {
  const records = raw.split('\n').flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
  return expected.every(({id,route}) => records.some(r => r?.event === 'http_request'
    && r.parentReqId === id && r.statusCode === 202 && r.method === 'POST'
    && r.route === route && r.aborted === false));
}

export async function runPublicAuthQa({ env, admin, compose, notificationSql, note }) {
  assert.ok(process.env.CI === 'true' && process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted');
  const origin = 'http://localhost:' + env.FRONTEND_PORT;
  const core = 'http://127.0.0.1:' + env.BACKEND_PORT + '/api/v1';
  let checkpoint = 'PA01', failure = 'CHECK_FAILED';
  const address = () => 'd11-auth-' + randomUUID() + '@example.invalid';
  const password = () => 'Qa1!' + randomBytes(24).toString('hex');
  const email = address(), oldPassword = password(), newPassword = password(), ids = [];
  const sensitive = [email, oldPassword, newPassword];
  const snapshots = [];
  const expected = (id,kind) => ({id,route:'/internal/v1/notifications/send-'+kind});
  const readLogs = () => compose('logs','--no-color','--no-log-prefix','notification-service');
  function assertNoLeak(raw) {
    failure = 'LOG_REDACTION';
    assert.ok(sensitive.every(value => typeof value === 'string' && value.length > 0 && !raw.includes(value)), 'Sensitive value in Notification logs');
    failure = 'CHECK_FAILED';
  }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  async function post(path, body, expected, bearer) {
    const spoof = randomUUID();
    failure = 'HTTP_TRANSPORT';
    const res = await fetch(core + path, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Request-Id': spoof,
        ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}) },
      body: JSON.stringify(body),
    });
    failure = 'H' + res.status;
    assert.ok(res.status === expected, 'Unexpected Auth HTTP status');
    failure = 'CHECK_FAILED';
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const id = res.headers.get('x-request-id');
    assert.ok(uuid.test(id) && id !== spoof, 'Request ID must be local');
    return { id, body: await res.json() };
  }
  async function getMail(path) {
    failure = 'MAILPIT';
    const result = readRestrictedMailpit(compose, path);
    failure = 'CHECK_FAILED';
    return result;
  }
  async function messages(to) {
    return ((await getMail('messages')).messages || []).filter(m => m.To?.some(a => a.Address === to));
  }
  async function waitFor(read, predicate, label, failureCode = 'WAIT_TIMEOUT') {
    for (let i = 0; i < 140; i += 1) {
      const value = await read();
      if (predicate(value)) return value;
      await sleep(250);
    }
    failure = failureCode;
    throw Error(label);
  }
  async function mail(to, prefix, count = 1) {
    const rows = await waitFor(() => messages(to), a => a.filter(m => m.Subject?.startsWith(prefix)).length >= count, 'Expected mail did not arrive');
    const selected = rows.filter(m => m.Subject?.startsWith(prefix));
    failure = 'MAIL_DUPLICATE';
    assert.equal(selected.length, count, 'Duplicate email');
    failure = 'CHECK_FAILED';
    return getMail('message/' + encodeURIComponent(selected[0].ID));
  }
  const user = async to => (await admin.query('SELECT id,email_verified,password_hash FROM users WHERE email=$1', [to])).rows[0];
  async function live(table, uid) {
    assert.ok(['email_verification_tokens', 'password_reset_tokens'].includes(table));
    return (await admin.query('SELECT id,used,expires_at FROM '+table+' WHERE user_id=$1 AND used=false', [uid])).rows;
  }
  function receipt(eventId) {
    assert.ok(uuid.test(eventId));
    failure = 'RECEIPT';
    assert.equal(notificationSql("SELECT status FROM notification_receipts WHERE source='core-service' AND event_id='"+eventId+"';"), 'sent');
    failure = 'CHECK_FAILED';
  }
  function otp(message) {
    const match = message.Text?.match(/Mã xác minh của bạn: (\d{6})/u);
    assert.ok(match, 'OTP email format');
    return match[1];
  }

  try {
    const registered = await post('/auth/register', {email, password:oldPassword}, 202);
    ids.push(expected(registered.id,'verification'));
    const verifiedUser = await user(email);
    assert.ok(verifiedUser && !verifiedUser.email_verified, 'Registration committed');
    const codes = await live('email_verification_tokens', verifiedUser.id);
    assert.equal(codes.length, 1);
    receipt(codes[0].id);
    const code = otp(await mail(email, 'Mã xác minh'));
    assert.deepEqual(Object.keys(registered.body.data).sort(),['email','message'],'Registration response must not contain OTP fields');
    checkpoint = 'PA02'; // OTP redemption
    await post('/auth/verify-email', {email,password:oldPassword,code}, 200);
    assert.ok((await user(email)).email_verified);
    assert.equal((await live('email_verification_tokens',verifiedUser.id)).length, 0);

    checkpoint = 'PA03'; // account-exists / non-enumeration
    // One fresh registration plus four re-registrations stays within the existing edge quota of five.
    for (let i=0; i<4; i+=1) {
      const same = await post('/auth/register', {email,password:password()}, 202);
      assert.deepEqual(same.body, registered.body, 'Registration enumeration response');
      if (i<3) ids.push(expected(same.id,'account-exists'));
    }
    await mail(email, 'Email này đã có tài khoản', 3);
    assert.equal((await messages(email)).length, 4);
    assert.ok((await user(email)).password_hash === verifiedUser.password_hash, 'Existing verified password changed');

    checkpoint = 'PA04'; // reset during receiver outage
    // Real receiver outage on an already verified account: reset remains neutral and
    // ambiguous delivery keeps the committed token; never retry blindly.
    // Count fixed structured event names only. Do not print or persist container logs.
    const resetFailureCount = () => compose('logs','--no-color','--no-log-prefix','backend')
      .split('\n').filter(line => {
        try { return JSON.parse(line).event === 'password_reset_delivery_failed'; } catch { return false; }
      }).length;
    const failuresBefore = resetFailureCount();
    // Verify and retain pre-outage evidence before a possible Compose recreate.
    // Never synthesize a missing parent ID or rely on logs from a replacement container.
    const before = await waitFor(readLogs, raw => authCorrelationComplete(raw, ids), 'Pre-outage signed correlation','CORRELATION_BEFORE');
    assertNoLeak(before);
    snapshots.push(before);
    failure = 'STOP_RECEIVER';
    compose('stop','--timeout','45','notification-service');
    failure = 'CHECK_FAILED';
    const stoppedLogs = readLogs();
    assertNoLeak(stoppedLogs);
    snapshots.push(stoppedLogs);
    const failed = await post('/auth/forgot-password',{email},202);
    const missing = await post('/auth/forgot-password',{email:address()},202);
    assert.deepEqual(failed.body,missing.body);
    const pending = await live('password_reset_tokens', verifiedUser.id);
    assert.equal(pending.length,1,'Ambiguous reset must preserve committed token');
    // The HTTP response is deliberately returned before the background REST send settles.
    // Keep the receiver down until the actual caller logs a failure; a fixed delay races startup.
    await waitFor(resetFailureCount, count => count > failuresBefore, 'Expected outage delivery failure', 'OUTAGE_NOT_SETTLED');
    failure = 'OUTAGE_TOKEN';
    assert.equal((await live('password_reset_tokens', verifiedUser.id)).filter(row => row.id === pending[0].id).length,1);
    failure = 'CHECK_FAILED';
    assert.equal((await messages(email)).length,4,'Unexpected email during receiver outage');
    assert.equal(notificationSql("SELECT count(*) FROM notification_receipts WHERE event_id='"+pending[0].id+"';"),'0');
    checkpoint = 'PA05'; // receiver restart / reset delivery
    failure = 'RESTART_RECEIVER';
    compose('up','-d','--wait','--wait-timeout','120','notification-service');
    failure = 'FIXTURE_COOLDOWN';
    // Advance only synthetic fixture timestamps to cross the reset cooldown, not real time or production data.
    const aged = await admin.query("UPDATE password_reset_tokens SET created_at=now()-interval '65 seconds' WHERE id=$1 AND used=false",[pending[0].id]);
    assert.equal(aged.rowCount,1,'Only the isolated pending reset may be aged');
    failure = 'CHECK_FAILED';
    const reset = await post('/auth/forgot-password',{email},202);
    ids.push(expected(reset.id,'password-reset'));
    const resetMail = await mail(email,'Đặt lại mật khẩu');
    failure = 'RESET_LINK';
    const token = resetMail.Text?.match(/#token=([A-Za-z0-9_-]{43})/)?.[1];
    assert.ok(token && resetMail.Text.includes(origin+'/reset-password#token='+token),'Trusted reset URL');
    sensitive.push(token);
    failure = 'CHECK_FAILED';
    const resetRows = await waitFor(() => live('password_reset_tokens',verifiedUser.id), a => a.length===1&&a[0].id!==pending[0].id,'Reset settlement','RESET_NOT_SETTLED');
    receipt(resetRows[0].id);
    checkpoint = 'PA06'; // reset redemption / login
    await post('/auth/reset-password',{token,password:newPassword},200);
    await post('/auth/reset-password',{token,password:password()},400);
    await post('/auth/login',{email,password:oldPassword},401);
    const login = await post('/auth/login',{email,password:newPassword},200);
    assert.ok(typeof login.body.data?.accessToken==='string');
    sensitive.push(login.body.data.accessToken);

    checkpoint = 'PA07'; // privileged account creation
    // Synthetic, isolated admin fixture only; no real admin credential or role is changed.
    const adminEmail=address(), staffEmail=address(), staffPassword=password();
    await admin.query("INSERT INTO users(email,password_hash,role,email_verified) SELECT $1,password_hash,'admin',true FROM users WHERE id=$2",[adminEmail,verifiedUser.id]);
    const adminLogin=await post('/auth/login',{email:adminEmail,password:newPassword},200);
    const bearer=adminLogin.body.data.accessToken;
    sensitive.push(adminEmail,staffEmail,staffPassword,bearer);
    const staff=await post('/admin/users',{email:staffEmail,password:staffPassword,cinemaIds:[]},201,bearer);
    ids.push(expected(staff.id,'verification'));
    const staffId=staff.body.data.userId;
    assert.ok(uuid.test(staffId));
    const oldCode=otp(await mail(staffEmail,'Mã xác minh'));
    checkpoint = 'PA08'; // privileged resend / role denial
    await post('/admin/users/'+staffId+'/resend-verification',{},403,login.body.data.accessToken);
    const resend=await post('/admin/users/'+staffId+'/resend-verification',{},202,bearer);
    ids.push(expected(resend.id,'verification'));
    const staffRows=await waitFor(()=>messages(staffEmail),a=>a.length===2,'Staff resend mail');
    const staffMessages=await Promise.all(staffRows.map(m=>getMail('message/'+encodeURIComponent(m.ID))));
    const replacement=staffMessages.map(otp).find(c=>c!==oldCode);
    assert.ok(replacement,'Resend must issue a new code');
    const staffLive=await live('email_verification_tokens',staffId);
    assert.equal(staffLive.length,1);
    receipt(staffLive[0].id);
    checkpoint = 'PA09'; // stale and replacement OTP
    await post('/auth/verify-email',{email:staffEmail,password:staffPassword,code:oldCode},400);
    await post('/auth/verify-email',{email:staffEmail,password:staffPassword,code:replacement},200);

    checkpoint = 'PA10'; // signed correlation / redaction
    // Logs are consumed in memory; no raw log, mail, token or credential is emitted.
    const raw=await waitFor(readLogs, log => authCorrelationComplete(log, ids.slice(4)), 'Post-restart signed correlation','CORRELATION_AFTER');
    snapshots.push(raw);
    failure = 'CORRELATION_ALL';
    assert.equal(ids.length,7);
    assert.ok(authCorrelationComplete(snapshots.join('\n'),ids),'Authenticated cross-service correlation missing');
    for (const snapshot of snapshots) assertNoLeak(snapshot);
    note('Public Auth HTTP through actual restricted Core and Notification/Mailpit: OTP, reset, account-exists, privileged resend, outage/restart, receipt IDs and verified correlation');
  } catch {
    // Only fixed checkpoint labels and numeric HTTP status may reach CI evidence.
    // Do not attach the original exception: it can contain message bodies or credentials.
    throw Object.assign(new Error('Public Auth QA failed'), { code: checkpoint + '_' + failure });
  }
}
