import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HOME_EDIT_COPY,
  HOME_LINK_ROWS,
  HOME_NEW_PHOTO_SLOTS,
  buildHomeEditorView,
  homeEditorDraftFromHome,
  homeResetErrorMessage,
  homeSaveErrorMessage,
  parseHomeBuilderForm,
} from './home-edit-view';
import { HomeUploadError, type HomeItem } from '../space-view';
import { PayloadError } from '../payload';
import { ERROR_COPY } from '../user-errors';

const DAVE = 'did:plc:y8z2a4b6c8d2e4f6g8h2j4k6';
const BANNER = { cid: 'bafkreibanner', mimeType: 'image/png', size: 74 };
const PHOTO_A = { cid: 'bafkreiphotoa', mimeType: 'image/png', size: 74 };
const PHOTO_B = { cid: 'bafkreiphotob', mimeType: 'image/png', size: 74 };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);

function home(overrides: Partial<HomeItem> = {}): HomeItem {
  return {
    did: DAVE,
    rkey: 'self',
    updatedAt: '2026-12-14T12:00:00.000Z',
    payload: {
      v: 1,
      theme: 'chatmo',
      headline: 'Dave home',
      status: 'Soup on Saturdays',
      description: 'A small kitchen and a big pot.',
      links: [{ title: 'Soup club', url: 'https://example.org/soup' }],
      photosAlt: ['First bowl', 'Second bowl'],
    },
    banner: BANNER,
    photos: [PHOTO_A, PHOTO_B],
    ...overrides,
  };
}

function imageFile(name: string, type = 'image/png', bytes: Uint8Array = PNG): File {
  return new File([Uint8Array.from(bytes)], name, { type });
}

function buildForm(entries: Array<[string, string | File]>): FormData {
  const form = new FormData();
  for (const [name, value] of entries) form.append(name, value);
  return form;
}

const BASE_CONTEXT = { did: DAVE, home: null as HomeItem | null };

describe('home editor view', () => {
  it('builds an empty editor from no home record', () => {
    const view = buildHomeEditorView({ did: DAVE, home: null });
    expect(view.headline).toBe('');
    expect(view.status).toBe('');
    expect(view.description).toBe('');
    expect(view.links).toHaveLength(HOME_LINK_ROWS);
    expect(view.links.every((row) => row.title === '' && row.url === '')).toBe(true);
    expect(view.hasBanner).toBe(false);
    expect(view.bannerSrc).toBeUndefined();
    expect(view.bannerRemove).toBe(false);
    expect(view.existingPhotos).toEqual([]);
    expect(view.newPhotoAlts).toHaveLength(HOME_NEW_PHOTO_SLOTS);
    expect(view.newPhotoAlts.every((alt) => alt === '')).toBe(true);
    expect(view.errors).toEqual([]);
    expect(view.fieldErrors).toEqual({});
  });

  it('builds the editor from an existing home with previews and alt text', () => {
    const view = buildHomeEditorView({
      did: DAVE,
      home: home(),
      mediaUrl: (repo, cid) => `/local/${repo}/${cid}`,
    });
    expect(view.headline).toBe('Dave home');
    expect(view.status).toBe('Soup on Saturdays');
    expect(view.description).toBe('A small kitchen and a big pot.');
    expect(view.links[0]).toEqual({
      title: 'Soup club',
      url: 'https://example.org/soup',
    });
    expect(view.links.slice(1).every((row) => row.title === '' && row.url === '')).toBe(true);
    expect(view.hasBanner).toBe(true);
    expect(view.bannerSrc).toBe(`/local/${DAVE}/${BANNER.cid}`);
    expect(view.existingPhotos).toEqual([
      { index: 0, src: `/local/${DAVE}/${PHOTO_A.cid}`, alt: 'First bowl', keep: true },
      { index: 1, src: `/local/${DAVE}/${PHOTO_B.cid}`, alt: 'Second bowl', keep: true },
    ]);
    const draft = homeEditorDraftFromHome(home());
    expect(draft.keptPhotoIndexes).toEqual([0, 1]);
    expect(draft.newPhotoAlts).toHaveLength(HOME_NEW_PHOTO_SLOTS);
  });

  it('orders links with the safe https filter', async () => {
    const form = buildForm([
      ['intent', 'save'],
      ['linkTitle', '  Soup club  '],
      ['linkUrl', '  https://example.org/soup  '],
      ['linkTitle', ''],
      ['linkUrl', ''],
    ]);
    // Pad all six link rows like the browser form does.
    for (let i = 2; i < HOME_LINK_ROWS; i += 1) {
      form.append('linkTitle', '');
      form.append('linkUrl', '');
    }
    const parsed = await parseHomeBuilderForm(form, BASE_CONTEXT);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.intent !== 'save') return;
    expect(parsed.input.links).toEqual([
      { title: 'Soup club', url: 'https://example.org/soup' },
    ]);
  });
});

describe('home builder form parser', () => {
  it('parses save text-only fields and ignores empty link rows', async () => {
    const form = buildForm([
      ['intent', 'save'],
      ['headline', 'Dave home'],
      ['status', '  '],
      ['description', 'Soup is on.'],
      ['linkTitle', 'Soup club'],
      ['linkUrl', 'https://example.org/soup'],
      ['linkTitle', ''],
      ['linkUrl', ''],
      ['linkTitle', 'Garden'],
      ['linkUrl', 'https://example.org/garden'],
    ]);
    for (let i = 3; i < HOME_LINK_ROWS; i += 1) {
      form.append('linkTitle', '');
      form.append('linkUrl', '');
    }
    const parsed = await parseHomeBuilderForm(form, BASE_CONTEXT);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.intent !== 'save') return;
    expect(parsed.input).toEqual({
      headline: 'Dave home',
      description: 'Soup is on.',
      links: [
        { title: 'Soup club', url: 'https://example.org/soup' },
        { title: 'Garden', url: 'https://example.org/garden' },
      ],
      photos: [],
    });
    expect(parsed.view.errors).toEqual([]);
  });

  it('keeps the current banner by default, removes it, replaces it and rejects conflicts', async () => {
    const keep = await parseHomeBuilderForm(
      buildForm([['intent', 'save']]),
      { ...BASE_CONTEXT, home: home() },
    );
    expect(keep.ok).toBe(true);
    if (keep.ok && keep.intent === 'save') expect(keep.input.banner).toBeUndefined();

    const remove = await parseHomeBuilderForm(
      buildForm([
        ['intent', 'save'],
        ['bannerRemove', '1'],
      ]),
      { ...BASE_CONTEXT, home: home() },
    );
    expect(remove.ok).toBe(true);
    if (remove.ok && remove.intent === 'save') expect(remove.input.banner).toBeNull();

    const replace = await parseHomeBuilderForm(
      buildForm([
        ['intent', 'save'],
        ['bannerFile', imageFile('banner.png')],
      ]),
      { ...BASE_CONTEXT, home: home() },
    );
    expect(replace.ok).toBe(true);
    if (replace.ok && replace.intent === 'save') {
      const banner = replace.input.banner;
      expect(banner).toMatchObject({ mime: 'image/png' });
      if (banner && typeof banner === 'object' && 'data' in banner) {
        expect(Array.from(banner.data)).toEqual(Array.from(PNG));
      }
    }

    const conflict = await parseHomeBuilderForm(
      buildForm([
        ['intent', 'save'],
        ['bannerRemove', '1'],
        ['bannerFile', imageFile('banner.png')],
      ]),
      { ...BASE_CONTEXT, home: home() },
    );
    expect(conflict.ok).toBe(false);
    expect(conflict.view.fieldErrors.banner).toBe(HOME_EDIT_COPY.bannerConflict);
    expect(conflict.view.errors).toContain(HOME_EDIT_COPY.bannerConflict);
  });

  it('keeps existing photos by index, appends uploads and aligns alt text', async () => {
    const form = buildForm([
      ['intent', 'save'],
      ['existingPhotoAlt', 'First bowl edited'],
      ['existingPhotoAlt', 'Second bowl'],
      // Keep only photo index 1 (unchecked photo 0, checked photo 1).
      ['keepPhoto', '1'],
      ['newPhoto', imageFile('new.png')],
      ['newPhotoAlt', 'Fresh bread'],
      ['newPhoto', imageFile('empty.png', 'image/png', new Uint8Array())],
    ]);
    const parsed = await parseHomeBuilderForm(form, { ...BASE_CONTEXT, home: home() });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.intent !== 'save') return;
    expect(parsed.input.photos).toHaveLength(2);
    const [kept, added] = parsed.input.photos ?? [];
    expect(kept).toEqual({ keep: 1 });
    expect(added).toMatchObject({ mime: 'image/png' });
    expect(parsed.input.photosAlt).toEqual(['Second bowl', 'Fresh bread']);
  });

  it('removes all photos with an empty photo array and no photosAlt', async () => {
    const parsed = await parseHomeBuilderForm(
      buildForm([
        ['intent', 'save'],
        ['headline', 'No photos'],
      ]),
      { ...BASE_CONTEXT, home: home() },
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.intent !== 'save') return;
    expect(parsed.input.photos).toEqual([]);
    expect(parsed.input.photosAlt).toBeUndefined();
  });

  it('rejects more than four final photos and preserves the draft', async () => {
    const form = buildForm([
      ['intent', 'save'],
      ['headline', 'Too many'],
      ['keepPhoto', '0'],
      ['keepPhoto', '1'],
      ['existingPhotoAlt', 'First bowl'],
      ['existingPhotoAlt', 'Second bowl'],
    ]);
    for (let i = 0; i < 3; i += 1) {
      form.append('newPhoto', imageFile(`new-${i}.png`));
      form.append('newPhotoAlt', `New ${i}`);
    }
    const parsed = await parseHomeBuilderForm(form, { ...BASE_CONTEXT, home: home() });
    expect(parsed.ok).toBe(false);
    expect(parsed.view.fieldErrors.photos).toContain(HOME_EDIT_COPY.photosTooMany);
    expect(parsed.view.headline).toBe('Too many');
    expect(parsed.view.existingPhotos.map((photo) => photo.keep)).toEqual([true, true]);
    expect(parsed.view.newPhotoAlts.slice(0, 3)).toEqual(['New 0', 'New 1', 'New 2']);
  });

  it('reports partial and unsafe link rows as field errors and keeps typed values', async () => {
    const form = buildForm([
      ['intent', 'save'],
      ['headline', 'Typed headline'],
      ['linkTitle', 'Only a title'],
      ['linkUrl', ''],
      ['linkTitle', 'Bad scheme'],
      ['linkUrl', 'javascript:alert(1)'],
      ['linkTitle', 'Broken'],
      ['linkUrl', 'not a url'],
      ['linkTitle', 'Ok'],
      ['linkUrl', 'https://example.org/ok'],
    ]);
    for (let i = 4; i < HOME_LINK_ROWS; i += 1) {
      form.append('linkTitle', '');
      form.append('linkUrl', '');
    }
    const parsed = await parseHomeBuilderForm(form, BASE_CONTEXT);
    expect(parsed.ok).toBe(false);
    expect(parsed.intent).toBe('save');
    expect(parsed.view.fieldErrors.links).toEqual([
      HOME_EDIT_COPY.linkPartial(1),
      HOME_EDIT_COPY.linkInvalid(2),
      HOME_EDIT_COPY.linkInvalid(3),
    ]);
    expect(parsed.view.errors).toEqual(parsed.view.fieldErrors.links);
    expect(parsed.view.headline).toBe('Typed headline');
    expect(parsed.view.links[0]).toEqual({ title: 'Only a title', url: '' });
    expect(parsed.view.links[1]).toEqual({ title: 'Bad scheme', url: 'javascript:alert(1)' });
  });

  it('rejects more than six links and too-long text with fixed copy', async () => {
    const form = buildForm([
      ['intent', 'save'],
      ['headline', 'x'.repeat(65)],
      ['status', 'y'.repeat(65)],
      ['description', 'z'.repeat(257)],
      ['linkTitle', 'Long title'],
      ['linkUrl', 'https://example.org/ok'],
      ['linkTitle', 'x'.repeat(41)],
      ['linkUrl', 'https://example.org/long'],
    ]);
    for (let i = 0; i < 6; i += 1) {
      form.append('linkTitle', `Extra ${i}`);
      form.append('linkUrl', `https://example.org/${i}`);
    }
    const parsed = await parseHomeBuilderForm(form, BASE_CONTEXT);
    expect(parsed.ok).toBe(false);
    expect(parsed.view.fieldErrors.headline).toBe(HOME_EDIT_COPY.headlineTooLong);
    expect(parsed.view.fieldErrors.status).toBe(HOME_EDIT_COPY.statusTooLong);
    expect(parsed.view.fieldErrors.description).toBe(HOME_EDIT_COPY.descriptionTooLong);
    expect(parsed.view.fieldErrors.links).toContain(HOME_EDIT_COPY.linksTooMany);
    expect(parsed.view.fieldErrors.links).toContain(HOME_EDIT_COPY.linkTitleTooLong(2));
  });

  it('rejects stale keep indexes and too-long alt text while preserving input', async () => {
    const form = buildForm([
      ['intent', 'save'],
      ['headline', 'Draft'],
      ['keepPhoto', '0'],
      ['keepPhoto', '9'],
      ['existingPhotoAlt', 'a'.repeat(301)],
      ['existingPhotoAlt', 'Second bowl'],
    ]);
    const parsed = await parseHomeBuilderForm(form, { ...BASE_CONTEXT, home: home() });
    expect(parsed.ok).toBe(false);
    expect(parsed.view.fieldErrors.photos).toContain(HOME_EDIT_COPY.photosStale);
    expect(parsed.view.fieldErrors.photos).toContain(HOME_EDIT_COPY.altTooLong(1));
    expect(parsed.view.headline).toBe('Draft');
    expect(parsed.view.existingPhotos.map((photo) => photo.keep)).toEqual([true, false]);
    expect(parsed.view.existingPhotos[0]?.alt).toBe('a'.repeat(301));
  });

  it('rejects an oversized upload with the friendly size copy', async () => {
    const big = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.png', {
      type: 'image/png',
    });
    const form = buildForm([
      ['intent', 'save'],
      ['newPhoto', big],
      ['newPhotoAlt', 'big'],
    ]);
    const parsed = await parseHomeBuilderForm(form, BASE_CONTEXT);
    expect(parsed.ok).toBe(false);
    expect(parsed.view.fieldErrors.photos).toContain(HOME_EDIT_COPY.photoTooLarge(1));
    expect(parsed.view.errors).toEqual([HOME_EDIT_COPY.photoTooLarge(1)]);
  });

  it('treats reset as a clean intent and unknown intents as an error', async () => {
    const reset = await parseHomeBuilderForm(
      buildForm([['intent', 'reset']]),
      { ...BASE_CONTEXT, home: home() },
    );
    expect(reset).toEqual({ intent: 'reset', ok: true, view: expect.any(Object) });
    if (reset.ok && reset.intent === 'reset') {
      expect(reset.view.headline).toBe('Dave home');
    }

    const unknown = await parseHomeBuilderForm(
      buildForm([['intent', 'destroy']]),
      BASE_CONTEXT,
    );
    expect(unknown.ok).toBe(false);
    expect(unknown.intent).toBe('unknown');
    expect(unknown.view.errors).toEqual([ERROR_COPY.homeSaveFailed]);
  });
});

describe('home error copy mapping', () => {
  it('maps HomeUploadError, PayloadError and generic failures to fixed copy', () => {
    expect(homeSaveErrorMessage(new HomeUploadError('unsupported', 'raw detail'))).toBe(
      ERROR_COPY.homeImageUnsupported,
    );
    expect(homeSaveErrorMessage(new HomeUploadError('too-large', 'raw detail'))).toBe(
      ERROR_COPY.homeImageTooLarge,
    );
    expect(homeSaveErrorMessage(new HomeUploadError('invalid', 'raw detail'))).toBe(
      ERROR_COPY.homeImageInvalid,
    );
    expect(
      homeSaveErrorMessage(
        new PayloadError('home payload JSON exceeds 8900 UTF-8 bytes (got 9000)'),
      ),
    ).toBe(ERROR_COPY.homeTooLarge);
    expect(homeSaveErrorMessage(new PayloadError('payload.home.links[0].url must be...'))).toBe(
      ERROR_COPY.homeSaveFailed,
    );
    expect(homeSaveErrorMessage(new Error('sign-in session unavailable'))).toBe(
      ERROR_COPY.homeSessionExpired,
    );
    expect(homeSaveErrorMessage(new Error('PDS exploded with secret token'))).toBe(
      ERROR_COPY.homeSaveFailed,
    );
    expect(homeResetErrorMessage(new Error('sign-in session unavailable'))).toBe(
      ERROR_COPY.homeSessionExpired,
    );
    expect(homeResetErrorMessage(new Error('PDS exploded'))).toBe(ERROR_COPY.homeResetFailed);
  });

  it('keeps the view model pure of wall-clock reads and server transport imports', async () => {
    const source = await readFile(
      path.join(path.dirname(new URL(import.meta.url).pathname), 'home-edit-view.ts'),
      'utf8',
    );
    expect(source).not.toMatch(/Date\.now\s*\(/);
    expect(source).not.toMatch(/new Date\(\s*\)/);
    expect(source).not.toMatch(/from '.*oauth/);
    expect(source).not.toMatch(/from '\.\.\/space'/);
  });
});
