// StoryExpandedCarousel client script (D18/D27): browser-native expanded story
// carousel scroll focus, clamped arrows, hash sync, click-to-expand
// near-fullscreen, and the mobile chat-sheet detent/gestures/inert/focus.
// Bundled through the component's `<script>` import (no framework or secrets;
// authenticated same-origin comment reads only when an unloaded slide becomes active)
// and exported as pure decision helpers for Vitest coverage.
// D41: init is idempotent per root on astro:page-load with one lifecycle
// listener per window; each root's AbortController tears down its
// root/document/window listeners when the swapped-out root disconnects.
//
// DOM contract (rendered by StoryExpandedCarousel.astro / StoryExpandedDesktop
// / StoriesComments):
// - root: `.expanded-carousel` with `data-selected-index`,
//   `data-fullscreen` (`'true'` while expanded), `data-enhanced` (`'true'`
//   set once wired)
// - track: `.expanded-track` (scrollable, `tabindex="0"`) with slides
//   `.expanded-slide[id][data-slide-index][data-slide-label]
//   [data-story-key][data-story-uri][data-story-cid][data-comments-loaded]
//   [data-selected][data-active]`; ids are
//   `<prefix>story-slide-<slug>` and form the arrow/hash anchors
// - carousel arrows: `a.expanded-arrow--prev` / `a.expanded-arrow--next`
//   (href `#<slide id>`, `hidden` + `aria-disabled="true"` at the ends)
// - collapse: `button.expanded-collapse` inside each slide
// - mobile sheet per slide: `.expanded-inner[data-detent="photo|comments"]`
//   (plus `data-sheet-ready="true"`, transient `data-dragging="true"`, and
//   `data-open-chat-hash="true"` for comment-post landings) containing
//   `.stories-comments` with `.sheet-head`, `.sheet-collapse`, `.chat-handle`,
//   `.chat-scroll`, and `.comment-input`
// - interactive descendants: `INTERACTIVE_SELECTOR`; frame previews identify
//   themselves with `[data-frame="desktop"]` / `[data-frame="mobile"]`
// - hash targets can be a slide id or the slide's chat/photo anchor ids; a
//   `.stories-comments` target opens the sheet (comment-post landing)

import {
  STORY_CHAT_COPY,
  storyChatCount,
  storyChatHandleAriaLabel,
  storyChatHandleLabel,
  storyChatRows,
} from '../server/story-chat';
import type { StoryCommentItem } from '../server/space-view';
import { newSubmissionId } from '../../shared/story-submission';

export const MOTION_REDUCE_QUERY = '(prefers-reduced-motion: reduce)';
export const CAROUSEL_SELECTOR = '.expanded-carousel';
export const INTERACTIVE_SELECTOR =
  'a, button, input, textarea, select, label, form, [contenteditable="true"], .stories-comments, .comment-bar';
const COMMENT_MUTATION_TIMEOUT_MS = 12_000;
const COMMENT_MUTATION_ERROR = "Couldn't add your comment. Try again.";

interface CarouselRuntime {
  bound: boolean;
  roots: Map<HTMLElement, AbortController>;
}

// D41: the ClientRouter skips already-run component scripts after a swap, so
// register one astro:page-load init listener per window, abort any root whose
// listeners belong to a swapped-out (disconnected) DOM node, and re-init the
// new roots (setupExpandedCarousel keeps its per-root data-enhanced guard).
function carouselRuntime(): CarouselRuntime {
  const runtimeWindow = window as typeof window & {
    __chatmoCarouselRuntime?: CarouselRuntime;
  };
  return (runtimeWindow.__chatmoCarouselRuntime ??= {
    bound: false,
    roots: new Map<HTMLElement, AbortController>(),
  });
}

function bindCarouselLifecycle(): void {
  const runtime = carouselRuntime();
  if (runtime.bound) return;
  runtime.bound = true;
  document.addEventListener('astro:page-load', () => {
    for (const [root, controller] of runtime.roots) {
      if (!root.isConnected) {
        controller.abort();
        runtime.roots.delete(root);
      }
    }
    initStoryExpandedCarousels();
  });
}

// D18 mobile expanded story: photo detent ↔ comments sheet (72% / 28% peek).
// Progressive enhancement only: the no-JS `:target` anchor opens the sheet
// and the comment form stays a normal POST. Axis lock at 8px, 35% or
// 0.45px/ms flick commit, reduced motion snaps (CSS transition: none).
export const AXIS_THRESHOLD = 8;
export const SNAP_FRACTION = 0.35;
export const FLICK_VELOCITY = 0.45;

export type SheetDetent = 'photo' | 'comments';
export type SheetDragOrigin = 'photo' | 'comments';
export type AxisLock = 'pending' | 'horizontal' | 'vertical';

export function clampProgress(value: number): number {
  return Math.max(0, Math.min(1, value));
}

// Axis lock decision while a gesture is pending: movements under 8px stay
// pending; the first larger movement wins on the dominant axis.
export function axisLock(dx: number, dy: number): AxisLock {
  if (Math.abs(dx) < AXIS_THRESHOLD && Math.abs(dy) < AXIS_THRESHOLD) return 'pending';
  return Math.abs(dx) >= Math.abs(dy) ? 'horizontal' : 'vertical';
}

// Translates a sheet drag delta into CSS `--sheet-progress` (0 closed photo
// detent, 1 open comments sheet). Dragging up raises the sheet from the photo
// detent and dragging down lowers it from the comments detent.
export function progressForDetent(
  from: SheetDragOrigin,
  dy: number,
  sheetHeight: number,
): number {
  return from === 'photo' ? -dy / sheetHeight : 1 - dy / sheetHeight;
}

// Settles a released sheet drag: the 35% snap threshold or a 0.45px/ms flick
// in the commit direction decides the destination detent.
export function settleDetent(
  from: SheetDragOrigin,
  startY: number,
  finalY: number,
  velocity: number,
  sheetHeight: number,
): SheetDetent {
  const progress = progressForDetent(from, finalY - startY, sheetHeight);
  if (from === 'photo') {
    return progress >= SNAP_FRACTION || -velocity >= FLICK_VELOCITY ? 'comments' : 'photo';
  }
  return progress <= 1 - SNAP_FRACTION || velocity >= FLICK_VELOCITY ? 'photo' : 'comments';
}

export function clampIndex(index: number, count: number): number {
  return Math.min(Math.max(index, 0), Math.max(count - 1, 0));
}

export function isLiveStoriesPath(pathname: string): boolean {
  return pathname === '/stories' || pathname === '/stories/';
}

// Desktop carousel layout comes from the deterministic dev preview frame when
// present, otherwise from the >=1024px viewport query.
export function resolveDesktopLayout(
  frameKind: string | null,
  viewportMatches: boolean,
): boolean {
  if (frameKind === 'desktop') return true;
  if (frameKind === 'mobile') return false;
  return viewportMatches;
}

export interface InitialSlideInput {
  hash: string;
  slideIds: readonly string[];
  // Index of the slide carrying data-selected="true" (-1 when absent).
  selectedIndex?: number | null;
  // Index of the `.expanded-slide` owning the hash target element, when the
  // hash did not name a slide id directly.
  targetOwnerIndex?: number | null;
  // True when that target element is the slide's `.stories-comments` sheet.
  targetOpensChat?: boolean;
  selectedIndexData?: string | null;
}

export interface InitialSlide {
  index: number;
  opensChat: boolean;
}

// Resolve the initial slide from the URL hash: slide id first, then a slide's
// chat/photo anchor (the chat anchor also opens the sheet for comment-post
// landing), then the server-rendered selected slide, then the carousel's
// data-selected-index attribute, clamped to the slide range.
export function resolveInitialSlide(input: InitialSlideInput): InitialSlide {
  if (input.slideIds.length === 0) return { index: 0, opensChat: false };
  let initial = -1;
  let opensChat = false;
  const hash = input.hash.replace(/^#/, '');
  if (hash) {
    try {
      const decoded = decodeURIComponent(hash);
      initial = input.slideIds.findIndex((id) => id === decoded);
      if (initial < 0) {
        const owner = input.targetOwnerIndex;
        if (typeof owner === 'number' && owner >= 0 && owner < input.slideIds.length) {
          initial = owner;
          if (input.targetOpensChat) opensChat = true;
        }
      }
    } catch {
      initial = -1;
    }
  }
  if (initial < 0) {
    const selected = input.selectedIndex;
    initial = typeof selected === 'number' && selected >= 0 ? selected : -1;
  }
  if (initial < 0) {
    const fromAttribute = Number(input.selectedIndexData);
    initial = Number.isInteger(fromAttribute) ? fromAttribute : 0;
  }
  initial = clampIndex(initial, input.slideIds.length);
  return { index: initial, opensChat };
}

export interface ArrowState {
  hidden: boolean;
  href: string | null;
  label: string;
  ariaDisabled: boolean;
}

export interface ArrowStates {
  prev: ArrowState;
  next: ArrowState;
}

function arrowLabel(value: string | undefined): string {
  return value || 'story';
}

// Clamped carousel-level arrow state for the centered slide: prev targets
// index - 1 and next index + 1; at the ends the arrow is hidden/aria-disabled
// with no href (no wrap-around).
export function arrowStatesAt(
  index: number,
  slideIds: readonly string[],
  slideLabels: readonly string[],
): ArrowStates {
  const count = slideIds.length;
  const hasPrev = index > 0;
  const hasNext = index < count - 1;
  const prevTarget = hasPrev ? index - 1 : -1;
  const nextTarget = hasNext ? index + 1 : -1;
  return {
    prev: hasPrev
      ? {
          hidden: false,
          href: `#${slideIds[prevTarget]}`,
          label: `Previous story: ${arrowLabel(slideLabels[prevTarget])}`,
          ariaDisabled: false,
        }
      : { hidden: true, href: null, label: 'Previous story', ariaDisabled: true },
    next: hasNext
      ? {
          hidden: false,
          href: `#${slideIds[nextTarget]}`,
          label: `Next story: ${arrowLabel(slideLabels[nextTarget])}`,
          ariaDisabled: false,
        }
      : { hidden: true, href: null, label: 'Next story', ariaDisabled: true },
  };
}


function isStoryComment(value: unknown): value is StoryCommentItem {
  if (!value || typeof value !== 'object') return false;
  const comment = value as Partial<StoryCommentItem>;
  return (
    typeof comment.repo === 'string' &&
    typeof comment.rkey === 'string' &&
    typeof comment.storyUri === 'string' &&
    typeof comment.text === 'string' &&
    typeof comment.createdAt === 'string' &&
    typeof comment.expiresAt === 'string'
  );
}

function appendTextElement<K extends keyof HTMLElementTagNameMap>(
  parent: Node,
  tag: K,
  className: string,
  text: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  parent.appendChild(element);
  return element;
}

function commentAuthorFromElement(element: HTMLElement): StoryCommentItem['author'] {
  const displayName = element.dataset.commentAuthorName;
  const handle = element.dataset.commentAuthorHandle;
  const avatarCid = element.dataset.commentAvatarCid;
  const avatarMime = element.dataset.commentAvatarMime;
  const avatarSize = Number(element.dataset.commentAvatarSize);
  const avatar =
    avatarCid && avatarMime && Number.isFinite(avatarSize) && avatarSize >= 0
      ? { cid: avatarCid, mimeType: avatarMime, size: avatarSize }
      : undefined;
  if (!displayName && !handle && !avatar) return undefined;
  return { displayName, handle, avatar };
}

function commentsFromSlide(slide: HTMLElement): StoryCommentItem[] {
  return Array.from(slide.querySelectorAll<HTMLElement>('[data-comment-rkey]'))
    .filter((row) => !row.hasAttribute('data-pending-submission-id'))
    .map((row) => ({
      repo: row.dataset.commentRepo ?? '',
      rkey: row.dataset.commentRkey ?? '',
      storyUri: row.dataset.commentStoryUri ?? '',
      text: row.querySelector<HTMLElement>('.comment-text')?.textContent ?? '',
      createdAt: row.dataset.commentCreatedAt ?? '',
      expiresAt: row.dataset.commentExpiresAt ?? '',
      cid: row.dataset.commentCid,
      author: commentAuthorFromElement(row),
    }));
}

function setCommentData(itemElement: HTMLElement, comment: StoryCommentItem): void {
  itemElement.dataset.commentRepo = comment.repo;
  itemElement.dataset.commentRkey = comment.rkey;
  itemElement.dataset.commentStoryUri = comment.storyUri;
  itemElement.dataset.commentCreatedAt = comment.createdAt;
  itemElement.dataset.commentExpiresAt = comment.expiresAt;
  if (comment.cid) itemElement.dataset.commentCid = comment.cid;
  if (comment.author?.displayName) {
    itemElement.dataset.commentAuthorName = comment.author.displayName;
  }
  if (comment.author?.handle) itemElement.dataset.commentAuthorHandle = comment.author.handle;
  if (comment.author?.avatar) {
    itemElement.dataset.commentAvatarCid = comment.author.avatar.cid;
    itemElement.dataset.commentAvatarMime = comment.author.avatar.mimeType;
    itemElement.dataset.commentAvatarSize = String(comment.author.avatar.size);
  }
}

function scopeGeneratedComments(sheet: HTMLElement, scroll: HTMLElement): void {
  const scopeAttributes = sheet
    .getAttributeNames()
    .filter((name) => name.startsWith('data-astro-cid-'));
  for (const element of scroll.querySelectorAll<HTMLElement>('*')) {
    for (const name of scopeAttributes) element.setAttribute(name, sheet.getAttribute(name) ?? '');
  }
}

function renderLoadedComments(slide: HTMLElement, comments: StoryCommentItem[]): void {
  const rows = storyChatRows(comments, Date.now());
  const sheet = slide.querySelector<HTMLElement>('.stories-comments');
  const scroll = sheet?.querySelector<HTMLElement>('.chat-scroll');
  const count = sheet?.querySelector<HTMLElement>('.sheet-count');
  if (!sheet || !scroll || !count) return;

  scroll.replaceChildren();
  count.textContent = storyChatCount(rows.length);
  if (rows.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'chat-empty';
    const icon = document.createElement('span');
    icon.className = 'chat-empty-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5.5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H11l-4.5 3v-3H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" /></svg>';
    empty.appendChild(icon);
    appendTextElement(empty, 'p', 'chat-empty-title', STORY_CHAT_COPY.emptyTitle);
    appendTextElement(empty, 'p', 'chat-empty-body', STORY_CHAT_COPY.emptyBody);
    scroll.appendChild(empty);
  } else {
    const list = document.createElement('ul');
    list.className = 'comments-list';
    list.setAttribute('role', 'log');
    list.setAttribute('aria-relevant', 'additions');
    for (const row of rows) {
      const item = document.createElement('li');
      item.className = `comment-row chat-message ${row.groupStart ? 'chat-message--group-start' : 'chat-message--cont'}`;
      setCommentData(item, row.comment);
      if (row.groupStart) {
        const avatarLink = document.createElement('a');
        avatarLink.className = 'comment-avatar-link';
        avatarLink.href = `/home/${row.comment.repo}`;
        avatarLink.setAttribute('aria-label', `Open ${row.name}'s home`);
        if (row.comment.author?.avatar) {
          const avatar = document.createElement('img');
          avatar.className = `comment-avatar comment-avatar--img comment-avatar--${row.tone}`;
          avatar.src = `/avatar/${row.comment.repo}`;
          avatar.alt = '';
          avatar.setAttribute('aria-hidden', 'true');
          avatar.draggable = false;
          avatarLink.appendChild(avatar);
        } else {
          const avatar = appendTextElement(
            avatarLink,
            'span',
            `comment-avatar comment-avatar--${row.tone}`,
            row.initial,
          );
          avatar.setAttribute('aria-hidden', 'true');
        }
        item.appendChild(avatarLink);
      } else {
        const spacer = document.createElement('span');
        spacer.className = 'comment-avatar-spacer';
        spacer.setAttribute('aria-hidden', 'true');
        item.appendChild(spacer);
      }

      const bubble = document.createElement('div');
      bubble.className = 'chat-bubble';
      if (row.groupStart) {
        const meta = document.createElement('div');
        meta.className = 'comment-meta';
        const identity = document.createElement('a');
        identity.className = 'comment-identity comment-author-link';
        identity.href = `/home/${row.comment.repo}`;
        identity.setAttribute('aria-label', `Open ${row.name}'s home`);
        appendTextElement(identity, 'span', 'comment-name', row.name);
        if (row.handle) appendTextElement(identity, 'span', 'comment-handle', row.handle);
        meta.appendChild(identity);
        const time = appendTextElement(meta, 'time', 'comment-time', row.relativeTime);
        time.dateTime = row.comment.createdAt;
        bubble.appendChild(meta);
      }
      appendTextElement(bubble, 'p', 'comment-text', row.comment.text);
      item.appendChild(bubble);
      list.appendChild(item);
    }
    scroll.appendChild(list);
  }

  scopeGeneratedComments(sheet, scroll);
  const handle = slide.querySelector<HTMLAnchorElement>('.chat-handle');
  if (handle) {
    const handleCount = handle.querySelector<HTMLElement>('.chat-handle__count');
    if (handleCount) handleCount.textContent = storyChatHandleLabel(rows.length);
    handle.setAttribute('aria-label', storyChatHandleAriaLabel(rows.length));
  }
  slide.dataset.commentsLoaded = 'true';
}

function renderCommentsError(slide: HTMLElement): void {
  const scroll = slide.querySelector<HTMLElement>('.stories-comments .chat-scroll');
  if (!scroll) return;
  scroll.replaceChildren();
  const alert = document.createElement('p');
  alert.className = 'alert';
  alert.setAttribute('role', 'alert');
  alert.textContent = STORY_CHAT_COPY.loadError;
  scroll.appendChild(alert);
  const sheet = slide.querySelector<HTMLElement>('.stories-comments');
  for (const name of sheet?.getAttributeNames().filter((item) => item.startsWith('data-astro-cid-')) ?? []) {
    alert.setAttribute(name, sheet?.getAttribute(name) ?? '');
  }
  slide.dataset.commentsLoaded = 'error';
}

function setupMobileStory(carousel: HTMLElement, slide: HTMLElement, signal: AbortSignal) {
  const inner = slide.querySelector<HTMLElement>('.expanded-inner');
  if (!inner || inner.dataset.sheetReady === 'true') return;
  const sheet = inner.querySelector<HTMLElement>('.stories-comments');
  const handle = inner.querySelector<HTMLAnchorElement>('.chat-handle');
  const collapse = inner.querySelector<HTMLAnchorElement>('.sheet-collapse');
  const sheetHead = inner.querySelector<HTMLElement>('.sheet-head');
  const chatScroll = inner.querySelector<HTMLElement>('.chat-scroll');
  const input = inner.querySelector<HTMLInputElement>('.comment-input');
  if (!sheet || !sheetHead || !chatScroll) return;
  inner.dataset.sheetReady = 'true';

  const openChatHash = inner.dataset.openChatHash === 'true';
  let detent: SheetDetent =
    inner.dataset.detent === 'comments' || openChatHash ? 'comments' : 'photo';
  if (detent === 'comments') inner.dataset.detent = 'comments';

  // The closed sheet is hidden with visibility:hidden in CSS; keep it inert
  // as well so links and the scroll area are never in the tab order or AT
  // tree. (No server-rendered inert, so the no-JS :target fallback stays
  // focusable when JavaScript is unavailable.)
  sheet.inert = detent !== 'comments';

  let drag: {
    id: number;
    from: SheetDragOrigin;
    target: 'photo' | 'head' | 'list';
    mode: 'pending' | 'sheet';
    startX: number;
    startY: number;
    lastY: number;
    lastT: number;
    velocity: number;
  } | null = null;
  let touch: {
    startX: number;
    startY: number;
    lastY: number;
    lastT: number;
    velocity: number;
    mode: 'pending' | 'sheet';
  } | null = null;
  let suppressClick = false;
  let suppressClickTimer = 0;

  const clearSuppressClick = () => {
    suppressClick = false;
    if (suppressClickTimer) {
      window.clearTimeout(suppressClickTimer);
      suppressClickTimer = 0;
    }
  };

  const suppressNextClick = () => {
    suppressClick = true;
    if (suppressClickTimer) window.clearTimeout(suppressClickTimer);
    suppressClickTimer = window.setTimeout(() => {
      suppressClick = false;
      suppressClickTimer = 0;
    }, 50);
  };

  const sheetHeight = () => {
    const h = sheet.getBoundingClientRect().height;
    return h > 0 ? h : inner.getBoundingClientRect().height * 0.72;
  };

  const setProgress = (value: number) => {
    inner.style.setProperty('--sheet-progress', String(clampProgress(value)));
  };

  const syncHandleA11y = () => {
    if (!handle) return;
    const open = detent === 'comments';
    handle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      handle.setAttribute('aria-hidden', 'true');
      handle.setAttribute('tabindex', '-1');
    } else {
      handle.removeAttribute('aria-hidden');
      handle.removeAttribute('tabindex');
    }
  };

  const applyDetent = (
    next: SheetDetent,
    options: { focus?: 'collapse' | 'handle' | null } = {},
  ) => {
    detent = next;
    inner.dataset.detent = next;
    inner.removeAttribute('data-dragging');
    // If a drag set an inline progress, release it while the transition is
    // already active so the sheet animates from where the finger let go.
    if (inner.style.getPropertyValue('--sheet-progress')) {
      void sheet.offsetHeight;
      inner.style.removeProperty('--sheet-progress');
    }
    if (next === 'comments') {
      sheet.inert = false;
      void sheet.offsetHeight; // materialize visibility:visible before focus
      if (options.focus === 'collapse') collapse?.focus({ preventScroll: true });
      syncHandleA11y();
    } else {
      syncHandleA11y();
      if (options.focus === 'handle') handle?.focus({ preventScroll: true });
      sheet.inert = true;
    }
  };

  syncHandleA11y();
  if (detent === 'comments' && openChatHash) {
    window.requestAnimationFrame(() => {
      chatScroll.scrollTop = chatScroll.scrollHeight;
    });
  }

  const beginDrag = (
    e: PointerEvent,
    from: SheetDragOrigin,
    target: 'photo' | 'head' | 'list',
  ) => {
    drag = {
      id: e.pointerId,
      from,
      target,
      mode: 'pending',
      startX: e.clientX,
      startY: e.clientY,
      lastY: e.clientY,
      lastT: performance.now(),
      velocity: 0,
    };
  };

  const onPointerDown = (e: PointerEvent) => {
    if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    if (
      target.closest(
        '.comment-bar, .photo-close, .sheet-collapse, a, button, input, textarea, select, label',
      )
    ) {
      return;
    }
    if (detent === 'photo') {
      if (!target.closest('.story-card--expanded')) return;
      beginDrag(e, 'photo', 'photo');
    } else if (detent === 'comments') {
      if (target.closest('.sheet-head')) {
        beginDrag(e, 'comments', 'head');
      } else if (
        target.closest('.chat-scroll') &&
        e.pointerType === 'mouse' &&
        chatScroll.scrollTop <= 0
      ) {
        beginDrag(e, 'comments', 'list');
      }
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (drag.mode === 'pending') {
      const axis = axisLock(dx, dy);
      if (axis === 'pending') return;
      if (axis === 'horizontal') {
        // Horizontal axis: leave it to native scroll-snap at the photo
        // detent; never raise the sheet.
        drag = null;
        return;
      }
      if (drag.from === 'photo' && dy >= 0) {
        drag = null;
        return;
      }
      if (drag.from === 'comments' && dy <= 0) {
        drag = null;
        return;
      }
      if (drag.target === 'list' && chatScroll.scrollTop > 0) {
        drag = null;
        return;
      }
      drag.mode = 'sheet';
      inner.dataset.dragging = 'true';
      try {
        inner.setPointerCapture(e.pointerId);
      } catch {
        /* pointer capture is optional */
      }
      if (e.cancelable) e.preventDefault();
    }
    if (drag.mode !== 'sheet') return;
    if (e.cancelable) e.preventDefault();
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastT);
    const instant = (e.clientY - drag.lastY) / dt;
    drag.velocity = drag.velocity * 0.55 + instant * 0.45;
    drag.lastY = e.clientY;
    drag.lastT = now;
    const h = sheetHeight();
    setProgress(progressForDetent(drag.from, dy, h));
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (d.mode === 'sheet') {
      suppressNextClick();
      applyDetent(settleDetent(d.from, d.startY, e.clientY, d.velocity, sheetHeight()));
    }
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (d.mode === 'sheet') applyDetent(d.from);
  };

  // Pull-down from the top of the message list (touch): native vertical
  // scroll is touched only when the list is at scrollTop 0 and the finger
  // moves downward past the axis lock.
  const onTouchStart = (e: TouchEvent) => {
    if (detent !== 'comments' || !e.touches[0] || chatScroll.scrollTop > 0) return;
    const t = e.touches[0];
    touch = {
      startX: t.clientX,
      startY: t.clientY,
      lastY: t.clientY,
      lastT: performance.now(),
      velocity: 0,
      mode: 'pending',
    };
  };

  const onTouchMove = (e: TouchEvent) => {
    if (!touch || !e.touches[0]) return;
    const t = e.touches[0];
    const dx = t.clientX - touch.startX;
    const dy = t.clientY - touch.startY;
    if (touch.mode === 'pending') {
      const axis = axisLock(dx, dy);
      if (axis === 'pending') return;
      if (axis === 'horizontal' || dy <= 0 || chatScroll.scrollTop > 0) {
        touch = null;
        return;
      }
      touch.mode = 'sheet';
      inner.dataset.dragging = 'true';
    }
    if (touch.mode !== 'sheet') return;
    if (e.cancelable) e.preventDefault();
    const now = performance.now();
    const dt = Math.max(1, now - touch.lastT);
    const instant = (t.clientY - touch.lastY) / dt;
    touch.velocity = touch.velocity * 0.55 + instant * 0.45;
    touch.lastY = t.clientY;
    touch.lastT = now;
    setProgress(progressForDetent('comments', dy, sheetHeight()));
  };

  const onTouchEnd = () => {
    if (!touch) return;
    const t = touch;
    touch = null;
    if (t.mode !== 'sheet') return;
    applyDetent(settleDetent('comments', t.startY, t.lastY, t.velocity, sheetHeight()));
  };

  // Reset click suppression when a new pointer gesture starts: the new
  // gesture owns its own click, so only the trailing synthetic click of a
  // drag's own pointerup (no intervening pointerdown) stays suppressed.
  inner.addEventListener('pointerdown', clearSuppressClick, { capture: true, signal });
  inner.addEventListener('pointerdown', onPointerDown, { signal });
  window.addEventListener('pointermove', onPointerMove, { passive: false, signal });
  window.addEventListener('pointerup', onPointerUp, { signal });
  window.addEventListener('pointercancel', onPointerCancel, { signal });

  chatScroll.addEventListener('touchstart', onTouchStart, { passive: true, signal });
  chatScroll.addEventListener('touchmove', onTouchMove, { passive: false, signal });
  chatScroll.addEventListener('touchend', onTouchEnd, { signal });
  chatScroll.addEventListener('touchcancel', onTouchEnd, { signal });

  handle?.addEventListener(
    'click',
    (e) => {
      e.preventDefault();
      applyDetent('comments', { focus: 'collapse' });
    },
    { signal },
  );

  collapse?.addEventListener(
    'click',
    (e) => {
      e.preventDefault();
      applyDetent('photo', { focus: 'handle' });
    },
    { signal },
  );

  // Focusing the composer while the sheet is closed raises the chat so the
  // keyboard and the messages are visible together. Do not move focus.
  input?.addEventListener(
    'focus',
    () => {
      if (detent === 'photo') applyDetent('comments');
    },
    { signal },
  );

  // Escape collapses the sheet (never the story) while the carousel/body has
  // focus; slide-scoped so another slide/focus target is left alone.
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || detent !== 'comments' || e.defaultPrevented) return;
      const active = document.activeElement;
      if (active && active !== document.body && !carousel.contains(active)) return;
      e.preventDefault();
      applyDetent('photo', { focus: 'handle' });
    },
    { signal },
  );

  // Suppress the synthetic click that can follow a drag that ended on a
  // control, and keep taps on the photo peek from switching stories while
  // the sheet is open (CSS also blocks horizontal touch-action).
  inner.addEventListener(
    'click',
    (e) => {
      if (!suppressClick) return;
      clearSuppressClick();
      e.preventDefault();
      e.stopPropagation();
    },
    { capture: true, signal },
  );
}

function setupExpandedCarousel(
  carousel: HTMLElement,
  motionReduce: MediaQueryList,
  signal: AbortSignal,
): boolean {
  if (carousel.dataset.enhanced === 'true') return false;
  const maybeTrack = carousel.querySelector<HTMLElement>('.expanded-track');
  if (!maybeTrack) return false;
  const track: HTMLElement = maybeTrack;
  const slides = Array.from(track.querySelectorAll<HTMLElement>('.expanded-slide'));
  if (slides.length === 0) return false;
  const slideIds = slides.map((slide) => slide.id);
  const slideLabels = slides.map((slide) => slide.dataset.slideLabel || '');

  const prevArrow = carousel.querySelector<HTMLAnchorElement>('.expanded-arrow--prev');
  const nextArrow = carousel.querySelector<HTMLAnchorElement>('.expanded-arrow--next');
  const livePage = isLiveStoriesPath(window.location.pathname);
  let activeIndex = -1;
  let scrollFrame = 0;
  let programmaticTarget: number | null = null;
  let programmaticTimer = 0;
  const commentRequests = new Map<HTMLElement, AbortController>();

  function abortCommentLoads(except?: HTMLElement): void {
    for (const [slide, controller] of commentRequests) {
      if (slide === except) continue;
      controller.abort();
      commentRequests.delete(slide);
    }
  }

  async function loadSlideComments(slide: HTMLElement): Promise<void> {
    if (slide.dataset.commentsLoaded === 'true' || commentRequests.has(slide)) return;
    const uri = slide.dataset.storyUri ?? '';
    const cid = slide.dataset.storyCid ?? '';
    if (!uri || !cid) {
      slide.dataset.commentsLoaded = 'true';
      return;
    }
    const controller = new AbortController();
    commentRequests.set(slide, controller);
    signal.addEventListener('abort', () => controller.abort(), { once: true });
    const url = new URL('/api/stories/comments', window.location.origin);
    url.searchParams.set('uri', uri);
    url.searchParams.set('cid', cid);
    try {
      const requestComments = globalThis.fetch.bind(globalThis);
      const response = await requestComments(url, {
        method: 'GET',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('comments request failed');
      const payload: unknown = await response.json();
      if (
        !payload ||
        typeof payload !== 'object' ||
        !Array.isArray((payload as { comments?: unknown }).comments) ||
        !(payload as { comments: unknown[] }).comments.every(isStoryComment)
      ) {
        throw new Error('invalid comments response');
      }
      renderLoadedComments(slide, (payload as { comments: StoryCommentItem[] }).comments);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        renderCommentsError(slide);
      }
    } finally {
      if (commentRequests.get(slide) === controller) commentRequests.delete(slide);
    }
  }

  function isDesktop() {
    const frameEl = carousel.closest('[data-frame]');
    const kind = frameEl ? frameEl.getAttribute('data-frame') : null;
    if (kind === 'desktop' || kind === 'mobile') return resolveDesktopLayout(kind, false);
    return resolveDesktopLayout(kind, window.matchMedia('(min-width: 1024px)').matches);
  }

  function clearCommentMutationAlert(sheet: HTMLElement): void {
    sheet.querySelector<HTMLElement>('[data-comment-mutation-error]')?.remove();
  }

  function renderCommentMutationError(sheet: HTMLElement): void {
    clearCommentMutationAlert(sheet);
    const alert = document.createElement('p');
    alert.className = 'alert';
    alert.setAttribute('role', 'alert');
    alert.dataset.commentMutationError = 'true';
    alert.textContent = COMMENT_MUTATION_ERROR;
    const scroll = sheet.querySelector<HTMLElement>('.chat-scroll');
    if (scroll) sheet.insertBefore(alert, scroll);
    else sheet.appendChild(alert);
    const scopeAttributes = sheet
      .getAttributeNames()
      .filter((name) => name.startsWith('data-astro-cid-'));
    for (const name of scopeAttributes) alert.setAttribute(name, sheet.getAttribute(name) ?? '');
  }

  function syncMobileCommentsOpen(slide: HTMLElement): void {
    if (isDesktop()) return;
    const inner = slide.querySelector<HTMLElement>('.expanded-inner');
    const sheet = slide.querySelector<HTMLElement>('.stories-comments');
    const handle = slide.querySelector<HTMLAnchorElement>('.chat-handle');
    if (!inner) return;
    inner.dataset.detent = 'comments';
    inner.removeAttribute('data-dragging');
    if (sheet) sheet.inert = false;
    if (handle) {
      handle.setAttribute('aria-expanded', 'true');
      handle.setAttribute('aria-hidden', 'true');
      handle.setAttribute('tabindex', '-1');
    }
  }

  function scrollCommentsToBottom(slide: HTMLElement): void {
    const scroll = slide.querySelector<HTMLElement>('.chat-scroll');
    if (!scroll) return;
    window.requestAnimationFrame(() => {
      scroll.scrollTop = scroll.scrollHeight;
    });
  }

  async function onCommentSubmit(event: SubmitEvent): Promise<void> {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.matches('.comment-bar')) return;
    const slide = form.closest<HTMLElement>('.expanded-slide');
    if (!slide || !carousel.contains(slide)) return;

    if (slide.dataset.commentsLoaded !== 'true') {
      // Keep Astro's normal form path for a lazy slide. This guard is dynamic:
      // setting it during the capture phase lets ClientRouter's later bubble
      // listener choose a full-document POST instead of racing a late GET.
      form.setAttribute('data-astro-reload', '');
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    if (form.dataset.submitting === 'true') return;

    const input = form.querySelector<HTMLInputElement>('.comment-input');
    const send = form.querySelector<HTMLButtonElement>('.comment-send');
    const submissionInput = form.querySelector<HTMLInputElement>('input[name="submissionId"]');
    const sheet = slide.querySelector<HTMLElement>('.stories-comments');
    if (!input || !submissionInput || !sheet) return;
    const draft = input.value;
    const text = draft.trim();
    if (!text) {
      input.focus({ preventScroll: true });
      input.reportValidity();
      return;
    }

    const submissionId = submissionInput.value || newSubmissionId();
    submissionInput.value = submissionId;
    const wasSendDisabled = send?.disabled ?? false;
    form.dataset.submitting = 'true';
    form.setAttribute('aria-busy', 'true');
    if (send) send.disabled = true;
    clearCommentMutationAlert(sheet);
    syncMobileCommentsOpen(slide);

    const canonicalBefore = commentsFromSlide(slide);
    const now = new Date().toISOString();
    const optimistic: StoryCommentItem = {
      repo: `pending:${submissionId}`,
      rkey: submissionId,
      storyUri: slide.dataset.storyUri ?? '',
      text,
      createdAt: now,
      expiresAt:
        slide.querySelector<HTMLElement>('.expanded-inner')?.dataset.storyExpiresAt ?? now,
      author: { displayName: 'You' },
    };
    renderLoadedComments(slide, [...canonicalBefore, optimistic]);
    slide.querySelectorAll<HTMLElement>('[data-comment-rkey]').forEach((row) => {
      if (row.dataset.commentRkey !== submissionId) return;
      row.dataset.pendingSubmissionId = submissionId;
      row.setAttribute('aria-busy', 'true');
    });
    scrollCommentsToBottom(slide);

    const formData = new FormData(form);
    formData.set('text', text);
    formData.set('submissionId', submissionId);
    const controller = new AbortController();
    const abortMutation = () => controller.abort();
    signal.addEventListener('abort', abortMutation, { once: true });
    const timeout = window.setTimeout(() => controller.abort(), COMMENT_MUTATION_TIMEOUT_MS);

    try {
      const requestMutation = globalThis.fetch.bind(globalThis);
      const response = await requestMutation(form.action, {
        method: 'POST',
        body: formData,
        credentials: 'same-origin',
        headers: {
          accept: 'application/json',
          'x-chatmo-mutation': '1',
        },
        signal: controller.signal,
      });
      if (response.status !== 200 && response.status !== 201) {
        throw new Error('comment mutation failed');
      }
      const payload: unknown = await response.json();
      if (
        !payload ||
        typeof payload !== 'object' ||
        (payload as { kind?: unknown }).kind !== 'story-comment' ||
        typeof (payload as { replayed?: unknown }).replayed !== 'boolean' ||
        !isStoryComment((payload as { item?: unknown }).item) ||
        typeof (payload as { nextSubmissionId?: unknown }).nextSubmissionId !== 'string'
      ) {
        throw new Error('invalid comment mutation response');
      }
      const result = payload as {
        item: StoryCommentItem;
        nextSubmissionId: string;
      };
      const canonical: StoryCommentItem = {
        ...result.item,
        author:
          result.item.author ??
          canonicalBefore.find((comment) => comment.repo === result.item.repo)?.author,
      };
      const reconciled = canonicalBefore.filter(
        (comment) => !(comment.repo === canonical.repo && comment.rkey === canonical.rkey),
      );
      renderLoadedComments(slide, [...reconciled, canonical]);
      if (input.value === draft) input.value = '';
      submissionInput.value = result.nextSubmissionId;
      clearCommentMutationAlert(sheet);
      scrollCommentsToBottom(slide);
    } catch {
      renderLoadedComments(slide, canonicalBefore);
      submissionInput.value = submissionId;
      renderCommentMutationError(sheet);
      scrollCommentsToBottom(slide);
      input.focus({ preventScroll: true });
    } finally {
      window.clearTimeout(timeout);
      signal.removeEventListener('abort', abortMutation);
      delete form.dataset.submitting;
      form.removeAttribute('aria-busy');
      if (send) send.disabled = wasSendDisabled;
    }
  }

  function centerOffset(slide: HTMLElement): number {
    const trackRect = track.getBoundingClientRect();
    const slideRect = slide.getBoundingClientRect();
    return slideRect.left + slideRect.width / 2 - (trackRect.left + trackRect.width / 2);
  }

  function nearestIndex(): number {
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    slides.forEach((slide, index) => {
      const distance = Math.abs(centerOffset(slide));
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });
    return best;
  }

  function centerSlide(index: number, smooth: boolean): void {
    const slide = slides[index];
    if (!slide) return;
    const behavior = smooth && !motionReduce.matches ? 'smooth' : 'auto';
    const left = track.scrollLeft + centerOffset(slide);
    if (behavior === 'smooth') {
      track.scrollTo({ left, behavior: 'smooth' });
    } else {
      track.scrollLeft = left;
    }
  }

  function applyArrow(arrow: HTMLAnchorElement | null, state: ArrowState): void {
    if (!arrow) return;
    if (!state.hidden) {
      arrow.hidden = false;
      arrow.removeAttribute('aria-disabled');
      if (state.href !== null) arrow.setAttribute('href', state.href);
      arrow.setAttribute('aria-label', state.label);
    } else {
      arrow.hidden = true;
      arrow.setAttribute('aria-disabled', 'true');
      arrow.removeAttribute('href');
      arrow.setAttribute('aria-label', state.label);
    }
  }

  function updateArrows(index: number): void {
    const states = arrowStatesAt(index, slideIds, slideLabels);
    applyArrow(prevArrow, states.prev);
    applyArrow(nextArrow, states.next);
  }

  function updateHash(slide: HTMLElement | undefined): void {
    if (!livePage || !slide || !slide.id) return;
    const hash = `#${slide.id}`;
    if (window.location.hash === hash) return;
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}${hash}`,
    );
  }

  function setActive(index: number, options?: { force?: boolean; hash?: boolean }): void {
    const opts = options || {};
    const bounded = clampIndex(index, slides.length);
    if (!opts.force && bounded === activeIndex) {
      updateArrows(bounded);
      return;
    }
    activeIndex = bounded;
    const nextSlide = slides[bounded];
    abortCommentLoads(nextSlide);
    if (nextSlide) void loadSlideComments(nextSlide);
    slides.forEach((slide, i) => {
      const active = i === bounded;
      slide.classList.toggle('expanded-slide--active', active);
      slide.classList.toggle('expanded-slide--selected', active);
      slide.dataset.active = active ? 'true' : 'false';
      slide.dataset.selected = active ? 'true' : 'false';
    });
    updateArrows(bounded);
    if (opts.hash !== false) updateHash(slides[bounded]);
  }

  function clearProgrammatic() {
    programmaticTarget = null;
    if (programmaticTimer) {
      window.clearTimeout(programmaticTimer);
      programmaticTimer = 0;
    }
  }

  function syncFromScroll() {
    if (programmaticTarget !== null) return;
    const index = nearestIndex();
    if (index !== activeIndex) setActive(index);
  }

  function onScroll() {
    if (programmaticTarget !== null || scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = 0;
      syncFromScroll();
    });
  }

  function onScrollEnd() {
    if (programmaticTarget !== null) {
      clearProgrammatic();
    }
    syncFromScroll();
  }

  function moveToSlide(index: number, allowSmooth: boolean): void {
    const bounded = clampIndex(index, slides.length);
    const fullscreen = carousel.dataset.fullscreen === 'true';
    const smooth =
      allowSmooth &&
      !fullscreen &&
      !motionReduce.matches &&
      Math.abs(centerOffset(slides[bounded])) > 1;
    setActive(bounded);
    if (fullscreen) return;
    clearProgrammatic();
    if (!smooth) {
      centerSlide(bounded, false);
      return;
    }
    programmaticTarget = bounded;
    centerSlide(bounded, true);
    programmaticTimer = window.setTimeout(() => {
      programmaticTarget = null;
      programmaticTimer = 0;
      const nearest = nearestIndex();
      if (nearest !== activeIndex) setActive(nearest);
    }, 450);
  }

  function step(delta: number): void {
    const current = nearestIndex();
    const next = clampIndex(current + delta, slides.length);
    if (next === current) return;
    moveToSlide(next, true);
  }

  function setFullscreen(on: boolean): void {
    if (on) {
      const index = nearestIndex();
      if (index !== activeIndex) setActive(index);
      carousel.dataset.fullscreen = 'true';
    } else {
      carousel.dataset.fullscreen = 'false';
      const focused = document.activeElement;
      const onCollapse =
        focused instanceof Element && focused.closest('.expanded-collapse') !== null;
      if (onCollapse) track.focus({ preventScroll: true });
      window.requestAnimationFrame(() => centerSlide(activeIndex, false));
    }
  }

  function isInteractive(target: Element): boolean {
    return target.closest(INTERACTIVE_SELECTOR) !== null;
  }

  function onTrackClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!isDesktop()) return;

    if (carousel.dataset.fullscreen === 'true') {
      if (target.closest('.expanded-collapse')) return;
      if (isInteractive(target)) return;
      event.preventDefault();
      setFullscreen(false);
      return;
    }

    const slide = target.closest<HTMLElement>('.expanded-slide');
    if (!slide) return;
    const index = slides.indexOf(slide);
    if (index < 0) return;

    if (index !== activeIndex) {
      // Inactive neighbor: the whole card focuses itself instead of firing
      // nested controls/links.
      event.preventDefault();
      event.stopPropagation();
      moveToSlide(index, true);
      return;
    }

    if (isInteractive(target)) return;
    if (!target.closest('.story-card--expanded')) return;
    event.preventDefault();
    setFullscreen(true);
  }

  function onCarouselClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('.photo-close')) {
      abortCommentLoads();
    }
    if (target.closest('.expanded-collapse')) {
      event.preventDefault();
      setFullscreen(false);
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    const target = event.target;
    const el = target instanceof HTMLElement ? target : null;

    if (event.key === 'Escape') {
      if (carousel.dataset.fullscreen !== 'true') return;
      event.preventDefault();
      const focused = document.activeElement;
      const wasCollapse =
        focused instanceof Element && focused.closest('.expanded-collapse') !== null;
      setFullscreen(false);
      if (wasCollapse || !focused || focused === document.body) {
        track.focus({ preventScroll: true });
      }
      return;
    }

    const tag = el ? el.tagName : '';
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      (el && el.isContentEditable)
    ) {
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;

    const within = el ? el.closest(CAROUSEL_SELECTOR) : null;
    if (!within) {
      if (document.querySelectorAll(CAROUSEL_SELECTOR).length !== 1) return;
    } else if (within !== carousel) {
      return;
    }

    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    // D18: no horizontal story paging while a mobile chat sheet is open.
    if (
      !isDesktop() &&
      carousel.querySelector('.expanded-inner[data-detent="comments"]') !== null
    ) {
      return;
    }
    const current = nearestIndex();
    const next = current + (event.key === 'ArrowRight' ? 1 : -1);
    if (next < 0 || next >= slides.length) return;
    event.preventDefault();
    moveToSlide(next, true);
  }

  // Resolve the initial slide from the URL hash (slide id or chat/photo
  // anchor), then the server-rendered selected slide, then the data attribute.
  const hash = window.location.hash.replace(/^#/, '');
  let targetOwnerIndex: number | null = null;
  let targetOpensChat = false;
  if (hash) {
    try {
      const decoded = decodeURIComponent(hash);
      const target = document.getElementById(decoded);
      const owner =
        target instanceof Element ? target.closest<HTMLElement>('.expanded-slide') : null;
      if (owner) {
        const ownerIndex = slides.indexOf(owner);
        if (ownerIndex >= 0) {
          targetOwnerIndex = ownerIndex;
          if (target instanceof Element && target.matches('.stories-comments')) {
            targetOpensChat = true;
          }
        }
      }
    } catch {
      /* malformed hash: fall back to the selected slide */
    }
  }
  const initial = resolveInitialSlide({
    hash: window.location.hash,
    slideIds,
    selectedIndex: slides.findIndex((slide) => slide.dataset.selected === 'true'),
    targetOwnerIndex,
    targetOpensChat,
    selectedIndexData: carousel.dataset.selectedIndex,
  });

  const initialSlide = slides[initial.index];
  const initialInner = initialSlide?.querySelector<HTMLElement>('.expanded-inner');
  if (initialInner && initial.opensChat) {
    initialInner.dataset.detent = 'comments';
    initialInner.dataset.openChatHash = 'true';
  }

  carousel.dataset.enhanced = 'true';
  setActive(initial.index, { force: true });
  centerSlide(initial.index, false);
  window.requestAnimationFrame(() => centerSlide(initial.index, false));

  // D18 mobile expanded gesture/state layer: only when the carousel is in
  // the compact layout (mobile frame / viewport <=1023px carousel width).
  slides.forEach((slide) => {
    if (carousel.clientWidth <= 1023) setupMobileStory(carousel, slide, signal);
  });

  carousel.addEventListener('submit', onCommentSubmit, { capture: true, signal });
  track.addEventListener('scroll', onScroll, { passive: true, signal });
  track.addEventListener('scrollend', onScrollEnd, { signal });
  track.addEventListener('click', onTrackClick, { capture: true, signal });
  track.addEventListener(
    'wheel',
    () => {
      clearProgrammatic();
    },
    { passive: true, signal },
  );
  carousel.addEventListener('click', onCarouselClick, { signal });
  [prevArrow, nextArrow].forEach((arrow, arrowIndex) => {
    if (!arrow) return;
    arrow.addEventListener(
      'click',
      (event) => {
        if (carousel.dataset.fullscreen === 'true') return;
        event.preventDefault();
        step(arrowIndex === 0 ? -1 : 1);
      },
      { signal },
    );
  });
  document.addEventListener('keydown', onKeyDown, { signal });
  window.addEventListener(
    'resize',
    () => {
      if (carousel.dataset.fullscreen !== 'true') centerSlide(activeIndex, false);
    },
    { signal },
  );
  return true;
}

export function initStoryExpandedCarousels(root: ParentNode = document): void {
  bindCarouselLifecycle();
  const runtime = carouselRuntime();
  const motionReduce = window.matchMedia(MOTION_REDUCE_QUERY);
  root.querySelectorAll<HTMLElement>(CAROUSEL_SELECTOR).forEach((carousel) => {
    if (carousel.dataset.enhanced === 'true') return;
    const controller = new AbortController();
    if (setupExpandedCarousel(carousel, motionReduce, controller.signal)) {
      runtime.roots.set(carousel, controller);
    } else {
      controller.abort();
    }
  });
}
