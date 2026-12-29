// D46 live /messages shell runtime: wires the shared floating morph dock to the
// MessagesHub in-place chat. The dock form forwards send text through
// `messages-hub:send`, locks while the hub reports `messages-hub:send-state`,
// closes popovers on expansion, clears drafts on collapse, follows the visible
// viewport/keyboard and exposes `--shell-height` for the compose popover.
// ClientRouter-safe: one window listener registry + one AbortController per
// connected `.messages-screen` shell. Tests: messages-hub unit + docs.
import { registerPageRuntime } from '../layouts/page-runtime';

interface SendStateDetail {
  status: 'pending' | 'sent' | 'failed';
  peerDid?: string;
  text?: string;
  message?: string;
}

interface StateChangeDetail {
  state: 'list' | 'expanded';
  peerDid?: string;
  source?: string;
}

interface LiveRuntime {
  roots: Map<HTMLElement, AbortController>;
}

function runtime(): LiveRuntime {
  const win = window as typeof window & { __chatmoMessagesLiveRuntime?: LiveRuntime };
  return (win.__chatmoMessagesLiveRuntime ??= { roots: new Map() });
}

function setupShell(shell: HTMLElement, signal: AbortSignal): void {
  const form = shell.querySelector<HTMLFormElement>('[data-morph-message]');
  const input = form?.querySelector<HTMLInputElement>('input[name="text"]') ?? null;
  const dock = shell.querySelector<HTMLElement>('[data-morph-dock]');
  if (!form || !input || !dock) return;
  const formEl = form;
  const dockEl = dock;

  const sendButton = formEl.querySelector<HTMLButtonElement>('button[type="submit"]');
  let submitting = false;

  function setSubmitting(next: boolean): void {
    submitting = next;
    if (next) {
      formEl.dataset.submitting = 'true';
      formEl.setAttribute('aria-busy', 'true');
    } else {
      formEl.removeAttribute('data-submitting');
      formEl.removeAttribute('aria-busy');
    }
    if (sendButton) {
      sendButton.disabled = next;
      if (next) sendButton.setAttribute('aria-busy', 'true');
      else sendButton.removeAttribute('aria-busy');
    }
  }

  function closePopovers(): void {
    for (const popover of dockEl.querySelectorAll<
      HTMLElement & { hidePopover?: () => void }
    >('[data-dock-popover][popover]')) {
      if (popover.matches(':popover-open')) popover.hidePopover?.();
    }
  }

  formEl.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      if (submitting) return;
      const text = input.value.trim();
      if (!text) {
        input.focus({ preventScroll: true });
        return;
      }
      const hub = shell.querySelector<HTMLElement>('.messages-hub');
      if (!hub || hub.dataset.state !== 'expanded') return;
      hub.dispatchEvent(
        new CustomEvent('messages-hub:send', { detail: { text }, bubbles: true }),
      );
    },
    { signal },
  );

  shell.addEventListener(
    'messages-hub:send-state',
    (event) => {
      const detail = (event as CustomEvent<SendStateDetail>).detail;
      if (!detail) return;
      if (detail.status === 'pending') {
        setSubmitting(true);
        return;
      }
      setSubmitting(false);
      if (detail.status === 'sent') {
        if (typeof detail.text === 'string' && input.value.trim() === detail.text) {
          input.value = '';
        }
        return;
      }
      if (detail.status === 'failed') {
        input.focus({ preventScroll: true });
      }
    },
    { signal },
  );

  shell.addEventListener(
    'messages-hub:state-change',
    (event) => {
      const detail = (event as CustomEvent<StateChangeDetail>).detail;
      if (!detail) return;
      if (detail.state === 'expanded') {
        closePopovers();
        return;
      }
      if (detail.state === 'list' && !submitting) {
        input.blur();
        input.value = '';
      }
    },
    { signal },
  );

  shell.addEventListener(
    'messages-hub:focus-composer',
    () => {
      requestAnimationFrame(() => {
        if (!input.disabled) input.focus({ preventScroll: true });
      });
    },
    { signal },
  );

  // Publish the visible shell height for the searchable compose popover
  // (`--shell-height`) and flag the local keyboard-open state for the floating
  // dock/list clearance (Base already keeps `--app-height` tied to the visible
  // visual viewport).
  const vv = window.visualViewport;
  let frame = 0;
  let baseline = (vv?.height ?? window.innerHeight) + (vv?.offsetTop ?? 0);
  let baselineWidth = vv?.width ?? window.innerWidth;
  let keyboardOpen = false;

  function editableFocused(): boolean {
    const el = document.activeElement;
    return (
      el instanceof HTMLElement &&
      (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
    );
  }

  function syncShellHeight(): void {
    shell.style.setProperty('--shell-height', `${Math.round(shell.getBoundingClientRect().height)}px`);
  }

  function syncKeyboard(): void {
    if (!vv) {
      syncShellHeight();
      return;
    }
    if (Math.abs(vv.scale - 1) > 0.01) return;
    const width = vv.width;
    const height = vv.height;
    const visibleBottom = height + (vv.offsetTop ?? 0);
    if (!baseline || Math.abs(width - baselineWidth) > 20) {
      baseline = visibleBottom;
      baselineWidth = width;
      keyboardOpen = false;
    }
    const shrink = baseline - visibleBottom;
    const narrow =
      (window.matchMedia?.('(hover: none), (pointer: coarse)').matches ?? false) ||
      window.innerWidth <= 640;
    if (narrow && editableFocused() && shrink >= 120) {
      keyboardOpen = true;
    } else if (keyboardOpen && shrink <= 1) {
      keyboardOpen = false;
      baseline = visibleBottom;
      baselineWidth = width;
    } else if (!keyboardOpen && !editableFocused() && shrink > 1) {
      baseline = visibleBottom;
      baselineWidth = width;
    } else if (!keyboardOpen && shrink < -1) {
      baseline = visibleBottom;
      baselineWidth = width;
    }
    shell.dataset.keyboardOpen = keyboardOpen ? 'true' : 'false';
    syncShellHeight();
  }

  function queueSync(): void {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      syncKeyboard();
    });
  }

  vv?.addEventListener('resize', queueSync, { passive: true, signal });
  vv?.addEventListener('scroll', queueSync, { passive: true, signal });
  window.addEventListener('resize', queueSync, { passive: true, signal });
  document.addEventListener('focusin', queueSync, { signal });
  document.addEventListener('focusout', queueSync, { signal });
  signal.addEventListener('abort', () => {
    if (frame) cancelAnimationFrame(frame);
  });

  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(syncShellHeight);
    observer.observe(shell);
    signal.addEventListener('abort', () => observer.disconnect());
  }

  syncKeyboard();
}

export function initMessagesLive(root: ParentNode = document): void {
  const state = runtime();
  for (const [shell, controller] of state.roots) {
    if (!shell.isConnected) {
      controller.abort();
      state.roots.delete(shell);
    }
  }
  for (const shell of root.querySelectorAll<HTMLElement>('.messages-screen')) {
    if (state.roots.has(shell)) continue;
    if (!shell.querySelector('[data-morph-dock]')) continue;
    const controller = new AbortController();
    state.roots.set(shell, controller);
    setupShell(shell, controller.signal);
  }
}

registerPageRuntime('messages-live', (doc) => {
  doc.addEventListener('astro:page-load', () => initMessagesLive(doc));
});
