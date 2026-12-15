import { test, expect } from '@playwright/test';
import { customerFixture, login, ORIGIN, submitAuth, verificationCode, waitForMailpit } from '../fixtures/qa.js';

test('D10-F08 Guest is redirected from protected route', async ({ page }) => {
  await page.goto('/admin/movies');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible();
});

test('D10-F09 real registration, email OTP, login, refresh, RBAC and logout', async ({ page, request, context }) => {
  test.setTimeout(120_000);
  const user = customerFixture();
  await waitForMailpit(request);
  await page.goto('/register');
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(user.password);
  const registration = await submitAuth(page, 'register', 'Tạo tài khoản');
  // A16 uses 202 for both new and existing addresses; keep exact historical 201 only on the pre-D13 Foundation tree.
  const integrated=process.env.D10_QA_TOPOLOGY==='restricted';
  expect(registration.status()).toBe(integrated?202:201);
  if(integrated){const registered=(await registration.json()).data;expect(registered.email===user.email).toBe(true);expect(typeof registered.message).toBe('string');}
  await expect(page).toHaveURL(/\/verify-email$/);
  const code = await verificationCode(request, user.email);
  await page.getByLabel('Mã xác thực', { exact: true }).fill(code);
  if(integrated) await page.getByLabel('Mật khẩu', { exact: true }).fill(user.password);
  const verification = await submitAuth(page, 'verify-email', 'Xác thực email');
  expect(verification.status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
  const session = await login(page, user);
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('heading', { name: 'Hồ sơ tài khoản' })).toBeVisible();
  const modern=process.env.D10_S08_CATALOGUE==='1';
  if(modern){
    await expect(page.locator('main').getByText(user.email,{exact:true})).toBeVisible();
    await expect(page.locator('dd').filter({hasText:/^Khách hàng$/})).toBeVisible();
  }else{
    await expect(page.locator('dd').filter({ hasText: user.email })).toBeVisible();
    await expect(page.locator('dd').filter({ hasText: /^customer$/ })).toBeVisible();
  }
  await expect(page.locator('dd').filter({hasText:/^Đã xác thực$/})).toBeVisible();
  const profile=await page.request.get('/api/v1/users/me',{headers:{Authorization:'Bearer '+session.accessToken}});
  expect(profile.status()).toBe(200);
  const profileData=(await profile.json()).data;
  expect(profileData.id===session.userId&&profileData.email===user.email&&profileData.role==='customer'&&profileData.emailVerified===true).toBe(true);
  const cookies = () => context.cookies(`${ORIGIN}/api/v1/auth/refresh`);
  const refreshCookie = (await cookies()).find(c => c.name === 'cinema_refresh');
  expect(Boolean(refreshCookie)).toBe(true);
  expect(refreshCookie.httpOnly).toBe(true);
  expect(refreshCookie.sameSite).toBe('Strict');
  expect(refreshCookie.path).toBe('/api/v1/auth');
  // Local HTTP only; HTTPS Secure is a separate D-08 acceptance check.
  const renewed = await page.request.post('/api/v1/auth/refresh', {
    headers: { Origin: ORIGIN, 'X-Session-User': session.userId },
  });
  expect(renewed.status()).toBe(200);
  const rotatedCookie = (await cookies()).find(c => c.name === 'cinema_refresh');
  expect(Boolean(rotatedCookie && rotatedCookie.value !== refreshCookie.value)).toBe(true);
  const denied = await page.request.post('/api/v1/movies', {
    headers: { Authorization: `Bearer ${session.accessToken}` }, data: {},
  });
  expect(denied.status()).toBe(403);
  expect((await denied.json()).error?.code).toBe('FORBIDDEN_ROLE');
  if(modern)await page.getByLabel('Tài khoản của tôi',{exact:true}).click();
  expect((await submitAuth(page, 'logout', 'Đăng xuất')).status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
  expect((await cookies()).some(c => c.name === 'cinema_refresh')).toBe(false);
  // Fresh navigation as Guest, then login with redirect to an admin-only route.
  await page.goto('/admin/movies');
  await expect(page).toHaveURL(/\/login$/);
  await login(page, user);
  await expect(page).toHaveURL(/\/admin\/movies$/);
  await expect(page.getByRole('alert')).toContainText('Bạn không có quyền truy cập trang này.');
});
