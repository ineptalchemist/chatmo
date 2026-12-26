// Pure D42 `/profile/home` "Your profile" view model and multipart form parser:
// no wall-clock reads and no OAuth/PDS imports. GET builds the editor from the
// member's merged identity (space.chatmo.profile first, public Bluesky fallback
// for the default text/preview) plus whether the space profile holds a
// removable avatar; POST parses `intent=profile` into displayName, optional bio
// and avatar intent (undefined keep, null remove, upload replace) or field
// errors that re-render with the typed values preserved.
// Tests: profile-edit-view.unit.test.ts, home-builder.unit.test.ts.
import { MAX_AVATAR_BYTES } from '../media-limits';
import { ACCEPTED_MEDIA_MIME_TYPES, detectImageMimeType } from '../image-type';
import { PAYLOAD_LIMITS, countGraphemes, utf8ByteLength } from '../payload';
import { avatarUrl, type ProfileAvatar, type PublicProfile } from '../space-view';
import { ERROR_COPY } from '../user-errors';

const acceptedMimeTypes = new Set<string>(ACCEPTED_MEDIA_MIME_TYPES);

export const PROFILE_EDIT_COPY = {
  displayNameRequired: 'Add a display name.',
  displayNameTooLong: 'Display name is too long — 64 characters max.',
  bioTooLong: 'Bio is too long — 256 characters max.',
  avatarConflict: 'Choose a new avatar or remove the current one, not both.',
} as const;

export interface ProfileEditorFieldErrors {
  displayName?: string;
  bio?: string;
  avatar?: string;
}

export interface ProfileEditorView {
  did: string;
  displayName: string;
  bio: string;
  hasAvatar: boolean;
  avatarSrc?: string;
  canRemoveAvatar: boolean;
  avatarRemove: boolean;
  errors: string[];
  fieldErrors: ProfileEditorFieldErrors;
}

export interface ProfileEditorDraft {
  displayName: string;
  bio: string;
  avatarRemove: boolean;
}

export interface ProfileEditContext {
  did: string;
  /** Merged identity (space profile first, public fallback) for defaults. */
  profile?: PublicProfile | null;
  /** True when the current space.chatmo.profile carries an avatar blob ref. */
  hasSpaceAvatar?: boolean;
  avatarUrl?: (did: string) => string;
}

export interface ProfileEditorViewInput extends ProfileEditContext {
  draft?: ProfileEditorDraft;
  errors?: string[];
  fieldErrors?: ProfileEditorFieldErrors;
}

export interface ProfileWriteInput {
  displayName: string;
  bio?: string;
  avatar?: ProfileAvatar | null;
}

export function profileEditorDraftFromProfile(
  profile?: PublicProfile | null,
): ProfileEditorDraft {
  return {
    displayName: profile?.displayName ?? '',
    bio: profile?.bio ?? '',
    avatarRemove: false,
  };
}

export function buildProfileEditorView(input: ProfileEditorViewInput): ProfileEditorView {
  const profile = input.profile ?? null;
  const draft = input.draft ?? profileEditorDraftFromProfile(profile);
  const hasAvatar = Boolean(profile?.avatar);
  const url = input.avatarUrl ?? avatarUrl;
  return {
    did: input.did,
    displayName: draft.displayName,
    bio: draft.bio,
    hasAvatar,
    ...(hasAvatar ? { avatarSrc: url(input.did) } : {}),
    canRemoveAvatar: Boolean(input.hasSpaceAvatar),
    avatarRemove: draft.avatarRemove,
    errors: input.errors ?? [],
    fieldErrors: input.fieldErrors ?? {},
  };
}

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

function fileValue(value: FormDataEntryValue | null | undefined): File | null {
  if (value instanceof File && value.size > 0) return value;
  return null;
}

function errorName(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const name = (error as { name?: unknown }).name;
  return typeof name === 'string' ? name : undefined;
}

// Map putProfile throws (validateAvatarUpload / PayloadError / session loss)
// to fixed user copy; raw exception text and upstream details never reach the
// page.
export function profileSaveErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  const name = errorName(error);
  if (message === 'sign-in session unavailable') return ERROR_COPY.profileSessionExpired;
  if (message.includes('avatar has unsupported type')) return ERROR_COPY.profileAvatarUnsupported;
  if (message.includes('avatar exceeds')) return ERROR_COPY.profileAvatarTooLarge;
  if (message.includes('avatar data must be')) return ERROR_COPY.profileAvatarInvalid;
  if (name === 'PayloadError') return ERROR_COPY.profileSaveFailed;
  return ERROR_COPY.profileSaveFailed;
}

function flattenFieldErrors(fieldErrors: ProfileEditorFieldErrors): string[] {
  const messages: string[] = [];
  if (fieldErrors.displayName) messages.push(fieldErrors.displayName);
  if (fieldErrors.bio) messages.push(fieldErrors.bio);
  if (fieldErrors.avatar) messages.push(fieldErrors.avatar);
  return messages;
}

export type ProfileEditParseResult =
  | { intent: 'profile'; ok: true; input: ProfileWriteInput; view: ProfileEditorView }
  | { intent: 'profile'; ok: false; error: string; view: ProfileEditorView };

export async function parseProfileBuilderForm(
  form: FormData,
  context: ProfileEditContext,
): Promise<ProfileEditParseResult> {
  const profile = context.profile ?? null;
  const fieldErrors: ProfileEditorFieldErrors = {};
  const displayNameRaw = field(form, 'displayName');
  const bioRaw = field(form, 'bio');

  const displayName = displayNameRaw.trim();
  if (displayName === '') {
    fieldErrors.displayName = PROFILE_EDIT_COPY.displayNameRequired;
  } else if (
    countGraphemes(displayName) > PAYLOAD_LIMITS.profile.displayName.maxGraphemes ||
    utf8ByteLength(displayName) > PAYLOAD_LIMITS.profile.displayName.maxBytes
  ) {
    fieldErrors.displayName = PROFILE_EDIT_COPY.displayNameTooLong;
  }

  const bio = bioRaw.trim();
  if (
    bio !== '' &&
    (countGraphemes(bio) > PAYLOAD_LIMITS.profile.bio.maxGraphemes ||
      utf8ByteLength(bio) > PAYLOAD_LIMITS.profile.bio.maxBytes)
  ) {
    fieldErrors.bio = PROFILE_EDIT_COPY.bioTooLong;
  }

  // Avatar intent: undefined keeps the current avatar, null removes it, an
  // upload replaces it (JPEG/PNG/WebP magic bytes matching the declared type,
  // <= 2 MiB).
  const avatarFile = fileValue(form.get('avatarFile'));
  const avatarRemove = form.get('avatarRemove') !== null;
  let avatar: ProfileAvatar | null | undefined;
  if (avatarFile && avatarRemove) {
    fieldErrors.avatar = PROFILE_EDIT_COPY.avatarConflict;
  } else if (avatarFile) {
    if (avatarFile.size > MAX_AVATAR_BYTES) {
      fieldErrors.avatar = ERROR_COPY.profileAvatarTooLarge;
    } else {
      const data = new Uint8Array(await avatarFile.arrayBuffer());
      const detected = detectImageMimeType(data);
      const declared = (avatarFile.type || detected || '').toLowerCase();
      if (!detected || !acceptedMimeTypes.has(declared) || detected !== declared) {
        fieldErrors.avatar = ERROR_COPY.profileAvatarUnsupported;
      } else {
        avatar = { data, mime: detected };
      }
    }
  } else if (avatarRemove) {
    avatar = null;
  }

  const draft: ProfileEditorDraft = {
    displayName: displayNameRaw,
    bio: bioRaw,
    avatarRemove,
  };
  const messages = flattenFieldErrors(fieldErrors);
  const view = buildProfileEditorView({
    did: context.did,
    profile,
    hasSpaceAvatar: context.hasSpaceAvatar,
    avatarUrl: context.avatarUrl,
    draft,
    errors: messages,
    fieldErrors,
  });
  if (messages.length > 0) {
    return { intent: 'profile', ok: false, error: messages[0] ?? ERROR_COPY.profileSaveFailed, view };
  }
  const input: ProfileWriteInput = {
    displayName,
    ...(bio !== '' ? { bio } : {}),
    ...(avatar !== undefined ? { avatar } : {}),
  };
  return { intent: 'profile', ok: true, input, view };
}
