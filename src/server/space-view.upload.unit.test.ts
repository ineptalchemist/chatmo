import { describe, expect, it } from 'vitest';
import {
  HomeUploadError,
  MAX_MEDIA_BLOB_BYTES,
  StoryUploadError,
  detectImageMimeType,
  validateHomeImageUpload,
  validateHomeUploads,
  validateStoryUpload,
} from './space-view';
import { MAX_MEDIA_BLOB_BYTES as REQUEST_MAX_MEDIA_BLOB_BYTES } from './request-limits';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);

describe('story upload content checks (#67)', () => {
  it('detects JPEG, PNG and WebP from bytes and rejects other data', () => {
    expect(detectImageMimeType(PNG)).toBe('image/png');
    expect(detectImageMimeType(JPEG)).toBe('image/jpeg');
    expect(detectImageMimeType(WEBP)).toBe('image/webp');
    expect(detectImageMimeType(GIF)).toBeNull();
    expect(detectImageMimeType(new Uint8Array())).toBeNull();
    expect(detectImageMimeType(PNG.slice(0, 7))).toBeNull();
  });

  it('requires image bytes that match the declared type, not just the MIME string', () => {
    expect(validateStoryUpload(PNG, 'image/png', 'caption')).toContain('caption');
    expect(() => validateStoryUpload(new TextEncoder().encode('not an image'), 'image/png')).toThrow(
      StoryUploadError,
    );
    expect(() => validateStoryUpload(GIF, 'image/png')).toThrow(/not a JPEG, PNG or WebP/);
    expect(() => validateStoryUpload(PNG, 'image/jpeg')).toThrow(/does not match/);
    expect(() => validateStoryUpload(PNG, 'image/gif')).toThrow(/unsupported type/);
    expect(() => validateStoryUpload(new Uint8Array(), 'image/png')).toThrow(
      /story image is required/,
    );
    expect(() => validateStoryUpload(PNG, 'image/png', 'x'.repeat(201))).toThrow();
  });

  it('shares one media size constant between upload validation and request limits', () => {
    expect(MAX_MEDIA_BLOB_BYTES).toBe(10 * 1024 * 1024);
    expect(REQUEST_MAX_MEDIA_BLOB_BYTES).toBe(MAX_MEDIA_BLOB_BYTES);
    const oversized = new Uint8Array(MAX_MEDIA_BLOB_BYTES + 1);
    oversized.set(PNG);
    expect(() => validateStoryUpload(oversized, 'image/png')).toThrow(/exceeds/);
  });
});

describe('home upload content checks (D42)', () => {
  it('accepts every accepted image type with matching magic bytes', () => {
    expect(() => validateHomeImageUpload('home banner', { data: PNG, mime: 'image/png' })).not.toThrow();
    expect(() => validateHomeImageUpload('home photos[0]', { data: JPEG, mime: 'image/jpeg' })).not.toThrow();
    expect(() => validateHomeImageUpload('home photos[1]', { data: WEBP, mime: 'image/webp' })).not.toThrow();
    expect(() =>
      validateHomeUploads({
        banner: { data: PNG, mime: 'image/png' },
        photos: [{ keep: 0 }, { data: JPEG, mime: 'image/jpeg' }],
      }),
    ).not.toThrow();
    expect(() => validateHomeUploads({ banner: null, photos: [] })).not.toThrow();
  });

  it('rejects unsupported, mismatched, empty and oversized home images', () => {
    expect(() => validateHomeImageUpload('home banner', { data: PNG, mime: 'application/octet-stream' })).toThrow(
      HomeUploadError,
    );
    expect(() => validateHomeImageUpload('home banner', { data: PNG, mime: 'application/octet-stream' })).toThrow(
      /unsupported type/,
    );
    expect(() => validateHomeImageUpload('home banner', { data: GIF, mime: 'image/png' })).toThrow(
      /not a JPEG, PNG or WebP/,
    );
    expect(() => validateHomeImageUpload('home banner', { data: PNG, mime: 'image/jpeg' })).toThrow(
      /does not match/,
    );
    expect(() => validateHomeImageUpload('home banner', { data: new Uint8Array(), mime: 'image/png' })).toThrow(
      /image is required/,
    );
    expect(() =>
      validateHomeImageUpload('home banner', { data: 'nope' as unknown as Uint8Array, mime: 'image/png' }),
    ).toThrow(/must be a Uint8Array/);
    const oversized = new Uint8Array(MAX_MEDIA_BLOB_BYTES + 1);
    oversized.set(PNG);
    expect(() => validateHomeImageUpload('home banner', { data: oversized, mime: 'image/png' })).toThrow(
      /exceeds/,
    );
  });

  it('validates the home photo plan shape and limits', () => {
    const upload = { data: PNG, mime: 'image/png' };
    expect(() =>
      validateHomeUploads({ photos: [upload, upload, upload, upload, upload] }),
    ).toThrow(/at most 4 photos/);
    expect(() => validateHomeUploads({ photos: 'nope' as never })).toThrow(/must be an array/);
    expect(() => validateHomeUploads({ photos: [{ keep: -1 }] })).toThrow(/non-negative integer/);
    expect(() => validateHomeUploads({ photos: [{ keep: 1.5 }] })).toThrow(/non-negative integer/);
    expect(() => validateHomeUploads({ photos: [{ keep: 0, extra: true } as never] })).toThrow(
      /non-negative integer/,
    );
  });
});
