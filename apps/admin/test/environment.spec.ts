import { loadAdminEnvironment } from '../src/environment';

describe('admin foundation environment', () => {
  it('validates public foundation configuration', () => {
    expect(
      loadAdminEnvironment({
        NEXT_PUBLIC_API_BASE_URL: 'http://127.0.0.1:3001',
        NEXT_PUBLIC_APP_NAME: 'RuachTrader Admin',
      }),
    ).toEqual({
      NEXT_PUBLIC_API_BASE_URL: 'http://127.0.0.1:3001',
      NEXT_PUBLIC_APP_NAME: 'RuachTrader Admin',
    });
  });
});
