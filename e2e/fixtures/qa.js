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
export async function verificationCode(request, email, subject) {
  let id;
  await expect.poll(async () => {
    const response = await request.get(`${MAILPIT}/api/v1/messages`, { timeout: 5_000 });
    if (!response.ok()) return false;
    const body = await response.json();
    id = body.messages?.find(m => m.To?.some(to => to.Address === email) && (!subject || subject.test(m.Subject || '')))?.ID;
    return Boolean(id);
  }, { timeout: 20_000, message: 'A real SMTP verification email must arrive for the unique test account' }).toBe(true);
  const response = await request.get(`${MAILPIT}/api/v1/message/${encodeURIComponent(id)}`);
  expect(response.status()).toBe(200);
  const message = await response.json();
  const match = message.Text?.match(/Mã xác minh của bạn:\s*(\d{6})/u);
  if (!match) throw new Error('Expected six-digit verification code missing from sandbox email');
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
