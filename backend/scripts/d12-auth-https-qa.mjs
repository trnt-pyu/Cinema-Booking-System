// Actual local TLS with a disposable CA/certificate, real Core and synthetic user.
// This is HTTP cookie acceptance, not a browser or public staging deployment.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { request as upstreamRequest } from 'node:http';
import { createServer, request } from 'node:https';
import { createPasswordHasher } from '../src/modules/auth/password.js';

export async function runAuthHttpsQa({ admin, corePort, tlsPort }) {
  assert.ok(process.env.CI === 'true' && process.env.D12_ROLE_QA === '1');
  assert.ok([corePort, tlsPort].every(port => Number.isInteger(port) && port > 0 && port <= 65535) && corePort !== tlsPort);
  const origin = 'https://127.0.0.1:' + tlsPort;
  const temp = await mkdtemp(path.join(tmpdir(), 'd12-auth-tls-'));
  let server, userId;
  const email = 'd12-https-' + randomUUID() + '@example.invalid';
  const password = 'Qa1!' + randomBytes(24).toString('hex');
  try {
    const keyPath = path.join(temp, 'key.pem'), certPath = path.join(temp, 'cert.pem');
    execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-sha256','-days','1','-nodes',
      '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1',
      '-keyout',keyPath,'-out',certPath], { stdio: 'ignore', timeout: 20000 });
    const [key, cert] = await Promise.all([readFile(keyPath), readFile(certPath)]);
    const allowed = new Set(['/api/v1/auth/login','/api/v1/auth/refresh','/api/v1/auth/logout']);
    server = createServer({ key, cert }, (req, res) => {
      if (req.method !== 'POST' || !allowed.has(req.url)) { res.writeHead(404); res.end(); return; }
      // Loopback-only, no internal/admin proxy surface, no forwarded-header trust.
      const upstream = upstreamRequest({ hostname: '127.0.0.1', port: corePort, method: req.method, path: req.url, headers: req.headers }, response => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      });
      upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(upstream);
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(tlsPort, '127.0.0.1', resolve);
    });
    const hash = await createPasswordHasher({}).hash(password);
    userId = (await admin.query("INSERT INTO users(email,password_hash,role,email_verified) VALUES($1,$2,'customer',true) RETURNING id", [email,hash])).rows[0].id;
    function post(route, body, headers = {}) {
      return new Promise((resolve,reject) => {
        const payload = JSON.stringify(body);
        const req = request(origin + '/api/v1/auth/' + route, {
          method: 'POST', ca: cert, rejectUnauthorized: true, signal: AbortSignal.timeout(15000),
          headers: { 'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload), ...headers },
        }, response => {
          let data = '';
          response.on('data', chunk => {
            data += chunk;
            if (data.length > 64 * 1024) response.destroy(new Error('QA response too large'));
          });
          response.on('error', reject);
          response.on('end', () => resolve({ status:response.statusCode, headers:response.headers, data }));
        });
        req.on('error', reject);
        req.end(payload);
      });
    }
    function refreshCookie(response) {
      const cookies = response.headers['set-cookie'] || [];
      const value = cookies.find(cookie => cookie.startsWith('cinema_refresh='));
      assert.ok(value && /;\s*HttpOnly(?:;|$)/i.test(value) && /;\s*Secure(?:;|$)/i.test(value)
        && /;\s*SameSite=Strict(?:;|$)/i.test(value) && /;\s*Path=\/api\/v1\/auth(?:;|$)/i.test(value),
      'Expected secure, scoped refresh cookie over actual TLS');
      return value.split(';')[0];
    }
    const wrong = await post('login', {email,password}, { Origin:'https://example.invalid' });
    const missing = await post('login', {email,password});
    assert.ok(wrong.status === 403 && missing.status === 403, 'Untrusted and missing origins must be rejected');
    const login = await post('login', {email,password}, { Origin:origin });
    assert.ok(login.status === 200 && typeof JSON.parse(login.data).data?.accessToken === 'string', 'Real TLS login');
    const cookie = refreshCookie(login);
    const refreshed = await post('refresh', {}, { Origin:origin, Cookie:cookie, 'X-Session-User':userId });
    assert.ok(refreshed.status === 200, 'Real TLS refresh');
    const rotated = refreshCookie(refreshed);
    assert.ok(rotated !== cookie, 'Refresh rotation on TLS');
    const logout = await post('logout', {}, { Origin:origin, Cookie:rotated, 'X-Session-User':userId });
    assert.ok(logout.status === 200, 'Real TLS logout');
    console.log('PASS isolated trusted TLS: exact Origin, Secure/HttpOnly/SameSite/Path, refresh rotation and logout');
  } finally {
    if (server?.listening) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    if (userId) await admin.query('DELETE FROM users WHERE id=$1',[userId]);
    await rm(temp, {recursive:true,force:true});
  }
}
