import {
  createDeleteObjectCommand,
  loadStorageConfiguration,
} from '../src/artifacts/storage.service';

describe('private object storage configuration', () => {
  it('requires scoped API credentials instead of MinIO root credentials', () => {
    expect(() =>
      loadStorageConfiguration({
        NODE_ENV: 'test',
        MINIO_BUCKET: 'private-artifacts',
        S3_ENDPOINT: 'http://127.0.0.1:9000',
        S3_REGION: 'local',
        MINIO_ROOT_USER: 'root-is-not-an-app-credential',
        MINIO_ROOT_PASSWORD: 'root-is-not-an-app-credential',
      }),
    ).toThrow('S3_API_ACCESS_KEY');
  });

  it('rejects plaintext object storage transport in production', () => {
    expect(() =>
      loadStorageConfiguration({
        NODE_ENV: 'production',
        MINIO_BUCKET: 'private-artifacts',
        S3_ENDPOINT: 'http://storage.example.test',
        S3_REGION: 'region-1',
        S3_API_ACCESS_KEY: 'api-user',
        S3_API_SECRET_KEY: 'synthetic-test-secret',
      }),
    ).toThrow('HTTPS');
  });

  it('uses the S3 delete operation for cleanup', () => {
    const command = createDeleteObjectCommand('private-artifacts', 'users/u1/artifact.ex5');
    expect(command.input).toEqual({
      Bucket: 'private-artifacts',
      Key: 'users/u1/artifact.ex5',
    });
  });
});
