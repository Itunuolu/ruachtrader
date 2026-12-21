const localWebOrigins = ['http://localhost:8085', 'http://127.0.0.1:8085'];

export function createApiCorsOptions(nodeEnvironment: 'development' | 'test' | 'production') {
  return {
    // The production API intentionally remains non-browser-cross-origin. The
    // local Flutter web preview is the only browser client enabled here.
    origin: nodeEnvironment === 'production' ? false : localWebOrigins,
    credentials: false,
  };
}
