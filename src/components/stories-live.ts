// D46 live /stories shell runtime: wires the floating morph dock reply form to
// the StoryCarousel in-place chat. The form forwards text through
// `story-carousel:reply`, locks while the carousel reports
// `story-carousel:reply-state`, closes StoryDock popovers on expansion, clears
// drafts on collapse, tracks the active slide's comment action/story fields,
// and follows the visible viewport/keyboard (`--shell-height`, keyboard state).
// ClientRouter-safe: one window registry + one AbortController per shell.
import { registerPageRuntime } from '../layouts/page-runtime';

interface ReplyStateDetail {
  status: 'pending' | 'sent' | 'failed';
  text?: string;
  slideKey?: string;
  message?: string;
}

interface StateChangeDetail {
  state: 'list' | 'expanded';
  chatOpen?: boolean;
}

interface ActiveDetail {
  action?: string;
  uri?: string;
  cid?: string;
}

interface LiveRuntime {
  roots: Map<HTMLElement, AbortController>;
}

function runtime(): LiveRuntime {
  const win = window as typeof window & { __chatmoStoriesLiveRuntime?: LiveRuntime };
  return (win.__chatmoStoriesLiveRuntime ??= { roots: new Map() });
}

function setupShell(shell: HTMLElement, signal: AbortSignal): void {
  const dock = shell.querySelector<HTMLElement>('[data-morph-dock]');
  if (!dock) return;
  const dockEl = dock;

  const formFor = () => shell.querySelector<HTMLFormElement>('[data-morph-reply]');
  const inputFor = () => formFor()?.querySelector<HTMLInputElement>('input[name="text"]') ?? null;
  const buttonFor = () =>
    formFor()?.querySelector<HTMLButtonElement>('button[type="submit"]') ?? null;
  const carouselFor = () => shell.querySelector<HTMLElement>('.story-carousel');
  let submitting = false;

  function setSubmitting(next: boolean): void {
    submitting = next;
    const form = formFor();
    if (!form) return;
    if (next) {
      form.dataset.submitting = 'true';
      form.setAttribute('aria-busy', 'true');
    } else {
      form.removeAttribute('data-submitting');
      form.removeAttribute('aria-busy');
    }
    const button = buttonFor();
    if (button) {
      button.disabled = next;
      if (next) button.setAttribute('aria-busy', 'true');
      else button.removeAttribute('aria-busy');
    }
  }

  function closePopovers(): void {
    for (const popover of dockEl.querySelectorAll<
      HTMLElement & { hidePopover?: () => void }
    >('[data-dock-popover][popover]')) {
      if (popover.matches(':popover-open')) popover.hidePopover?.();
    }
  }

  function syncActive(detail: ActiveDetail): void {
    const form = formFor();
    if (!form) return;
    if (typeof detail.action === 'string' && detail.action) form.action = detail.action;
    const uriInput = form.querySelector<HTMLInputElement>('input[name="storyUri"]');
    if (uriInput && typeof detail.uri === 'string') uriInput.value = detail.uri;
    const cidInput = form.querySelector<HTMLInputElement>('input[name="storyCid"]');
    if (cidInput && typeof detail.cid === 'string') cidInput.value = detail.cid;
  }

  // Delegate submit so the streamed MorphComposer panel can arrive after the
  // shell runtime initialized; JS intercepts and lets the inline JSON boundary
  // own retries/idempotency, while no-JS posts the server-rendered form.
  shell.addEventListener(
    'submit',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLFormElement) || !target.matches('[data-morph-reply]')) return;
      event.preventDefault();
      if (submitting) return;
      const input = inputFor();
      const carousel = carouselFor();
      if (!input || !carousel) return;
      const text = input.value.trim();
      if (!text) {
        input.focus({ preventScroll: true });
        return;
      }
      if (carousel.dataset.state !== 'expanded') return;
      carousel.dispatchEvent(
        new CustomEvent('story-carousel:reply', { detail: { text }, bubbles: true }),
      );
    },
    { signal },
  );

  shell.addEventListener(
    'story-carousel:reply-state',
    (event) => {
      const detail = (event as CustomEvent<ReplyStateDetail>).detail;
      if (!detail) return;
      if (detail.status === 'pending') {
        setSubmitting(true);
        return;
      }
      setSubmitting(false);
      const input = inputFor();
      if (detail.status === 'sent') {
        if (input && typeof detail.text === 'string' && input.value.trim() === detail.text) {
          input.value = '';
        }
        return;
      }
      if (detail.status === 'failed') {
        input?.focus({ preventScroll: true });
      }
    },
    { signal },
  );

  shell.addEventListener(
    'story-carousel:state-change',
    (event) => {
      const detail = (event as CustomEvent<StateChangeDetail>).detail;
      if (!detail) return;
      if (detail.state === 'expanded') {
        closePopovers();
        return;
      }
      if (detail.state === 'list' && !submitting) {
        const input = inputFor();
        input?.blur();
        if (input) input.value = '';
      }
    },
    { signal },
  );

  shell.addEventListener(
    'story-carousel:active',
    (event) => {
      const detail = (event as CustomEvent<ActiveDetail>).detail;
      if (detail) syncActive(detail);
    },
    { signal },
  );

  const initialCarousel = carouselFor();
  if (initialCarousel?.dataset.activeAction) {
    syncActive({
      action: initialCarousel.dataset.activeAction,
      uri: initialCarousel.dataset.activeUri,
      cid: initialCarousel.dataset.activeCid,
    });
  } else if (initialCarousel && !formFor()) {
    // The streamed form already carries SSR action/hidden fields; re-sync when
    // its promise lands if the carousel did not expose dataset values yet.
    const syncInitial = (): void => {
      const carousel = carouselFor();
      if (carousel?.dataset.activeAction) {
        syncActive({
          action: carousel.dataset.activeAction,
          uri: carousel.dataset.activeUri,
          cid: carousel.dataset.activeCid,
        });
      }
    };
    requestAnimationFrame(syncInitial);
  }

  const vv = window.visualViewport;
  let frame = 0;
  let baseline = (vv?.height ?? window.innerHeight) + (vv?.offsetTop ?? 0);
  let baselineWidth = vv?.width ?? window.innerWidth;
  let keyboardOpen = false;
  let restingShellHeight = Math.round(shell.getBoundingClientRect().height) || Math.round(baseline);
  let pinnedLayoutHeight = 0;

  function editableFocused(): boolean {
    const el = document.activeElement;
    return (
      el instanceof HTMLElement &&
      (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
    );
  }

  function syncShellHeight(): void {
    const height = Math.round(shell.getBoundingClientRect().height);
    shell.style.setProperty('--shell-height', `${height}px`);
    shell.style.setProperty('--sc-host-h', `${height}px`);
    if (keyboardOpen && pinnedLayoutHeight > 0) {
      shell.style.setProperty('--stories-layout-h', `${pinnedLayoutHeight}px`);
      return;
    }
    shell.style.removeProperty('--stories-layout-h');
    if (!keyboardOpen) {
      restingShellHeight = Math.max(1, Math.round(baseline || height));
    }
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
    let nextKeyboardOpen = keyboardOpen;
    if (narrow && editableFocused() && shrink >= 120) {
      nextKeyboardOpen = true;
    } else if (keyboardOpen && shrink <= 1) {
      nextKeyboardOpen = false;
      baseline = visibleBottom;
      baselineWidth = width;
    } else if (!keyboardOpen && !editableFocused() && shrink > 1) {
      baseline = visibleBottom;
      baselineWidth = width;
    } else if (!keyboardOpen && shrink < -1) {
      baseline = visibleBottom;
      baselineWidth = width;
    }
    if (nextKeyboardOpen && !keyboardOpen) {
      pinnedLayoutHeight = restingShellHeight || Math.round(baseline);
      shell.style.setProperty('--stories-layout-h', `${pinnedLayoutHeight}px`);
    } else if (!nextKeyboardOpen && keyboardOpen) {
      pinnedLayoutHeight = 0;
      shell.style.removeProperty('--stories-layout-h');
    }
    keyboardOpen = nextKeyboardOpen;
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

export function initStoriesLive(root: ParentNode = document): void {
  const state = runtime();
  for (const [shell, controller] of state.roots) {
    if (!shell.isConnected) {
      controller.abort();
      state.roots.delete(shell);
    }
  }
  for (const shell of root.querySelectorAll<HTMLElement>('.stories-screen')) {
    if (state.roots.has(shell)) continue;
    if (!shell.querySelector('[data-morph-dock]')) continue;
    const controller = new AbortController();
    state.roots.set(shell, controller);
    setupShell(shell, controller.signal);
  }
}

registerPageRuntime('stories-live', (doc) => {
  doc.addEventListener('astro:page-load', () => initStoriesLive(doc));
});
