import {
  createChartUploadSchema,
  validateChartImage,
} from '../src/chart-analysis/dto/chart-analysis.dto';

function png(width: number, height: number): Buffer {
  const body = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(body, 0);
  body.writeUInt32BE(13, 8);
  body.write('IHDR', 12, 'ascii');
  body.writeUInt32BE(width, 16);
  body.writeUInt32BE(height, 20);
  return body;
}

function jpeg(width: number, height: number): Buffer {
  const body = Buffer.alloc(41);
  let offset = 0;
  body.writeUInt16BE(0xffd8, offset);
  offset += 2;
  body.writeUInt16BE(0xffe0, offset);
  offset += 2;
  body.writeUInt16BE(16, offset);
  offset += 16;
  body.writeUInt16BE(0xffc0, offset);
  offset += 2;
  body.writeUInt16BE(17, offset);
  offset += 2;
  body[offset] = 8;
  body.writeUInt16BE(height, offset + 1);
  body.writeUInt16BE(width, offset + 3);
  body.writeUInt16BE(0xffd9, body.length - 2);
  return body;
}

describe('chart image boundary validation', () => {
  it('accepts bounded PNG dimensions from the actual file header', () => {
    expect(validateChartImage(png(1200, 800), 'image/png')).toEqual({
      valid: true,
      image: { mimeType: 'image/png', width: 1200, height: 800 },
    });
  });

  it('accepts bounded JPEG dimensions from a start-of-frame segment', () => {
    expect(validateChartImage(jpeg(1024, 768), 'image/jpeg')).toEqual({
      valid: true,
      image: { mimeType: 'image/jpeg', width: 1024, height: 768 },
    });
  });

  it('rejects a PNG renamed to JPEG', () => {
    expect(validateChartImage(png(800, 600), 'image/jpeg')).toMatchObject({
      valid: false,
      reasonCode: 'IMAGE_SIGNATURE_MISMATCH',
    });
  });

  it('rejects dimensions that can cause excessive image processing', () => {
    expect(validateChartImage(png(8192, 8192), 'image/png')).toMatchObject({
      valid: false,
      reasonCode: 'IMAGE_DIMENSIONS_UNSUPPORTED',
    });
  });

  it('rejects extension and MIME mismatches and unknown fields', () => {
    const parsed = createChartUploadSchema.safeParse({
      originalFilename: 'chart.png',
      fileSizeBytes: 1000,
      mimeType: 'image/jpeg',
      userId: 'not-authoritative',
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects path traversal in filenames', () => {
    const parsed = createChartUploadSchema.safeParse({
      originalFilename: '../chart.png',
      fileSizeBytes: 1000,
      mimeType: 'image/png',
    });
    expect(parsed.success).toBe(false);
  });
});
