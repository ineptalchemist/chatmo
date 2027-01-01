import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MAX_AVATAR_BYTES } from '../../shared/media-limits';
import {
  AVATAR_MAX_DIMENSION,
  AVATAR_MIN_DIMENSION,
  AVATAR_QUALITY_STEPS,
  AVATAR_RESIZE_COPY,
  avatarCropPlan,
  avatarEncodeAttempts,
  avatarFileName,
  avatarNeedsResize,
  avatarOutputTypes,
  isAcceptedAvatarType,
} from './profile-editor';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('profile editor avatar resize helpers', () => {
  it('only resizes oversized JPEG/PNG/WebP (or untyped) picks', () => {
    expect(MAX_AVATAR_BYTES).toBe(2 * 1024 * 1024);
    expect(avatarNeedsResize({ size: MAX_AVATAR_BYTES, type: 'image/png' })).toBe(false);
    expect(avatarNeedsResize({ size: MAX_AVATAR_BYTES - 1, type: 'image/jpeg' })).toBe(false);
    expect(avatarNeedsResize({ size: MAX_AVATAR_BYTES + 1, type: 'image/png' })).toBe(true);
    expect(avatarNeedsResize({ size: MAX_AVATAR_BYTES + 1, type: 'IMAGE/JPEG' })).toBe(true);
    expect(avatarNeedsResize({ size: MAX_AVATAR_BYTES + 1, type: 'image/webp' })).toBe(true);
    expect(avatarNeedsResize({ size: MAX_AVATAR_BYTES + 1, type: '' })).toBe(true);
    expect(avatarNeedsResize({ size: MAX_AVATAR_BYTES + 1, type: 'image/gif' })).toBe(false);
    expect(avatarNeedsResize({ size: 10, type: 'image/png' }, 5)).toBe(true);

    expect(isAcceptedAvatarType('image/png')).toBe(true);
    expect(isAcceptedAvatarType('IMAGE/WEBP')).toBe(true);
    expect(isAcceptedAvatarType('image/gif')).toBe(false);
  });

  it('center-crops to a square and downscales to at most 1024px', () => {
    expect(avatarCropPlan(4000, 3000)).toEqual({
      sx: 500,
      sy: 0,
      sw: 3000,
      sh: 3000,
      width: 1024,
      height: 1024,
    });
    expect(avatarCropPlan(3000, 4000)).toEqual({
      sx: 0,
      sy: 500,
      sw: 3000,
      sh: 3000,
      width: 1024,
      height: 1024,
    });
    expect(avatarCropPlan(800, 600)).toEqual({
      sx: 100,
      sy: 0,
      sw: 600,
      sh: 600,
      width: 600,
      height: 600,
    });
    expect(avatarCropPlan(1024, 1024)).toEqual({
      sx: 0,
      sy: 0,
      sw: 1024,
      sh: 1024,
      width: 1024,
      height: 1024,
    });
    expect(avatarCropPlan(2000, 1000, 512)).toEqual({
      sx: 500,
      sy: 0,
      sw: 1000,
      sh: 1000,
      width: 512,
      height: 512,
    });
    expect(avatarCropPlan(0, 100)).toBeNull();
    expect(avatarCropPlan(100, -1)).toBeNull();
    expect(avatarCropPlan(Number.NaN, 100)).toBeNull();
  });

  it('keeps alpha-capable outputs for PNG/WebP and JPEG outputs for JPEG', () => {
    expect(avatarOutputTypes('image/png')).toEqual(['image/webp', 'image/png']);
    expect(avatarOutputTypes('IMAGE/WEBP')).toEqual(['image/webp', 'image/png']);
    expect(avatarOutputTypes('image/jpeg')).toEqual(['image/webp', 'image/jpeg']);
    expect(avatarOutputTypes('')).toEqual(['image/webp', 'image/jpeg']);
  });

  it('renames the output file to match the encoded MIME type', () => {
    expect(avatarFileName('IMG_1234.PNG', 'image/webp')).toBe('IMG_1234.webp');
    expect(avatarFileName('photo.jpeg', 'image/jpeg')).toBe('photo.jpg');
    expect(avatarFileName('photo', 'image/png')).toBe('photo.png');
    expect(avatarFileName('my.photo.png', 'image/webp')).toBe('my.photo.webp');
    expect(avatarFileName('', 'image/webp')).toBe('avatar.webp');
    expect(avatarFileName('folder/pic.png', 'image/png')).toBe('pic.png');
  });

  it('lowers quality and dimensions in a bounded deterministic schedule', () => {
    expect(AVATAR_MAX_DIMENSION).toBe(1024);
    expect(AVATAR_MIN_DIMENSION).toBe(256);

    const webp = avatarEncodeAttempts(1024, 'image/webp');
    expect(webp[0]).toEqual({ dimension: 1024, quality: AVATAR_QUALITY_STEPS[0] });
    const at1024 = webp.filter((attempt) => attempt.dimension === 1024);
    expect(at1024.map((attempt) => attempt.quality)).toEqual([...AVATAR_QUALITY_STEPS]);
    expect(webp.some((attempt) => attempt.dimension === 768)).toBe(true);
    expect(webp[webp.length - 1]).toEqual({
      dimension: AVATAR_MIN_DIMENSION,
      quality: AVATAR_QUALITY_STEPS[AVATAR_QUALITY_STEPS.length - 1],
    });
    expect(webp.every((attempt) => attempt.dimension >= 256 && attempt.dimension <= 1024)).toBe(
      true,
    );

    const png = avatarEncodeAttempts(1024, 'image/png');
    expect(png).toEqual([
      { dimension: 1024, quality: 1 },
      { dimension: 768, quality: 1 },
      { dimension: 576, quality: 1 },
      { dimension: 432, quality: 1 },
      { dimension: 324, quality: 1 },
      { dimension: 256, quality: 1 },
    ]);

    expect([...new Set(avatarEncodeAttempts(300, 'image/webp').map((a) => a.dimension))]).toEqual([
      300, 256,
    ]);
    expect(avatarEncodeAttempts(4000, 'image/webp')[0]?.dimension).toBe(1024);
    expect(avatarEncodeAttempts(8, 'image/png')).toEqual([{ dimension: 8, quality: 1 }]);
    expect(avatarEncodeAttempts(Number.NaN, 'image/jpeg')[0]?.dimension).toBe(1024);
    expect(avatarEncodeAttempts(1, 'image/webp')).toHaveLength(AVATAR_QUALITY_STEPS.length);
  });

  it('provides fixed friendly status copy', () => {
    expect(AVATAR_RESIZE_COPY.resizing).toContain('Resizing');
    expect(AVATAR_RESIZE_COPY.resized).toContain('resized automatically');
    expect(AVATAR_RESIZE_COPY.decodeFailed).toContain('2 MB');
    expect(AVATAR_RESIZE_COPY.encodeFailed).toContain('2 MB');
    expect(AVATAR_RESIZE_COPY.unavailable).toContain('2 MB');
  });
});

describe('profile editor progressive script contract', () => {
  it('wires progressive auto-resizing into ProfileEditor without changing the 2 MB authority', async () => {
    const runtime = await read('src/components/profile-editor.ts');
    const component = await read('src/components/ProfileEditor.astro');
    const lexicon = JSON.parse(await read('lexicons/space/chatmo/profile.json')) as {
      defs: { main: { record: { properties: { avatar: { maxSize: number } } } } };
    };

    // Server and lexicon limits stay at 2 MiB; compression is client-side only.
    expect(lexicon.defs.main.record.properties.avatar.maxSize).toBe(2 * 1024 * 1024);
    expect(runtime).toContain("import { MAX_AVATAR_BYTES } from '../../shared/media-limits';");
    expect(runtime).toContain("import { registerPageRuntime } from '../layouts/page-runtime';");
    expect(runtime).not.toMatch(/from ['"](?!\.\.\/layouts\/page-runtime|\.\.\/\.\.\/shared\/media-limits)/);

    expect(runtime).toContain("registerPageRuntime('profile-editor'");
    expect(runtime).toContain("addEventListener('astro:page-load'");
    expect(runtime).toContain("addEventListener('change'");
    expect(runtime).toContain("createImageBitmap");
    expect(runtime).toContain("imageOrientation: 'from-image'");
    expect(runtime).toContain('avatarCropPlan(');
    expect(runtime).toContain('avatarOutputTypes(');
    expect(runtime).toContain('avatarEncodeAttempts(');
    expect(runtime).toContain('avatarFileName(');
    expect(runtime).toContain('canvas.toBlob');
    expect(runtime).toContain('blob.size <= maxBytes');
    expect(runtime).toContain('input.files = transfer.files');
    expect(runtime).toContain('event.preventDefault()');
    expect(runtime).toContain('button.disabled = true');
    expect(runtime).toContain('++state.sequence');
    expect(runtime).toContain('token !== state.sequence');

    expect(component).toContain('data-avatar-input');
    expect(component).toContain('data-avatar-status');
    expect(component).toContain('role="status"');
    expect(component).toContain('aria-live="polite"');
    expect(component).toContain('Larger photos are resized automatically before upload.');
    expect(component).toContain('up to 2 MB');
    expect(component).toContain("import { initProfileEditor } from './profile-editor';");
    expect(component).toContain('initProfileEditor();');
    expect(component).toContain('enctype="multipart/form-data"');
    expect(component).toContain('data-astro-reload');
    expect(component).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(component).not.toContain('set:html');
    expect(component).not.toMatch(/\b(private|confidential)\b/i);
    expect(runtime).not.toMatch(/\b(private|confidential)\b/i);
  });
});
