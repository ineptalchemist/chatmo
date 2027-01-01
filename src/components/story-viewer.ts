// D45 Unified StoryViewerDialog client runtime:
// - FLIP open animation from saved source rail-card rect (sessionStorage)
// - Carousel horizontal swipe (neighbor previews + weighted detent settle), touchpad horizontal wheel, Shift+wheel, arrows, dots, keyboard
// - Vertical lift-to-reveal 42% underlay chat (swipe up / scroll down / footer)
// - Comment icon toggle between chronological comments and left/right speakers
// - Two-step Escape (close chat first, then close viewer -> /stories) & backdrop click
// - Async comment fetch for unloaded slides + D44 idempotent JSON comment POST
// Bundled via StoryViewerDialog.astro; ClientRouter-safe with AbortController teardown.
import { newSubmissionId } from '../../shared/story-submission';
import { registerPageRuntime } from '../layouts/page-runtime';
import { submitMutation } from './mutation-client';
import { FLIP_STORAGE_KEY } from './story-rail';

export interface ViewerCommentData {
  id: string;
  authorName: string;
  initial: string;
  avatarSrc?: string;
  tone?: string;
  timeLabel: string;
  text: string;
  /** True when the signed-in viewer wrote this comment (right-side speaker). */
  own: boolean;
}

export interface ViewerSlideData {
  key: string;
  uri: string;
  cid: string;
  imageSrc: string;
  imageAlt: string;
  timeLabel: string;
  urgent: boolean;
  authorName: string;
  authorHandle: string;
  authorHref?: string;
  initial: string;
  avatarSrc?: string;
  tone: string;
  caption: string;
  own: boolean;
  commentsLoaded: boolean;
  comments: ViewerCommentData[];
  commentAction: string;
  chatAnchorId: string;
}

interface ViewerRuntime {
  roots: Map<HTMLElement, AbortController>;
}

const COMMENT_TIMEOUT_MS = 12_000;
const COMMENT_ERROR = "Couldn't add your comment. Try again.";
const AXIS_THRESHOLD = 10;
const SLIDE_SNAP_RATIO = 0.18;
const SWIPE_PROJECTION_MS = 160;
const VELOCITY_WINDOW_MS = 100;
const WHEEL_LOCK_MS = 420;
const KEYBOARD_MIN_INSET = 80;

function viewerRuntime(): ViewerRuntime {
  const win = window as typeof window & { __chatmoViewerRuntime?: ViewerRuntime };
  return (win.__chatmoViewerRuntime ??= { roots: new Map() });
}

function prefersReducedMotion(): boolean {
  if (document.documentElement.dataset.reducedMotion === 'true') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function commentCountLabel(count: number): string {
  return count === 1 ? '1 comment' : `${count} comments`;
}

function formatCommentTime(createdAt: string): string {
  const createdMs = Date.parse(createdAt);
  if (!Number.isFinite(createdMs)) return 'now';
  const diffMin = Math.max(0, Math.floor((Date.now() - createdMs) / 60_000));
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffH = Math.floor(diffMin / 60);
  return `${diffH}h`;
}

function consumeFlipRect(storyKey: string): { left: number; top: number; width: number; height: number } | null {
  try {
    const raw = sessionStorage.getItem(FLIP_STORAGE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(FLIP_STORAGE_KEY);
    const parsed = JSON.parse(raw) as {
      key?: string;
      left?: number;
      top?: number;
      width?: number;
      height?: number;
      ts?: number;
    };
    if (
      parsed.key !== storyKey ||
      typeof parsed.left !== 'number' ||
      typeof parsed.top !== 'number' ||
      typeof parsed.width !== 'number' ||
      typeof parsed.height !== 'number' ||
      parsed.width <= 0 ||
      parsed.height <= 0
    ) {
      return null;
    }
    if (typeof parsed.ts === 'number' && Date.now() - parsed.ts > 4000) return null;
    return {
      left: parsed.left,
      top: parsed.top,
      width: parsed.width,
      height: parsed.height,
    };
  } catch {
    return null;
  }
}

const COMMENT_TONES = ['rose', 'iris', 'foam', 'gold'] as const;

function commentToneFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return COMMENT_TONES[Math.abs(hash) % COMMENT_TONES.length];
}

function renderCommentList(listEl: HTMLElement, comments: ViewerCommentData[]): void {
  listEl.innerHTML = '';
  if (comments.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'story-viewer__chat-empty';
    empty.textContent = 'no replies yet — say hi.';
    listEl.appendChild(empty);
    return;
  }
  for (const item of comments) {
    const li = document.createElement('li');
    li.className = 'story-viewer__chat-item';
    li.dataset.own = item.own ? 'true' : 'false';

    const avatar = document.createElement('span');
    const tone = item.tone || commentToneFor(item.authorName);
    avatar.className = `story-viewer__chat-avatar${item.avatarSrc ? '' : ' avatar-placeholder'}`;
    avatar.dataset.tone = tone;
    avatar.setAttribute('aria-hidden', 'true');
    if (item.avatarSrc) {
      const img = document.createElement('img');
      img.src = item.avatarSrc;
      img.alt = '';
      img.width = 28;
      img.height = 28;
      img.className = 'story-viewer__chat-avatar-img';
      avatar.appendChild(img);
    } else {
      avatar.dataset.avatarTint = tone;
      avatar.textContent = item.initial;
    }

    const copy = document.createElement('div');
    copy.className = 'story-viewer__chat-item-copy';

    const head = document.createElement('div');
    head.className = 'story-viewer__chat-item-head';

    const strong = document.createElement('strong');
    strong.textContent = item.authorName;

    const time = document.createElement('time');
    time.textContent = item.timeLabel;

    head.appendChild(strong);
    head.appendChild(time);

    const p = document.createElement('p');
    p.textContent = item.text;

    copy.appendChild(head);
    copy.appendChild(p);
    li.appendChild(avatar);
    li.appendChild(copy);
    listEl.appendChild(li);
  }
}

function populateCard(root: HTMLElement, slide: ViewerSlideData): void {
  const img = root.querySelector<HTMLImageElement>('.story-viewer__img');
  if (img) {
    img.src = slide.imageSrc;
    img.alt = slide.imageAlt;
  }
  const title = root.querySelector<HTMLElement>('.story-viewer__copy h2');
  if (title) title.textContent = slide.authorName;
  const handle = root.querySelector<HTMLElement>('.story-viewer__copy p');
  if (handle) {
    handle.textContent = slide.authorHandle;
    handle.hidden = !slide.authorHandle;
  }
  const caption = root.querySelector<HTMLElement>('.story-viewer__caption');
  if (caption) {
    caption.textContent = slide.caption;
    caption.hidden = !slide.caption;
  }
  const avatar = root.querySelector<HTMLElement>('.story-viewer__avatar');
  if (avatar) {
    avatar.innerHTML = '';
    avatar.classList.toggle('avatar-placeholder', !slide.avatarSrc);
    if (slide.avatarSrc) {
      avatar.removeAttribute('data-avatar-tint');
      const avatarImg = document.createElement('img');
      avatarImg.src = slide.avatarSrc;
      avatarImg.alt = '';
      avatarImg.width = 42;
      avatarImg.height = 42;
      avatarImg.className = 'story-viewer__avatar-img';
      avatar.appendChild(avatarImg);
    } else {
      avatar.dataset.avatarTint = slide.tone || 'rose';
      avatar.textContent = slide.initial;
    }
  }
  const author = root.querySelector<HTMLElement>('.story-viewer__author');
  if (author) {
    if (slide.authorHref) author.dataset.authorHref = slide.authorHref;
    else delete author.dataset.authorHref;
  }
}

function preparePeerCard(source: HTMLElement, dir: 'prev' | 'next'): HTMLElement {
  const peer = source.cloneNode(true) as HTMLElement;
  peer.removeAttribute('id');
  peer.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  peer.classList.remove('story-viewer__card');
  peer.classList.add('story-viewer__peer');
  peer.dataset.peerDir = dir;
  peer.setAttribute('aria-hidden', 'true');
  peer.setAttribute('inert', '');
  peer.querySelectorAll('.story-viewer__close').forEach((el) => {
    el.classList.remove('story-viewer__close');
    el.classList.add('story-viewer__peer-close');
    el.removeAttribute('data-viewer-close');
    el.removeAttribute('href');
  });
  peer.hidden = true;
  return peer;
}

function rubberBand(offset: number, dimension: number): number {
  if (offset === 0 || dimension <= 0) return 0;
  const sign = Math.sign(offset);
  const abs = Math.abs(offset);
  return sign * (1 - 1 / ((abs * 0.55) / dimension + 1)) * dimension;
}

function setupViewer(dialog: HTMLDialogElement): void {
  const runtime = viewerRuntime();
  if (runtime.roots.has(dialog)) return;

  const dataScript = dialog.querySelector<HTMLScriptElement>('script[data-viewer-slides]');
  if (!dataScript?.textContent) return;

  let slides: ViewerSlideData[];
  try {
    slides = JSON.parse(dataScript.textContent) as ViewerSlideData[];
  } catch {
    return;
  }
  if (!Array.isArray(slides) || slides.length === 0) return;

  const controller = new AbortController();
  const { signal } = controller;
  runtime.roots.set(dialog, controller);

  const deck = dialog.querySelector<HTMLElement>('.story-viewer__deck');
  const slidesEl = dialog.querySelector<HTMLElement>('.story-viewer__slides');
  const card = dialog.querySelector<HTMLElement>('.story-viewer__card');
  const chat = dialog.querySelector<HTMLElement>('.story-viewer__chat');
  const chatList = dialog.querySelector<HTMLElement>('.story-viewer__chat-list');
  const chatHeading = dialog.querySelector<HTMLElement>('#expanded-chat-heading');
  const chatModeBtn = dialog.querySelector<HTMLButtonElement>('.story-viewer__chat-mode');
  const chatForm = dialog.querySelector<HTMLFormElement>('.story-viewer__chat-composer');
  const chatInput = chatForm?.querySelector<HTMLInputElement>('input[name="text"]') ?? null;
  const chatUriInput = chatForm?.querySelector<HTMLInputElement>('input[name="storyUri"]') ?? null;
  const chatCidInput = chatForm?.querySelector<HTMLInputElement>('input[name="storyCid"]') ?? null;
  const chatSubInput = chatForm?.querySelector<HTMLInputElement>('input[name="submissionId"]') ?? null;
  const chatError = dialog.querySelector<HTMLElement>('.story-viewer__chat-error');
  const replyInput = dialog.querySelector<HTMLInputElement>('#expanded-story-reply');

  const chatCloseBtn = dialog.querySelector<HTMLButtonElement>('.story-viewer__chat-close');
  const footerCommentsBtn = dialog.querySelector<HTMLButtonElement>('#expanded-story-comments');
  const closeLink = dialog.querySelector<HTMLAnchorElement>('.story-viewer__close');
  const prevBtn = dialog.querySelector<HTMLButtonElement>('.story-viewer__arrow--previous');
  const nextBtn = dialog.querySelector<HTMLButtonElement>('.story-viewer__arrow--next');
  const dots = Array.from(dialog.querySelectorAll<HTMLButtonElement>('.story-viewer__dot'));

  if (!deck || !card || !chat || !chatList) return;

  const closeHref = dialog.dataset.closeHref || '/stories';
  const viewerDid = dialog.dataset.viewerDid || '';
  let activeIndex = Math.max(
    0,
    Math.min(slides.length - 1, Number(dialog.dataset.selectedIndex ?? 0) || 0),
  );
  let chatOpen = deck.dataset.chatOpen === 'true';
  let chatMode: 'comments' | 'room' = chat.dataset.chatMode === 'room' ? 'room' : 'comments';
  let wheelLockedUntil = 0;
  let submitting = false;

  // Neighboring story previews keep the next/previous card loaded beside the
  // active one, so swiping behaves like a continuous carousel rather than
  // swapping the same card in place.
  const peerPrev = slidesEl ? preparePeerCard(card, 'prev') : null;
  const peerNext = slidesEl ? preparePeerCard(card, 'next') : null;
  if (slidesEl && peerPrev && peerNext) slidesEl.append(peerPrev, peerNext);

  let slideOffsetX = 0;
  let slidesAnimation: Animation | null = null;
  let slideAnimating = false;
  let slideSwapping = false;

  // Upgrade open dialog to top-layer modal when supported so ::backdrop &
  // native Escape/focus-trap work cleanly.
  if (!dialog.matches(':modal') && typeof dialog.showModal === 'function') {
    try {
      dialog.removeAttribute('open');
      dialog.showModal();
    } catch {
      dialog.setAttribute('open', '');
    }
  }
  document.body.classList.add('story-viewer-open');

  // Check if URL hash targets this slide's chat anchor (#story-chat-...).
  if (window.location.hash && slides[activeIndex]?.chatAnchorId) {
    if (window.location.hash === `#${slides[activeIndex].chatAnchorId}`) {
      chatOpen = true;
    }
  }

  function scrollChatToModeEdge(): void {
    if (!chatList) return;
    chatList.scrollTop = chatMode === 'room' ? chatList.scrollHeight : 0;
  }

  function setChatMode(mode: 'comments' | 'room'): void {
    if (!chat || !chatList) return;
    chatMode = mode;
    chat.dataset.chatMode = mode;
    const inRoom = mode === 'room';
    if (chatModeBtn) {
      chatModeBtn.hidden = false;
      chatModeBtn.setAttribute('aria-pressed', inRoom ? 'true' : 'false');
      chatModeBtn.title = inRoom ? 'Switch to comments' : 'Switch to chat room';
    }
    chatList.setAttribute('aria-label', inRoom ? 'Story chat' : 'Story comments');
    scrollChatToModeEdge();
  }

  function setChatOpen(open: boolean, immediate = false): void {
    chatOpen = open;
    if (!deck || !chat) return;
    if (immediate) deck.classList.add('is-chat-immediate');
    deck.dataset.chatOpen = open ? 'true' : 'false';
    chat.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (open) chat.removeAttribute('inert');
    else chat.setAttribute('inert', '');
    footerCommentsBtn?.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (immediate) {
      void deck.offsetHeight;
      deck.classList.remove('is-chat-immediate');
    }
    if (open) {
      scrollChatToModeEdge();
      const slide = slides[activeIndex];
      if (slide && !slide.commentsLoaded) {
        void loadSlideComments(activeIndex);
      }
    }
  }

  async function loadSlideComments(index: number): Promise<void> {
    const slide = slides[index];
    if (!slide || slide.commentsLoaded) return;
    slide.commentsLoaded = true;
    try {
      const url = `/api/stories/comments?uri=${encodeURIComponent(slide.uri)}&cid=${encodeURIComponent(slide.cid)}`;
      const res = await fetch(url, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        signal,
      });
      if (!res.ok) {
        slide.commentsLoaded = false;
        return;
      }
      const data = (await res.json()) as {
        comments?: Array<{
          rkey?: string;
          repo?: string;
          text?: string;
          createdAt?: string;
          author?: { displayName?: string; handle?: string; avatar?: string };
        }>;
      };
      const items = (data.comments ?? []).map((c, idx) => {
        const name =
          c.author?.displayName?.trim() ||
          (c.author?.handle ? `@${c.author.handle}` : c.repo?.slice(0, 12) || 'member');
        return {
          id: c.rkey || `c-${idx}`,
          authorName: name,
          initial: (name.replace(/^@/, '').trim()[0] || '?').toUpperCase(),
          avatarSrc: c.author?.avatar && c.repo ? `/avatar/${encodeURIComponent(c.repo)}` : undefined,
          tone: commentToneFor(c.repo || name),
          timeLabel: c.createdAt ? formatCommentTime(c.createdAt) : 'now',
          text: c.text ?? '',
          own: Boolean(viewerDid && c.repo === viewerDid),
        };
      });
      slide.comments = items;
      if (activeIndex === index) {
        updateCommentChrome(slide);
      }
    } catch {
      slide.commentsLoaded = false;
    }
  }

  function updateCommentChrome(slide: ViewerSlideData): void {
    const label = commentCountLabel(slide.comments.length);
    if (chatHeading) chatHeading.textContent = label;
    if (footerCommentsBtn) footerCommentsBtn.textContent = label;
    if (chatList) {
      renderCommentList(chatList, slide.comments);
      if (chatMode === 'room') scrollChatToModeEdge();
    }
  }

  function syncPeers(): void {
    if (peerPrev) {
      const prevSlide = slides[activeIndex - 1];
      peerPrev.hidden = !prevSlide;
      if (prevSlide) populateCard(peerPrev, prevSlide);
    }
    if (peerNext) {
      const nextSlide = slides[activeIndex + 1];
      peerNext.hidden = !nextSlide;
      if (nextSlide) populateCard(peerNext, nextSlide);
    }
  }

  function setSlideOffset(x: number): void {
    slideOffsetX = x;
    if (slidesEl) slidesEl.style.transform = `translate3d(${x}px, 0, 0)`;
  }

  function slideStepDistance(): number {
    if (!slidesEl) return card?.getBoundingClientRect().width ?? 0;
    const gap = Number.parseFloat(
      getComputedStyle(slidesEl).getPropertyValue('--viewer-slide-gap'),
    );
    return slidesEl.getBoundingClientRect().width + (Number.isFinite(gap) ? gap : 0);
  }

  function cancelSlideAnimation(): void {
    const animation = slidesAnimation;
    slidesAnimation = null;
    if (animation) {
      animation.onfinish = null;
      animation.oncancel = null;
      animation.cancel();
    }
    slideAnimating = false;
  }

  // Carousel detent settle. Slow releases ease in and out into the notch so
  // they never launch; a fast flick uses a velocity-matched ease-out so it
  // keeps its momentum and glides to rest without overshoot.
  function animateSlidesTo(
    target: number,
    velocityMs: number,
    onSettled?: () => void,
  ): void {
    cancelSlideAnimation();
    const start = slideOffsetX;
    const distance = target - start;
    if (
      !slidesEl ||
      prefersReducedMotion() ||
      (Math.abs(distance) < 0.5 && Math.abs(velocityMs) < 0.05)
    ) {
      setSlideOffset(target);
      onSettled?.();
      return;
    }

    const speed = Math.abs(velocityMs);
    const towardTarget =
      Math.sign(velocityMs) === Math.sign(distance) && speed >= 0.25;
    const duration = towardTarget
      ? Math.min(380, Math.max(170, Math.abs(distance) / Math.max(speed, 0.9)))
      : Math.min(380, Math.max(210, 200 + Math.abs(distance) * 0.42));
    const easing = towardTarget
      ? 'cubic-bezier(0.2, 0.2, 0.2, 1)'
      : 'cubic-bezier(0.42, 0, 0.58, 1)';

    slideAnimating = true;
    setSlideOffset(target);
    const animation = slidesEl.animate(
      [
        { transform: `translate3d(${start}px, 0, 0)` },
        { transform: `translate3d(${target}px, 0, 0)` },
      ],
      { duration, easing, fill: 'both' },
    );
    slidesAnimation = animation;
    const finish = () => {
      if (slidesAnimation !== animation) return;
      slidesAnimation = null;
      slideAnimating = false;
      animation.onfinish = null;
      animation.oncancel = null;
      animation.cancel();
      setSlideOffset(target);
      onSettled?.();
    };
    animation.onfinish = finish;
    animation.oncancel = () => {
      if (slidesAnimation === animation) {
        slidesAnimation = null;
        slideAnimating = false;
      }
    };
  }

  function completeSlideStep(delta: number): void {
    const next = Math.max(0, Math.min(slides.length - 1, activeIndex + delta));
    if (next === activeIndex) {
      setSlideOffset(0);
      return;
    }
    const nextSlide = slides[next];
    if (!card || !nextSlide) {
      renderSlide(next);
      setSlideOffset(0);
      return;
    }
    // The active card is offscreen at the settled carousel offset while the
    // incoming peer is centered. Populate and decode the active card there,
    // then snap the track home in the same task so the old image can never
    // paint at offset 0 for a frame between swipes.
    slideSwapping = true;
    populateCard(card, nextSlide);
    const finishSwap = () => {
      renderSlide(next, { cardPrepared: true });
      setSlideOffset(0);
      slideSwapping = false;
    };
    const img = card.querySelector<HTMLImageElement>('.story-viewer__img');
    if (img && typeof img.decode === 'function') {
      img.decode().then(finishSwap, finishSwap);
    } else {
      finishSwap();
    }
  }

  function renderSlide(index: number, options: { cardPrepared?: boolean } = {}): void {
    const clamped = Math.max(0, Math.min(slides.length - 1, index));
    activeIndex = clamped;
    dialog.dataset.selectedIndex = String(clamped);
    const slide = slides[clamped];
    if (!slide) return;

    if (!options.cardPrepared) populateCard(card!, slide);
    syncPeers();

    if (chatForm) {
      chatForm.action = slide.commentAction;
      if (chatUriInput) chatUriInput.value = slide.uri;
      if (chatCidInput) chatCidInput.value = slide.cid;
      if (chatSubInput) chatSubInput.value = newSubmissionId();
    }
    if (chatError) {
      chatError.textContent = '';
      chatError.hidden = true;
    }

    updateCommentChrome(slide);

    if (prevBtn) prevBtn.disabled = clamped <= 0;
    if (nextBtn) nextBtn.disabled = clamped >= slides.length - 1;
    dots.forEach((dot, idx) => {
      if (idx === clamped) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });

    // Keep URL synchronized without pushing extra history entries.
    try {
      const nextUrl = `/stories?story=${encodeURIComponent(slide.key)}`;
      if (window.location.pathname === '/stories') {
        window.history.replaceState(window.history.state, '', nextUrl);
      }
    } catch {
      // Ignore history errors in restricted contexts.
    }

    if (!slide.commentsLoaded) {
      void loadSlideComments(clamped);
    }
  }

  function stepSlide(delta: number): void {
    if (slideAnimating || slideSwapping) return;
    const next = activeIndex + delta;
    if (next < 0 || next >= slides.length) return;
    if (chatOpen) setChatOpen(false);
    if (!slidesEl) {
      renderSlide(next);
      return;
    }
    const distance = slideStepDistance();
    const target = delta > 0 ? -distance : distance;
    animateSlidesTo(target, 0, () => completeSlideStep(delta));
  }

  function jumpToSlide(index: number): void {
    if (slideAnimating || slideSwapping || index === activeIndex) return;
    const delta = index - activeIndex;
    if (Math.abs(delta) === 1) {
      stepSlide(delta);
      return;
    }
    if (chatOpen) setChatOpen(false);
    renderSlide(index);
    if (!prefersReducedMotion()) {
      card?.animate([{ opacity: 0.78 }, { opacity: 1 }], {
        duration: 200,
        easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
      });
    }
  }

  function closeViewer(): void {
    document.body.classList.remove('story-viewer-open');
    if (dialog.open) {
      dialog.classList.add('is-closing');
      try {
        dialog.close();
      } catch {
        // Already closed.
      }
    }
    window.location.assign(closeHref);
  }

  // FLIP open animation from saved source rail card rect (when navigating from /stories).
  const sourceRect = consumeFlipRect(slides[activeIndex].key);
  if (sourceRect && !prefersReducedMotion()) {
    requestAnimationFrame(() => {
      const target = deck.getBoundingClientRect();
      if (target.width <= 0 || target.height <= 0) return;
      const dx = sourceRect.left + sourceRect.width / 2 - (target.left + target.width / 2);
      const dy = sourceRect.top + sourceRect.height / 2 - (target.top + target.height / 2);
      const sx = sourceRect.width / target.width;
      const sy = sourceRect.height / target.height;
      deck.animate(
        [
          { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`, opacity: 0.92 },
          { transform: 'translate3d(0, 0, 0) scale(1, 1)', opacity: 1 },
        ],
        { duration: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    });
  }

  // Visual viewport / keyboard handling: pin the viewer to the pre-keyboard
  // page height and lift only the reply bar above the keyboard. The page
  // behind stays static instead of resizing when the software keyboard opens.
  let keyboardBaseline = 0;
  let keyboardBaselineWidth = 0;
  let keyboardActive = false;
  let viewportFrame = 0;
  const viewport = window.visualViewport;

  function syncViewport(): void {
    viewportFrame = 0;
    if (viewport && Math.abs(viewport.scale - 1) > 0.01) return;
    const visibleBottom = viewport
      ? viewport.height + viewport.offsetTop
      : window.innerHeight;
    const visibleWidth = viewport ? viewport.width : window.innerWidth;
    const focusedReply = document.activeElement === replyInput;
    if (!keyboardBaseline || Math.abs(visibleWidth - keyboardBaselineWidth) > 20) {
      keyboardBaseline = visibleBottom;
      keyboardBaselineWidth = visibleWidth;
      keyboardActive = false;
    } else {
      const shrink = keyboardBaseline - visibleBottom;
      if (focusedReply && shrink >= KEYBOARD_MIN_INSET) {
        keyboardActive = true;
      } else if (keyboardActive) {
        if (shrink <= 1) {
          keyboardActive = false;
          keyboardBaseline = visibleBottom;
          keyboardBaselineWidth = visibleWidth;
        }
      } else if (!focusedReply && Math.abs(shrink) > 1) {
        keyboardBaseline = visibleBottom;
      } else if (focusedReply && shrink < -1) {
        keyboardBaseline = visibleBottom;
      }
    }
    const inset = Math.max(0, keyboardBaseline - visibleBottom);
    const lifted = keyboardActive ? inset : 0;
    dialog.style.setProperty('--viewer-height', `${Math.round(keyboardBaseline)}px`);
    dialog.style.setProperty(
      '--viewer-composer-shift',
      lifted > 0 ? `${-Math.round(lifted)}px` : '0px',
    );
    if (lifted > 0) dialog.dataset.keyboardOpen = 'true';
    else delete dialog.dataset.keyboardOpen;
    // On Android the layout viewport itself shrinks with the keyboard, which
    // would trip the short-viewport media query and resize the card. Ignore
    // that query while the keyboard is up if the page was not short before.
    if (keyboardActive && keyboardBaseline > 559) {
      dialog.dataset.keyboardPinned = 'true';
    } else {
      delete dialog.dataset.keyboardPinned;
    }
  }

  function queueViewportSync(): void {
    if (!viewportFrame) viewportFrame = requestAnimationFrame(syncViewport);
  }

  viewport?.addEventListener('resize', queueViewportSync, { passive: true, signal });
  viewport?.addEventListener('scroll', queueViewportSync, { passive: true, signal });
  window.addEventListener('resize', queueViewportSync, { passive: true, signal });
  dialog.addEventListener('focusin', queueViewportSync, { signal });
  dialog.addEventListener('focusout', queueViewportSync, { signal });
  syncViewport();

  // Initial state sync.
  renderSlide(activeIndex);
  setChatMode(chatMode);
  setChatOpen(chatOpen, true);

  // Controls
  prevBtn?.addEventListener('click', () => stepSlide(-1), { signal });
  nextBtn?.addEventListener('click', () => stepSlide(1), { signal });
  dots.forEach((dot, idx) => {
    dot.addEventListener('click', () => jumpToSlide(idx), { signal });
  });

  chatCloseBtn?.addEventListener('click', () => setChatOpen(false), { signal });
  chatModeBtn?.addEventListener(
    'click',
    () => setChatMode(chatMode === 'comments' ? 'room' : 'comments'),
    { signal },
  );
  footerCommentsBtn?.addEventListener('click', () => setChatOpen(!chatOpen), { signal });

  closeLink?.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      closeViewer();
    },
    { signal },
  );

  // Backdrop click closes the viewer.
  dialog.addEventListener(
    'click',
    (event) => {
      if (event.target === dialog || event.target === dialog.querySelector('.story-viewer__frame') || event.target === dialog.querySelector('.story-viewer__stage')) {
        closeViewer();
      }
    },
    { signal },
  );

  // Native <dialog> cancel (Escape): close chat first, then close viewer on second Escape.
  dialog.addEventListener(
    'cancel',
    (event) => {
      event.preventDefault();
      if (chatOpen) {
        setChatOpen(false);
        return;
      }
      closeViewer();
    },
    { signal },
  );

  // Keyboard navigation (ArrowLeft / ArrowRight / ArrowUp / ArrowDown).
  dialog.addEventListener(
    'keydown',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stepSlide(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        stepSlide(1);
      } else if (event.key === 'ArrowUp' && !chatOpen) {
        event.preventDefault();
        setChatOpen(true);
      } else if (event.key === 'ArrowDown' && chatOpen) {
        event.preventDefault();
        setChatOpen(false);
      }
    },
    { signal },
  );

  // Wheel & Shift+wheel over card: horizontal browses stories, vertical toggles 42% chat.
  card.addEventListener(
    'wheel',
    (event) => {
      const now = Date.now();
      const horizontalDelta = event.shiftKey ? event.deltaY : event.deltaX;
      const isHorizontal = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if (isHorizontal && Math.abs(horizontalDelta) >= 18) {
        event.preventDefault();
        if (now < wheelLockedUntil) return;
        wheelLockedUntil = now + WHEEL_LOCK_MS;
        stepSlide(horizontalDelta > 0 ? 1 : -1);
      } else if (!isHorizontal && Math.abs(event.deltaY) >= 18) {
        event.preventDefault();
        if (now < wheelLockedUntil) return;
        wheelLockedUntil = now + 260;
        if (event.deltaY > 0 && !chatOpen) setChatOpen(true);
        else if (event.deltaY < 0 && chatOpen) setChatOpen(false);
      }
    },
    { passive: false, signal },
  );

  // Pointer swipe gestures: horizontal = carousel prev/next, vertical = 42% chat reveal/hide.
  let pointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let axis: 'pending' | 'horizontal' | 'vertical' = 'pending';
  let pointerSamples: Array<{ x: number; t: number }> = [];

  function resetPointerState(): void {
    pointerId = null;
    axis = 'pending';
    pointerSamples = [];
    deck?.classList.remove('is-gesturing', 'is-vertical-drag');
  }

  function releaseVelocity(endX: number, endTime: number): number {
    const recent = pointerSamples.filter((sample) => endTime - sample.t <= VELOCITY_WINDOW_MS);
    if (recent.length === 0) return 0;
    const first = recent[0];
    const dt = endTime - first.t;
    if (dt <= 0) return 0;
    return (endX - first.x) / dt;
  }

  card.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 || slideAnimating || slideSwapping) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('a, button, input')) return;
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      axis = 'pending';
      pointerSamples = [{ x: event.clientX, t: performance.now() }];
      card.setPointerCapture?.(pointerId);
      deck.classList.add('is-gesturing');
    },
    { signal },
  );

  card.addEventListener(
    'pointermove',
    (event) => {
      if (pointerId !== event.pointerId) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      const now = performance.now();
      pointerSamples.push({ x: event.clientX, t: now });
      if (pointerSamples.length > 8) pointerSamples.shift();
      if (axis === 'pending') {
        if (Math.abs(dx) < AXIS_THRESHOLD && Math.abs(dy) < AXIS_THRESHOLD) return;
        axis = Math.abs(dx) >= Math.abs(dy) ? 'horizontal' : 'vertical';
        if (axis === 'vertical') deck.classList.add('is-vertical-drag');
      }
      if (axis === 'horizontal' && !chatOpen && slidesEl) {
        const distance = slideStepDistance();
        const atEdge =
          (dx > 0 && activeIndex === 0) || (dx < 0 && activeIndex === slides.length - 1);
        setSlideOffset(atEdge ? rubberBand(dx, distance) : dx);
      } else if (axis === 'vertical') {
        const cardH = Math.max(1, deck.getBoundingClientRect().height);
        const basePct = chatOpen ? -42 : 0;
        const deltaPct = (dy / cardH) * 100;
        const nextPct = Math.max(-46, Math.min(4, basePct + deltaPct));
        deck.style.setProperty('--viewer-chat-y', `${nextPct}%`);
      }
    },
    { signal },
  );

  function finishPointer(event: PointerEvent): void {
    if (pointerId !== event.pointerId) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    const endedAxis = axis;
    const now = performance.now();
    pointerSamples.push({ x: event.clientX, t: now });
    const velocityX = releaseVelocity(event.clientX, now);
    resetPointerState();
    deck?.style.removeProperty('--viewer-chat-y');

    if (endedAxis === 'horizontal' && !chatOpen && slidesEl) {
      const distance = slideStepDistance();
      const projected = dx + velocityX * SWIPE_PROJECTION_MS;
      const snapLimit = distance * SLIDE_SNAP_RATIO;
      let dir = 0;
      if (projected <= -snapLimit && activeIndex < slides.length - 1) dir = 1;
      else if (projected >= snapLimit && activeIndex > 0) dir = -1;

      if (dir !== 0) {
        animateSlidesTo(dir > 0 ? -distance : distance, velocityX, () =>
          completeSlideStep(dir),
        );
      } else {
        animateSlidesTo(0, velocityX);
      }
    } else if (endedAxis === 'vertical') {
      if (!chatOpen && dy <= -36) setChatOpen(true);
      else if (chatOpen && dy >= 36) setChatOpen(false);
    }
  }

  function cancelPointer(event: PointerEvent): void {
    if (pointerId !== event.pointerId) return;
    const endedAxis = axis;
    resetPointerState();
    deck?.style.removeProperty('--viewer-chat-y');
    if (endedAxis === 'horizontal' && !chatOpen) animateSlidesTo(0, 0);
  }

  card.addEventListener('pointerup', finishPointer, { signal });
  card.addEventListener('pointercancel', cancelPointer, { signal });

  // D44 JSON comment submission with progressive fallback.
  chatForm?.addEventListener(
    'submit',
    async (event) => {
      if (!chatInput || submitting) return;
      const text = chatInput.value.trim();
      if (!text) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      submitting = true;
      if (chatError) {
        chatError.textContent = '';
        chatError.hidden = true;
      }
      const slide = slides[activeIndex];
      const submissionId = chatSubInput?.value || newSubmissionId();
      if (chatSubInput) chatSubInput.value = submissionId;

      const body = new URLSearchParams();
      body.set('intent', 'comment');
      body.set('storyUri', slide.uri);
      body.set('storyCid', slide.cid);
      body.set('submissionId', submissionId);
      body.set('text', text);

      type CommentMutationPayload = {
        comment?: {
          rkey?: string;
          text?: string;
          createdAt?: string;
          author?: { displayName?: string; handle?: string; avatar?: string };
          repo?: string;
        };
      };

      try {
        await submitMutation<CommentMutationPayload>({
          action: slide.commentAction,
          body,
          signal,
          timeoutMs: COMMENT_TIMEOUT_MS,
          fallbackError: COMMENT_ERROR,
          validate: (payload): payload is CommentMutationPayload =>
            payload !== null && typeof payload === 'object',
          success: (data) => {
            chatInput.value = '';
            if (chatSubInput) chatSubInput.value = newSubmissionId();
            const created = data.comment;
            const name =
              created?.author?.displayName?.trim() ||
              (created?.author?.handle ? `@${created.author.handle}` : 'you');
            slide.comments = [
              ...slide.comments,
              {
                id: created?.rkey || `local-${Date.now()}`,
                authorName: name,
                initial: (name.replace(/^@/, '').trim()[0] || 'Y').toUpperCase(),
                avatarSrc:
                  created?.author?.avatar && created?.repo
                    ? `/avatar/${encodeURIComponent(created.repo)}`
                    : undefined,
                timeLabel: 'now',
                text: created?.text ?? text,
                own: true,
              },
            ];
            updateCommentChrome(slide);
            if (chatMode === 'room') scrollChatToModeEdge();
            else chatList.scrollTop = chatList.scrollHeight;
          },
          rollback: (err) => {
            if (chatError) {
              chatError.textContent = err.message || COMMENT_ERROR;
              chatError.hidden = false;
            }
          },
          finally: () => {
            submitting = false;
          },
        });
      } catch {
        submitting = false;
      }
    },
    { signal },
  );

  signal.addEventListener('abort', () => {
    if (viewportFrame) cancelAnimationFrame(viewportFrame);
    cancelSlideAnimation();
    document.body.classList.remove('story-viewer-open');
    if (dialog.open) {
      try {
        dialog.close();
      } catch {
        // Ignore.
      }
    }
  });
}

export function initStoryViewers(root: ParentNode = document): void {
  const runtime = viewerRuntime();
  for (const [el, controller] of runtime.roots) {
    if (!el.isConnected) {
      controller.abort();
      runtime.roots.delete(el);
    }
  }
  for (const dialog of root.querySelectorAll<HTMLDialogElement>('dialog.story-viewer')) {
    setupViewer(dialog);
  }
}

registerPageRuntime('story-viewer', (doc) => {
  doc.addEventListener('astro:page-load', () => initStoryViewers(doc));
});
