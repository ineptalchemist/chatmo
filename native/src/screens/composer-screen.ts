// Composer popup screen (D38 slice E, D35 native form): plain-DOM dialog over
// the rail with photo preview (object URL created on selection and revoked on
// replace/close), camera/gallery pick buttons, caption input with shared-limit
// counter, Post/Cancel actions, busy/error/success states, focus handling and
// Escape/backdrop close. The persistent skeleton keeps caption focus while
// typing. All dynamic text goes through textContent; no image bytes or paths
// are logged.
import type { ComposerState } from '../views/composer';
import {
  COMPOSER_COPY,
  STORY_CAPTION_MAX_GRAPHEMES,
  type ComposerPickSource,
} from '../views/composer';
import { clearNode, el } from './dom';

export interface ComposerScreenOptions {
  onPick(source: ComposerPickSource): void;
  onCaptionChange(text: string): void;
  onPost(): void;
  onCancel(): void;
}

export interface ComposerScreenHandle {
  readonly element: HTMLElement;
  update(state: ComposerState): void;
  focus(): void;
  destroy(): void;
}

export function mountComposerScreen(options: ComposerScreenOptions): ComposerScreenHandle {
  let current: ComposerState = { status: 'closed' };
  let previewUrl: string | null = null;
  let previewBytes: Uint8Array | null = null;
  let previewMime: string | null = null;

  const title = el('h2', {
    className: 'composer-title',
    text: COMPOSER_COPY.heading,
    attrs: { id: COMPOSER_COPY.titleId },
  });
  const head = el('header', { className: 'composer-head' }, [title]);

  const previewImg = el('img', {
    className: 'composer-preview-img',
    attrs: { alt: COMPOSER_COPY.previewAlt, draggable: 'false', decoding: 'async', hidden: true },
  });
  const previewEmpty = el('span', {
    className: 'composer-preview-placeholder',
    text: COMPOSER_COPY.previewEmpty,
  });
  const previewWrap = el(
    'div',
    { className: 'composer-preview', attrs: { 'data-has-photo': 'false' } },
    [previewImg, previewEmpty],
  );

  const cameraLabel = el('span', { text: COMPOSER_COPY.pickCamera });
  const cameraButton = el(
    'button',
    {
      className: 'composer-pick-button composer-pick-camera',
      attrs: { type: 'button', 'aria-label': COMPOSER_COPY.cameraLabel },
      on: { click: () => options.onPick('camera') },
    },
    [cameraLabel],
  );
  const galleryLabel = el('span', { text: COMPOSER_COPY.pickGallery });
  const galleryButton = el(
    'button',
    {
      className: 'composer-pick-button composer-pick-gallery',
      attrs: { type: 'button', 'aria-label': COMPOSER_COPY.galleryLabel },
      on: { click: () => options.onPick('gallery') },
    },
    [galleryLabel],
  );
  const pickRow = el('div', { className: 'composer-pick-row', attrs: { role: 'group', 'aria-label': 'Add a photo' } }, [
    cameraButton,
    galleryButton,
  ]);

  const captionLabel = el('label', {
    className: 'composer-caption-label',
    text: COMPOSER_COPY.captionLabel,
    attrs: { for: 'story-composer-caption' },
  });
  const captionCount = el('span', {
    className: 'composer-caption-count',
    text: `0/${STORY_CAPTION_MAX_GRAPHEMES}`,
    attrs: { id: 'story-composer-caption-count', 'aria-live': 'polite' },
  });
  const captionHead = el('div', { className: 'composer-caption-row' }, [captionLabel, captionCount]);
  const captionInput = el('input', {
    className: 'composer-caption-input',
    attrs: {
      id: 'story-composer-caption',
      name: 'caption',
      type: 'text',
      maxlength: String(STORY_CAPTION_MAX_GRAPHEMES),
      placeholder: COMPOSER_COPY.captionPlaceholder,
      autocomplete: 'off',
      autocorrect: 'off',
      autocapitalize: 'sentences',
      enterkeyhint: 'done',
      'aria-describedby': 'story-composer-caption-count story-composer-note',
    },
  });
  captionInput.addEventListener('input', () => options.onCaptionChange(captionInput.value));

  const errorEl = el('p', {
    className: 'composer-error',
    attrs: { role: 'alert', hidden: true },
  });
  const statusEl = el('p', {
    className: 'composer-status',
    attrs: { role: 'status', hidden: true },
  });

  const postLabel = el('span', { text: COMPOSER_COPY.postLabel });
  const postButton = el(
    'button',
    { className: 'composer-post', attrs: { type: 'submit' } },
    [postLabel],
  );
  const cancelButton = el('button', {
    className: 'composer-cancel',
    text: COMPOSER_COPY.cancelLabel,
    attrs: { type: 'button' },
  });
  cancelButton.addEventListener('click', () => options.onCancel());
  const actions = el('div', { className: 'composer-actions' }, [postButton, cancelButton]);

  const form = el('form', { className: 'composer-form', attrs: { novalidate: true } }, [
    pickRow,
    captionHead,
    captionInput,
    errorEl,
    statusEl,
    actions,
  ]);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (postButton.disabled) return;
    options.onPost();
  });

  const note = el('p', {
    className: 'composer-note',
    text: COMPOSER_COPY.note,
    attrs: { id: 'story-composer-note' },
  });

  const panel = el(
    'section',
    {
      className: 'composer-panel',
      attrs: {
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': COMPOSER_COPY.titleId,
        tabindex: '-1',
      },
    },
    [head, el('div', { className: 'composer-scroll' }, [previewWrap, form, note])],
  );

  const overlay = el(
    'div',
    {
      className: 'composer-overlay',
      attrs: { 'data-open': 'false', hidden: true },
    },
    [panel],
  );
  overlay.addEventListener('click', (event) => {
    if (event.target !== overlay) return;
    options.onCancel();
  });

  function revokePreview(): void {
    if (previewUrl !== null) {
      try {
        URL.revokeObjectURL(previewUrl);
      } catch {
        // object URL already gone
      }
      previewUrl = null;
    }
    previewBytes = null;
    previewMime = null;
    previewImg.removeAttribute('src');
    previewImg.hidden = true;
    previewWrap.dataset.hasPhoto = 'false';
    previewEmpty.hidden = false;
  }

  function setPreview(photo: { bytes: Uint8Array; mime: string } | null): void {
    if (photo === null) {
      revokePreview();
      return;
    }
    if (previewBytes === photo.bytes && previewMime === photo.mime && previewUrl !== null) {
      return;
    }
    revokePreview();
    if (photo.bytes.byteLength === 0) return;
    try {
      const copy = new Uint8Array(photo.bytes);
      const blob = new Blob([copy.buffer as ArrayBuffer], {
        type: photo.mime || 'application/octet-stream',
      });
      const url = URL.createObjectURL(blob);
      previewUrl = url;
      previewBytes = photo.bytes;
      previewMime = photo.mime;
      previewImg.src = url;
      previewImg.hidden = false;
      previewEmpty.hidden = true;
      previewWrap.dataset.hasPhoto = 'true';
    } catch {
      revokePreview();
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    if (overlay.dataset.open !== 'true') return;
    if (current.status === 'closed' || current.status === 'submitting') return;
    event.preventDefault();
    options.onCancel();
  }
  document.addEventListener('keydown', onKeyDown);

  function update(state: ComposerState): void {
    current = state;
    if (state.status === 'closed') {
      overlay.hidden = true;
      overlay.dataset.open = 'false';
      overlay.dataset.status = 'closed';
      setPreview(null);
      clearNode(errorEl);
      return;
    }

    overlay.hidden = false;
    overlay.dataset.open = 'true';
    overlay.dataset.status = state.status;
    const submitting = state.status === 'submitting';
    const picking = state.status === 'picking';
    const success = state.status === 'success';
    const busy = submitting || picking;

    setPreview(state.photo);

    if (captionInput.value !== state.caption) captionInput.value = state.caption;
    captionInput.disabled = busy || success;
    captionInput.setAttribute('aria-invalid', state.captionError !== null ? 'true' : 'false');
    captionCount.textContent = `${state.captionGraphemes}/${STORY_CAPTION_MAX_GRAPHEMES}`;
    captionCount.classList.toggle('is-over', state.captionError !== null);

    cameraButton.disabled = busy || success;
    galleryButton.disabled = busy || success;
    cameraButton.setAttribute('aria-busy', state.status === 'picking' && state.source === 'camera' ? 'true' : 'false');
    galleryButton.setAttribute('aria-busy', state.status === 'picking' && state.source === 'gallery' ? 'true' : 'false');

    const error = state.status === 'error' ? state.error : null;
    errorEl.textContent = error ? error.message : '';
    errorEl.hidden = error === null;

    let statusText = '';
    if (picking) {
      statusText = state.source === 'camera' ? COMPOSER_COPY.pickingCamera : COMPOSER_COPY.pickingGallery;
    } else if (submitting) {
      statusText = COMPOSER_COPY.submitting;
    } else if (success) {
      statusText = COMPOSER_COPY.success;
    }
    statusEl.textContent = statusText;
    statusEl.hidden = statusText.length === 0;

    postButton.disabled = !state.canPost;
    postButton.setAttribute('aria-busy', submitting ? 'true' : 'false');
    const retry = error !== null && error.retryable;
    postLabel.textContent = retry ? COMPOSER_COPY.retryLabel : COMPOSER_COPY.postLabel;
    form.setAttribute('aria-busy', busy ? 'true' : 'false');
    cancelButton.disabled = submitting || success;
  }

  function focus(): void {
    const target =
      current.status === 'picking' || current.status === 'submitting'
        ? panel
        : current.status === 'editing' && current.photo !== null
          ? captionInput
          : current.status === 'error' && current.canPost
            ? postButton
            : cameraButton;
    try {
      target.focus();
    } catch {
      // focus is best effort
    }
  }

  function destroy(): void {
    document.removeEventListener('keydown', onKeyDown);
    revokePreview();
    element.remove();
  }

  update({ status: 'closed' });
  const element = overlay;
  return { element, update, focus, destroy };
}
