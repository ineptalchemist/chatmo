// Pure D42 `/profile/home` builder view model and multipart form parser (D37):
// no wall-clock reads and no OAuth/PDS imports. GET builds the editor from the
// member's own space.chatmo.home record; POST parses `save`/`reset` intents
// into a HomeWriteInput (text, links, banner, photo keep/new list and aligned
// photosAlt) or field errors that re-render with the typed values preserved.
// Tests: home-edit-view.unit.test.ts.
import {
  MAX_MEDIA_BLOBS,
  blobUrl,
  type HomeItem,
  type HomePhotoInput,
  type HomeWriteInput,
  type MediaUpload,
} from '../space-view';
import { MAX_MEDIA_BLOB_BYTES } from '../media-limits';
import {
  HOME_MAX_LINKS,
  PAYLOAD_LIMITS,
  countGraphemes,
  utf8ByteLength,
} from '../payload';
import { ERROR_COPY } from '../user-errors';

export const HOME_LINK_ROWS = HOME_MAX_LINKS;
export const HOME_NEW_PHOTO_SLOTS = MAX_MEDIA_BLOBS;

export const HOME_EDIT_COPY = {
  headlineTooLong: 'Headline is too long — 64 characters max.',
  statusTooLong: 'Status is too long — 64 characters max.',
  descriptionTooLong: 'Description is too long — 256 characters max.',
  linksTooMany: 'Up to 6 links.',
  linkPartial: (row: number) => `Link ${row} needs both a title and a web address.`,
  linkInvalid: (row: number) => `Link ${row} needs a valid https:// web address.`,
  linkTitleTooLong: (row: number) => `Link ${row} title is too long — 40 characters max.`,
  linkUrlTooLong: (row: number) => `Link ${row} web address is too long — 512 characters max.`,
  bannerConflict: 'Choose a new banner or remove the current one, not both.',
  photosStale: 'Some chosen photos are no longer available — reload and try again.',
  photosTooMany: 'You can have up to 4 photos — remove some first.',
  photoTooLarge: (row: number) => `Photo ${row} is too large. Keep it under 10 MB.`,
  altTooLong: (row: number) => `Alt text for photo ${row} is too long — 300 characters max.`,
} as const;

export interface HomeEditorLinkRow {
  title: string;
  url: string;
}

export interface HomeEditorExistingPhoto {
  index: number;
  src: string;
  alt: string;
  keep: boolean;
}

export interface HomeEditorFieldErrors {
  headline?: string;
  status?: string;
  description?: string;
  links?: string[];
  banner?: string;
  photos?: string[];
}

export interface HomeEditorView {
  did: string;
  headline: string;
  status: string;
  description: string;
  links: HomeEditorLinkRow[];
  hasBanner: boolean;
  bannerSrc?: string;
  bannerRemove: boolean;
  existingPhotos: HomeEditorExistingPhoto[];
  newPhotoAlts: string[];
  errors: string[];
  fieldErrors: HomeEditorFieldErrors;
}

export interface HomeEditorDraft {
  headline: string;
  status: string;
  description: string;
  links: HomeEditorLinkRow[];
  bannerRemove: boolean;
  keptPhotoIndexes: number[];
  existingPhotoAlts: string[];
  newPhotoAlts: string[];
}

export interface HomeEditContext {
  did: string;
  home?: HomeItem | null;
  mediaUrl?: (repo: string, cid: string) => string;
}

export interface HomeEditorViewInput extends HomeEditContext {
  draft?: HomeEditorDraft;
  errors?: string[];
  fieldErrors?: HomeEditorFieldErrors;
}

function padLinks(rows: HomeEditorLinkRow[]): HomeEditorLinkRow[] {
  const out: HomeEditorLinkRow[] = [];
  for (let i = 0; i < HOME_LINK_ROWS; i += 1) {
    const row = rows[i];
    out.push({ title: row?.title ?? '', url: row?.url ?? '' });
  }
  return out;
}

function padAlts(alts: string[]): string[] {
  return Array.from({ length: HOME_NEW_PHOTO_SLOTS }, (_, i) => alts[i] ?? '');
}

export function homeEditorDraftFromHome(home?: HomeItem | null): HomeEditorDraft {
  const payload = home?.payload;
  const photos = home?.photos ?? [];
  return {
    headline: payload?.headline ?? '',
    status: payload?.status ?? '',
    description: payload?.description ?? '',
    links: (payload?.links ?? []).map((link) => ({ title: link.title, url: link.url })),
    bannerRemove: false,
    keptPhotoIndexes: photos.map((_, index) => index),
    existingPhotoAlts: photos.map((_, index) => payload?.photosAlt?.[index] ?? ''),
    newPhotoAlts: padAlts([]),
  };
}

export function buildHomeEditorView(input: HomeEditorViewInput): HomeEditorView {
  const home = input.home ?? null;
  const draft = input.draft ?? homeEditorDraftFromHome(home);
  const mediaUrl = input.mediaUrl ?? blobUrl;
  const kept = new Set(draft.keptPhotoIndexes);
  const existingPhotos: HomeEditorExistingPhoto[] = (home?.photos ?? []).map((photo, index) => ({
    index,
    src: mediaUrl(input.did, photo.cid),
    alt: draft.existingPhotoAlts[index] ?? home?.payload.photosAlt?.[index] ?? '',
    keep: kept.has(index),
  }));
  const banner = home?.banner;
  return {
    did: input.did,
    headline: draft.headline,
    status: draft.status,
    description: draft.description,
    links: padLinks(draft.links),
    hasBanner: Boolean(banner),
    ...(banner ? { bannerSrc: mediaUrl(input.did, banner.cid) } : {}),
    bannerRemove: draft.bannerRemove,
    existingPhotos,
    newPhotoAlts: padAlts(draft.newPhotoAlts),
    errors: input.errors ?? [],
    fieldErrors: input.fieldErrors ?? {},
  };
}

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

function strings(form: FormData, name: string): string[] {
  return form
    .getAll(name)
    .map((value) => (typeof value === 'string' ? value : ''));
}

function fileValue(value: FormDataEntryValue | null | undefined): File | null {
  if (value instanceof File && value.size > 0) return value;
  return null;
}

function checkText(
  raw: string,
  limit: { maxGraphemes: number; maxBytes: number },
  error: string,
): { value?: string; error?: string } {
  if (raw.trim() === '') return {};
  if (countGraphemes(raw) > limit.maxGraphemes || utf8ByteLength(raw) > limit.maxBytes) {
    return { error };
  }
  return { value: raw };
}

function errorName(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const name = (error as { name?: unknown }).name;
  return typeof name === 'string' ? name : undefined;
}

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

// Map putHome/deleteHome throws to fixed user copy; raw exception text and
// upstream details never reach the page.
export function homeSaveErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  const name = errorName(error);
  if (name === 'HomeUploadError') {
    const code = errorCode(error);
    if (code === 'unsupported') return ERROR_COPY.homeImageUnsupported;
    if (code === 'too-large') return ERROR_COPY.homeImageTooLarge;
    return ERROR_COPY.homeImageInvalid;
  }
  if (name === 'PayloadError') {
    if (message.includes('8900') || message.includes('payload JSON exceeds')) {
      return ERROR_COPY.homeTooLarge;
    }
    return ERROR_COPY.homeSaveFailed;
  }
  if (message === 'sign-in session unavailable') return ERROR_COPY.homeSessionExpired;
  return ERROR_COPY.homeSaveFailed;
}

export function homeResetErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (message === 'sign-in session unavailable') return ERROR_COPY.homeSessionExpired;
  return ERROR_COPY.homeResetFailed;
}

export type HomeEditParseResult =
  | { intent: 'reset'; ok: true; view: HomeEditorView }
  | { intent: 'save'; ok: true; input: HomeWriteInput; view: HomeEditorView }
  | { intent: 'save' | 'unknown'; ok: false; error: string; view: HomeEditorView };

function flattenFieldErrors(fieldErrors: HomeEditorFieldErrors): string[] {
  const messages: string[] = [];
  if (fieldErrors.headline) messages.push(fieldErrors.headline);
  if (fieldErrors.status) messages.push(fieldErrors.status);
  if (fieldErrors.description) messages.push(fieldErrors.description);
  if (fieldErrors.links) messages.push(...fieldErrors.links);
  if (fieldErrors.banner) messages.push(fieldErrors.banner);
  if (fieldErrors.photos) messages.push(...fieldErrors.photos);
  return messages;
}

export async function parseHomeBuilderForm(
  form: FormData,
  context: HomeEditContext,
): Promise<HomeEditParseResult> {
  const home = context.home ?? null;
  const initialView = () =>
    buildHomeEditorView({ did: context.did, home, mediaUrl: context.mediaUrl });

  const rawIntent = field(form, 'intent').trim();
  if (rawIntent === 'reset') {
    return { intent: 'reset', ok: true, view: initialView() };
  }
  if (rawIntent !== 'save') {
    const view = buildHomeEditorView({
      did: context.did,
      home,
      mediaUrl: context.mediaUrl,
      errors: [ERROR_COPY.homeSaveFailed],
    });
    return { intent: 'unknown', ok: false, error: ERROR_COPY.homeSaveFailed, view };
  }

  const fieldErrors: HomeEditorFieldErrors = {};
  const headlineRaw = field(form, 'headline');
  const statusRaw = field(form, 'status');
  const descriptionRaw = field(form, 'description');

  // Text fields: trim-empty becomes absent; over-limit is a field error.
  let headline: string | undefined;
  let status: string | undefined;
  let description: string | undefined;
  const headlineCheck = checkText(
    headlineRaw,
    PAYLOAD_LIMITS.home.headline,
    HOME_EDIT_COPY.headlineTooLong,
  );
  if (headlineCheck.error) fieldErrors.headline = headlineCheck.error;
  else headline = headlineCheck.value;
  const statusCheck = checkText(
    statusRaw,
    PAYLOAD_LIMITS.home.status,
    HOME_EDIT_COPY.statusTooLong,
  );
  if (statusCheck.error) fieldErrors.status = statusCheck.error;
  else status = statusCheck.value;
  const descriptionCheck = checkText(
    descriptionRaw,
    PAYLOAD_LIMITS.home.description,
    HOME_EDIT_COPY.descriptionTooLong,
  );
  if (descriptionCheck.error) fieldErrors.description = descriptionCheck.error;
  else description = descriptionCheck.value;

  // Links: up to six rows of title + url; empty rows are ignored, partial or
  // unsafe rows become field errors.
  const titlesRaw = strings(form, 'linkTitle');
  const urlsRaw = strings(form, 'linkUrl');
  const rawRows = Math.max(titlesRaw.length, urlsRaw.length);
  const linkErrors: string[] = [];
  if (rawRows > HOME_LINK_ROWS) {
    linkErrors.push(HOME_EDIT_COPY.linksTooMany);
  }
  const submittedLinks: HomeEditorLinkRow[] = [];
  for (let i = 0; i < HOME_LINK_ROWS; i += 1) {
    submittedLinks.push({ title: titlesRaw[i] ?? '', url: urlsRaw[i] ?? '' });
  }
  const links: { title: string; url: string }[] = [];
  for (let i = 0; i < Math.min(rawRows, HOME_LINK_ROWS); i += 1) {
    const title = (titlesRaw[i] ?? '').trim();
    const url = (urlsRaw[i] ?? '').trim();
    if (title === '' && url === '') continue;
    if (title === '' || url === '') {
      linkErrors.push(HOME_EDIT_COPY.linkPartial(i + 1));
      continue;
    }
    if (
      countGraphemes(title) > PAYLOAD_LIMITS.home.linkTitle.maxGraphemes ||
      utf8ByteLength(title) > PAYLOAD_LIMITS.home.linkTitle.maxBytes
    ) {
      linkErrors.push(HOME_EDIT_COPY.linkTitleTooLong(i + 1));
      continue;
    }
    if (
      countGraphemes(url) > PAYLOAD_LIMITS.home.linkUrl.maxGraphemes ||
      utf8ByteLength(url) > PAYLOAD_LIMITS.home.linkUrl.maxBytes
    ) {
      linkErrors.push(HOME_EDIT_COPY.linkUrlTooLong(i + 1));
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      linkErrors.push(HOME_EDIT_COPY.linkInvalid(i + 1));
      continue;
    }
    if (parsed.protocol !== 'https:') {
      linkErrors.push(HOME_EDIT_COPY.linkInvalid(i + 1));
      continue;
    }
    links.push({ title, url });
  }
  if (linkErrors.length > 0) fieldErrors.links = linkErrors;

  // Banner: undefined keeps the current banner, null removes, upload replaces.
  const bannerFile = fileValue(form.get('bannerFile'));
  const bannerRemove = form.get('bannerRemove') !== null;
  let banner: MediaUpload | null | undefined;
  if (bannerFile && bannerRemove) {
    fieldErrors.banner = HOME_EDIT_COPY.bannerConflict;
  } else if (bannerFile) {
    if (bannerFile.size > MAX_MEDIA_BLOB_BYTES) {
      fieldErrors.banner = ERROR_COPY.homeImageTooLarge;
    } else {
      banner = {
        data: new Uint8Array(await bannerFile.arrayBuffer()),
        mime: bannerFile.type,
      };
    }
  } else if (bannerRemove) {
    banner = null;
  }

  // Photos: existing keep checkboxes -> { keep: index } in original order,
  // then new uploads appended; one alt string per final photo.
  const photosErrors: string[] = [];
  const existingPhotos = home?.photos ?? [];
  const existingCount = existingPhotos.length;
  const existingAltsRaw = strings(form, 'existingPhotoAlt');
  const existingAlts = existingPhotos.map(
    (_, index) => existingAltsRaw[index] ?? home?.payload.photosAlt?.[index] ?? '',
  );
  const keptSet = new Set<number>();
  let staleKeep = false;
  for (const raw of strings(form, 'keepPhoto')) {
    if (!/^\d+$/.test(raw)) {
      staleKeep = true;
      continue;
    }
    const index = Number(raw);
    if (!Number.isInteger(index) || index < 0 || index >= existingCount) {
      staleKeep = true;
      continue;
    }
    keptSet.add(index);
  }
  if (staleKeep) photosErrors.push(HOME_EDIT_COPY.photosStale);
  const keptPhotoIndexes = [...keptSet].sort((a, b) => a - b);

  const newFilesRaw = form.getAll('newPhoto');
  const newAltsRaw = strings(form, 'newPhotoAlt');
  const newPhotoAlts = padAlts(newAltsRaw);
  const newUploads: { slot: number; upload: MediaUpload; alt: string }[] = [];
  for (let slot = 0; slot < HOME_NEW_PHOTO_SLOTS; slot += 1) {
    const file = fileValue(newFilesRaw[slot] ?? null);
    if (!file) continue;
    if (file.size > MAX_MEDIA_BLOB_BYTES) {
      photosErrors.push(HOME_EDIT_COPY.photoTooLarge(slot + 1));
      continue;
    }
    newUploads.push({
      slot,
      upload: { data: new Uint8Array(await file.arrayBuffer()), mime: file.type },
      alt: newPhotoAlts[slot] ?? '',
    });
  }

  const photoEntries: HomePhotoInput[] = [];
  const photoAlts: string[] = [];
  for (const index of keptPhotoIndexes) {
    photoEntries.push({ keep: index });
    photoAlts.push(existingAlts[index] ?? '');
  }
  for (const upload of newUploads) {
    photoEntries.push(upload.upload);
    photoAlts.push(upload.alt);
  }
  if (photoEntries.length > MAX_MEDIA_BLOBS) {
    photosErrors.push(HOME_EDIT_COPY.photosTooMany);
  }
  photoAlts.forEach((alt, index) => {
    if (
      countGraphemes(alt) > PAYLOAD_LIMITS.home.photosAlt.maxGraphemes ||
      utf8ByteLength(alt) > PAYLOAD_LIMITS.home.photosAlt.maxBytes
    ) {
      photosErrors.push(HOME_EDIT_COPY.altTooLong(index + 1));
    }
  });
  if (photosErrors.length > 0) fieldErrors.photos = [...new Set(photosErrors)];

  const draft: HomeEditorDraft = {
    headline: headlineRaw,
    status: statusRaw,
    description: descriptionRaw,
    links: submittedLinks,
    bannerRemove,
    keptPhotoIndexes,
    existingPhotoAlts: existingAlts,
    newPhotoAlts,
  };
  const messages = flattenFieldErrors(fieldErrors);
  const view = buildHomeEditorView({
    did: context.did,
    home,
    mediaUrl: context.mediaUrl,
    draft,
    errors: messages,
    fieldErrors,
  });

  if (messages.length > 0) {
    return { intent: 'save', ok: false, error: messages[0] ?? ERROR_COPY.homeSaveFailed, view };
  }

  const input: HomeWriteInput = {
    ...(headline ? { headline } : {}),
    ...(status ? { status } : {}),
    ...(description ? { description } : {}),
    ...(links.length > 0 ? { links } : {}),
    ...(banner !== undefined ? { banner } : {}),
    photos: photoEntries,
    ...(photoEntries.length > 0 ? { photosAlt: photoAlts } : {}),
  };
  return { intent: 'save', ok: true, input, view };
}
