import { describe, expect, it, vi } from 'vitest';
import type { BlobRef } from '@atproto/lex';
import {
  BlobValidationError,
  fetchBlobBytes,
  fetchImageBlob,
  uploadImageBlob,
  validateImageBytes,
  type BlobBytesSource,
  type BlobUploadClient,
} from '../src/data/blobs';
import { MAX_AVATAR_BYTES, MAX_MEDIA_BLOB_BYTES } from '../src/data/blobs';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x00,
]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);

describe('image validation (D38)', () => {
  it('accepts the shared magic-byte image types and reports the sniffed MIME', () => {
    expect(validateImageBytes(PNG).mimeType).toBe('image/png');
    expect(validateImageBytes(JPEG).mimeType).toBe('image/jpeg');
    expect(validateImageBytes(WEBP).mimeType).toBe('image/webp');
  });

  it('rejects unsupported, empty and oversized images', () => {
    expect(() => validateImageBytes(GIF)).toThrow(BlobValidationError);
    try {
      validateImageBytes(GIF);
    } catch (error) {
      expect((error as BlobValidationError).code).toBe('unsupported_image_type');
    }
    expect(() => validateImageBytes(new Uint8Array(0))).toThrow(BlobValidationError);
    const oversized = new Uint8Array(MAX_MEDIA_BLOB_BYTES + 1);
    oversized.set(PNG);
    try {
      validateImageBytes(oversized);
      throw new Error('expected rejection');
    } catch (error) {
      expect(error).toBeInstanceOf(BlobValidationError);
      expect((error as BlobValidationError).code).toBe('image_too_large');
    }
    expect(() => validateImageBytes(PNG, { maxBytes: 4 })).toThrow(BlobValidationError);
    expect(MAX_AVATAR_BYTES).toBe(2 * 1024 * 1024);
  });
});

describe('image upload', () => {
  it('uploads with the sniffed MIME encoding and returns the cid', async () => {
    const calls: Array<{ body: Uint8Array; options?: { encoding?: string; signal?: AbortSignal } }> = [];
    const fakeBlob = { cid: 'bafyuploaded' } as unknown as BlobRef;
    const client: BlobUploadClient = {
      async uploadBlob(body, options) {
        calls.push({ body, ...(options ? { options } : {}) });
        return { body: { blob: fakeBlob } };
      },
    };
    const uploaded = await uploadImageBlob(client, PNG);
    expect(uploaded).toMatchObject({
      blob: fakeBlob,
      cid: 'bafyuploaded',
      mimeType: 'image/png',
      size: PNG.byteLength,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toBe(PNG);
    expect(calls[0]?.options?.encoding).toBe('image/png');
  });

  it('rejects unsupported types and oversize bytes before uploading', async () => {
    const uploadBlob = vi.fn(async () => ({
      body: { blob: { cid: 'never' } as unknown as BlobRef },
    }));
    const client: BlobUploadClient = { uploadBlob };
    await expect(uploadImageBlob(client, GIF)).rejects.toMatchObject({
      code: 'unsupported_image_type',
    });
    await expect(
      uploadImageBlob(client, new Uint8Array(MAX_MEDIA_BLOB_BYTES + 1)),
    ).rejects.toMatchObject({ code: 'image_too_large' });
    expect(uploadBlob).not.toHaveBeenCalled();
  });
});

describe('blob fetch', () => {
  it('normalizes blob bytes from Uint8Array and ArrayBuffer', async () => {
    const source: BlobBytesSource = {
      getBlob: async () => ({ body: PNG }),
    };
    expect(await fetchBlobBytes(source, { repo: 'did:plc:a', cid: 'cid' })).toEqual(PNG);

    const arrayBufferSource: BlobBytesSource = {
      getBlob: async () => ({ body: PNG.slice().buffer }),
    };
    expect(await fetchBlobBytes(arrayBufferSource, { repo: 'did:plc:a', cid: 'cid' })).toEqual(PNG);
  });

  it('validates magic bytes and enforces size caps', async () => {
    const pngSource: BlobBytesSource = { getBlob: async () => ({ body: PNG }) };
    const image = await fetchImageBlob(pngSource, { repo: 'did:plc:a', cid: 'cid' });
    expect(image.mimeType).toBe('image/png');

    const gifSource: BlobBytesSource = { getBlob: async () => ({ body: GIF }) };
    await expect(fetchImageBlob(gifSource, { repo: 'did:plc:a', cid: 'cid' })).rejects.toMatchObject({
      code: 'unsupported_image_type',
    });

    const bigSource: BlobBytesSource = {
      getBlob: async () => ({ body: new Uint8Array(MAX_MEDIA_BLOB_BYTES + 1) }),
    };
    await expect(
      fetchBlobBytes(bigSource, { repo: 'did:plc:a', cid: 'cid' }),
    ).rejects.toMatchObject({ code: 'image_too_large' });

    const avatarBigSource: BlobBytesSource = {
      getBlob: async () => ({ body: new Uint8Array(MAX_AVATAR_BYTES + 1) }),
    };
    await expect(
      fetchImageBlob(avatarBigSource, { repo: 'did:plc:a', cid: 'cid', maxBytes: MAX_AVATAR_BYTES }),
    ).rejects.toMatchObject({ code: 'image_too_large' });
  });
});
