import { randomUUID, randomBytes } from 'node:crypto';
import { expect } from '@playwright/test';

function loopback(name, fallback) {
  const value = process.env[name] || fallback;
  if (!/^http:\/\/localhost:\d+$/.test(value)) throw new Error('Only loopback QA origin allowed');
  return value;
}
export const ORIGIN = loopback('D10_FRONTEND_ORIGIN', 'http://localhost:55173');
export const BACKEND = loopback('D10_BACKEND_ORIGIN', 'http://localhost:53000');
const MAILPIT = loopback('D10_MAILPIT_ORIGIN', 'http://localhost:58025');
export function customerFixture() {
  return { email: `d10-${randomUUID()}@example.test`, password: `Qa9${randomBytes(16).toString('hex')}` };
}
export async function waitForMailpit(request) {
  await expect.poll(async () => {
    try { return (await request.get(`${MAILPIT}/api/v1/messages`, { timeout: 3_000 })).status(); }
    catch { return 0; }
  }, { timeout: 30_000, message: 'QA SMTP mailbox must be ready' }).toBe(200);
}
export async function recipientMailIds(request, email, subject) {
  const response=await request.get(MAILPIT+'/api/v1/messages?limit=100',{timeout:5_000});
  expect(response.status()).toBe(200);
  return ((await response.json()).messages || []).filter(m =>
    m.To?.some(to=>to.Address===email) && (!subject || (typeof subject==='string' ? m.Subject===subject : subject.test(m.Subject || '')))
  ).map(m=>m.ID);
}
export async function waitForMail(request,email,subject,excluded=[]) {
  let id;
  await expect.poll(async()=>{
    id=(await recipientMailIds(request,email,subject)).find(id=>!excluded.includes(id));
    return Boolean(id);
  },{timeout:30_000,message:'A new real SMTP message must arrive for the matching recipient and subject'}).toBe(true);
  const response=await request.get(MAILPIT+'/api/v1/message/'+encodeURIComponent(id),{timeout:5_000});
  expect(response.status()).toBe(200);
  return response.json();
}
export async function verificationCode(request,email,subject,excluded=[]) {
  const message=await waitForMail(request,email,subject,excluded);
  const match=message.Text?.match(/Mã xác minh của bạn:\s*(\d{6})/u);
  if(!match)throw Error('Expected six-digit verification code missing from sandbox email');
  return match[1];
}
export async function submitAuth(page, endpoint, button) {
  const response = page.waitForResponse(r => new URL(r.url()).pathname === `/api/v1/auth/${endpoint}` && r.request().method() === 'POST');
  await page.getByRole('button', { name: button, exact: true }).click();
  return response;
}
export async function login(page, credentials) {
  await page.getByLabel('Email', { exact: true }).fill(credentials.email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(credentials.password);
  const response = await submitAuth(page, 'login', 'Đăng nhập');
  expect(response.status()).toBe(200);
  const { data } = await response.json();
  if (!data?.accessToken || !data?.userId) throw new Error('Login did not return an access token and user ID');
  return data;
}
