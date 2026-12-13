import { afterEach, describe, expect, it, vi } from 'vitest';
import { authCorrelationComplete, readRestrictedMailpit, runPublicAuthQa } from '../scripts/d11-public-auth-qa.mjs';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('D12 public Auth QA harness', () => {
  it('reads only via the running Core container on the internal network', () => {
    const compose = vi.fn(() => '{"messages":[]}');
    expect(readRestrictedMailpit(compose, 'messages')).toEqual({ messages: [] });
    expect(compose).toHaveBeenCalledOnce();
    expect(compose).toHaveBeenCalledWith('exec', '-T', 'backend', 'node', '-e',
      expect.stringContaining('AbortSignal.timeout(5000)'), 'http://mailpit:8025/api/v1/messages');
    compose.mockReturnValueOnce('{"Text":"synthetic"}');
    expect(readRestrictedMailpit(compose, 'message/abc-123')).toEqual({ Text: 'synthetic' });
  });

  it('rejects invalid mailbox paths and malformed list responses', () => {
    const compose = vi.fn(() => '{"unexpected":[]}');
    expect(() => readRestrictedMailpit(compose, '../messages')).toThrow();
    expect(compose).not.toHaveBeenCalled();
    expect(() => readRestrictedMailpit(compose, 'messages')).toThrow();
    compose.mockReturnValueOnce('not json');
    expect(() => readRestrictedMailpit(compose, 'messages')).toThrow();
  });

  function qaEnv() {
    vi.stubEnv('CI', 'true');
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    vi.stubEnv('RUNNER_ENVIRONMENT', 'github-hosted');
    return { FRONTEND_PORT: '5173', BACKEND_PORT: '3000' };
  }

  it('reports only a checkpoint and HTTP status for failed public Auth', async () => {
    const env = qaEnv();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('synthetic sensitive response', { status: 503 })));
    const compose = vi.fn();
    await expect(runPublicAuthQa({ env, admin: {}, compose, notificationSql: vi.fn(), note: vi.fn() }))
      .rejects.toMatchObject({ message: 'Public Auth QA failed', code: 'PA01_H503' });
    expect(compose).not.toHaveBeenCalled();
  });

  it('redacts mailbox subprocess errors and preserves the registration checkpoint', async () => {
    const env = qaEnv();
    const id = '01234567-89ab-4def-8123-0123456789ab';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"data":{}}', {
      status: 202, headers: { 'cache-control': 'no-store', 'x-request-id': id },
    })));
    const admin = { query: vi.fn()
      .mockResolvedValueOnce({ rows: [{ id, email_verified: false }] })
      .mockResolvedValueOnce({ rows: [{ id }] }) };
    const compose = vi.fn(() => { throw new Error('synthetic sensitive subprocess output'); });
    await expect(runPublicAuthQa({ env, admin, compose, notificationSql: () => 'sent', note: vi.fn() }))
      .rejects.toMatchObject({ message: 'Public Auth QA failed', code: 'PA01_MAILPIT' });
    expect(compose).toHaveBeenCalledWith('exec', '-T', 'backend', 'node', '-e',
      expect.any(String), 'http://mailpit:8025/api/v1/messages');
  });
});

describe('signed Auth correlation evidence across receiver lifetimes', () => {
  const ids = ['01234567-89ab-4def-8123-0123456789ab','01234567-89ab-4def-8123-0123456789ac'];
  const route = '/internal/v1/notifications/send-verification';
  const expected = ids.map(id => ({ id, route }));
  const line = (id, overrides = {}) => JSON.stringify({ event: 'http_request', parentReqId: id,
    method: 'POST', statusCode: 202, route, aborted: false, ...overrides });
  it('requires pre-restart and post-restart completed signed request evidence', () => {
    expect(authCorrelationComplete(line(ids[0]), expected)).toBe(false);
    expect(authCorrelationComplete(line(ids[1]), expected)).toBe(false);
    expect(authCorrelationComplete(line(ids[0])+'\n'+line(ids[1]), expected)).toBe(true);
  });
  it.each([{ statusCode: 401 }, { aborted: true }, { route: '/api/v1/ready' }, { method: 'GET' },
    { event: 'notification_smtp_accepted' }, { parentReqId: undefined }])('rejects non-matching evidence %j', overrides => {
    expect(authCorrelationComplete(line(ids[0])+'\n'+line(ids[1], overrides), expected)).toBe(false);
  });
});
