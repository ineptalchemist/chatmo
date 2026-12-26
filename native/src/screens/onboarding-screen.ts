// Release onboarding/sign-in screen (D38 slice D): plain DOM form backed by
// the pure onboarding view model. Handle input + Sign in only; production
// client metadata is compiled in (config.ts), there is no metadata URL field,
// diagnostics log or storage probe in the release flow. Never renders tokens,
// raw callback URLs or secrets. Tests cover the view model.
import type { OnboardingState } from '../views/onboarding';
import { clearNode, el } from './dom';

export interface OnboardingScreenOptions {
  onHandleChange(handle: string): void;
  onSignIn(handle: string): void;
}

export interface OnboardingScreenHandle {
  readonly element: HTMLElement;
  update(state: OnboardingState): void;
  destroy(): void;
}

export function mountOnboardingScreen(options: OnboardingScreenOptions): OnboardingScreenHandle {
  const noticeEl = el('p', { className: 'notice', attrs: { role: 'status', hidden: true } });
  const alertEl = el('p', { className: 'alert', attrs: { role: 'alert', hidden: true } });
  const input = el('input', {
    className: 'field-input',
    attrs: {
      id: 'handle',
      name: 'handle',
      type: 'text',
      placeholder: 'maya.bsky.social',
      autocomplete: 'username',
      autocapitalize: 'none',
      autocorrect: 'off',
      spellcheck: 'false',
      enterkeyhint: 'go',
      required: true,
      'aria-describedby': 'handle-hint handle-note',
    },
  });
  const buttonLabel = el('span', { className: 'button-label', text: 'continue' });
  const submitButton = el(
    'button',
    { className: 'primary-button', attrs: { type: 'submit' } },
    [buttonLabel, el('span', { className: 'button-arrow', text: '→', attrs: { 'aria-hidden': 'true' } })],
  );
  const pendingNote = el('p', {
    className: 'pending-note',
    attrs: { role: 'status', hidden: true },
  });
  const signedInNote = el('p', {
    className: 'signed-in-note',
    attrs: { role: 'status', hidden: true },
  });
  const form = el('form', { className: 'onboarding-form', attrs: { novalidate: true } }, [
    el('div', { className: 'field-head' }, [
      el('label', { className: 'field-label', text: 'Atmosphere handle', attrs: { for: 'handle' } }),
      el('span', { className: 'field-hint', text: 'any PDS works', attrs: { id: 'handle-hint' } }),
    ]),
    input,
    submitButton,
    el('p', {
      className: 'field-note',
      text: 'no password — approve access on your server.',
      attrs: { id: 'handle-note' },
    }),
    pendingNote,
    signedInNote,
  ]);

  input.addEventListener('input', () => options.onHandleChange(input.value));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (submitButton.disabled) return;
    options.onSignIn(input.value);
  });

  const element = el('main', { className: 'onboarding', attrs: { 'data-screen': 'onboarding' } }, [
    el('header', { className: 'onboarding-brand' }, [
      el('span', { className: 'wordmark', text: 'chatmo' }),
      el('span', { className: 'sparkles', attrs: { 'aria-hidden': 'true' } }, [
        el('span', { className: 'sparkle sparkle-rose', text: '✦' }),
        el('span', { className: 'sparkle sparkle-iris', text: '✦' }),
      ]),
    ]),
    el('section', { className: 'onboarding-card', attrs: { 'aria-labelledby': 'onboarding-title' } }, [
      el('p', { className: 'eyebrow', text: 'members-only stories' }),
      el('h1', { className: 'display-title', text: 'come on in', attrs: { id: 'onboarding-title' } }),
      el('p', {
        className: 'lede',
        text: "sign in with your Atmosphere handle to see today's stories from your circle.",
      }),
      noticeEl,
      alertEl,
      form,
    ]),
    el('p', { className: 'onboarding-footer', text: 'no feed · no strangers · just your circle' }),
  ]);

  function update(state: OnboardingState): void {
    const pending = state.status === 'pending';
    const signedIn = state.status === 'signed-in';
    const notice = state.status === 'signed-out' && state.notice ? state.notice : '';
    noticeEl.textContent = notice;
    noticeEl.hidden = notice.length === 0;

    const errorMessage = state.status === 'error' ? state.error.message : '';
    alertEl.textContent = errorMessage;
    alertEl.hidden = errorMessage.length === 0;
    input.setAttribute('aria-invalid', errorMessage.length > 0 ? 'true' : 'false');

    if (state.status !== 'signed-in' && input.value !== state.handle) {
      input.value = state.handle;
    }
    input.disabled = pending || signedIn;
    submitButton.disabled = pending || signedIn;
    submitButton.setAttribute('aria-busy', pending ? 'true' : 'false');
    buttonLabel.textContent = pending ? 'waiting for approval…' : 'continue';

    pendingNote.textContent = pending ? state.note : '';
    pendingNote.hidden = !pending;
    signedInNote.textContent = signedIn ? 'signed in — loading your circle…' : '';
    signedInNote.hidden = !signedIn;
    form.hidden = signedIn;
    form.setAttribute('aria-busy', pending ? 'true' : 'false');
  }

  function destroy(): void {
    clearNode(element);
  }

  return { element, update, destroy };
}
