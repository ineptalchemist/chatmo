// D46 single-component StoryCarousel runtime:
// - rail <-> expanded state machine on one set of cards (no page switch)
// - FLIP growth in place, siblings slide aside, collapse re-centers the slot
// - expanded swipe/arrows/dots hand the expansion card-to-card
// - circular ring for 3+ cards; a 2-card rail is linear (no wrap/ghost peeks)
// - continuous vertical detent axis (rail -> expanded photo -> chat -> full
//   chat) for slow drags, with discrete wheel stepping and single-step flick
//   settling
// - comment mode toggle, local comment append and optimistic live comments
// Bundled via StoryCarousel.astro; ClientRouter-safe with AbortController teardown.
import { newSubmissionId } from '../../shared/story-submission';
import { prefersReducedMotion } from '../layouts/smooth-scroll';
import { registerPageRuntime } from '../layouts/page-runtime';
import { submitMutation } from './mutation-client';

export interface CarouselCommentData {
  id: string;
  repo?: string;
  authorName: string;
  authorHandle?: string;
  authorHref?: string;
  initial: string;
  avatarSrc?: string;
  tone?: string;
  timeLabel: string;
  text: string;
  /** True when the signed-in viewer wrote this comment (right-side speaker). */
  own: boolean;
  pending?: boolean;
}

export interface CarouselSlideData {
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
  comments: CarouselCommentData[];
  commentsLoaded: boolean;
  commentError?: string;
  commentAction: string;
  chatAnchorId: string;
  slideAnchorId: string;
}

interface CarouselRuntime {
  roots: Map<HTMLElement, AbortController>;
}

interface RailDragGeometry {
  S: { left: number; top: number; width: number; height: number };
  E: { left: number; top: number; width: number; height: number };
  host: { left: number; top: number; width: number; height: number };
  lift: number;
  topInset: number;
  expandDistance: number;
  revealPx: number;
  fullDistance: number;
  railWidth: number;
  gap: number;
  dockDelta: number;
  dockScaleMin: number;
  dockScaleSpan: number;
}

interface GestureState {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  lastTime: number;
  axis: 'pending' | 'horizontal' | 'vertical';
  velocityX: number;
  moved: boolean;
  fromChatList: boolean;
  chatCanScrollUp: boolean;
  chatCanScrollDown: boolean;
  startedFull: boolean;
  startTime: number;
  railStartIndex: number;
  railStartPx: number;
  railVelocity: number;
  railFlickVelocity: number;
  railFlickVelocityY: number;
  railGeom: RailDragGeometry | null;
  verticalStartPos: number;
  verticalStartDetent: number;
}

interface RailWheelState {
  startIndex: number;
  px: number;
  velocity: number;
  lastTime: number;
  lastFrameTime: number;
  frame: number | null;
  snapping: boolean;
  snapResidual: number;
  snapTargetPx: number;
}

interface RailMomentumState {
  startIndex: number;
  px: number;
  velocity: number;
  lastTime: number;
  frame: number | null;
  snapping: boolean;
  snapResidual: number;
}

interface GhostSlotEntry {
  el: HTMLElement;
  card: HTMLElement;
  index: number;
  offset: number;
}

interface FlipCardSpec {
  card: HTMLElement;
  before: DOMRect;
  after: DOMRect;
  dx: number;
  dy: number;
  sx: number;
  sy: number;
  useGeometry: boolean;
  geometryDx: number;
  geometryDy: number;
}

interface ExpandPreviewLayers {
  overlay: HTMLElement;
  baseRadius: number;
  authorLayer: HTMLElement | null;
  captionLayer: HTMLElement | null;
  timeLayer: HTMLElement | null;
  closeLayer: HTMLElement | null;
  chatModeLayer: HTMLElement | null;
  hiddenSlotIndices: Set<number>;
  hiddenGhosts: Set<HTMLElement>;
  progressLineEl: HTMLElement | null;
  pipEls: HTMLElement[];
  progressFixedWidth: number;
}

interface RingMetrics {
  activeWidth: number;
  railWidth: number;
  gap: number;
  step: number;
  maxVisible: number;
  buffer: number;
}

interface ExpandedPhysicsGeometry {
  activeWidth: number;
  railWidth: number;
  activeHeight: number;
  railHeight: number;
  gap: number;
  base: number;
  step: number;
  bottom: number;
  viewportWidth: number;
  cardRadius: number;
  cardRadiusFocused: number;
  fullChat: boolean;
}

const AXIS_THRESHOLD = 10;
const SETTLE_DURATION_MS = 460;
const SETTLE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
// Collapsed-rail inertia: pointer speed is smoothed through a heavy mass
// filter while dragging so a quick flick barely throws the ring. Release
// momentum glides through card notches under constant friction, then hands
// off to a critically damped notch spring once it slows down so every rest
// lands exactly on a card center.
const RAIL_VELOCITY_SMOOTHING_MS = 220;
const RAIL_FLICK_SMOOTHING_MS = 70;
const RAIL_FLICK_RELEASE_DECAY_MS = 120;
const RAIL_FLICK_MIN_VELOCITY = 0.22;
const RAIL_FLICK_MIN_DISTANCE_PX = 18;
const RAIL_MAX_SAMPLE_VELOCITY = 4;
const RAIL_MAX_VELOCITY = 2.4;
const RAIL_FRICTION = 0.0018;
// Horizontal trackpad/wheel scrolling gets its own heavier tuning: slower
// velocity buildup, a lower speed ceiling, and more friction for a weightier
// glide than pointer flick releases.
const RAIL_WHEEL_VELOCITY_SMOOTHING_MS = 320;
const RAIL_WHEEL_MAX_SAMPLE_VELOCITY = 2.6;
const RAIL_WHEEL_MAX_VELOCITY = 1.75;
const RAIL_WHEEL_FRICTION = 0.0021;
// Expanded cards are large, reflow-heavy panels. Give each card more weight:
// heavier velocity filtering, a lower speed cap, stronger friction, and a
// one-card momentum budget so flings settle instead of flying through cards.
const EXPANDED_VELOCITY_SMOOTHING_MS = 360;
const EXPANDED_FLICK_SMOOTHING_MS = 120;
const EXPANDED_FLICK_RELEASE_DECAY_MS = 160;
const EXPANDED_FLICK_MIN_VELOCITY = 0.24;
const EXPANDED_MAX_SAMPLE_VELOCITY = 1.5;
const EXPANDED_MAX_VELOCITY = 1.35;
const EXPANDED_FRICTION = 0.0026;
const EXPANDED_WHEEL_VELOCITY_SMOOTHING_MS = 520;
const EXPANDED_WHEEL_MAX_SAMPLE_VELOCITY = 1.05;
const EXPANDED_WHEEL_MAX_VELOCITY = 1;
const EXPANDED_WHEEL_FRICTION = 0.0031;
const RAIL_NOTCH_CAPTURE_SPEED = 0.04;
const RAIL_NOTCH_SPRING_OMEGA = 0.02;
const RAIL_NOTCH_DAMPING_RATIO = 0.8;
const RAIL_NOTCH_SNAP_EPSILON_PX = 0.2;
const RAIL_NOTCH_SNAP_EPSILON_SPEED = 0.012;
// Experimental vertical detent axis: one continuous position from the reduced
// rail (0) through expanded photo, chat-open and full chat.
const VERTICAL_FLICK_SMOOTHING_MS = 110;
const VERTICAL_FLICK_RELEASE_DECAY_MS = 160;
const VERTICAL_FLICK_MIN_VELOCITY = 0.25;
const VERTICAL_FLICK_MAX_DURATION_MS = 360;
const VERTICAL_MAX_SAMPLE_VELOCITY = 1.5;
const RAIL_WHEEL_NOTCH_IDLE_MS = 90;
const RAIL_MOMENTUM_MAX_FRAME_MS = 40;
// One rail step only: a card starts its wipe/restore once the adjacent card
// has finished, so second-neighbor cards never animate over the first wave.
const RAIL_FOCUS_FADE_REACH = 1;
const RAIL_FOCUS_WIPE_SOFT_PCT = 14;
const RAIL_FOCUS_OPACITY_RAMP = 5;
const RAIL_IMAGE_ZOOM = 1.04;
const CHAT_WHEEL_LOCK_MS = 260;
const CHAT_REVEAL_FRACTION = 0.42;
const FULL_CHAT_BOTTOM_GAP = 112;
const FULL_CHAT_MAX_WIDTH = 800;
const FULL_CHAT_REVEAL_FRACTION = 0.68;
const FULL_CHAT_PAD_TOP = 14;
const FULL_CHAT_PAD_X = 20;
const FULL_CHAT_PAD_BOTTOM = 80;
const COMMENT_TONES = ['rose', 'iris', 'foam', 'gold'] as const;
const COMMENT_TIMEOUT_MS = 12_000;
const COMMENT_ERROR = "Couldn't add your comment. Try again.";
const COMMENTS_LOAD_ERROR = 'Some messages could not be loaded.';

interface StoryCommentItemLike {
  repo: string;
  rkey: string;
  storyUri: string;
  text: string;
  createdAt: string;
  expiresAt: string;
  cid?: string;
  author?: {
    displayName?: string;
    handle?: string;
    avatar?: { cid: string; mimeType: string; size: number };
  };
}

interface CommentMutationResult {
  kind: 'story-comment';
  replayed: boolean;
  item: StoryCommentItemLike;
  nextSubmissionId: string;
}

function isStoryComment(value: unknown): value is StoryCommentItemLike {
  if (!value || typeof value !== 'object') return false;
  const comment = value as Partial<StoryCommentItemLike>;
  return (
    typeof comment.repo === 'string' &&
    typeof comment.rkey === 'string' &&
    typeof comment.storyUri === 'string' &&
    typeof comment.text === 'string' &&
    typeof comment.createdAt === 'string' &&
    typeof comment.expiresAt === 'string'
  );
}

function isCommentMutationResult(value: unknown): value is CommentMutationResult {
  if (!value || typeof value !== 'object') return false;
  const result = value as Partial<CommentMutationResult>;
  return (
    result.kind === 'story-comment' &&
    typeof result.replayed === 'boolean' &&
    isStoryComment(result.item) &&
    typeof result.nextSubmissionId === 'string'
  );
}

function commentTime(createdAt: string): string {
  const createdMs = Date.parse(createdAt);
  if (!Number.isFinite(createdMs)) return 'now';
  const diffMin = Math.max(0, Math.floor((Date.now() - createdMs) / 60_000));
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  return `${Math.floor(diffMin / 60)}h`;
}

function carouselRuntime(): CarouselRuntime {
  const win = window as typeof window & { __chatmoCarouselRuntime?: CarouselRuntime };
  return (win.__chatmoCarouselRuntime ??= { roots: new Map() });
}

function smoothRailVelocity(
  current: number,
  instantX: number,
  dt: number,
  smoothingMs = RAIL_VELOCITY_SMOOTHING_MS,
  maxSample = RAIL_MAX_SAMPLE_VELOCITY,
): number {
  const clampedX = Math.max(-maxSample, Math.min(maxSample, instantX));
  const alpha = 1 - Math.exp(-dt / smoothingMs);
  return current + (clampedX - current) * alpha;
}

function advanceRailGlide(
  px: number,
  velocity: number,
  dt: number,
  friction = RAIL_FRICTION,
): { px: number; velocity: number } {
  if (dt <= 0 || velocity === 0) return { px, velocity };
  const sign = Math.sign(velocity);
  const speed = Math.abs(velocity);
  const decel = friction * dt;
  if (decel >= speed) {
    return {
      px: px + (sign * speed * speed) / (2 * friction),
      velocity: 0,
    };
  }
  return {
    px: px + sign * (speed * dt - 0.5 * decel * dt),
    velocity: sign * (speed - decel),
  };
}

function advanceRailNotchSnap(
  residual: number,
  velocity: number,
  dt: number,
  omega = RAIL_NOTCH_SPRING_OMEGA,
  zeta = RAIL_NOTCH_DAMPING_RATIO,
): { residual: number; velocity: number } {
  if (dt <= 0) return { residual, velocity };
  if (zeta >= 1) {
    const decay = Math.exp(-omega * dt);
    const b = velocity + omega * residual;
    return {
      residual: (residual + b * dt) * decay,
      velocity: (velocity - omega * b * dt) * decay,
    };
  }
  // Underdamped spring-damper: a slight settle overshoot makes the notch
  // capture feel like a physical detent rather than an eased tween.
  const decay = Math.exp(-zeta * omega * dt);
  const dampedOmega = omega * Math.sqrt(1 - zeta * zeta);
  const cos = Math.cos(dampedOmega * dt);
  const sin = Math.sin(dampedOmega * dt);
  const a = residual;
  const b = (velocity + zeta * omega * residual) / dampedOmega;
  return {
    residual: decay * (a * cos + b * sin),
    velocity:
      decay *
      (velocity * cos -
        ((zeta * omega * velocity + omega * omega * residual) / dampedOmega) *
          sin),
  };
}

function railNotchSettled(residual: number, velocity: number): boolean {
  return (
    Math.abs(residual) <= RAIL_NOTCH_SNAP_EPSILON_PX &&
    Math.abs(velocity) <= RAIL_NOTCH_SNAP_EPSILON_SPEED
  );
}



function commentCountLabel(count: number): string {
  return count === 1 ? '1 comment' : `${count} comments`;
}

function commentToneFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return COMMENT_TONES[Math.abs(hash) % COMMENT_TONES.length] ?? 'rose';
}

function renderCommentList(listEl: HTMLElement, comments: CarouselCommentData[]): void {
  listEl.innerHTML = '';
  if (comments.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'story-carousel__chat-empty';
    empty.textContent = 'say hi :)';
    listEl.appendChild(empty);
    return;
  }
  for (const item of comments) {
    const li = document.createElement('li');
    li.className = `story-carousel__chat-item${item.pending ? ' story-carousel__chat-item--pending' : ''}`;
    li.dataset.own = item.own ? 'true' : 'false';
    if (item.repo) li.dataset.commentRepo = item.repo;
    li.dataset.commentRkey = item.id;
    if (item.pending) {
      li.dataset.pendingSubmissionId = item.id;
      li.setAttribute('aria-busy', 'true');
    }

    const avatar = document.createElement('span');
    const tone = item.tone || commentToneFor(item.authorName);
    avatar.className = `story-carousel__chat-avatar${item.avatarSrc ? '' : ' avatar-placeholder'}`;
    avatar.dataset.tone = tone;
    avatar.setAttribute('aria-hidden', 'true');
    if (item.avatarSrc) {
      const img = document.createElement('img');
      img.src = item.avatarSrc;
      img.alt = '';
      img.width = 28;
      img.height = 28;
      img.className = 'story-carousel__chat-avatar-img';
      avatar.appendChild(img);
    } else {
      avatar.dataset.avatarTint = tone;
      avatar.textContent = item.initial;
    }

    if (item.authorHref) {
      const avatarLink = document.createElement('a');
      avatarLink.className = 'story-carousel__chat-avatar-link';
      avatarLink.href = item.authorHref;
      avatarLink.setAttribute('aria-label', `Open ${item.authorName}'s home`);
      avatarLink.appendChild(avatar);
      li.appendChild(avatarLink);
    } else {
      li.appendChild(avatar);
    }

    const copy = document.createElement('div');
    copy.className = 'story-carousel__chat-item-copy';

    const head = document.createElement('div');
    head.className = 'story-carousel__chat-item-head';

    const strong = document.createElement('strong');
    strong.textContent = item.authorName;
    if (item.authorHref) {
      const authorLink = document.createElement('a');
      authorLink.className = 'story-carousel__chat-author';
      authorLink.href = item.authorHref;
      authorLink.setAttribute('aria-label', `Open ${item.authorName}'s home`);
      authorLink.appendChild(strong);
      head.appendChild(authorLink);
    } else {
      head.appendChild(strong);
    }

    const time = document.createElement('time');
    time.textContent = item.timeLabel;

    head.appendChild(time);

    const p = document.createElement('p');
    p.textContent = item.text;

    copy.appendChild(head);
    copy.appendChild(p);
    li.appendChild(copy);
    listEl.appendChild(li);
  }
}

function clampIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.floor(Number.isFinite(index) ? index : 0)));
}

function setStyleIfChanged(el: HTMLElement, prop: string, value: string): void {
  if (el.style.getPropertyValue(prop) === value) return;
  el.style.setProperty(prop, value);
}

function clearStyleIfSet(el: HTMLElement, prop: string): void {
  if (!el.style.getPropertyValue(prop)) return;
  el.style.removeProperty(prop);
}

function setClassIfChanged(el: HTMLElement, name: string, on: boolean): void {
  if (el.classList.contains(name) === on) return;
  el.classList.toggle(name, on);
}

// Leave room for the card's outer shadow so culled cards are not merely
// outside the box clip while their shadow is still visible at the edge.
const HORIZONTAL_CLIP_SHADOW_MARGIN = 80;

function isOutsideHorizontalClip(
  before: DOMRect,
  after: DOMRect,
  clip: DOMRect | null,
): boolean {
  if (!clip) return false;
  return (
    (before.right + HORIZONTAL_CLIP_SHADOW_MARGIN <= clip.left &&
      after.right + HORIZONTAL_CLIP_SHADOW_MARGIN <= clip.left) ||
    (before.left >= clip.right + HORIZONTAL_CLIP_SHADOW_MARGIN &&
      after.left >= clip.right + HORIZONTAL_CLIP_SHADOW_MARGIN)
  );
}

// Apply all temporary geometry sizes before reading source rects so a
// multi-card handoff only forces one layout pass instead of alternating
// style writes and measurements per card.
function resolveGeometryFlipOffsets(specs: FlipCardSpec[]): void {
  const geometrySpecs = specs.filter((spec) => spec.useGeometry);
  if (geometrySpecs.length === 0) return;
  for (const spec of geometrySpecs) {
    spec.card.style.width = `${spec.before.width}px`;
    spec.card.style.height = `${spec.before.height}px`;
  }
  for (const spec of geometrySpecs) {
    const sourceRect = spec.card.getBoundingClientRect();
    spec.geometryDx = spec.before.left - sourceRect.left;
    spec.geometryDy = spec.before.top - sourceRect.top;
  }
  for (const spec of geometrySpecs) {
    spec.card.style.removeProperty('width');
    spec.card.style.removeProperty('height');
  }
}

function setupCarousel(root: HTMLElement): void {
  const runtime = carouselRuntime();
  if (runtime.roots.has(root)) return;

  const dataScript = root.querySelector<HTMLScriptElement>('script[data-carousel-slides]');
  if (!dataScript?.textContent) return;

  let slides: CarouselSlideData[];
  try {
    slides = JSON.parse(dataScript.textContent) as CarouselSlideData[];
  } catch {
    return;
  }
  if (!Array.isArray(slides) || slides.length === 0) return;

  const stage = root.querySelector<HTMLElement>('.story-carousel__stage');
  const viewport = root.querySelector<HTMLElement>('.story-carousel__viewport');
  const track = root.querySelector<HTMLElement>('.story-carousel__track');
  const slots = Array.from(root.querySelectorAll<HTMLElement>('.story-carousel__slot'));
  const cards = Array.from(root.querySelectorAll<HTMLElement>('.story-carousel__card'));
  if (!stage || !viewport || !track || slots.length === 0 || cards.length === 0) return;

  const controller = new AbortController();
  const { signal } = controller;
  runtime.roots.set(root, controller);
  const triggers = cards.map((card) =>
    card.querySelector<HTMLAnchorElement>('.story-carousel__open'),
  );
  const closeButtons = cards.map((card) =>
    card.querySelector<HTMLElement>('[data-carousel-close]'),
  );
  const chats = cards.map((card) => card.querySelector<HTMLElement>('.story-carousel__chat'));
  const surfaces = cards.map((card) =>
    card.querySelector<HTMLElement>('.story-carousel__card-surface'),
  );
  const chatLists = cards.map((card) =>
    card.querySelector<HTMLElement>('.story-carousel__chat-list'),
  );
  const chatModeButtons = cards.map((card) =>
    Array.from(card.querySelectorAll<HTMLButtonElement>('.story-carousel__chat-mode')),
  );

  const metaHandle = root.querySelector<HTMLElement>('[data-carousel-handle]');
  const commentsToggle = root.querySelector<HTMLButtonElement>('[data-carousel-chat-toggle]');
  const dots = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-carousel-index]'));
  const controlsEl = root.querySelector<HTMLElement>('.story-carousel__controls');
  const activeHandleEl = root.querySelector<HTMLElement>('.story-carousel__active-handle');
  const shellHost = root.closest<HTMLElement>('.stories-screen, .app-shell, .frame, .screen');
  const shellMorphDock = shellHost?.querySelector<HTMLElement>('.morph-dock') ?? null;
  const shellDockEls: HTMLElement[] = shellMorphDock
    ? Array.from(
        shellMorphDock.querySelectorAll<HTMLElement>(
          '.morph-dock__surface, .dock-tab, .dock-camera, .morph-dock__reply, .morph-form__input, .morph-form__send',
        ),
      )
    : [];

  const live = root.dataset.carouselLive === 'true';
  const viewerDid = root.dataset.viewerDid || '';
  for (const slide of slides) {
    if (typeof slide.commentsLoaded !== 'boolean') slide.commentsLoaded = true;
  }

  let state: 'collapsed' | 'expanded' =
    root.dataset.state === 'expanded' ? 'expanded' : 'collapsed';
  let selectedIndex = clampIndex(
    Number(root.dataset.selectedIndex ?? 0) || 0,
    slides.length,
  );
  let chatOpen =
    state === 'expanded' && (root.dataset.chatOpen === 'true' || root.dataset.chatOpen === '');
  let chatFull =
    state === 'expanded' && chatOpen && root.dataset.chatFull === 'true';
  let chatMode: 'comments' | 'room' =
    root.dataset.chatMode === 'room' ? 'room' : 'comments';
  let wheelLockedUntil = 0;
  let railWheel: RailWheelState | null = null;
  let railMomentum: RailMomentumState | null = null;
  let railResidual = 0;
  let expandedWheel: RailWheelState | null = null;
  let expandedMomentum: RailMomentumState | null = null;
  let expandedResidual = 0;
  let expandedPhysicsGeom: ExpandedPhysicsGeometry | null = null;
  const culledExpandedSlots = new WeakSet<HTMLElement>();
  let verticalPos = 0;
  let verticalGeom: RailDragGeometry | null = null;
  let verticalActive = false;
  let verticalDrawFrame = 0;
  let verticalPendingGeom: RailDragGeometry | null = null;
  let verticalPendingPos = 0;
  let expandPreviewActive = false;
  let expandPreview: ExpandPreviewLayers | null = null;
  let railFocusStep = 0;
  const cardFocusCache = new WeakMap<HTMLElement, string>();
  interface CardFocusElements {
    image: HTMLElement | null;
    caption: HTMLElement | null;
    surface: HTMLElement | null;
    timePill: HTMLElement | null;
    close: HTMLElement | null;
    author: HTMLElement | null;
    authorHandle: HTMLElement | null;
    authorText: HTMLElement | null;
    chat: HTMLElement | null;
    chatModes: HTMLElement[];
  }
  const cardFocusElements = new WeakMap<HTMLElement, CardFocusElements>();
  interface HorizontalDragChrome {
    el: HTMLElement;
    source: HTMLElement;
    markerImage: HTMLElement;
    surface: HTMLElement;
    caption: HTMLElement | null;
    timePill: HTMLElement | null;
    close: HTMLElement | null;
    author: HTMLElement | null;
    authorHandle: HTMLElement | null;
    authorText: HTMLElement | null;
    chatMode: HTMLElement | null;
  }
  let horizontalDragChrome = new WeakMap<HTMLElement, HorizontalDragChrome>();
  const activeHorizontalDragChrome = new Set<HorizontalDragChrome>();

  function focusElementsFor(card: HTMLElement): CardFocusElements {
    const cached = cardFocusElements.get(card);
    if (cached) return cached;
    const elements: CardFocusElements = {
      image: card.querySelector<HTMLElement>('.story-carousel__image'),
      caption: card.querySelector<HTMLElement>('.story-carousel__caption'),
      surface: card.querySelector<HTMLElement>('.story-carousel__card-surface'),
      timePill: card.querySelector<HTMLElement>('.story-carousel__time-pill'),
      close: card.querySelector<HTMLElement>('.story-carousel__close'),
      author: card.querySelector<HTMLElement>('.story-carousel__author'),
      authorHandle: card.querySelector<HTMLElement>('.story-carousel__author-handle'),
      authorText: card.querySelector<HTMLElement>('.story-carousel__author-text'),
      chat: card.querySelector<HTMLElement>('.story-carousel__chat'),
      chatModes: Array.from(card.querySelectorAll<HTMLElement>('.story-carousel__chat-mode')),
    };
    cardFocusElements.set(card, elements);
    return elements;
  }
  let suppressClick = false;
  let gesture: GestureState | null = null;
  let animations: Animation[] = [];
  let lastTap: { time: number; x: number; y: number } | null = null;
  let sending = false;
  let lastFailedComment: { slideKey: string; text: string; submissionId: string } | null = null;
  const commentsLoads = new Map<number, Promise<void>>();
  const renderedComments = new Map<number, CarouselCommentData[]>();
  let initialCommentLanding = false;

  if (live && state === 'expanded') {
    const hash = window.location.hash.replace(/^#/, '');
    const hashIndex = slides.findIndex(
      (slide) => slide.chatAnchorId === hash || slide.slideAnchorId === hash,
    );
    if (hashIndex >= 0) selectedIndex = hashIndex;
    if (slides[selectedIndex]?.chatAnchorId === hash) {
      chatOpen = true;
      initialCommentLanding = true;
    }
  }

  function activeCard(): HTMLElement | undefined {
    return cards[selectedIndex];
  }

  let ghostSlots: GhostSlotEntry[] = [];
  let ringAnimationToken = 0;
  let railFocusFadeToken = 0;

  function cancelAnimations(): void {
    ringAnimationToken += 1;
    root.classList.remove('is-expanded-handoff');
    for (const animation of animations) {
      try {
        animation.cancel();
      } catch {
        // Already finished.
      }
    }
    animations = [];
  }

  function hasRunningAnimations(): boolean {
    return animations.some((animation) => animation.playState === 'running');
  }

  let slotOffsets: number[] = slots.map(() => 0);

  function wrapIndex(index: number, count = slides.length): number {
    if (count <= 0) return 0;
    return ((Math.floor(index) % count) + count) % count;
  }

  // D46 circular rail: signed cyclic offset from the active index. The active
  // card is 0, the next card is +1 (right), the previous card is -1 (left), and
  // the far side wraps so prev from card 0 is the last (newest) card.
  function cyclicOffset(index: number, selected: number, count: number): number {
    if (count <= 1) return 0;
    let offset = (index - selected) % count;
    if (offset < 0) offset += count;
    if (offset > count / 2) offset -= count;
    return offset;
  }

  // Real cards form a balanced block around the active card; ghost slots fill
  // the rest of the visible rail so sparse rings still read as one continuous
  // strip on wide screens. Two-card rails stay linear: a two-card ring has no
  // distinct left/right neighbor, so wrapping backwards would animate the
  // other real slot away from center before snapping.
  function restOffsetForReal(index: number, selected: number, count: number): number {
    if (count <= 1) return 0;
    if (count === 2) return index - selected;
    if (count % 2 === 1) return cyclicOffset(index, selected, count);
    const leftCount = Math.floor((count - 1) / 2);
    const rightCount = count - 1 - leftCount;
    const relative = wrapIndex(index - selected, count);
    return relative > rightCount ? relative - count : relative;
  }

  function ringMetrics(): RingMetrics {
    const selectedSlot = slots[selectedIndex];
    const activeWidth = cards[selectedIndex]?.offsetWidth ?? selectedSlot?.offsetWidth ?? 0;
    const siblingCard = cards.find((_, index) => index !== selectedIndex);
    const railWidth =
      state === 'collapsed' ? activeWidth : (siblingCard?.offsetWidth ?? activeWidth);
    const trackStyle = getComputedStyle(track!);
    const gap = Number.parseFloat(trackStyle.columnGap || trackStyle.gap) || 0;
    const step = Math.max(1, railWidth + gap);
    const viewportWidth = viewport?.clientWidth || root.clientWidth || 0;
    const halfReach = (viewportWidth + railWidth) / 2;
    const base = (activeWidth + railWidth) / 2 + gap;
    let maxVisible = 0;
    if (slides.length > 1) {
      for (let offset = 1; offset <= slides.length + 2; offset += 1) {
        const distance =
          state === 'collapsed' ? offset * step : base + (offset - 1) * step;
        if (distance < halfReach - 0.5) maxVisible = offset;
        else break;
      }
      maxVisible = Math.max(1, maxVisible);
    }
    return {
      activeWidth,
      railWidth,
      gap,
      step,
      maxVisible,
      buffer: maxVisible + 1,
    };
  }

  function missingOffsetsForReal(count: number, buffer: number): number[] {
    if (count <= 2) return [];
    const leftCount = Math.floor((count - 1) / 2);
    const rightCount = count - 1 - leftCount;
    const missing: number[] = [];
    for (let offset = -buffer; offset <= buffer; offset += 1) {
      if (offset < -leftCount || offset > rightCount) missing.push(offset);
    }
    return missing;
  }

  function ghostCopiesPerSlide(metrics: Pick<RingMetrics, 'buffer'>, count: number): number {
    if (count <= 2) return 0;
    const counts = new Array<number>(count).fill(0);
    for (const offset of missingOffsetsForReal(count, metrics.buffer)) {
      const residue = wrapIndex(offset, count);
      counts[residue] = (counts[residue] ?? 0) + 1;
    }
    return Math.max(0, ...counts);
  }

  function offsetXFor(
    offset: number,
    metrics: RingMetrics,
    layoutState: 'collapsed' | 'expanded',
  ): number {
    if (offset === 0) return 0;
    if (layoutState === 'collapsed') return offset * metrics.step;
    const base = (metrics.activeWidth + metrics.railWidth) / 2 + metrics.gap;
    return (
      Math.sign(offset) *
      (base + (Math.abs(offset) - 1) * metrics.step)
    );
  }

  function hydrateCardImage(image: HTMLImageElement | null): void {
    if (!image) return;
    const ready = (): void => {
      image.classList.remove('is-image-loading', 'is-image-error');
      image.classList.add('is-image-ready');
    };
    const failed = (): void => {
      image.classList.remove('is-image-loading', 'is-image-ready');
      image.classList.add('is-image-error');
    };
    if (image.complete) {
      if (image.naturalWidth > 0) ready();
      else failed();
      return;
    }
    image.classList.remove('is-image-ready', 'is-image-error');
    image.classList.add('is-image-loading');
    image.addEventListener('load', ready, { once: true, signal });
    image.addEventListener('error', failed, { once: true, signal });
  }

  function ensureGhostCopies(count: number, copiesPerSlide: number): void {
    const sourceSlot = slots[0];
    if (!sourceSlot || copiesPerSlide <= 0) return;
    for (let slideIndex = 0; slideIndex < count; slideIndex += 1) {
      let existing = 0;
      for (const ghost of ghostSlots) {
        if (ghost.index === slideIndex) existing += 1;
      }
      while (existing < copiesPerSlide) {
        const visual = ghostVisualFor(slideIndex);
        if (!visual) break;
        hydrateCardImage(visual.querySelector<HTMLImageElement>('.story-carousel__image'));
        const el = document.createElement('li');
        el.className = 'story-carousel__slot story-carousel__slot--clone';
        el.dataset.clone = 'true';
        el.dataset.ghostIndex = String(slideIndex);
        el.setAttribute('aria-hidden', 'true');
        el.hidden = true;
        for (const attr of Array.from(sourceSlot.attributes)) {
          if (attr.name.startsWith('data-astro-cid-')) {
            el.setAttribute(attr.name, attr.value);
          }
        }
        el.appendChild(visual);
        track!.appendChild(el);
        ghostSlots.push({ el, card: visual, index: slideIndex, offset: 0 });
        existing += 1;
      }
    }
  }

  function ghostVisualFor(index: number): HTMLElement | null {
    const source = cards[index];
    if (!source) return null;
    const clone = source.cloneNode(true) as HTMLElement;
    clone.classList.remove('story-carousel__card', 'is-gesturing');
    clone.classList.add('story-carousel__ghost');
    clone.removeAttribute('id');
    clone.removeAttribute('style');
    clone.removeAttribute('data-current');
    clone.removeAttribute('data-active');
    clone.removeAttribute('data-story-key');
    clone.removeAttribute('data-index');
    clone.removeAttribute('data-comments-loaded');
    clone.removeAttribute('tabindex');
    clone.removeAttribute('aria-roledescription');
    clone.removeAttribute('aria-label');
    clone.setAttribute('aria-hidden', 'true');
    clone.querySelector('.story-carousel__chat')?.remove();
    clone.querySelector('.story-carousel__close')?.remove();
    clone.querySelector('.story-carousel__open')?.remove();
    clone.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
    clone.querySelectorAll('a, button, input, select, textarea').forEach((node) => {
      node.removeAttribute('href');
      node.removeAttribute('tabindex');
      node.setAttribute('tabindex', '-1');
      node.setAttribute('aria-hidden', 'true');
    });
    clone
      .querySelectorAll(
        '[data-carousel-open],[data-carousel-close],[data-carousel-chat-close],[data-carousel-chat-mode],[data-carousel-chat-alert]',
      )
      .forEach((node) => {
        node.removeAttribute('data-carousel-open');
        node.removeAttribute('data-carousel-close');
        node.removeAttribute('data-carousel-chat-close');
        node.removeAttribute('data-carousel-chat-mode');
        node.removeAttribute('data-carousel-chat-alert');
      });
    return clone;
  }

  function applyCollapsedShift(
    oldRealOffsets: number[],
    oldGhostOffsets: number[],
    delta: number,
    metrics: RingMetrics,
    activeGhosts: GhostSlotEntry[],
  ): void {
    slots.forEach((slot, index) => {
      const offset = (oldRealOffsets[index] ?? 0) - delta;
      slotOffsets[index] = offset;
      slot.style.setProperty('--sc-offset-x', `${offsetXFor(offset, metrics, 'collapsed')}px`);
    });
    activeGhosts.forEach((ghost, index) => {
      const offset = (oldGhostOffsets[index] ?? ghost.offset) - delta;
      ghost.offset = offset;
      ghost.el.style.setProperty(
        '--sc-offset-x',
        `${offsetXFor(offset, metrics, 'collapsed')}px`,
      );
    });
    track!.style.transform = 'translate3d(0, 0, 0)';
    railResidual = 0;
  }

  function setCardFocusProgress(
    card: HTMLElement,
    rawProgress: number,
    signedOffsetPx: number,
  ): void {
    const progress = Math.max(0, Math.min(1, rawProgress));
    const eased = progress * progress * (3 - 2 * progress);
    // Each card wipes from its center-facing edge: cards to the right of the
    // focused slot reveal left-to-right, cards to the left reveal right-to-left.
    const rtl = signedOffsetPx < 0;
    const focusProgress = state === 'expanded' ? progress : 0;
    const chatProgress = state === 'expanded' && chatOpen ? progress : 0;
    const layer = horizontalDragChrome.get(card);
    const layerActive = Boolean(
      layer && !layer.el.hidden && card.dataset.dragLayer === 'true',
    );
    const opacityRamp = Math.min(1, progress * RAIL_FOCUS_OPACITY_RAMP);
    const opacity =
      state === 'expanded' ? 1 : opacityRamp * opacityRamp * (3 - 2 * opacityRamp);
    const opacityValue = opacity.toFixed(4);
    // The cache key must include every value actually written: the eased wipe
    // rounds to 0.0000 long before the non-linear opacity ramp reaches
    // 0.0000, so a key without opacityValue can skip the exact final rewrite
    // and leave a settled neighbor at 0.0005.
    const key = `${eased.toFixed(4)}:${opacityValue}:${rtl ? 'rtl' : 'ltr'}:${focusProgress.toFixed(4)}:${chatProgress.toFixed(4)}:${layerActive ? 'layer' : 'card'}`;
    if (cardFocusCache.get(card) === key) return;
    cardFocusCache.set(card, key);
    // Expose linear center proximity so horizontal card handoffs can tie each
    // card's chrome and chat reveal to its actual swipe position. These
    // registered properties are non-inheriting, so each consumer reads a local
    // value instead of recalculating the whole card subtree on every frame.
    const elements = focusElementsFor(card);
    const focusValue = focusProgress.toFixed(4);
    const chatValue = chatProgress.toFixed(4);
    setStyleIfChanged(card, '--sc-card-focus-p', focusValue);
    if (elements.surface) {
      setStyleIfChanged(elements.surface, '--sc-card-chat-p', chatValue);
    }
    if (elements.chat) {
      setStyleIfChanged(elements.chat, '--sc-card-chat-p', chatValue);
    }
    if (layerActive && layer) {
      setStyleIfChanged(layer.surface, '--sc-card-chat-p', chatValue);
      for (const target of [
        layer.timePill,
        layer.close,
        layer.author,
        layer.authorHandle,
        layer.authorText,
      ]) {
        if (target) setStyleIfChanged(target, '--sc-card-focus-p', focusValue);
      }
      if (layer.chatMode) {
        setStyleIfChanged(layer.chatMode, '--sc-card-chat-p', chatValue);
      }
    } else {
      for (const target of [
        elements.timePill,
        elements.close,
        elements.author,
        elements.authorHandle,
        elements.authorText,
      ]) {
        if (target) setStyleIfChanged(target, '--sc-card-focus-p', focusValue);
      }
      for (const mode of elements.chatModes) {
        setStyleIfChanged(mode, '--sc-card-chat-p', chatValue);
      }
    }
    const wipeStart = eased * 100;
    const wipeEnd = wipeStart + RAIL_FOCUS_WIPE_SOFT_PCT;
    const scale = 1 + (RAIL_IMAGE_ZOOM - 1) * (1 - eased);
    const wipeStartValue = `${wipeStart.toFixed(2)}%`;
    const wipeEndValue = `${wipeEnd.toFixed(2)}%`;
    const wipeAngleValue = rtl ? '270deg' : '90deg';
    for (const target of layerActive
      ? [elements.image]
      : [elements.image, elements.caption]) {
      if (!target) continue;
      setStyleIfChanged(target, '--sc-focus-opacity', opacityValue);
      setStyleIfChanged(target, '--sc-focus-wipe-start', wipeStartValue);
      setStyleIfChanged(target, '--sc-focus-wipe-end', wipeEndValue);
      setStyleIfChanged(target, '--sc-focus-wipe-angle', wipeAngleValue);
    }
    if (elements.image) {
      setStyleIfChanged(elements.image, '--sc-focus-scale', scale.toFixed(4));
    }
    if (layerActive && layer?.caption) {
      setStyleIfChanged(layer.caption, '--sc-focus-opacity', opacityValue);
      setStyleIfChanged(layer.caption, '--sc-focus-wipe-start', wipeStartValue);
      setStyleIfChanged(layer.caption, '--sc-focus-wipe-end', wipeEndValue);
      setStyleIfChanged(layer.caption, '--sc-focus-wipe-angle', wipeAngleValue);
    }
  }

  function currentRailStep(): number {
    if (state === 'collapsed' && railFocusStep > 0) return Math.max(1, railFocusStep);
    return Math.max(1, ringMetrics().step);
  }

  function currentFocusStep(): number {
    if (state === 'collapsed') return currentRailStep();
    if (expandedPhysicsGeom) return Math.max(1, expandedPhysicsGeom.base);
    const metrics = ringMetrics();
    return Math.max(1, (metrics.activeWidth + metrics.railWidth) / 2 + metrics.gap);
  }

  function railFocusReach(step: number): number {
    return Math.max(1, step * RAIL_FOCUS_FADE_REACH);
  }

  function applyRailFocusFade(
    card: HTMLElement,
    signedOffset: number,
    reach: number,
  ): void {
    setCardFocusProgress(card, 1 - Math.abs(signedOffset) / reach, signedOffset);
  }

  function updateRailFocusFades(): void {
    const step = currentFocusStep();
    const reach = railFocusReach(step);
    if (state === 'collapsed') {
      slots.forEach((_, index) => {
        const card = cards[index];
        if (!card) return;
        const offset = slotOffsets[index] ?? 0;
        applyRailFocusFade(card, offset * step + railResidual, reach);
      });
      ghostSlots.forEach((ghost) => {
        if (ghost.el.hidden) return;
        applyRailFocusFade(ghost.card, ghost.offset * step + railResidual, reach);
      });
      return;
    }
    const metrics = ringMetrics();
    slots.forEach((_, index) => {
      const card = cards[index];
      if (!card) return;
      const offset = slotOffsets[index] ?? 0;
      applyRailFocusFade(card, offsetXFor(offset, metrics, 'expanded'), reach);
    });
    ghostSlots.forEach((ghost) => {
      if (ghost.el.hidden) return;
      applyRailFocusFade(ghost.card, offsetXFor(ghost.offset, metrics, 'expanded'), reach);
    });
  }

  function viewportCenterX(): number {
    if (!viewport) return 0;
    const rect = viewport.getBoundingClientRect();
    return rect.left + rect.width / 2;
  }

  function captureFocusCenters(targets: HTMLElement[]): Map<HTMLElement, number> {
    const centers = new Map<HTMLElement, number>();
    for (const target of targets) {
      const rect = target.getBoundingClientRect();
      centers.set(target, rect.left + rect.width / 2);
    }
    return centers;
  }

  function animateRailFocusFades(
    targets: HTMLElement[],
    before: Map<HTMLElement, number>,
    after: Map<HTMLElement, number>,
    viewportCenter: number,
    reach: number,
    reference: Animation | undefined,
    token: number,
  ): void {
    if (!reference) return;
    const focusToken = ++railFocusFadeToken;
    const start = performance.now();
    const apply = (progress: number): void => {
      for (const card of targets) {
        const from = before.get(card);
        const to = after.get(card) ?? from;
        if (from === undefined || to === undefined) continue;
        applyRailFocusFade(card, from + (to - from) * progress - viewportCenter, reach);
      }
    };
    apply(0);
    const tickFocus = (): void => {
      if (focusToken !== railFocusFadeToken || token !== ringAnimationToken) return;
      if (
        reference.playState === 'finished' ||
        reference.playState === 'idle' ||
        (reference.currentTime !== null &&
          Number(reference.currentTime) >= SETTLE_DURATION_MS)
      ) {
        return;
      }
      const progress = reference.effect?.getComputedTiming().progress;
      const eased = typeof progress === 'number' ? progress : 0;
      apply(eased);
      if (performance.now() - start < SETTLE_DURATION_MS + 32) {
        requestAnimationFrame(tickFocus);
      }
    };
    requestAnimationFrame(tickFocus);
  }

  function applyRingLayout(): void {
    railFocusFadeToken += 1;
    const selectedSlot = slots[selectedIndex];
    if (!selectedSlot) return;
    const count = slides.length;
    const metrics = ringMetrics();
    railFocusStep = metrics.step;
    const copiesPerSlide = ghostCopiesPerSlide(metrics, count);
    ensureGhostCopies(count, copiesPerSlide);
    ghostSlots.forEach((ghost) => {
      ghost.el.hidden = true;
    });

    const nextOffsets = slots.map((_, index) =>
      restOffsetForReal(index, selectedIndex, count),
    );
    slotOffsets = nextOffsets;

    if (count > 1) {
      const offsetsBySlide = new Map<number, number[]>();
      for (const offset of missingOffsetsForReal(count, metrics.buffer)) {
        const slideIndex = wrapIndex(selectedIndex + offset, count);
        const offsets = offsetsBySlide.get(slideIndex) ?? [];
        offsets.push(offset);
        offsetsBySlide.set(slideIndex, offsets);
      }
      const usedBySlide = new Map<number, number>();
      for (const ghost of ghostSlots) {
        const offsets = offsetsBySlide.get(ghost.index) ?? [];
        const used = usedBySlide.get(ghost.index) ?? 0;
        const offset = offsets[used];
        if (offset === undefined) continue;
        usedBySlide.set(ghost.index, used + 1);
        ghost.el.hidden = false;
        ghost.offset = offset;
        ghost.el.style.setProperty(
          '--sc-offset-x',
          `${offsetXFor(offset, metrics, state)}px`,
        );
      }
    }
    slots.forEach((slot, index) => {
      const offset = nextOffsets[index] ?? 0;
      slot.style.setProperty(
        '--sc-offset-x',
        `${offsetXFor(offset, metrics, state)}px`,
      );
    });
    track!.style.transform = 'translate3d(0, 0, 0)';
    railResidual = 0;
    updateRailFocusFades();
  }

  // Expanded cards grow upward over the top bar: measure the distance from
  // the collapsed rail top to the host's top edge and pull the expanded root
  // up by that amount (keeping the footer controls anchored below the card).
  function updateExpandedLift(): void {
    const hostTop = shellHost?.getBoundingClientRect().top ?? 0;
    const currentLift = Number.parseFloat(root.style.getPropertyValue('--sc-expanded-lift')) || 0;
    const baselineTop = root.getBoundingClientRect().top + (state === 'expanded' ? currentLift : 0);
    const desiredRaw = getComputedStyle(root).getPropertyValue('--sc-expanded-top').trim();
    const desired = Number.parseFloat(desiredRaw);
    const topInset = Number.isFinite(desired) ? desired : 8;
    const lift = Math.max(0, baselineTop - hostTop - topInset);
    root.style.setProperty('--sc-expanded-lift', `${Math.round(lift)}px`);
  }

  function scrollChatToModeEdge(index: number): void {
    const list = chatLists[index];
    if (!list) return;
    list.scrollTop = chatMode === 'room' ? list.scrollHeight : 0;
  }

  function scrollChatToBottom(index: number): void {
    const list = chatLists[index];
    if (!list) return;
    list.scrollTop = list.scrollHeight;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (chatLists[index] === list) list.scrollTop = list.scrollHeight;
      });
    }
  }

  chatLists.forEach((list) => {
    list?.addEventListener(
      'scroll',
      () => syncChatListScrollability(list),
      { signal, passive: true },
    );
  });

  function syncChatListScrollability(list: HTMLElement | null): void {
    if (!list) return;
    const scrollable = list.scrollHeight > list.clientHeight + 1;
    const scrollableValue = scrollable ? 'true' : 'false';
    if (list.dataset.scrollable !== scrollableValue) {
      list.dataset.scrollable = scrollableValue;
    }
    const atTopValue = !scrollable || list.scrollTop <= 0 ? 'true' : 'false';
    if (list.dataset.atTop !== atTopValue) list.dataset.atTop = atTopValue;
  }

  function syncChatScrollability(): void {
    chatLists.forEach((list) => syncChatListScrollability(list));
  }

  function syncCommentsChrome(index: number): void {
    const slide = slides[index];
    if (!slide) return;
    const label = commentCountLabel(slide.comments.length);
    const toggle = commentsToggle;
    if (toggle && index === selectedIndex) {
      if (toggle.textContent !== label) toggle.textContent = label;
      const ariaLabel = `Story chat: ${label}`;
      if (toggle.getAttribute('aria-label') !== ariaLabel) {
        toggle.setAttribute('aria-label', ariaLabel);
      }
    }
    if (state !== 'expanded' || index !== selectedIndex) return;
    const list = chatLists[index];
    if (list && renderedComments.get(index) !== slide.comments) {
      renderCommentList(list, slide.comments);
      renderedComments.set(index, slide.comments);
    }
    syncChatListScrollability(list);
    if (chatMode === 'room') scrollChatToModeEdge(index);
  }

  function chatAlertFor(index: number): HTMLElement | null {
    return chats[index]?.querySelector<HTMLElement>('[data-carousel-chat-alert]') ?? null;
  }

  function showChatAlert(index: number, message: string): void {
    const alert = chatAlertFor(index);
    if (!alert) return;
    alert.textContent = message;
    alert.hidden = false;
  }

  function clearChatAlert(index: number): void {
    const alert = chatAlertFor(index);
    if (!alert) return;
    alert.textContent = '';
    alert.hidden = true;
  }

  function commentInitial(name: string): string {
    return (name.replace(/^@/, '').trim()[0] || 'Y').toUpperCase();
  }

  function commentFromItem(item: StoryCommentItemLike): CarouselCommentData {
    const fallback = item.repo ? item.repo.slice(0, 12) : 'member';
    const name =
      item.author?.displayName?.trim() ||
      (item.author?.handle ? `@${item.author.handle}` : fallback);
    return {
      id: item.rkey,
      repo: item.repo,
      authorName: name,
      ...(item.author?.handle ? { authorHandle: `@${item.author.handle}` } : {}),
      ...(item.repo ? { authorHref: `/home/${item.repo}` } : {}),
      initial: commentInitial(name),
      avatarSrc: item.author?.avatar && item.repo ? `/avatar/${item.repo}` : undefined,
      tone: commentToneFor(item.repo || name),
      timeLabel: commentTime(item.createdAt),
      text: item.text,
      own: Boolean(viewerDid && item.repo === viewerDid),
    };
  }

  function ensureComments(index: number): Promise<void> {
    const slide = slides[index];
    if (!live || !slide || slide.commentsLoaded) return Promise.resolve();
    const pendingLoad = commentsLoads.get(index);
    if (pendingLoad) return pendingLoad;
    const load = (async () => {
      try {
        const url = `/api/stories/comments?uri=${encodeURIComponent(slide.uri)}&cid=${encodeURIComponent(slide.cid)}`;
        const response = await fetch(url, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          signal,
        });
        if (!response.ok) throw new Error('comments request failed');
        const payload = (await response.json()) as { comments?: unknown };
        if (!Array.isArray(payload.comments) || !payload.comments.every(isStoryComment)) {
          throw new Error('invalid comments response');
        }
        slide.comments = payload.comments.map(commentFromItem);
        slide.commentsLoaded = true;
        const slot = slots[index];
        if (slot) slot.dataset.commentsLoaded = 'true';
        clearChatAlert(index);
        if (state === 'expanded' && selectedIndex === index) {
          syncCommentsChrome(index);
          if (chatOpen) scrollChatToModeEdge(index);
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        showChatAlert(index, COMMENTS_LOAD_ERROR);
      } finally {
        commentsLoads.delete(index);
      }
    })();
    commentsLoads.set(index, load);
    return load;
  }

  let liveReady = false;

  function liveUrlFor(index: number, withChat: boolean): string {
    const slide = slides[index];
    if (!slide) return '/stories';
    const hash = withChat ? slide.chatAnchorId : slide.slideAnchorId;
    return `/stories?story=${encodeURIComponent(slide.key)}&carousel=1#${hash}`;
  }

  function updateLiveUrl(): void {
    if (!live || !liveReady) return;
    const next = state === 'expanded' ? liveUrlFor(selectedIndex, false) : '/stories';
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (current === next) return;
    try {
      window.history.replaceState(window.history.state, '', next);
    } catch {
      // History updates are best-effort.
    }
  }

  function syncLiveState(slide: CarouselSlideData | undefined): void {
    if (!live || !slide) return;
    root.dataset.activeKey = slide.key;
    root.dataset.activeAction = slide.commentAction;
    root.dataset.activeUri = slide.uri;
    root.dataset.activeCid = slide.cid;
    root.dataset.activeChatAnchor = slide.chatAnchorId;
    root.dataset.activeSlideAnchor = slide.slideAnchorId;
    root.dispatchEvent(
      new CustomEvent('story-carousel:active', {
        detail: {
          slideKey: slide.key,
          action: slide.commentAction,
          uri: slide.uri,
          cid: slide.cid,
          chatAnchorId: slide.chatAnchorId,
          slideAnchorId: slide.slideAnchorId,
          chatOpen: state === 'expanded' && chatOpen,
        },
        bubbles: true,
      }),
    );
    updateLiveUrl();
  }

  function dispatchReplyState(
    status: 'pending' | 'sent' | 'failed',
    detail: { text: string; slideKey: string; message?: string },
  ): void {
    root.dispatchEvent(
      new CustomEvent('story-carousel:reply-state', {
        detail: { status, ...detail },
        bubbles: true,
      }),
    );
  }

  async function sendLiveComment(text: string): Promise<void> {
    if (!live || sending) return;
    const index = selectedIndex;
    const slide = slides[index];
    if (!slide) return;
    sending = true;
    const submissionId =
      lastFailedComment &&
      lastFailedComment.slideKey === slide.key &&
      lastFailedComment.text === text
        ? lastFailedComment.submissionId
        : newSubmissionId();
    clearChatAlert(index);
    dispatchReplyState('pending', { text, slideKey: slide.key });
    await ensureComments(index);

    const canonicalBefore = [...slide.comments];
    const optimistic: CarouselCommentData = {
      id: submissionId,
      repo: viewerDid || `pending:${submissionId}`,
      authorName: 'you',
      initial: 'Y',
      tone: 'rose',
      timeLabel: 'now',
      text,
      own: true,
      pending: true,
    };
    slide.comments = [...canonicalBefore, optimistic];
    if (state === 'expanded' && selectedIndex === index) {
      syncCommentsChrome(index);
      if (!chatOpen) setChatOpen(true);
      const list = chatLists[index];
      if (list) list.scrollTop = list.scrollHeight;
    }

    const body = new URLSearchParams();
    body.set('intent', 'comment');
    body.set('storyUri', slide.uri);
    body.set('storyCid', slide.cid);
    body.set('submissionId', submissionId);
    body.set('text', text);

    try {
      await submitMutation({
        action: slide.commentAction,
        body,
        signal,
        timeoutMs: COMMENT_TIMEOUT_MS,
        fallbackError: COMMENT_ERROR,
        validate: isCommentMutationResult,
        success(result) {
          const canonical = commentFromItem(result.item);
          slide.comments = slide.comments
            .filter(
              (comment) =>
                !(comment.pending && comment.id === submissionId) &&
                !(comment.repo === canonical.repo && comment.id === canonical.id),
            )
            .concat(canonical);
          lastFailedComment = null;
          sending = false;
          if (state === 'expanded' && selectedIndex === index) {
            clearChatAlert(index);
            syncCommentsChrome(index);
            const list = chatLists[index];
            if (list) list.scrollTop = list.scrollHeight;
          }
          dispatchReplyState('sent', { text, slideKey: slide.key });
        },
        rollback(error) {
          slide.comments = canonicalBefore;
          lastFailedComment = { slideKey: slide.key, text, submissionId };
          sending = false;
          if (state === 'expanded' && selectedIndex === index) {
            syncCommentsChrome(index);
            showChatAlert(index, COMMENT_ERROR);
          }
          dispatchReplyState('failed', {
            text,
            slideKey: slide.key,
            message: COMMENT_ERROR,
          });
        },
      });
    } catch {
      // rollback above owns the failure path
    }
  }

  function applyChatMode(): void {
    chats.forEach((chat, index) => {
      if (!chat) return;
      chat.dataset.chatMode = chatMode;
      const list = chatLists[index];
      if (list) list.setAttribute('aria-label', chatMode === 'room' ? 'Story chat' : 'Story comments');
      const buttons = chatModeButtons[index] ?? [];
      for (const button of buttons) {
        button.hidden = false;
        button.setAttribute('aria-pressed', chatMode === 'room' ? 'true' : 'false');
        button.title = chatMode === 'room' ? 'Switch to comments' : 'Switch to chat room';
      }
    });
    syncChatScrollability();
  }

  function syncChatAccessibility(): void {
    chats.forEach((chat, index) => {
      if (!chat) return;
      const visible = state === 'expanded' && index === selectedIndex && chatOpen;
      chat.setAttribute('aria-hidden', visible ? 'false' : 'true');
      if (visible) chat.removeAttribute('inert');
      else chat.setAttribute('inert', '');
    });
    if (commentsToggle) {
      commentsToggle.setAttribute('aria-expanded', chatOpen ? 'true' : 'false');
    }
  }

  function setChatOpen(open: boolean): void {
    if (state !== 'expanded') return;
    chatOpen = open;
    if (!open) chatFull = false;
    root.dataset.chatOpen = open ? 'true' : 'false';
    root.dataset.chatFull = chatFull ? 'true' : 'false';
    syncChatAccessibility();
    if (open) {
      void ensureComments(selectedIndex);
      scrollChatToModeEdge(selectedIndex);
      syncChatListScrollability(chatLists[selectedIndex]);
    } else {
      syncChatScrollability();
    }
    if (live) updateLiveUrl();
  }

  function syncStateChrome(): void {
    const slide = slides[selectedIndex];
    root.dataset.state = state;
    root.dataset.selectedIndex = String(selectedIndex);
    root.dataset.chatOpen = chatOpen ? 'true' : 'false';
    root.dataset.chatFull = chatFull ? 'true' : 'false';

    cards.forEach((card, index) => {
      const current = index === selectedIndex;
      const active = state === 'expanded' && current;
      if (current) card.dataset.current = 'true';
      else delete card.dataset.current;
      if (current && state === 'collapsed') {
        card.dataset.focusRevealed = 'true';
      } else if (!current) {
        delete card.dataset.focusRevealed;
      }
      if (active) {
        card.dataset.active = 'true';
        card.tabIndex = -1;
      } else {
        delete card.dataset.active;
        if (index === selectedIndex) card.tabIndex = -1;
        else card.removeAttribute('tabindex');
      }
      const trigger = triggers[index];
      if (trigger) {
        if (active) {
          trigger.setAttribute('aria-hidden', 'true');
          trigger.setAttribute('tabindex', '-1');
        } else {
          trigger.removeAttribute('aria-hidden');
          trigger.removeAttribute('tabindex');
        }
      }
      const close = closeButtons[index];
      if (close) {
        if (active) close.removeAttribute('tabindex');
        else close.setAttribute('tabindex', '-1');
      }
    });

    if (metaHandle && slide) metaHandle.textContent = slide.authorHandle;
    if (live) syncLiveState(slide);
    syncCommentsChrome(selectedIndex);
    syncChatAccessibility();

    dots.forEach((dot) => {
      const idx = Number(dot.dataset.carouselIndex);
      if (idx === selectedIndex) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
  }

  function emitStateChange(): void {
    if (!live) return;
    root.dispatchEvent(
      new CustomEvent('story-carousel:state-change', {
        detail: {
          state,
          selectedIndex,
          slideKey: slides[selectedIndex]?.key ?? '',
          chatOpen,
          chatFull,
        },
        bubbles: true,
      }),
    );
    if (state === 'expanded') void ensureComments(selectedIndex);
  }

  function animateCollapsedRing(delta: number): void {
    const metrics = ringMetrics();
    const copiesPerSlide = ghostCopiesPerSlide(metrics, slides.length);
    ensureGhostCopies(slides.length, copiesPerSlide);
    const activeGhosts = ghostSlots.filter((ghost) => !ghost.el.hidden);
    const visualSlots = [...slots, ...activeGhosts.map((ghost) => ghost.el)];
    const focusTargets = [...cards, ...activeGhosts.map((ghost) => ghost.card)];
    const focusBefore = captureFocusCenters(focusTargets);
    const focusCenter = viewportCenterX();
    const beforeLefts = visualSlots.map((slot) => slot.getBoundingClientRect().left);
    const oldRealOffsets = [...slotOffsets];
    const oldGhostOffsets = activeGhosts.map((ghost) => ghost.offset);

    applyCollapsedShift(oldRealOffsets, oldGhostOffsets, delta, metrics, activeGhosts);
    const afterLefts = visualSlots.map((slot) => slot.getBoundingClientRect().left);
    const focusAfter = captureFocusCenters(focusTargets);
    const focusReach = railFocusReach(currentFocusStep());

    const token = ringAnimationToken;
    let remaining = visualSlots.length;
    const finishOne = (): void => {
      if (token !== ringAnimationToken) return;
      remaining -= 1;
      if (remaining > 0) return;
      applyRingLayout();
    };

    const focusAnimations: Animation[] = [];
    visualSlots.forEach((slot, index) => {
      const before = beforeLefts[index];
      const after = afterLefts[index];
      if (before === undefined || after === undefined) {
        finishOne();
        return;
      }
      const dx = before - after;
      if (Math.abs(dx) < 0.5) {
        finishOne();
        return;
      }
      const x = Number.parseFloat(slot.style.getPropertyValue('--sc-offset-x')) || 0;
      const animation = slot.animate(
        [
          { transform: `translate3d(${x + dx}px, 0, 0)` },
          { transform: `translate3d(${x}px, 0, 0)` },
        ],
        { duration: SETTLE_DURATION_MS, easing: SETTLE_EASING, fill: 'none' },
      );
      animations.push(animation);
      focusAnimations.push(animation);
      animation.addEventListener('finish', finishOne, { once: true });
    });
    animateRailFocusFades(
      focusTargets,
      focusBefore,
      focusAfter,
      focusCenter,
      focusReach,
      focusAnimations[0],
      token,
    );
  }

  function setFocusDirection(delta: number): void {
    if (!delta) return;
    root.dataset.focusDirection = delta > 0 ? 'ltr' : 'rtl';
  }

  function applyState(
    nextState: 'collapsed' | 'expanded',
    nextIndex: number,
    options: {
      animate?: boolean;
      openChat?: boolean;
      fullChat?: boolean;
      restoreFocus?: boolean;
      ringDelta?: number;
    } = {},
  ): void {
    const animate = options.animate === true && !prefersReducedMotion();
    const hadAnimations = hasRunningAnimations();
    stopRailMomentum();
    cancelExpandedMotion();
    cancelVerticalMotion();
    cancelAnimations();
    if (hadAnimations) {
      resetDragVisuals();
      applyRingLayout();
    }
    const targetIndex = clampIndex(nextIndex, slides.length);
    const ringDelta = options.ringDelta ?? 0;
    setFocusDirection(
      ringDelta !== 0
        ? ringDelta
        : targetIndex === selectedIndex
          ? 0
          : restOffsetForReal(targetIndex, selectedIndex, slides.length),
    );

    if (
      animate &&
      state === 'collapsed' &&
      nextState === 'collapsed' &&
      slides.length > 1 &&
      Math.abs(ringDelta) === 1
    ) {
      state = nextState;
      selectedIndex = targetIndex;
      chatOpen = false;
      chatFull = false;
      syncStateChrome();
      emitStateChange();
      animateCollapsedRing(ringDelta);
      return;
    }

    if (
      animate &&
      state === 'expanded' &&
      nextState === 'expanded' &&
      slides.length > 1 &&
      Math.abs(ringDelta) === 1
    ) {
      const oldMetrics = ringMetrics();
      const copiesPerSlide = ghostCopiesPerSlide(oldMetrics, slides.length);
      ensureGhostCopies(slides.length, copiesPerSlide);
      const activeGhosts = ghostSlots.filter((ghost) => !ghost.el.hidden);
      const focusTargets = [...cards, ...activeGhosts.map((ghost) => ghost.card)];
      const focusBefore = captureFocusCenters(focusTargets);
      const focusCenter = viewportCenterX();
      const beforeCards = cards.map((card) => card.getBoundingClientRect());
      const beforeGhosts = activeGhosts.map((ghost) => ({
        el: ghost.el,
        rect: ghost.el.getBoundingClientRect(),
      }));
      const oldRealOffsets = [...slotOffsets];
      const oldGhostOffsets = activeGhosts.map((ghost) => ghost.offset);

      const nextChatOpen = options.openChat ?? chatOpen;
      const nextChatFull =
        options.fullChat !== undefined
          ? options.fullChat && nextChatOpen
          : chatFull && nextChatOpen;
      state = nextState;
      selectedIndex = targetIndex;
      chatOpen = nextChatOpen;
      chatFull = nextChatFull;
      root.classList.add('is-expanded-handoff');
      syncStateChrome();
      emitStateChange();
      if (chatOpen) scrollChatToModeEdge(targetIndex);

      const metrics = ringMetrics();
      slots.forEach((slot, index) => {
        const offset = (oldRealOffsets[index] ?? 0) - ringDelta;
        slotOffsets[index] = offset;
        slot.style.setProperty(
          '--sc-offset-x',
          `${offsetXFor(offset, metrics, 'expanded')}px`,
        );
      });
      activeGhosts.forEach((ghost, index) => {
        const offset = (oldGhostOffsets[index] ?? ghost.offset) - ringDelta;
        ghost.offset = offset;
        ghost.el.style.setProperty(
          '--sc-offset-x',
          `${offsetXFor(offset, metrics, 'expanded')}px`,
        );
      });
      track!.style.transform = 'translate3d(0, 0, 0)';
      railResidual = 0;

      const afterCards = cards.map((card) => card.getBoundingClientRect());
      const clip = viewport?.getBoundingClientRect() ?? null;
      const focusAfter = captureFocusCenters(focusTargets);
      const focusReach = railFocusReach(currentFocusStep());
      const token = ringAnimationToken;
      let remaining = cards.length + activeGhosts.length;
      const finishOne = (): void => {
        if (token !== ringAnimationToken) return;
        remaining -= 1;
        if (remaining > 0) return;
        root.classList.remove('is-expanded-handoff');
        applyRingLayout();
      };

      const ghostSpecs = activeGhosts
        .map((ghost, index) => {
          const before = beforeGhosts[index]?.rect;
          const afterRect = ghost.el.getBoundingClientRect();
          const after = afterRect.left;
          if (!before || Math.abs(before.left - after) < 0.5) {
            finishOne();
            return null;
          }
          if (isOutsideHorizontalClip(before, afterRect, clip)) {
            finishOne();
            return null;
          }
          return { ghost, before: before.left, after };
        })
        .filter((spec): spec is NonNullable<typeof spec> => spec !== null);

      const cardSpecs: FlipCardSpec[] = [];
      cards.forEach((card, index) => {
        const before = beforeCards[index];
        const after = afterCards[index];
        if (!before || !after || after.width <= 0 || after.height <= 0) {
          finishOne();
          return;
        }
        const dx = before.left - after.left;
        const dy = before.top - after.top;
        const sx = before.width / after.width;
        const sy = before.height / after.height;
        if (
          Math.abs(dx) < 0.5 &&
          Math.abs(dy) < 0.5 &&
          Math.abs(sx - 1) < 0.005 &&
          Math.abs(sy - 1) < 0.005
        ) {
          finishOne();
          return;
        }
        if (isOutsideHorizontalClip(before, after, clip)) {
          finishOne();
          return;
        }
        const useGeometry = Math.abs(sx - sy) > 0.01;
        cardSpecs.push({
          card,
          before,
          after,
          dx,
          dy,
          sx,
          sy,
          useGeometry,
          geometryDx: dx,
          geometryDy: dy,
        });
      });
      resolveGeometryFlipOffsets(cardSpecs);

      const focusAnimations: Animation[] = [];
      ghostSpecs.forEach(({ ghost, before, after }) => {
        const x = Number.parseFloat(ghost.el.style.getPropertyValue('--sc-offset-x')) || 0;
        const dx = before - after;
        const animation = ghost.el.animate(
          [
            { transform: `translate3d(${x + dx}px, 0, 0)` },
            { transform: `translate3d(${x}px, 0, 0)` },
          ],
          { duration: SETTLE_DURATION_MS, easing: SETTLE_EASING, fill: 'none' },
        );
        animations.push(animation);
        focusAnimations.push(animation);
        animation.addEventListener('finish', finishOne, { once: true });
      });

      cardSpecs.forEach(({ card, before, after, dx, dy, sx, sy, useGeometry, geometryDx, geometryDy }) => {
        const animation = useGeometry
          ? card.animate(
              [
                {
                  width: `${before.width}px`,
                  height: `${before.height}px`,
                  transform: `translate(${geometryDx}px, ${geometryDy}px)`,
                },
                {
                  width: `${after.width}px`,
                  height: `${after.height}px`,
                  transform: 'translate(0px, 0px)',
                },
              ],
              { duration: SETTLE_DURATION_MS, easing: SETTLE_EASING, fill: 'none' },
            )
          : card.animate(
              [
                { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
                { transform: 'translate(0px, 0px) scale(1, 1)' },
              ],
              { duration: SETTLE_DURATION_MS, easing: SETTLE_EASING, fill: 'none' },
            );
        animations.push(animation);
        focusAnimations.push(animation);
        animation.addEventListener('finish', finishOne, { once: true });
      });

      // Drive each card's placeholder wipe from its animated center distance,
      // matching the collapsed rail's physical focus transition.
      animateRailFocusFades(
        focusTargets,
        focusBefore,
        focusAfter,
        focusCenter,
        focusReach,
        focusAnimations[0],
        token,
      );
      return;
    }

    const beforeCards = animate ? cards.map((card) => card.getBoundingClientRect()) : null;
    const beforeOffsets = animate ? [...slotOffsets] : null;
    const beforeGhosts = animate
      ? ghostSlots
          .filter((ghost) => !ghost.el.hidden)
          .map((ghost) => ({
            el: ghost.el,
            index: ghost.index,
            rect: ghost.el.getBoundingClientRect(),
          }))
      : null;

    // A pull-down dismiss leaves the active card translated under the
    // pointer. Keep that box for the FLIP start, then clear the drag visuals
    // so the settled layout is measured cleanly.
    if (animate) resetDragVisuals();
    root.dataset.chatFull = 'false';

    if (nextState === 'expanded') updateExpandedLift();
    state = nextState;
    selectedIndex = targetIndex;
    if (state === 'collapsed') {
      chatOpen = false;
      chatFull = false;
    } else {
      if (options.openChat !== undefined) chatOpen = options.openChat;
      if (options.fullChat !== undefined) chatFull = options.fullChat && chatOpen;
      else if (!chatOpen) chatFull = false;
    }

    syncStateChrome();
    applyRingLayout();
    emitStateChange();

    if (!animate || !beforeCards || !beforeOffsets) return;

    const token = ringAnimationToken;
    let pendingSettle = 0;
    const settleOne = (): void => {
      if (token !== ringAnimationToken) return;
      pendingSettle -= 1;
      if (pendingSettle <= 0) applyRingLayout();
    };

    const clip = viewport?.getBoundingClientRect() ?? null;
    const ghostSpecs = beforeGhosts
      ? ghostSlots
          .filter((ghost) => !ghost.el.hidden)
          .map((ghost) => {
            const before = beforeGhosts.find((entry) => entry.el === ghost.el);
            if (!before || before.index !== ghost.index) return null;
            const afterRect = ghost.el.getBoundingClientRect();
            if (isOutsideHorizontalClip(before.rect, afterRect, clip)) return null;
            const dx = before.rect.left - afterRect.left;
            if (Math.abs(dx) < 0.5) return null;
            return { ghost, dx };
          })
          .filter((spec): spec is NonNullable<typeof spec> => spec !== null)
      : [];

    const afterCards = cards.map((card) => card.getBoundingClientRect());
    const cardSpecs: FlipCardSpec[] = [];
    cards.forEach((card, index) => {
      const before = beforeCards[index];
      const after = afterCards[index];
      if (!before || !after) return;
      if (after.width <= 0 || after.height <= 0) return;
      // Cards whose cyclic slot wrapped to the far side are offscreen at both
      // ends; snapping them avoids a visible cross-screen FLIP streak.
      if (Math.abs((slotOffsets[index] ?? 0) - (beforeOffsets[index] ?? 0)) > 1) return;
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      const sx = before.width / after.width;
      const sy = before.height / after.height;
      if (
        Math.abs(dx) < 0.5 &&
        Math.abs(dy) < 0.5 &&
        Math.abs(sx - 1) < 0.005 &&
        Math.abs(sy - 1) < 0.005
      ) {
        return;
      }
      if (isOutsideHorizontalClip(before, after, clip)) return;
      const useGeometry = Math.abs(sx - sy) > 0.01;
      cardSpecs.push({
        card,
        before,
        after,
        dx,
        dy,
        sx,
        sy,
        useGeometry,
        geometryDx: dx,
        geometryDy: dy,
      });
    });
    resolveGeometryFlipOffsets(cardSpecs);

    ghostSpecs.forEach(({ ghost, dx }) => {
      const x = Number.parseFloat(ghost.el.style.getPropertyValue('--sc-offset-x')) || 0;
      const animation = ghost.el.animate(
        [
          { transform: `translate3d(${x + dx}px, 0, 0)` },
          { transform: `translate3d(${x}px, 0, 0)` },
        ],
        { duration: SETTLE_DURATION_MS, easing: SETTLE_EASING, fill: 'none' },
      );
      animations.push(animation);
      pendingSettle += 1;
      animation.addEventListener('finish', settleOne, { once: true });
    });

    cardSpecs.forEach(({ card, before, after, dx, dy, sx, sy, useGeometry, geometryDx, geometryDy }) => {
      const animation = useGeometry
        ? card.animate(
            [
              {
                width: `${before.width}px`,
                height: `${before.height}px`,
                transform: `translate(${geometryDx}px, ${geometryDy}px)`,
              },
              {
                width: `${after.width}px`,
                height: `${after.height}px`,
                transform: 'translate(0px, 0px)',
              },
            ],
            { duration: SETTLE_DURATION_MS, easing: SETTLE_EASING, fill: 'none' },
          )
        : card.animate(
            [
              { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
              { transform: 'translate(0px, 0px) scale(1, 1)' },
            ],
            { duration: SETTLE_DURATION_MS, easing: SETTLE_EASING, fill: 'none' },
          );
      animations.push(animation);
      pendingSettle += 1;
      animation.addEventListener('finish', settleOne, { once: true });
    });
  }

  function expand(index: number, options: { openChat?: boolean } = {}): void {
    const target = clampIndex(index, slides.length);
    if (state === 'expanded' && target === selectedIndex) {
      if (options.openChat) setChatOpen(true);
      return;
    }
    applyState('expanded', target, {
      animate: true,
      openChat: options.openChat ?? false,
      fullChat: false,
    });
    if (root.contains(document.activeElement)) {
      closeButtons[selectedIndex]?.focus({ preventScroll: true });
    }
  }

  function collapse(): void {
    if (state !== 'expanded') return;
    const hadFocus = root.contains(document.activeElement);
    applyState('collapsed', selectedIndex, { animate: true });
    if (hadFocus) triggers[selectedIndex]?.focus({ preventScroll: true });
  }

  function indexForDelta(delta: number): number | null {
    if (slides.length <= 1) return null;
    const raw = selectedIndex + delta;
    if (slides.length === 2) {
      return raw >= 0 && raw < slides.length ? raw : null;
    }
    return wrapIndex(raw);
  }

  function step(delta: number): void {
    const next = indexForDelta(delta);
    if (next === null || next === selectedIndex) return;
    if (state === 'expanded') {
      applyState('expanded', next, { animate: true, openChat: chatOpen, ringDelta: delta });
    } else {
      applyState('collapsed', next, { animate: true, ringDelta: delta });
    }
  }

  function select(index: number): void {
    if (slides.length <= 1) return;
    const target = wrapIndex(index);
    if (target === selectedIndex) return;
    if (state === 'expanded') {
      const count = slides.length;
      let delta = (target - selectedIndex) % count;
      if (delta > count / 2) delta -= count;
      else if (delta < -count / 2) delta += count;
      applyState('expanded', target, { animate: true, openChat: chatOpen, ringDelta: delta });
    } else {
      const count = slides.length;
      let delta = (target - selectedIndex) % count;
      if (delta > count / 2) delta -= count;
      else if (delta < -count / 2) delta += count;
      applyState('collapsed', target, { animate: true, ringDelta: delta });
    }
  }

  function clonePreviewChrome(source: Element | null): HTMLElement | null {
    if (!source) return null;
    const clone = source.cloneNode(true) as HTMLElement;
    clone.removeAttribute('id');
    clone.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
    clone.querySelectorAll('a, button, input, select, textarea').forEach((node) => {
      node.removeAttribute('href');
      node.setAttribute('tabindex', '-1');
      node.setAttribute('aria-hidden', 'true');
    });
    return clone;
  }

  function createExpandPreview(
    card: HTMLElement,
    geom: RailDragGeometry,
  ): ExpandPreviewLayers | null {
    const overlay = document.createElement('div');
    overlay.className = 'story-carousel__card story-carousel__drag-preview';
    overlay.setAttribute('aria-hidden', 'true');
    for (const attr of Array.from(card.attributes)) {
      if (attr.name.startsWith('data-astro-cid')) {
        overlay.setAttribute(attr.name, attr.value);
      }
    }
    for (const name of ['data-current', 'data-active']) {
      const value = card.getAttribute(name);
      if (value !== null) overlay.setAttribute(name, value);
    }
    overlay.dataset.focusRevealed = 'true';

    // Hidden marker nodes preserve :has() state selectors used by the cloned
    // chrome without painting or affecting layout.
    const markerImage = document.createElement('span');
    markerImage.className = 'story-carousel__image is-image-ready';
    markerImage.hidden = true;
    markerImage.style.display = 'none';
    overlay.appendChild(markerImage);
    const sourceChat = card.querySelector<HTMLElement>('.story-carousel__chat');
    const markerChat = document.createElement('span');
    markerChat.className = 'story-carousel__chat';
    markerChat.dataset.chatMode = sourceChat?.dataset.chatMode || 'comments';
    markerChat.hidden = true;
    markerChat.style.display = 'none';
    overlay.appendChild(markerChat);

    const makeLayer = (selector: string, zIndex: number): HTMLElement | null => {
      const clone = clonePreviewChrome(card.querySelector(selector));
      if (!clone) return null;
      const layer = document.createElement('div');
      layer.className = 'story-carousel__drag-preview-layer';
      layer.style.zIndex = String(zIndex);
      layer.appendChild(clone);
      overlay.appendChild(layer);
      return layer;
    };

    const authorLayer = makeLayer('.story-carousel__author', 4);
    const captionLayer = makeLayer('.story-carousel__caption', 2);
    const timeLayer = makeLayer('.story-carousel__time-pill', 3);
    const closeLayer = makeLayer('.story-carousel__close', 6);
    const chatModeLayer = makeLayer('.story-carousel__chat-mode', 3);
    root.appendChild(overlay);
    const baseRadius = Number.parseFloat(getComputedStyle(card).borderRadius) || 27;

    if (controlsEl) {
      setStyleIfChanged(controlsEl, 'width', `${geom.E.width}px`);
    }
    const progressEl =
      controlsEl?.querySelector<HTMLElement>('.story-carousel__progress') ?? null;
    const progressLineEl =
      controlsEl?.querySelector<HTMLElement>('.story-carousel__progress-line') ?? null;
    const pipEls = Array.from(
      controlsEl?.querySelectorAll<HTMLElement>('.story-carousel__pip') ?? [],
    );
    const progressFixedWidth = progressEl
      ? progressEl.getBoundingClientRect().width
      : geom.E.width;

    const hiddenSlotIndices = new Set<number>();
    const hiddenGhosts = new Set<HTMLElement>();
    const clip = viewport!.getBoundingClientRect();
    const half = (clip.right - clip.left) / 2;
    const cardHalf = geom.S.width / 2 + 80;
    const collapsedStep = geom.railWidth + geom.gap;
    const expandedBase = (geom.E.width + geom.railWidth) / 2 + geom.gap;
    const isOutsideAcrossDrag = (offset: number): boolean => {
      if (offset === 0) return false;
      const collapsedX = offset * collapsedStep;
      const expandedX =
        Math.sign(offset) * (expandedBase + (Math.abs(offset) - 1) * collapsedStep);
      const left0 = collapsedX - cardHalf;
      const right0 = collapsedX + cardHalf;
      const left1 = expandedX - cardHalf;
      const right1 = expandedX + cardHalf;
      return (
        (right0 <= -half && right1 <= -half) ||
        (left0 >= half && left1 >= half)
      );
    };
    slotOffsets.forEach((offset, index) => {
      if (index === selectedIndex) return;
      if (isOutsideAcrossDrag(offset)) hiddenSlotIndices.add(index);
    });
    ghostSlots.forEach((ghost) => {
      if (!ghost.el.hidden && isOutsideAcrossDrag(ghost.offset)) {
        hiddenGhosts.add(ghost.el);
      }
    });

    return {
      overlay,
      baseRadius,
      authorLayer,
      captionLayer,
      timeLayer,
      closeLayer,
      chatModeLayer,
      hiddenSlotIndices,
      hiddenGhosts,
      progressLineEl,
      pipEls,
      progressFixedWidth,
    };
  }

  function enterExpandPreview(
    card: HTMLElement,
    geom: RailDragGeometry,
  ): ExpandPreviewLayers | null {
    let preview = expandPreview ?? createExpandPreview(card, geom);
    if (!preview) return null;
    expandPreview = preview;
    expandPreviewActive = true;
    setClassIfChanged(root, 'is-expand-preview', true);
    return preview;
  }

  function exitExpandPreview(): void {
    if (expandPreview) {
      expandPreview.overlay.remove();
      expandPreview = null;
    }
    if (!expandPreviewActive) return;
    expandPreviewActive = false;
    const card = cards[selectedIndex];
    if (card) {
      clearStyleIfSet(card, 'border-radius');
      clearStyleIfSet(card, 'transform');
    }
    if (controlsEl) clearStyleIfSet(controlsEl, 'transform');
    if (activeHandleEl) clearStyleIfSet(activeHandleEl, 'transform');
    if (commentsToggle) clearStyleIfSet(commentsToggle, 'transform');
    const pips = controlsEl?.querySelectorAll<HTMLElement>('.story-carousel__pip');
    pips?.forEach((pip) => clearStyleIfSet(pip, 'transform'));
    const line = controlsEl?.querySelector<HTMLElement>('.story-carousel__progress-line');
    if (line) clearStyleIfSet(line, 'transform');
    setClassIfChanged(root, 'is-expand-preview', false);
  }

  function resetDragVisuals(): void {
    stopRailMomentum();
    exitExpandPreview();
    clearHorizontalDragChrome();
    railResidual = 0;
    track!.style.transform = 'translate3d(0, 0, 0)';
    for (const card of cards) {
      cardFocusCache.delete(card);
      if (card.dataset.dragLayer) delete card.dataset.dragLayer;
      clearStyleIfSet(card, 'transform-origin');
      clearStyleIfSet(card, '--sc-chat-drag');
      clearStyleIfSet(card, '--sc-rail-chat-p');
      clearStyleIfSet(card, '--sc-chat-reveal');
      clearStyleIfSet(card, '--sc-card-focus-p');
      clearStyleIfSet(card, '--sc-card-chat-p');
      clearStyleIfSet(card, '--sc-chat-full-p');
      clearStyleIfSet(card, '--sc-rail-drag-p');
      clearStyleIfSet(card, 'border-radius');
      clearStyleIfSet(card, 'transform');
      clearStyleIfSet(card, 'width');
      clearStyleIfSet(card, 'height');
      clearStyleIfSet(card, 'opacity');
      clearStyleIfSet(card, 'filter');
      clearStyleIfSet(card, 'top');
      clearStyleIfSet(card, 'left');
      clearStyleIfSet(card, 'right');
      clearStyleIfSet(card, 'bottom');
      card.classList.remove('is-gesturing');
    }
    for (const ghost of ghostSlots) {
      cardFocusCache.delete(ghost.card);
      clearStyleIfSet(ghost.card, '--sc-rail-drag-p');
      clearStyleIfSet(ghost.el, 'height');
      clearStyleIfSet(ghost.el, 'transform');
    }
    for (const slot of slots) {
      clearStyleIfSet(slot, 'height');
      clearStyleIfSet(slot, 'transform');
    }
    if (activeHandleEl) clearStyleIfSet(activeHandleEl, '--sc-rail-drag-p');
    if (shellMorphDock) {
      clearStyleIfSet(shellMorphDock, '--sc-dock-delta');
      clearStyleIfSet(shellMorphDock, '--sc-dock-scale-min');
      clearStyleIfSet(shellMorphDock, '--sc-dock-scale-span');
    }
    for (const el of shellDockEls) clearStyleIfSet(el, '--sc-rail-drag-p');
    for (const surface of surfaces) {
      if (surface) clearStyleIfSet(surface, 'transform');
    }
    for (const chat of chats) {
      if (!chat) continue;
      clearStyleIfSet(chat, 'padding');
      clearStyleIfSet(chat, 'opacity');
      clearStyleIfSet(chat, 'height');
    }
    if (controlsEl) {
      clearStyleIfSet(controlsEl, 'width');
      clearStyleIfSet(controlsEl, 'opacity');
      clearStyleIfSet(controlsEl, 'transform');
      clearStyleIfSet(controlsEl, '--sc-full-chat-controls-lift');
    }
    clearStyleIfSet(root, 'margin-top');
    clearStyleIfSet(root, '--sc-rail-drag-p');
    clearStyleIfSet(root, '--sc-rail-drag-slot-h');
    clearStyleIfSet(root, '--sc-active-w');
    clearStyleIfSet(root, '--sc-chat-full-p');
    clearStyleIfSet(root, '--sc-full-chat-controls-lift');
    if (shellHost) clearStyleIfSet(shellHost, '--sc-rail-drag-p');
    root.classList.remove('is-gesturing');
    root.classList.remove('is-dismissing');
    root.classList.remove('is-rail-dragging');
    root.classList.remove('is-expanded-dragging');
    root.classList.remove('is-expanded-handoff');
    root.classList.remove('is-chat-full-dragging');
    root.dataset.chatFull = chatFull ? 'true' : 'false';
  }

  // Continuous collapsed-rail scrolling: translate the whole ring with the
  // pointer/scroll offset and re-center on the nearest card as it crosses the
  // midpoint. Pointer releases keep the residual offset and coast with
  // momentum instead of snapping to a notch.
  function railScrollTarget(startIndex: number, px: number): {
    targetIndex: number;
    residual: number;
    notchPx: number;
  } {
    const step = currentRailStep();
    const count = slides.length;
    if (count <= 0) {
      return { targetIndex: startIndex, residual: px * 0.35, notchPx: 0 };
    }
    const rawK = Math.round(-px / step);
    let k = rawK;
    let clamped = false;
    if (count <= 2) {
      const minK = -startIndex;
      const maxK = count - 1 - startIndex;
      const clampedK = Math.max(minK, Math.min(maxK, k));
      clamped = clampedK !== k;
      k = clampedK;
    }
    const targetIndex = count <= 2 ? startIndex + k : wrapIndex(startIndex + k, count);
    const rawResidual = px + k * step;
    return {
      targetIndex,
      residual: clamped ? rawResidual * 0.35 : rawResidual,
      notchPx: -k * step,
    };
  }

  function applyCollapsedRailResidual(residual: number): void {
    if (state !== 'collapsed') return;
    railResidual = residual;
    track!.style.transform = `translate3d(${residual}px, 0, 0)`;
    updateRailFocusFades();
  }

  function applyCollapsedRailDrag(startIndex: number, px: number): void {
    if (state !== 'collapsed') return;
    const { targetIndex, residual } = railScrollTarget(startIndex, px);
    if (targetIndex !== selectedIndex) {
      selectedIndex = targetIndex;
      chatOpen = false;
      chatFull = false;
      syncStateChrome();
      applyRingLayout();
    }
    applyCollapsedRailResidual(residual);
  }

  function measureExpandedPhysicsGeometry(): ExpandedPhysicsGeometry | null {
    if (state !== 'expanded') return null;
    const active = cards[selectedIndex];
    const sibling = cards.find((_, index) => index !== selectedIndex);
    if (!active || !sibling) return null;
    const trackStyle = getComputedStyle(track!);
    const gap =
      Number.parseFloat(trackStyle.columnGap || trackStyle.gap || '') || 0;
    const activeWidth = active.offsetWidth;
    const railWidth = sibling.offsetWidth;
    const activeHeight = active.offsetHeight;
    const railHeight = sibling.offsetHeight;
    if (activeWidth <= 0 || railWidth <= 0 || activeHeight <= 0 || railHeight <= 0) {
      return null;
    }
    const rootRect = root.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const rootStyle = getComputedStyle(root);
    const parseRadius = (value: string, fallback: number): number => {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) ? parsed : fallback;
    };
    return {
      activeWidth,
      railWidth,
      activeHeight,
      railHeight,
      gap,
      base: Math.max(1, (activeWidth + railWidth) / 2 + gap),
      step: Math.max(1, railWidth + gap),
      bottom: activeRect.bottom - rootRect.top,
      viewportWidth: viewport?.clientWidth || root.clientWidth || 0,
      cardRadius: parseRadius(rootStyle.getPropertyValue('--sc-card-radius'), 27),
      cardRadiusFocused: parseRadius(
        rootStyle.getPropertyValue('--sc-card-radius-focused'),
        30,
      ),
      fullChat: chatFull,
    };
  }

  function clearExpandedCardStyles(card: HTMLElement): void {
    for (const property of [
      'width',
      'height',
      'opacity',
      'filter',
      'transform',
      'transform-origin',
      'border-radius',
      'top',
      'left',
      'right',
      'bottom',
    ]) {
      clearStyleIfSet(card, property);
    }
  }

  function setDragFlag(el: HTMLElement, name: string, on: boolean): void {
    if (on) {
      if (el.dataset[name] !== 'true') el.dataset[name] = 'true';
    } else if (el.dataset[name]) {
      delete el.dataset[name];
    }
  }

  function clearExpandedDragState(card: HTMLElement): void {
    if (card.dataset.dragChat) delete card.dataset.dragChat;
    if (card.dataset.dragVisible) delete card.dataset.dragVisible;
    if (card.dataset.dragLayer) delete card.dataset.dragLayer;
  }

  function clearHorizontalDragChrome(): void {
    for (const layer of activeHorizontalDragChrome) layer.el.remove();
    activeHorizontalDragChrome.clear();
    horizontalDragChrome = new WeakMap<HTMLElement, HorizontalDragChrome>();
  }

  function clearExpandedPhysicsOverrides(): void {
    clearHorizontalDragChrome();
    for (const card of cards) {
      clearExpandedCardStyles(card);
      clearExpandedDragState(card);
      cardFocusCache.delete(card);
    }
    for (const slot of slots) {
      culledExpandedSlots.delete(slot);
      if (slot.dataset.dragVisible) delete slot.dataset.dragVisible;
    }
    for (const ghost of ghostSlots) {
      clearExpandedCardStyles(ghost.card);
      clearExpandedDragState(ghost.card);
      cardFocusCache.delete(ghost.card);
      culledExpandedSlots.delete(ghost.el);
      if (ghost.el.dataset.dragVisible) delete ghost.el.dataset.dragVisible;
    }
    root.classList.remove('is-expanded-dragging');
  }

  function resetExpandedPhysicsState(): void {
    clearExpandedPhysicsOverrides();
    expandedResidual = 0;
    expandedPhysicsGeom = null;
  }

  function expandedPhysicsRingMetrics(geom: ExpandedPhysicsGeometry): RingMetrics {
    const halfReach = (geom.viewportWidth + geom.railWidth) / 2;
    let maxVisible = 0;
    if (slides.length > 1) {
      for (let offset = 1; offset <= slides.length + 2; offset += 1) {
        const distance = geom.base + (offset - 1) * geom.step;
        if (distance < halfReach - 0.5) maxVisible = offset;
        else break;
      }
      maxVisible = Math.max(1, maxVisible);
    }
    return {
      activeWidth: geom.activeWidth,
      railWidth: geom.railWidth,
      gap: geom.gap,
      step: geom.step,
      maxVisible,
      buffer: maxVisible + 1,
    };
  }

  // Lightweight midpoint rebase: updates logical selection attrs and ring
  // offsets from the cached drag geometry without forcing layout or rebuilding
  // comment lists mid-gesture. Full chrome/accessibility sync happens on settle.
  function syncExpandedDragSelection(nextIndex: number): void {
    if (nextIndex === selectedIndex) return;
    selectedIndex = nextIndex;
    root.dataset.selectedIndex = String(nextIndex);
    cards.forEach((card, index) => {
      const current = index === nextIndex;
      if (current) card.dataset.current = 'true';
      else delete card.dataset.current;
      if (current) card.dataset.active = 'true';
      else delete card.dataset.active;
    });
    const slide = slides[nextIndex];
    if (slide) {
      if (metaHandle) metaHandle.textContent = slide.authorHandle;
      if (commentsToggle) {
        const label = commentCountLabel(slide.comments.length);
        if (commentsToggle.textContent !== label) commentsToggle.textContent = label;
        commentsToggle.setAttribute('aria-label', `Story chat: ${label}`);
      }
    }
    dots.forEach((dot) => {
      if (Number(dot.dataset.carouselIndex) === nextIndex) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
  }

  function cloneHorizontalDragChrome(source: HTMLElement | null): HTMLElement | null {
    if (!source) return null;
    const clone = source.cloneNode(true) as HTMLElement;
    clone.removeAttribute('id');
    clone.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
    clone.querySelectorAll('a, button, input, select, textarea').forEach((node) => {
      node.removeAttribute('href');
      node.removeAttribute('tabindex');
      node.setAttribute('tabindex', '-1');
      node.setAttribute('aria-hidden', 'true');
    });
    clone
      .querySelectorAll('[data-carousel-open],[data-carousel-close],[data-carousel-chat-alert]')
      .forEach((node) => {
        node.removeAttribute('data-carousel-open');
        node.removeAttribute('data-carousel-close');
        node.removeAttribute('data-carousel-chat-alert');
      });
    clone.setAttribute('aria-hidden', 'true');
    return clone;
  }

  function ensureHorizontalDragChrome(
    card: HTMLElement,
    slot: HTMLElement,
  ): HorizontalDragChrome {
    const existing = horizontalDragChrome.get(card);
    if (existing) return existing;
    const el = document.createElement('div');
    el.className = 'story-carousel__card story-carousel__drag-chrome';
    el.setAttribute('aria-hidden', 'true');
    for (const attr of Array.from(card.attributes)) {
      if (attr.name.startsWith('data-astro-cid-')) {
        el.setAttribute(attr.name, attr.value);
      }
    }
    const copyScopeAttrs = (target: HTMLElement, source: Element | null): void => {
      if (!source) return;
      for (const attr of Array.from(source.attributes)) {
        if (attr.name.startsWith('data-astro-cid-')) {
          target.setAttribute(attr.name, attr.value);
        }
      }
    };
    const sourceImage = card.querySelector<HTMLElement>('.story-carousel__image');
    const markerImage = document.createElement('span');
    markerImage.className = `story-carousel__image${
      sourceImage?.classList.contains('is-image-ready') ? ' is-image-ready' : ''
    }`;
    copyScopeAttrs(markerImage, sourceImage);
    markerImage.hidden = true;
    markerImage.style.display = 'none';
    el.appendChild(markerImage);
    const sourceChat = card.querySelector<HTMLElement>('.story-carousel__chat');
    const markerChat = document.createElement('span');
    markerChat.className = 'story-carousel__chat';
    copyScopeAttrs(markerChat, sourceChat);
    markerChat.dataset.chatMode = sourceChat?.dataset.chatMode || 'comments';
    markerChat.hidden = true;
    markerChat.style.display = 'none';
    el.appendChild(markerChat);

    const surface = document.createElement('div');
    surface.className = 'story-carousel__drag-surface';
    copyScopeAttrs(surface, card);
    el.appendChild(surface);
    const caption = cloneHorizontalDragChrome(
      card.querySelector<HTMLElement>('.story-carousel__caption'),
    );
    const timePill = cloneHorizontalDragChrome(
      card.querySelector<HTMLElement>('.story-carousel__time-pill'),
    );
    const chatMode = cloneHorizontalDragChrome(
      card.querySelector<HTMLElement>('.story-carousel__chat-mode'),
    );
    const author = cloneHorizontalDragChrome(
      card.querySelector<HTMLElement>('.story-carousel__author'),
    );
    const close = cloneHorizontalDragChrome(
      card.querySelector<HTMLElement>('.story-carousel__close'),
    );
    for (const node of [timePill, caption, chatMode]) {
      if (node) surface.appendChild(node);
    }
    for (const node of [author, close]) {
      if (node) el.appendChild(node);
    }
    slot.appendChild(el);
    const layer: HorizontalDragChrome = {
      el,
      source: card,
      markerImage,
      surface,
      caption,
      timePill,
      close,
      author,
      authorHandle:
        author?.querySelector<HTMLElement>('.story-carousel__author-handle') ?? null,
      authorText:
        author?.querySelector<HTMLElement>('.story-carousel__author-text') ?? null,
      chatMode,
    };
    horizontalDragChrome.set(card, layer);
    activeHorizontalDragChrome.add(layer);
    return layer;
  }

  function syncHorizontalDragChrome(
    layer: HorizontalDragChrome,
    card: HTMLElement,
  ): void {
    for (const name of ['current', 'active'] as const) {
      const value = card.dataset[name];
      if (value === 'true') {
        if (layer.el.dataset[name] !== 'true') layer.el.dataset[name] = 'true';
      } else if (layer.el.dataset[name]) {
        delete layer.el.dataset[name];
      }
    }
    const sourceImage = card.querySelector<HTMLElement>('.story-carousel__image');
    const imageReady = Boolean(
      sourceImage?.classList.contains('is-image-ready'),
    );
    if (layer.markerImage.classList.contains('is-image-ready') !== imageReady) {
      layer.markerImage.classList.toggle('is-image-ready', imageReady);
    }
  }

  function hideHorizontalDragChrome(card: HTMLElement): void {
    const layer = horizontalDragChrome.get(card);
    if (layer && !layer.el.hidden) layer.el.hidden = true;
    if (card.dataset.dragLayer) delete card.dataset.dragLayer;
  }

  function rebaseExpandedDragRing(nextSelected: number): void {
    const geom = expandedPhysicsGeom;
    if (!geom) return;
    const count = slides.length;
    const metrics = expandedPhysicsRingMetrics(geom);
    ensureGhostCopies(count, ghostCopiesPerSlide(metrics, count));
    ghostSlots.forEach((ghost) => {
      ghost.el.hidden = true;
    });
    const nextOffsets = slots.map((_, index) =>
      restOffsetForReal(index, nextSelected, count),
    );
    slotOffsets = nextOffsets;
    if (count > 1) {
      const offsetsBySlide = new Map<number, number[]>();
      for (const offset of missingOffsetsForReal(count, metrics.buffer)) {
        const slideIndex = wrapIndex(nextSelected + offset, count);
        const offsets = offsetsBySlide.get(slideIndex) ?? [];
        offsets.push(offset);
        offsetsBySlide.set(slideIndex, offsets);
      }
      const usedBySlide = new Map<number, number>();
      for (const ghost of ghostSlots) {
        const offsets = offsetsBySlide.get(ghost.index) ?? [];
        const used = usedBySlide.get(ghost.index) ?? 0;
        const offset = offsets[used];
        if (offset === undefined) continue;
        usedBySlide.set(ghost.index, used + 1);
        ghost.el.hidden = false;
        ghost.offset = offset;
        if (!culledExpandedSlots.has(ghost.el)) {
          ghost.el.style.setProperty(
            '--sc-offset-x',
            `${offsetXFor(offset, metrics, 'expanded')}px`,
          );
        }
        clearExpandedCardStyles(ghost.card);
      }
    }
    slots.forEach((slot, index) => {
      const offset = nextOffsets[index] ?? 0;
      if (culledExpandedSlots.has(slot)) return;
      slot.style.setProperty(
        '--sc-offset-x',
        `${offsetXFor(offset, metrics, 'expanded')}px`,
      );
    });
  }

  function applyExpandedRailResidual(residual: number): void {
    if (state !== 'expanded' || !expandedPhysicsGeom) return;
    expandedResidual = residual;
    const geom = expandedPhysicsGeom;
    const phase = residual / geom.base;
    const focusReach = railFocusReach(geom.base);
    const clipLimit =
      geom.viewportWidth / 2 + geom.activeWidth / 2 + HORIZONTAL_CLIP_SHADOW_MARGIN;
    root.classList.add('is-expanded-dragging');

    const geometryFor = (offset: number) => {
      const d = offset + phase;
      const distance = Math.abs(d);
      const mix = Math.min(1, distance);
      const width = geom.activeWidth + (geom.railWidth - geom.activeWidth) * mix;
      const height = geom.activeHeight + (geom.railHeight - geom.activeHeight) * mix;
      const x =
        Math.sign(d) *
        (geom.base * Math.min(distance, 1) + Math.max(0, distance - 1) * geom.step);
      return { x, width, height, mix };
    };

    const applyCardGeometry = (
      card: HTMLElement,
      width: number,
      height: number,
      mix: number,
    ): void => {
      if (mix <= 0.0005 || mix >= 0.9995) {
        clearStyleIfSet(card, 'width');
        clearStyleIfSet(card, 'height');
      } else {
        setStyleIfChanged(card, 'width', `${width}px`);
        setStyleIfChanged(card, 'height', `${height}px`);
      }
    };

    const setCulled = (slot: HTMLElement, x: number, offscreen: boolean): void => {
      if (offscreen) {
        if (culledExpandedSlots.has(slot)) return;
        culledExpandedSlots.add(slot);
        setStyleIfChanged(slot, '--sc-offset-x', `${x < 0 ? -99999 : 99999}px`);
      } else {
        culledExpandedSlots.delete(slot);
      }
    };

    slots.forEach((slot, index) => {
      const card = cards[index];
      if (!card) return;
      const offset = slotOffsets[index] ?? 0;
      const { x, width, height, mix } = geometryFor(offset);
      const offscreen = Math.abs(x) > clipLimit;
      setCulled(slot, x, offscreen);
      setDragFlag(slot, 'dragVisible', !offscreen);
      if (offscreen) {
        setDragFlag(card, 'dragChat', false);
        if (card.dataset.dragLayer) {
          hideHorizontalDragChrome(card);
          clearStyleIfSet(card, 'transform-origin');
          clearStyleIfSet(card, 'transform');
          clearStyleIfSet(card, 'border-radius');
          clearStyleIfSet(card, 'width');
          clearStyleIfSet(card, 'height');
        }
        return;
      }
      const absoluteActive =
        geom.fullChat && chatFull && card.dataset.active === 'true';
      const useChromeLayer =
        !geom.fullChat && !absoluteActive && mix > 0.0005 && mix < 0.9995;
      const layer = useChromeLayer
        ? ensureHorizontalDragChrome(card, slot)
        : null;
      let startedLayer = false;
      if (layer) {
        syncHorizontalDragChrome(layer, card);
        if (layer.el.hidden) layer.el.hidden = false;
        if (card.dataset.dragLayer !== 'true') {
          card.dataset.dragLayer = 'true';
          startedLayer = true;
        }
      } else if (card.dataset.dragLayer || absoluteActive) {
        hideHorizontalDragChrome(card);
        clearStyleIfSet(card, 'transform-origin');
        clearStyleIfSet(card, 'transform');
        clearStyleIfSet(card, 'border-radius');
      }
      applyRailFocusFade(card, x, focusReach);
      const chatProgress =
        state === 'expanded' && chatOpen
          ? Math.max(0, Math.min(1, 1 - Math.abs(x) / focusReach))
          : 0;
      setDragFlag(card, 'dragChat', chatProgress > 0.0001);
      if (absoluteActive) {
        clearStyleIfSet(slot, '--sc-offset-x');
        setStyleIfChanged(card, 'width', `${width}px`);
        setStyleIfChanged(card, 'height', `${height}px`);
        setStyleIfChanged(card, 'left', '50%');
        setStyleIfChanged(card, 'right', 'auto');
        setStyleIfChanged(card, 'top', `${geom.bottom - height}px`);
        setStyleIfChanged(card, 'bottom', 'auto');
        setStyleIfChanged(card, 'transform', `translate3d(calc(-50% + ${x}px), 0, 0)`);
      } else if (layer) {
        const progress = Math.max(0, Math.min(1, 1 - Math.abs(x) / focusReach));
        const radius =
          geom.cardRadius +
          (geom.cardRadiusFocused - geom.cardRadius) * progress;
        const scale = width / geom.activeWidth;
        setStyleIfChanged(slot, '--sc-offset-x', `${x}px`);
        clearStyleIfSet(card, 'top');
        clearStyleIfSet(card, 'left');
        clearStyleIfSet(card, 'right');
        clearStyleIfSet(card, 'bottom');
        setStyleIfChanged(card, 'width', `${geom.activeWidth}px`);
        setStyleIfChanged(card, 'height', `${geom.activeHeight}px`);
        setStyleIfChanged(card, 'transform-origin', 'center bottom');
        setStyleIfChanged(card, 'transform', `scale(${scale.toFixed(5)})`);
        if (startedLayer) {
          // Keep the scaled corner clip stable per gesture so the composited
          // card layer is not re-rasterized every frame for border-radius.
          const midRadius = (geom.cardRadius + geom.cardRadiusFocused) / 2;
          const midScale = (geom.activeWidth + geom.railWidth) / (2 * geom.activeWidth);
          setStyleIfChanged(
            card,
            'border-radius',
            `${(midRadius / Math.max(0.001, midScale)).toFixed(3)}px`,
          );
        }
        setStyleIfChanged(layer.el, 'width', `${width.toFixed(3)}px`);
        setStyleIfChanged(layer.el, 'height', `${height.toFixed(3)}px`);
        setStyleIfChanged(layer.el, 'border-radius', `${radius.toFixed(3)}px`);
      } else {
        setStyleIfChanged(slot, '--sc-offset-x', `${x}px`);
        clearStyleIfSet(card, 'transform');
        clearStyleIfSet(card, 'top');
        clearStyleIfSet(card, 'left');
        clearStyleIfSet(card, 'right');
        clearStyleIfSet(card, 'bottom');
        applyCardGeometry(card, width, height, mix);
      }
    });

    ghostSlots.forEach((ghost) => {
      if (ghost.el.hidden) return;
      const { x, width, height, mix } = geometryFor(ghost.offset);
      const offscreen = Math.abs(x) > clipLimit;
      setCulled(ghost.el, x, offscreen);
      setDragFlag(ghost.el, 'dragVisible', !offscreen);
      if (offscreen) {
        setDragFlag(ghost.card, 'dragChat', false);
        return;
      }
      applyRailFocusFade(ghost.card, x, focusReach);
      setStyleIfChanged(ghost.el, '--sc-offset-x', `${x}px`);
      clearStyleIfSet(ghost.card, 'transform');
      clearStyleIfSet(ghost.card, 'top');
      clearStyleIfSet(ghost.card, 'left');
      clearStyleIfSet(ghost.card, 'right');
      clearStyleIfSet(ghost.card, 'bottom');
      applyCardGeometry(ghost.card, width, height, mix);
    });
  }

  function expandedScrollTarget(startIndex: number, px: number): {
    targetIndex: number;
    residual: number;
    notchPx: number;
  } {
    const geom = expandedPhysicsGeom;
    const step = geom?.base ?? Math.max(1, currentFocusStep());
    const count = slides.length;
    if (count <= 0) {
      return { targetIndex: startIndex, residual: px * 0.35, notchPx: 0 };
    }
    const rawK = Math.round(-px / step);
    let k = rawK;
    let clamped = false;
    if (count <= 2) {
      const minK = -startIndex;
      const maxK = count - 1 - startIndex;
      const clampedK = Math.max(minK, Math.min(maxK, k));
      clamped = clampedK !== k;
      k = clampedK;
    }
    const targetIndex =
      count <= 2 ? startIndex + k : wrapIndex(startIndex + k, count);
    const rawResidual = px + k * step;
    return {
      targetIndex,
      residual: clamped ? rawResidual * 0.35 : rawResidual,
      notchPx: -k * step,
    };
  }

  function applyExpandedRailDrag(startIndex: number, px: number): void {
    if (state !== 'expanded') return;
    // Mark drag state before the first geometry read so the browser coalesces
    // the gesture/drag style recalculation with the measurement.
    root.classList.add('is-expanded-dragging');
    if (!expandedPhysicsGeom) {
      expandedPhysicsGeom = measureExpandedPhysicsGeometry();
    }
    if (!expandedPhysicsGeom) {
      // Single-slide (or zero-size) expanded rails cannot be dragged
      // horizontally; settle immediately instead of leaving drag classes on.
      resetExpandedPhysicsState();
      root.classList.remove('is-gesturing', 'is-expanded-dragging');
      return;
    }
    const { targetIndex, residual } = expandedScrollTarget(startIndex, px);
    if (targetIndex !== selectedIndex) {
      syncExpandedDragSelection(targetIndex);
      rebaseExpandedDragRing(targetIndex);
    }
    applyExpandedRailResidual(residual);
  }

  function finalizeExpandedMotion(): void {
    resetExpandedPhysicsState();
    root.classList.remove('is-gesturing', 'is-expanded-dragging');
    if (state !== 'expanded') return;
    applyRingLayout();
    syncStateChrome();
    emitStateChange();
  }

  function stopExpandedWheel(): void {
    if (!expandedWheel) return;
    if (expandedWheel.frame !== null) cancelAnimationFrame(expandedWheel.frame);
    expandedWheel = null;
  }

  function commitExpandedWheel(): void {
    const current = expandedWheel;
    expandedWheel = null;
    if (!current) return;
    if (current.frame !== null) cancelAnimationFrame(current.frame);
    if (state !== 'expanded') {
      finalizeExpandedMotion();
      return;
    }
    applyExpandedRailDrag(current.startIndex, current.px);
    finalizeExpandedMotion();
  }

  function finishExpandedWheel(wheel: RailWheelState): void {
    if (expandedWheel !== wheel) return;
    expandedWheel = null;
    if (wheel.frame !== null) cancelAnimationFrame(wheel.frame);
    finalizeExpandedMotion();
  }

  function ensureExpandedWheelLoop(wheel: RailWheelState): void {
    if (wheel.frame !== null || prefersReducedMotion()) return;
    wheel.lastFrameTime = performance.now();
    const tick = (now: number): void => {
      if (expandedWheel !== wheel) return;
      const dt = Math.max(
        0,
        Math.min(RAIL_MOMENTUM_MAX_FRAME_MS, now - wheel.lastFrameTime),
      );
      wheel.lastFrameTime = now;
      if (dt > 0) {
        if (wheel.snapping) {
          const next = advanceRailNotchSnap(
            wheel.snapResidual,
            wheel.velocity,
            dt,
          );
          wheel.snapResidual = next.residual;
          wheel.velocity = next.velocity;
          wheel.px = wheel.snapTargetPx + next.residual;
          applyExpandedRailResidual(next.residual);
          if (railNotchSettled(wheel.snapResidual, wheel.velocity)) {
            finishExpandedWheel(wheel);
            return;
          }
        } else {
          if (wheel.velocity !== 0) {
            const next = advanceRailGlide(
              wheel.px,
              wheel.velocity,
              dt,
              EXPANDED_WHEEL_FRICTION,
            );
            wheel.px = next.px;
            wheel.velocity = next.velocity;
            applyExpandedRailDrag(wheel.startIndex, wheel.px);
          }
          const idle = now - wheel.lastTime >= RAIL_WHEEL_NOTCH_IDLE_MS;
          if (
            idle &&
            Math.abs(wheel.velocity) <= RAIL_NOTCH_CAPTURE_SPEED
          ) {
            if (railNotchSettled(expandedResidual, wheel.velocity)) {
              finishExpandedWheel(wheel);
              return;
            }
            const { notchPx } = expandedScrollTarget(
              wheel.startIndex,
              wheel.px,
            );
            wheel.snapping = true;
            wheel.snapResidual = expandedResidual;
            wheel.snapTargetPx = notchPx;
          }
        }
      }
      wheel.frame = requestAnimationFrame(tick);
    };
    wheel.frame = requestAnimationFrame(tick);
  }

  function stopExpandedMomentum(): void {
    if (!expandedMomentum) return;
    if (expandedMomentum.frame !== null) {
      cancelAnimationFrame(expandedMomentum.frame);
    }
    expandedMomentum = null;
  }

  function finishExpandedMomentum(): void {
    const current = expandedMomentum;
    if (!current) return;
    expandedMomentum = null;
    if (current.frame !== null) cancelAnimationFrame(current.frame);
    finalizeExpandedMotion();
  }

  function startExpandedMomentum(
    startIndex: number,
    px: number,
    velocityX: number,
    flickVelocityX: number,
  ): void {
    stopExpandedMomentum();
    if (!expandedPhysicsGeom) {
      expandedPhysicsGeom = measureExpandedPhysicsGeometry();
    }
    const geom = expandedPhysicsGeom;
    if (!geom || state !== 'expanded') {
      finalizeExpandedMotion();
      return;
    }
    applyExpandedRailDrag(startIndex, px);
    if (prefersReducedMotion()) {
      finalizeExpandedMotion();
      return;
    }
    const count = slides.length;
    const nearestIndex = expandedScrollTarget(startIndex, px).targetIndex;
    const signedDelta = (target: number, origin: number): number =>
      count <= 2
        ? target - origin
        : cyclicOffset(target, origin, count);
    const nearestDelta = signedDelta(nearestIndex, startIndex);
    let targetIndex = nearestIndex;
    if (
      count > 1 &&
      nearestDelta === 0 &&
      Math.abs(flickVelocityX) >= EXPANDED_FLICK_MIN_VELOCITY
    ) {
      const flickDir = Math.sign(flickVelocityX);
      const delta = flickDir < 0 ? 1 : -1;
      const candidate =
        count <= 2
          ? Math.max(0, Math.min(count - 1, startIndex + delta))
          : wrapIndex(startIndex + delta, count);
      if (candidate !== startIndex) targetIndex = candidate;
    }
    const targetNotchPx = -signedDelta(targetIndex, startIndex) * geom.base;
    const remaining = targetNotchPx - px;
    let velocity = Math.max(
      -EXPANDED_MAX_VELOCITY,
      Math.min(EXPANDED_MAX_VELOCITY, velocityX),
    );
    if (targetIndex !== nearestIndex && Math.abs(remaining) > 0.001) {
      // Flick: carry exactly far enough to reach the adjacent card's center.
      const neededSpeed = Math.min(
        EXPANDED_MAX_VELOCITY,
        Math.sqrt(2 * EXPANDED_FRICTION * Math.abs(remaining)),
      );
      velocity = Math.sign(remaining) * neededSpeed;
    } else if (Math.abs(remaining) <= 0.001) {
      velocity = 0;
    } else if (Math.sign(velocity) === Math.sign(remaining)) {
      // Weight: never add enough momentum to fly past the target card center.
      const maxForRemaining = Math.sqrt(
        2 * EXPANDED_FRICTION * Math.abs(remaining),
      );
      if (Math.abs(velocity) > maxForRemaining) {
        velocity = Math.sign(velocity) * maxForRemaining;
      }
    } else {
      velocity = 0;
    }
    const momentum: RailMomentumState = {
      startIndex,
      px,
      velocity,
      lastTime: performance.now(),
      frame: null,
      snapping: Math.abs(velocity) <= RAIL_NOTCH_CAPTURE_SPEED,
      snapResidual: expandedResidual,
    };
    if (
      momentum.snapping &&
      railNotchSettled(momentum.snapResidual, momentum.velocity)
    ) {
      finalizeExpandedMotion();
      return;
    }
    expandedMomentum = momentum;
    const tick = (now: number): void => {
      if (expandedMomentum !== momentum) return;
      const dt = Math.max(
        0,
        Math.min(RAIL_MOMENTUM_MAX_FRAME_MS, now - momentum.lastTime),
      );
      momentum.lastTime = now;
      if (dt > 0) {
        if (momentum.snapping) {
          const next = advanceRailNotchSnap(
            momentum.snapResidual,
            momentum.velocity,
            dt,
          );
          momentum.snapResidual = next.residual;
          momentum.velocity = next.velocity;
          applyExpandedRailResidual(next.residual);
          if (railNotchSettled(momentum.snapResidual, momentum.velocity)) {
            finishExpandedMomentum();
            return;
          }
        } else {
          const next = advanceRailGlide(
            momentum.px,
            momentum.velocity,
            dt,
            EXPANDED_FRICTION,
          );
          momentum.px = next.px;
          momentum.velocity = next.velocity;
          applyExpandedRailDrag(momentum.startIndex, momentum.px);
          if (Math.abs(momentum.velocity) <= RAIL_NOTCH_CAPTURE_SPEED) {
            const { notchPx } = expandedScrollTarget(
              momentum.startIndex,
              momentum.px,
            );
            momentum.snapping = true;
            momentum.snapResidual = expandedResidual;
            momentum.px = notchPx + momentum.snapResidual;
          }
        }
      }
      momentum.frame = requestAnimationFrame(tick);
    };
    momentum.frame = requestAnimationFrame(tick);
  }

  function finishExpandedDrag(
    startIndex: number,
    offsetPx: number,
    velocityX: number,
    flickVelocityX: number,
    cancelled: boolean,
  ): void {
    if (cancelled) {
      resetExpandedPhysicsState();
      root.classList.remove('is-gesturing', 'is-expanded-dragging');
      if (selectedIndex !== startIndex) selectedIndex = startIndex;
      if (state === 'expanded') {
        syncStateChrome();
        applyRingLayout();
        emitStateChange();
      }
      return;
    }
    startExpandedMomentum(startIndex, offsetPx, velocityX, flickVelocityX);
  }

  function cancelExpandedMotion(): void {
    stopExpandedMomentum();
    stopExpandedWheel();
    if (
      !expandedPhysicsGeom &&
      expandedResidual === 0 &&
      !root.classList.contains('is-expanded-dragging')
    ) {
      return;
    }
    resetExpandedPhysicsState();
    root.classList.remove('is-gesturing', 'is-expanded-dragging');
  }

  function commitRailWheel(): void {
    const current = railWheel;
    railWheel = null;
    if (!current) return;
    if (current.frame !== null) cancelAnimationFrame(current.frame);
    if (state !== 'collapsed') {
      root.classList.remove('is-gesturing', 'is-rail-dragging');
      return;
    }
    applyCollapsedRailDrag(current.startIndex, current.px);
    resetDragVisuals();
    state = 'collapsed';
    chatOpen = false;
    chatFull = false;
    applyRingLayout();
    syncStateChrome();
    emitStateChange();
  }

  function finishRailWheel(wheel: RailWheelState): void {
    if (railWheel !== wheel) return;
    railWheel = null;
    if (wheel.frame !== null) cancelAnimationFrame(wheel.frame);
    root.classList.remove('is-gesturing', 'is-rail-dragging');
    state = 'collapsed';
    chatOpen = false;
    chatFull = false;
    applyRingLayout();
    syncStateChrome();
    emitStateChange();
  }

  function ensureRailWheelLoop(wheel: RailWheelState): void {
    if (wheel.frame !== null || prefersReducedMotion()) return;
    wheel.lastFrameTime = performance.now();
    const tick = (now: number): void => {
      if (railWheel !== wheel) return;
      const dt = Math.max(
        0,
        Math.min(RAIL_MOMENTUM_MAX_FRAME_MS, now - wheel.lastFrameTime),
      );
      wheel.lastFrameTime = now;
      if (dt > 0) {
        if (wheel.snapping) {
          const next = advanceRailNotchSnap(
            wheel.snapResidual,
            wheel.velocity,
            dt,
          );
          wheel.snapResidual = next.residual;
          wheel.velocity = next.velocity;
          wheel.px = wheel.snapTargetPx + next.residual;
          applyCollapsedRailResidual(next.residual);
          if (railNotchSettled(wheel.snapResidual, wheel.velocity)) {
            finishRailWheel(wheel);
            return;
          }
        } else {
          if (wheel.velocity !== 0) {
            const next = advanceRailGlide(
              wheel.px,
              wheel.velocity,
              dt,
              RAIL_WHEEL_FRICTION,
            );
            wheel.px = next.px;
            wheel.velocity = next.velocity;
            applyCollapsedRailDrag(wheel.startIndex, wheel.px);
          }
          const idle = now - wheel.lastTime >= RAIL_WHEEL_NOTCH_IDLE_MS;
          if (
            idle &&
            Math.abs(wheel.velocity) <= RAIL_NOTCH_CAPTURE_SPEED
          ) {
            if (
              railNotchSettled(railResidual, wheel.velocity)
            ) {
              finishRailWheel(wheel);
              return;
            }
            const { notchPx } = railScrollTarget(wheel.startIndex, wheel.px);
            wheel.snapping = true;
            wheel.snapResidual = railResidual;
            wheel.snapTargetPx = notchPx;
          }
        }
      }
      wheel.frame = requestAnimationFrame(tick);
    };
    wheel.frame = requestAnimationFrame(tick);
  }

  function stopRailMomentum(): void {
    if (!railMomentum) return;
    if (railMomentum.frame !== null) cancelAnimationFrame(railMomentum.frame);
    railMomentum = null;
  }

  function finishRailMomentum(): void {
    const current = railMomentum;
    if (!current) return;
    railMomentum = null;
    if (current.frame !== null) cancelAnimationFrame(current.frame);
    root.classList.remove('is-gesturing', 'is-rail-dragging');
    state = 'collapsed';
    chatOpen = false;
    chatFull = false;
    applyRingLayout();
    syncStateChrome();
    emitStateChange();
  }

  function startRailMomentum(
    startIndex: number,
    px: number,
    velocityX: number,
    flickVelocityX: number,
  ): void {
    stopRailMomentum();
    let velocity = Math.max(
      -RAIL_MAX_VELOCITY,
      Math.min(RAIL_MAX_VELOCITY, velocityX),
    );
    state = 'collapsed';
    chatOpen = false;
    chatFull = false;
    if (prefersReducedMotion()) {
      applyCollapsedRailDrag(startIndex, px);
      root.classList.remove('is-gesturing', 'is-rail-dragging');
      applyRingLayout();
      syncStateChrome();
      emitStateChange();
      return;
    }
    applyCollapsedRailDrag(startIndex, px);
    if (
      slides.length > 1 &&
      Math.abs(flickVelocityX) >= RAIL_FLICK_MIN_VELOCITY
    ) {
      const flickDir = Math.sign(flickVelocityX);
      const delta = flickDir < 0 ? 1 : -1;
      const desiredIndex =
        slides.length <= 2
          ? Math.max(0, Math.min(slides.length - 1, startIndex + delta))
          : wrapIndex(startIndex + delta, slides.length);
      const { targetIndex } = railScrollTarget(startIndex, px);
      if (targetIndex !== desiredIndex) {
        const step = currentRailStep();
        const targetNotchPx = -delta * step;
        const remaining = (targetNotchPx - px) * flickDir;
        if (remaining > 0) {
          const neededSpeed = Math.min(
            RAIL_MAX_VELOCITY,
            Math.sqrt(2 * RAIL_FRICTION * remaining),
          );
          if (Math.abs(velocity) < neededSpeed) {
            velocity = flickDir * neededSpeed;
          }
        }
      }
    }
    const momentum: RailMomentumState = {
      startIndex,
      px,
      velocity,
      lastTime: performance.now(),
      frame: null,
      snapping: Math.abs(velocity) <= RAIL_NOTCH_CAPTURE_SPEED,
      snapResidual: railResidual,
    };
    if (
      momentum.snapping &&
      railNotchSettled(momentum.snapResidual, momentum.velocity)
    ) {
      applyCollapsedRailDrag(startIndex, px);
      root.classList.remove('is-gesturing', 'is-rail-dragging');
      applyRingLayout();
      syncStateChrome();
      emitStateChange();
      return;
    }
    railMomentum = momentum;
    const tick = (now: number): void => {
      if (railMomentum !== momentum) return;
      const dt = Math.max(
        0,
        Math.min(RAIL_MOMENTUM_MAX_FRAME_MS, now - momentum.lastTime),
      );
      momentum.lastTime = now;
      if (dt > 0) {
        if (momentum.snapping) {
          const next = advanceRailNotchSnap(
            momentum.snapResidual,
            momentum.velocity,
            dt,
          );
          momentum.snapResidual = next.residual;
          momentum.velocity = next.velocity;
          applyCollapsedRailResidual(next.residual);
          if (railNotchSettled(momentum.snapResidual, momentum.velocity)) {
            finishRailMomentum();
            return;
          }
        } else {
          const next = advanceRailGlide(momentum.px, momentum.velocity, dt);
          momentum.px = next.px;
          momentum.velocity = next.velocity;
          applyCollapsedRailDrag(momentum.startIndex, momentum.px);
          if (Math.abs(momentum.velocity) <= RAIL_NOTCH_CAPTURE_SPEED) {
            const { notchPx } = railScrollTarget(
              momentum.startIndex,
              momentum.px,
            );
            momentum.snapping = true;
            momentum.snapResidual = railResidual;
            momentum.px = notchPx + momentum.snapResidual;
          }
        }
      }
      momentum.frame = requestAnimationFrame(tick);
    };
    momentum.frame = requestAnimationFrame(tick);
  }

  function finishCollapsedRailDrag(
    startIndex: number,
    offsetPx: number,
    velocityX: number,
    flickVelocityX: number,
    cancelled: boolean,
  ): void {
    if (cancelled) {
      resetDragVisuals();
      const restored =
        selectedIndex === startIndex ? selectedIndex : startIndex;
      if (selectedIndex !== restored) selectedIndex = restored;
      state = 'collapsed';
      chatOpen = false;
      chatFull = false;
      syncStateChrome();
      emitStateChange();
      applyRingLayout();
      return;
    }
    startRailMomentum(startIndex, offsetPx, velocityX, flickVelocityX);
  }

  // Shell dock closed/open widths are constant for a given shell size; cache
  // them outside the gesture loop so measuring them never forces a layout at
  // the first drag move. `--story-morph-open-w` uses percentages that resolve
  // against `.stories-dock`, so the measured pixel widths feed the surface
  // scale and child offsets as plain numbers.
  let shellDockMorphCache:
    | { key: string; delta: number; scaleMin: number; scaleSpan: number }
    | null = null;

  function shellDockMorphMetrics(
    hostWidth: number,
    hostHeight: number,
  ): { delta: number; scaleMin: number; scaleSpan: number } {
    const key = `${hostWidth.toFixed(1)}x${hostHeight.toFixed(1)}`;
    if (shellDockMorphCache?.key === key) return shellDockMorphCache;
    let delta = 0;
    let scaleMin = 1;
    let scaleSpan = 0;
    if (shellMorphDock) {
      // Measure with a hidden probe in the same containing block as the live
      // dock so the live dock's width/transition are never mutated (mutating
      // and restoring them starts a close transition on load).
      const probe = document.createElement('div');
      probe.className = 'morph-dock';
      for (const attr of Array.from(shellMorphDock.attributes)) {
        if (attr.name.startsWith('data-astro-cid-')) {
          probe.setAttribute(attr.name, attr.value);
        }
      }
      probe.setAttribute('aria-hidden', 'true');
      probe.style.transition = 'none';
      probe.style.visibility = 'hidden';
      probe.style.pointerEvents = 'none';
      probe.style.position = 'absolute';
      probe.style.left = '0';
      probe.style.top = '0';
      probe.style.margin = '0';
      probe.style.width = 'var(--size-dock-w)';
      const host = shellMorphDock.parentElement ?? shellMorphDock.ownerDocument.body;
      host.appendChild(probe);
      const closedWidth = probe.getBoundingClientRect().width;
      probe.style.width = 'var(--story-morph-open-w)';
      const openWidth = probe.getBoundingClientRect().width;
      probe.remove();
      if (openWidth > 0) {
        delta = Math.max(0, openWidth - closedWidth);
        scaleMin = Math.min(1, closedWidth / openWidth);
        scaleSpan = scaleMin === 1 ? 0 : (openWidth - closedWidth) / openWidth;
      }
    }
    shellDockMorphCache = { key, delta, scaleMin, scaleSpan };
    return shellDockMorphCache;
  }

  // Measure the rail and expanded boxes so a vertical drag can interpolate
  // the live card geometry 1:1 with the finger (one continuous detent axis).
  function measureRailDragGeometry(): RailDragGeometry | null {
    const card = cards[selectedIndex];
    if (!card) return null;
    const hostRect = shellHost?.getBoundingClientRect() ?? root.getBoundingClientRect();
    const hostTop = hostRect.top;
    const desiredRaw = getComputedStyle(root).getPropertyValue('--sc-expanded-top').trim();
    const topInset = Number.parseFloat(desiredRaw) || 8;
    const trackStyle = getComputedStyle(track!);
    const gap = Number.parseFloat(trackStyle.columnGap || trackStyle.gap || '') || 0;
    const sibling = cards.find((_, index) => index !== selectedIndex);
    let S: RailDragGeometry['S'];
    let E: RailDragGeometry['E'];
    const prevState = root.dataset.state || state;
    const prevFull = root.dataset.chatFull;
    if (root.dataset.chatFull === 'true') root.dataset.chatFull = 'false';

    if (state === 'collapsed') {
      const sr = card.getBoundingClientRect();
      S = { left: sr.left, top: sr.top, width: sr.width, height: sr.height };
      const lift = Math.round(Math.max(0, sr.top - hostTop - topInset));
      const prevLift = root.style.getPropertyValue('--sc-expanded-lift');
      const prevMarginTop = root.style.marginTop;
      const prevActive = card.getAttribute('data-active');
      root.style.setProperty('--sc-expanded-lift', `${lift}px`);
      root.style.marginTop = `${-lift}px`;
      root.dataset.state = 'expanded';
      card.dataset.active = 'true';
      const er = card.getBoundingClientRect();
      E = { left: er.left, top: er.top, width: er.width, height: er.height };
      root.dataset.state = prevState;
      if (prevActive !== null) card.dataset.active = prevActive;
      else delete card.dataset.active;
      if (prevMarginTop) root.style.marginTop = prevMarginTop;
      else root.style.removeProperty('margin-top');
      if (prevLift) root.style.setProperty('--sc-expanded-lift', prevLift);
      else root.style.removeProperty('--sc-expanded-lift');
    } else {
      const er = card.getBoundingClientRect();
      E = { left: er.left, top: er.top, width: er.width, height: er.height };
      const prevMarginTop = root.style.marginTop;
      const prevActive = card.getAttribute('data-active');
      root.style.marginTop = '0px';
      root.dataset.state = 'collapsed';
      card.removeAttribute('data-active');
      const sr = card.getBoundingClientRect();
      S = { left: sr.left, top: sr.top, width: sr.width, height: sr.height };
      root.dataset.state = prevState;
      if (prevActive !== null) card.dataset.active = prevActive;
      else delete card.dataset.active;
      if (prevMarginTop) root.style.marginTop = prevMarginTop;
      else root.style.removeProperty('margin-top');
    }
    if (prevFull !== undefined) root.dataset.chatFull = prevFull;

    const topDistance = Math.max(0, S.top - E.top);
    const expandDistance = Math.max(
      24,
      topDistance > 4 ? topDistance : Math.abs(E.height - S.height),
    );
    const railWidth = sibling?.offsetWidth ?? S.width;
    const dockMetrics = shellDockMorphMetrics(hostRect.width, hostRect.height);
    return {
      S,
      E,
      host: {
        left: hostRect.left,
        top: hostRect.top,
        width: hostRect.width,
        height: hostRect.height,
      },
      lift: topDistance,
      topInset,
      expandDistance,
      revealPx: E.height * CHAT_REVEAL_FRACTION,
      fullDistance: Math.min(220, Math.max(132, hostRect.height * 0.18)),
      railWidth,
      gap,
      dockDelta: dockMetrics.delta,
      dockScaleMin: dockMetrics.scaleMin,
      dockScaleSpan: dockMetrics.scaleSpan,
    };
  }

  // Drive the live card box, root lift, sibling offsets, underlay chat and
  // page-level chrome from continuous vertical progress values.
  function applyRailDragVisuals(
    geom: RailDragGeometry,
    expandP: number,
    chatP: number,
    fullP = 0,
  ): void {
    const card = cards[selectedIndex];
    if (!card) return;
    const p = Math.max(0, Math.min(1, expandP));
    const cp = Math.max(0, Math.min(1, chatP));
    const f = Math.max(0, Math.min(1, fullP));
    const pStr = p.toFixed(4);
    setClassIfChanged(root, 'is-rail-dragging', true);
    setClassIfChanged(root, 'is-gesturing', true);
    if (root.dataset.chatFull !== 'false') root.dataset.chatFull = 'false';
    setClassIfChanged(root, 'is-chat-full-dragging', f > 0);
    setStyleIfChanged(card, '--sc-chat-full-p', f.toFixed(4));
    // Keep the progress handle scoped to the elements that read it: cards and
    // ghosts are registered non-inheriting, so sibling updates do not recalc
    // the whole carousel/shell subtree.
    cards.forEach((sibling, index) => {
      if (index === selectedIndex) return;
      if (expandPreviewActive && expandPreview?.hiddenSlotIndices.has(index)) return;
      setStyleIfChanged(sibling, '--sc-rail-drag-p', pStr);
    });
    ghostSlots.forEach((ghost) => {
      if (ghost.el.hidden) return;
      if (expandPreviewActive && expandPreview?.hiddenGhosts.has(ghost.el)) return;
      setStyleIfChanged(ghost.card, '--sc-rail-drag-p', pStr);
    });
    if (activeHandleEl) setStyleIfChanged(activeHandleEl, '--sc-rail-drag-p', pStr);
    if (shellMorphDock) {
      setStyleIfChanged(
        shellMorphDock,
        '--sc-dock-delta',
        `${geom.dockDelta.toFixed(2)}px`,
      );
      setStyleIfChanged(
        shellMorphDock,
        '--sc-dock-scale-min',
        geom.dockScaleMin.toFixed(5),
      );
      setStyleIfChanged(
        shellMorphDock,
        '--sc-dock-scale-span',
        geom.dockScaleSpan.toFixed(5),
      );
    }
    for (const el of shellDockEls) setStyleIfChanged(el, '--sc-rail-drag-p', pStr);

    const baseW = geom.S.width + (geom.E.width - geom.S.width) * p;
    const baseH = geom.S.height + (geom.E.height - geom.S.height) * p;
    const fullW = Math.min(geom.host.width, FULL_CHAT_MAX_WIDTH);
    const fullH = geom.host.height - geom.topInset - FULL_CHAT_BOTTOM_GAP;
    const width = baseW + (fullW - baseW) * f;
    const height = baseH + (fullH - baseH) * f;
    const useExpandPreview = f === 0 && cp === 0 && p > 0 && p < 1;
    if (useExpandPreview) {
      const preview = enterExpandPreview(card, geom);
      if (preview) {
        const s = baseW / geom.E.width;
        const dx = (geom.E.width - baseW) / 2;
        const dy = geom.lift * (1 - p);
        const bottomShift = dy - (geom.E.height - baseH);
        setClassIfChanged(card, 'is-gesturing', true);
        // Keep the layout footprint fixed at the expanded stage and scale the
        // card frame inside it; chrome/text live on unscaled overlay layers.
        setStyleIfChanged(card, 'width', `${geom.E.width}px`);
        setStyleIfChanged(card, 'height', `${geom.E.height}px`);
        setStyleIfChanged(
          card,
          'transform',
          `translate3d(${dx}px, ${dy}px, 0) scale(${s})`,
        );
        setStyleIfChanged(card, 'border-radius', `${preview.baseRadius / s}px`);
        setStyleIfChanged(root, 'margin-top', `${-geom.lift}px`);
        const originActive = card.dataset.active === 'true';
        const originChatOpen =
          originActive && root.dataset.chatOpen === 'true';
        if (controlsEl) {
          setStyleIfChanged(controlsEl, 'width', `${geom.E.width}px`);
          setStyleIfChanged(
            controlsEl,
            'transform',
            `translate3d(0, ${bottomShift}px, 0)`,
          );
          clearStyleIfSet(controlsEl, '--sc-full-chat-controls-lift');
          const delta = geom.E.width - baseW;
          if (!originActive && activeHandleEl) {
            setStyleIfChanged(
              activeHandleEl,
              'transform',
              `translate3d(${delta / 2}px, 0, 0)`,
            );
          }
          if (commentsToggle) {
            setStyleIfChanged(
              commentsToggle,
              'transform',
              `translate3d(${-delta / 2}px, 0, 0)`,
            );
          }
          const pipCount = preview.pipEls.length;
          if (pipCount > 0) {
            const pipStep = delta / pipCount;
            preview.pipEls.forEach((pip, index) => {
              const shift = delta * 0.5 - (index + 0.5) * pipStep;
              setStyleIfChanged(
                pip,
                'transform',
                `translate3d(${shift}px, 0, 0)`,
              );
            });
          }
          if (preview.progressLineEl && preview.progressFixedWidth > 12) {
            const lineLength = preview.progressFixedWidth - 12;
            const scale = Math.max(0, (lineLength - delta) / lineLength);
            setStyleIfChanged(
              preview.progressLineEl,
              'transform',
              `scaleX(${scale})`,
            );
          }
        }
        const activeChat = chats[selectedIndex];
        if (activeChat) {
          clearStyleIfSet(activeChat, 'height');
          clearStyleIfSet(activeChat, 'padding');
          setStyleIfChanged(activeChat, 'opacity', '0.0000');
        }
        const activeSurface = surfaces[selectedIndex];
        if (activeSurface) {
          const chatBaseOpen = state === 'expanded' && chatOpen;
          const localY = chatBaseOpen ? (2 * CHAT_REVEAL_FRACTION) / s : 0;
          setStyleIfChanged(
            activeSurface,
            'transform',
            `translate3d(0, ${localY}px, 0)`,
          );
        }
        const collapsedStep = geom.railWidth + geom.gap;
        const expandedBase = (geom.E.width + geom.railWidth) / 2 + geom.gap;
        const offsetAt = (offset: number): number => {
          if (offset === 0) return 0;
          const collapsedX = offset * collapsedStep;
          const expandedX =
            Math.sign(offset) * (expandedBase + (Math.abs(offset) - 1) * collapsedStep);
          return collapsedX + (expandedX - collapsedX) * p;
        };
        slots.forEach((slot, index) => {
          if (preview.hiddenSlotIndices.has(index)) return;
          const offset = slotOffsets[index] ?? 0;
          const y = index === selectedIndex ? 0 : bottomShift;
          setStyleIfChanged(slot, 'height', `${geom.E.height}px`);
          setStyleIfChanged(
            slot,
            'transform',
            `translate3d(${offsetAt(offset)}px, ${y}px, 0)`,
          );
        });
        ghostSlots.forEach((ghost) => {
          if (ghost.el.hidden || preview.hiddenGhosts.has(ghost.el)) return;
          setStyleIfChanged(ghost.el, 'height', `${geom.E.height}px`);
          setStyleIfChanged(
            ghost.el,
            'transform',
            `translate3d(${offsetAt(ghost.offset)}px, ${bottomShift}px, 0)`,
          );
        });
        const setLayer = (layer: HTMLElement | null, x: number, y: number): void => {
          if (!layer) return;
          setStyleIfChanged(layer, 'transform', `translate3d(${x}px, ${y}px, 0)`);
        };
        setLayer(preview.authorLayer, dx, dy);
        setLayer(preview.captionLayer, dx, bottomShift);
        const clipRight = dx > 0.01 ? `inset(0 ${2 * dx}px 0 0)` : '';
        for (const layer of [preview.authorLayer, preview.captionLayer]) {
          if (!layer) continue;
          if (clipRight) setStyleIfChanged(layer, 'clip-path', clipRight);
          else clearStyleIfSet(layer, 'clip-path');
        }
        if (!originActive) setLayer(preview.timeLayer, -dx, dy);
        if (originActive) setLayer(preview.closeLayer, -dx, dy);
        if (originChatOpen) setLayer(preview.chatModeLayer, -dx, bottomShift);
        return;
      }
    }
    if (expandPreviewActive) exitExpandPreview();
    setClassIfChanged(card, 'is-gesturing', true);
    clearStyleIfSet(card, 'transform');
    clearStyleIfSet(card, 'border-radius');
    setStyleIfChanged(card, 'width', `${width}px`);
    setStyleIfChanged(card, 'height', `${height}px`);
    const fullLift = Math.max(0, fullH - geom.E.height);
    if (controlsEl) {
      setStyleIfChanged(controlsEl, '--sc-full-chat-controls-lift', `${fullLift * f}px`);
      setStyleIfChanged(controlsEl, 'width', `${baseW}px`);
    }
    // Keep the card/chat bottom anchored while the full-chat phase grows
    // upward, matching the settled full-chat geometry.
    setStyleIfChanged(root, 'margin-top', `${-geom.lift * p - fullLift * f}px`);

    const revealFraction =
      CHAT_REVEAL_FRACTION + (FULL_CHAT_REVEAL_FRACTION - CHAT_REVEAL_FRACTION) * f;
    const activeChat = chats[selectedIndex];
    if (activeChat) {
      if (f > 0) {
        const padTop = FULL_CHAT_PAD_TOP * f;
        const padX = 12 + (FULL_CHAT_PAD_X - 12) * f;
        const padBottom = 10 + (FULL_CHAT_PAD_BOTTOM - 10) * f;
        setStyleIfChanged(activeChat, 'height', `${revealFraction * 100}%`);
        setStyleIfChanged(
          activeChat,
          'padding',
          `${padTop}px ${padX}px ${padBottom}px`,
        );
      } else {
        clearStyleIfSet(activeChat, 'height');
        clearStyleIfSet(activeChat, 'padding');
      }
      setStyleIfChanged(activeChat, 'opacity', cp.toFixed(4));
    }

    const revealPxNow = height * revealFraction;
    const revealOffset = revealPxNow * cp;
    const chatBaseOpen = state === 'expanded' && chatOpen;
    const dragPx = chatBaseOpen ? revealPxNow - revealOffset : -revealOffset;
    const activeSurface = surfaces[selectedIndex];
    if (activeSurface) {
      const surfaceY = chatBaseOpen
        ? `calc(-${revealFraction * 100}% + ${dragPx}px)`
        : `${dragPx}px`;
      setStyleIfChanged(
        activeSurface,
        'transform',
        `translate3d(0, ${surfaceY}, 0)`,
      );
    }

    const collapsedStep = geom.railWidth + geom.gap;
    const dragActiveWidth = geom.E.width + (fullW - geom.E.width) * f;
    const expandedBase =
      (dragActiveWidth + geom.railWidth) / 2 + geom.gap;
    const offsetAt = (offset: number): number => {
      if (offset === 0) return 0;
      const collapsedX = offset * collapsedStep;
      const expandedX =
        Math.sign(offset) * (expandedBase + (Math.abs(offset) - 1) * collapsedStep);
      return collapsedX + (expandedX - collapsedX) * p;
    };
    slots.forEach((slot, index) => {
      const offset = slotOffsets[index] ?? 0;
      setStyleIfChanged(slot, 'height', `${height}px`);
      setStyleIfChanged(slot, 'transform', `translate3d(${offsetAt(offset)}px, 0, 0)`);
    });
    ghostSlots.forEach((ghost) => {
      if (ghost.el.hidden) return;
      setStyleIfChanged(ghost.el, 'height', `${height}px`);
      setStyleIfChanged(
        ghost.el,
        'transform',
        `translate3d(${offsetAt(ghost.offset)}px, 0, 0)`,
      );
    });
  }

  // Vertical detent axis: [reduced, expanded photo, chat, full chat] are four
  // positions along one continuous upward-drag coordinate, so slow pointer
  // drags peek through them and release into an animated state handoff.
  function verticalDetents(geom: RailDragGeometry): [number, number, number, number] {
    const d1 = geom.expandDistance;
    const d2 = d1 + geom.revealPx;
    return [0, d1, d2, d2 + geom.fullDistance];
  }

  function verticalDetentForState(): number {
    if (state === 'collapsed') return 0;
    if (!chatOpen) return 1;
    return chatFull ? 3 : 2;
  }

  function clampVerticalPos(geom: RailDragGeometry, pos: number): number {
    const max = verticalDetents(geom)[3];
    return Math.max(0, Math.min(max, pos));
  }

  function nearestVerticalDetent(
    detents: [number, number, number, number],
    pos: number,
  ): number {
    let best = 0;
    let bestDistance = Math.abs(detents[0] - pos);
    for (let index = 1; index < detents.length; index += 1) {
      const distance = Math.abs(detents[index] - pos);
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    }
    return best;
  }

  function cancelPendingVerticalDraw(): void {
    if (verticalDrawFrame) {
      cancelAnimationFrame(verticalDrawFrame);
      verticalDrawFrame = 0;
    }
    verticalPendingGeom = null;
  }

  function queueVerticalPosition(geom: RailDragGeometry, pos: number): void {
    verticalPendingGeom = geom;
    verticalPendingPos = pos;
    if (verticalDrawFrame) return;
    verticalDrawFrame = requestAnimationFrame(() => {
      verticalDrawFrame = 0;
      const pendingGeom = verticalPendingGeom;
      verticalPendingGeom = null;
      if (pendingGeom) applyVerticalPosition(pendingGeom, verticalPendingPos);
    });
  }

  function flushPendingVerticalDraw(): void {
    if (verticalDrawFrame) {
      cancelAnimationFrame(verticalDrawFrame);
      verticalDrawFrame = 0;
    }
    const pendingGeom = verticalPendingGeom;
    verticalPendingGeom = null;
    if (pendingGeom) applyVerticalPosition(pendingGeom, verticalPendingPos);
  }

  function applyVerticalPosition(geom: RailDragGeometry, pos: number): void {
    const clamped = clampVerticalPos(geom, pos);
    verticalActive = true;
    verticalGeom = geom;
    verticalPos = clamped;
    const d1 = geom.expandDistance;
    const d2 = d1 + geom.revealPx;
    let expandP = 1;
    let chatP = 1;
    let fullP = 0;
    if (clamped <= d1) {
      expandP = clamped / d1;
      chatP = 0;
    } else if (clamped <= d2) {
      chatP = (clamped - d1) / geom.revealPx;
    } else {
      fullP = (clamped - d2) / geom.fullDistance;
    }
    applyRailDragVisuals(geom, expandP, chatP, fullP);
  }

  function cancelVerticalMotion(): void {
    cancelPendingVerticalDraw();
    if (!verticalActive && !verticalGeom) return;
    verticalActive = false;
    verticalGeom = null;
    verticalPos = 0;
    resetDragVisuals();
  }

  // The dock morph runs on a fixed open-width layout with a scaled surface.
  // On release, hand the visual width back to the base dock's CSS width
  // transition so the settle to closed/open matches the pre-morph handoff.
  function prepareDockHandoff(): boolean {
    if (prefersReducedMotion() || !shellMorphDock) return false;
    if (!root.classList.contains('is-rail-dragging')) return false;
    const surface = shellMorphDock.querySelector<HTMLElement>(
      '.morph-dock__surface',
    );
    if (!surface) return false;
    const visualWidth = surface.getBoundingClientRect().width;
    if (!(visualWidth > 0)) return false;
    shellMorphDock.style.width = `${visualWidth.toFixed(2)}px`;
    return true;
  }

  function releaseDockHandoff(prepared: boolean): void {
    if (!prepared || !shellMorphDock) return;
    // Commit the handoff width before removing the inline override so the
    // base width transition starts from the visual dock width, not the
    // fixed open layout width used during the drag.
    void shellMorphDock.getBoundingClientRect().width;
    shellMorphDock.style.removeProperty('width');
  }

  function finishVerticalDrag(
    geom: RailDragGeometry,
    pos: number,
    flickVelocityY: number,
    originDetent: number,
  ): void {
    const detents = verticalDetents(geom);
    let targetIndex: number;
    if (Math.abs(flickVelocityY) >= VERTICAL_FLICK_MIN_VELOCITY) {
      // A flick always moves exactly one detent from where the gesture began:
      // up opens the next deeper state, down closes one state.
      const delta = Math.sign(flickVelocityY) < 0 ? 1 : -1;
      targetIndex = Math.max(0, Math.min(3, originDetent + delta));
    } else {
      // A slow drag settles on whichever detent the card was pulled nearest to.
      targetIndex = nearestVerticalDetent(detents, clampVerticalPos(geom, pos));
    }
    const nextState = targetIndex === 0 ? 'collapsed' : 'expanded';
    const options = {
      openChat: targetIndex >= 2,
      fullChat: targetIndex >= 3,
    };
    if (prefersReducedMotion()) {
      cancelVerticalMotion();
      applyState(nextState, selectedIndex, { animate: false, ...options });
      return;
    }
    // Keep the dragged frame as the FLIP start; applyState() resets the drag
    // visuals itself after capturing the before-rects.
    const dockHandoff = prepareDockHandoff();
    verticalActive = false;
    verticalGeom = null;
    verticalPos = 0;
    cancelPendingVerticalDraw();
    applyState(nextState, selectedIndex, { animate: true, ...options });
    releaseDockHandoff(dockHandoff);
  }

  // Controls
  triggers.forEach((trigger, index) => {
    trigger?.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        if (suppressClick) return;
        if (state === 'expanded' && index === selectedIndex) return;
        expand(index, state === 'collapsed' ? { openChat: false } : { openChat: chatOpen });
      },
      { signal },
    );
  });

  closeButtons.forEach((button) => {
    button?.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        collapse();
      },
      { signal },
    );
  });

  dots.forEach((dot) => {
    dot.addEventListener(
      'click',
      () => {
        const index = Number(dot.dataset.carouselIndex ?? 0);
        select(index);
      },
      { signal },
    );
  });

  commentsToggle?.addEventListener(
    'click',
    () => {
      if (state === 'collapsed') expand(selectedIndex, { openChat: true });
      else setChatOpen(!chatOpen);
    },
    { signal },
  );
  chatModeButtons.flat().forEach((button) => {
    button?.addEventListener(
      'click',
      () => {
        chatMode = chatMode === 'comments' ? 'room' : 'comments';
        applyChatMode();
        scrollChatToModeEdge(selectedIndex);
      },
      { signal },
    );
  });
  function appendLocalComment(text: string): void {
    if (state !== 'expanded') return;
    const trimmed = text.trim();
    if (!trimmed) return;
    const slide = slides[selectedIndex];
    if (!slide) return;
    slide.comments = [
      ...slide.comments,
      {
        id: `local-${Date.now()}`,
        authorName: 'you',
        initial: 'Y',
        tone: 'rose',
        timeLabel: 'now',
        text: trimmed,
        own: true,
      },
    ];
    syncCommentsChrome(selectedIndex);
    if (!chatOpen) setChatOpen(true);
    const list = chatLists[selectedIndex];
    if (list) list.scrollTop = list.scrollHeight;
  }

  // External bottom-bar composer hook (live /stories morph dock + dev preview).
  root.addEventListener(
    'story-carousel:reply',
    (event) => {
      const detail = (event as CustomEvent<{ text?: string }>).detail;
      if (typeof detail?.text !== 'string' || !detail.text.trim()) return;
      if (live) {
        void sendLiveComment(detail.text.trim());
        return;
      }
      appendLocalComment(detail.text);
    },
    { signal },
  );

  // Wheel: horizontal trackpad/shift-wheel browses cards. Vertical wheel steps
  // through the four detents (rail -> expanded -> chat -> full chat, and back)
  // with animated state transitions instead of tracking slow drag positions.
  viewport.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey) return;
      const wheelTarget = event.target instanceof Element ? event.target : null;
      const horizontalDelta = event.shiftKey ? event.deltaY : event.deltaX;
      const isHorizontal = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY);
      const now = Date.now();
      const chatHit = wheelTarget?.closest('.story-carousel__chat');
      if (chatHit && !isHorizontal) {
        // Scrolling inside the story chat belongs to the chat, never to closing
        // the card. At a list edge it may still step between chat and full.
        if (state !== 'expanded' || !chatOpen) return;
        if (Math.abs(event.deltaY) < 18) return;
        const list = chatHit.querySelector<HTMLElement>('.story-carousel__chat-list');
        if (!list) return;
        const scrollable = list.scrollHeight > list.clientHeight + 1;
        const canScrollDown =
          scrollable && list.scrollTop + list.clientHeight < list.scrollHeight - 1;
        const canScrollUp = scrollable && list.scrollTop > 0;
        if (
          (event.deltaY > 0 && canScrollDown) ||
          (event.deltaY < 0 && canScrollUp)
        ) {
          return;
        }
        if (event.deltaY > 0 && !chatFull) {
          event.preventDefault();
          if (now < wheelLockedUntil) return;
          wheelLockedUntil = now + CHAT_WHEEL_LOCK_MS;
          applyState('expanded', selectedIndex, {
            animate: true,
            openChat: true,
            fullChat: true,
          });
        } else if (event.deltaY < 0 && chatFull) {
          event.preventDefault();
          if (now < wheelLockedUntil) return;
          wheelLockedUntil = now + CHAT_WHEEL_LOCK_MS;
          applyState('expanded', selectedIndex, {
            animate: true,
            openChat: true,
            fullChat: false,
          });
        }
        return;
      }
      if (!isHorizontal) {
        if (railWheel) commitRailWheel();
        if (expandedWheel) commitExpandedWheel();
        if (Math.abs(event.deltaY) < 18) return;
        event.preventDefault();
        if (now < wheelLockedUntil) return;
        if (state === 'collapsed') {
          if (event.deltaY > 0) {
            wheelLockedUntil = now + CHAT_WHEEL_LOCK_MS;
            applyState('expanded', selectedIndex, { animate: true, openChat: false });
          }
          return;
        }
        wheelLockedUntil = now + CHAT_WHEEL_LOCK_MS;
        if (event.deltaY > 0) {
          if (!chatOpen) setChatOpen(true);
          else if (!chatFull) {
            applyState('expanded', selectedIndex, {
              animate: true,
              openChat: true,
              fullChat: true,
            });
          }
        } else if (chatFull) {
          applyState('expanded', selectedIndex, {
            animate: true,
            openChat: true,
            fullChat: false,
          });
        } else if (chatOpen) setChatOpen(false);
        else collapse();
        return;
      }
      const delta = horizontalDelta;
      if (Math.abs(delta) < 0.5) return;
      event.preventDefault();
      if (state === 'collapsed') {
        const wheelTime = performance.now();
        if (!railWheel) {
          stopRailMomentum();
          if (hasRunningAnimations()) {
            cancelAnimations();
            resetDragVisuals();
            applyRingLayout();
          }
          railWheel = {
            startIndex: selectedIndex,
            px: railResidual,
            velocity: 0,
            lastTime: wheelTime - 16,
            lastFrameTime: wheelTime,
            frame: null,
            snapping: false,
            snapResidual: 0,
            snapTargetPx: 0,
          };
        }
        const current = railWheel;
        const dt = Math.max(1, wheelTime - current.lastTime);
        const deltaPx = -delta;
        if (current.snapping) current.snapping = false;
        if (prefersReducedMotion()) {
          current.velocity = 0;
          current.px += deltaPx;
          current.lastTime = wheelTime;
          applyCollapsedRailDrag(current.startIndex, current.px);
          if (current.frame !== null) cancelAnimationFrame(current.frame);
          railWheel = null;
          resetDragVisuals();
          state = 'collapsed';
          chatOpen = false;
          chatFull = false;
          applyRingLayout();
          syncStateChrome();
          emitStateChange();
          return;
        }
        current.velocity = Math.max(
          -RAIL_WHEEL_MAX_VELOCITY,
          Math.min(
            RAIL_WHEEL_MAX_VELOCITY,
            smoothRailVelocity(
              current.velocity,
              deltaPx / dt,
              dt,
              RAIL_WHEEL_VELOCITY_SMOOTHING_MS,
              RAIL_WHEEL_MAX_SAMPLE_VELOCITY,
            ),
          ),
        );
        current.px += deltaPx;
        current.lastTime = wheelTime;
        applyCollapsedRailDrag(current.startIndex, current.px);
        if (current.velocity !== 0) ensureRailWheelLoop(current);
        return;
      }
      const wheelTime = performance.now();
      if (!expandedWheel) {
        stopExpandedMomentum();
        if (hasRunningAnimations()) {
          cancelAnimations();
          resetDragVisuals();
          applyRingLayout();
        }
        if (!expandedPhysicsGeom) {
          expandedPhysicsGeom = measureExpandedPhysicsGeometry();
        }
        if (!expandedPhysicsGeom) return;
        expandedWheel = {
          startIndex: selectedIndex,
          px: expandedResidual,
          velocity: 0,
          lastTime: wheelTime - 16,
          lastFrameTime: wheelTime,
          frame: null,
          snapping: false,
          snapResidual: 0,
          snapTargetPx: 0,
        };
      }
      const current = expandedWheel;
      const dt = Math.max(1, wheelTime - current.lastTime);
      const deltaPx = -delta;
      if (current.snapping) current.snapping = false;
      if (prefersReducedMotion()) {
        current.velocity = 0;
        current.px += deltaPx;
        current.lastTime = wheelTime;
        applyExpandedRailDrag(current.startIndex, current.px);
        stopExpandedWheel();
        finalizeExpandedMotion();
        return;
      }
      current.velocity = Math.max(
        -EXPANDED_WHEEL_MAX_VELOCITY,
        Math.min(
          EXPANDED_WHEEL_MAX_VELOCITY,
          smoothRailVelocity(
            current.velocity,
            deltaPx / dt,
            dt,
            EXPANDED_WHEEL_VELOCITY_SMOOTHING_MS,
            EXPANDED_WHEEL_MAX_SAMPLE_VELOCITY,
          ),
        ),
      );
      current.px += deltaPx;
      current.lastTime = wheelTime;
      applyExpandedRailDrag(current.startIndex, current.px);
      if (current.velocity !== 0) ensureExpandedWheelLoop(current);
    },
    { passive: false, signal },
  );

  // Pointer gestures
  viewport.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 || gesture) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('button, input, textarea, select')) return;
      if (railWheel) commitRailWheel();
      if (expandedWheel) commitExpandedWheel();
      let fromChatList = false;
      let chatCanScrollUp = false;
      let chatCanScrollDown = false;
      const chatHit = target?.closest('.story-carousel__chat');
      if (chatHit) {
        if (state !== 'expanded' || !chatOpen) return;
        const list = chatHit.querySelector<HTMLElement>('.story-carousel__chat-list');
        if (list) {
          const scrollable = list.scrollHeight > list.clientHeight + 1;
          chatCanScrollUp = scrollable && list.scrollTop > 0;
          chatCanScrollDown =
            scrollable && list.scrollTop + list.clientHeight < list.scrollHeight - 1;
          const touchLike =
            event.pointerType === 'touch' || event.pointerType === 'pen';
          fromChatList =
            touchLike && Boolean(target?.closest('.story-carousel__chat-list'));
        }
      }
      if (railMomentum) {
        stopRailMomentum();
        resetDragVisuals();
        state = 'collapsed';
        chatOpen = false;
        chatFull = false;
        applyRingLayout();
        syncStateChrome();
        emitStateChange();
      } else if (hasRunningAnimations()) {
        cancelAnimations();
        resetDragVisuals();
        applyRingLayout();
      }
      if (expandedMomentum) {
        stopExpandedMomentum();
        finalizeExpandedMotion();
      }
      suppressClick = false;
      gesture = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        lastTime: performance.now(),
        axis: 'pending',
        velocityX: 0,
        moved: false,
        fromChatList,
        chatCanScrollUp,
        chatCanScrollDown,
        startedFull: chatFull,
        startTime: performance.now(),
        railStartIndex: selectedIndex,
        railStartPx: state === 'collapsed' ? railResidual : expandedResidual,
        railVelocity: 0,
        railFlickVelocity: 0,
        railFlickVelocityY: 0,
        railGeom: null,
        verticalStartPos: verticalPos,
        verticalStartDetent: verticalDetentForState(),
      };
    },
    { signal },
  );

  // Swipes that start off the card (or on its outer edges / background) also
  // pull the open expanded card/chat down to dismiss.
  shellHost?.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 || gesture) return;
      if (state !== 'expanded') return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || viewport.contains(target)) return;
      if (
        target.closest(
          'button, a, input, textarea, select, [popover], .morph-dock, .story-dock, .story-composer, .stories-dock, .screen-dock',
        )
      ) {
        return;
      }
      if (expandedWheel) commitExpandedWheel();
      if (hasRunningAnimations()) {
        cancelAnimations();
        resetDragVisuals();
        applyRingLayout();
      }
      if (expandedMomentum) {
        stopExpandedMomentum();
        finalizeExpandedMotion();
      }
      suppressClick = false;
      gesture = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        lastTime: performance.now(),
        axis: 'pending',
        velocityX: 0,
        moved: false,
        fromChatList: false,
        chatCanScrollUp: false,
        chatCanScrollDown: false,
        startedFull: chatFull,
        startTime: performance.now(),
        railStartIndex: selectedIndex,
        railStartPx: expandedResidual,
        railVelocity: 0,
        railFlickVelocity: 0,
        railFlickVelocityY: 0,
        railGeom: null,
        verticalStartPos: verticalPos,
        verticalStartDetent: verticalDetentForState(),
      };
      try {
        viewport.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic events may not support capture.
      }
    },
    { signal },
  );

  viewport.addEventListener(
    'pointermove',
    (event) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      const now = performance.now();
      const dt = now - gesture.lastTime;
      if (dt > 0) {
        const instantX = (event.clientX - gesture.lastX) / dt;
        const instantY = (event.clientY - gesture.lastY) / dt;
        const expandedDrag = state === 'expanded';
        gesture.velocityX = instantX;
        gesture.railFlickVelocityY = smoothRailVelocity(
          gesture.railFlickVelocityY,
          instantY,
          dt,
          VERTICAL_FLICK_SMOOTHING_MS,
          VERTICAL_MAX_SAMPLE_VELOCITY,
        );
        gesture.railVelocity = smoothRailVelocity(
          gesture.railVelocity,
          instantX,
          dt,
          expandedDrag
            ? EXPANDED_VELOCITY_SMOOTHING_MS
            : RAIL_VELOCITY_SMOOTHING_MS,
          expandedDrag
            ? EXPANDED_MAX_SAMPLE_VELOCITY
            : RAIL_MAX_SAMPLE_VELOCITY,
        );
        gesture.railFlickVelocity = smoothRailVelocity(
          gesture.railFlickVelocity,
          instantX,
          dt,
          expandedDrag
            ? EXPANDED_FLICK_SMOOTHING_MS
            : RAIL_FLICK_SMOOTHING_MS,
          expandedDrag
            ? EXPANDED_MAX_SAMPLE_VELOCITY
            : RAIL_MAX_SAMPLE_VELOCITY,
        );
      }
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
      gesture.lastTime = now;

      if (gesture.axis === 'pending') {
        if (gesture.fromChatList) {
          const wantsNativeScroll =
            (dy < -AXIS_THRESHOLD && gesture.chatCanScrollDown) ||
            (dy > AXIS_THRESHOLD && gesture.chatCanScrollUp);
          if (wantsNativeScroll) {
            // Let the chat list consume the scroll; only when it hits its edge
            // (or isn't scrollable) does the drag advance the card/chat states.
            gesture = null;
            root.classList.remove('is-gesturing');
            return;
          }
        }
        if (Math.abs(dx) < AXIS_THRESHOLD && Math.abs(dy) < AXIS_THRESHOLD) return;
        gesture.moved = true;
        if (Math.abs(dx) >= Math.abs(dy)) gesture.axis = 'horizontal';
        else gesture.axis = 'vertical';
        root.classList.add('is-gesturing');
        try {
          viewport.setPointerCapture(gesture.pointerId);
        } catch {
          // Synthetic events may not support capture.
        }
      }

      if (gesture.axis === 'vertical') {
        const card = activeCard();
        if (!card) return;
        let geom = gesture.railGeom;
        if (!geom) {
          if (verticalActive && verticalGeom) {
            geom = verticalGeom;
            gesture.verticalStartPos = verticalPos;
            gesture.verticalStartDetent = nearestVerticalDetent(
              verticalDetents(geom),
              verticalPos,
            );
          } else {
            geom = measureRailDragGeometry();
            if (!geom) return;
            gesture.verticalStartDetent = verticalDetentForState();
            gesture.verticalStartPos =
              verticalDetents(geom)[gesture.verticalStartDetent];
          }
          gesture.railGeom = geom;
        }
        // Slow drags can push the card up through every detent to peek at the
        // chat progressively; a flick still settles one state from where the
        // gesture started (see finishVerticalDrag).
        const pos = clampVerticalPos(geom, gesture.verticalStartPos - dy);
        verticalActive = true;
        verticalGeom = geom;
        verticalPos = pos;
        queueVerticalPosition(geom, pos);
      } else if (gesture.axis === 'horizontal') {
        if (state === 'collapsed') {
          applyCollapsedRailDrag(gesture.railStartIndex, gesture.railStartPx + dx);
        } else {
          applyExpandedRailDrag(gesture.railStartIndex, gesture.railStartPx + dx);
        }
      }
    },
    { signal },
  );

  function finishGesture(event: PointerEvent, cancelled: boolean): void {
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const finished = gesture;
    gesture = null;
    const dx = event.clientX - finished.startX;
    const dy = event.clientY - finished.startY;
    const endedAxis = finished.axis;
    const idleMs = Math.max(0, performance.now() - finished.lastTime);
    const expandedRelease = state === 'expanded';
    const velocitySmoothingMs = expandedRelease
      ? EXPANDED_VELOCITY_SMOOTHING_MS
      : RAIL_VELOCITY_SMOOTHING_MS;
    const flickDecayMs = expandedRelease
      ? EXPANDED_FLICK_RELEASE_DECAY_MS
      : RAIL_FLICK_RELEASE_DECAY_MS;
    const flickMinVelocity = expandedRelease
      ? EXPANDED_FLICK_MIN_VELOCITY
      : RAIL_FLICK_MIN_VELOCITY;
    const railVelocityX =
      finished.railVelocity * Math.exp(-idleMs / velocitySmoothingMs);
    const gestureDurationMs = Math.max(1, finished.lastTime - finished.startTime);
    const averageVelocityX = dx / gestureDurationMs;
    const recentFlickVelocityX =
      Math.sign(finished.railFlickVelocity) === Math.sign(dx)
        ? Math.abs(finished.railFlickVelocity)
        : 0;
    const flickVelocityMagnitude =
      Math.max(recentFlickVelocityX, Math.abs(averageVelocityX)) *
      Math.exp(-idleMs / flickDecayMs);
    const averageVelocityY = dy / gestureDurationMs;
    const recentFlickVelocityY =
      Math.sign(finished.railFlickVelocityY) === Math.sign(dy)
        ? Math.abs(finished.railFlickVelocityY)
        : 0;
    const verticalFlickMagnitude =
      Math.max(recentFlickVelocityY, Math.abs(averageVelocityY)) *
      Math.exp(-idleMs / VERTICAL_FLICK_RELEASE_DECAY_MS);
    const verticalFlickVelocity =
      gestureDurationMs <= VERTICAL_FLICK_MAX_DURATION_MS &&
      Math.abs(dy) >= RAIL_FLICK_MIN_DISTANCE_PX &&
      verticalFlickMagnitude >= VERTICAL_FLICK_MIN_VELOCITY
        ? Math.sign(dy) * verticalFlickMagnitude
        : 0;

    if (!finished.moved) {
      root.classList.remove('is-gesturing');
      // Double click / double tap on the expanded card collapses it back to
      // its centered rail slot. Ignore controls, inputs and chat scrolling.
      if (!cancelled && state === 'expanded') {
        const target = event.target instanceof Element ? event.target : null;
        const card = activeCard();
        const onInteractive = Boolean(
          target?.closest(
            'button, a, input, textarea, select, .story-carousel__chat',
          ),
        );
        if (card && target && !onInteractive && card.contains(target)) {
          const now = performance.now();
          const isDoubleTap =
            lastTap !== null &&
            now - lastTap.time <= 340 &&
            Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <= 36;
          if (isDoubleTap) {
            lastTap = null;
            // The collapse un-hides the rail card's open link under the
            // pointer; swallow the synthetic click that follows so it cannot
            // immediately re-expand the card.
            suppressClick = true;
            collapse();
          } else {
            lastTap = { time: now, x: event.clientX, y: event.clientY };
          }
        } else {
          lastTap = null;
        }
      } else {
        lastTap = null;
      }
      return;
    }
    lastTap = null;
    suppressClick = true;
    window.setTimeout(() => {
      suppressClick = false;
    }, 0);

    if (endedAxis === 'vertical') {
      const geom = finished.railGeom;
      if (cancelled || !geom) {
        const dockHandoff = prepareDockHandoff();
        if (verticalActive || verticalGeom) cancelVerticalMotion();
        else resetDragVisuals();
        applyRingLayout();
        releaseDockHandoff(dockHandoff);
        return;
      }
      flushPendingVerticalDraw();
      finishVerticalDrag(
        geom,
        verticalPos,
        verticalFlickVelocity,
        finished.verticalStartDetent,
      );
      return;
    }

    if (state === 'collapsed') {
      if (endedAxis === 'horizontal') {
        const flickVelocityX =
          Math.abs(dx) >= RAIL_FLICK_MIN_DISTANCE_PX &&
          flickVelocityMagnitude >= RAIL_FLICK_MIN_VELOCITY
            ? Math.sign(dx) * flickVelocityMagnitude
            : 0;
        finishCollapsedRailDrag(
          finished.railStartIndex,
          finished.railStartPx + dx,
          railVelocityX,
          flickVelocityX,
          cancelled,
        );
      } else {
        resetDragVisuals();
      }
      return;
    }

    if (endedAxis === 'horizontal') {
      const flickVelocityX =
        Math.abs(dx) >= RAIL_FLICK_MIN_DISTANCE_PX &&
        flickVelocityMagnitude >= flickMinVelocity
          ? Math.sign(dx) * flickVelocityMagnitude
          : 0;
      finishExpandedDrag(
        finished.railStartIndex,
        finished.railStartPx + dx,
        railVelocityX,
        flickVelocityX,
        cancelled,
      );
    }
  }

  viewport.addEventListener(
    'pointerup',
    (event) => finishGesture(event, false),
    { signal },
  );
  viewport.addEventListener(
    'pointercancel',
    (event) => finishGesture(event, true),
    { signal },
  );

  viewport.addEventListener(
    'click',
    (event) => {
      if (suppressClick) return;
      const target = event.target instanceof Element ? event.target : null;
      const ghost = target?.closest<HTMLElement>('.story-carousel__slot--clone');
      if (!ghost || !root.contains(ghost)) return;
      event.preventDefault();
      const index = Number(ghost.dataset.ghostIndex);
      if (!Number.isInteger(index) || index < 0 || index >= slides.length) return;
      if (state === 'collapsed') expand(index, { openChat: false });
      else if (index !== selectedIndex) expand(index, { openChat: chatOpen });
    },
    { signal },
  );

  // Suppress the synthetic click that follows a drag gesture on a card.
  root.addEventListener(
    'click',
    (event) => {
      if (!suppressClick) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target && root.contains(target)) {
        event.preventDefault();
        event.stopPropagation();
      }
      suppressClick = false;
    },
    { capture: true, signal },
  );

  // Clicking the open card cycles the three card states: photo-only expanded
  // -> expanded with chat -> reduced -> ... (rail clicks expand via the open
  // link handler above).
  root.addEventListener(
    'click',
    (event) => {
      if (suppressClick || state !== 'expanded') return;
      const card = activeCard();
      const target = event.target instanceof Element ? event.target : null;
      if (!card || !target || !card.contains(target)) return;
      if (
        target.closest(
          'button, a, input, textarea, select, .story-carousel__chat',
        )
      ) {
        return;
      }
      event.preventDefault();
      if (!chatOpen) {
        setChatOpen(true);
        return;
      }
      if (!chatFull) {
        applyState('expanded', selectedIndex, {
          animate: true,
          openChat: true,
          fullChat: true,
        });
        return;
      }
      collapse();
    },
    { signal },
  );

  // Keyboard navigation. While expanded the shell's reply bar/composer may own
  // focus outside the carousel root, so listen on the document in that state.
  document.addEventListener(
    'keydown',
    (event) => {
      const target = event.target as HTMLElement | null;
      const inRoot = Boolean(target && root.contains(target));
      if (state !== 'expanded' && !inRoot) return;
      const editable = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable),
      );
      if (editable && event.key !== 'Escape') return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        step(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        step(1);
      } else if (
        event.key === 'ArrowUp' &&
        state === 'expanded' &&
        (!chatOpen || !chatFull)
      ) {
        event.preventDefault();
        if (!chatOpen) setChatOpen(true);
        else {
          applyState('expanded', selectedIndex, {
            animate: true,
            openChat: true,
            fullChat: true,
          });
        }
      } else if (event.key === 'ArrowDown' && state === 'expanded' && chatOpen) {
        event.preventDefault();
        if (chatFull) {
          applyState('expanded', selectedIndex, {
            animate: true,
            openChat: true,
            fullChat: false,
          });
        } else {
          setChatOpen(false);
        }
      } else if (event.key === 'Escape' && state === 'expanded') {
        event.preventDefault();
        if (chatFull) {
          applyState('expanded', selectedIndex, {
            animate: true,
            openChat: true,
            fullChat: false,
          });
        } else if (chatOpen) {
          setChatOpen(false);
        } else {
          collapse();
        }
      }
    },
    { signal },
  );

  // Resize/container changes re-center the active slot and keep the upward
  // expansion anchored to the host's top edge. Coalesce window + observer
  // notifications into one rAF pass and skip duplicate viewport sizes.
  let resizeFrame = 0;
  let pendingResizeWidth: number | null = null;
  let pendingResizeHeight: number | null = null;
  let lastResizeWidth = -1;
  let lastResizeHeight = -1;

  const flushResize = (): void => {
    resizeFrame = 0;
    if (
      gesture ||
      hasRunningAnimations() ||
      verticalActive ||
      railWheel ||
      railMomentum ||
      railResidual !== 0 ||
      expandedWheel ||
      expandedMomentum ||
      expandedResidual !== 0
    ) {
      // Keep pending dimensions and retry once the interaction settles.
      resizeFrame = requestAnimationFrame(flushResize);
      return;
    }
    const width = pendingResizeWidth ?? viewport!.clientWidth;
    const height = pendingResizeHeight ?? viewport!.clientHeight;
    pendingResizeWidth = null;
    pendingResizeHeight = null;
    if (width === lastResizeWidth && height === lastResizeHeight) return;
    lastResizeWidth = width;
    lastResizeHeight = height;
    if (state === 'expanded' && root.dataset.chatFull !== 'true') updateExpandedLift();
    applyRingLayout();
    if (state === 'expanded' && chatOpen) {
      syncChatListScrollability(chatLists[selectedIndex]);
    }
    if (shellHost) {
      const hostRect = shellHost.getBoundingClientRect();
      shellDockMorphMetrics(hostRect.width, hostRect.height);
    }
  };

  const scheduleResize = (width?: number, height?: number): void => {
    if (width !== undefined && height !== undefined) {
      pendingResizeWidth = Math.round(width);
      pendingResizeHeight = Math.round(height);
    }
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(flushResize);
  };

  window.addEventListener(
    'resize',
    () => scheduleResize(),
    { passive: true, signal },
  );
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) {
        scheduleResize();
        return;
      }
      scheduleResize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(viewport);
    signal.addEventListener('abort', () => observer.disconnect());
  }

  signal.addEventListener('abort', () => {
    if (railWheel?.frame !== null && railWheel?.frame !== undefined) {
      cancelAnimationFrame(railWheel.frame);
    }
    railWheel = null;
    if (expandedWheel?.frame !== null && expandedWheel?.frame !== undefined) {
      cancelAnimationFrame(expandedWheel.frame);
    }
    expandedWheel = null;
    stopRailMomentum();
    stopExpandedMomentum();
    cancelPendingVerticalDraw();
    exitExpandPreview();
    if (resizeFrame) {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = 0;
    }
  });
  // Initial paint
  root.dataset.focusDirection = root.dataset.focusDirection || 'ltr';
  cards.forEach((card) =>
    hydrateCardImage(card.querySelector<HTMLImageElement>('.story-carousel__image')),
  );
  applyChatMode();
  applyState(state, selectedIndex, { animate: false, openChat: chatOpen, fullChat: chatFull });
  if (shellHost) {
    const hostRect = shellHost.getBoundingClientRect();
    shellDockMorphMetrics(hostRect.width, hostRect.height);
  }
  if (state === 'expanded' && chatOpen) {
    if (initialCommentLanding) scrollChatToBottom(selectedIndex);
    else scrollChatToModeEdge(selectedIndex);
  }
  liveReady = true;
  root.dataset.carouselReady = 'true';
  if (live && state === 'expanded') void ensureComments(selectedIndex);
}

export function initStoryCarousels(root: ParentNode = document): void {
  const runtime = carouselRuntime();
  for (const [el, controller] of runtime.roots) {
    if (!el.isConnected) {
      controller.abort();
      runtime.roots.delete(el);
    }
  }
  for (const carousel of root.querySelectorAll<HTMLElement>('.story-carousel')) {
    setupCarousel(carousel);
  }
}

registerPageRuntime('story-carousel', (doc) => {
  doc.addEventListener('astro:page-load', () => initStoryCarousels(doc));
});
