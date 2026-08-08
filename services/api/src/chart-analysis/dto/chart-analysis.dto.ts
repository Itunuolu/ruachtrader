import { z } from 'zod';

export const MAX_CHART_IMAGE_SIZE = 10 * 1024 * 1024;
export const MAX_CHART_IMAGE_DIMENSION = 8192;
export const MAX_CHART_IMAGE_PIXELS = 25_000_000;
export const MIN_CHART_IMAGE_DIMENSION = 128;

export const chartMimeTypes = ['image/png', 'image/jpeg'] as const;
export type ChartMimeType = (typeof chartMimeTypes)[number];

const chartFileExtensions: Record<ChartMimeType, readonly string[]> = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
};

export const createChartUploadSchema = z
  .object({
    originalFilename: z.string().trim().min(1).max(255),
    fileSizeBytes: z.number().int().min(1).max(MAX_CHART_IMAGE_SIZE),
    mimeType: z.enum(chartMimeTypes),
  })
  .strict()
  .superRefine((input, context) => {
    if (!hasMatchingChartExtension(input.originalFilename, input.mimeType)) {
      context.addIssue({
        code: 'custom',
        path: ['originalFilename'],
        message: 'Filename extension does not match the selected image type',
      });
    }
    if (!isSafeChartFilename(input.originalFilename)) {
      context.addIssue({
        code: 'custom',
        path: ['originalFilename'],
        message: 'Invalid filename',
      });
    }
  });

export type CreateChartUploadInput = z.infer<typeof createChartUploadSchema>;

export const chartAnalysisIdSchema = z.string().uuid();

export function normalizeChartFilename(filename: string): string {
  return filename
    .replace(/[/\\<>:"|?*\x00-\x1f]/gu, '_')
    .trim()
    .slice(0, 255);
}

export function isSafeChartFilename(filename: string): boolean {
  const decoded = filename.replace(/%[0-9a-fA-F]{2}/gu, '').toLowerCase();
  return (
    filename === filename.trim() &&
    !decoded.includes('..') &&
    !decoded.includes('/') &&
    !decoded.includes('\\')
  );
}

export function hasMatchingChartExtension(filename: string, mimeType: ChartMimeType): boolean {
  const lower = filename.toLowerCase();
  return chartFileExtensions[mimeType].some((extension) => lower.endsWith(extension));
}

export interface ValidatedChartImage {
  readonly mimeType: ChartMimeType;
  readonly width: number;
  readonly height: number;
}

export type ChartImageValidationResult =
  | { readonly valid: true; readonly image: ValidatedChartImage }
  | { readonly valid: false; readonly reasonCode: string; readonly message: string };

export function validateChartImage(
  body: Buffer,
  declaredMimeType: ChartMimeType,
): ChartImageValidationResult {
  if (body.length === 0 || body.length > MAX_CHART_IMAGE_SIZE) {
    return reject('INVALID_IMAGE_SIZE', 'Chart image size is outside the allowed range');
  }

  const parsed =
    declaredMimeType === 'image/png' ? parsePngDimensions(body) : parseJpegDimensions(body);
  if (parsed === null) {
    return reject(
      'IMAGE_SIGNATURE_MISMATCH',
      'Uploaded content is not a valid image of the declared type',
    );
  }

  if (
    parsed.width < MIN_CHART_IMAGE_DIMENSION ||
    parsed.height < MIN_CHART_IMAGE_DIMENSION ||
    parsed.width > MAX_CHART_IMAGE_DIMENSION ||
    parsed.height > MAX_CHART_IMAGE_DIMENSION ||
    parsed.width * parsed.height > MAX_CHART_IMAGE_PIXELS
  ) {
    return reject(
      'IMAGE_DIMENSIONS_UNSUPPORTED',
      'Chart image dimensions are outside the allowed range',
    );
  }

  return {
    valid: true,
    image: {
      mimeType: declaredMimeType,
      width: parsed.width,
      height: parsed.height,
    },
  };
}

function reject(reasonCode: string, message: string): ChartImageValidationResult {
  return { valid: false, reasonCode, message };
}

function parsePngDimensions(body: Buffer): { width: number; height: number } | null {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (
    body.length < 33 ||
    !body.subarray(0, signature.length).equals(signature) ||
    body.subarray(12, 16).toString('ascii') !== 'IHDR'
  ) {
    return null;
  }
  const width = body.readUInt32BE(16);
  const height = body.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

function parseJpegDimensions(body: Buffer): { width: number; height: number } | null {
  if (
    body.length < 12 ||
    body[0] !== 0xff ||
    body[1] !== 0xd8 ||
    body[body.length - 2] !== 0xff ||
    body[body.length - 1] !== 0xd9
  ) {
    return null;
  }

  const startOfFrameMarkers = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
  ]);
  let offset = 2;

  while (offset + 3 < body.length) {
    while (offset < body.length && body[offset] === 0xff) offset += 1;
    if (offset >= body.length) return null;

    const marker = body[offset];
    offset += 1;
    if (marker === undefined || marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > body.length) return null;

    const segmentLength = body.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > body.length) return null;

    if (startOfFrameMarkers.has(marker)) {
      if (segmentLength < 7) return null;
      const height = body.readUInt16BE(offset + 3);
      const width = body.readUInt16BE(offset + 5);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    offset += segmentLength;
  }
  return null;
}
