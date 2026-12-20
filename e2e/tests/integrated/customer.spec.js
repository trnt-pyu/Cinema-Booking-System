import {test,expect} from '@playwright/test';
import {registerCustomer,read,history,contact} from '../../fixtures/business.js';
import {ORIGIN,submitAuth,waitForMail,recipientMailIds,customerFixture} from '../../fixtures/qa.js';
test('D10-E2E-02 Customer registration, profile and real session recovery',async({page,request,context} )=>{
  test.setTimeout(240_000);
  const {user,session}=await registerCustomer(page,request,{negativeOtp:true});
  console.log('D10-E2E-02 checkpoint: registration/profile complete');
  expect(await history(page.request,session)).toEqual([]);
  await page.getByRole('link',{name:'Lịch sử đặt vé',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Vé của tôi',exact:true})).toBeVisible();
  const cookie=()=>context.cookies(ORIGIN+'/api/v1/auth/refresh');
  const before=(await cookie()).find(c=>c.name==='cinema_refresh');
  expect(Boolean(before&&before.httpOnly&&before.sameSite==='Strict')).toBe(true);
  const recovered=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/auth/refresh'&&r.request().method()==='POST',{timeout:20_000});
  await page.reload();
  const refresh=await recovered;expect(refresh.status()).toBe(200);
  const session2=(await refresh.json()).data;
  expect(session2.userId===session.userId).toBe(true);
  const after=(await cookie()).find(c=>c.name==='cinema_refresh');
  expect(Boolean(after&&after.value!==before.value)).toBe(true);
  await expect(page.getByRole('heading',{name:'Vé của tôi',exact:true})).toBeVisible();
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Hồ sơ tài khoản', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Chỉnh sửa hồ sơ' })).toBeVisible();
  const profile=await read(page.request,'/api/v1/users/me',session2.accessToken);
  expect(profile.id===session.userId&&profile.email===user.email&&profile.fullName===contact.fullName&&profile.phone===contact.phone).toBe(true);
  const denied=await page.request.get('/api/v1/admin/bookings',{headers:{Authorization:'Bearer '+session2.accessToken}});
  expect(denied.status()).toBe(403);
  console.log('D10-E2E-02 checkpoint: session recovery/RBAC complete');
  await page.getByLabel('Tài khoản của tôi',{exact:true}).click();
  expect((await submitAuth(page,'logout','Đăng xuất')).status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
  expect((await cookie()).some(c=>c.name==='cinema_refresh')).toBe(false);
  await page.goto('/account/bookings');
  await expect(page).toHaveURL(/\/login$/);

  console.log('D10-E2E-02 checkpoint: logout/guest redirect complete');
  // Real public Auth -> Notification -> Mailpit -> browser reset. Never log token or password.
  // Wait for UI settlement after each response; a fresh login page clears form/server errors.
  async function submitStep(stage, endpoint, button, expectedStatus) {
    console.log('D10-E2E-02 checkpoint: ' + stage + ' submit');
    const submit = page.getByRole('button', { name: button, exact: true });
    await expect(submit).toBeEnabled();
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).origin === ORIGIN &&
        new URL(r.url()).pathname === '/api/v1/auth/' + endpoint && r.request().method() === 'POST'),
      submit.click(),
    ]);
    expect(response.status(), stage).toBe(expectedStatus);
    console.log('D10-E2E-02 checkpoint: ' + stage + ' HTTP ' + expectedStatus);
    return response;
  }
  // Notification delivery-templates.js uses this exact branded subject.
  const subject = 'Đặt lại mật khẩu – CineNova';
  const previous = await recipientMailIds(request, user.email, subject);
  await page.getByRole('link', { name: 'Quên mật khẩu?', exact: true }).click();
  await expect(page.getByRole('heading', {name: 'Quên mật khẩu', exact: true})).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await submitStep('forgot', 'forgot-password', 'Gửi hướng dẫn', 202);
  await expect(page.getByRole('status')).toContainText('chúng tôi đã gửi hướng dẫn đặt lại mật khẩu');
  const mail = await waitForMail(request, user.email, subject, previous);
  const token = mail.Text?.match(/#token=([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/)?.[1];
  if (!token || !mail.Text.includes(ORIGIN + '/reset-password#token=' + token)) {
    throw new Error('Expected reset link for QA origin');
  }
  console.log('D10-E2E-02 checkpoint: matching real reset email and origin verified');
  const resetUrl = ORIGIN + '/reset-password#token=' + token;
  const newPassword = customerFixture().password;
  async function reset(password, status) {
    const stage = status === 200 ? 'reset redeem' : 'reset reuse';
    console.log('D10-E2E-02 checkpoint: ' + stage + ' open');
    await page.goto(resetUrl);
    await expect(page.getByLabel('Mật khẩu mới', { exact: true })).toBeVisible();
    await expect.poll(() => new URL(page.url()).pathname === '/reset-password' && !new URL(page.url()).hash).toBe(true);
    await page.getByLabel('Mật khẩu mới', { exact: true }).fill(password);
    await page.getByLabel('Nhập lại mật khẩu mới', { exact: true }).fill(password);
    // Boolean assertions prevent exposing generated passwords on failure.
    expect(await page.getByLabel('Mật khẩu mới', { exact: true }).inputValue() === password).toBe(true);
    expect(await page.getByLabel('Nhập lại mật khẩu mới', { exact: true }).inputValue() === password).toBe(true);
    await submitStep(stage, 'reset-password', 'Đổi mật khẩu', status);
  }
  await reset(newPassword, 200);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('status')).toContainText('Mật khẩu đã được đổi');
  await reset(customerFixture().password, 400);
  await expect(page.getByRole('alert')).toContainText('Liên kết đặt lại mật khẩu không đúng hoặc đã hết hạn');
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(user.password);
  await submitStep('old password', 'login', 'Đăng nhập', 401);
  await expect(page.getByRole('alert')).toContainText('Email hoặc mật khẩu không đúng');
  await page.goto('/login');
  await expect(page.getByRole('heading', {name: 'Đăng nhập', exact: true})).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(newPassword);
  const response = await submitStep('new password', 'login', 'Đăng nhập', 200);
  const recoveredAccount = (await response.json()).data;
  expect(recoveredAccount.userId === session.userId).toBe(true);
  await expect(page).toHaveURL(/\/profile$/);
});
