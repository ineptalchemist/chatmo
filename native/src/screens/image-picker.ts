// Native image acquisition (D38 slice E): camera capture or gallery pick via
// @capacitor/camera (API 37 audit in docs/native.md), converted to raw bytes
// and a sniffed MIME type. The plugin is loaded lazily so Node/Vitest never
// evaluates native plugin code; tests inject a fake camera module. Errors are
// classified (cancelled, permission denied, capture failed) and no photo
// bytes, paths, URIs or raw plugin messages are logged or retained here.
// Tests: native/test/screens-image-picker.test.ts.
import { detectImageMimeType } from '../../../shared/image-type';

export type ImagePickSource = 'camera' | 'gallery';

export interface PickedImage {
  bytes: Uint8Array;
  mime: string;
  fileName?: string;
}

export type ImagePickErrorCode = 'cancelled' | 'permission_denied' | 'capture_failed';

export class ImagePickError extends Error {
  readonly code: ImagePickErrorCode;

  constructor(code: ImagePickErrorCode, message: string) {
    super(message);
    this.name = 'ImagePickError';
    this.code = code;
  }
}

export interface ImagePicker {
  pick(source: ImagePickSource, options?: { signal?: AbortSignal }): Promise<PickedImage>;
}

/** Structural subset of @capacitor/camera used by the wrapper. */
export interface CameraMediaResult {
  type?: number;
  uri?: string;
  webPath?: string;
  thumbnail?: string;
  format?: string;
  metadata?: { format?: string; size?: number };
}

/**
 * Module shape of @capacitor/camera v9: the plugin methods live on the
 * exported `Camera` object (`export { Camera, ... }`), while the enums
 * (`MediaTypeSelection`, `EncodingType`) are top-level named exports.
 */
export interface CameraPluginLike {
  takePhoto(options: Record<string, unknown>): Promise<CameraMediaResult>;
  chooseFromGallery(options: Record<string, unknown>): Promise<{ results?: CameraMediaResult[] }>;
}

export interface CameraModuleLike {
  Camera: CameraPluginLike;
  MediaTypeSelection?: { Photo?: number };
  EncodingType?: { JPEG?: number; PNG?: number };
}

export type CameraModuleLoader = () => Promise<CameraModuleLike>;
export type FetchLike = (input: string, init?: RequestInit) => Promise<ResponseLike>;

export interface ResponseLike {
  ok?: boolean;
  status?: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface CapacitorImagePickerOptions {
  loadCamera?: CameraModuleLoader;
  fetchImpl?: FetchLike;
}

const CANCELLED_CODES = new Set([
  'OS-PLUG-CAMR-0006', // takePhoto cancelled
  'OS-PLUG-CAMR-0020', // chooseFromGallery cancelled
  'OS-PLUG-CAMR-0013', // edit cancelled
  'OS-PLUG-CAMR-0017', // record video cancelled
]);
const PERMISSION_CODES = new Set([
  'OS-PLUG-CAMR-0003', // camera permission denied
  'OS-PLUG-CAMR-0005', // gallery permission denied
]);

/** Classify a plugin rejection without keeping its raw message. */
export function classifyImagePickError(error: unknown): ImagePickErrorCode {
  if (error instanceof ImagePickError) return error.code;
  const candidate =
    error && typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : null;
  const code = typeof candidate?.code === 'string' ? candidate.code : '';
  const message = (
    typeof candidate?.message === 'string'
      ? candidate.message
      : error instanceof Error
        ? error.message
        : ''
  ).toLowerCase();
  if (CANCELLED_CODES.has(code) || message.includes('cancel')) return 'cancelled';
  if (
    PERMISSION_CODES.has(code) ||
    message.includes('permission') ||
    message.includes('denied') ||
    message.includes('not allowed')
  ) {
    return 'permission_denied';
  }
  return 'capture_failed';
}

function pickError(code: ImagePickErrorCode): ImagePickError {
  if (code === 'cancelled') return new ImagePickError(code, 'Photo selection cancelled');
  if (code === 'permission_denied') {
    return new ImagePickError(code, 'Camera or photo permission was denied');
  }
  return new ImagePickError(code, 'Photo capture failed');
}

function mimeFromFormat(format: unknown): string {
  if (typeof format !== 'string') return '';
  const normalized = format.trim().toLowerCase();
  if (normalized === 'jpg' || normalized === 'jpeg') return 'image/jpeg';
  if (normalized === 'png') return 'image/png';
  if (normalized === 'webp') return 'image/webp';
  if (normalized === 'gif') return 'image/gif';
  return '';
}

function decodeBase64(value: string): Uint8Array | null {
  try {
    const binary = globalThis.atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function fetchBytes(webPath: unknown, fetchImpl: FetchLike): Promise<Uint8Array | null> {
  if (typeof webPath !== 'string' || webPath.length === 0) return null;
  try {
    const response = await fetchImpl(webPath);
    if (response && response.ok === false) return null;
    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    return bytes.byteLength > 0 ? bytes : null;
  } catch {
    return null;
  }
}

/**
 * Convert one plugin media result into bytes. Prefers the Capacitor webPath
 * fetch (full-resolution file or web object URL), falling back to the plugin's
 * base64 thumbnail when fetching is unavailable. Never trusts a declared type:
 * the MIME comes from the shared magic-byte sniff.
 */
export async function mediaResultToPickedImage(
  result: CameraMediaResult | undefined,
  fetchImpl: FetchLike,
): Promise<PickedImage> {
  if (!result || typeof result !== 'object') throw pickError('capture_failed');
  let bytes = await fetchBytes(result.webPath, fetchImpl);
  if (!bytes && typeof result.thumbnail === 'string' && result.thumbnail.length > 0) {
    bytes = decodeBase64(result.thumbnail);
  }
  if (!bytes || bytes.byteLength === 0) throw pickError('capture_failed');
  const detected = detectImageMimeType(bytes);
  const mime = detected ?? mimeFromFormat(result.metadata?.format ?? result.format);
  return { bytes, mime };
}

const defaultLoadCamera: CameraModuleLoader = async () =>
  (await import('@capacitor/camera')) as unknown as CameraModuleLike;

/**
 * Real picker over @capacitor/camera: Camera.takePhoto for the camera and
 * Camera.chooseFromGallery for the photo library (the v9 API; the legacy
 * getPhoto is deprecated; methods live on the Camera plugin object, not as
 * top-level module exports). Photos are requested full-quality, unedited and
 * without saving a second copy to the gallery.
 */
export function createCapacitorImagePicker(
  options: CapacitorImagePickerOptions = {},
): ImagePicker {
  const loadCamera = options.loadCamera ?? defaultLoadCamera;
  const fetchImpl: FetchLike =
    options.fetchImpl ??
    ((input, init) => {
      if (typeof fetch !== 'function') {
        return Promise.reject(new Error('fetch unavailable'));
      }
      return fetch(input, init);
    });

  return {
    async pick(source, pickOptions = {}) {
      if (source !== 'camera' && source !== 'gallery') throw pickError('capture_failed');
      if (pickOptions.signal?.aborted) throw pickError('cancelled');
      let camera: CameraModuleLike;
      try {
        camera = await loadCamera();
      } catch {
        throw pickError('capture_failed');
      }
      if (pickOptions.signal?.aborted) throw pickError('cancelled');

      let result: CameraMediaResult | undefined;
      try {
        if (source === 'camera') {
          result = await camera.Camera.takePhoto({
            quality: 100,
            correctOrientation: true,
            saveToGallery: false,
            editable: 'no',
            includeMetadata: false,
            webUseInput: true,
            ...(camera.EncodingType?.JPEG !== undefined
              ? { encodingType: camera.EncodingType.JPEG }
              : {}),
          });
        } else {
          const gallery = await camera.Camera.chooseFromGallery({
            ...(camera.MediaTypeSelection?.Photo !== undefined
              ? { mediaType: camera.MediaTypeSelection.Photo }
              : {}),
            allowMultipleSelection: false,
            quality: 100,
            correctOrientation: true,
            editable: 'no',
            includeMetadata: false,
            webUseInput: true,
          });
          result = Array.isArray(gallery?.results) ? gallery.results[0] : undefined;
        }
      } catch (error) {
        throw pickError(classifyImagePickError(error));
      }
      if (pickOptions.signal?.aborted) throw pickError('cancelled');
      return mediaResultToPickedImage(result, fetchImpl);
    },
  };
}
