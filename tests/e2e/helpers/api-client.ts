import type { APIRequestContext, APIResponse } from '@playwright/test';

export interface ApiClientOptions {
  readonly baseUrl: string;
  readonly request: APIRequestContext;
}

export interface AuthTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
}

export class ApiClient {
  private tokens: AuthTokens | null = null;

  public constructor(
    private readonly baseUrl: string,
    private readonly request: APIRequestContext,
    // The registration mail is read back from the local mail catcher.
    private readonly mailpitApiUrl = process.env['MAILPIT_API_URL'] ??
      'http://localhost:8025/api/v1',
  ) {}

  // ─── Auth ────────────────────────────────────────────────────────

  public setTokens(tokens: AuthTokens): void {
    this.tokens = tokens;
  }

  public clearTokens(): void {
    this.tokens = null;
  }

  // ─── Raw request helpers ─────────────────────────────────────────

  public async get(path: string): Promise<APIResponse> {
    return this.request.get(`${this.baseUrl}${path}`, {
      headers: this.headers(),
    });
  }

  public async post(path: string, body?: Record<string, unknown>): Promise<APIResponse> {
    return this.request.post(`${this.baseUrl}${path}`, {
      headers: this.headers(),
      data: body,
    });
  }

  public async put(path: string, body?: Record<string, unknown>): Promise<APIResponse> {
    return this.request.put(`${this.baseUrl}${path}`, {
      headers: this.headers(),
      data: body,
    });
  }

  public async patch(path: string, body?: Record<string, unknown>): Promise<APIResponse> {
    return this.request.fetch(`${this.baseUrl}${path}`, {
      method: 'PATCH',
      headers: this.headers(),
      data: body,
    });
  }

  public async del(path: string): Promise<APIResponse> {
    return this.request.delete(`${this.baseUrl}${path}`, {
      headers: this.headers(),
    });
  }

  public async s3Put(
    url: string,
    body: Buffer | string,
    contentType: string,
  ): Promise<APIResponse> {
    return this.request.put(url, {
      headers: { 'Content-Type': contentType },
      data: body,
    });
  }

  // ─── Convenience helpers ─────────────────────────────────────────

  public async register(
    email: string,
    password: string,
    displayName?: string,
  ): Promise<APIResponse> {
    return this.post('/v1/auth/registrations', {
      email,
      password,
      ...(displayName ? { displayName } : {}),
    });
  }

  public async login(
    email: string,
    password: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const res = await this.post('/v1/auth/login', { email, password });
    if (!res.ok()) throw new Error(`Login failed: ${res.status()} ${await res.text()}`);
    const body = (await res.json()) as Record<string, string>;
    const tokens: AuthTokens = {
      accessToken: body['accessToken'] ?? '',
      refreshToken: body['refreshToken'] ?? '',
    };
    this.setTokens(tokens);
    return tokens;
  }

  /**
   * Registers a trader, verifies its email address and signs it in, leaving
   * the client authenticated as that trader.
   *
   * The API only serves a user whose address is verified: a fresh
   * registration is PENDING_VERIFICATION and, while login still issues tokens
   * for it, every authenticated route answers 401 until the address is
   * verified.
   */
  public async signup(
    email: string,
    password: string,
    displayName = 'Test Trader',
  ): Promise<AuthTokens> {
    await this.registerVerifiedTrader(email, password, displayName);
    return this.login(email, password);
  }

  public async registerVerifiedTrader(
    email: string,
    password: string,
    displayName?: string,
  ): Promise<void> {
    const res = await this.register(email, password, displayName);
    if (res.status() !== 201) {
      throw new Error(`Registration failed: ${res.status()} ${await res.text()}`);
    }
    const verified = await this.post('/v1/auth/email-verifications', {
      token: await this.verificationCode(email),
    });
    if (!verified.ok()) {
      throw new Error(`Email verification failed: ${verified.status()} ${await verified.text()}`);
    }
  }

  /**
   * The verification code the registration mail carries, read from Mailpit.
   * The mail is sent before registration answers, so this only waits for the
   * catcher to index it.
   */
  public async verificationCode(email: string): Promise<string> {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const search = await this.request.get(
        `${this.mailpitApiUrl}/search?query=${encodeURIComponent(`to:${email}`)}`,
      );
      if (search.ok()) {
        const { messages } = (await search.json()) as { messages?: Array<{ ID: string }> };
        const newest = messages?.[0];
        const message = newest
          ? await this.request.get(`${this.mailpitApiUrl}/message/${newest.ID}`)
          : null;
        if (message?.ok()) {
          const body = (await message.json()) as { Text?: string };
          const code = /\b([0-9a-f]{12})\b/iu.exec(body.Text ?? '')?.[1];
          if (code) return code;
        }
      }
      await sleep(250);
    }
    throw new Error(`No verification mail for ${email} reached Mailpit`);
  }

  // ─── Private ─────────────────────────────────────────────────────

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.tokens) {
      headers['Authorization'] = `Bearer ${this.tokens.accessToken}`;
    }
    return headers;
  }
}

// ─── Helpers ───────────────────────────────────────────────────────

export function randomEmail(): string {
  return `test-${randomHex(8)}@ruachtrader-test.io`;
}

export function randomHex(length: number): string {
  const chars = '0123456789abcdef';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * 16));
  }
  return result;
}

export function validPassword(): string {
  return 'TestP@ssw0rd123!';
}

export function shortPassword(): string {
  return 'Short1!';
}

export async function expectJson(res: APIResponse): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

export async function expectJsonArray(res: APIResponse): Promise<Array<Record<string, unknown>>> {
  return (await res.json()) as Array<Record<string, unknown>>;
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
}

export async function waitForCondition(
  poll: () => Promise<boolean>,
  options: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<void> {
  const timeout = options.timeoutMs ?? 30_000;
  const interval = options.intervalMs ?? 1_000;
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await poll()) return;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  throw new Error(`Condition not met within ${timeout}ms`);
}

export async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}
