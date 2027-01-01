// D42 profile editor progressive runtime: when the member picks a JPEG, PNG
// or WebP avatar larger than the shared 2 MiB server/lexicon limit, decode it
// in the browser (EXIF orientation via createImageBitmap),
// center-crop to a square at most 1024px, and try WebP then JPEG (or WebP then
// PNG for alpha sources) lowering quality and dimensions until the encoded
// file fits MAX_AVATAR_BYTES; replace the input via DataTransfer and show an
// aria-live status while blocking submit. Files already within the limit or
// undecodable stay untouched so the server remains the authority. Pure
// helpers tested in profile-editor.unit.test.ts; flow in e2e/19-profile-edit.
import { registerPageRuntime } from '../layouts/page-runtime';
import { MAX_AVATAR_BYTES } from '../../shared/media-limits';

export const AVATAR_ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AvatarAcceptedMime = (typeof AVATAR_ACCEPTED_TYPES)[number];
export type AvatarOutputMime = 'image/webp' | 'image/jpeg' | 'image/png';

export const AVATAR_MAX_DIMENSION = 1024;
export const AVATAR_MIN_DIMENSION = 256;
export const AVATAR_DIMENSION_SCALE = 0.75;
export const AVATAR_QUALITY_STEPS = [0.85, 0.72, 0.6, 0.5, 0.4, 0.32] as const;

export const AVATAR_RESIZE_COPY = {
  resizing: 'Resizing photo…',
  resized: 'Photo resized automatically to fit the 2 MB limit.',
  decodeFailed:
    "That image couldn't be read for resizing. Choose a smaller JPEG, PNG or WebP under 2 MB.",
  encodeFailed:
    "Couldn't resize that image automatically. Choose a smaller JPEG, PNG or WebP under 2 MB.",
  unavailable:
    "Couldn't resize that image automatically. Choose a smaller JPEG, PNG or WebP under 2 MB.",
} as const;

export interface AvatarFileInfo {
  name?: string;
  size: number;
  type: string;
}

export interface AvatarCropPlan {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  width: number;
  height: number;
}

export interface AvatarEncodeAttempt {
  dimension: number;
  quality: number;
}

export type AvatarResizeOutcome =
  | {
      ok: true;
      file: File;
      width: number;
      height: number;
      mime: AvatarOutputMime;
    }
  | { ok: false; reason: 'decode' | 'encode' };

export function isAcceptedAvatarType(type: string): type is AvatarAcceptedMime {
  const normalized = type.toLowerCase();
  return AVATAR_ACCEPTED_TYPES.some((accepted) => accepted === normalized);
}

// Only oversized JPEG/PNG/WebP (or an untyped image input) goes through the
// browser resizer; <=2 MiB selections stay byte-for-byte untouched.
export function avatarNeedsResize(
  file: AvatarFileInfo,
  maxBytes: number = MAX_AVATAR_BYTES,
): boolean {
  if (!Number.isFinite(file.size) || file.size <= maxBytes) return false;
  const type = file.type.toLowerCase();
  return type === '' || isAcceptedAvatarType(type);
}

// Center-crop the largest square from the oriented image and scale it down to
// at most maxDimension (never upscale).
export function avatarCropPlan(
  sourceWidth: number,
  sourceHeight: number,
  maxDimension: number = AVATAR_MAX_DIMENSION,
): AvatarCropPlan | null {
  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    sourceWidth < 1 ||
    sourceHeight < 1
  ) {
    return null;
  }
  const width = Math.floor(sourceWidth);
  const height = Math.floor(sourceHeight);
  if (width < 1 || height < 1) return null;
  const side = Math.min(width, height);
  const sx = Math.floor((width - side) / 2);
  const sy = Math.floor((height - side) / 2);
  const limit = Math.max(1, Math.floor(Number.isFinite(maxDimension) ? maxDimension : AVATAR_MAX_DIMENSION));
  const outputSize = Math.max(1, Math.min(side, limit));
  return { sx, sy, sw: side, sh: side, width: outputSize, height: outputSize };
}

// WebP first for size; keep alpha for PNG/WebP sources with a PNG fallback,
// while JPEG sources fall back to JPEG.
export function avatarOutputTypes(sourceType: string): AvatarOutputMime[] {
  const normalized = sourceType.toLowerCase();
  if (normalized === 'image/png' || normalized === 'image/webp') {
    return ['image/webp', 'image/png'];
  }
  return ['image/webp', 'image/jpeg'];
}

export function avatarFileName(originalName: string, mime: AvatarOutputMime): string {
  const extension = mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : 'jpg';
  const trimmed = originalName.trim() || 'avatar';
  const slash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  const leaf = trimmed.slice(slash + 1) || 'avatar';
  const dot = leaf.lastIndexOf('.');
  const base = dot > 0 ? leaf.slice(0, dot) : leaf;
  return `${base || 'avatar'}.${extension}`;
}

// Deterministic schedule: walk lossy qualities at each square dimension, then
// shrink by 0.75x down to at least 256px (PNG ignores quality, so one step per
// dimension). Bounded so worst-case encoding always terminates.
export function avatarEncodeAttempts(
  startDimension: number,
  mime: AvatarOutputMime,
): AvatarEncodeAttempt[] {
  const start = Math.max(
    1,
    Math.floor(Math.min(Number.isFinite(startDimension) ? startDimension : AVATAR_MAX_DIMENSION, AVATAR_MAX_DIMENSION)),
  );
  const min = Math.min(AVATAR_MIN_DIMENSION, start);
  const qualities: readonly number[] = mime === 'image/png' ? [1] : AVATAR_QUALITY_STEPS;
  const attempts: AvatarEncodeAttempt[] = [];
  let dimension = start;
  for (;;) {
    for (const quality of qualities) attempts.push({ dimension, quality });
    if (dimension <= min) break;
    const next = Math.max(min, Math.floor(dimension * AVATAR_DIMENSION_SCALE));
    if (next >= dimension) break;
    dimension = next;
  }
  return attempts;
}

interface DecodedAvatar {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeAvatar(file: Blob, doc: Document): Promise<DecodedAvatar | null> {
  const win = doc.defaultView;
  const createBitmap =
    win?.createImageBitmap ??
    (typeof createImageBitmap === 'function' ? createImageBitmap.bind(globalThis) : undefined);
  if (!createBitmap) return null;
  try {
    // Honour EXIF orientation where createImageBitmap supports it. Browsers
    // without createImageBitmap leave the pick untouched for server validation.
    const bitmap = await createBitmap(file, { imageOrientation: 'from-image' });
    if (bitmap.width > 0 && bitmap.height > 0) {
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close?.(),
      };
    }
    bitmap.close?.();
  } catch {
    // Undecodable pick: leave the original file for the server's friendly error.
  }
  return null;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: AvatarOutputMime,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mime, quality);
    } catch {
      resolve(null);
    }
  });
}

export async function compressAvatarFile(
  file: File,
  doc: Document,
  maxBytes: number = MAX_AVATAR_BYTES,
): Promise<AvatarResizeOutcome> {
  const decoded = await decodeAvatar(file, doc);
  if (!decoded) return { ok: false, reason: 'decode' };
  try {
    const crop = avatarCropPlan(decoded.width, decoded.height, AVATAR_MAX_DIMENSION);
    if (!crop) return { ok: false, reason: 'decode' };
    const canvas = doc.createElement('canvas');
    if (
      typeof canvas.getContext !== 'function' ||
      typeof canvas.toBlob !== 'function'
    ) {
      return { ok: false, reason: 'encode' };
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ok: false, reason: 'encode' };

    for (const mime of avatarOutputTypes(file.type)) {
      for (const attempt of avatarEncodeAttempts(crop.width, mime)) {
        canvas.width = attempt.dimension;
        canvas.height = attempt.dimension;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, attempt.dimension, attempt.dimension);
        if (mime === 'image/jpeg') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, attempt.dimension, attempt.dimension);
        }
        ctx.drawImage(
          decoded.source,
          crop.sx,
          crop.sy,
          crop.sw,
          crop.sh,
          0,
          0,
          attempt.dimension,
          attempt.dimension,
        );
        const blob = await canvasToBlob(canvas, mime, attempt.quality);
        if (!blob || blob.size === 0) break;
        // Browsers fall back to PNG when a requested type is unsupported.
        if (blob.type !== mime) break;
        if (blob.size <= maxBytes) {
          const output = new File([blob], avatarFileName(file.name, mime), {
            type: mime,
            lastModified: file.lastModified,
          });
          return {
            ok: true,
            file: output,
            width: attempt.dimension,
            height: attempt.dimension,
            mime,
          };
        }
      }
    }
    return { ok: false, reason: 'encode' };
  } catch {
    return { ok: false, reason: 'encode' };
  } finally {
    decoded.cleanup();
  }
}

function applyAvatarFile(input: HTMLInputElement, file: File): boolean {
  const win = input.ownerDocument.defaultView;
  const TransferCtor =
    win?.DataTransfer ??
    (typeof DataTransfer !== 'undefined' ? DataTransfer : undefined);
  if (!TransferCtor) return false;
  try {
    const transfer = new TransferCtor();
    transfer.items.add(file);
    if (transfer.files.length !== 1) return false;
    input.files = transfer.files;
    return input.files.length === 1 && input.files[0]?.size === file.size;
  } catch {
    return false;
  }
}

function avatarStatusElement(input: HTMLInputElement): HTMLElement | null {
  const root = input.closest('.profile-editor') ?? input.ownerDocument;
  return root.querySelector<HTMLElement>('[data-avatar-status]');
}

function setAvatarStatus(status: HTMLElement | null, message: string): void {
  if (!status) return;
  status.textContent = message;
  status.hidden = message === '';
}

const busySubmitButtons = new WeakMap<HTMLButtonElement, boolean>();

function setAvatarBusy(form: HTMLFormElement | null, busy: boolean): void {
  if (!form) return;
  form.dataset.avatarResizing = busy ? 'true' : 'false';
  if (busy) form.setAttribute('aria-busy', 'true');
  else form.removeAttribute('aria-busy');
  const buttons = form.querySelectorAll<HTMLButtonElement>(
    'button[type="submit"], button:not([type])',
  );
  for (const button of buttons) {
    if (busy) {
      if (!busySubmitButtons.has(button)) busySubmitButtons.set(button, button.disabled);
      button.disabled = true;
    } else if (busySubmitButtons.has(button)) {
      button.disabled = busySubmitButtons.get(button) ?? false;
      busySubmitButtons.delete(button);
    }
  }
}

interface AvatarInputState {
  sequence: number;
  busy: boolean;
}

const avatarStates = new WeakMap<HTMLInputElement, AvatarInputState>();

async function handleAvatarSelection(
  input: HTMLInputElement,
  state: AvatarInputState,
): Promise<void> {
  const token = ++state.sequence;
  const form = input.closest('form');
  const status = avatarStatusElement(input);
  const file = input.files?.[0];

  if (!file || !avatarNeedsResize(file)) {
    if (token !== state.sequence) return;
    if (state.busy) {
      state.busy = false;
      setAvatarBusy(form, false);
    }
    setAvatarStatus(status, '');
    return;
  }

  if (!state.busy) {
    state.busy = true;
    setAvatarBusy(form, true);
  }
  setAvatarStatus(status, AVATAR_RESIZE_COPY.resizing);

  let outcome: AvatarResizeOutcome;
  try {
    outcome = await compressAvatarFile(file, input.ownerDocument);
  } catch {
    outcome = { ok: false, reason: 'encode' };
  }
  // A newer selection superseded this run; let it own busy/status/input.
  if (token !== state.sequence) return;

  try {
    if (outcome.ok && applyAvatarFile(input, outcome.file)) {
      setAvatarStatus(status, AVATAR_RESIZE_COPY.resized);
    } else if (outcome.ok) {
      setAvatarStatus(status, AVATAR_RESIZE_COPY.unavailable);
    } else if (outcome.reason === 'decode') {
      setAvatarStatus(status, AVATAR_RESIZE_COPY.decodeFailed);
    } else {
      setAvatarStatus(status, AVATAR_RESIZE_COPY.encodeFailed);
    }
  } finally {
    if (token === state.sequence) {
      state.busy = false;
      setAvatarBusy(form, false);
    }
  }
}

function bindAvatarInput(input: HTMLInputElement): void {
  if (avatarStates.has(input)) return;
  const state: AvatarInputState = { sequence: 0, busy: false };
  avatarStates.set(input, state);
  input.addEventListener('change', () => {
    void handleAvatarSelection(input, state);
  });
  const form = input.closest('form');
  if (form && form.dataset.avatarSubmitGuard !== 'true') {
    form.dataset.avatarSubmitGuard = 'true';
    form.addEventListener(
      'submit',
      (event) => {
        const busy = Array.from(
          form.querySelectorAll<HTMLInputElement>('input[data-avatar-input]'),
        ).some((el) => avatarStates.get(el)?.busy === true);
        if (busy) event.preventDefault();
      },
      true,
    );
  }
}

function syncAvatarInputs(doc: Document): void {
  for (const input of doc.querySelectorAll<HTMLInputElement>(
    'input[type="file"][data-avatar-input]',
  )) {
    bindAvatarInput(input);
  }
}

export function initProfileEditor(): void {
  registerPageRuntime('profile-editor', (doc) => {
    doc.addEventListener('astro:page-load', () => syncAvatarInputs(doc));
    syncAvatarInputs(doc);
  });
}
