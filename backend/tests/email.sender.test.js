import { describe, expect, it, vi } from 'vitest';
import { createAccountExistsNoticeSender, createVerificationCodeSender } from '../src/modules/notification/email.sender.js';

describe('verification code sender', () => {
  it('stays disabled without SMTP config', () => {
    expect(createVerificationCodeSender({})).toBeNull();
  });

  it('sends the verification code to the submitted email', async () => {
    const sendMail = vi.fn();
    const sender = createVerificationCodeSender(
      { SMTP_HOST: 'smtp.test', SMTP_FROM: 'no-reply@cinema.local' },
      () => ({ sendMail }),
    );

    await sender({ email: 'customer@example.com', code: '123456' });

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toMatchObject({
      from: 'no-reply@cinema.local',
      to: 'customer@example.com',
    });
    expect(sendMail.mock.calls[0][0].text).toContain('123456');
  });
});

describe('account-exists notice sender (#110)', () => {
  it('stays disabled without SMTP config', () => {
    expect(createAccountExistsNoticeSender({})).toBeNull();
  });

  it('tells the owner an account exists and carries no code or password', async () => {
    const sendMail = vi.fn();
    const sender = createAccountExistsNoticeSender(
      { SMTP_HOST: 'smtp.test', SMTP_FROM: 'no-reply@cinema.local' },
      () => ({ sendMail }),
    );

    await sender({ email: 'customer@example.com', code: '123456', password: 'Password1' });

    const message = sendMail.mock.calls[0][0];
    expect(message).toMatchObject({ from: 'no-reply@cinema.local', to: 'customer@example.com' });
    expect(message.text).toMatch(/đã có tài khoản/);
    expect(message.text).not.toMatch(/123456|Password1/);
  });
});
