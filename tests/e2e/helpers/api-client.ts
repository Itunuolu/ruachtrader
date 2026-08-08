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
  private adminSessionCookie: string | null = null;

  public constructor(
    private readonly baseUrl: string,
    private readonly request: APIRequestContext,
  ) {}

  // ─── Auth ────────────────────────────────────────────────────────

  public setTokens(tokens: AuthTokens): void {
    this.tokens = tokens;
  }

  public setAdminSession(cookie: string): void {
    this.adminSessionCookie = cookie;
  }

  public clearTokens(): void {
    this.tokens = null;
    this.adminSessionCookie = null;
  }

  // ─── Raw request helpers ─────────────────────────────────────────

  public async get(path: string, opts?: { admin?: boolean }): Promise<APIResponse> {
    return this.request.get(`${this.baseUrl}${path}`, {
      headers: this.headers(opts),
    });
  }

  public async post(
    path: string,
    body?: Record<string, unknown>,
    opts?: { admin?: boolean },
  ): Promise<APIResponse> {
    return this.request.post(`${this.baseUrl}${path}`, {
      headers: this.headers(opts),
      data: body,
    });
  }

  public async put(
    path: string,
    body?: Record<string, unknown>,
    opts?: { admin?: boolean },
  ): Promise<APIResponse> {
    return this.request.put(`${this.baseUrl}${path}`, {
      headers: this.headers(opts),
      data: body,
    });
  }

  public async patch(
    path: string,
    body?: Record<string, unknown>,
    opts?: { admin?: boolean },
  ): Promise<APIResponse> {
    return this.request.fetch(`${this.baseUrl}${path}`, {
      method: 'PATCH',
      headers: this.headers(opts),
      data: body,
    });
  }

  public async del(path: string, opts?: { admin?: boolean }): Promise<APIResponse> {
    return this.request.delete(`${this.baseUrl}${path}`, {
      headers: this.headers(opts),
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

  public async loginAsAdmin(email: string, password: string): Promise<string> {
    const res = await this.post('/api/auth/login', { email, password }, { admin: true });
    if (!res.ok()) throw new Error(`Admin login failed: ${res.status()}`);
    const setCookie = res.headers()['set-cookie'];
    if (!setCookie) throw new Error('No session cookie returned');
    this.adminSessionCookie = setCookie;
    return setCookie;
  }

  // ─── Private ─────────────────────────────────────────────────────

  private headers(opts?: { admin?: boolean }): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (opts?.admin && this.adminSessionCookie) {
      headers['Cookie'] = this.adminSessionCookie;
    } else if (this.tokens) {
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
