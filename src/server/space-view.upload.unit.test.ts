import { describe, expect, it } from 'vitest';
import {
  MAX_MEDIA_BLOB_BYTES,
  StoryUploadError,
  detectImageMimeType,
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
