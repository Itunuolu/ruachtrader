import { Injectable, ServiceUnavailableException } from '@nestjs/common';

interface MailpitSendResponse {
  ID?: string;
}

@Injectable()
export class VerificationEmailSender {
  public async send(email: string, code: string): Promise<void> {
    const nodeEnvironment = process.env['NODE_ENV'] ?? 'development';
    if (nodeEnvironment !== 'development' && nodeEnvironment !== 'test') {
      throw new ServiceUnavailableException('Verification email service is not configured');
    }

    const host = process.env['MAIL_HOST'] ?? '127.0.0.1';
    const port = this.readPort(process.env['MAIL_UI_PORT'] ?? '8025');
    const endpoint = new URL('/api/v1/send', `http://${host}:${port}`);

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          From: {
            Email: 'no-reply@ruachtrader.local',
            Name: 'RuachTrader',
          },
          To: [{ Email: email }],
          Subject: 'Your RuachTrader verification code',
          Text: [
            'Your RuachTrader verification code is:',
            '',
            code,
            '',
            'This code expires in 15 minutes and can be used only once.',
          ].join('\n'),
          Tags: ['identity', 'email-verification'],
        }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new ServiceUnavailableException('Verification email service is unavailable');
    }

    if (!response.ok) {
      throw new ServiceUnavailableException('Verification email service rejected the message');
    }

    const result = (await response.json()) as MailpitSendResponse;
    if (typeof result.ID !== 'string' || result.ID.length === 0) {
      throw new ServiceUnavailableException(
        'Verification email service returned an invalid response',
      );
    }
  }

  private readPort(value: string): number {
    const port = Number.parseInt(value, 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new ServiceUnavailableException('Verification email service configuration is invalid');
    }
    return port;
  }
}
