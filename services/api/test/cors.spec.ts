import { createApiCorsOptions } from '../src/cors';

describe('API CORS policy', () => {
  it('allows only the local Flutter web preview outside production', () => {
    expect(createApiCorsOptions('development')).toEqual({
      origin: ['http://localhost:8085', 'http://127.0.0.1:8085'],
      credentials: false,
    });
  });

  it('disables browser cross-origin access in production', () => {
    expect(createApiCorsOptions('production')).toEqual({
      origin: false,
      credentials: false,
    });
  });
});
