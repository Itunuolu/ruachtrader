import { ServiceUnavailableException } from '@nestjs/common';
import { VerificationEmailSender } from '../src/identity/verification-email.sender';

describe('VerificationEmailSender', () => {
  const originalEnvironment = process.env['NODE_ENV'];
  const originalHost = process.env['MAIL_HOST'];
  const originalPort = process.env['MAIL_UI_PORT'];

  afterEach(() => {
    process.env['NODE_ENV'] = originalEnvironment;
    process.env['MAIL_HOST'] = originalHost;
    process.env['MAIL_UI_PORT'] = originalPort;
    jest.restoreAllMocks();
  });

  it('sends a verification code to the local Mailpit API', async () => {
    process.env['NODE_ENV'] = 'development';
    process.env['MAIL_HOST'] = '127.0.0.1';
    process.env['MAIL_UI_PORT'] = '8025';
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ID: 'message-1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await new VerificationEmailSender().send('trader@example.com', 'a1b2c3d4e5f6');

    expect(fetchMock).toHaveBeenCalledWith(
      new URL('http://127.0.0.1:8025/api/v1/send'),
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('a1b2c3d4e5f6'),
      }),
    );
  });

  it('fails closed outside local test environments', async () => {
    process.env['NODE_ENV'] = 'production';

    await expect(
      new VerificationEmailSender().send('trader@example.com', 'a1b2c3d4e5f6'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
