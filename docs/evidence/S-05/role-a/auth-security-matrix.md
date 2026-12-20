# Role A security checks

Results are from the linked local test logs at `3ba43d4` (2026-12-16); passing tests show the assertions exercised, not a penetration test or proof of complete coverage. Integration tests use PostgreSQL; unit tests use their test doubles. Each named test below passed in the indicated log.

| Check | Test file and test name | Measured result |
| --- | --- | --- |
| IDOR | `tests/integration/s05.idor-check.mjs` — `S-05 IDOR: identity binding, object-level writes and path-id scope` | PASS, [integration log](backend-security-integration.txt). |
| JWT iss/aud/exp | `tests/auth.security.test.js` — `rejects a wrong issuer`, `rejects a wrong audience`, `rejects an expired token`, `rejects a signed token without an expiration` | PASS, [unit log](backend-security-unit.txt). |
| Refresh reuse detection | `tests/auth.refresh.test.js` — `detects reuse and revokes only that token's rotation family, not other logins` | PASS, [unit log](backend-security-unit.txt); also see PostgreSQL integration log. |
| Rate limit | `tests/d09-security.test.js` — `returns 429 on login overflow despite forged X-Forwarded-For and resets after window` | PASS, [middleware log](middleware-unit.txt); this is a login limiter test, not a distributed load test. |
| CORS/trusted origin | `tests/auth.cors.test.js` — `allows credentialed requests and preflight from the configured frontend`, `never grants https://attacker.example access` | PASS, [unit log](backend-security-unit.txt). |
| CSRF on cookie endpoints | `tests/auth.cookie.test.js` — `rejects untrusted or absent origin for /login`, `rejects untrusted or absent origin for /refresh`, `rejects untrusted or absent origin for /logout` | PASS, [unit log](backend-security-unit.txt); origin-based defenses tested in-process, browser behavior not measured. |
| Role matrix 403/401 | `tests/route-authorization-matrix.test.js` — `A-16 route x role authorization matrix` (e.g. `GET /admin/users: Guest`); `tests/integration/a07.rbac-check.mjs` — `A-07 assignments, forged scopes and revoked roles` | Unit matrix PASS, [unit log](backend-security-unit.txt); PostgreSQL PASS, [integration log](backend-security-integration.txt). |
| Enumeration | `tests/integration/auth.reset-check.mjs` — `ten concurrent requests issue one link and answer like unknown and unverified emails` | PASS, [integration log](backend-security-integration.txt); timing enumeration over a network not measured. |
| OTP attempts | `tests/auth.flow02.test.js` — `voids the live code after 5 wrong attempts, even for the right code, and counts only wrong codes (#140)` | PASS, [unit log](backend-security-unit.txt); PostgreSQL OTP-attempt integration not included in this run. |
| Password hashing | `tests/auth.password-hash.test.js` — `writes the versioned bcrypt scheme only when bcrypt writes are on, scrypt by default`, `verifies the right password only with the pepper it was written with` | PASS, [unit log](backend-security-unit.txt). |
| Cookie flags | `backend/tests/auth.cookie.test.js:19,94` — `sets an HttpOnly strict cookie, rotates it and clears it on logout`; `sets a Secure cookie in production with a configured HTTPS origin` | PASS in [unit log](backend-security-unit.txt); in-process, HTTPS deployment not verified. |
| Helmet | `backend/tests/d09-security.test.js:57` — `allows only the trusted origin and preserves CSRF checks and Helmet` | PASS in [middleware log](middleware-unit.txt); see [D-09](../../../d09-security.md). |
