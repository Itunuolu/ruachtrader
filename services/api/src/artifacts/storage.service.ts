import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';

export interface StorageConfiguration {
  readonly bucket: string;
  readonly endpoint: string;
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

function requireStorageValue(source: Record<string, string | undefined>, key: string): string {
  const value = source[key];
  if (!value) throw new Error(`${key} is required`);
  return value;
}

export function loadStorageConfiguration(
  source: Record<string, string | undefined> = process.env,
): StorageConfiguration {
  const required = [
    'MINIO_BUCKET',
    'S3_ENDPOINT',
    'S3_REGION',
    'S3_API_ACCESS_KEY',
    'S3_API_SECRET_KEY',
  ] as const;
  const values = Object.fromEntries(
    required.map((key) => [key, requireStorageValue(source, key)]),
  ) as Record<(typeof required)[number], string>;
  const endpoint = new URL(values.S3_ENDPOINT);
  if (!['http:', 'https:'].includes(endpoint.protocol)) {
    throw new Error('S3_ENDPOINT must use HTTP or HTTPS');
  }
  if (source['NODE_ENV'] === 'production' && endpoint.protocol !== 'https:') {
    throw new Error('S3_ENDPOINT must use HTTPS in production');
  }
  return {
    bucket: values.MINIO_BUCKET,
    endpoint: endpoint.toString().replace(/\/$/u, ''),
    region: values.S3_REGION,
    accessKeyId: values.S3_API_ACCESS_KEY,
    secretAccessKey: values.S3_API_SECRET_KEY,
  };
}

export function createDeleteObjectCommand(bucket: string, key: string): DeleteObjectCommand {
  return new DeleteObjectCommand({ Bucket: bucket, Key: key });
}

@Injectable()
export class StorageService {
  private readonly client: S3Client;
  private readonly bucket: string;

  public constructor() {
    const configuration = loadStorageConfiguration();
    this.bucket = configuration.bucket;
    this.client = new S3Client({
      endpoint: configuration.endpoint,
      region: configuration.region,
      credentials: {
        accessKeyId: configuration.accessKeyId,
        secretAccessKey: configuration.secretAccessKey,
      },
      forcePathStyle: true,
    });
  }

  public async createPresignedPutUrl(
    key: string,
    contentLength: number,
    expiresInSeconds = 300,
  ): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentLength: contentLength,
    });
    return getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
  }

  public async createPresignedGetUrl(key: string, expiresInSeconds = 60): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentDisposition: 'attachment',
    });
    return getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
  }

  public async getObject(key: string): Promise<{ body: Buffer; contentLength: number } | null> {
    try {
      const command = new GetObjectCommand({ Bucket: this.bucket, Key: key });
      const response = await this.client.send(command);
      if (!response.Body) return null;
      const body = await response.Body.transformToByteArray();
      return {
        body: Buffer.from(body),
        contentLength: response.ContentLength ?? body.length,
      };
    } catch {
      return null;
    }
  }

  public async copyObject(sourceKey: string, destKey: string): Promise<void> {
    await this.client.send(
      new CopyObjectCommand({
        Bucket: this.bucket,
        CopySource: `/${this.bucket}/${sourceKey}`,
        Key: destKey,
      }),
    );
  }

  public async deleteObject(key: string): Promise<void> {
    await this.client.send(createDeleteObjectCommand(this.bucket, key));
  }
}
