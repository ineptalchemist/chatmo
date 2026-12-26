// Native blob helpers (D38): upload image blobs only after the shared
// magic-byte sniff (shared/image-type) and the 10 MiB media cap
// (shared/media-limits); fetch blob bytes from a space with the same bounds.
// Tests: native/test/data-blobs.test.ts.
import { getBlobCidString, type BlobRef } from '@atproto/lex';
import {
  detectImageMimeType,
  type AcceptedImageMimeType,
} from '../../../shared/image-type';
import { MAX_AVATAR_BYTES, MAX_MEDIA_BLOB_BYTES } from '../../../shared/media-limits';

export type BlobValidationCode = 'image_too_large' | 'unsupported_image_type';

export class BlobValidationError extends Error {
  readonly code: BlobValidationCode;

  constructor(code: BlobValidationCode, message: string) {
    super(message);
    this.name = 'BlobValidationError';
    this.code = code;
  }
}

export interface ValidatedImage {
  bytes: Uint8Array;
  mimeType: AcceptedImageMimeType;
}

export interface ValidateImageOptions {
  maxBytes?: number;
}

/**
 * Validate image bytes: non-empty, under the size cap and matching one of the
 * accepted magic-byte signatures. The declared MIME type is never trusted.
 */
export function validateImageBytes(
  bytes: Uint8Array,
  options: ValidateImageOptions = {},
): ValidatedImage {
  const maxBytes = options.maxBytes ?? MAX_MEDIA_BLOB_BYTES;
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Image bytes must be a Uint8Array');
  if (bytes.byteLength > maxBytes) {
    throw new BlobValidationError('image_too_large', 'Image exceeds the size limit');
  }
  if (bytes.byteLength === 0) {
    throw new BlobValidationError('unsupported_image_type', 'Image bytes are empty');
  }
  const mimeType = detectImageMimeType(bytes);
  if (!mimeType) {
    throw new BlobValidationError('unsupported_image_type', 'Unsupported image type');
  }
  return { bytes, mimeType };
}

export interface BlobUploadClient {
  uploadBlob(
    body: Uint8Array,
    options?: { encoding?: string; signal?: AbortSignal },
  ): Promise<{ body: { blob: BlobRef } }>;
}

export interface UploadedImageBlob {
  blob: BlobRef;
  cid: string;
  mimeType: AcceptedImageMimeType;
  size: number;
}

export interface UploadImageOptions extends ValidateImageOptions {
  signal?: AbortSignal;
}

/** Validate then upload an image blob; the encoding is the sniffed MIME type. */
export async function uploadImageBlob(
  client: BlobUploadClient,
  bytes: Uint8Array,
  options: UploadImageOptions = {},
): Promise<UploadedImageBlob> {
  const validated = validateImageBytes(bytes, {
    ...(options.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
  });
  const result = await client.uploadBlob(validated.bytes, {
    encoding: validated.mimeType,
    ...(options.signal ? { signal: options.signal } : {}),
  });
  const blob = result?.body?.blob;
  if (!blob) throw new TypeError('Blob upload response is missing the blob reference');
  return {
    blob,
    cid: getBlobCidString(blob),
    mimeType: validated.mimeType,
    size: validated.bytes.byteLength,
  };
}

export interface BlobBytesSource {
  getBlob(options: {
    repo: string;
    cid: string;
    signal?: AbortSignal;
  }): Promise<{ body?: unknown; encoding?: string }>;
}

export interface FetchBlobOptions {
  repo: string;
  cid: string;
  maxBytes?: number;
  signal?: AbortSignal;
}

function toBytes(body: unknown): Uint8Array {
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (ArrayBuffer.isView(body)) {
    return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  }
  if (Array.isArray(body)) return Uint8Array.from(body as number[]);
  return new Uint8Array(0);
}

/** Fetch raw blob bytes from a space, enforcing the byte cap. */
export async function fetchBlobBytes(
  source: BlobBytesSource,
  options: FetchBlobOptions,
): Promise<Uint8Array> {
  const maxBytes = options.maxBytes ?? MAX_MEDIA_BLOB_BYTES;
  const result = await source.getBlob({
    repo: options.repo,
    cid: options.cid,
    ...(options.signal ? { signal: options.signal } : {}),
  });
  const bytes = toBytes(result?.body);
  if (bytes.byteLength > maxBytes) {
    throw new BlobValidationError('image_too_large', 'Blob exceeds the size limit');
  }
  return bytes;
}

/** Fetch a space image blob and validate its magic bytes and size cap. */
export async function fetchImageBlob(
  source: BlobBytesSource,
  options: FetchBlobOptions,
): Promise<ValidatedImage> {
  const bytes = await fetchBlobBytes(source, options);
  return validateImageBytes(bytes, {
    ...(options.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
  });
}

export { MAX_AVATAR_BYTES, MAX_MEDIA_BLOB_BYTES };
