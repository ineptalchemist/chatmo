import { describe, expect, it, vi } from 'vitest';
import {
  ImagePickError,
  classifyImagePickError,
  createCapacitorImagePicker,
  mediaResultToPickedImage,
  type CameraModuleLike,
  type ResponseLike,
} from '../src/screens/image-picker';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 5, 6, 7, 8]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 10, 11]);

function pngBase64(): string {
  return Buffer.from(PNG).toString('base64');
}

function fakeResponse(bytes: Uint8Array, ok = true): ResponseLike {
  const copy = new Uint8Array(bytes);
  return {
    ok,
    status: ok ? 200 : 404,
    async arrayBuffer() {
      return copy.buffer;
    },
  };
}

type FakeCameraPlugin = {
  takePhoto: ReturnType<typeof vi.fn>;
  chooseFromGallery: ReturnType<typeof vi.fn>;
};

/**
 * Mirrors the real @capacitor/camera v9 module shape: `export { Camera, ... }`
 * where the plugin methods live on the `Camera` object, plus the top-level
 * `MediaTypeSelection` and `EncodingType` enums.
 */
function fakeCamera(
  overrides: {
    Camera?: Partial<FakeCameraPlugin>;
    MediaTypeSelection?: { Photo?: number; Video?: number; All?: number };
    EncodingType?: { JPEG?: number; PNG?: number };
  } = {},
): CameraModuleLike & { Camera: FakeCameraPlugin } {
  const module = {
    Camera: {
      takePhoto: vi.fn(async () => ({ webPath: 'https://localhost/photo.png' })),
      chooseFromGallery: vi.fn(async () => ({
        results: [{ webPath: 'https://localhost/gallery.png' }],
      })),
      ...overrides.Camera,
    },
    MediaTypeSelection: overrides.MediaTypeSelection ?? { Photo: 0, Video: 1, All: 2 },
    EncodingType: overrides.EncodingType ?? { JPEG: 0, PNG: 1 },
  };
  return module as unknown as CameraModuleLike & { Camera: FakeCameraPlugin };
}

describe('native image picker wrapper (D38 slice E)', () => {
  it('exposes the @capacitor/camera v9 module shape (methods on Camera, enums top-level)', () => {
    const camera = fakeCamera();
    expect(typeof camera.Camera.takePhoto).toBe('function');
    expect(typeof camera.Camera.chooseFromGallery).toBe('function');
    expect('takePhoto' in camera).toBe(false);
    expect('chooseFromGallery' in camera).toBe(false);
    expect(camera.MediaTypeSelection?.Photo).toBe(0);
    expect(camera.EncodingType?.JPEG).toBe(0);
  });

  it('lazily loads the camera module and captures a full-quality unedited photo', async () => {
    const camera = fakeCamera();
    const loader = vi.fn(async () => camera);
    const fetchImpl = vi.fn(async () => fakeResponse(PNG));
    const picker = createCapacitorImagePicker({ loadCamera: loader, fetchImpl });
    expect(loader).not.toHaveBeenCalled();

    const picked = await picker.pick('camera');
    expect(loader).toHaveBeenCalledTimes(1);
    expect(camera.Camera.takePhoto).toHaveBeenCalledWith(
      expect.objectContaining({
        quality: 100,
        saveToGallery: false,
        editable: 'no',
        webUseInput: true,
        encodingType: 0,
      }),
    );
    expect(camera.Camera.chooseFromGallery).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledWith('https://localhost/photo.png');
    expect(picked.mime).toBe('image/png');
    expect(Array.from(picked.bytes)).toEqual(Array.from(PNG));
  });

  it('picks one photo from the gallery without multi-select', async () => {
    const camera = fakeCamera({
      Camera: {
        chooseFromGallery: vi.fn(async () => ({
          results: [{ webPath: 'https://localhost/gallery.jpg' }],
        })),
      },
    });
    const fetchImpl = vi.fn(async () => fakeResponse(JPEG));
    const picker = createCapacitorImagePicker({
      loadCamera: async () => camera,
      fetchImpl,
    });

    const picked = await picker.pick('gallery');
    expect(camera.Camera.chooseFromGallery).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaType: 0,
        allowMultipleSelection: false,
        quality: 100,
        editable: 'no',
      }),
    );
    expect(camera.Camera.takePhoto).not.toHaveBeenCalled();
    expect(picked).toEqual({ bytes: JPEG, mime: 'image/jpeg' });
  });

  it('prefers the webPath fetch and falls back to the base64 thumbnail when it fails', async () => {
    const fromPath = await mediaResultToPickedImage(
      { webPath: 'https://localhost/asset' },
      async () => fakeResponse(JPEG),
    );
    expect(fromPath.mime).toBe('image/jpeg');
    expect(Array.from(fromPath.bytes)).toEqual(Array.from(JPEG));

    const fetchFailed = vi.fn(async () => fakeResponse(PNG, false));
    const fromThumb = await mediaResultToPickedImage(
      { webPath: 'https://localhost/asset', thumbnail: pngBase64() },
      fetchFailed,
    );
    expect(fetchFailed).toHaveBeenCalledTimes(1);
    expect(fromThumb.mime).toBe('image/png');
    expect(Array.from(fromThumb.bytes)).toEqual(Array.from(PNG));

    const noPath = await mediaResultToPickedImage({ thumbnail: pngBase64() }, fetchFailed);
    expect(noPath.mime).toBe('image/png');

    const throwingFetch = vi.fn(async () => {
      throw new Error('offline fetch');
    });
    const recovered = await mediaResultToPickedImage(
      { webPath: 'https://localhost/asset', thumbnail: pngBase64() },
      throwingFetch,
    );
    expect(recovered.mime).toBe('image/png');
  });

  it('reports unsupported bytes as detected-or-undefined MIME for the view model to reject', async () => {
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 2]);
    const picked = await mediaResultToPickedImage(
      { webPath: 'https://localhost/anim', metadata: { format: 'gif' } },
      async () => fakeResponse(gif),
    );
    expect(picked.mime).toBe('image/gif');
    expect(Array.from(picked.bytes)).toEqual(Array.from(gif));

    const unknown = await mediaResultToPickedImage(
      { webPath: 'https://localhost/empty' },
      async () => fakeResponse(new Uint8Array(0)),
    ).catch((error: unknown) => error);
    expect(unknown).toBeInstanceOf(ImagePickError);
    expect((unknown as ImagePickError).code).toBe('capture_failed');
  });

  it('classifies plugin cancellations, permission denials and capture failures', async () => {
    const cancelled = fakeCamera({
      Camera: {
        takePhoto: vi.fn(async () => {
          throw Object.assign(new Error('User cancelled photos app'), { code: 'OS-PLUG-CAMR-0006' });
        }),
      },
    });
    const picker = createCapacitorImagePicker({
      loadCamera: async () => cancelled,
      fetchImpl: async () => fakeResponse(PNG),
    });
    await expect(picker.pick('camera')).rejects.toMatchObject({
      name: 'ImagePickError',
      code: 'cancelled',
    });

    const denied = fakeCamera({
      Camera: {
        chooseFromGallery: vi.fn(async () => {
          throw Object.assign(new Error('User denied access to photos'), {
            code: 'OS-PLUG-CAMR-0005',
          });
        }),
      },
    });
    const deniedPicker = createCapacitorImagePicker({
      loadCamera: async () => denied,
      fetchImpl: async () => fakeResponse(PNG),
    });
    await expect(deniedPicker.pick('gallery')).rejects.toMatchObject({
      code: 'permission_denied',
    });

    const broken = fakeCamera({
      Camera: {
        takePhoto: vi.fn(async () => {
          throw new Error('camera activity unavailable');
        }),
      },
    });
    const brokenPicker = createCapacitorImagePicker({
      loadCamera: async () => broken,
      fetchImpl: async () => fakeResponse(PNG),
    });
    await expect(brokenPicker.pick('camera')).rejects.toMatchObject({ code: 'capture_failed' });
    await expect(brokenPicker.pick('camera')).rejects.not.toThrow('camera activity unavailable');

    const emptyGallery = fakeCamera({
      Camera: {
        chooseFromGallery: vi.fn(async () => ({ results: [] })),
      },
    });
    const emptyPicker = createCapacitorImagePicker({
      loadCamera: async () => emptyGallery,
      fetchImpl: async () => fakeResponse(PNG),
    });
    await expect(emptyPicker.pick('gallery')).rejects.toMatchObject({ code: 'capture_failed' });
  });

  it('classifies a module with only legacy top-level methods as capture_failed', async () => {
    const topLevelTakePhoto = vi.fn(async () => ({ webPath: 'https://localhost/photo.png' }));
    const topLevelChooseFromGallery = vi.fn(async () => ({
      results: [{ webPath: 'https://localhost/gallery.png' }],
    }));
    const legacyShape = {
      takePhoto: topLevelTakePhoto,
      chooseFromGallery: topLevelChooseFromGallery,
      MediaTypeSelection: { Photo: 0 },
      EncodingType: { JPEG: 0 },
    } as unknown as CameraModuleLike;
    const fetchImpl = vi.fn(async () => fakeResponse(PNG));

    const cameraPicker = createCapacitorImagePicker({
      loadCamera: async () => legacyShape,
      fetchImpl,
    });
    await expect(cameraPicker.pick('camera')).rejects.toMatchObject({ code: 'capture_failed' });

    const galleryPicker = createCapacitorImagePicker({
      loadCamera: async () => legacyShape,
      fetchImpl,
    });
    await expect(galleryPicker.pick('gallery')).rejects.toMatchObject({ code: 'capture_failed' });

    expect(topLevelTakePhoto).not.toHaveBeenCalled();
    expect(topLevelChooseFromGallery).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('maps lazy-load failures and aborted requests without touching the plugin', async () => {
    const loader = vi.fn(async () => {
      throw new Error('plugin missing');
    });
    const picker = createCapacitorImagePicker({
      loadCamera: loader,
      fetchImpl: async () => fakeResponse(PNG),
    });
    await expect(picker.pick('camera')).rejects.toMatchObject({ code: 'capture_failed' });
    expect(loader).toHaveBeenCalledTimes(1);

    const neverLoader = vi.fn(async () => fakeCamera());
    const aborted = new AbortController();
    aborted.abort();
    const abortedPicker = createCapacitorImagePicker({
      loadCamera: neverLoader,
      fetchImpl: async () => fakeResponse(PNG),
    });
    await expect(abortedPicker.pick('camera', { signal: aborted.signal })).rejects.toMatchObject({
      code: 'cancelled',
    });
    expect(neverLoader).not.toHaveBeenCalled();
  });

  it('classifies structural errors by code or message only', () => {
    expect(classifyImagePickError({ code: 'OS-PLUG-CAMR-0020' })).toBe('cancelled');
    expect(classifyImagePickError(new Error('User cancelled photos app'))).toBe('cancelled');
    expect(classifyImagePickError({ code: 'OS-PLUG-CAMR-0003' })).toBe('permission_denied');
    expect(classifyImagePickError(new Error('Gallery permission denied'))).toBe(
      'permission_denied',
    );
    expect(classifyImagePickError(new Error('something else'))).toBe('capture_failed');
    expect(classifyImagePickError(new ImagePickError('cancelled', 'done'))).toBe('cancelled');
    expect(classifyImagePickError(undefined)).toBe('capture_failed');
  });
});
