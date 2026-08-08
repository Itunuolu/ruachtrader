import { adminApiBaseUrl, authenticateStaff, mapStaffRole } from '../src/lib/staff-api';

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn().mockResolvedValue(body),
  } as unknown as Response;
}

describe('staff API authentication', () => {
  const originalApiUrl = process.env['NEXT_PUBLIC_API_BASE_URL'];

  beforeEach(() => {
    process.env['NEXT_PUBLIC_API_BASE_URL'] = 'http://127.0.0.1:3001';
  });

  afterAll(() => {
    process.env['NEXT_PUBLIC_API_BASE_URL'] = originalApiUrl;
  });

  it('maps only approved staff roles', () => {
    expect(mapStaffRole('PLATFORM_ADMIN')).toBe('admin');
    expect(mapStaffRole('SUPPORT_AGENT')).toBe('support');
    expect(mapStaffRole('TRADER')).toBeNull();
    expect(mapStaffRole('TERMINAL_AGENT')).toBeNull();
  });

  it('rejects plaintext API transport in production', () => {
    expect(() =>
      adminApiBaseUrl({
        NODE_ENV: 'production',
        NEXT_PUBLIC_API_BASE_URL: 'http://api.example.test',
      }),
    ).toThrow('HTTPS');
  });

  it('authenticates through the API and never relies on local credential pairs', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, { accessToken: 'signed-access-token', expiresIn: 900 }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          id: 'staff-1',
          email: 'staff@example.test',
          displayName: 'Staff User',
          role: 'PLATFORM_ADMIN',
          status: 'ACTIVE',
        }),
      );

    const result = await authenticateStaff(
      'staff@example.test',
      'synthetic-test-password',
      fetchMock as unknown as typeof fetch,
    );

    expect(result?.user.role).toBe('admin');
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://127.0.0.1:3001/v1/auth/login',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('rejects a valid trader login and revokes its newly created session', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, { accessToken: 'trader-access-token', expiresIn: 900 }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          id: 'trader-1',
          email: 'trader@example.test',
          displayName: 'Trader',
          role: 'TRADER',
          status: 'ACTIVE',
        }),
      )
      .mockResolvedValueOnce(jsonResponse(204, null));

    await expect(
      authenticateStaff(
        'trader@example.test',
        'synthetic-test-password',
        fetchMock as unknown as typeof fetch,
      ),
    ).resolves.toBeNull();
    expect(fetchMock).toHaveBeenLastCalledWith(
      'http://127.0.0.1:3001/v1/auth/logout',
      expect.objectContaining({
        headers: { Authorization: 'Bearer trader-access-token' },
      }),
    );
  });
});
