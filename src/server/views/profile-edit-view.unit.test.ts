import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  PROFILE_EDIT_COPY,
  buildProfileEditorView,
  parseProfileBuilderForm,
  profileEditorDraftFromProfile,
  profileSaveErrorMessage,
} from './profile-edit-view';
import { PayloadError } from '../payload';
import { ERROR_COPY } from '../user-errors';
import type { PublicProfile } from '../space-view';

const ALICE = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const AVATAR = { cid: 'bafkreiavatar', mimeType: 'image/png', size: 74 };

function imageFile(name: string, type = 'image/png', bytes: Uint8Array = PNG): File {
  return new File([Uint8Array.from(bytes)], name, { type });
}

function form(entries: Array<[string, string | File]>): FormData {
  const out = new FormData();
  for (const [name, value] of entries) out.append(name, value);
  return out;
}

const PROFILE: PublicProfile = {
  displayName: 'Alice',
  handle: 'alice.test',
  bio: 'Community garden volunteer.',
  avatar: AVATAR,
};

const CONTEXT = { did: ALICE, profile: PROFILE, hasSpaceAvatar: true };

describe('D42 profile editor view', () => {
  it('builds default values from no profile record', () => {
    const view = buildProfileEditorView({ did: ALICE });
    expect(view.did).toBe(ALICE);
    expect(view.displayName).toBe('');
    expect(view.bio).toBe('');
    expect(view.hasAvatar).toBe(false);
    expect(view.avatarSrc).toBeUndefined();
    expect(view.canRemoveAvatar).toBe(false);
    expect(view.avatarRemove).toBe(false);
    expect(view.errors).toEqual([]);
    expect(view.fieldErrors).toEqual({});
  });

  it('prefills the merged identity and current avatar preview', () => {
    const view = buildProfileEditorView({
      did: ALICE,
      profile: PROFILE,
      hasSpaceAvatar: true,
      avatarUrl: (did) => `/proxy-avatar/${did}`,
    });
    expect(view.displayName).toBe('Alice');
    expect(view.bio).toBe('Community garden volunteer.');
    expect(view.hasAvatar).toBe(true);
    expect(view.avatarSrc).toBe(`/proxy-avatar/${ALICE}`);
    expect(view.canRemoveAvatar).toBe(true);

    // A public-only avatar shows a preview but is not removable from the
    // space profile editor (chatmo never writes the public record).
    const publicOnly = buildProfileEditorView({
      did: ALICE,
      profile: { displayName: 'Alice', avatar: AVATAR },
      hasSpaceAvatar: false,
      avatarUrl: (did) => `/avatar/${did}`,
    });
    expect(publicOnly.hasAvatar).toBe(true);
    expect(publicOnly.avatarSrc).toBe(`/avatar/${ALICE}`);
    expect(publicOnly.canRemoveAvatar).toBe(false);

    // Default avatarUrl is the /avatar/<did> proxy; no avatar -> no src.
    const noAvatar = buildProfileEditorView({
      did: ALICE,
      profile: { displayName: 'Alice' },
    });
    expect(noAvatar.hasAvatar).toBe(false);
    expect(noAvatar.avatarSrc).toBeUndefined();
  });

  it('preserves a draft and errors when re-rendering', () => {
    expect(profileEditorDraftFromProfile(PROFILE)).toEqual({
      displayName: 'Alice',
      bio: 'Community garden volunteer.',
      avatarRemove: false,
    });
    const view = buildProfileEditorView({
      did: ALICE,
      profile: PROFILE,
      hasSpaceAvatar: true,
      draft: { displayName: 'Typed', bio: 'Typed bio', avatarRemove: true },
      errors: ['oops'],
      fieldErrors: { bio: PROFILE_EDIT_COPY.bioTooLong },
    });
    expect(view.displayName).toBe('Typed');
    expect(view.bio).toBe('Typed bio');
    expect(view.avatarRemove).toBe(true);
    expect(view.errors).toEqual(['oops']);
    expect(view.fieldErrors.bio).toBe(PROFILE_EDIT_COPY.bioTooLong);
  });
});

describe('D42 profile builder form parser', () => {
  it('parses display name + bio and keeps the avatar by default', async () => {
    const parsed = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', '  Alice Edited  '],
        ['bio', '  Garden and soup.  '],
      ]),
      CONTEXT,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.input.displayName).toBe('Alice Edited');
    expect(parsed.input.bio).toBe('Garden and soup.');
    expect(parsed.input.avatar).toBeUndefined();
    // The re-rendered view preserves the raw typed text.
    expect(parsed.view.displayName).toBe('  Alice Edited  ');
    expect(parsed.view.bio).toBe('  Garden and soup.  ');
    expect(parsed.view.errors).toEqual([]);
  });

  it('omits an empty bio and treats whitespace as empty', async () => {
    const parsed = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', 'Alice'],
        ['bio', '   '],
      ]),
      CONTEXT,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.input.bio).toBeUndefined();
    expect('bio' in parsed.input).toBe(false);
  });

  it('removes the avatar with the remove checkbox', async () => {
    const parsed = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', 'Alice'],
        ['avatarRemove', '1'],
      ]),
      CONTEXT,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.input.avatar).toBeNull();
    expect(parsed.view.avatarRemove).toBe(true);
  });

  it('replaces the avatar with a JPEG or PNG upload', async () => {
    const png = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', 'Alice'],
        ['avatarFile', imageFile('avatar.png', 'image/png', PNG)],
      ]),
      CONTEXT,
    );
    expect(png.ok).toBe(true);
    if (!png.ok) return;
    expect(png.input.avatar).toMatchObject({ mime: 'image/png' });
    if (png.input.avatar && png.input.avatar !== null) {
      expect(Array.from(png.input.avatar.data)).toEqual(Array.from(PNG));
    }

    const jpeg = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', 'Alice'],
        ['avatarFile', imageFile('avatar.jpg', 'image/jpeg', JPEG)],
      ]),
      CONTEXT,
    );
    expect(jpeg.ok).toBe(true);
    if (!jpeg.ok) return;
    expect(jpeg.input.avatar).toMatchObject({ mime: 'image/jpeg' });
  });

  it('rejects a missing display name and over-long text with fixed copy', async () => {
    const empty = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', '   '],
        ['bio', 'Keeps typing'],
      ]),
      CONTEXT,
    );
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.view.fieldErrors.displayName).toBe(PROFILE_EDIT_COPY.displayNameRequired);
    expect(empty.view.errors).toEqual([PROFILE_EDIT_COPY.displayNameRequired]);
    expect(empty.view.bio).toBe('Keeps typing');

    const nameTooLong = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', 'a'.repeat(65)],
      ]),
      CONTEXT,
    );
    expect(nameTooLong.ok).toBe(false);
    if (nameTooLong.ok) return;
    expect(nameTooLong.view.fieldErrors.displayName).toBe(PROFILE_EDIT_COPY.displayNameTooLong);
    expect(nameTooLong.view.displayName).toBe('a'.repeat(65));

    const bioGraphemes = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', 'Alice'],
        ['bio', 'a'.repeat(257)],
      ]),
      CONTEXT,
    );
    expect(bioGraphemes.ok).toBe(false);
    if (bioGraphemes.ok) return;
    expect(bioGraphemes.view.fieldErrors.bio).toBe(PROFILE_EDIT_COPY.bioTooLong);
    expect(bioGraphemes.view.bio).toBe('a'.repeat(257));

    // 256 emoji fit the grapheme limit but exceed the 1000-byte bio cap.
    const bioBytes = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', 'Alice'],
        ['bio', '😀'.repeat(256)],
      ]),
      CONTEXT,
    );
    expect(bioBytes.ok).toBe(false);
    if (bioBytes.ok) return;
    expect(bioBytes.view.fieldErrors.bio).toBe(PROFILE_EDIT_COPY.bioTooLong);
  });

  it('rejects avatar conflicts, non-images, mismatched types and oversize files', async () => {
    const conflict = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', 'Alice'],
        ['avatarFile', imageFile('avatar.png')],
        ['avatarRemove', '1'],
      ]),
      CONTEXT,
    );
    expect(conflict.ok).toBe(false);
    if (conflict.ok) return;
    expect(conflict.view.fieldErrors.avatar).toBe(PROFILE_EDIT_COPY.avatarConflict);
    expect(conflict.view.avatarRemove).toBe(true);
    expect(conflict.view.displayName).toBe('Alice');

    const nonImage = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', 'Alice'],
        ['bio', 'Kept bio'],
        ['avatarFile', imageFile('not.png', 'image/png', new TextEncoder().encode('nope'))],
      ]),
      CONTEXT,
    );
    expect(nonImage.ok).toBe(false);
    if (nonImage.ok) return;
    expect(nonImage.view.fieldErrors.avatar).toBe(ERROR_COPY.profileAvatarUnsupported);
    expect(nonImage.view.bio).toBe('Kept bio');

    const mismatch = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', 'Alice'],
        ['avatarFile', imageFile('mislabelled.jpg', 'image/jpeg', PNG)],
      ]),
      CONTEXT,
    );
    expect(mismatch.ok).toBe(false);
    if (mismatch.ok) return;
    expect(mismatch.view.fieldErrors.avatar).toBe(ERROR_COPY.profileAvatarUnsupported);

    const oversize = new Uint8Array(2 * 1024 * 1024 + 1);
    oversize.set(PNG, 0);
    const tooBig = await parseProfileBuilderForm(
      form([
        ['intent', 'profile'],
        ['displayName', 'Alice'],
        ['avatarFile', imageFile('big.png', 'image/png', oversize)],
      ]),
      CONTEXT,
    );
    expect(tooBig.ok).toBe(false);
    if (tooBig.ok) return;
    expect(tooBig.view.fieldErrors.avatar).toBe(ERROR_COPY.profileAvatarTooLarge);
  });

  it('maps server save errors to fixed copy without leaking details', () => {
    expect(profileSaveErrorMessage(new Error('sign-in session unavailable'))).toBe(
      ERROR_COPY.profileSessionExpired,
    );
    expect(profileSaveErrorMessage(new Error('avatar has unsupported type: image/gif'))).toBe(
      ERROR_COPY.profileAvatarUnsupported,
    );
    expect(profileSaveErrorMessage(new Error('avatar exceeds 2097152 bytes'))).toBe(
      ERROR_COPY.profileAvatarTooLarge,
    );
    expect(profileSaveErrorMessage(new Error('avatar data must be a Uint8Array'))).toBe(
      ERROR_COPY.profileAvatarInvalid,
    );
    expect(profileSaveErrorMessage(new PayloadError('payload.profile.displayName bad'))).toBe(
      ERROR_COPY.profileSaveFailed,
    );
    const unknown = profileSaveErrorMessage(new Error('upstream token=SUPERSECRET'));
    expect(unknown).toBe(ERROR_COPY.profileSaveFailed);
    expect(unknown).not.toContain('SUPERSECRET');
    expect(profileSaveErrorMessage('raw string')).toBe(ERROR_COPY.profileSaveFailed);
  });

  it('keeps the view model and parser free of wall-clock reads and HTML injection', async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const source = await readFile(path.join(here, 'profile-edit-view.ts'), 'utf8');
    expect(source).not.toMatch(/Date\.now\s*\(/);
    expect(source).not.toMatch(/new Date\(\s*\)/);
    expect(source).not.toMatch(/<script/i);
    expect(source).not.toMatch(/\bset:html\b/);
    expect(source).not.toMatch(/\b(private|confidential)\b/i);

    const component = await readFile(
      path.join(here, '../../components/ProfileEditor.astro'),
      'utf8',
    );
    expect(component).toContain("import { initProfileEditor } from './profile-editor';");
    expect(component).not.toContain('set:html');
    expect(component).not.toMatch(/\b(private|confidential)\b/i);
  });
});
